/* eslint-env node */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { parseDevLocalArgs, resolveWebpackCli } from './dev-local.mjs'
import {
    EMULATOR_PORTS,
    FRONTEND_PORT,
    LOCAL_DEV_PORTS,
    WORKER_PORT,
    checkPortFree,
    classifyPortOwners,
    cleanupCaddrivePortOwners,
    containsRepoPath,
    ensurePortsFreeOrClean,
    parseNetstatOutput,
    parsePortUtilsArgs
} from './port-utils.mjs'
import {
    EMULATOR_TMP_DIR,
    buildFirebaseEmulatorArgs,
    buildIsolatedTempEnv,
    exportEmulatorSnapshot,
    inspectEmulatorSeedState,
    parseStartEmulatorsArgs,
    resolveFirebaseCli
} from './start-emulators.mjs'
import {
    buildRulesEmulatorConfig,
    buildRulesEmulatorEnv
} from '../packages/functions/test/run-tests.mjs'

const __filename = fileURLToPath(import.meta.url)
const ROOT_DIR = resolve(__filename, '..', '..')
const WIN_ROOT = 'C:\\Users\\P28500\\Desktop\\Repositories\\CADdrive'

function listenOnHost(host, ipv6Only = host === '::') {
    return new Promise((resolvePromise, rejectPromise) => {
        const server = net.createServer()
        server.unref()
        server.once('error', rejectPromise)
        server.listen({ port: 0, host, ipv6Only }, () => {
            const addr = server.address()
            resolvePromise({ server, port: typeof addr === 'object' && addr ? addr.port : 0 })
        })
    })
}

function closeServer(server) {
    return new Promise(resolvePromise => {
        server.close(() => resolvePromise())
    })
}

test('port constants match firebase.json emulators and frontend/worker ports', () => {
    assert.equal(FRONTEND_PORT, 3002)
    assert.equal(WORKER_PORT, 3005)
    assert.ok(LOCAL_DEV_PORTS.includes(FRONTEND_PORT))

    const firebaseJson = JSON.parse(readFileSync(resolve(ROOT_DIR, 'firebase.json'), 'utf8'))
    const expectedEmulatorPorts = []
    for (const [name, cfg] of Object.entries(firebaseJson.emulators || {})) {
        if (cfg && typeof cfg === 'object' && typeof cfg.port === 'number' && cfg.enabled !== false) {
            expectedEmulatorPorts.push({ name, port: cfg.port })
        }
    }

    assert.ok(expectedEmulatorPorts.length > 0, 'firebase.json must define emulator ports')
    for (const { name, port } of expectedEmulatorPorts) {
        assert.ok(EMULATOR_PORTS.includes(port), `EMULATOR_PORTS missing ${name} port ${port}`)
        assert.ok(LOCAL_DEV_PORTS.includes(port), `LOCAL_DEV_PORTS missing ${name} port ${port}`)
    }
    assert.equal(LOCAL_DEV_PORTS.length, EMULATOR_PORTS.length + 1)
})

test('checkPortFree detects 127.0.0.1 and :: listeners and reports free after close', async t => {
    const v4 = await listenOnHost('127.0.0.1')
    try {
        const busy = await checkPortFree(v4.port)
        assert.equal(busy.free, false)
        assert.ok(busy.busyHosts.some(h => h.host === '127.0.0.1'))
    } finally {
        await closeServer(v4.server)
    }
    const afterV4 = await checkPortFree(v4.port)
    assert.equal(afterV4.free, true)

    let v6 = null
    try {
        v6 = await listenOnHost('::')
    } catch (err) {
        if (err?.code === 'EAFNOSUPPORT' || err?.code === 'EADDRNOTAVAIL') {
            t.diagnostic('IPv6 :: unavailable on host; skipping :: bind check')
            return
        }
        throw err
    }

    try {
        const busyV6 = await checkPortFree(v6.port)
        assert.equal(busyV6.free, false)
        assert.ok(busyV6.busyHosts.some(h => h.host === '::' || h.host === '::1'))
    } finally {
        await closeServer(v6.server)
    }
    const afterV6 = await checkPortFree(v6.port)
    assert.equal(afterV6.free, true)

    const v6Dual = await listenOnHost('::', false)
    try {
        const busyDual = await checkPortFree(v6Dual.port)
        assert.equal(busyDual.free, false)
        assert.ok(busyDual.busyHosts.some(h => h.host === '::' || h.host === '::1'))
    } finally {
        await closeServer(v6Dual.server)
    }
    const afterDual = await checkPortFree(v6Dual.port)
    assert.equal(afterDual.free, true)
})

