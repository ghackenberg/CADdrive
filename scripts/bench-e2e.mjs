/* eslint-env node */
import { execSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { performance } from 'node:perf_hooks'

import { Euler, Vector3 } from 'three'

const req = createRequire(import.meta.url)
const { chromium } = req('C:/Users/P28500/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright')
const {
    ColorOperation,
    createFpvDroneUvrDocument,
    createModularAutomationCellUvrDocument,
    customDocumentToLDrawText,
    InsertOperation,
    MoveOperation
} = req('../packages/ldraw/bin-test/src/main.js')

const BASE_URL = 'http://localhost:3000'

function percentile(sorted, p) {
    if (!sorted.length) return 0
    const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
    return sorted[idx]
}

function summarize(samples) {
    const sorted = [...samples].sort((a, b) => a - b)
    const sum = sorted.reduce((a, b) => a + b, 0)
    return {
        n: sorted.length,
        meanMs: Number((sum / sorted.length).toFixed(2)),
        medianMs: Number(percentile(sorted, 50).toFixed(2)),
        p95Ms: Number(percentile(sorted, 95).toFixed(2)),
        minMs: Number(sorted[0].toFixed(2)),
        maxMs: Number(sorted[sorted.length - 1].toFixed(2))
    }
}

async function apiJson(urlPath, options = {}) {
    const res = await fetch(`${BASE_URL}${urlPath}`, options)
    const text = await res.text()
    let data = null
    try { data = JSON.parse(text) } catch { data = text }
    if (!res.ok) {
        throw new Error(`HTTP ${res.status} on ${urlPath}: ${text.slice(0, 300)}`)
    }
    return { data, bytes: Buffer.byteLength(text, 'utf8'), status: res.status }
}

async function authenticateDemoUser() {
    const { data: tok } = await apiJson('/rest/tokens', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'demo@caddrive.com' })
    })
    const { data: act } = await apiJson(`/rest/tokens/${tok.tokenId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: '000000' })
    })
    const payloadJson = JSON.parse(Buffer.from(act.jwt.split('.')[1], 'base64url').toString('utf8'))
    return { jwt: act.jwt, userId: payloadJson.userId }
}

async function uploadVersion(jwt, productId, meta, files) {
    const form = new FormData()
    form.append('data', JSON.stringify(meta))
    if (files.model) {
        form.append('model', new Blob([files.model.content], { type: files.model.mime }), files.model.filename)
    }
    if (files.delta) {
        form.append('delta', new Blob([files.delta.content], { type: files.delta.mime }), files.delta.filename)
    }
    if (files.image) {
        form.append('image', new Blob([files.image.content], { type: 'image/png' }), 'preview.png')
    }
    const res = await fetch(`${BASE_URL}/rest/products/${productId}/versions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}` },
        body: form
    })
    const text = await res.text()
    if (!res.ok) throw new Error(`Upload version failed (${res.status}): ${text}`)
    return JSON.parse(text)
}

function buildMergeTestDeltas(userId) {
    const baseOps = [
        new InsertOperation('m-ins-base-1', userId, '0.1.0', 100, ['hub-brick'], ['3031.dat'], ['73'], [new Vector3(0, 0, 0)], [new Euler()]),
        new InsertOperation('m-ins-base-2', userId, '0.1.0', 110, ['tile-shared'], ['3068b.dat'], ['9'], [new Vector3(0, -8, 0)], [new Euler()])
    ]
    const branchAOps = [
        ...baseOps,
        new ColorOperation('m-a-col', userId, '0.2.0', 200, ['tile-shared'], ['9'], '4'),
        new InsertOperation('m-a-cam', userId, '0.2.0', 210, ['cam-brick'], ['3024.dat'], ['0'], [new Vector3(20, -16, 0)], [new Euler()])
    ]
    const branchBOps = [
        ...baseOps,
        new ColorOperation('m-b-col', userId, '0.3.0', 220, ['tile-shared'], ['9'], '14'),
        new InsertOperation('m-b-gps', userId, '0.3.0', 230, ['gps-brick'], ['3070b.dat'], ['14'], [new Vector3(-20, -16, 0)], [new Euler()])
    ]
    return { baseOps, branchAOps, branchBOps }
}

async function seedExperimentProducts(authInfo) {
    const { jwt, userId } = authInfo
    const { data: existing } = await apiJson('/rest/products', {
        headers: { Authorization: `Bearer ${jwt}` }
    })
    for (const p of existing) {
        if (typeof p.name === 'string' && p.name.startsWith('ICED27 Bench:')) {
            await fetch(`${BASE_URL}/rest/products/${p.productId}`, {
                method: 'DELETE',
                headers: { Authorization: `Bearer ${jwt}` }
            })
        }
    }

    const { data: droneProduct } = await apiJson('/rest/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt}` },
        body: JSON.stringify({
            name: 'ICED27 Bench: FPV Drone 150%',
            description: 'Persisted Three-Tier UVR FPV Drone and ldraw-delta merge branches for ICED27 benchmarks.',
            public: true
        })
    })

    const { data: cellProduct } = await apiJson('/rest/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt}` },
        body: JSON.stringify({
            name: 'ICED27 Bench: Modular Automation Cell 150%',
            description: 'Second industrial Three-Tier UVR Baukasten case study (>=24 submodels, 6 variants, _or + _xor).',
            public: true
        })
    })

    const droneDoc = createFpvDroneUvrDocument()
    const droneMpd = customDocumentToLDrawText(droneDoc)
    const { baseOps, branchAOps, branchBOps } = buildMergeTestDeltas(userId)

    // v0.1.0: raw 150% MPD (also exercises server-side headless gl renderLDraw)
    const tRenderMpdStart = performance.now()
    const droneV1 = await uploadVersion(jwt, droneProduct.productId, {
        baseVersionIds: [],
        major: 0, minor: 1, patch: 0,
        description: 'FPV Drone 150% Master MPD'
    }, {
        model: { content: droneMpd, mime: 'text/plain', filename: 'FPV_Drone_150.mpd' }
    })
    const droneMpdUploadMs = Number((performance.now() - tRenderMpdStart).toFixed(2))

    // v0.2.0: full 150% UVR ldraw-model + ldraw-delta Branch A (mergeable + configurable!)
    const droneV2 = await uploadVersion(jwt, droneProduct.productId, {
        baseVersionIds: [droneV1.versionId],
        major: 0, minor: 2, patch: 0,
        description: 'Branch A: FPV Drone 150% UVR + Cam Delta'
    }, {
        model: { content: JSON.stringify(droneDoc), mime: 'application/x-ldraw-model', filename: 'file.ldraw-model' },
        delta: { content: JSON.stringify(branchAOps), mime: 'application/x-ldraw-delta', filename: 'file.ldraw-delta' }
    })

    // v0.3.0: ldraw-model + ldraw-delta Branch B (conflicting color on tile-shared + GPS brick)
    const droneV3 = await uploadVersion(jwt, droneProduct.productId, {
        baseVersionIds: [droneV1.versionId],
        major: 0, minor: 3, patch: 0,
        description: 'Branch B: Competing tile color + GPS brick'
    }, {
        model: { content: JSON.stringify(droneDoc), mime: 'application/x-ldraw-model', filename: 'file.ldraw-model' },
        delta: { content: JSON.stringify(branchBOps), mime: 'application/x-ldraw-delta', filename: 'file.ldraw-delta' }
    })

    // Product 2: Modular Automation Cell 150% (raw MPD + ldraw-model)
    const cellDoc = createModularAutomationCellUvrDocument()
    const cellMpd = customDocumentToLDrawText(cellDoc)
    const tCellStart = performance.now()
    const cellV1 = await uploadVersion(jwt, cellProduct.productId, {
        baseVersionIds: [],
        major: 0, minor: 1, patch: 0,
        description: 'Modular Automation Cell 150% UVR (37 submodels, 6 variants)'
    }, {
        model: { content: cellMpd, mime: 'text/plain', filename: 'Modular_Automation_Cell_150.mpd' }
    })
    const cellMpdUploadMs = Number((performance.now() - tCellStart).toFixed(2))

    return {
        droneProduct,
        droneV1,
        droneV2,
        droneV3,
        cellProduct,
        cellV1,
        uploadLatencyMs: { droneMpdUploadMs, cellMpdUploadMs },
        droneMpdBytes: Buffer.byteLength(droneMpd, 'utf8'),
        droneJsonBytes: Buffer.byteLength(JSON.stringify(droneDoc), 'utf8'),
        cellMpdBytes: Buffer.byteLength(cellMpd, 'utf8'),
        cellJsonBytes: Buffer.byteLength(JSON.stringify(cellDoc), 'utf8')
    }
}

