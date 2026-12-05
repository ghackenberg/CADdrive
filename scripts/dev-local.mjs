#!/usr/bin/env node
/* eslint-env node */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
    LOCAL_DEV_PORT_ENTRIES,
    cleanupCaddrivePortOwners,
    ensurePortsFreeOrClean,
    killProcessTree
} from './port-utils.mjs'

const __filename = fileURLToPath(import.meta.url)
const ROOT_DIR = resolve(__filename, '..', '..')
const USE_SHELL = process.platform === 'win32'

export function parseDevLocalArgs(argv) {
    return {
        skipWorkerBuild: argv.includes('--skip-worker-build'),
        emulatorArgs: argv.filter(arg => arg === '--reseed' || arg === '--no-seed')
    }
}

export function resolveWebpackCli({
    rootDir = ROOT_DIR,
    existsSyncFn = existsSync,
    execPath = process.execPath,
    platform = process.platform
} = {}) {
    const webpackScript = resolve(rootDir, 'node_modules', 'webpack', 'bin', 'webpack.js')
    if (existsSyncFn(webpackScript)) {
        return {
            command: execPath,
            args: [webpackScript, 'serve', '--config', 'webpack.dev.js'],
            cwd: resolve(rootDir, 'packages', 'frontend'),
            shell: false,
            resolvedScript: webpackScript
        }
    }
    return {
        command: 'npm',
        args: ['run', 'dev', '--workspace=productboard-frontend'],
        cwd: rootDir,
        shell: platform === 'win32',
        resolvedScript: null
    }
}

function buildWorkerBundle(env) {
    console.log('[dev:local] Building productboard-worker assets for :3002...')
    const npmArgs = ['run', 'build', '--workspace=productboard-worker']
    const result = USE_SHELL
        ? spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', 'npm', ...npmArgs], {
            cwd: ROOT_DIR,
            stdio: 'inherit',
            shell: false,
            env
        })
        : spawnSync('npm', npmArgs, {
            cwd: ROOT_DIR,
            stdio: 'inherit',
            shell: false,
            env
        })
    if (result.error) {
        throw result.error
    }
    if (result.status !== 0) {
        throw new Error(`productboard-worker build failed with exit code ${result.status ?? 'unknown'}`)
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
    const { skipWorkerBuild, emulatorArgs } = parseDevLocalArgs(argv)

    const portCheck = await ensurePortsFreeOrClean(LOCAL_DEV_PORT_ENTRIES, { prefix: '[dev:local]' })
    if (!portCheck.ok) {
        process.exit(1)
    }

    const childEnv = {
        ...process.env,
        CADDRIVE_PORTS_PRECHECKED: '1'
    }

    if (!skipWorkerBuild) {
        buildWorkerBundle(childEnv)
    }

    const emulatorsChild = spawn(
        process.execPath,
        [resolve(ROOT_DIR, 'scripts', 'start-emulators.mjs'), ...emulatorArgs],
        {
            cwd: ROOT_DIR,
            stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
            env: childEnv
        }
    )

    const webpackCli = resolveWebpackCli()
    const frontendChild = spawn(webpackCli.command, webpackCli.args, {
        cwd: webpackCli.cwd,
        stdio: 'inherit',
        shell: webpackCli.shell,
        env: childEnv
    })

    const emulatorsState = { name: 'emulators', proc: emulatorsChild, exited: false, code: null }
    const frontendState = { name: 'frontend', proc: frontendChild, exited: false, code: null }
    const children = [emulatorsState, frontendState]

    let shutdownPromise = null
    let finalCode = 0

    const exitPromises = children.map(
        item =>
            new Promise(resolveExit => {
                item.proc.once('exit', code => {
                    item.exited = true
                    item.code = code ?? 0
                    if (!shutdownPromise) {
                        finalCode = item.code
                        console.error(`[dev:local] ${item.name} exited with code ${finalCode}; stopping remaining processes...`)
                        void shutdown('SIGTERM')
                    }
                    resolveExit()
                })
            })
    )
    const allExitedPromise = Promise.all(exitPromises)

    const shutdown = (signal = 'SIGTERM') => {
        if (shutdownPromise) {
            return shutdownPromise
        }
        shutdownPromise = (async () => {
            const isConsoleSignal = signal === 'SIGINT' || signal === 'SIGBREAK'

            if (!emulatorsState.exited) {
                if (emulatorsChild.connected) {
                    try {
                        emulatorsChild.send({ type: 'shutdown', signal })
                    } catch {
                        if (process.platform !== 'win32') {
                            try {
                                emulatorsChild.kill(signal)
                            } catch {
                                // ignore
                            }
                        } else if (!isConsoleSignal && emulatorsChild.pid) {
                            await killProcessTree(emulatorsChild.pid, { force: true })
                        }
                    }
                } else if (process.platform !== 'win32') {
                    try {
                        emulatorsChild.kill(signal)
                    } catch {
                        // ignore
                    }
                } else if (!isConsoleSignal && emulatorsChild.pid) {
                    await killProcessTree(emulatorsChild.pid, { force: true })
                }
            }

            if (!frontendState.exited) {
                if (process.platform !== 'win32') {
                    try {
                        frontendChild.kill(signal)
                    } catch {
                        // ignore
                    }
                } else if (!isConsoleSignal && frontendChild.pid) {
                    await killProcessTree(frontendChild.pid, { force: true })
                }
            }

            const graceMs = process.platform === 'win32'
                ? (isConsoleSignal ? 9000 : 3000)
                : 9000
            const exitedCleanly = await waitWithTimeout(allExitedPromise, graceMs)
            if (!exitedCleanly) {
                for (const item of children) {
                    if (!item.exited && item.proc.pid) {
                        await killProcessTree(item.proc.pid, { force: true })
                    }
                }
                await waitWithTimeout(allExitedPromise, 3000)
            }
        })()
        return shutdownPromise
    }

    process.on('SIGINT', () => void shutdown('SIGINT'))
    process.on('SIGTERM', () => void shutdown('SIGTERM'))
    process.on('SIGBREAK', () => void shutdown('SIGBREAK'))
    process.on('SIGHUP', () => void shutdown('SIGHUP'))
    process.on('message', msg => {
        if (msg && typeof msg === 'object' && msg.type === 'shutdown') {
            void shutdown(msg.signal || 'SIGTERM')
        }
    })

    try {
        await allExitedPromise
        if (shutdownPromise) {
            await shutdownPromise
        }
    } finally {
        await cleanupCaddrivePortOwners(LOCAL_DEV_PORT_ENTRIES, { prefix: '[dev:local]' })
    }

    process.exit(finalCode)
}

if (process.argv[1] && resolve(process.argv[1]) === __filename) {
    main().catch(err => {
        console.error('[dev:local] Unexpected error:', err)
        process.exit(1)
    })
}