test('containsRepoPath enforces path boundaries', () => {
    assert.equal(containsRepoPath(`"node" "${WIN_ROOT}\\node_modules\\webpack\\bin\\webpack.js"`, WIN_ROOT), true)
    assert.equal(containsRepoPath(`"node" "${WIN_ROOT}-copy\\node_modules\\webpack\\bin\\webpack.js"`, WIN_ROOT), false)
    assert.equal(containsRepoPath('C:\\Users\\P28500\\Desktop\\Repositories\\CADdrive\\firestore.rules', WIN_ROOT), true)
})

test('classifyPortOwners identifies orphaned CADdrive webpack & emulator trees with wrapper promotion', () => {
    const listeners = [
        { port: 3002, localAddress: '::', pid: 20948 },
        { port: 4000, localAddress: '127.0.0.1', pid: 28444 },
        { port: 8080, localAddress: '127.0.0.1', pid: 948 }
    ]
    const processes = [
        {
            pid: 1652,
            ppid: 13124,
            name: 'node.exe',
            cmd: '"C:\\Program Files\\nodejs\\node.exe" "C:\\Users\\P28500\\AppData\\Roaming\\npm\\node_modules\\npm\\bin\\npm-cli.js" run dev --workspace=productboard-frontend',
            exe: 'C:\\Program Files\\nodejs\\node.exe'
        },
        {
            pid: 27684,
            ppid: 1652,
            name: 'cmd.exe',
            cmd: 'C:\\WINDOWS\\system32\\cmd.exe /d /s /c webpack serve --config webpack.dev.js',
            exe: 'C:\\WINDOWS\\system32\\cmd.exe'
        },
        {
            pid: 20948,
            ppid: 27684,
            name: 'node.exe',
            cmd: `"node" "${WIN_ROOT}\\node_modules\\.bin\\..\\webpack\\bin\\webpack.js" serve --config webpack.dev.js`,
            exe: 'C:\\Program Files\\nodejs\\node.exe'
        },
        {
            pid: 28444,
            ppid: 5636,
            name: 'node.exe',
            cmd: '"node" "C:\\Users\\P28500\\AppData\\Roaming\\npm\\node_modules\\firebase-tools\\lib\\bin\\firebase.js" emulators:start --import=./.firebase/emulator-data --export-on-exit=./.firebase/emulator-data',
            exe: 'C:\\Program Files\\nodejs\\node.exe'
        },
        {
            pid: 948,
            ppid: 28444,
            name: 'java.exe',
            cmd: `"C:\\Program Files\\Java\\jdk-23\\bin\\java.exe" -jar C:\\Users\\P28500\\.cache\\firebase\\emulators\\cloud-firestore-emulator-v1.22.0.jar --host 127.0.0.1 --port 8080 --project_id caddrive-dev --rules ${WIN_ROOT}\\firestore.rules`,
            exe: 'C:\\Program Files\\Java\\jdk-23\\bin\\java.exe'
        }
    ]

    const result = classifyPortOwners(listeners, processes, WIN_ROOT, 99999)
    assert.equal(result.foreign.length, 0)
    assert.equal(result.unknown.length, 0)
    assert.deepEqual(
        result.caddrive.map(p => p.pid).sort((a, b) => a - b),
        [948, 1652, 20948, 27684, 28444]
    )
    assert.deepEqual(result.rootPids.sort((a, b) => a - b), [1652, 28444])
})

