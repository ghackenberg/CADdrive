#!/usr/bin/env node
/* eslint-env node */
import { spawn, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs'
import net from 'node:net'
import { delimiter, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
    EMULATOR_PORTS,
    cleanupCaddrivePortOwners,
    ensurePortsFreeOrClean,
    killProcessTree
} from './port-utils.mjs'

const __filename = fileURLToPath(import.meta.url)
const ROOT_DIR = resolve(__filename, '..', '..')
const EMULATOR_DATA_REL = './.firebase/emulator-data'
const EMULATOR_DATA_DIR = resolve(ROOT_DIR, '.firebase', 'emulator-data')
const EMULATOR_EXPORT_STAGING_DIR = resolve(ROOT_DIR, '.firebase', 'emulator-data-staging')
export const EMULATOR_TMP_DIR = resolve(ROOT_DIR, '.firebase', 'emulator-tmp')
const PROJECT_ID = 'caddrive-dev'
const STORAGE_BUCKET = 'caddrive-dev.firebasestorage.app'
const USE_SHELL = process.platform === 'win32'
// eslint-disable-next-line no-control-regex
const ANSI_ESCAPE_RE = /\x1B\[[0-9;]*[A-Za-z]/g

export function parseStartEmulatorsArgs(argv) {
    const opts = {
        reseed: false,
        noSeed: false,
        extraArgs: []
    }
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i]
        if (arg === '--reseed') {
            opts.reseed = true
        } else if (arg === '--no-seed') {
            opts.noSeed = true
        } else {
            opts.extraArgs.push(arg)
        }
    }
    return opts
}

export function resolveFirebaseCli({
    rootDir = ROOT_DIR,
    env = process.env,
    existsSyncFn = existsSync,
    execPath = process.execPath,
    platform = process.platform
} = {}) {
    const candidates = [
        resolve(rootDir, 'node_modules', 'firebase-tools', 'lib', 'bin', 'firebase.js')
    ]
    if (env.APPDATA) {
        candidates.push(resolve(env.APPDATA, 'npm', 'node_modules', 'firebase-tools', 'lib', 'bin', 'firebase.js'))
    }
    if (env.npm_config_prefix) {
        candidates.push(
            resolve(
                env.npm_config_prefix,
                platform === 'win32' ? 'node_modules' : join('lib', 'node_modules'),
                'firebase-tools',
                'lib',
                'bin',
                'firebase.js'
            )
        )
    }
    for (const dir of String(env.PATH || '').split(delimiter)) {
        const trimmed = dir.trim()
        if (!trimmed) continue
        candidates.push(
            resolve(trimmed, 'node_modules', 'firebase-tools', 'lib', 'bin', 'firebase.js'),
            resolve(trimmed, '..', 'lib', 'node_modules', 'firebase-tools', 'lib', 'bin', 'firebase.js')
        )
    }

    for (const candidate of candidates) {
        if (existsSyncFn(candidate)) {
            return {
                command: execPath,
                argsPrefix: [candidate],
                shell: false,
                resolvedScript: candidate
            }
        }
    }

    return {
        command: 'firebase',
        argsPrefix: [],
        shell: platform === 'win32',
        resolvedScript: null
    }
}

export function buildFirebaseEmulatorArgs(opts, hasExportSnapshot) {
    const fbArgs = [`--project=${PROJECT_ID}`, 'emulators:start']
    if (hasExportSnapshot && !opts.reseed) {
        fbArgs.push(`--import=${EMULATOR_DATA_REL}`)
    }
    fbArgs.push(`--export-on-exit=${EMULATOR_DATA_REL}`, ...opts.extraArgs)
    return fbArgs
}

