#!/usr/bin/env node
/* eslint-env node */
import { spawn, spawnSync } from 'node:child_process'
import net from 'node:net'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const ROOT_DIR = resolve(__filename, '..', '..')
const USE_SHELL = process.platform === 'win32'

const LOCAL_PORTS = [
    { port: 3002, service: 'productboard-frontend' },
    { port: 4000, service: 'Firebase Emulator UI' },
    { port: 4400, service: 'Firebase Emulator Hub' },
    { port: 5000, service: 'Firebase Hosting Emulator' },
    { port: 5001, service: 'Firebase Functions Emulator' },
    { port: 8080, service: 'Firebase Firestore Emulator' },
    { port: 9099, service: 'Firebase Auth Emulator' },
    { port: 9199, service: 'Firebase Storage Emulator' }
]

function checkPortFree(port, host = '127.0.0.1') {
    return new Promise(resolvePromise => {
        const server = net.createServer()
        server.unref()
        server.once('error', err => resolvePromise({ port, free: false, code: err.code }))
        server.listen(port, host, () => {
            server.close(() => resolvePromise({ port, free: true }))
        })
    })
}

async function ensureLocalPortsFree() {
    const checks = await Promise.all(LOCAL_PORTS.map(entry => checkPortFree(entry.port)))
    const busy = checks
        .filter(r => !r.free)
        .map(r => {
            const meta = LOCAL_PORTS.find(entry => entry.port === r.port)
            return `${r.port} (${meta?.service ?? 'unknown'}: ${r.code})`
        })
    if (busy.length > 0) {
        console.error('[dev:local] Cannot start because local Firebase/frontend ports are already in use:')
        for (const item of busy) {
            console.error(`  - ${item}`)
        }
        console.error('[dev:local] Stop lingering Firebase Emulator / Webpack dev processes and retry.')
        process.exit(1)
    }
}

function buildWorkerBundle() {
    console.log('[dev:local] Building productboard-worker assets for :3002...')
    const result = spawnSync('npm', ['run', 'build', '--workspace=productboard-worker'], {
        cwd: ROOT_DIR,
        stdio: 'inherit',
        shell: USE_SHELL
    })
    if (result.error) {
        throw result.error
    }
    if (result.status !== 0) {
        throw new Error(`productboard-worker build failed with exit code ${result.status ?? 'unknown'}`)
    }
}

async function main() {
    const argv = process.argv.slice(2)
    const skipWorkerBuild = argv.includes('--skip-worker-build')
    const emulatorArgs = argv.filter(arg => arg === '--reseed' || arg === '--no-seed')

    await ensureLocalPortsFree()
    if (!skipWorkerBuild) {
        buildWorkerBundle()
    }

    const emulatorsChild = spawn(
        process.execPath,
        [resolve(ROOT_DIR, 'scripts', 'start-emulators.mjs'), ...emulatorArgs],
        { cwd: ROOT_DIR, stdio: 'inherit' }
    )
    const frontendChild = spawn(
        'npm',
        ['run', 'dev', '--workspace=productboard-frontend'],
        { cwd: ROOT_DIR, stdio: 'inherit', shell: USE_SHELL }
    )

    const children = [
        { name: 'emulators', proc: emulatorsChild, exited: false },
        { name: 'frontend', proc: frontendChild, exited: false }
    ]

    let shuttingDown = false
    const shutdown = (signal = 'SIGINT') => {
        if (shuttingDown) {
            return
        }
        shuttingDown = true
        for (const item of children) {
            if (!item.exited) {
                try {
                    item.proc.kill(signal)
                } catch {
                    // ignore
                }
            }
        }
    }

    process.on('SIGINT', () => shutdown('SIGINT'))
    process.on('SIGTERM', () => shutdown('SIGTERM'))

    let finalCode = 0
    await Promise.all(
        children.map(
            item =>
                new Promise(resolveExit => {
                    item.proc.once('exit', code => {
                        item.exited = true
                        if (!shuttingDown) {
                            finalCode = code ?? 0
                            console.error(`[dev:local] ${item.name} exited with code ${finalCode}; stopping remaining processes...`)
                            shutdown('SIGINT')
                        }
                        resolveExit()
                    })
                })
        )
    )

    process.exit(finalCode)
}

main().catch(err => {
    console.error('[dev:local] Unexpected error:', err)
    process.exit(1)
})