test('classifyPortOwners refuses foreign checkouts, foreign firebase projects, unrelated tools, and self-ancestors', () => {
    const listeners = [
        { port: 3002, localAddress: '::', pid: 4001 },
        { port: 4000, localAddress: '127.0.0.1', pid: 4002 },
        { port: 8080, localAddress: '127.0.0.1', pid: 4003 },
        { port: 5000, localAddress: '127.0.0.1', pid: 4004 },
        { port: 5001, localAddress: '127.0.0.1', pid: 4005 },
        { port: 9199, localAddress: '127.0.0.1', pid: 88888 }
    ]
    const processes = [
        {
            pid: 4001,
            ppid: 100,
            name: 'node.exe',
            cmd: '"node" "C:\\Users\\P28500\\Desktop\\Repositories\\CADdrive-copy\\node_modules\\webpack\\bin\\webpack.js" serve'
        },
        {
            pid: 4002,
            ppid: 100,
            name: 'node.exe',
            cmd: '"node" "C:\\Users\\P28500\\AppData\\Roaming\\npm\\node_modules\\firebase-tools\\lib\\bin\\firebase.js" emulators:start --import=./.firebase/emulator-data'
        },
        {
            pid: 4003,
            ppid: 4002,
            name: 'java.exe',
            cmd: '"java" -jar cloud-firestore-emulator.jar --project_id other-project --rules C:\\Users\\P28500\\Desktop\\Repositories\\OtherApp\\firestore.rules'
        },
        {
            pid: 4004,
            ppid: 100,
            name: 'python.exe',
            cmd: 'python -m http.server 5000'
        },
        {
            pid: 4005,
            ppid: 700,
            name: 'node.exe',
            cmd: `"node" "${WIN_ROOT}\\node_modules\\webpack\\bin\\webpack.js"`
        },
        {
            pid: 700,
            ppid: 600,
            name: 'powershell.exe',
            cmd: 'powershell.exe -NoProfile'
        },
        {
            pid: 500,
            ppid: 4005,
            name: 'node.exe',
            cmd: `"node" "${WIN_ROOT}\\scripts\\dev-scripts.test.mjs"`
        },
        {
            pid: 4010,
            ppid: 100,
            name: 'node.exe',
            cmd: '"node" "D:\\My Projects\\OtherApp\\node_modules\\webpack\\bin\\webpack.js" serve'
        }
    ]
    listeners.push({ port: 3005, localAddress: '127.0.0.1', pid: 4010 })

    const result = classifyPortOwners(listeners, processes, WIN_ROOT, 500)
    assert.equal(result.caddrive.length, 0)
    assert.equal(result.rootPids.length, 0)
    assert.deepEqual(
        result.foreign.map(f => f.pid).sort((a, b) => a - b),
        [4001, 4002, 4003, 4004, 4005, 4010]
    )
    assert.deepEqual(result.unknown.map(u => u.pid), [88888])
})

test('classifyPortOwners never promotes interactive shells above CADdrive child', () => {
    const listeners = [{ port: 3002, localAddress: '::', pid: 222 }]
    const processes = [
        { pid: 111, ppid: 1, name: 'powershell.exe', cmd: 'powershell.exe -NoProfile' },
        {
            pid: 222,
            ppid: 111,
            name: 'node.exe',
            cmd: `"node" "${WIN_ROOT}\\node_modules\\webpack\\bin\\webpack.js" serve --config webpack.dev.js`
        }
    ]
    const result = classifyPortOwners(listeners, processes, WIN_ROOT, 999)
    assert.deepEqual(result.caddrive.map(c => c.pid), [222])
    assert.deepEqual(result.rootPids, [222])
})

