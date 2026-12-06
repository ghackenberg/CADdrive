import { spawnSync } from 'node:child_process'
import { rmSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { resolveFirebaseCli } from '../../../scripts/start-emulators.mjs'

const pkgDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const rootDir = resolve(pkgDir, '..', '..')
const hasEmulators = Boolean(process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_STORAGE_EMULATOR_HOST)

if (hasEmulators) {
    const res = spawnSync(
        process.execPath,
        ['--test', 'test/rules.test.mjs', 'test/smtp.test.mjs', 'test/otp-auth.test.mjs'],
        {
            cwd: pkgDir,
            stdio: 'inherit'
        }
    )
    process.exit(res.status ?? 1)
}

async function allocateEphemeralPorts(count) {
    const servers = []
    const ports = []
    try {
        for (let i = 0; i < count; i++) {
            const server = net.createServer()
            server.unref()
            await new Promise((res, rej) => {
                server.once('error', rej)
                server.listen({ port: 0, host: '127.0.0.1' }, res)
            })
            const addr = server.address()
            const port = typeof addr === 'object' && addr ? addr.port : 0
            if (!port) {
                throw new Error('Failed to allocate ephemeral TCP port for rules test emulators')
            }
            servers.push(server)
            ports.push(port)
        }
        return ports
    } finally {
        await Promise.all(
            servers.map(
                server =>
                    new Promise(res => {
                        server.close(() => res())
                    })
            )
        )
    }
}

const [firestorePort, websocketPort, storagePort, hubPort, loggingPort] = await allocateEphemeralPorts(5)
const tempConfigPath = join(tmpdir(), `caddrive-rules-emulators-${process.pid}-${Date.now()}.json`)
const tempConfig = {
    firestore: {
        database: '(default)',
        location: 'europe-west3',
        rules: resolve(rootDir, 'firestore.rules'),
        indexes: resolve(rootDir, 'firestore.indexes.json')
    },
    storage: {
        rules: resolve(rootDir, 'storage.rules')
    },
    emulators: {
        firestore: {
            host: '127.0.0.1',
            port: firestorePort,
            websocketPort
        },
        storage: {
            host: '127.0.0.1',
            port: storagePort
        },
        ui: {
            enabled: false
        },
        hub: {
            host: '127.0.0.1',
            port: hubPort
        },
        logging: {
            host: '127.0.0.1',
            port: loggingPort
        },
        singleProjectMode: true
    }
}

writeFileSync(tempConfigPath, JSON.stringify(tempConfig, null, 2), 'utf8')

const innerCmd = 'node --test packages/functions/test/rules.test.mjs packages/functions/test/smtp.test.mjs packages/functions/test/otp-auth.test.mjs'
const firebaseCli = resolveFirebaseCli({ rootDir })
let res
try {
    const fbArgs = [
        ...firebaseCli.argsPrefix,
        '--project',
        'caddrive-dev',
        '--config',
        tempConfigPath,
        'emulators:exec',
        '--only',
        'firestore,storage',
        firebaseCli.shell ? `"${innerCmd}"` : innerCmd
    ]
    res = spawnSync(firebaseCli.command, fbArgs, {
        cwd: rootDir,
        stdio: 'inherit',
        shell: firebaseCli.shell,
        env: {
            ...process.env,
            CADDRIVE_ISOLATED_RULES_EMULATORS: '1'
        }
    })
    if (res.error) {
        throw res.error
    }
} finally {
    rmSync(tempConfigPath, { force: true })
}
process.exit(res?.status ?? 1)