export function buildIsolatedTempEnv(tempDir, baseEnv = process.env, extraEnv = {}) {
    if (!tempDir) {
        throw new Error('tempDir is required for isolated emulator temp environment')
    }
    const cleanEnv = {}
    for (const [key, value] of Object.entries(baseEnv || {})) {
        if (/^(?:TEMP|TMP|TMPDIR)$/i.test(key) || value === undefined) {
            continue
        }
        cleanEnv[key] = value
    }
    return {
        ...cleanEnv,
        TEMP: tempDir,
        TMP: tempDir,
        TMPDIR: tempDir,
        ...extraEnv
    }
}

function runSyncCommand(cmd, args, label, { shell = false } = {}) {
    const result = spawnSync(cmd, args, {
        cwd: ROOT_DIR,
        stdio: 'inherit',
        shell
    })
    if (result.error) {
        throw result.error
    }
    if (result.status !== 0) {
        throw new Error(`${label} failed with exit code ${result.status ?? 'unknown'}`)
    }
}

function runNpmSync(npmArgs, label) {
    if (USE_SHELL) {
        runSyncCommand(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', 'npm', ...npmArgs], label, { shell: false })
        return
    }
    runSyncCommand('npm', npmArgs, label, { shell: false })
}

function ensureFunctionsBuilt() {
    const functionsEntry = resolve(ROOT_DIR, 'packages', 'functions', 'lib', 'index.js')
    if (existsSync(functionsEntry)) {
        return
    }
    console.log('[emulators] Missing packages/functions/lib/index.js — building productboard-functions...')
    runNpmSync(['run', 'build', '--workspace=productboard-functions'], 'productboard-functions build')
}

function checkTcpPort(host, port, timeoutMs = 1000) {
    return new Promise(resolvePromise => {
        const socket = new net.Socket()
        let settled = false
        const done = ok => {
            if (!settled) {
                settled = true
                socket.destroy()
                resolvePromise(ok)
            }
        }
        socket.setTimeout(timeoutMs)
        socket.once('connect', () => done(true))
        socket.once('timeout', () => done(false))
        socket.once('error', () => done(false))
        socket.connect(port, host)
    })
}

async function fetchJson(url, options) {
    const res = await fetch(url, options)
    const text = await res.text()
    let json = null
    try {
        json = JSON.parse(text)
    } catch {
        // leave null
    }
    return { status: res.status, ok: res.ok, json, text }
}

async function waitForEmulatorsReady(childState, timeoutMs = 90000) {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
        if (childState.exited) {
            throw new Error(`firebase emulators:start exited prematurely with code ${childState.code ?? 'unknown'}`)
        }
        if (childState.bannerReady) {
            try {
                const hub = await fetchJson('http://127.0.0.1:4400/emulators')
                if (hub.ok && hub.json && typeof hub.json === 'object') {
                    const checks = []
                    for (const info of Object.values(hub.json)) {
                        if (info && typeof info === 'object' && typeof info.port === 'number') {
                            checks.push(checkTcpPort(info.host || '127.0.0.1', info.port))
                        }
                    }
                    if (checks.length > 0 && (await Promise.all(checks)).every(Boolean)) {
                        return
                    }
                }
            } catch {
                // Retry until deadline
            }
        }
        await new Promise(r => setTimeout(r, 400))
    }
    throw new Error(`Timed out after ${Math.round(timeoutMs / 1000)}s waiting for Firebase Emulators on 127.0.0.1`)
}

function isFirestoreDocActive(docJson) {
    if (!docJson || typeof docJson !== 'object' || !docJson.fields) {
        return false
    }
    const deletedField = docJson.fields.deleted
    return deletedField == null || 'nullValue' in deletedField
}