test('ensurePortsFreeOrClean cleans CADdrive orphans and refuses foreign owners', async () => {
    const logs = []
    const silentLogger = { log: msg => logs.push(msg), error: msg => logs.push(msg) }

    // Fast path: free ports
    const fastRes = await ensurePortsFreeOrClean([3002], {
        checkPortFree: async port => ({ port, free: true, busyHosts: [] }),
        inspectPortOwners: async () => {
            throw new Error('must not inspect when ports are free')
        },
        logger: silentLogger
    })
    assert.equal(fastRes.ok, true)
    assert.deepEqual(fastRes.cleanedPids, [])

    // CADdrive orphan cleanup path
    const killed = []
    let cleaned = false
    const cleanRes = await ensurePortsFreeOrClean([3002], {
        rootDir: WIN_ROOT,
        selfPid: 99999,
        checkPortFree: async port => ({
            port,
            free: cleaned,
            busyHosts: cleaned ? [] : [{ host: '::', code: 'EADDRINUSE' }],
            code: cleaned ? undefined : 'EADDRINUSE'
        }),
        inspectPortOwners: async () => ({
            listeners: [{ port: 3002, localAddress: '::', pid: 202 }],
            processes: [
                { pid: 201, ppid: 1, name: 'cmd.exe', cmd: 'cmd.exe /c webpack serve --config webpack.dev.js' },
                {
                    pid: 202,
                    ppid: 201,
                    name: 'node.exe',
                    cmd: `"node" "${WIN_ROOT}\\node_modules\\webpack\\bin\\webpack.js" serve`
                }
            ]
        }),
        killProcessTree: async pid => {
            killed.push(pid)
            cleaned = true
            return true
        },
        logger: silentLogger
    })
    assert.equal(cleanRes.ok, true)
    assert.deepEqual(killed, [201])

    // Foreign blocker path
    const foreignKilled = []
    const foreignRes = await ensurePortsFreeOrClean([8080], {
        rootDir: WIN_ROOT,
        selfPid: 99999,
        checkPortFree: async port => ({ port, free: false, busyHosts: [{ host: '127.0.0.1', code: 'EADDRINUSE' }] }),
        inspectPortOwners: async () => ({
            listeners: [{ port: 8080, localAddress: '127.0.0.1', pid: 303 }],
            processes: [{ pid: 303, ppid: 1, name: 'python.exe', cmd: 'python -m http.server 8080' }]
        }),
        killProcessTree: async pid => {
            foreignKilled.push(pid)
            return true
        },
        logger: silentLogger
    })
    assert.equal(foreignRes.ok, false)
    assert.equal(foreignKilled.length, 0)
    assert.equal(foreignRes.foreignOwners.length, 1)

    // Post-exit cleanup leaves foreign untouched and kills CADdrive
    const postKilled = []
    let postCleaned = false
    const postRes = await cleanupCaddrivePortOwners([3002], {
        rootDir: WIN_ROOT,
        selfPid: 99999,
        checkPortFree: async port => ({ port, free: postCleaned, busyHosts: [] }),
        inspectPortOwners: async () => ({
            listeners: [{ port: 3002, localAddress: '::', pid: 404 }],
            processes: [
                {
                    pid: 404,
                    ppid: 1,
                    name: 'node.exe',
                    cmd: `"node" "${WIN_ROOT}\\node_modules\\webpack\\bin\\webpack.js" serve`
                }
            ]
        }),
        killProcessTree: async pid => {
            postKilled.push(pid)
            postCleaned = true
            return true
        },
        logger: silentLogger
    })
    assert.deepEqual(postKilled, [404])
    assert.equal(postRes.remainingBusy.length, 0)
})