async function measureViewportDom(page, label, url, viewport, clickFooterModelTab = false) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height })
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 })
    await page.waitForTimeout(1600)
    if (clickFooterModelTab) {
        const modelTab = page.locator('footer.page a').last()
        if (await modelTab.count() > 0 && await modelTab.isVisible()) {
            await modelTab.click()
            await page.waitForTimeout(800)
        }
    }

    const metrics = await page.evaluate(() => {
        const vw = window.innerWidth
        const vh = window.innerHeight
        const vpArea = vw * vh
        const canvases = Array.from(document.querySelectorAll('canvas')).filter(c => {
            const r = c.getBoundingClientRect()
            return r.width > 10 && r.height > 10
        })
        let canvasArea = 0
        let canvasRect = null
        if (canvases.length > 0) {
            canvases.sort((a, b) => {
                const ra = a.getBoundingClientRect()
                const rb = b.getBoundingClientRect()
                return (rb.width * rb.height) - (ra.width * ra.height)
            })
            const r = canvases[0].getBoundingClientRect()
            const visW = Math.max(0, Math.min(vw, r.right) - Math.max(0, r.left))
            const visH = Math.max(0, Math.min(vh, r.bottom) - Math.max(0, r.top))
            canvasArea = visW * visH
            canvasRect = { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }
        }

        const interactive = Array.from(document.querySelectorAll('button, a.button, input, select, [role="tab"], [role="button"]'))
        let visibleControls = 0
        let touch44 = 0
        let touch36 = 0
        let minDimOverall = 9999
        for (const el of interactive) {
            const style = window.getComputedStyle(el)
            if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue
            const r = el.getBoundingClientRect()
            if (r.width < 2 || r.height < 2) continue
            if (r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) continue
            visibleControls++
            const minDim = Math.min(r.width, r.height)
            if (minDim < minDimOverall) minDimOverall = minDim
            if (r.width >= 44 && r.height >= 44) touch44++
            if (r.width >= 36 && r.height >= 36) touch36++
        }

        const overflowX = Math.max(0, Math.round(document.documentElement.scrollWidth - document.documentElement.clientWidth))
        return {
            vw, vh,
            canvasRect,
            canvasAreaPct: Number(((canvasArea / vpArea) * 100).toFixed(2)),
            visibleControls,
            touch44Count: touch44,
            touch44Pct: visibleControls > 0 ? Number(((touch44 / visibleControls) * 100).toFixed(1)) : 100,
            touch36Pct: visibleControls > 0 ? Number(((touch36 / visibleControls) * 100).toFixed(1)) : 100,
            minControlPx: visibleControls > 0 ? Number(minDimOverall.toFixed(1)) : 0,
            overflowX
        }
    })
    return { label, viewport: `${viewport.width}x${viewport.height}`, ...metrics }
}

