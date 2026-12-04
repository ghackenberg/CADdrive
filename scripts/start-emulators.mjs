#!/usr/bin/env node
/* eslint-env node */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import net from 'node:net'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const ROOT_DIR = resolve(__filename, '..', '..')
const EMULATOR_DATA_REL = './.firebase/emulator-data'
const EMULATOR_DATA_DIR = resolve(ROOT_DIR, '.firebase', 'emulator-data')
const PROJECT_ID = 'caddrive-dev'
const STORAGE_BUCKET = 'caddrive-dev.firebasestorage.app'
const USE_SHELL = process.platform === 'win32'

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

function runSyncCommand(cmd, args, label) {
    const result = spawnSync(cmd, args, {
        cwd: ROOT_DIR,
        stdio: 'inherit',
        shell: USE_SHELL
    })
    if (result.error) {
        throw result.error
    }
    if (result.status !== 0) {
        throw new Error(`${label} failed with exit code ${result.status ?? 'unknown'}`)
    }
}

function ensureFunctionsBuilt() {
    const functionsEntry = resolve(ROOT_DIR, 'packages', 'functions', 'lib', 'index.js')
    if (existsSync(functionsEntry)) {
        return
    }
    console.log('[emulators] Missing packages/functions/lib/index.js — building productboard-functions...')
    runSyncCommand('npm', ['run', 'build', '--workspace=productboard-functions'], 'productboard-functions build')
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
        try {
            const hub = await fetchJson('http://127.0.0.1:4400/emulators')
            if (hub.ok && hub.json) {
                const [authOpen, fsOpen, storageOpen, fnOpen] = await Promise.all([
                    checkTcpPort('127.0.0.1', 9099),
                    checkTcpPort('127.0.0.1', 8080),
                    checkTcpPort('127.0.0.1', 9199),
                    checkTcpPort('127.0.0.1', 5001)
                ])
                if (authOpen && fsOpen && storageOpen && fnOpen) {
                    return
                }
            }
        } catch {
            // Retry until deadline
        }
        await new Promise(r => setTimeout(r, 750))
    }
    throw new Error(`Timed out after ${Math.round(timeoutMs / 1000)}s waiting for Firebase Emulators on 127.0.0.1`)
}

export async function inspectEmulatorSeedState() {
    const authRes = await fetchJson(
        `http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts:query`,
        {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: 'Bearer owner'
            },
            body: '{}'
        }
    )
    const authCount = Number(authRes.json?.recordsCount || authRes.json?.userInfo?.length || 0)

    const fsRes = await fetchJson(
        `http://127.0.0.1:8080/v1/projects/${PROJECT_ID}/databases/(default)/documents/products?pageSize=1`,
        {
            headers: {
                Authorization: 'Bearer owner'
            }
        }
    )
    const firestoreHasProducts = Array.isArray(fsRes.json?.documents) && fsRes.json.documents.length > 0

    const storageRes = await fetch(
        `http://127.0.0.1:9199/v0/b/${STORAGE_BUCKET}/o/ldraw-library%2Fldraw-index.json`
    )
    const storageHasLdrawIndex = storageRes.status === 200

    return {
        authCount,
        firestoreHasProducts,
        storageHasLdrawIndex,
        needsSeed: authCount === 0 || !firestoreHasProducts || !storageHasLdrawIndex
    }
}

function seedAndExport(forceReseed) {
    const migrateArgs = [resolve(ROOT_DIR, 'scripts', 'migrate-to-firebase.mjs'), '--env', 'emulator']
    if (forceReseed) {
        migrateArgs.push('--force')
    }
    runSyncCommand(process.execPath, migrateArgs, 'Emulator migration seed')
    mkdirSync(resolve(ROOT_DIR, '.firebase'), { recursive: true })
    runSyncCommand(
        'firebase',
        ['emulators:export', EMULATOR_DATA_REL, '--force'],
        'Emulator snapshot export'
    )
}

export async function main(argv = process.argv.slice(2)) {
    const opts = parseStartEmulatorsArgs(argv)
    ensureFunctionsBuilt()
    mkdirSync(resolve(ROOT_DIR, '.firebase'), { recursive: true })

    const hasExportSnapshot = existsSync(join(EMULATOR_DATA_DIR, 'firebase-export-metadata.json'))
    const fbArgs = ['emulators:start']
    if (hasExportSnapshot && !opts.reseed) {
        fbArgs.push(`--import=${EMULATOR_DATA_REL}`)
    }
    fbArgs.push(`--export-on-exit=${EMULATOR_DATA_REL}`, ...opts.extraArgs)

    console.log(`[emulators] Starting: firebase ${fbArgs.join(' ')}`)
    const child = spawn('firebase', fbArgs, {
        cwd: ROOT_DIR,
        stdio: 'inherit',
        shell: USE_SHELL
    })

    const childState = { exited: false, code: null }
    const childExitPromise = new Promise(resolveExit => {
        child.once('exit', (code, signal) => {
            childState.exited = true
            childState.code = code
            resolveExit({ code, signal })
        })
    })

    let shuttingDown = false
    const shutdown = signal => {
        if (shuttingDown) {
            return
        }
        shuttingDown = true
        if (!childState.exited) {
            try {
                child.kill(signal)
            } catch {
                // ignore
            }
        }
    }
    process.on('SIGINT', () => shutdown('SIGINT'))
    process.on('SIGTERM', () => shutdown('SIGTERM'))

    try {
        await waitForEmulatorsReady(childState)
        if (!opts.noSeed) {
            const state = await inspectEmulatorSeedState()
            if (opts.reseed || state.needsSeed) {
                console.log(
                    `[emulators] Seeding local emulators (reseed=${opts.reseed}, auth=${state.authCount}, products=${state.firestoreHasProducts}, ldrawIndex=${state.storageHasLdrawIndex})...`
                )
                seedAndExport(opts.reseed)
            } else {
                console.log(
                    `[emulators] Existing emulator data detected (auth=${state.authCount}, products=present, ldrawIndex=present).`
                )
            }
        }
        console.log('[emulators] Ready on 127.0.0.1 (UI :4000, Hosting :5000, Functions :5001, Firestore :8080, Auth :9099, Storage :9199).')
    } catch (err) {
        console.error('[emulators] Bootstrap error:', err instanceof Error ? err.message : err)
        shutdown('SIGTERM')
        await childExitPromise
        process.exit(1)
    }

    const { code } = await childExitPromise
    process.exit(code ?? 0)
}

if (process.argv[1] && resolve(process.argv[1]) === __filename) {
    main().catch(err => {
        console.error('[emulators] Unexpected error:', err)
        process.exit(1)
    })
}