test('parseNetstatOutput and CLI argument parsers work reliably', () => {
    const netstatSample = [
        '  TCP    127.0.0.1:8080         0.0.0.0:0              LISTENING       948',
        '  TCP    127.0.0.1:8080         127.0.0.1:51234        ESTABLISHED     948',
        '  TCP    [::]:3002              [::]:0                 LISTENING       20948',
        '  TCP    0.0.0.0:135            0.0.0.0:0              LISTENING       1111'
    ].join('\r\n')
    assert.deepEqual(parseNetstatOutput(netstatSample, [3002, 8080]), [
        { port: 8080, localAddress: '127.0.0.1', pid: 948 },
        { port: 3002, localAddress: '::', pid: 20948 }
    ])

    assert.deepEqual(parsePortUtilsArgs(['--ensure-ports', '3002,3005']), {
        mode: 'ensure',
        ports: [3002, 3005]
    })
    assert.deepEqual(parsePortUtilsArgs(['--ensure-ports=3002']), {
        mode: 'ensure',
        ports: [3002]
    })
    assert.deepEqual(parsePortUtilsArgs(['--cleanup-caddrive', '8080', '9150']), {
        mode: 'cleanup',
        ports: [8080, 9150]
    })

    assert.deepEqual(parseDevLocalArgs(['--skip-worker-build', '--reseed', '--unknown']), {
        skipWorkerBuild: true,
        emulatorArgs: ['--reseed']
    })

    const emuOpts = parseStartEmulatorsArgs(['--no-seed', '--only', 'firestore'])
    assert.deepEqual(emuOpts, { reseed: false, noSeed: true, extraArgs: ['--only', 'firestore'] })
    assert.deepEqual(buildFirebaseEmulatorArgs(emuOpts, true), [
        '--project=caddrive-dev',
        'emulators:start',
        '--import=./.firebase/emulator-data',
        '--export-on-exit=./.firebase/emulator-data',
        '--only',
        'firestore'
    ])
})

test('CLI resolvers prefer direct node scripts and fall back cleanly when missing', () => {
    const fbDirect = resolveFirebaseCli({
        rootDir: 'C:\\repo',
        env: { APPDATA: 'C:\\Users\\test\\AppData\\Roaming', PATH: '' },
        existsSyncFn: p => p.replace(/\\/g, '/').endsWith('firebase-tools/lib/bin/firebase.js'),
        execPath: 'C:\\node.exe',
        platform: 'win32'
    })
    assert.equal(fbDirect.command, 'C:\\node.exe')
    assert.equal(fbDirect.shell, false)
    assert.equal(fbDirect.argsPrefix.length, 1)

    const fbFallback = resolveFirebaseCli({
        rootDir: 'C:\\repo',
        env: {},
        existsSyncFn: () => false,
        execPath: 'C:\\node.exe',
        platform: 'win32'
    })
    assert.equal(fbFallback.command, 'firebase')
    assert.equal(fbFallback.shell, true)
    assert.deepEqual(fbFallback.argsPrefix, [])

    const wpDirect = resolveWebpackCli({
        rootDir: 'C:\\repo',
        existsSyncFn: () => true,
        execPath: 'C:\\node.exe',
        platform: 'win32'
    })
    assert.equal(wpDirect.command, 'C:\\node.exe')
    assert.equal(wpDirect.shell, false)
    assert.ok(wpDirect.cwd.endsWith('frontend'))

    const wpFallback = resolveWebpackCli({
        rootDir: 'C:\\repo',
        existsSyncFn: () => false,
        execPath: 'C:\\node.exe',
        platform: 'win32'
    })
    assert.equal(wpFallback.command, 'npm')
    assert.equal(wpFallback.shell, true)
})

function createMockFetch({
    authAccounts = [{ localId: 'demo-user', email: 'demo@caddrive.com' }],
    demoUserDoc = { fields: { userId: { stringValue: 'demo-user' }, deleted: { nullValue: null } } },
    demoPublicDoc = { fields: { userId: { stringValue: 'demo-user' }, deleted: { nullValue: null } } },
    hasProducts = true,
    hasLdrawIndex = true,
    hasProdPub = false,
    hasUMgr = false
} = {}) {
    const jsonRes = (status, body) => ({
        status,
        ok: status >= 200 && status < 300,
        async text() {
            return JSON.stringify(body)
        }
    })
    return async (url, options = {}) => {
        if (url.includes('/accounts:query')) {
            return jsonRes(200, { recordsCount: authAccounts.length, userInfo: authAccounts })
        }
        if (url.includes('/accounts:lookup')) {
            const parsed = JSON.parse(options.body || '{}')
            const target = String(parsed.email?.[0] || '').toLowerCase()
            const matched = authAccounts.filter(a => String(a.email || '').toLowerCase() === target)
            return jsonRes(200, { users: matched })
        }
        if (url.includes('/documents/products?pageSize=1')) {
            return jsonRes(200, { documents: hasProducts ? [{ name: 'products/demo-product' }] : [] })
        }
        if (url.includes('ldraw-library%2Fldraw-index.json')) {
            return jsonRes(hasLdrawIndex ? 200 : 404, {})
        }
        if (url.endsWith('/documents/products/prod-pub')) {
            return hasProdPub ? jsonRes(200, { fields: { productId: { stringValue: 'prod-pub' } } }) : jsonRes(404, {})
        }
        if (url.endsWith('/documents/users/u-mgr')) {
            return hasUMgr ? jsonRes(200, { fields: { userId: { stringValue: 'u-mgr' } } }) : jsonRes(404, {})
        }
        const demoUser = authAccounts.find(a => String(a.email || '').toLowerCase() === 'demo@caddrive.com')
        if (demoUser && url.endsWith(`/documents/users/${encodeURIComponent(demoUser.localId)}`)) {
            return demoUserDoc ? jsonRes(200, demoUserDoc) : jsonRes(404, {})
        }
        if (demoUser && url.endsWith(`/documents/users_public/${encodeURIComponent(demoUser.localId)}`)) {
            return demoPublicDoc ? jsonRes(200, demoPublicDoc) : jsonRes(404, {})
        }
        return jsonRes(404, {})
    }
}

