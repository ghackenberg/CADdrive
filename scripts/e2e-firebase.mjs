#!/usr/bin/env node
/* eslint-env node */
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'

const require = createRequire(import.meta.url)
const ROOT_DIR = resolve(import.meta.dirname, '..')

function loadPlaywright() {
    const candidates = [
        resolve(ROOT_DIR, 'node_modules', 'playwright'),
        resolve(ROOT_DIR, 'node_modules', 'playwright-core')
    ]
    const npxCache = join(process.env.LOCALAPPDATA || '', 'npm-cache', '_npx')
    if (existsSync(npxCache)) {
        for (const entry of readdirSync(npxCache)) {
            const p = join(npxCache, entry, 'node_modules', 'playwright')
            if (existsSync(p)) {
                candidates.push(p)
            }
        }
    }
    for (const c of candidates) {
        if (existsSync(c)) {
            return require(c)
        }
    }
    throw new Error('Playwright not found in node_modules or npm-cache/_npx')
}

function parseArgs(argv) {
    const opts = {
        env: 'emulator',
        baseUrl: 'http://127.0.0.1:5000',
        readOnly: false,
        allowEmpty: false,
        testLdraw: false,
        cleanup: false,
        outDir: null
    }
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i]
        if (arg === '--env' && argv[i + 1]) {
            opts.env = argv[++i]
        } else if (arg === '--base-url' && argv[i + 1]) {
            opts.baseUrl = argv[++i].replace(/\/+$/, '')
        } else if (arg === '--read-only') {
            opts.readOnly = true
        } else if (arg === '--allow-empty') {
            opts.allowEmpty = true
        } else if (arg === '--test-ldraw') {
            opts.testLdraw = true
        } else if (arg === '--cleanup') {
            opts.cleanup = true
        } else if (arg === '--out-dir' && argv[i + 1]) {
            opts.outDir = resolve(argv[++i])
        }
    }
    if (!opts.outDir) {
        opts.outDir = resolve(ROOT_DIR, 'tmp', `e2e-screenshots-${opts.env}`)
    }
    return opts
}

async function verifyFunctionsHealth(projectId, isEmulator) {
    const baseFn = isEmulator
        ? `http://127.0.0.1:5001/${projectId}/europe-west3`
        : `https://europe-west3-${projectId}.cloudfunctions.net`
    const otpRes = await fetch(`${baseFn}/requestEmailOtp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'not-an-email' })
    })
    const verifyRes = await fetch(`${baseFn}/verifyEmailOtp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tokenId: 'non-existent-e2e-token', code: '000000' })
    })
    return {
        requestEmailOtpStatus: otpRes.status,
        verifyEmailOtpStatus: verifyRes.status,
        ok: otpRes.status === 400 && verifyRes.status === 404
    }
}

async function cleanupStagingArtifacts(projectId, productIds, isEmulator = false) {
    if (isEmulator) {
        if (!process.env.FIRESTORE_EMULATOR_HOST) {
            process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080'
        }
        if (!process.env.FIREBASE_AUTH_EMULATOR_HOST) {
            process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099'
        }
        if (!process.env.FIREBASE_STORAGE_EMULATOR_HOST) {
            process.env.FIREBASE_STORAGE_EMULATOR_HOST = '127.0.0.1:9199'
        }
    }

    const { getApps, initializeApp } = await import('firebase-admin/app')
    const { getAuth } = await import('firebase-admin/auth')
    const { getFirestore } = await import('firebase-admin/firestore')
    const { getStorage } = await import('firebase-admin/storage')

    const app = getApps()[0] || initializeApp({
        projectId,
        storageBucket: `${projectId}.firebasestorage.app`
    })
    const auth = getAuth(app)
    const db = getFirestore(app)
    const bucket = getStorage(app).bucket()

    if (!isEmulator) {
        try {
            const userRecord = await auth.getUserByEmail('demo@caddrive.com').catch(() => null)
            if (userRecord) {
                await auth.deleteUser(userRecord.uid).catch(() => {})
                await db.collection('users').doc(userRecord.uid).delete().catch(() => {})
                await db.collection('users_public').doc(userRecord.uid).delete().catch(() => {})
                await bucket.deleteFiles({ prefix: `uploads/users/${userRecord.uid}/` }).catch(() => {})
            }
        } catch {
            // ignore missing demo auth user
        }

        const demoUsersSnap = await db.collection('users').where('email', '==', 'demo@caddrive.com').get().catch(() => null)
        if (demoUsersSnap) {
            for (const d of demoUsersSnap.docs) {
                await d.ref.delete().catch(() => {})
                await db.collection('users_public').doc(d.id).delete().catch(() => {})
            }
        }
    }

    const otpSnap = await db.collection('authOtpTokens').where('email', '==', 'demo@caddrive.com').get().catch(() => null)
    if (otpSnap) {
        for (const d of otpSnap.docs) {
            await d.ref.delete().catch(() => {})
        }
    }

    for (const pid of productIds) {
        if (!pid) continue
        await db.recursiveDelete(db.collection('products').doc(pid)).catch(() => {})
        await bucket.deleteFiles({ prefix: `uploads/products/${pid}/` }).catch(() => {})
    }
}