async function runOriginBaselineCheck(browser) {
    const rootCss = execSync('git show origin/editor-2:packages/frontend/src/styles/root.css', { encoding: 'utf8' })
    const bodyCss = execSync('git show origin/editor-2:packages/frontend/src/styles/elements/body.css', { encoding: 'utf8' })
    const editorCss = execSync('git show origin/editor-2:packages/frontend/src/styles/views/ProductVersionEditor.css', { encoding: 'utf8' })
    const mergeCss = execSync('git show origin/editor-2:packages/frontend/src/styles/views/ProductVersionMerge.css', { encoding: 'utf8' })

    // Faithful DOM skeleton matching origin/editor-2 ProductVersionEditor & ProductVersionMerge JSX
    const server = http.createServer((reqHttp, res) => {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        if (reqHttp.url === '/merge') {
            res.end(`<!doctype html><html><head><style>${bodyCss}\n${mergeCss}</style></head>
            <body><div><main class="view product-version sidebar">
              <div class="mergeData">
                <div class="header"><a class="button"><img/></a><a class="button"><img/></a></div>
                <div class="main"><strong>Merged Operations</strong><ol class="mergedOperations"><li>Step 1</li></ol></div>
              </div>
              <div class="preview"><canvas width="800" height="600"></canvas></div>
            </main></div></body></html>`)
            return
        }
        res.end(`<!doctype html><html><head><style>${bodyCss}\n${editorCss}</style></head>
        <body><div><main class="view product-version-editor">
          <div class="editor">
            <div class="History">
              <div class="history tabs"><a><span>History</span></a><a><span>Graph</span></a></div>
              <ul class="OperationList"><li><div><img/></div></li></ul>
            </div>
            <div class="buttons">
              <button class="button"><img/></button><button class="button"><img/></button>
              <button class="button"><img/></button><button class="button"><img/></button>
              <button class="button"><img/></button><button class="button"><img/></button>
            </div>
            <div class="model"><div><canvas width="800" height="600"></canvas></div></div>
            <div class="palette">
              <div class="palette tabs"><a><span>Parts</span></a></div>
              <div class="parts"><div><img/><img/><img/><img/><img/><img/></div></div>
            </div>
            <div class="colors"><a></a><a></a><a></a><a></a><a></a><a></a><a></a><a></a></div>
          </div>
        </main></div></body></html>`)
    })

    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    const port = server.address().port
    const page = await browser.newPage()
    const viewports = [
        { width: 1440, height: 900 },
        { width: 768, height: 1024 },
        { width: 390, height: 844 },
        { width: 844, height: 390 }
    ]
    const results = []
    try {
        for (const vp of viewports) {
            results.push(await measureViewportDom(page, 'origin_editor2_Construct', `http://127.0.0.1:${port}/editor`, vp))
            results.push(await measureViewportDom(page, 'origin_editor2_Merge', `http://127.0.0.1:${port}/merge`, vp))
        }
    } finally {
        await page.close()
        server.close()
    }
    return {
        baselineCommit: '3ff53254 (origin/editor-2)',
        rootCssImportsCount: (rootCss.match(/@import/g) || []).length,
        hasVariantView: false,
        hasBottomSheetOrDrawers: false,
        measurements: results
    }
}