test('inspectEmulatorSeedState validates healthy demo auth/firestore mapping and flags missing or polluted states', async () => {
    const healthy = await inspectEmulatorSeedState({ fetchFn: createMockFetch() })
    assert.equal(healthy.needsSeed, false)
    assert.equal(healthy.demoUid, 'demo-user')
    assert.equal(healthy.demoUserExists, true)
    assert.equal(healthy.demoPublicExists, true)
    assert.equal(healthy.hasRulesTestPollution, false)

    const missingDemoAuth = await inspectEmulatorSeedState({
        fetchFn: createMockFetch({
            authAccounts: [{ localId: 'other-user', email: 'other@caddrive.com' }]
        })
    })
    assert.equal(missingDemoAuth.demoUid, null)
    assert.equal(missingDemoAuth.needsSeed, true)

    const missingDemoFirestore = await inspectEmulatorSeedState({
        fetchFn: createMockFetch({
            demoUserDoc: null
        })
    })
    assert.equal(missingDemoFirestore.demoUid, 'demo-user')
    assert.equal(missingDemoFirestore.demoUserExists, false)
    assert.equal(missingDemoFirestore.needsSeed, true)

    const softDeletedDemoUser = await inspectEmulatorSeedState({
        fetchFn: createMockFetch({
            demoUserDoc: { fields: { userId: { stringValue: 'demo-user' }, deleted: { integerValue: '1700000000' } } }
        })
    })
    assert.equal(softDeletedDemoUser.demoUserExists, false)
    assert.equal(softDeletedDemoUser.needsSeed, true)

    const missingDemoPublic = await inspectEmulatorSeedState({
        fetchFn: createMockFetch({
            demoPublicDoc: null
        })
    })
    assert.equal(missingDemoPublic.demoPublicExists, false)
    assert.equal(missingDemoPublic.needsSeed, true)

    const polluted = await inspectEmulatorSeedState({
        fetchFn: createMockFetch({
            hasProdPub: true
        })
    })
    assert.equal(polluted.hasRulesTestPollution, true)
    assert.equal(polluted.needsSeed, true)
})

test('exportEmulatorSnapshot posts directly to Emulator Hub without Origin header and verifies metadata', async () => {
    const calls = []
    await exportEmulatorSnapshot({
        hubUrl: 'http://127.0.0.1:4400',
        exportDir: 'C:\\tmp\\emu-export',
        mkdirSyncFn: () => {},
        existsSyncFn: path => path.endsWith('firebase-export-metadata.json'),
        fetchFn: async (url, options) => {
            calls.push({ url, options })
            return {
                ok: true,
                status: 200,
                async text() {
                    return '{"message":"OK"}'
                }
            }
        }
    })
    assert.equal(calls.length, 1)
    assert.equal(calls[0].url, 'http://127.0.0.1:4400/_admin/export')
    assert.equal(calls[0].options.method, 'POST')
    assert.equal(calls[0].options.headers.origin, undefined)
    assert.deepEqual(JSON.parse(calls[0].options.body), {
        path: 'C:\\tmp\\emu-export',
        initiatedBy: 'emulators:export'
    })

    await assert.rejects(
        () =>
            exportEmulatorSnapshot({
                exportDir: 'C:\\tmp\\emu-export',
                mkdirSyncFn: () => {},
                existsSyncFn: () => false,
                fetchFn: async () => ({
                    ok: true,
                    status: 200,
                    async text() {
                        return '{}'
                    }
                })
            }),
        /without metadata file/
    )
})