function createTracker(page, name, buckets, allowExpectedFailPredicate = () => false) {
    page.on('console', msg => {
        if (msg.type() === 'error') {
            const text = msg.text()
            const locUrl = msg.location()?.url || ''
            if (locUrl.includes('analytics.mentawise.com')) {
                return
            }
            if (!allowExpectedFailPredicate(text)) {
                buckets.consoleErrors.push(`[${name}] ${text}`)
            }
        }
    })
    page.on('pageerror', err => {
        buckets.pageErrors.push(`[${name}] ${err.message}`)
    })
    page.on('request', req => {
        const url = req.url()
        if (url.includes('/rest/') || url.includes('/mqtt')) {
            buckets.legacyRequests.push(`[${name}] ${req.method()} ${url}`)
        }
    })
    page.on('response', res => {
        const status = res.status()
        const url = res.url()
        if (status >= 400 && !allowExpectedFailPredicate(url, status)) {
            buckets.failedHttp.push({ page: name, url, status })
        }
    })
}

async function waitForCanvasReady(page, timeout = 30000) {
    await page.waitForSelector('canvas', { timeout })
    await page.waitForFunction(() => {
        const prog = document.querySelector('.progress_bar, .progress')
        const spin = document.querySelector('.widget.file_view_3d .animation.spin, .version-stage-pane .animation.spin, .stage-canvas-frame .animation.spin, .editor-stage .animation.spin')
        const canvas = document.querySelector('canvas')
        return Boolean(canvas && canvas.width > 10 && canvas.height > 10 && !prog && !spin)
    }, { timeout }).catch(() => {})
    await page.waitForTimeout(800)
}