export async function inspectEmulatorSeedState({ fetchFn = fetch } = {}) {
    const fetchJsonWith = async (url, options) => {
        const res = await fetchFn(url, options)
        const text = await res.text()
        let json = null
        try {
            json = JSON.parse(text)
        } catch {
            // leave null
        }
        return { status: res.status, ok: res.ok, json, text }
    }

    const [authRes, lookupRes, fsRes, storageRes, prodPubRes, uMgrRes] = await Promise.all([
        fetchJsonWith(
            `http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts:query`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: 'Bearer owner'
                },
                body: '{}'
            }
        ),
        fetchJsonWith(
            `http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts:lookup`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: 'Bearer owner'
                },
                body: JSON.stringify({ email: ['demo@caddrive.com'] })
            }
        ).catch(() => ({ status: 0, ok: false, json: null, text: '' })),
        fetchJsonWith(
            `http://127.0.0.1:8080/v1/projects/${PROJECT_ID}/databases/(default)/documents/products?pageSize=1`,
            {
                headers: {
                    Authorization: 'Bearer owner'
                }
            }
        ),
        fetchFn(
            `http://127.0.0.1:9199/v0/b/${STORAGE_BUCKET}/o/ldraw-library%2Fldraw-index.json`
        ),
        fetchJsonWith(
            `http://127.0.0.1:8080/v1/projects/${PROJECT_ID}/databases/(default)/documents/products/prod-pub`,
            {
                headers: {
                    Authorization: 'Bearer owner'
                }
            }
        ),
        fetchJsonWith(
            `http://127.0.0.1:8080/v1/projects/${PROJECT_ID}/databases/(default)/documents/users/u-mgr`,
            {
                headers: {
                    Authorization: 'Bearer owner'
                }
            }
        )
    ])

    const authCount = Number(authRes.json?.recordsCount || authRes.json?.userInfo?.length || 0)
    const queriedDemo = Array.isArray(authRes.json?.userInfo)
        ? authRes.json.userInfo.find(u => String(u?.email || '').toLowerCase() === 'demo@caddrive.com')
        : null
    const lookedUpDemo = Array.isArray(lookupRes.json?.users)
        ? lookupRes.json.users.find(u => String(u?.email || '').toLowerCase() === 'demo@caddrive.com') || lookupRes.json.users[0]
        : null
    const demoUid = String(lookedUpDemo?.localId || queriedDemo?.localId || '') || null

    const firestoreHasProducts = Array.isArray(fsRes.json?.documents) && fsRes.json.documents.length > 0
    const storageHasLdrawIndex = storageRes.status === 200
    const hasRulesTestPollution = prodPubRes.ok || uMgrRes.ok

    let demoUserExists = false
    let demoPublicExists = false
    if (demoUid) {
        const [demoUserRes, demoPubRes] = await Promise.all([
            fetchJsonWith(
                `http://127.0.0.1:8080/v1/projects/${PROJECT_ID}/databases/(default)/documents/users/${encodeURIComponent(demoUid)}`,
                { headers: { Authorization: 'Bearer owner' } }
            ),
            fetchJsonWith(
                `http://127.0.0.1:8080/v1/projects/${PROJECT_ID}/databases/(default)/documents/users_public/${encodeURIComponent(demoUid)}`,
                { headers: { Authorization: 'Bearer owner' } }
            )
        ])
        demoUserExists = demoUserRes.ok && isFirestoreDocActive(demoUserRes.json)
        demoPublicExists = demoPubRes.ok && isFirestoreDocActive(demoPubRes.json)
    }

    const demoAuthValid = Boolean(demoUid) && demoUserExists && demoPublicExists

    return {
        authCount,
        firestoreHasProducts,
        storageHasLdrawIndex,
        demoUid,
        demoUserExists,
        demoPublicExists,
        hasRulesTestPollution,
        needsSeed:
            authCount === 0 ||
            !firestoreHasProducts ||
            !storageHasLdrawIndex ||
            !demoAuthValid ||
            hasRulesTestPollution
    }
}

function replaceDirSafely(sourceDir, targetDir) {
    rmSync(targetDir, { recursive: true, force: true })
    try {
        renameSync(sourceDir, targetDir)
    } catch {
        cpSync(sourceDir, targetDir, { recursive: true, force: true })
        rmSync(sourceDir, { recursive: true, force: true })
    }
}

