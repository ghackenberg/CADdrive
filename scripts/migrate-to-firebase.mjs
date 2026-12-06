#!/usr/bin/env node
/* eslint-env node */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { extname, join, relative, resolve } from 'node:path'

import { getApps, initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore } from 'firebase-admin/firestore'
import { getStorage } from 'firebase-admin/storage'

const require = createRequire(import.meta.url)

const ROOT_DIR = resolve(import.meta.dirname, '..')
const SCHEMA_VERSION = 1

const DEFAULT_PART_BLOCKS = [
    '3005', '3004', '3622', '3010', '3009', '3008', '6111', '6112', '2465',
    '3003', '3002', '3001', '2456', '3007', '3006', '2356', '6212', '4202',
    '4201', '4204', '30072', '3062b', '6141', '6177', '3942b', '3943b', '4150',
    '3024', '3023b', '3021', '3020', '3070a', '3069b'
]

const ENV_PROJECTS = {
    emulator: {
        projectId: 'caddrive-dev',
        storageBucket: 'caddrive-dev.firebasestorage.app'
    },
    dev: {
        projectId: 'caddrive-dev',
        storageBucket: 'caddrive-dev.firebasestorage.app'
    },
    staging: {
        projectId: 'caddrive-dev',
        storageBucket: 'caddrive-dev.firebasestorage.app'
    },
    prod: {
        projectId: 'caddrive-prod',
        storageBucket: 'caddrive-prod.firebasestorage.app'
    }
}

function parseArgs(argv) {
    const opts = {
        env: 'emulator',
        dryRun: false,
        skipLdraw: false,
        ldrawMode: null,
        includeDeleted: false,
        only: null,
        force: false,
        renderMissingPartPngs: false,
        renderParts: [],
        sourceSqlite: resolve(ROOT_DIR, 'database.sqlite'),
        sourcePg: process.env.DATABASE_URL || '',
        uploadsDir: resolve(ROOT_DIR, 'uploads'),
        ldrawDir: resolve(ROOT_DIR, 'assets', 'ldraw')
    }
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i]
        if (arg === '--env' && argv[i + 1]) {
            opts.env = argv[++i]
        } else if (arg === '--dry-run') {
            opts.dryRun = true
        } else if (arg === '--skip-ldraw') {
            opts.skipLdraw = true
        } else if (arg === '--ldraw-mode' && argv[i + 1]) {
            opts.ldrawMode = argv[++i].trim().toLowerCase()
        } else if (arg === '--include-deleted') {
            opts.includeDeleted = true
        } else if (arg === '--force') {
            opts.force = true
        } else if (arg === '--render-missing-part-pngs') {
            opts.renderMissingPartPngs = true
        } else if (arg === '--render-parts' && argv[i + 1]) {
            opts.renderParts = argv[++i]
                .split(',')
                .map(s => s.trim().replace(/^.*\//, '').replace(/\.(?:png|dat)$/i, '').toLowerCase())
                .filter(Boolean)
        } else if (arg === '--only' && argv[i + 1]) {
            opts.only = new Set(argv[++i].split(',').map(s => s.trim().toLowerCase()).filter(Boolean))
        } else if (arg === '--source-sqlite' && argv[i + 1]) {
            opts.sourceSqlite = resolve(argv[++i])
        } else if (arg === '--source-pg' && argv[i + 1]) {
            opts.sourcePg = argv[++i]
        } else if (arg === '--uploads-dir' && argv[i + 1]) {
            opts.uploadsDir = resolve(argv[++i])
        } else if (arg === '--ldraw-dir' && argv[i + 1]) {
            opts.ldrawDir = resolve(argv[++i])
        }
    }
    if (!ENV_PROJECTS[opts.env]) {
        throw new Error(`Invalid --env "${opts.env}". Expected emulator | dev | staging | prod`)
    }
    if (!opts.ldrawMode) {
        opts.ldrawMode = opts.env === 'emulator' ? 'minimal' : 'all'
    }
    if (opts.ldrawMode !== 'all' && opts.ldrawMode !== 'minimal') {
        throw new Error(`Invalid --ldraw-mode "${opts.ldrawMode}". Expected all | minimal`)
    }
    return opts
}

function shouldRunStep(opts, step) {
    return !opts.only || opts.only.has(step)
}

function buildLdrawTestCjs() {
    const ldrawDir = resolve(ROOT_DIR, 'packages', 'ldraw')
    const binTestDir = resolve(ldrawDir, 'bin-test')
    const binTestPkg = join(binTestDir, 'package.json')
    const tscBin = require.resolve('typescript/bin/tsc', { paths: [ROOT_DIR] })
    console.log('[migrate] Building productboard-ldraw CommonJS bundle (bin-test)...')
    execFileSync(process.execPath, [tscBin, '-p', 'tsconfig.test.json'], {
        cwd: ldrawDir,
        stdio: 'inherit'
    })
    mkdirSync(binTestDir, { recursive: true })
    writeFileSync(binTestPkg, JSON.stringify({ type: 'commonjs' }), 'utf8')
}

function loadLdrawLib() {
    const binTestEntry = resolve(ROOT_DIR, 'packages', 'ldraw', 'bin-test', 'src', 'main.js')
    const binTestPkg = resolve(ROOT_DIR, 'packages', 'ldraw', 'bin-test', 'package.json')
    if (!existsSync(binTestEntry) || !existsSync(binTestPkg)) {
        buildLdrawTestCjs()
    }
    try {
        return require(binTestEntry)
    } catch (firstErr) {
        console.warn(`[migrate] Reloading productboard-ldraw after rebuild (${firstErr instanceof Error ? firstErr.message : String(firstErr)})`)
        buildLdrawTestCjs()
        return require(binTestEntry)
    }
}

function createFallbackEmulatorSeed() {
    const now = Date.now()
    const userId = 'demo-user'
    const productId = 'demo-product'
    return {
        kind: 'fallback-demo',
        users: [
            {
                userId,
                email: 'demo@caddrive.com',
                name: 'Demo User',
                pictureId: null,
                consent: 1,
                emailNotification: 1,
                admin: 1,
                created: now,
                updated: now,
                deleted: null
            }
        ],
        products: [
            {
                productId,
                userId,
                name: 'CADdrive Demo Model',
                description: 'Sample public CADdrive product seeded automatically for local emulator development.',
                public: 1,
                created: now,
                updated: now,
                deleted: null
            }
        ],
        members: [
            {
                memberId: 'demo-member',
                productId,
                userId,
                role: 'owner',
                created: now,
                updated: now,
                deleted: null
            }
        ],
        versions: [],
        milestones: [],
        issues: [],
        comments: [],
        attachments: [],
        async close() {
            return Promise.resolve()
        }
    }
}

