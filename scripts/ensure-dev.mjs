/* eslint-env node */
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const repoRoot = path.resolve(__dirname, '..')
const req = createRequire(import.meta.url)

const DEV_PORTS = [
    { port: 3000, service: 'productboard-gateway' },
    { port: 3001, service: 'productboard-backend' },
    { port: 3002, service: 'productboard-frontend' },
    { port: 3003, service: 'productboard-broker (MQTT)' },
    { port: 3004, service: 'productboard-broker (WS)' },
    { port: 3005, service: 'productboard-worker' },
]

function ensureHeadlessGl() {
    try {
        req('gl')
        return
    } catch (initialError) {
        if (process.platform !== 'win32') {
            console.error('[ensure-dev] Failed to load native module "gl":', initialError?.message || initialError)
            console.error('[ensure-dev] Run "npm rebuild gl" and ensure OpenGL/build prerequisites are installed.')
            process.exit(1)
        }

        const glDir = path.dirname(req.resolve('gl/package.json'))
        const nodeGypBin = req.resolve('node-gyp/bin/node-gyp.js', { paths: [glDir, repoRoot] })
        const args = [nodeGypBin, 'rebuild']
        if (process.config?.variables?.clang === 1) {
            args.push('--clang=0')
        }

        console.log('[ensure-dev] Missing native binding for "gl". Rebuilding for Node', process.version, '...')
        execFileSync(process.execPath, args, { cwd: glDir, stdio: 'inherit' })
        execFileSync(process.execPath, ['-e', "require('gl')"], { cwd: repoRoot, stdio: 'inherit' })
        console.log('[ensure-dev] Native module "gl" rebuilt successfully.')
    }
}

function checkPortFree(port) {
    return new Promise((resolve) => {
        const server = net.createServer()
        server.unref()
        server.once('error', (err) => {
            resolve({ port, free: false, code: err.code })
        })
        server.listen(port, () => {
            server.close(() => resolve({ port, free: true }))
        })
    })
}

async function ensureDevPortsFree() {
    const results = await Promise.all(DEV_PORTS.map((entry) => checkPortFree(entry.port)))
    const busy = results
        .filter((r) => !r.free)
        .map((r) => {
            const meta = DEV_PORTS.find((p) => p.port === r.port)
            return `${r.port} (${meta?.service ?? 'unknown'}: ${r.code})`
        })

    if (busy.length > 0) {
        console.error('[ensure-dev] Cannot start dev servers because required ports are already in use:')
        for (const item of busy) {
            console.error(`  - ${item}`)
        }
        console.error('[ensure-dev] Stop any lingering CADdrive/Node processes on ports 3000-3005 and retry.')
        process.exit(1)
    }
}

async function main() {
    const glOnly = process.argv.includes('--gl-only')
    ensureHeadlessGl()
    if (!glOnly) {
        await ensureDevPortsFree()
        const type = process.env.TYPEORM_TYPE || 'sqlite'
        if (type === 'sqlite' && !process.env.TYPEORM_DATABASE && !existsSync(path.join(repoRoot, 'database.sqlite'))) {
            console.warn('[ensure-dev] database.sqlite not found yet; run "npm run migration:run" before first use.')
        }
    }
}

main().catch((err) => {
    console.error('[ensure-dev] Unexpected error:', err)
    process.exit(1)
})