export async function exportEmulatorSnapshot({
    hubUrl = 'http://127.0.0.1:4400',
    exportDir = EMULATOR_EXPORT_STAGING_DIR,
    fetchFn = fetch,
    mkdirSyncFn = mkdirSync,
    existsSyncFn = existsSync
} = {}) {
    mkdirSyncFn(exportDir, { recursive: true })
    const res = await fetchFn(`${hubUrl}/_admin/export`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            path: exportDir,
            initiatedBy: 'emulators:export'
        })
    })
    if (!res.ok) {
        const bodyText = await res.text().catch(() => '')
        throw new Error(`Emulator snapshot export failed (${res.status}): ${bodyText || 'unknown error'}`)
    }
    const metadataPath = join(exportDir, 'firebase-export-metadata.json')
    if (!existsSyncFn(metadataPath)) {
        throw new Error(`Emulator snapshot export succeeded without metadata file at ${metadataPath}`)
    }
}

async function seedAndExport(forceReseed) {
    const migrateArgs = [resolve(ROOT_DIR, 'scripts', 'migrate-to-firebase.mjs'), '--env', 'emulator']
    if (forceReseed) {
        migrateArgs.push('--force')
    }
    runSyncCommand(process.execPath, migrateArgs, 'Emulator migration seed', { shell: false })
    mkdirSync(resolve(ROOT_DIR, '.firebase'), { recursive: true })
    rmSync(EMULATOR_EXPORT_STAGING_DIR, { recursive: true, force: true })
    try {
        await exportEmulatorSnapshot({ exportDir: EMULATOR_EXPORT_STAGING_DIR })
        replaceDirSafely(EMULATOR_EXPORT_STAGING_DIR, EMULATOR_DATA_DIR)
    } finally {
        rmSync(EMULATOR_EXPORT_STAGING_DIR, { recursive: true, force: true })
    }
}

function waitWithTimeout(promise, timeoutMs) {
    return Promise.race([
        promise.then(() => true),
        new Promise(resolveTimer => {
            const timer = setTimeout(() => resolveTimer(false), timeoutMs)
            timer.unref()
        })
    ])
}