function openSqlite(filePath) {
    if (!existsSync(filePath)) {
        throw new Error(`SQLite database not found: ${filePath}`)
    }
    const sqlite3 = require('sqlite3')
    const db = new sqlite3.Database(filePath, sqlite3.OPEN_READONLY)
    return {
        all(sql) {
            return new Promise((res, rej) => {
                db.all(sql, (err, rows) => (err ? rej(err) : res(rows || [])))
            })
        },
        close() {
            return new Promise((res, rej) => {
                db.close(err => (err ? rej(err) : res()))
            })
        }
    }
}

async function openSourceDb(opts) {
    if (opts.sourcePg) {
        const pg = await import('pg')
        const client = new pg.default.Client({ connectionString: opts.sourcePg })
        await client.connect()
        return {
            kind: 'pg',
            async all(sql) {
                const res = await client.query(sql)
                return res.rows || []
            },
            async close() {
                await client.end()
            }
        }
    }
    if (opts.env === 'emulator' && !existsSync(opts.sourceSqlite)) {
        console.warn(`[migrate] SQLite database not found at ${opts.sourceSqlite}; using minimal emulator demo seed (demo@caddrive.com).`)
        return createFallbackEmulatorSeed()
    }
    const db = openSqlite(opts.sourceSqlite)
    return { kind: 'sqlite', ...db }
}

function parseSimpleArray(val) {
    if (Array.isArray(val)) {
        return val.map(String).filter(Boolean)
    }
    if (typeof val === 'string') {
        const trimmed = val.trim()
        if (!trimmed) {
            return []
        }
        return trimmed.split(',').map(s => s.trim()).filter(Boolean)
    }
    return []
}

function computeUvrSummary(ldrawLib, text, modelType) {
    if (modelType !== 'ldr' && modelType !== 'mpd' && modelType !== 'ldraw-model') {
        return null
    }
    const emptySummary = {
        isUvr: false,
        is150Percent: false,
        variantCount: 0,
        invalidVariantCount: 0,
        featureCount: 0,
        partModuleCount: 0,
        variantNames: []
    }
    try {
        if (modelType !== 'ldraw-model' && !/\b(?:ct|ft|pt)_/i.test(text)) {
            return emptySummary
        }
        if (modelType === 'ldraw-model' && !text.includes('ct_') && !text.includes('ft_') && !text.includes('pt_')) {
            return emptySummary
        }
        const uvr = modelType === 'ldraw-model'
            ? ldrawLib.parseUvrModel(JSON.parse(text))
            : ldrawLib.parseUvrModel(text)
        if (!uvr.isUvrModel) {
            return emptySummary
        }
        let invalidVariantCount = 0
        for (const cfg of uvr.configurations) {
            if (!ldrawLib.validateUvrSelection(uvr, cfg.id).valid) {
                invalidVariantCount++
            }
        }
        return {
            isUvr: true,
            is150Percent: uvr.is150Percent,
            variantCount: uvr.configurations.length,
            invalidVariantCount,
            featureCount: Object.keys(uvr.features).length,
            partModuleCount: Object.keys(uvr.parts).length,
            variantNames: uvr.configurations.map(cfg => cfg.name)
        }
    } catch {
        return null
    }
}

function walkFiles(dir, out = []) {
    if (!existsSync(dir)) {
        return out
    }
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name)
        if (entry.isDirectory()) {
            walkFiles(full, out)
        } else if (entry.isFile()) {
            out.push(full)
        }
    }
    return out
}

function guessContentType(filePath) {
    const ext = extname(filePath).toLowerCase()
    if (ext === '.png') return 'image/png'
    if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg'
    if (ext === '.json' || ext === '.ldraw-model' || ext === '.ldraw-delta') return 'application/json'
    if (ext === '.ldr' || ext === '.dat' || ext === '.mpd' || ext === '.txt' || ext === '.stp' || ext === '.step') return 'text/plain'
    if (ext === '.glb') return 'model/gltf-binary'
    return 'application/octet-stream'
}

async function runPool(items, concurrency, worker) {
    let idx = 0
    const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
        while (idx < items.length) {
            const current = items[idx++]
            await worker(current)
        }
    })
    await Promise.all(runners)
}

async function uploadLocalFile(bucket, localPath, storagePath, { contentType, cacheControl, dryRun, force }) {
    const stat = statSync(localPath)
    const file = bucket.file(storagePath)
    if (!force && !dryRun) {
        const [exists] = await file.exists()
        if (exists) {
            const [meta] = await file.getMetadata()
            if (Number(meta.size) === stat.size) {
                return { status: 'skipped', bytes: stat.size }
            }
        }
    }
    if (dryRun) {
        return { status: 'would-upload', bytes: stat.size }
    }
    const buf = readFileSync(localPath)
    await file.save(buf, {
        resumable: false,
        metadata: {
            contentType: contentType || guessContentType(localPath),
            ...(cacheControl ? { cacheControl } : {})
        }
    })
    return { status: 'uploaded', bytes: stat.size }
}

function buildLdrawIndex(ldrawDir) {
    const allFiles = walkFiles(ldrawDir)
    const entries = []
    const filesMap = {}
    const lowerMap = {}
    const relToAbs = new Map()

    const registerKey = (key, storagePath, overwrite = false) => {
        if (!key) return
        const norm = key.replace(/\\/g, '/')
        const low = norm.toLowerCase()
        if (overwrite || !filesMap[norm]) {
            filesMap[norm] = storagePath
        }
        if (overwrite || !lowerMap[low]) {
            lowerMap[low] = storagePath
        }
    }

    // Order priority: LDConfig -> parts/ -> p/ -> models/ -> root
    const sorted = allFiles
        .map(abs => ({
            abs,
            rel: relative(ldrawDir, abs).replace(/\\/g, '/')
        }))
        .filter(item => {
            const low = item.rel.toLowerCase()
            return low === 'ldconfig.ldr' || low.startsWith('parts/') || low.startsWith('p/') || low.startsWith('models/')
        })
        .sort((a, b) => {
            const score = r => {
                const l = r.toLowerCase()
                if (l === 'ldconfig.ldr') return 0
                if (l.startsWith('parts/') && !l.includes('/', 'parts/'.length)) return 1
                if (l.startsWith('parts/')) return 2
                if (l.startsWith('p/') && !l.includes('/', 'p/'.length)) return 3
                if (l.startsWith('p/')) return 4
                return 5
            }
            return score(a.rel) - score(b.rel) || a.rel.length - b.rel.length || a.rel.localeCompare(b.rel)
        })

    for (const item of sorted) {
        const storagePath = `ldraw-library/assets/${item.rel.toLowerCase()}`
        relToAbs.set(storagePath, item.abs)
        entries.push({ ...item, storagePath })

        const low = item.rel.toLowerCase()
        const base = item.rel.includes('/') ? item.rel.substring(item.rel.lastIndexOf('/') + 1) : item.rel
        registerKey(item.rel, storagePath, false)
        registerKey(base, storagePath, false)

        if (low.startsWith('parts/')) {
            const sub = item.rel.slice('parts/'.length)
            registerKey(sub, storagePath, true)
            if (low.startsWith('parts/s/')) {
                registerKey(sub, storagePath, true)
            }
        } else if (low.startsWith('p/')) {
            const sub = item.rel.slice('p/'.length)
            registerKey(sub, storagePath, false)
        } else if (low.startsWith('models/')) {
            const sub = item.rel.slice('models/'.length)
            registerKey(sub, storagePath, false)
        }
    }

    return { entries, filesMap, lowerMap, relToAbs }
}