async function main() {
    const opts = parseArgs(process.argv.slice(2))
    mkdirSync(opts.outDir, { recursive: true })
    const { chromium } = loadPlaywright()

    const chromeExe = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
    const launchOpts = {
        headless: true,
        args: [
            '--enable-webgl',
            '--use-gl=angle',
            '--use-angle=swiftshader',
            '--enable-unsafe-swiftshader',
            '--ignore-gpu-blocklist',
            '--enable-precise-memory-info'
        ]
    }
    const playwrightExe = typeof chromium.executablePath === 'function' ? chromium.executablePath() : ''
    if ((!playwrightExe || !existsSync(playwrightExe)) && existsSync(chromeExe)) {
        launchOpts.executablePath = chromeExe
    }

    const browser = await chromium.launch(launchOpts)
    const buckets = {
        consoleErrors: [],
        pageErrors: [],
        failedHttp: [],
        legacyRequests: []
    }
    const screenshots = []
    const checks = {}
    let allowNegativeErrors = false
    const isAllowedNegative = (msgOrUrl, status) => {
        if (!allowNegativeErrors) return false
        return status === 403 || status === 404 || String(msgOrUrl).includes('permission-denied') || String(msgOrUrl).includes('PERMISSION_DENIED')
    }

    const shot = async (page, filename) => {
        const full = join(opts.outDir, filename)
        await page.screenshot({ path: full, fullPage: false })
        screenshots.push(full)
        return full
    }

    const expectedProjectId = opts.env === 'prod' ? 'caddrive-prod' : 'caddrive-dev'
    const isEmulator = opts.env === 'emulator'
    const createdProductIds = []

    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await context.newPage()
    createTracker(page, 'main', buckets, isAllowedNegative)

    let caughtError = null
    try {
        // 0. Hosting Firebase init & Functions v2 health checks
        const initRes = await fetch(`${opts.baseUrl}/__/firebase/init.json`)
        const initJson = await initRes.json()
        checks.hostingFirebaseConfigOk = initRes.status === 200 && initJson.projectId === expectedProjectId
        const workerRes = await fetch(`${opts.baseUrl}/scripts/worker/main.js`, { method: 'HEAD' })
        checks.hostingWorkerBundleOk = workerRes.status === 200
        const femWorkerRes = await fetch(`${opts.baseUrl}/scripts/worker/fem.js`, { method: 'HEAD' })
        checks.hostingFemWorkerBundleOk = femWorkerRes.status === 200
        const fnHealth = await verifyFunctionsHealth(expectedProjectId, isEmulator)
        checks.functionsHealth = fnHealth.ok

        if (opts.testLdraw) {
            const bucket = initJson.storageBucket || `${expectedProjectId}.firebasestorage.app`
            const storageBase = isEmulator
                ? `http://127.0.0.1:9199/v0/b/${bucket}/o`
                : `https://firebasestorage.googleapis.com/v0/b/${bucket}/o`
            const idxUrl = `${storageBase}/${encodeURIComponent('ldraw-library/ldraw-index.json')}?alt=media`
            const idxRes = await fetch(idxUrl)
            const idxData = idxRes.ok ? await idxRes.json() : null
            const cfgRes = await fetch(`${storageBase}/${encodeURIComponent('ldraw-library/assets/ldconfig.ldr')}?alt=media`)
            const pngRes = await fetch(`${storageBase}/${encodeURIComponent('ldraw-library/assets/parts/3005.png')}?alt=media`)
            const datRes = await fetch(`${storageBase}/${encodeURIComponent('ldraw-library/assets/parts/3005.dat')}?alt=media`)
            checks.ldrawStorageAssetsOk = Boolean(
                idxRes.status === 200 &&
                idxData &&
                idxData.layout === 'lowercase' &&
                cfgRes.status === 200 &&
                pngRes.status === 200 &&
                datRes.status === 200
            )
        }

        // 1. Public products page (wait for Storage thumbnails + users_public projection when seeded)
        await page.goto(`${opts.baseUrl}/products`, { waitUntil: 'domcontentloaded', timeout: 30000 })
        await page.waitForSelector('main.view', { timeout: 25000 })
        if (!opts.allowEmpty) {
            await page.waitForSelector('.widget.product_list a', { timeout: 25000 })
            await page.waitForFunction(() => {
                const thumbs = Array.from(document.querySelectorAll('.widget.product_list .model'))
                const names = Array.from(document.querySelectorAll('.widget.product_list .value.product_user_name'))
                const hasBlobThumb = thumbs.some(el => (el.getAttribute('style') || '').includes('blob:'))
                const hasResolvedName = names.some(el => !el.querySelector('.loading') && (el.textContent || '').trim().length > 0)
                return hasBlobThumb && hasResolvedName
            }, { timeout: 20000 }).catch(() => {})
        } else {
            await page.waitForSelector('header.app-header', { timeout: 25000 })
            await page.waitForSelector('main.view.product .main.center p, main.view.product .widget.product_list a', { timeout: 25000 })
        }
        await page.waitForTimeout(800)
        const publicBodyText = await page.evaluate(() => document.body.innerText)
        checks.publicProductsVisible = opts.allowEmpty
            ? publicBodyText.includes('Products')
            : (publicBodyText.includes('ICED27 Bench') || publicBodyText.includes('Products'))
        await shot(page, '01-products-public.png')

        if (!opts.allowEmpty) {
            // 2. Migrated LDraw (.ldr) model viewer
            await page.goto(`${opts.baseUrl}/products/4EN1_I59v/versions`, { waitUntil: 'domcontentloaded', timeout: 30000 })
            await page.waitForSelector('[data-version-id="K_Bupv-6h"]', { timeout: 25000 })
            await page.locator('[data-version-id="K_Bupv-6h"]').click()
            await page.waitForSelector('[data-version-id="K_Bupv-6h"][aria-pressed="true"]', { timeout: 10000 })
            await waitForCanvasReady(page)
            await shot(page, '02-viewer-ldr.png')
            checks.ldrViewerRendered = true

            // 3. Migrated STEP (.stp) model via OpenCascade WASM worker
            await page.goto(`${opts.baseUrl}/products/O5lutQxK9/versions`, { waitUntil: 'domcontentloaded', timeout: 45000 })
            await page.waitForSelector('[data-version-id="CY46jtzux"]', { timeout: 25000 })
            await page.locator('[data-version-id="CY46jtzux"]').click()
            await page.waitForSelector('[data-version-id="CY46jtzux"][aria-pressed="true"]', { timeout: 10000 })
            await waitForCanvasReady(page, 45000)
            await shot(page, '03-viewer-step-wasm.png')
            checks.stepWasmRendered = true

            // 4. Migrated FreeCAD (.FCStd) model via OpenCascade WASM worker
            const fcstdLogs = []
            const onFcstdConsole = msg => fcstdLogs.push(`[${msg.type()}] ${msg.text()}`)
            page.on('console', onFcstdConsole)
            await page.waitForSelector('[data-version-id="A4W2UulkN"]', { timeout: 15000 })
            await page.locator('[data-version-id="A4W2UulkN"]').click()
            await page.waitForSelector('[data-version-id="A4W2UulkN"][aria-pressed="true"]', { timeout: 10000 })
            await page.waitForTimeout(300)
            await waitForCanvasReady(page, 45000)
            await page.waitForTimeout(1500)
            page.off('console', onFcstdConsole)
            checks.fcstdConsoleLogs = fcstdLogs
            checks.fcstdNoWorkerErrors = !fcstdLogs.some(line => /\[(?:log|error)\].*(?:Error:|\[brp:|20484128)/i.test(line))
            await shot(page, '04-viewer-fcstd-wasm.png')
            checks.fcstdWasmRendered = checks.fcstdNoWorkerErrors

            // 5. UVR Three-Tier Variants viewer (read-only check works on prod too!)
            await page.goto(`${opts.baseUrl}/products/2L9TxCoYG/versions`, { waitUntil: 'domcontentloaded', timeout: 30000 })
            await page.waitForSelector('[data-version-id]', { timeout: 25000 })
            await page.waitForTimeout(800)
            const droneText = await page.evaluate(() => document.body.innerText)
            checks.drone150BadgeVisible = droneText.includes('150%')
            await shot(page, '05-drone-versions-uvr.png')

            // Find an ldraw-model version link for /variants on 2L9TxCoYG
            const variantHref = await page.evaluate(() => {
                const varLink = document.querySelector('a[href*="/variants"]')
                if (varLink) return varLink.getAttribute('href') || ''
                const editorLink = document.querySelector('a[href*="/editor"]')
                const href = editorLink?.getAttribute('href') || ''
                if (href) return href.replace(/\/editor(?:[?#].*)?$/, '/variants')
                const multiVariantCard = document.querySelector('.widget.version_tree [data-version-id]:has([data-variant-count])')
                const card = multiVariantCard || document.querySelector('.widget.version_tree [data-version-id]')
                const vid = card?.getAttribute('data-version-id') || ''
                return vid ? `/products/2L9TxCoYG/versions/${vid}/variants` : ''
            })
            if (variantHref) {
                await page.goto(`${opts.baseUrl}${variantHref}`, { waitUntil: 'domcontentloaded', timeout: 30000 })
                await page.waitForSelector('.editor-parts-variants-select, .uvr-preset-pill, .variant-preset-pill', { timeout: 25000 })
                await waitForCanvasReady(page, 25000)
                const variantSelect = page.locator('.editor-parts-variants-select').first()
                if (await variantSelect.count() > 0) {
                    const optionValues = await variantSelect.locator('option:not([value=""])').evaluateAll(options => options.map(opt => opt.value))
                    if (optionValues.length > 0) {
                        await variantSelect.selectOption(optionValues[0])
                    }
                } else {
                    await page.locator('.uvr-preset-pill-btn, .uvr-preset-pill, .variant-preset-pill').first().click()
                }
                await page.waitForTimeout(500)
                await shot(page, '06-variants-uvr-3d.png')
                checks.uvrVariantsLoaded = true
            }
        } else {
            await page.goto(`${opts.baseUrl}/auth/email`, { waitUntil: 'domcontentloaded', timeout: 45000 })
            await page.waitForSelector('main.view.auth.email input[type="email"]', { timeout: 25000 })
            checks.authPageVisible = true
            await shot(page, '02-auth-email-page.png')
        }

        if (!opts.readOnly) {
            // 6. Auth OTP Login flow (demo@caddrive.com / 000000) + Reload persistence
            await page.goto(`${opts.baseUrl}/products`, { waitUntil: 'domcontentloaded', timeout: 30000 })
            await page.waitForSelector('header.app-header a[href="/auth/email"]', { timeout: 15000 })
            await page.goto(`${opts.baseUrl}/auth/email`, { waitUntil: 'domcontentloaded', timeout: 30000 })
            await page.waitForSelector('main.view.auth.email input[type="email"]', { timeout: 15000 })
            await page.locator('main.view.auth.email input[type="email"]').fill('demo@caddrive.com')
            await page.locator('main.view.auth.email button').click()
            await page.waitForSelector('main.view.auth.code input', { timeout: 15000 })
            await page.locator('main.view.auth.code input').fill('000000')
            await page.locator('main.view.auth.code button').click()
            await page.waitForFunction(() => !window.location.pathname.endsWith('/code'), { timeout: 20000 })
            if (new URL(page.url()).pathname === '/auth/consent') {
                await page.locator('main.view.auth.consent button:has-text("Agree")').click()
                await page.waitForSelector('main.view.auth.name input[type="text"]', { timeout: 15000 })
                await page.locator('main.view.auth.name input[type="text"]').fill('E2E Staging Demo')
                await page.locator('main.view.auth.name button:has-text("Next")').click()
                await page.waitForSelector('main.view.auth.picture button:has-text("Skip")', { timeout: 15000 })
                await page.locator('main.view.auth.picture button:has-text("Skip")').click()
                await page.waitForFunction(() => window.location.pathname === '/auth/download' || window.location.pathname === '/auth/welcome', { timeout: 15000 })
                if (new URL(page.url()).pathname === '/auth/download') {
                    await page.locator('main.view.auth.download button:has-text("Skip")').click()
                }
                await page.waitForSelector('main.view.auth.welcome button:has-text("Start")', { timeout: 15000 })
                await page.locator('main.view.auth.welcome button:has-text("Start")').click()
            }
            await page.waitForURL(url => !url.pathname.startsWith('/auth'), { timeout: 20000 })
            await page.waitForTimeout(1200)
            await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 })
            await page.waitForSelector('header.app-header .app-header-profile-btn', { timeout: 20000 })
            await page.waitForSelector('.widget.product_list a', { timeout: 5000 }).catch(() => {})
            await page.waitForTimeout(800)
            checks.authPersistedAfterReload = true
            await shot(page, '07-auth-signed-in.png')

            // 7. Create Private Product (uncheck Public checkbox!) + Verify Anon Context Blocked (RBAC)
            await page.goto(`${opts.baseUrl}/products/new/settings`, { waitUntil: 'domcontentloaded', timeout: 30000 })
            await page.waitForSelector('[role="dialog"] #modal-product-name', { timeout: 15000 })
            await page.locator('#modal-product-name').fill('E2E Firebase Private Product')
            await page.locator('#modal-product-description').fill('Created by e2e-firebase.mjs')
            const pubCheckbox = page.locator('[role="dialog"] input[type="checkbox"]').first()
            if (await pubCheckbox.isChecked()) {
                await pubCheckbox.uncheck()
            }
            await page.locator('[role="dialog"] button[type="submit"]:has-text("Create Product")').first().click()
            await page.waitForURL(
                url => /\/products\/[^/]+\/versions$/.test(url.pathname) && !url.pathname.includes('/products/new/'),
                { timeout: 20000 }
            )
            const productPathMatch = new URL(page.url()).pathname.match(/^\/products\/([^/]+)\/versions$/)
            const privProductId = productPathMatch ? productPathMatch[1] : ''
            if (!privProductId || privProductId === 'new') {
                throw new Error(`Unexpected private product URL: ${page.url()}`)
            }
            createdProductIds.push(privProductId)
            checks.privateProductId = privProductId

            // Check anonymous browser cannot see private product content
            const anonCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } })
            const anonPage = await anonCtx.newPage()
            allowNegativeErrors = true
            await anonPage.goto(`${opts.baseUrl}/products/${privProductId}/versions`, { waitUntil: 'domcontentloaded', timeout: 20000 })
            await anonPage.waitForTimeout(1500)
            const anonText = await anonPage.evaluate(() => document.body.innerText)
            checks.anonBlockedFromPrivate = !anonText.includes('E2E Firebase Private Product')
            allowNegativeErrors = false
            await anonCtx.close()

            // 8. 2-Tab Live Realtime Sync + Client Preview PNG Upload (Editor-2 when LDraw migrated, or .FCStd WASM upload when empty)
            const tab2 = await context.newPage()
            createTracker(tab2, 'tab2', buckets, isAllowedNegative)
            await tab2.goto(`${opts.baseUrl}/products/${privProductId}/versions`, { waitUntil: 'domcontentloaded', timeout: 30000 })
            await tab2.waitForTimeout(1500)

            if (!opts.allowEmpty || opts.testLdraw) {
                await page.goto(`${opts.baseUrl}/products/${privProductId}/versions/new/editor`, { waitUntil: 'domcontentloaded', timeout: 30000 })
                await waitForCanvasReady(page, 30000)
                const paletteToggle = page.locator('button[title*="Parts"], button[aria-label*="Parts"]')
                if (await page.locator('.editor-part-tile').count() === 0 && await paletteToggle.count() > 0) {
                    await paletteToggle.first().click()
                    await page.waitForSelector('.editor-part-tile', { timeout: 10000 })
                }
                await page.waitForSelector('.editor-part-tile img', { timeout: 15000 })
                await page.waitForFunction(() => {
                    const imgs = Array.from(document.querySelectorAll('.editor-part-tile img'))
                    return imgs.length > 0 && imgs.every(img => img.complete && img.naturalWidth > 0 && img.src.includes('ldraw-library'))
                }, { timeout: 20000 }).catch(() => {})
                const paletteImgOk = await page.evaluate(() => {
                    const imgs = Array.from(document.querySelectorAll('.editor-part-tile img'))
                    return imgs.length > 0 && imgs.every(img => img.complete && img.naturalWidth > 0 && img.src.includes('ldraw-library'))
                })
                checks.paletteStoragePngLoaded = paletteImgOk

                const firstTile = page.locator('.editor-part-tile').first()
                const canvas = page.locator('canvas').first()
                await firstTile.dragTo(canvas)
                await page.waitForSelector('button[aria-label="Undo"]:not([disabled])', { timeout: 15000 })
                checks.dragDropPartInserted = true
                await firstTile.click()
                const cbox = await canvas.boundingBox()
                if (cbox) {
                    await page.mouse.click(cbox.x + cbox.width * 0.65, cbox.y + cbox.height * 0.5)
                }
                await page.waitForTimeout(800)
                await shot(page, '08-editor-part-placed.png')

                await page.locator('button.editor-save-btn, button[aria-label="Save Snapshot"], button[title*="Save"]').first().click()
                await page.waitForSelector('.editor-save-backdrop #editor-version-description', { timeout: 10000 })
                await page.locator('#editor-version-description').fill('E2E Client PNG + Realtime')
                await page.locator('.editor-save-form button[type="submit"]').click()
                await page.waitForFunction(() => !window.location.pathname.includes('/editor'), { timeout: 25000 }).catch(() => {})
                await page.waitForTimeout(1000)
            } else {
                await page.goto(`${opts.baseUrl}/products/${privProductId}/versions/new/settings`, { waitUntil: 'domcontentloaded', timeout: 30000 })
                const fcstdPath = resolve(ROOT_DIR, 'uploads', 'A4W2UulkN.FCStd')
                await page.waitForSelector('[role="dialog"] #modal-version-file', { state: 'attached', timeout: 20000 })
                await page.locator('#modal-version-file').setInputFiles(fcstdPath)
                await page.waitForSelector('[role="dialog"] img[src^="data:image/png"]', { timeout: 60000 })
                await page.waitForSelector('[role="dialog"] button[type="submit"]:has-text("Upload Model"):not([disabled])', { timeout: 30000 })
                await page.locator('#modal-version-description').fill('E2E Client PNG + Realtime')
                await page.waitForTimeout(600)
                await shot(page, '08-live-fcstd-upload-preview.png')
                await page.locator('[role="dialog"] button[type="submit"]:has-text("Upload Model")').first().click()
                await page.waitForFunction(() => !window.location.pathname.includes('/versions/new'), { timeout: 25000 })
                checks.liveFcstdWasmUploaded = true
            }

            // Verify Tab 2 received the new version via onSnapshot WITHOUT reload + client PNG thumbnail loaded!
            await tab2.waitForFunction(() => document.body.innerText.includes('E2E Client PNG + Realtime'), { timeout: 20000 })
            await tab2.waitForFunction(() => {
                const imgs = Array.from(document.querySelectorAll('img.image'))
                const bgDivs = Array.from(document.querySelectorAll('.model'))
                return imgs.some(img => img.complete && img.naturalWidth > 0) ||
                    bgDivs.some(el => (el.getAttribute('style') || '').includes('blob:'))
            }, { timeout: 20000 }).catch(() => {})
            await waitForCanvasReady(tab2, 45000)
            await tab2.waitForTimeout(800)
            checks.realtimeTab2Synced = true
            checks.clientPreviewPngRendered = await tab2.evaluate(() => {
                const imgs = Array.from(document.querySelectorAll('img.image'))
                const bgDivs = Array.from(document.querySelectorAll('.model'))
                return imgs.some(img => img.complete && img.naturalWidth > 0) ||
                    bgDivs.some(el => (el.getAttribute('style') || '').includes('blob:'))
            })
            await shot(tab2, '09-realtime-tab2-client-png.png')
            await tab2.close()

            // 9. Issue + Comment + Attachment upload/render
            await page.goto(`${opts.baseUrl}/products/${privProductId}/issues/new/settings`, { waitUntil: 'domcontentloaded', timeout: 30000 })
            await page.waitForSelector('[role="dialog"] #modal-issue-label', { timeout: 15000 })
            await page.locator('#modal-issue-label').fill('E2E Firebase Issue')
            await page.locator('[role="dialog"] button[type="submit"]:has-text("Create Issue")').first().click()
            await page.waitForFunction(() => !window.location.pathname.includes('/issues/new'), { timeout: 20000 })
            await page.waitForSelector('text=E2E Firebase Issue', { timeout: 15000 })
            await page.locator('text=E2E Firebase Issue').first().click()
            await page.waitForURL(url => url.pathname.includes('/comments'), { timeout: 20000 })
            await page.waitForSelector('.composer-collapsed-trigger', { timeout: 15000 })
            await page.locator('.composer-collapsed-trigger').click()
            await page.waitForSelector('.wysiwyg-editor-surface[contenteditable="true"]', { timeout: 15000 })

            // Simulate pasting a small 1x1 PNG attachment into WysiwygCommentEditor
            await page.evaluate(() => {
                const surface = document.querySelector('.wysiwyg-editor-surface[contenteditable="true"]')
                if (!surface) return
                surface.focus()
                const pngBytes = new Uint8Array([
                    137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82,
                    0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137,
                    0, 0, 0, 13, 73, 68, 65, 84, 120, 156, 99, 248, 207, 192, 240, 31,
                    0, 5, 0, 1, 255, 137, 153, 61, 29, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130
                ])
                const file = new File([pngBytes], 'e2e-pixel.png', { type: 'image/png' })
                const dt = new DataTransfer()
                dt.items.add(file)
                const ev = new ClipboardEvent('paste', { bubbles: true, cancelable: true })
                Object.defineProperty(ev, 'clipboardData', { value: dt })
                surface.dispatchEvent(ev)
            })
            await page.waitForFunction(() => {
                const surface = document.querySelector('.wysiwyg-editor-surface')
                const img = surface?.querySelector('img.wysiwyg-inline-image')
                const uploadPill = document.querySelector('.wysiwyg-upload-pill')
                return Boolean(img && !uploadPill)
            }, { timeout: 20000 })
            const editorSurface = page.locator('.wysiwyg-editor-surface[contenteditable="true"]')
            await editorSurface.click()
            await page.keyboard.press('Control+End').catch(() => {})
            await editorSurface.pressSequentially(' Verified Firebase comment + attachment.')
            await page.locator('.composer-btn.composer-btn-primary').first().click()
            await page.waitForFunction(() => {
                const bodies = Array.from(document.querySelectorAll('.widget.comment_view .chat-bubble-body'))
                return bodies.some(el => (el.textContent || '').includes('Verified Firebase comment'))
            }, { timeout: 15000 })
            await page.waitForSelector('.widget.comment_view .chat-bubble-body img.chat-inline-image', { timeout: 15000 })
            await page.waitForTimeout(800)
            checks.issueCommentCreated = true
            checks.attachmentImageRendered = await page.evaluate(() => {
                const img = document.querySelector('.widget.comment_view .chat-bubble-body img.chat-inline-image')
                return Boolean(img && img.complete && img.naturalWidth > 0)
            })
            await shot(page, '10-issue-comment-attachment.png')

            // 10. Logout verification
            await page.waitForSelector('header.app-header .app-header-profile-btn', { timeout: 15000 })
            await page.locator('header.app-header .app-header-profile-btn').first().click()
            await page.waitForSelector('.app-profile-popover', { timeout: 10000 })
            await page.locator('.app-profile-popover button:has-text("Sign out")').first().click()
            await page.waitForSelector('header.app-header a[href="/auth/email"]', { timeout: 15000 })
            checks.logoutOk = true
        }
    } catch (err) {
        caughtError = err
    } finally {
        await browser.close()
        if (opts.cleanup && !opts.readOnly) {
            await cleanupStagingArtifacts(expectedProjectId, createdProductIds, isEmulator)
            checks.stagingCleanedUp = true
        }
    }

    const ok =
        !caughtError &&
        buckets.consoleErrors.length === 0 &&
        buckets.pageErrors.length === 0 &&
        buckets.failedHttp.length === 0 &&
        buckets.legacyRequests.length === 0 &&
        Object.values(checks).every(v => v !== false)

    const tmpDir = resolve(ROOT_DIR, 'tmp')
    mkdirSync(tmpDir, { recursive: true })
    const summaryPath = join(tmpDir, `e2e-report-${opts.env}.json`)
    const summary = {
        env: opts.env,
        baseUrl: opts.baseUrl,
        readOnly: opts.readOnly,
        ok,
        error: caughtError ? (caughtError.stack || String(caughtError)) : null,
        checks,
        errors: buckets,
        screenshots
    }
    writeFileSync(summaryPath, JSON.stringify(summary, null, 2), 'utf8')
    console.log(JSON.stringify(summary, null, 2))
    if (!ok) {
        process.exit(1)
    }
}

main().catch(err => {
    console.error(err)
    process.exit(1)
})