export async function main(argv = process.argv.slice(2)) {
    const opts = parseStartEmulatorsArgs(argv)
    if (process.env.CADDRIVE_PORTS_PRECHECKED !== '1') {
        const portCheck = await ensurePortsFreeOrClean(EMULATOR_PORTS, { prefix: '[emulators]' })
        if (!portCheck.ok) {
            process.exit(1)
        }
    }

    ensureFunctionsBuilt()
    mkdirSync(resolve(ROOT_DIR, '.firebase'), { recursive: true })
    rmSync(EMULATOR_TMP_DIR, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
    mkdirSync(EMULATOR_TMP_DIR, { recursive: true })

    const hasExportSnapshot = existsSync(join(EMULATOR_DATA_DIR, 'firebase-export-metadata.json'))
    const fbArgs = buildFirebaseEmulatorArgs(opts, hasExportSnapshot)
    const firebaseCli = resolveFirebaseCli()

    console.log(`[emulators] Starting: firebase ${fbArgs.join(' ')}`)
    const child = spawn(firebaseCli.command, [...firebaseCli.argsPrefix, ...fbArgs], {
        cwd: ROOT_DIR,
        stdio: ['ignore', 'pipe', 'pipe'],
        shell: firebaseCli.shell,
        env: buildIsolatedTempEnv(EMULATOR_TMP_DIR)
    })

    const childState = { exited: false, code: null, bannerReady: false }
    let outputTail = ''
    const handleOutput = (stream, chunk) => {
        stream.write(chunk)
        const text = chunk.toString('utf8').replace(ANSI_ESCAPE_RE, '')
        outputTail = (outputTail + text).slice(-4096)
        if (!childState.bannerReady && /All emulators ready/i.test(outputTail)) {
            childState.bannerReady = true
        }
    }
    child.stdout?.on('data', chunk => handleOutput(process.stdout, chunk))
    child.stderr?.on('data', chunk => handleOutput(process.stderr, chunk))

    const childExitPromise = new Promise(resolveExit => {
        child.once('exit', (code, signal) => {
            childState.exited = true
            childState.code = code
            resolveExit({ code, signal })
        })
    })

    let shutdownPromise = null
    const shutdown = (signal = 'SIGTERM') => {
        if (shutdownPromise) {
            return shutdownPromise
        }
        shutdownPromise = (async () => {
            if (childState.exited) {
                return
            }
            const isConsoleSignal = signal === 'SIGINT' || signal === 'SIGBREAK'
            if (process.platform !== 'win32') {
                try {
                    child.kill('SIGINT')
                } catch {
                    // ignore
                }
            }
            const graceMs = process.platform === 'win32'
                ? (isConsoleSignal ? 7000 : 800)
                : 8000
            const exitedGracefully = await waitWithTimeout(childExitPromise, graceMs)
            if (!exitedGracefully && !childState.exited && child.pid) {
                await killProcessTree(child.pid, { force: true })
                await waitWithTimeout(childExitPromise, 3000)
            }
        })()
        return shutdownPromise
    }

    const onSignal = sig => {
        void shutdown(sig)
    }
    const onMessage = msg => {
        if (msg && typeof msg === 'object' && msg.type === 'shutdown') {
            void shutdown(msg.signal || 'SIGTERM')
        }
    }
    process.on('SIGINT', () => onSignal('SIGINT'))
    process.on('SIGTERM', () => onSignal('SIGTERM'))
    process.on('SIGBREAK', () => onSignal('SIGBREAK'))
    process.on('SIGHUP', () => onSignal('SIGHUP'))
    process.on('message', onMessage)

    let exitCode = 0
    try {
        await waitForEmulatorsReady(childState)
        if (!opts.noSeed && !shutdownPromise) {
            const state = await inspectEmulatorSeedState()
            if (opts.reseed || state.needsSeed) {
                const forceReseed =
                    opts.reseed ||
                    state.hasRulesTestPollution ||
                    !state.demoUserExists ||
                    !state.demoPublicExists
                console.log(
                    `[emulators] Seeding local emulators (reseed=${opts.reseed}, force=${forceReseed}, auth=${state.authCount}, demoUid=${state.demoUid || 'missing'}, demoUser=${state.demoUserExists}, demoPublic=${state.demoPublicExists}, pollution=${state.hasRulesTestPollution}, products=${state.firestoreHasProducts}, ldrawIndex=${state.storageHasLdrawIndex})...`
                )
                await seedAndExport(forceReseed)
            } else {
                console.log(
                    `[emulators] Existing emulator data detected (auth=${state.authCount}, demoUid=${state.demoUid}, products=present, ldrawIndex=present).`
                )
            }
        }
        console.log('[emulators] Ready on 127.0.0.1 (UI :4000, Hosting :5000, Functions :5001, Firestore :8080, Auth :9099, Storage :9199).')
        const result = await childExitPromise
        exitCode = shutdownPromise ? 0 : (result.code ?? 0)
    } catch (err) {
        if (!shutdownPromise) {
            console.error('[emulators] Bootstrap error:', err instanceof Error ? err.message : err)
            exitCode = 1
        }
        await shutdown('SIGTERM')
    } finally {
        if (shutdownPromise) {
            await shutdownPromise
        }
        await cleanupCaddrivePortOwners(EMULATOR_PORTS, { prefix: '[emulators]' })
        try {
            rmSync(EMULATOR_TMP_DIR, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
        } catch {
            // ignore best-effort cleanup of isolated emulator temp directory
        }
    }

    process.exit(exitCode)
}

if (process.argv[1] && resolve(process.argv[1]) === __filename) {
    main().catch(err => {
        console.error('[emulators] Unexpected error:', err)
        process.exit(1)
    })
}