async function renderMissingPartPngsLocally({ ldrawDir, partBlocks, width = 512, height = 512 }) {
    const rendered = []
    const failed = []
    if (!partBlocks || partBlocks.length === 0) {
        return { rendered, failed }
    }

    const gl = require('gl')
    const Jimp = require('jimp')
    const THREE = await import('three')
    const { LDrawLoader } = await import('three/examples/jsm/loaders/LDrawLoader.js')
    const { OrbitControls } = await import('three/examples/jsm/controls/OrbitControls.js')

    if (typeof globalThis.requestAnimationFrame !== 'function') {
        globalThis.requestAnimationFrame = () => 0
    }
    if (typeof globalThis.cancelAnimationFrame !== 'function') {
        globalThis.cancelAnimationFrame = () => {}
    }
    if (typeof globalThis.self === 'undefined') {
        globalThis.self = globalThis
    }
    THREE.Cache.enabled = true

    const { entries } = buildLdrawIndex(ldrawDir)
    const localMap = new Map()
    for (const entry of entries) {
        const low = entry.rel.toLowerCase()
        localMap.set(low, entry.abs)
        const unprefixed = low.replace(/^(?:parts|p|models)\//, '')
        if (!localMap.has(unprefixed)) {
            localMap.set(unprefixed, entry.abs)
        }
    }

    const manager = new THREE.LoadingManager()
    manager.setURLModifier(url => {
        let clean = String(url).replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase()
        while (/^(?:parts|p|models)\/(?:parts|p|models)\//.test(clean)) {
            clean = clean.replace(/^[^/]+\//, '')
        }
        const unprefixed = clean.replace(/^(?:parts|p|models)\//, '')
        const abs = localMap.get(clean) || localMap.get(unprefixed)
        if (abs && existsSync(abs)) {
            const cacheKey = `http://local-ldraw/${clean}`
            if (!THREE.Cache.get(cacheKey)) {
                THREE.Cache.add(cacheKey, readFileSync(abs, 'utf8'))
            }
            return cacheKey
        }
        return `http://127.0.0.1:1/missing/${clean}`
    })

    const loader = new LDrawLoader(manager)
    loader.smoothNormals = false
    await loader.preloadMaterials('ldconfig.ldr')

    const context = gl(width, height, { preserveDrawingBuffer: true })
    if (!context) {
        throw new Error('Failed to create headless WebGL context for LDraw pre-rendering')
    }
    const canvas = {
        width,
        height,
        style: { touchAction: 'none' },
        getContext: () => context,
        addEventListener: () => {},
        removeEventListener: () => {}
    }
    const renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        logarithmicDepthBuffer: true,
        canvas,
        context
    })
    renderer.outputEncoding = THREE.sRGBEncoding
    renderer.toneMapping = THREE.ACESFilmicToneMapping

    const scene = new THREE.Scene()
    scene.add(new THREE.AmbientLight(0xffffff, 0.5))
    scene.add(new THREE.DirectionalLight(0xffffff, 1))
    const modelSlot = new THREE.Object3D()
    scene.add(modelSlot)

    const camera = new THREE.PerspectiveCamera(45, width / height, 1, 100)
    const orbit = new OrbitControls(camera, renderer.domElement)
    const pixelBuf = new Uint8Array(width * height * 4)

    try {
        for (const block of partBlocks) {
            const datAbs = localMap.get(`parts/${block}.dat`) || localMap.get(`${block}.dat`)
            if (!datAbs || !existsSync(datAbs)) {
                failed.push({ block, reason: 'missing-dat' })
                continue
            }
            try {
                const partData = readFileSync(datAbs, 'utf8')
                const group = await loader.partsCache.parseModel(partData, loader.materialLibrary)
                loader.applyMaterialsToMesh(group, '16', loader.materialLibrary, true)
                loader.computeBuildingSteps(group)
                group.rotation.x = Math.PI

                scene.remove(scene.children[scene.children.length - 1])
                scene.add(group)

                const box = new THREE.Box3().setFromObject(group)
                const center = box.isEmpty() ? new THREE.Vector3(0, 0, 0) : box.getCenter(new THREE.Vector3())
                const size = box.isEmpty() ? new THREE.Vector3(1, 1, 1) : box.getSize(new THREE.Vector3())
                const rawRadius = Math.max(size.x, size.y, size.z) * 0.75
                const radius = Number.isFinite(rawRadius) && rawRadius > 0 ? rawRadius : 1
                camera.near = radius * 0.01
                camera.far = radius * 100
                camera.updateProjectionMatrix()
                orbit.target0.copy(center)
                orbit.position0.set(-2.3, 1, 2).multiplyScalar(radius).add(center)
                orbit.reset()

                renderer.render(scene, camera)
                context.readPixels(0, 0, width, height, context.RGBA, context.UNSIGNED_BYTE, pixelBuf)

                const image = await new Jimp(width, height)
                const data = image.bitmap.data
                for (let x = 0; x < width; x++) {
                    for (let y = 0; y < height; y++) {
                        const bufferOffset = (y * width + x) * 4
                        const dataOffset = ((height - y - 1) * width + x) * 4
                        data[dataOffset + 0] = pixelBuf[bufferOffset + 0]
                        data[dataOffset + 1] = pixelBuf[bufferOffset + 1]
                        data[dataOffset + 2] = pixelBuf[bufferOffset + 2]
                        data[dataOffset + 3] = pixelBuf[bufferOffset + 3]
                    }
                }
                const outPath = datAbs.replace(/\.dat$/i, '.png')
                await image.writeAsync(outPath)
                rendered.push(block)
            } catch (err) {
                failed.push({ block, reason: err instanceof Error ? err.message : String(err) })
            }
        }
    } finally {
        try {
            renderer.dispose()
        } catch {
            // ignore
        }
        try {
            orbit.dispose()
        } catch {
            // ignore
        }
        try {
            context.getExtension('STACKGL_destroy_context')?.destroy()
        } catch {
            // ignore
        }
    }

    return { rendered, failed }
}

function collectReferencedLdrawStoragePaths(versions, uploadsDir, lowerMap, relToAbs, extraBlocks = []) {
    const queue = []
    const seenStoragePaths = new Set()

    const enqueueKey = key => {
        if (!key) return
        const norm = key.replace(/\\/g, '/').replace(/^\/+/, '').trim().toLowerCase()
        const candidates = [
            norm,
            norm.includes('/') ? norm.substring(norm.lastIndexOf('/') + 1) : norm
        ]
        for (const c of candidates) {
            const sp = lowerMap[c]
            if (sp && !seenStoragePaths.has(sp)) {
                seenStoragePaths.add(sp)
                queue.push(sp)
                return
            }
        }
    }

    enqueueKey('ldconfig.ldr')
    for (const block of new Set([...DEFAULT_PART_BLOCKS, ...extraBlocks])) {
        enqueueKey(`${block}.dat`)
        enqueueKey(`${block}.png`)
    }

    const scanLdrText = text => {
        for (const rawLine of text.split(/\r?\n/)) {
            const line = rawLine.trim()
            if (!line.startsWith('1 ')) continue
            const tokens = line.split(/\s+/)
            if (tokens.length < 15) continue
            const ref = tokens.slice(14).join(' ')
            enqueueKey(ref)
        }
    }

    const scanCustomDoc = doc => {
        if (!doc) return
        const parts = Array.isArray(doc) ? doc : [...(doc.parts || []), ...((doc.submodels || []).flatMap(s => s.parts || []))]
        for (const p of parts) {
            if (p && typeof p.name === 'string' && p.name.toLowerCase().endsWith('.dat')) {
                enqueueKey(p.name)
            }
        }
    }

    for (const v of versions) {
        const modelPath = join(uploadsDir, `${v.versionId}.${v.modelType}`)
        if (!existsSync(modelPath)) continue
        if (v.modelType === 'ldr' || v.modelType === 'mpd') {
            scanLdrText(readFileSync(modelPath, 'utf8'))
        } else if (v.modelType === 'ldraw-model') {
            try {
                scanCustomDoc(JSON.parse(readFileSync(modelPath, 'utf8')))
            } catch {
                // Ignore malformed json
            }
        }
    }

    while (queue.length > 0) {
        const sp = queue.shift()
        const abs = relToAbs.get(sp)
        if (!abs || !existsSync(abs)) continue
        const ext = extname(abs).toLowerCase()
        if (ext === '.dat' || ext === '.ldr' || ext === '.mpd') {
            scanLdrText(readFileSync(abs, 'utf8'))
        }
    }

    return seenStoragePaths
}

async function commitDocOps(db, ops, dryRun) {
    if (dryRun || ops.length === 0) {
        return
    }
    const BATCH_LIMIT = 400
    for (let i = 0; i < ops.length; i += BATCH_LIMIT) {
        const batch = db.batch()
        for (const op of ops.slice(i, i + BATCH_LIMIT)) {
            batch.set(op.ref, op.data, { merge: true })
        }
        await batch.commit()
    }
}

async function verifyLdrawStorageAssets(bucket, samplePart = '3005') {
    const required = [
        'ldraw-library/ldraw-index.json',
        'ldraw-library/assets/ldconfig.ldr',
        `ldraw-library/assets/parts/${samplePart}.dat`,
        `ldraw-library/assets/parts/${samplePart}.png`
    ]
    const checks = await Promise.all(
        required.map(async path => {
            const [exists] = await bucket.file(path).exists()
            return { path, exists }
        })
    )
    const missing = checks.filter(item => !item.exists).map(item => item.path)
    return { ok: missing.length === 0, missing }
}

async function main() {
    const opts = parseArgs(process.argv.slice(2))
    const target = ENV_PROJECTS[opts.env]

    if (opts.env === 'emulator') {
        process.env.FIRESTORE_EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080'
        process.env.FIREBASE_AUTH_EMULATOR_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099'
        process.env.FIREBASE_STORAGE_EMULATOR_HOST = process.env.FIREBASE_STORAGE_EMULATOR_HOST || '127.0.0.1:9199'
    }

    if (getApps().length === 0) {
        initializeApp({
            projectId: target.projectId,
            storageBucket: target.storageBucket
        })
    }

    const needsDb = !opts.only || shouldRunStep(opts, 'users') || shouldRunStep(opts, 'data') || shouldRunStep(opts, 'uploads')
    const db = getFirestore()
    const auth = getAuth()
    const bucket = getStorage().bucket(target.storageBucket)
    const ldrawLib = shouldRunStep(opts, 'data') ? loadLdrawLib() : null
    const source = needsDb ? await openSourceDb(opts) : null

    const report = {
        env: opts.env,
        projectId: target.projectId,
        storageBucket: target.storageBucket,
        dryRun: opts.dryRun,
        includeDeleted: opts.includeDeleted,
        ldrawMode: opts.ldrawMode,
        only: opts.only ? [...opts.only] : null,
        startedAt: new Date().toISOString(),
        counts: {
            source: {},
            firestore: {},
            storage: { uploaded: 0, skipped: 0, wouldUpload: 0, missingLocal: 0, orphans: 0 },
            ldraw: {
                totalLocal: 0,
                selected: 0,
                uploaded: 0,
                skipped: 0,
                wouldUpload: 0,
                indexBytes: 0,
                missingPartPngs: [],
                renderedPartPngs: [],
                renderFailed: []
            }
        },
        orphanFiles: [],
        missingFiles: [],
        verification: { ok: true, diffs: [] }
    }

    try {
        const whereActive = opts.includeDeleted ? '' : 'WHERE deleted IS NULL'
        let allUsers = []
        let allProducts = []
        let allMembers = []
        let allVersions = []
        let allMilestones = []
        let allIssues = []
        let allComments = []
        let allAttachments = []

        if (source && source.kind === 'fallback-demo') {
            allUsers = source.users
            allProducts = source.products
            allMembers = source.members
            allVersions = source.versions
            allMilestones = source.milestones
            allIssues = source.issues
            allComments = source.comments
            allAttachments = source.attachments

            report.counts.source = {
                users: allUsers.length,
                products: allProducts.length,
                members: allMembers.length,
                versions: allVersions.length,
                milestones: allMilestones.length,
                issues: allIssues.length,
                comments: allComments.length,
                attachments: allAttachments.length
            }
        } else if (source) {
            allUsers = await source.all(`SELECT * FROM user_entity ${whereActive}`)
            allProducts = await source.all(`SELECT * FROM product_entity ${whereActive}`)
            const activeProductIds = new Set(allProducts.map(p => String(p.productId)))

            allMembers = (await source.all(`SELECT * FROM member_entity ${whereActive}`)).filter(m => activeProductIds.has(String(m.productId)))
            allVersions = (await source.all(`SELECT * FROM version_entity ${whereActive}`)).filter(v => activeProductIds.has(String(v.productId)))
            allMilestones = (await source.all(`SELECT * FROM milestone_entity ${whereActive}`)).filter(m => activeProductIds.has(String(m.productId)))
            allIssues = (await source.all(`SELECT * FROM issue_entity ${whereActive}`)).filter(i => activeProductIds.has(String(i.productId)))
            const activeIssueIds = new Set(allIssues.map(i => String(i.issueId)))
            allComments = (await source.all(`SELECT * FROM comment_entity ${whereActive}`))
                .filter(c => activeProductIds.has(String(c.productId)) && activeIssueIds.has(String(c.issueId)))
            allAttachments = (await source.all(`SELECT * FROM attachment_entity ${whereActive}`)).filter(a => activeProductIds.has(String(a.productId)))

            report.counts.source = {
                users: allUsers.length,
                products: allProducts.length,
                members: allMembers.length,
                versions: allVersions.length,
                milestones: allMilestones.length,
                issues: allIssues.length,
                comments: allComments.length,
                attachments: allAttachments.length
            }
        }

        // 1. LDraw Assets & compact lowercase ldraw-index.json
        if (!opts.skipLdraw && shouldRunStep(opts, 'ldraw')) {
            const targetBlocks = opts.renderParts.length > 0 ? opts.renderParts : DEFAULT_PART_BLOCKS
            const missingPngs = targetBlocks.filter(b => !existsSync(join(opts.ldrawDir, 'parts', `${b}.png`)))
            report.counts.ldraw.missingPartPngs = missingPngs
            if (opts.renderMissingPartPngs && missingPngs.length > 0 && !opts.dryRun) {
                const { rendered, failed } = await renderMissingPartPngsLocally({
                    ldrawDir: opts.ldrawDir,
                    partBlocks: missingPngs
                })
                report.counts.ldraw.renderedPartPngs = rendered
                report.counts.ldraw.renderFailed = failed
                report.counts.ldraw.missingPartPngs = targetBlocks.filter(b => !existsSync(join(opts.ldrawDir, 'parts', `${b}.png`)))
            }

            const { entries, lowerMap, relToAbs } = buildLdrawIndex(opts.ldrawDir)
            report.counts.ldraw.totalLocal = entries.length

            let uploadEntries = entries
            if (opts.ldrawMode === 'minimal') {
                const neededSet = collectReferencedLdrawStoragePaths(allVersions, opts.uploadsDir, lowerMap, relToAbs, opts.renderParts)
                uploadEntries = entries.filter(e => neededSet.has(e.storagePath))
            }
            report.counts.ldraw.selected = uploadEntries.length

            const cacheControl = 'public, max-age=31536000, immutable'
            await runPool(uploadEntries, opts.env === 'emulator' ? 12 : 24, async entry => {
                const res = await uploadLocalFile(bucket, entry.abs, entry.storagePath, {
                    contentType: guessContentType(entry.abs),
                    cacheControl,
                    dryRun: opts.dryRun,
                    force: opts.force
                })
                if (res.status === 'uploaded') report.counts.ldraw.uploaded++
                else if (res.status === 'skipped') report.counts.ldraw.skipped++
                else report.counts.ldraw.wouldUpload++
            })

            const indexP = uploadEntries
                .filter(e => e.rel.toLowerCase().startsWith('p/'))
                .map(e => e.rel.toLowerCase().slice('p/'.length))
                .sort()
            const indexModels = uploadEntries
                .filter(e => e.rel.toLowerCase().startsWith('models/'))
                .map(e => e.rel.toLowerCase().slice('models/'.length))
                .sort()
            const indexThumbnails = uploadEntries
                .filter(e => /^parts\/[^/]+\.png$/i.test(e.rel))
                .map(e => e.rel.toLowerCase().slice('parts/'.length, -'.png'.length))
                .sort()

            const manifestPayload = JSON.stringify({
                version: 2,
                generatedAt: new Date().toISOString(),
                mode: opts.ldrawMode,
                layout: 'lowercase',
                assetPrefix: 'ldraw-library/assets',
                ldConfigPath: 'ldraw-library/assets/ldconfig.ldr',
                p: indexP,
                models: indexModels,
                thumbnails: indexThumbnails
            })
            report.counts.ldraw.indexBytes = Buffer.byteLength(manifestPayload, 'utf8')
            if (opts.dryRun) {
                report.counts.ldraw.wouldUpload++
            } else {
                await bucket.file('ldraw-library/ldraw-index.json').save(Buffer.from(manifestPayload, 'utf8'), {
                    resumable: false,
                    metadata: {
                        contentType: 'application/json',
                        cacheControl: 'public, max-age=300'
                    }
                })
                report.counts.ldraw.uploaded++
                const samplePart = opts.renderParts.length > 0 && opts.ldrawMode === 'minimal'
                    ? opts.renderParts[0]
                    : '3005'
                if (uploadEntries.length > 0) {
                    const ldrawVerify = await verifyLdrawStorageAssets(bucket, samplePart)
                    if (!ldrawVerify.ok) {
                        report.verification.ok = false
                        report.verification.diffs.push(`ldraw storage check failed (missing: ${ldrawVerify.missing.join(', ')})`)
                    }
                } else if (opts.env !== 'emulator') {
                    report.verification.ok = false
                    report.verification.diffs.push(`no local LDraw assets found in ${opts.ldrawDir}`)
                }
            }
        }

        // Clean up rules-test fixture pollution on emulator runs
        if (opts.env === 'emulator' && !opts.dryRun && (!opts.only || shouldRunStep(opts, 'users') || shouldRunStep(opts, 'data'))) {
            const seededProductIds = new Set(allProducts.map(p => String(p.productId)))
            const seededUserIds = new Set(allUsers.map(u => String(u.userId)))
            for (const testPid of ['prod-pub', 'prod-priv']) {
                if (!seededProductIds.has(testPid)) {
                    await db.recursiveDelete(db.collection('products').doc(testPid)).catch(() => {})
                }
            }
            for (const testUid of ['u-mgr', 'u-eng', 'u-cust', 'u-out', 'u-del']) {
                if (!seededUserIds.has(testUid)) {
                    await db.collection('users').doc(testUid).delete().catch(() => {})
                    await db.collection('users_public').doc(testUid).delete().catch(() => {})
                }
            }
            await db.collection('authOtpTokens').doc('tok-1').delete().catch(() => {})
        }

        // 2. Users -> Firebase Auth + users + users_public + avatars
        if (shouldRunStep(opts, 'users')) {
            if (opts.env === 'emulator' && !opts.dryRun) {
                const seededEmailToUid = new Map()
                for (const u of allUsers) {
                    const email = String(u.email).trim().toLowerCase()
                    seededEmailToUid.set(email, String(u.userId))
                }
                for (const [seededEmail, canonicalUid] of seededEmailToUid.entries()) {
                    const dupSnap = await db.collection('users').where('email', '==', seededEmail).get()
                    for (const docSnap of dupSnap.docs) {
                        if (docSnap.id !== canonicalUid) {
                            console.warn(`[migrate] Removing orphan user doc users/${docSnap.id} for ${seededEmail} (canonical uid=${canonicalUid})`)
                            await db.collection('users').doc(docSnap.id).delete()
                            await db.collection('users_public').doc(docSnap.id).delete()
                        }
                    }
                }
            }

            const userOps = []
            for (const u of allUsers) {
                const userId = String(u.userId)
                const email = String(u.email).trim().toLowerCase()
                const name = u.name != null ? String(u.name) : null
                const pictureId = u.pictureId != null ? String(u.pictureId) : null
                const isAdmin = Boolean(u.admin)
                const created = Number(u.created || 0)
                const updated = Number(u.updated || created)
                const deleted = u.deleted != null ? Number(u.deleted) : null

                if (!opts.dryRun) {
                    const authEmail = /^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/i.test(email)
                        ? email
                        : `legacy-${userId.toLowerCase()}@caddrive.local`
                    if (authEmail !== email) {
                        console.warn(`[migrate] Legacy email "${email}" for user ${userId} mapped to Auth email "${authEmail}"`)
                    }
                    const existingByEmail = await auth.getUserByEmail(authEmail).catch(err => {
                        if (err?.code === 'auth/user-not-found') {
                            return null
                        }
                        throw err
                    })
                    if (existingByEmail && existingByEmail.uid !== userId) {
                        if (opts.env === 'emulator' || opts.env === 'dev') {
                            console.warn(`[migrate] Deleting stale Auth account ${existingByEmail.uid} for ${authEmail} before recreating uid=${userId}`)
                            await auth.deleteUser(existingByEmail.uid)
                        } else {
                            throw new Error(`[migrate] Auth email "${authEmail}" already belongs to uid=${existingByEmail.uid} (expected uid=${userId})`)
                        }
                    }
                    const existingByUid = await auth.getUser(userId).catch(err => {
                        if (err?.code === 'auth/user-not-found') {
                            return null
                        }
                        throw err
                    })
                    if (existingByUid) {
                        await auth.updateUser(userId, {
                            email: authEmail,
                            emailVerified: true,
                            ...(name ? { displayName: name } : {})
                        })
                    } else {
                        await auth.createUser({
                            uid: userId,
                            email: authEmail,
                            emailVerified: true,
                            ...(name ? { displayName: name } : {})
                        })
                    }
                    await auth.setCustomUserClaims(userId, { admin: isAdmin })
                }

                userOps.push({
                    ref: db.collection('users').doc(userId),
                    data: {
                        userId,
                        email,
                        name,
                        pictureId,
                        consent: u.consent != null ? Boolean(u.consent) : null,
                        emailNotification: u.emailNotification != null ? Boolean(u.emailNotification) : null,
                        admin: isAdmin,
                        created,
                        updated,
                        deleted,
                        schemaVersion: SCHEMA_VERSION
                    }
                })
                userOps.push({
                    ref: db.collection('users_public').doc(userId),
                    data: {
                        userId,
                        name,
                        nameLower: name ? name.toLowerCase() : null,
                        pictureId,
                        created,
                        updated,
                        deleted,
                        schemaVersion: SCHEMA_VERSION
                    }
                })

                if (pictureId) {
                    const localPic = join(opts.uploadsDir, `${pictureId}.jpg`)
                    if (existsSync(localPic)) {
                        const res = await uploadLocalFile(bucket, localPic, `uploads/users/${userId}/${pictureId}.jpg`, {
                            contentType: 'image/jpeg',
                            dryRun: opts.dryRun,
                            force: opts.force
                        })
                        if (res.status === 'uploaded') report.counts.storage.uploaded++
                        else if (res.status === 'skipped') report.counts.storage.skipped++
                        else report.counts.storage.wouldUpload++
                    }
                }
            }
            await commitDocOps(db, userOps, opts.dryRun)
        }

        // 3. Products, Members, Milestones, Issues, Comments, Attachments, Versions
        if (shouldRunStep(opts, 'data')) {
            const ops = []
            const now = Date.now()

            for (const p of allProducts) {
                const productId = String(p.productId)
                const pMembers = allMembers.filter(m => String(m.productId) === productId && m.deleted == null)
                const pVersions = allVersions.filter(v => String(v.productId) === productId && v.deleted == null)
                const pMilestones = allMilestones.filter(m => String(m.productId) === productId && m.deleted == null)
                const pIssues = allIssues.filter(i => String(i.productId) === productId && i.deleted == null)

                const memberIds = []
                const memberRoles = {}
                for (const m of pMembers) {
                    const uid = String(m.userId)
                    if (!memberIds.includes(uid)) {
                        memberIds.push(uid)
                    }
                    memberRoles[uid] = String(m.role)
                }

                let openIssueCount = 0
                let closedIssueCount = 0
                for (const i of pIssues) {
                    if (i.state === 'closed') closedIssueCount++
                    else openIssueCount++
                }

                let openMilestoneCount = 0
                let closedMilestoneCount = 0
                for (const ms of pMilestones) {
                    if (Number(ms.end || 0) > 0 && Number(ms.end) < now) closedMilestoneCount++
                    else openMilestoneCount++
                }

                ops.push({
                    ref: db.collection('products').doc(productId),
                    data: {
                        productId,
                        userId: String(p.userId),
                        name: String(p.name || ''),
                        description: String(p.description || ''),
                        public: Boolean(p.public),
                        created: Number(p.created || 0),
                        updated: Number(p.updated || 0),
                        deleted: p.deleted != null ? Number(p.deleted) : null,
                        memberIds,
                        memberRoles,
                        stats: {
                            versionCount: pVersions.length,
                            openIssueCount,
                            closedIssueCount,
                            openMilestoneCount,
                            closedMilestoneCount,
                            memberCount: memberIds.length
                        },
                        schemaVersion: SCHEMA_VERSION
                    }
                })
            }

            for (const m of allMembers) {
                const productId = String(m.productId)
                const memberId = String(m.memberId)
                ops.push({
                    ref: db.collection('products').doc(productId).collection('members').doc(memberId),
                    data: {
                        memberId,
                        productId,
                        userId: String(m.userId),
                        role: String(m.role),
                        created: Number(m.created || 0),
                        updated: Number(m.updated || 0),
                        deleted: m.deleted != null ? Number(m.deleted) : null
                    }
                })
            }

            for (const ms of allMilestones) {
                const productId = String(ms.productId)
                const milestoneId = String(ms.milestoneId)
                const msIssues = allIssues.filter(i => String(i.productId) === productId && String(i.milestoneId || '') === milestoneId && i.deleted == null)
                const openIssueCount = msIssues.filter(i => i.state !== 'closed').length
                const closedIssueCount = msIssues.filter(i => i.state === 'closed').length
                ops.push({
                    ref: db.collection('products').doc(productId).collection('milestones').doc(milestoneId),
                    data: {
                        milestoneId,
                        productId,
                        userId: String(ms.userId),
                        label: String(ms.label || ''),
                        start: Number(ms.start || 0),
                        end: Number(ms.end || 0),
                        openIssueCount,
                        closedIssueCount,
                        created: Number(ms.created || 0),
                        updated: Number(ms.updated || 0),
                        deleted: ms.deleted != null ? Number(ms.deleted) : null
                    }
                })
            }

            for (const i of allIssues) {
                const productId = String(i.productId)
                const issueId = String(i.issueId)
                const iComments = allComments.filter(c => String(c.productId) === productId && String(c.issueId) === issueId && c.deleted == null)
                ops.push({
                    ref: db.collection('products').doc(productId).collection('issues').doc(issueId),
                    data: {
                        issueId,
                        productId,
                        userId: String(i.userId),
                        milestoneId: i.milestoneId != null ? String(i.milestoneId) : null,
                        assignedUserIds: parseSimpleArray(i.assignedUserIds),
                        number: Number(i.number || 1),
                        state: i.state === 'closed' ? 'closed' : 'open',
                        label: String(i.label || ''),
                        commentCount: iComments.length,
                        attachmentCount: 0,
                        partCount: 0,
                        created: Number(i.created || 0),
                        updated: Number(i.updated || 0),
                        deleted: i.deleted != null ? Number(i.deleted) : null
                    }
                })
            }

            for (const c of allComments) {
                const productId = String(c.productId)
                const issueId = String(c.issueId)
                const commentId = String(c.commentId)
                ops.push({
                    ref: db.collection('products').doc(productId).collection('issues').doc(issueId).collection('comments').doc(commentId),
                    data: {
                        commentId,
                        productId,
                        issueId,
                        userId: String(c.userId),
                        text: String(c.text || ''),
                        action: String(c.action || 'none'),
                        created: Number(c.created || 0),
                        updated: Number(c.updated || 0),
                        deleted: c.deleted != null ? Number(c.deleted) : null
                    }
                })
            }

            for (const a of allAttachments) {
                const productId = String(a.productId)
                const attachmentId = String(a.attachmentId)
                ops.push({
                    ref: db.collection('products').doc(productId).collection('attachments').doc(attachmentId),
                    data: {
                        attachmentId,
                        productId,
                        userId: String(a.userId),
                        name: String(a.name || ''),
                        type: String(a.type || 'application/octet-stream'),
                        created: Number(a.created || 0),
                        updated: Number(a.updated || 0),
                        deleted: a.deleted != null ? Number(a.deleted) : null
                    }
                })
            }

            for (const v of allVersions) {
                const productId = String(v.productId)
                const versionId = String(v.versionId)
                const modelType = String(v.modelType)
                const deltaType = v.deltaType != null ? String(v.deltaType) : null
                const imageType = v.imageType != null ? String(v.imageType) : null

                let uvrSummary = null
                const localModel = join(opts.uploadsDir, `${versionId}.${modelType}`)
                if ((modelType === 'ldr' || modelType === 'mpd' || modelType === 'ldraw-model') && existsSync(localModel)) {
                    const text = readFileSync(localModel, 'utf8')
                    uvrSummary = computeUvrSummary(ldrawLib, text, modelType)
                }

                const docData = {
                    versionId,
                    productId,
                    userId: String(v.userId),
                    baseVersionIds: parseSimpleArray(v.baseVersionIds),
                    major: Number(v.major || 0),
                    minor: Number(v.minor || 0),
                    patch: Number(v.patch || 0),
                    description: String(v.description || ''),
                    modelType,
                    deltaType,
                    imageType,
                    created: Number(v.created || 0),
                    updated: Number(v.updated || 0),
                    deleted: v.deleted != null ? Number(v.deleted) : null
                }
                if (uvrSummary) {
                    docData.uvrSummary = uvrSummary
                }

                ops.push({
                    ref: db.collection('products').doc(productId).collection('versions').doc(versionId),
                    data: docData
                })
            }

            await commitDocOps(db, ops, opts.dryRun)
        }

        // 4. Upload product files & report orphans
        if (shouldRunStep(opts, 'uploads')) {
            const referencedLocalNames = new Set()
            const uploadJobs = []

            for (const u of allUsers) {
                if (u.pictureId) {
                    referencedLocalNames.add(`${u.pictureId}.jpg`)
                }
            }

            for (const v of allVersions) {
                const productId = String(v.productId)
                const versionId = String(v.versionId)
                const modelType = String(v.modelType)
                const modelName = `${versionId}.${modelType}`
                referencedLocalNames.add(modelName)
                uploadJobs.push({
                    localName: modelName,
                    storagePath: `uploads/products/${productId}/versions/${modelName}`,
                    contentType: guessContentType(modelName),
                    required: true
                })

                const packedName = `${versionId}-packed.ldr`
                referencedLocalNames.add(packedName)
                if (existsSync(join(opts.uploadsDir, packedName))) {
                    uploadJobs.push({
                        localName: packedName,
                        storagePath: `uploads/products/${productId}/versions/${packedName}`,
                        contentType: 'text/plain',
                        required: false
                    })
                }

                if (v.deltaType) {
                    const deltaName = `${versionId}.${v.deltaType}`
                    referencedLocalNames.add(deltaName)
                    uploadJobs.push({
                        localName: deltaName,
                        storagePath: `uploads/products/${productId}/versions/${deltaName}`,
                        contentType: 'application/json',
                        required: true
                    })
                }

                if (v.imageType) {
                    const imageName = `${versionId}.${v.imageType}`
                    referencedLocalNames.add(imageName)
                    uploadJobs.push({
                        localName: imageName,
                        storagePath: `uploads/products/${productId}/versions/${imageName}`,
                        contentType: 'image/png',
                        required: false
                    })
                }
            }

            for (const a of allAttachments) {
                const productId = String(a.productId)
                const attachmentId = String(a.attachmentId)
                referencedLocalNames.add(attachmentId)
                uploadJobs.push({
                    localName: attachmentId,
                    storagePath: `uploads/products/${productId}/attachments/${attachmentId}/${a.name}`,
                    contentType: String(a.type || 'application/octet-stream'),
                    required: true
                })
            }

            await runPool(uploadJobs, 12, async job => {
                const localPath = join(opts.uploadsDir, job.localName)
                if (!existsSync(localPath)) {
                    if (job.required) {
                        report.counts.storage.missingLocal++
                        report.missingFiles.push(job.localName)
                    }
                    return
                }
                const res = await uploadLocalFile(bucket, localPath, job.storagePath, {
                    contentType: job.contentType,
                    dryRun: opts.dryRun,
                    force: opts.force
                })
                if (res.status === 'uploaded') report.counts.storage.uploaded++
                else if (res.status === 'skipped') report.counts.storage.skipped++
                else report.counts.storage.wouldUpload++
            })

            if (existsSync(opts.uploadsDir)) {
                for (const entry of readdirSync(opts.uploadsDir, { withFileTypes: true })) {
                    if (entry.isFile() && !referencedLocalNames.has(entry.name)) {
                        report.counts.storage.orphans++
                        if (report.orphanFiles.length < 50) {
                            report.orphanFiles.push(entry.name)
                        }
                    }
                }
            }
        }

        // 5. Verification & Migration Record
        if (shouldRunStep(opts, 'verify')) {
            let fsCounts = null
            if (needsDb) {
                try {
                    const [usersSnap, usersPubSnap, productsSnap, membersSnap, versionsSnap, milestonesSnap, issuesSnap, commentsSnap, attachmentsSnap] = await Promise.all([
                        db.collection('users').get(),
                        db.collection('users_public').get(),
                        db.collection('products').get(),
                        db.collectionGroup('members').get(),
                        db.collectionGroup('versions').get(),
                        db.collectionGroup('milestones').get(),
                        db.collectionGroup('issues').get(),
                        db.collectionGroup('comments').get(),
                        db.collectionGroup('attachments').get()
                    ])

                    fsCounts = {
                        users: usersSnap.size,
                        users_public: usersPubSnap.size,
                        products: productsSnap.size,
                        members: membersSnap.size,
                        versions: versionsSnap.size,
                        milestones: milestonesSnap.size,
                        issues: issuesSnap.size,
                        comments: commentsSnap.size,
                        attachments: attachmentsSnap.size
                    }
                } catch (err) {
                    if (!opts.dryRun) {
                        throw err
                    }
                    fsCounts = { skippedInDryRun: String(err?.message || err) }
                }
                report.counts.firestore = fsCounts
            }

            if (!opts.dryRun) {
                if (needsDb) {
                    for (const key of ['users', 'products', 'members', 'versions', 'milestones', 'issues', 'comments', 'attachments']) {
                        if (fsCounts[key] < report.counts.source[key]) {
                            report.verification.ok = false
                            report.verification.diffs.push(`${key}: firestore=${fsCounts[key]} < source=${report.counts.source[key]}`)
                        }
                    }
                    if (fsCounts.users_public < report.counts.source.users) {
                        report.verification.ok = false
                        report.verification.diffs.push(`users_public: firestore=${fsCounts.users_public} < source=${report.counts.source.users}`)
                    }
                }
                if (!opts.skipLdraw && existsSync(opts.ldrawDir)) {
                    const samplePart = opts.renderParts.length > 0 && opts.ldrawMode === 'minimal'
                        ? opts.renderParts[0]
                        : '3005'
                    const ldrawVerify = await verifyLdrawStorageAssets(bucket, samplePart)
                    if (!ldrawVerify.ok) {
                        report.verification.ok = false
                        report.verification.diffs.push(`ldraw storage check failed (missing: ${ldrawVerify.missing.join(', ')})`)
                    }
                }
            }

            if (!opts.dryRun && needsDb) {
                const migrationId = createHash('sha256')
                    .update(`${opts.env}:${SCHEMA_VERSION}:${new Date().toISOString().slice(0, 10)}`)
                    .digest('hex')
                    .slice(0, 16)
                await db.collection('_system').doc('migrations').set({
                    lastMigrationId: migrationId,
                    schemaVersion: SCHEMA_VERSION,
                    updatedAt: new Date().toISOString(),
                    env: opts.env
                }, { merge: true })
                await db.collection('_system').doc('migrations').collection('history').doc(migrationId).set({
                    migrationId,
                    schemaVersion: SCHEMA_VERSION,
                    appliedAt: new Date().toISOString(),
                    env: opts.env,
                    verifiedCounts: fsCounts,
                    sourceCounts: report.counts.source
                })
            }
        }
    } finally {
        if (source) {
            await source.close()
        }
    }

    report.finishedAt = new Date().toISOString()
    const tmpDir = resolve(ROOT_DIR, 'tmp')
    mkdirSync(tmpDir, { recursive: true })
    const reportPath = join(tmpDir, `migration-report-${opts.env}.json`)
    writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8')

    console.log(JSON.stringify({
        reportPath,
        env: report.env,
        dryRun: report.dryRun,
        counts: report.counts,
        verification: report.verification
    }, null, 2))

    if (!report.verification.ok) {
        process.exit(1)
    }
}

main().catch(err => {
    console.error(err)
    process.exit(1)
})