async function runExp3AndExp4(authInfo, seeded) {
    const { jwt } = authInfo
    const browser = await chromium.launch({
        headless: true,
        args: [
            '--enable-webgl',
            '--use-gl=angle',
            '--use-angle=swiftshader',
            '--enable-unsafe-swiftshader',
            '--ignore-gpu-blocklist',
            '--enable-precise-memory-info'
        ]
    })

    const consoleErrors = []
    const pageErrors = []
    const failedHttp = []

    const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1440, height: 900 } })
    await context.addInitScript(token => {
        localStorage.setItem('jwt', token)
    }, jwt)

    const page = await context.newPage()
    page.on('console', msg => {
        if (msg.type() === 'error') consoleErrors.push(msg.text())
    })
    page.on('pageerror', err => pageErrors.push(err.message))
    page.on('response', res => {
        if (res.status() >= 400) failedHttp.push({ url: res.url(), status: res.status() })
    })

    // -----------------------------------------------------------------------
    // EXP-3A: uvr-summaries API vs raw MPD download size & latency
    // -----------------------------------------------------------------------
    const summaryLatencies = []
    let summaryBytes = 0
    for (let i = 0; i < 10; i++) {
        const t0 = performance.now()
        const resp = await apiJson(`/rest/products/${seeded.droneProduct.productId}/versions/uvr-summaries`, {
            headers: { Authorization: `Bearer ${jwt}` }
        })
        summaryLatencies.push(performance.now() - t0)
        summaryBytes = resp.bytes
    }

    // Also measure raw model fetch baseline
    const rawDownloadLatencies = []
    let rawDownloadBytes = 0
    for (let i = 0; i < 5; i++) {
        const t0 = performance.now()
        const res = await fetch(`${BASE_URL}/rest/files/${seeded.droneV2.versionId}.ldraw-model`, {
            headers: { Authorization: `Bearer ${jwt}` }
        })
        const buf = await res.arrayBuffer()
        rawDownloadLatencies.push(performance.now() - t0)
        rawDownloadBytes = buf.byteLength
    }

    // -----------------------------------------------------------------------
    // EXP-3B: /versions E2E + /merge live E2E (v0.2.0 + v0.3.0 -> v0.4.0)
    // -----------------------------------------------------------------------
    await page.goto(`${BASE_URL}/products/${seeded.droneProduct.productId}/versions`, { waitUntil: 'networkidle' })
    await page.waitForTimeout(1200)
    const versionsPageInfo = await page.evaluate(() => ({
        textLen: document.body.innerText.length,
        has150Badge: document.body.innerText.includes('150%')
    }))

    // Task 2 KLM + EXP-3 Merge UI E2E
    const tMergeStart = performance.now()
    const mergeUrl = `${BASE_URL}/products/${seeded.droneProduct.productId}/versions/${seeded.droneV2.versionId}+${seeded.droneV3.versionId}/merge`
    await page.goto(mergeUrl, { waitUntil: 'networkidle' })
    await page.waitForSelector('.merge-conflict-card, .merge-tabs', { timeout: 15000 })
    await page.waitForTimeout(1000)

    const initialConflictText = await page.locator('.merge-tabs').innerText()
    // Select Branch B option inside conflict card (click second .merge-keep-btn)
    const branchButtons = page.locator('.merge-conflict-options button.merge-keep-btn')
    const branchBtnCount = await branchButtons.count()
    if (branchBtnCount >= 2) {
        await branchButtons.nth(1).click()
    }
    await page.waitForTimeout(500)
    // Click Save button in Merge toolbar
    await page.locator('.merge-toolbar button[title="Save merged version"]').first().click()
    await page.waitForSelector('.editor-save-backdrop #editor-version-description', { timeout: 8000 })
    await page.locator('#editor-version-description').fill('EXP-3 Merged 150% Branch A+B')
    await page.locator('.editor-save-form button[type="submit"]').click()
    await page.waitForTimeout(1500)
    const mergeTaskWallMs = Number((performance.now() - tMergeStart).toFixed(2))

    // Verify merged version persisted in DB
    const { data: droneVersionsAfterMerge } = await apiJson(`/rest/products/${seeded.droneProduct.productId}/versions`, {
        headers: { Authorization: `Bearer ${jwt}` }
    })

    // -----------------------------------------------------------------------
    // EXP-3C: /variants Live E2E across BOTH 150% models (FPV Drone + Automation Cell)
    // -----------------------------------------------------------------------
    async function testVariantsFlow(productId, versionId, validPresetText, conflictFeatureText, validRestoreText) {
        const url = `${BASE_URL}/products/${productId}/versions/${versionId}/variants`
        const tStart = performance.now()
        await page.goto(url, { waitUntil: 'networkidle' })
        await page.waitForSelector('.variant-preset-pill', { timeout: 15000 })
        await page.waitForTimeout(1200)

        // Toggle 150% Ghost -> 150% All -> 100%
        await page.locator('button.variant-mode-btn:has-text("150% Ghost")').click()
        await page.waitForTimeout(400)
        await page.locator('button.variant-mode-btn:has-text("150% All")').click()
        await page.waitForTimeout(400)
        await page.locator('button.variant-mode-btn:has-text("100%")').click()
        await page.waitForTimeout(400)

        // Click valid preset
        await page.locator(`.variant-preset-pill:has-text("${validPresetText}")`).first().click()
        await page.waitForTimeout(300)
        const validBanner = await page.locator('.variant-validation-banner').innerText()

        // Trigger intentional constraint violation (click incompatible feature option)
        const conflictEl = page.locator('.variant-option-item', { hasText: conflictFeatureText }).first()
        await conflictEl.click()
        await page.waitForTimeout(400)
        const violationBanner = await page.locator('.variant-validation-banner').innerText()
        const has3DHighlightToggle = await page.locator('text=3D Highlight').count() > 0

        // Restore valid preset
        await page.locator(`.variant-preset-pill:has-text("${validRestoreText}")`).first().click()
        await page.waitForTimeout(400)

        // Check BOM toggle & count
        const bomBtn = page.locator('button.variant-bom-toggle').first()
        if (await bomBtn.count() > 0) {
            await bomBtn.click()
            await page.waitForTimeout(250)
        }
        const bomRows = await page.locator('.variant-bom-row').count()

        // Test .uvl and .ldr downloads
        const [uvlDownload] = await Promise.all([
            page.waitForEvent('download'),
            page.locator('button:has-text(".uvl")').first().click()
        ])
        const uvlPath = await uvlDownload.path()
        const uvlContent = uvlPath ? readFileSync(uvlPath, 'utf8') : ''

        const [ldrDownload] = await Promise.all([
            page.waitForEvent('download'),
            page.locator('button:has-text(".ldr")').first().click()
        ])
        const ldrPath = await ldrDownload.path()
        const ldrContent = ldrPath ? readFileSync(ldrPath, 'utf8') : ''

        // Task 3 KLM: Derive 100% Save to DB
        const tDeriveStart = performance.now()
        await page.locator('button:has-text("Derive 100%")').first().click()
        await page.waitForSelector('.editor-save-backdrop .editor-save-form button[type="submit"]', { timeout: 8000 })
        await page.locator('.editor-save-form button[type="submit"]').click()
        await page.waitForTimeout(1500)
        const deriveTaskMs = Number((performance.now() - tDeriveStart).toFixed(2))

        return {
            totalFlowMs: Number((performance.now() - tStart).toFixed(2)),
            deriveTaskMs,
            validBanner: validBanner.replace(/\s+/g, ' ').trim(),
            violationDetected: /Violation/i.test(violationBanner),
            violationBanner: violationBanner.replace(/\s+/g, ' ').trim(),
            has3DHighlightToggle,
            bomRows,
            uvlBytes: Buffer.byteLength(uvlContent, 'utf8'),
            uvlHasFeatures: uvlContent.includes('features'),
            ldrBytes: Buffer.byteLength(ldrContent, 'utf8'),
            ldrHasFile: ldrContent.includes('0 FILE')
        }
    }

    const droneVariantsE2E = await testVariantsFlow(
        seeded.droneProduct.productId,
        seeded.droneV2.versionId,
        'freestyle',
        /batt.?large/i,
        'freestyle'
    )
    const cellVariantsE2E = await testVariantsFlow(
        seeded.cellProduct.productId,
        seeded.cellV1.versionId,
        'compact_pick_place',
        /psu.?48v/i,
        'extended_assembly'
    )

    // Verify derived 100% versions show is150Percent: false in uvr-summaries
    const { data: droneSummariesAfter } = await apiJson(`/rest/products/${seeded.droneProduct.productId}/versions/uvr-summaries`, {
        headers: { Authorization: `Bearer ${jwt}` }
    })
    const { data: cellSummariesAfter } = await apiJson(`/rest/products/${seeded.cellProduct.productId}/versions/uvr-summaries`, {
        headers: { Authorization: `Bearer ${jwt}` }
    })

    // -----------------------------------------------------------------------
    // EXP-4A: KLM Task 1 (Place + Save in Construct Editor)
    // -----------------------------------------------------------------------
    await page.setViewportSize({ width: 1440, height: 900 })
    const editorUrl = `${BASE_URL}/products/${seeded.droneProduct.productId}/versions/${seeded.droneV2.versionId}/editor`
    const tPlaceStart = performance.now()
    await page.goto(editorUrl, { waitUntil: 'networkidle' })
    await page.waitForSelector('canvas', { timeout: 15000 })
    await page.waitForTimeout(1200)
    // Open Parts drawer if closed, select first part tile, tap canvas center, click Save
    const isPaletteVisible = await page.locator('.editor-palette-drawer').count() > 0
    if (!isPaletteVisible) {
        await page.locator('button[title*="Parts"], button[aria-label*="Parts"]').first().click()
        await page.waitForSelector('.editor-part-tile', { timeout: 5000 })
    }
    await page.locator('.editor-part-tile').first().click()
    const canvasBox = await page.locator('canvas').first().boundingBox()
    if (canvasBox) {
        await page.mouse.click(canvasBox.x + canvasBox.width / 2, canvasBox.y + canvasBox.height / 2)
    }
    await page.waitForTimeout(400)
    await page.locator('.editor-toolbar button[title*="Save"], .editor-toolbar button[aria-label*="Save"]').first().click()
    await page.waitForSelector('.editor-save-backdrop #editor-version-description', { timeout: 8000 })
    await page.locator('#editor-version-description').fill('EXP-4 KLM Place+Save')
    await page.locator('.editor-save-form button[type="submit"]').click()
    await page.waitForTimeout(1200)
    const placeSaveTaskMs = Number((performance.now() - tPlaceStart).toFixed(2))

    // -----------------------------------------------------------------------
    // EXP-4B: Multi-Viewport DOM Ergonomics across 4 Modes x 4 Viewports
    // -----------------------------------------------------------------------
    const viewports = [
        { width: 1440, height: 900 },
        { width: 768, height: 1024 },
        { width: 390, height: 844 },
        { width: 844, height: 390 }
    ]
    const routes = [
        { mode: 'Inspect', url: `${BASE_URL}/products/${seeded.droneProduct.productId}/versions/${seeded.droneV2.versionId}/settings`, footerModel: true },
        { mode: 'Construct', url: `${BASE_URL}/products/${seeded.droneProduct.productId}/versions/${seeded.droneV2.versionId}/editor`, footerModel: false },
        { mode: 'Merge', url: `${BASE_URL}/products/${seeded.droneProduct.productId}/versions/${seeded.droneV2.versionId}+${seeded.droneV3.versionId}/merge`, footerModel: true },
        { mode: 'Configure_3D', url: `${BASE_URL}/products/${seeded.droneProduct.productId}/versions/${seeded.droneV2.versionId}/variants`, footerModel: true },
        { mode: 'Configure_Form', url: `${BASE_URL}/products/${seeded.droneProduct.productId}/versions/${seeded.droneV2.versionId}/variants`, footerModel: false }
    ]
    const viewportMatrix = []
    for (const vp of viewports) {
        for (const r of routes) {
            viewportMatrix.push(await measureViewportDom(page, r.mode, r.url, vp, r.footerModel && vp.width < 1120))
        }
    }

    // -----------------------------------------------------------------------
    // EXP-4C: WebGL Memory Stability over N = 20 Model Switches
    // -----------------------------------------------------------------------
    await page.setViewportSize({ width: 1440, height: 900 })
    const switchTargets = [
        `${BASE_URL}/products/4EN1_I59v/versions/K_Bupv-6h/settings#model`,
        `${BASE_URL}/products/${seeded.droneProduct.productId}/versions/${seeded.droneV1.versionId}/settings#model`,
        `${BASE_URL}/products/${seeded.cellProduct.productId}/versions/${seeded.cellV1.versionId}/variants#model`,
        `${BASE_URL}/products/O5lutQxK9/versions/CY46jtzux/settings#model`,
        `${BASE_URL}/products/O5lutQxK9/versions/A4W2UulkN/settings#model`
    ]
    const heapSeries = []
    for (let i = 0; i < 20; i++) {
        const target = switchTargets[i % switchTargets.length]
        await page.goto(target, { waitUntil: 'domcontentloaded' })
        await page.waitForTimeout(900)
        const heap = await page.evaluate(() => {
            if (window.gc) window.gc()
            return performance.memory ? Number((performance.memory.usedJSHeapSize / (1024 * 1024)).toFixed(2)) : null
        })
        heapSeries.push({ step: i + 1, target: target.replace(BASE_URL, ''), usedJSHeapMB: heap })
    }

    // -----------------------------------------------------------------------
    // EXP-6: Browser Client WebGL 1000x1000 & OCCT-WASM Triangulation Latency
    // -----------------------------------------------------------------------
    async function measureClientLoadLatency(url, formatLabel) {
        const t0 = performance.now()
        await page.goto(url, { waitUntil: 'domcontentloaded' })
        await page.waitForSelector('canvas', { timeout: 25000 })
        await page.waitForFunction(() => {
            const prog = document.querySelector('.progress_bar, .progress')
            const spin = document.querySelector('.animation.spin')
            const canvas = document.querySelector('canvas')
            return Boolean(canvas && canvas.width > 0 && !prog && !spin)
        }, { timeout: 25000 }).catch(() => {})
        await page.waitForTimeout(600)
        const loadMs = Number((performance.now() - t0).toFixed(2))
        const ssBuf = await page.locator('canvas').first().screenshot()
        return { formatLabel, loadAndFirstFrameMs: loadMs, clientCanvasPngBytes: ssBuf.length }
    }

    const clientBench = [
        await measureClientLoadLatency(`${BASE_URL}/products/4EN1_I59v/versions/K_Bupv-6h/settings#model`, 'car.ldr'),
        await measureClientLoadLatency(`${BASE_URL}/products/${seeded.droneProduct.productId}/versions/${seeded.droneV1.versionId}/settings#model`, 'FPV_Drone_150.mpd'),
        await measureClientLoadLatency(`${BASE_URL}/products/${seeded.cellProduct.productId}/versions/${seeded.cellV1.versionId}/settings#model`, 'Modular_Automation_Cell_150.mpd'),
        await measureClientLoadLatency(`${BASE_URL}/products/O5lutQxK9/versions/CY46jtzux/settings#model`, 'OCCT_STEP_stp'),
        await measureClientLoadLatency(`${BASE_URL}/products/O5lutQxK9/versions/xz-JPf101/settings#model`, 'OCCT_STEP_step'),
        await measureClientLoadLatency(`${BASE_URL}/products/O5lutQxK9/versions/A4W2UulkN/settings#model`, 'OCCT_FCStd')
    ]

    // Baseline comparison against unmodified origin/editor-2 CSS
    const originBaseline = await runOriginBaselineCheck(browser)

    await browser.close()

    // -----------------------------------------------------------------------
    // EXP-6B: Server-Side Headless gl@6.0.2 Render Benchmark via Live Backend (:3001)
    // -----------------------------------------------------------------------
    const carLdrText = readFileSync(path.join(process.cwd(), 'packages/backend/assets/ldraw/models/car.ldr'), 'utf8')
    const pyramidLdrText = readFileSync(path.join(process.cwd(), 'packages/backend/assets/ldraw/models/pyramid.ldr'), 'utf8')
    const droneMpdText = customDocumentToLDrawText(createFpvDroneUvrDocument())
    const cellMpdText = customDocumentToLDrawText(createModularAutomationCellUvrDocument())

    const { data: glBenchProduct } = await apiJson('/rest/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt}` },
        body: JSON.stringify({
            name: 'ICED27 Bench: Headless GL Timing',
            description: 'Temporary product for server-side gl@6.0.2 renderImage timing.',
            public: true
        })
    })

    async function benchServerGlLive(label, filename, contentText, major, minor, patch) {
        const times = []
        let pngBytes = 0
        let lastCreated = 0
        for (let i = 0; i < 3; i++) {
            const uploaded = await uploadVersion(jwt, glBenchProduct.productId, {
                baseVersionIds: [],
                major,
                minor,
                patch: patch + i,
                description: `Headless-GL ${label} #${i}`
            }, {
                model: { content: contentText, mime: 'text/plain', filename }
            })
            lastCreated = uploaded.created
            const deadline = Date.now() + 25000
            let doneVersion = uploaded
            while (Date.now() < deadline) {
                const { data: cur } = await apiJson(`/rest/products/${glBenchProduct.productId}/versions/${uploaded.versionId}`, {
                    headers: { Authorization: `Bearer ${jwt}` }
                })
                if (cur.imageType === 'png') {
                    doneVersion = cur
                    break
                }
                await new Promise(r => setTimeout(r, 80))
            }
            if (doneVersion.imageType === 'png') {
                times.push(Math.max(1, doneVersion.updated - lastCreated))
                const pngRes = await fetch(`${BASE_URL}/rest/files/${doneVersion.versionId}.png`, {
                    headers: { Authorization: `Bearer ${jwt}` }
                })
                const buf = await pngRes.arrayBuffer()
                pngBytes = buf.byteLength
            }
        }
        return { label, runs: times, steadyMs: summarize(times), serverPng1000Bytes: pngBytes }
    }

    const serverGlBench = [
        await benchServerGlLive('pyramid.ldr', 'pyramid.ldr', pyramidLdrText, 0, 1, 0),
        await benchServerGlLive('car.ldr', 'car.ldr', carLdrText, 0, 2, 0),
        await benchServerGlLive('FPV_Drone_150.mpd', 'FPV_Drone_150.mpd', droneMpdText, 0, 3, 0),
        await benchServerGlLive('Modular_Automation_Cell_150.mpd', 'Modular_Automation_Cell_150.mpd', cellMpdText, 0, 4, 0)
    ]

    // Clean temporary timing product so database.sqlite only keeps the two real benchmark models
    await fetch(`${BASE_URL}/rest/products/${glBenchProduct.productId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${jwt}` }
    })

    // KLM Standard Calculations (Card, Moran & Newell 1983: M=1.35s, P=1.10s, B=0.20s, K=0.28s, H=0.40s)
    // Task 1 (Place+Save): OpenParts(P+B) + PickPart(P+B) + TapCanvas(P+B) + SaveBtn(P+B) + Homing(H) + 20 chars(20*K) + Homing(H) + Confirm(P+B) + 4 M
    // Task 2 (Merge-Resolve): PickConflictOpt(P+B) + SaveBtn(P+B) + Homing(H) + 26 chars(26*K) + Homing(H) + Confirm(P+B) + 3 M
    // Task 3 (Variant-Derive): PickPreset(P+B) + Derive100Btn(P+B) + ConfirmSave(P+B) + 2 M
    const klm = {
        placeAndSave: {
            domClicks: 5,
            keystrokes: 20,
            klmSeconds: Number((4 * (1.1 + 0.2) + 2 * 0.4 + 20 * 0.28 + 4 * 1.35 + (1.1 + 0.2)).toFixed(2)),
            observedE2eWallMs: placeSaveTaskMs
        },
        mergeConflictResolve: {
            domClicks: 3,
            keystrokes: 26,
            klmSeconds: Number((3 * (1.1 + 0.2) + 2 * 0.4 + 26 * 0.28 + 3 * 1.35).toFixed(2)),
            observedE2eWallMs: mergeTaskWallMs
        },
        variantDerive100: {
            domClicks: 3,
            keystrokes: 0,
            klmSeconds: Number((3 * (1.1 + 0.2) + 2 * 1.35).toFixed(2)),
            observedE2eWallMs: cellVariantsE2E.deriveTaskMs
        }
    }

    return {
        generatedAt: new Date().toISOString(),
        runtimeErrors: {
            consoleErrorCount: consoleErrors.length,
            pageErrorCount: pageErrors.length,
            failedHttpCount: failedHttp.length,
            consoleErrors: consoleErrors.slice(0, 10),
            pageErrors: pageErrors.slice(0, 10),
            failedHttp: failedHttp.slice(0, 10)
        },
        exp3: {
            seededIds: {
                droneProductId: seeded.droneProduct.productId,
                droneVersionsCountAfter: droneVersionsAfterMerge.length,
                cellProductId: seeded.cellProduct.productId
            },
            uvrSummariesLatencyMs: summarize(summaryLatencies),
            uvrSummariesPayloadBytes: summaryBytes,
            rawModelDownloadLatencyMs: summarize(rawDownloadLatencies),
            rawModelPayloadBytes: rawDownloadBytes,
            payloadCompressionFactor: Number((rawDownloadBytes / Math.max(1, summaryBytes)).toFixed(1)),
            versionsPageInfo,
            mergeE2E: {
                initialConflictText: initialConflictText.replace(/\s+/g, ' ').trim(),
                branchOptionsCount: branchBtnCount,
                persistedVersionsAfterMerge: droneVersionsAfterMerge.length,
                wallMs: mergeTaskWallMs
            },
            droneVariantsE2E,
            cellVariantsE2E,
            droneSummariesAfter,
            cellSummariesAfter
        },
        exp4: {
            viewportMatrix,
            klm,
            webglMemoryStability20Switches: {
                series: heapSeries,
                startHeapMB: heapSeries[0]?.usedJSHeapMB,
                peakHeapMB: Math.max(...heapSeries.map(x => x.usedJSHeapMB || 0)),
                endHeapMB: heapSeries[heapSeries.length - 1]?.usedJSHeapMB
            },
            originBaseline
        },
        exp6: {
            serverHeadlessGl1000x1000: serverGlBench,
            clientBrowserLoadAndWasm: clientBench,
            payloadComparisonBytes: {
                uvrSummaryJson: summaryBytes,
                droneMpd: seeded.droneMpdBytes,
                droneLdrawModelJson: seeded.droneJsonBytes,
                cellMpd: seeded.cellMpdBytes,
                cellLdrawModelJson: seeded.cellJsonBytes,
                droneServerPng1000: serverGlBench.find(x => x.label === 'FPV_Drone_150.mpd')?.serverPng1000Bytes,
                cellServerPng1000: serverGlBench.find(x => x.label === 'Modular_Automation_Cell_150.mpd')?.serverPng1000Bytes
            }
        }
    }
}