test('buildIsolatedTempEnv and buildRulesEmulatorEnv isolate TEMP, TMP, and TMPDIR cleanly', () => {
    const baseEnv = {
        PATH: 'C:\\Windows\\System32',
        Temp: 'C:\\Users\\test\\AppData\\Local\\Temp',
        TMP: 'C:\\Users\\test\\AppData\\Local\\Temp',
        tmpdir: '/tmp',
        UNUSED: undefined
    }

    const devEnv = buildIsolatedTempEnv(EMULATOR_TMP_DIR, baseEnv)
    assert.equal(EMULATOR_TMP_DIR, resolve(ROOT_DIR, '.firebase', 'emulator-tmp'))
    assert.equal(devEnv.TEMP, EMULATOR_TMP_DIR)
    assert.equal(devEnv.TMP, EMULATOR_TMP_DIR)
    assert.equal(devEnv.TMPDIR, EMULATOR_TMP_DIR)
    assert.equal(devEnv.Temp, undefined)
    assert.equal(devEnv.tmpdir, undefined)
    assert.equal('UNUSED' in devEnv, false)
    assert.equal(devEnv.PATH, 'C:\\Windows\\System32')

    const rulesTmpDir = 'C:\\isolated\\rules-tmp-123'
    const rulesEnv = buildRulesEmulatorEnv(rulesTmpDir, baseEnv)
    assert.equal(rulesEnv.TEMP, rulesTmpDir)
    assert.equal(rulesEnv.TMP, rulesTmpDir)
    assert.equal(rulesEnv.TMPDIR, rulesTmpDir)
    assert.equal(rulesEnv.CADDRIVE_ISOLATED_RULES_EMULATORS, '1')
    assert.equal(rulesEnv.Temp, undefined)
    assert.equal(rulesEnv.tmpdir, undefined)

    const cfg = buildRulesEmulatorConfig({
        repoRoot: WIN_ROOT,
        firestorePort: 18080,
        websocketPort: 19150,
        storagePort: 19199,
        hubPort: 14400,
        loggingPort: 14500
    })
    assert.equal(cfg.firestore.rules, resolve(WIN_ROOT, 'firestore.rules'))
    assert.equal(cfg.storage.rules, resolve(WIN_ROOT, 'storage.rules'))
    assert.equal(cfg.emulators.firestore.port, 18080)
    assert.equal(cfg.emulators.firestore.websocketPort, 19150)
    assert.equal(cfg.emulators.storage.port, 19199)
    assert.equal(cfg.emulators.hub.port, 14400)
    assert.equal(cfg.emulators.logging.port, 14500)
    assert.equal(cfg.emulators.ui.enabled, false)
    assert.equal(cfg.emulators.singleProjectMode, true)

    assert.throws(() => buildIsolatedTempEnv('', baseEnv), /tempDir is required/)
})

test('child Node process resolves os.tmpdir() inside isolated rules temp directory', () => {
    const isolatedDir = mkdtempSync(join(tmpdir(), 'caddrive-test-isolated-tmpdir-'))
    try {
        const res = spawnSync(
            process.execPath,
            ['-e', 'process.stdout.write(require("node:os").tmpdir())'],
            {
                env: buildRulesEmulatorEnv(isolatedDir),
                encoding: 'utf8'
            }
        )
        assert.equal(res.status, 0, res.stderr)
        assert.equal(resolve(res.stdout.trim()), resolve(isolatedDir))
    } finally {
        rmSync(isolatedDir, { recursive: true, force: true })
    }
})