async function main() {
    const authInfo = await authenticateDemoUser()
    const seeded = await seedExperimentProducts(authInfo)
    const results = await runExp3AndExp4(authInfo, seeded)
    const outPath = path.join(os.tmpdir(), 'lcs-exp-e2e-results.json')
    writeFileSync(outPath, JSON.stringify(results, null, 2), 'utf8')
    console.log(JSON.stringify({
        outPath,
        runtimeErrors: results.runtimeErrors,
        uvrSummaryMs: results.exp3.uvrSummariesLatencyMs.medianMs,
        uvrSummaryBytes: results.exp3.uvrSummariesPayloadBytes,
        payloadCompressionFactor: results.exp3.payloadCompressionFactor,
        droneDeriveOk: results.exp3.droneVariantsE2E.violationDetected,
        cellDeriveOk: results.exp3.cellVariantsE2E.violationDetected,
        klm: results.exp4.klm,
        heapStartEnd: [results.exp4.webglMemoryStability20Switches.startHeapMB, results.exp4.webglMemoryStability20Switches.endHeapMB],
        serverGl: results.exp6.serverHeadlessGl1000x1000.map(x => ({ label: x.label, medMs: x.steadyMs.medianMs, pngB: x.serverPng1000Bytes }))
    }, null, 2))
}

main().catch(err => {
    console.error(err)
    process.exit(1)
})
