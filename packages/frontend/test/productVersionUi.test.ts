import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as path from 'node:path'
import test from 'node:test'

import * as React from 'react'
import * as ReactDOMServer from 'react-dom/server'
import { StaticRouter } from 'react-router-dom'
import { BoxGeometry, Group, Intersection, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, Object3D, PerspectiveCamera, Raycaster, Vector3 } from 'three'

import { VersionRead } from 'productboard-common'
import { createFpvDroneUvrDocument } from 'productboard-ldraw'

import {
    formatVersionTag,
    isVersionLDrawEditable,
    isVersionMergeable,
    orderVersionsNewestFirst,
    ProductVersionPane,
    ProductVersionPaneProps,
    ProductVersionStageToolbar,
    ProductVersionStageToolbarProps
} from '../src/scripts/components/views/ProductVersionContent'
import { formatDateHourMinute } from '../src/scripts/functions/time'
import {
    arrangeVariantCollageGroups,
    buildVariantCollageOverlay,
    computeCollageCameraPlacement,
    computeVariantBoxBounds,
    deriveAllUvrVariantEntries,
    disposeVariantCollageOverlay,
    getVariantCollageBoxBounds,
    getVariantCollageLayout,
    isVariantCollageGroup,
    isVariantCollageOverlay,
    resolveVariantLabelPositions,
    VARIANT_COLLAGE_BOX_COMPARE_COLOR,
    VARIANT_COLLAGE_BOX_PRIMARY_COLOR,
    VARIANT_COLLAGE_GROUP_FLAG
} from '../src/scripts/functions/variantCollageLayout'

function makeVersion(
    versionId: string,
    major: number,
    minor: number,
    patch: number,
    created: number,
    baseVersionIds: string[],
    description: string,
    modelType: VersionRead['modelType'] = 'ldraw-model',
    deltaType: VersionRead['deltaType'] = 'ldraw-delta'
): VersionRead {
    return {
        userId: 'user-1',
        productId: 'prod-1',
        versionId,
        created,
        updated: created,
        deleted: 0,
        modelType,
        deltaType,
        imageType: 'png',
        baseVersionIds,
        major,
        minor,
        patch,
        description
    }
}

function makeSampleVersions(): VersionRead[] {
    const v1 = makeVersion('ver-1', 0, 1, 0, 1700000000000, [], 'Initial base chassis')
    const v2 = makeVersion('ver-2', 0, 2, 0, 1700003600000, ['ver-1'], 'Added camera mount')
    const v3 = makeVersion('ver-3', 0, 3, 0, 1700007200000, ['ver-2'], 'Long range battery bay')
    return [v2, v1, v3]
}

function renderPane(overrides: Partial<ProductVersionPaneProps> = {}): string {
    const props: ProductVersionPaneProps = {
        productId: 'prod-1',
        versions: makeSampleVersions(),
        hasUser: true,
        canAuthor: true,
        contextVersionId: 'ver-3',
        renderAuthor: v => React.createElement('span', { className: 'test-author' }, `Maker-${v.userId}`),
        renderPreview: v => React.createElement('img', { className: 'image', src: `/thumb/${v.versionId}.png`, alt: v.versionId }),
        onSelectVersion: () => {},
        ...overrides
    }

    return ReactDOMServer.renderToStaticMarkup(
        React.createElement(
            StaticRouter,
            { location: '/products/prod-1/versions' },
            React.createElement(ProductVersionPane, props)
        )
    )
}

function renderStageToolbar(overrides: Partial<ProductVersionStageToolbarProps> = {}): string {
    const versions = makeSampleVersions()
    const props: ProductVersionStageToolbarProps = {
        productId: 'prod-1',
        activeVersion: versions[0],
        activeHue: 120,
        versionCount: versions.length,
        mergeableCount: versions.filter(isVersionMergeable).length,
        variantsActive: false,
        compareActive: false,
        mergeActive: false,
        onFocus3D: () => {},
        onToggleVariants: () => {},
        onToggleCompare: () => {},
        onToggleMerge: () => {},
        onOpenSettings: () => {},
        onDownloadVersion: () => {},
        ...overrides
    }

    return ReactDOMServer.renderToStaticMarkup(
        React.createElement(
            StaticRouter,
            { location: '/products/prod-1/versions' },
            React.createElement(ProductVersionStageToolbar, props)
        )
    )
}

function assertNoLegalFooter(html: string): void {
    assert.equal(html.includes('class="footer"'), false)
    assert.equal(html.includes('© 2023 FHOOE'), false)
    assert.equal(html.includes('caddrive.org'), false)
    assert.equal(/\b(About|Terms|Privacy|Imprint)\b/.test(html), false)
}

test('ProductVersion helpers: sorts newest-first, formats tags & detects mergeable/editable types', () => {
    const v1 = makeVersion('v1', 0, 1, 0, 1000, [], 'First')
    const v2 = makeVersion('v2', 0, 2, 0, 3000, ['v1'], 'Third')
    const v3 = makeVersion('v3', 0, 1, 5, 2000, ['v1'], 'Second')
    const vStep = makeVersion('v4', 1, 0, 0, 4000, [], 'STEP export', 'stp', null)

    const ordered = orderVersionsNewestFirst([v1, v2, v3])
    assert.deepEqual(ordered.map(v => v.versionId), ['v2', 'v3', 'v1'])
    assert.equal(formatVersionTag(v3), 'v0.1.5')
    assert.equal(isVersionMergeable(v1), true)
    assert.equal(isVersionMergeable(vStep), false)
    assert.equal(isVersionLDrawEditable(v1), true)
    assert.equal(isVersionLDrawEditable(vStep), false)
})

test('Calm Version Tree: renders branch-colored badges, aligned SVG nodes, selection state, and zero drawers', () => {
    const html = renderPane({ contextVersionId: 'ver-3' })

    // Clean chronological order (newest first)
    const idx3 = html.indexOf('v0.3.0')
    const idx2 = html.indexOf('v0.2.0')
    const idx1 = html.indexOf('v0.1.0')
    assert.ok(idx3 > -1 && idx2 > idx3 && idx1 > idx2, 'Expected versions ordered newest-first')

    // Branch-colored version badges & aligned 0.75em SVG circle/horizontal connector
    assert.ok(html.includes('class="badge version-badge"'))
    assert.ok(html.includes('background-color:hsl('))
    assert.ok(html.includes('cy="0.75em"'))
    assert.ok(html.includes('y1="0.75em"'))
    assert.equal(html.includes('cy="1.5em"'), false)
    assert.equal(html.includes('y1="1.5em"'), false)

    // Simple card selection without expanders/drawers/inline actions
    assert.ok(html.includes('class="version selected"'))
    assert.ok(html.includes('aria-pressed="true"'))
    assert.ok(html.includes('aria-pressed="false"'))
    assert.equal(html.includes('aria-expanded'), false)
    assert.equal(html.includes('version-card-trigger'), false)
    assert.equal(html.includes('version-card-chevron'), false)
    assert.equal(html.includes('version-inline-drawer'), false)
    assert.equal(html.includes('version-bottom-bar'), false)
    assert.equal(html.includes('version-action-btn'), false)

    // Consistent Model terminology & zero Build strings
    assert.ok(html.includes('<strong>New</strong> model'))
    assert.ok(html.includes('<strong>Upload</strong> model'))
    assert.equal(/\bbuild(s)?\b/i.test(html), false)

    // Shows preview, timestamp, author, description
    assert.ok(html.includes('/thumb/ver-3.png'))
    assert.ok(html.includes(formatDateHourMinute(new Date(1700007200000))))
    assert.ok(html.includes('Maker-user-1'))
    assert.ok(html.includes('Long range battery bay'))

    // Zero search, filters, or old UVR clutter badges
    assert.equal(html.includes('<input'), false)
    assert.equal(html.includes('Back to version history'), false)
    assert.equal(html.includes('Product Families'), false)
    assert.equal(html.includes('Ready Designs'), false)
    assert.equal(html.includes('Main Line'), false)
    assert.equal(html.includes('Combined Idea'), false)
    assert.equal(html.includes('Product Family'), false)
    assert.equal(html.includes('Ready Design'), false)
    assert.equal(html.includes('Combine ideas'), false)
    assert.equal(html.includes('>Download<'), false)
    assert.equal(html.includes('>Settings<'), false)
    assert.equal(html.includes('>Compare<'), false)

    // Empty & auth-gated states also use Model terminology
    const emptyHtml = renderPane({ versions: [], hasUser: false, canAuthor: false })
    assert.ok(emptyHtml.includes('No models yet. Start a new 3D brick model above!'))
    assert.ok(emptyHtml.includes('<strong>New</strong> model'))
    assert.equal(/\bbuild(s)?\b/i.test(emptyHtml), false)

    assertNoLegalFooter(html)
    assertNoLegalFooter(emptyHtml)
})

test('ProductVersionPane Compare & Merge selection modes: renders banners, A/B & 1/2 badges, and disabled state', () => {
    const compareOneHtml = renderPane({
        selectionMode: 'compare',
        compareIds: ['ver-3'],
        onCancelMode: () => {}
    })
    assert.ok(compareOneHtml.includes('class="version-mode-banner mode-compare"'))
    assert.ok(compareOneHtml.includes('Model A (v0.3.0) selected'))
    assert.ok(compareOneHtml.includes('class="version selected compare-a"'))
    assert.ok(compareOneHtml.includes('class="badge version-pick-badge pick-a">A</span>'))
    assert.ok(compareOneHtml.includes('version-mode-cancel-btn">Cancel</button>'))
    assert.equal(compareOneHtml.includes('version-mode-start-btn'), false)

    const compareTwoHtml = renderPane({
        selectionMode: 'compare',
        compareIds: ['ver-3', 'ver-2'],
        onCancelMode: () => {}
    })
    assert.ok(compareTwoHtml.includes('Comparing A (v0.3.0) ↔ B (v0.2.0)'))
    assert.ok(compareTwoHtml.includes('class="version selected compare-a"'))
    assert.ok(compareTwoHtml.includes('class="version selected compare-b"'))
    assert.ok(compareTwoHtml.includes('class="badge version-pick-badge pick-a">A</span>'))
    assert.ok(compareTwoHtml.includes('class="badge version-pick-badge pick-b">B</span>'))
    assert.ok(compareTwoHtml.includes('version-mode-cancel-btn">Done</button>'))
    assertNoLegalFooter(compareTwoHtml)

    const versionsWithStep = [
        ...makeSampleVersions(),
        makeVersion('ver-step', 1, 0, 0, 1700010800000, [], 'STEP enclosure', 'stp', null)
    ]
    const mergeHtml = renderPane({
        versions: versionsWithStep,
        selectionMode: 'merge',
        mergeIds: ['ver-3', 'ver-2'],
        onCancelMode: () => {},
        onStartMerge: () => {}
    })
    assert.ok(mergeHtml.includes('class="version-mode-banner mode-merge"'))
    assert.ok(mergeHtml.includes('Ready to combine v0.3.0 + v0.2.0.'))
    assert.ok(mergeHtml.includes('version-mode-start-btn">Start Merge (v0.3.0 + v0.2.0) →</button>'))
    assert.ok(mergeHtml.includes('class="version selected merge-picked"'))
    assert.ok(mergeHtml.includes('class="badge version-pick-badge pick-1">1</span>'))
    assert.ok(mergeHtml.includes('class="badge version-pick-badge pick-2">2</span>'))
    assert.ok(mergeHtml.includes('class="version merge-disabled"'))
    assert.ok(mergeHtml.includes('aria-disabled="true"'))
    assert.ok(mergeHtml.includes('class="version-merge-unavailable">Not mergeable</span>'))
    assert.equal(/\bbuild(s)?\b/i.test(mergeHtml), false)
    assertNoLegalFooter(mergeHtml)
})

test('ProductVersionStageToolbar (LDraw): renders Edit, Variants button, Compare, Merge, Settings modal button & Download', () => {
    const toolbarHtml = renderStageToolbar({
        activeHue: 180,
        variantsActive: true,
        compareActive: true,
        mergeActive: false
    })

    assert.ok(toolbarHtml.includes('class="version-stage-toolbar"'))
    assert.equal(toolbarHtml.includes('version-stage-badge'), false)
    assert.equal(toolbarHtml.includes('>v0.2.0<'), false)
    assert.ok(toolbarHtml.includes('href="/products/prod-1/versions/ver-2/editor"'))
    assert.ok(toolbarHtml.includes('>Edit<'))
    assert.equal(toolbarHtml.includes('>Open<'), false)

    assert.ok(toolbarHtml.includes('<button type="button" class="version-action-btn selected" title="Mix &amp; match variants in 3D" aria-label="Mix &amp; match variants in 3D" aria-pressed="true"'))
    assert.ok(toolbarHtml.includes('>Variants<'))
    assert.equal(toolbarHtml.includes('/variants"'), false)

    assert.ok(toolbarHtml.includes('class="version-action-btn selected-compare"'))
    assert.ok(toolbarHtml.includes('>Compare<'))

    assert.ok(toolbarHtml.includes('>Merge<'))
    assert.equal(toolbarHtml.includes('>Combine<'), false)

    assert.ok(toolbarHtml.includes('<button type="button" class="version-action-btn subtle" title="Model settings" aria-label="Model settings">'))
    assert.ok(toolbarHtml.includes('>Settings<'))
    assert.equal(toolbarHtml.includes('/settings"'), false)

    assert.ok(toolbarHtml.includes('href="#ver-2.ldraw-model"'))
    assert.ok(toolbarHtml.includes('>Download<'))
    assert.equal(/\bbuild(s)?\b/i.test(toolbarHtml), false)

    assertNoLegalFooter(toolbarHtml)
})

test('ProductVersionStageToolbar (non-LDraw): uses View 3D button, omits Variants & Merge, and keeps Settings button', () => {
    const stepVersion = makeVersion('ver-step', 1, 0, 0, 1700010000000, [], 'STEP enclosure', 'stp', null)
    const toolbarHtml = renderStageToolbar({
        activeVersion: stepVersion,
        versionCount: 1,
        mergeableCount: 0
    })

    assert.equal(/\bbuild(s)?\b/i.test(toolbarHtml), false)
    assert.equal(toolbarHtml.includes('version-stage-badge'), false)
    assert.ok(toolbarHtml.includes('<button type="button" class="version-action-btn primary"'))
    assert.ok(toolbarHtml.includes('>View 3D<'))
    assert.equal(toolbarHtml.includes('>Edit<'), false)
    assert.equal(toolbarHtml.includes('>Open<'), false)
    assert.equal(toolbarHtml.includes('>Variants<'), false)
    assert.equal(toolbarHtml.includes('>Merge<'), false)
    assert.equal(toolbarHtml.includes('>Combine<'), false)
    assert.ok(toolbarHtml.includes('disabled=""'))
    assert.ok(toolbarHtml.includes('<button type="button" class="version-action-btn subtle" title="Model settings" aria-label="Model settings">'))
    assert.equal(toolbarHtml.includes('/settings"'), false)
    assert.ok(toolbarHtml.includes('href="#ver-step.stp"'))

    assertNoLegalFooter(toolbarHtml)
})

test('ProductVersionPane Tree-Collage: renders all 3 named FPV drone variants without +N truncation or forbidden terms', () => {
    const uvrSummaries = {
        'ver-3': {
            isUvr: true,
            variantNames: ['ultralight', 'freestyle', 'long-range']
        },
        'ver-2': {
            isUvr: true,
            variantNames: ['single-only']
        }
    }

    const fallbackHtml = renderPane({ uvrSummaries })
    assert.ok(fallbackHtml.includes('class="model has-variant-collage"'))
    assert.ok(fallbackHtml.includes('class="version-variant-collage collage-3"'))
    assert.ok(fallbackHtml.includes('data-variant-count="3"'))
    assert.ok(fallbackHtml.includes('data-variant-name="ultralight"'))
    assert.ok(fallbackHtml.includes('data-variant-name="freestyle"'))
    assert.ok(fallbackHtml.includes('data-variant-name="long-range"'))
    assert.ok(fallbackHtml.includes('>Ultralight<'))
    assert.ok(fallbackHtml.includes('>Freestyle<'))
    assert.ok(fallbackHtml.includes('>Long Range<'))
    assert.equal(/\+\d+/.test(fallbackHtml), false)
    assert.equal(/\bbuild(s)?\b/i.test(fallbackHtml), false)
    assert.equal(fallbackHtml.includes('Product Families'), false)
    assert.equal(fallbackHtml.includes('Ready Designs'), false)
    assert.equal(fallbackHtml.includes('Main Line'), false)
    assert.equal(fallbackHtml.includes('Combined Idea'), false)
    assert.equal(fallbackHtml.includes('version-action-btn'), false)

    // Non-collaged version (< 2 variants) keeps standard preview
    assert.ok(fallbackHtml.includes('/thumb/ver-2.png'))
    assert.ok(fallbackHtml.includes('/thumb/ver-1.png'))

    const renderedHtml = renderPane({
        uvrSummaries,
        renderVariantPreview: (version, variantName) =>
            React.createElement('img', {
                className: 'image version-variant-collage-img',
                'data-variant-rendered': 'true',
                src: `data:image/png;base64,${version.versionId}-${variantName}`,
                alt: variantName
            })
    })
    assert.equal((renderedHtml.match(/data-variant-rendered="true"/g) || []).length, 3)
    assert.equal((renderedHtml.match(/version-variant-collage-tile has-preview/g) || []).length, 3)
    assert.equal((renderedHtml.match(/class="version-variant-collage-label"/g) || []).length, 3)
    assert.ok(renderedHtml.includes('<span class="version-variant-collage-label">Ultralight</span>'))
    assert.ok(renderedHtml.includes('<span class="version-variant-collage-label">Freestyle</span>'))
    assert.ok(renderedHtml.includes('<span class="version-variant-collage-label">Long Range</span>'))
    assert.ok(renderedHtml.includes('src="data:image/png;base64,ver-3-ultralight"'))
    assert.ok(renderedHtml.includes('src="data:image/png;base64,ver-3-freestyle"'))
    assert.ok(renderedHtml.includes('src="data:image/png;base64,ver-3-long-range"'))
})

test('variantCollageLayout: derives FPV drone variants and arranges non-overlapping grounded centered bounds', () => {
    const fpvDoc = createFpvDroneUvrDocument()
    const entries = deriveAllUvrVariantEntries(fpvDoc)

    assert.equal(entries.length, 3)
    assert.deepEqual(
        entries.map(entry => entry.name),
        ['ultralight', 'freestyle', 'long-range']
    )
    assert.deepEqual(
        entries.map(entry => entry.displayName),
        ['Ultralight', 'Freestyle', 'Long Range']
    )
    for (const entry of entries) {
        assert.ok(entry.derivedDocument.parts.length > 0 || entry.derivedDocument.submodels.length > 0)
    }

    const sizes: Array<[number, number, number]> = [
        [80, 30, 80],
        [100, 40, 100],
        [140, 50, 120]
    ]
    const layoutInputs = entries.map((entry, idx) => {
        const [w, h, d] = sizes[idx]
        const group = new Group()
        const mesh = new Mesh(new BoxGeometry(w, h, d), new MeshBasicMaterial())
        // Deliberately offset initial position so arrangement proves grounding & centering
        mesh.position.set(25 * (idx + 1), -15 - idx * 5, -18 * (idx + 1))
        group.add(mesh)
        return {
            id: entry.id,
            name: entry.name,
            displayName: entry.displayName,
            group
        }
    })

    const result = arrangeVariantCollageGroups(layoutInputs)
    assert.equal(result.cols, 2)
    assert.equal(result.rows, 2)
    assert.ok(result.gap >= 32)
    assert.equal(result.placed.length, 3)

    // All placed groups grounded at minY === 0
    for (const placed of result.placed) {
        assert.ok(Math.abs(placed.minY) < 1e-6, `Expected minY=0 for ${placed.name}, got ${placed.minY}`)
    }
    assert.ok(Math.abs(result.totalBounds.minY) < 1e-6)

    // Overall collage centered at XZ (0, 0)
    const centerX = (result.totalBounds.minX + result.totalBounds.maxX) / 2
    const centerZ = (result.totalBounds.minZ + result.totalBounds.maxZ) / 2
    assert.ok(Math.abs(centerX) < 1e-6, `Expected centered X=0, got ${centerX}`)
    assert.ok(Math.abs(centerZ) < 1e-6, `Expected centered Z=0, got ${centerZ}`)

    // Strictly non-overlapping in XZ plane
    for (let i = 0; i < result.placed.length; i++) {
        for (let j = i + 1; j < result.placed.length; j++) {
            const a = result.placed[i]
            const b = result.placed[j]
            const overlapX = a.minX < b.maxX && a.maxX > b.minX
            const overlapZ = a.minZ < b.maxZ && a.maxZ > b.minZ
            assert.equal(
                overlapX && overlapZ,
                false,
                `Expected zero XZ overlap between ${a.name} and ${b.name}`
            )
        }
    }

    // Non-UVR single-variant model returns []
    assert.deepEqual(deriveAllUvrVariantEntries('0 Name: plain.ldr\n1 4 0 0 0 1 0 0 0 1 0 0 0 1 3001.dat\n'), [])
})

test('variantCollageLayout overlays: builds non-overlapping padded bounding boxes, blocks raycasts, and disposes cleanly', () => {
    const plainGroup = new Group()
    assert.equal(isVariantCollageGroup(plainGroup), false)
    assert.deepEqual(getVariantCollageLayout(plainGroup), [])
    assert.deepEqual(getVariantCollageBoxBounds(plainGroup), [])
    assert.equal(buildVariantCollageOverlay(plainGroup), null)

    const fpvDoc = createFpvDroneUvrDocument()
    const entries = deriveAllUvrVariantEntries(fpvDoc)
    const sizes: Array<[number, number, number]> = [
        [80, 30, 80],
        [100, 40, 100],
        [140, 50, 120]
    ]
    const collageGroup = new Group()
    const layoutInputs = entries.map((entry, idx) => {
        const [w, h, d] = sizes[idx]
        const group = new Group()
        group.add(new Mesh(new BoxGeometry(w, h, d), new MeshBasicMaterial()))
        collageGroup.add(group)
        return {
            id: entry.id,
            name: entry.name,
            displayName: entry.displayName,
            group
        }
    })
    const layout = arrangeVariantCollageGroups(layoutInputs)
    collageGroup.userData[VARIANT_COLLAGE_GROUP_FLAG] = true
    collageGroup.userData['variantLayout'] = layout.placed
    collageGroup.position.set(12, 4, -8)

    assert.equal(isVariantCollageGroup(collageGroup), true)
    assert.equal(getVariantCollageLayout(collageGroup).length, 3)

    const directBox = computeVariantBoxBounds(layout.placed[0])
    assert.ok(directBox.padMinX < directBox.minX && directBox.padMaxX > directBox.maxX)
    assert.ok(directBox.padMinY < directBox.minY && directBox.padMaxY > directBox.maxY)
    assert.ok(directBox.padMinZ < directBox.minZ && directBox.padMaxZ > directBox.maxZ)

    const boxBounds = getVariantCollageBoxBounds(collageGroup)
    assert.equal(boxBounds.length, 3)
    for (let i = 0; i < boxBounds.length; i++) {
        for (let j = i + 1; j < boxBounds.length; j++) {
            const a = boxBounds[i]
            const b = boxBounds[j]
            const overlapX = a.padMinX < b.padMaxX && a.padMaxX > b.padMinX
            const overlapZ = a.padMinZ < b.padMaxZ && a.padMaxZ > b.padMinZ
            assert.equal(
                overlapX && overlapZ,
                false,
                `Expected padded bounding boxes not to overlap (${a.name} vs ${b.name})`
            )
        }
    }

    const parentGroup = new Group()
    const primaryOverlay = buildVariantCollageOverlay(collageGroup)
    assert.ok(primaryOverlay)
    parentGroup.add(primaryOverlay)

    assert.equal(isVariantCollageOverlay(primaryOverlay), true)
    assert.equal(isVariantCollageOverlay(plainGroup), false)
    assert.deepEqual(primaryOverlay.position.toArray(), [12, 4, -8])
    assert.equal(primaryOverlay.children.length, 3)

    const sharedMat = primaryOverlay.userData['sharedOverlayMaterial'] as LineBasicMaterial
    assert.ok(sharedMat instanceof LineBasicMaterial)
    assert.equal(sharedMat.color.getHex(), VARIANT_COLLAGE_BOX_PRIMARY_COLOR)

    const raycaster = new Raycaster(new Vector3(0, 50, 500), new Vector3(0, 0, -1))
    const hits: Intersection<Object3D>[] = []
    primaryOverlay.raycast(raycaster, hits)
    assert.equal(hits.length, 0)

    primaryOverlay.children.forEach((child, idx) => {
        assert.ok(child instanceof LineSegments)
        assert.equal(isVariantCollageOverlay(child), true)
        assert.equal(child.userData['variantName'], entries[idx].name)
        assert.equal(child.userData['variantDisplayName'], entries[idx].displayName)
        const childHits: Intersection<Object3D>[] = []
        child.raycast(raycaster, childHits)
        assert.equal(childHits.length, 0)
    })

    let disposedGeometries = 0
    let disposedMaterials = 0
    for (const child of primaryOverlay.children) {
        if (child instanceof LineSegments) {
            const origGeoDispose = child.geometry.dispose.bind(child.geometry)
            child.geometry.dispose = () => {
                disposedGeometries++
                origGeoDispose()
            }
        }
    }
    const origMatDispose = sharedMat.dispose.bind(sharedMat)
    sharedMat.dispose = () => {
        disposedMaterials++
        origMatDispose()
    }

    disposeVariantCollageOverlay(primaryOverlay)
    assert.equal(primaryOverlay.parent, null)
    assert.equal(primaryOverlay.children.length, 0)
    assert.equal(disposedGeometries, 3)
    assert.equal(disposedMaterials, 1)

    const compareOverlay = buildVariantCollageOverlay(collageGroup, {
        color: VARIANT_COLLAGE_BOX_COMPARE_COLOR,
        opacity: 0.5
    })
    assert.ok(compareOverlay)
    const compareMat = compareOverlay.userData['sharedOverlayMaterial'] as LineBasicMaterial
    assert.equal(compareMat.color.getHex(), VARIANT_COLLAGE_BOX_COMPARE_COLOR)
    assert.equal(compareMat.opacity, 0.5)
    disposeVariantCollageOverlay(compareOverlay)
})

test('variantCollageLayout framing & label solver: frames 3x2 collages across aspect ratios and eliminates 2D label overlaps', () => {
    const wideBounds = { minX: -240, maxX: 240, minY: 0, maxY: 60, minZ: -120, maxZ: 120 }
    for (const aspect of [0.6, 1.0, 1.35]) {
        const placement = computeCollageCameraPlacement(wideBounds, aspect, 45)
        assert.ok(placement.near > 0 && placement.far > placement.near)
        assert.ok(placement.position[1] > placement.target[1], 'Expected elevated camera above collage center')

        const cam = new PerspectiveCamera(45, aspect, placement.near, placement.far)
        cam.position.set(...placement.position)
        cam.lookAt(...placement.target)
        cam.updateMatrixWorld(true)

        for (const x of [wideBounds.minX, wideBounds.maxX]) {
            for (const y of [wideBounds.minY, wideBounds.maxY]) {
                for (const z of [wideBounds.minZ, wideBounds.maxZ]) {
                    const ndc = new Vector3(x, y, z).project(cam)
                    assert.ok(Math.abs(ndc.x) <= 0.84, `Expected corner X in frame for aspect=${aspect}, got ${ndc.x}`)
                    assert.ok(Math.abs(ndc.y) <= 0.72, `Expected corner Y in frame with top headroom for aspect=${aspect}, got ${ndc.y}`)
                }
            }
        }
    }

    const assertNoPairwiseOverlap = (
        resolved: ReturnType<typeof resolveVariantLabelPositions>,
        width: number,
        height: number
    ) => {
        for (const r of resolved) {
            assert.ok(r.left >= 0 && r.right <= width, `Label ${r.index} out of X bounds [0, ${width}]: ${r.left}..${r.right}`)
            assert.ok(r.top >= 0 && r.bottom <= height, `Label ${r.index} out of Y bounds [0, ${height}]: ${r.top}..${r.bottom}`)
        }
        for (let i = 0; i < resolved.length; i++) {
            for (let j = i + 1; j < resolved.length; j++) {
                const a = resolved[i]
                const b = resolved[j]
                const overlapX = a.left < b.right && a.right > b.left
                const overlapY = a.top < b.bottom && a.bottom > b.top
                assert.equal(overlapX && overlapY, false, `Expected zero overlap between label ${a.index} and ${b.index}`)
            }
        }
    }

    // 6-variant tight desktop cluster (like VpJ0vrew99)
    const clusteredDesktop = [
        { index: 0, anchorX: 350, anchorY: 220, width: 140, height: 22 },
        { index: 1, anchorX: 400, anchorY: 205, width: 145, height: 22 },
        { index: 2, anchorX: 445, anchorY: 195, width: 149, height: 22 },
        { index: 3, anchorX: 365, anchorY: 235, width: 136, height: 22 },
        { index: 4, anchorX: 415, anchorY: 220, width: 138, height: 22 },
        { index: 5, anchorX: 460, anchorY: 205, width: 142, height: 22 }
    ]
    const resolvedDesk = resolveVariantLabelPositions(clusteredDesktop, 900, 770)
    assert.equal(resolvedDesk.length, 6)
    assertNoPairwiseOverlap(resolvedDesk, 900, 770)

    // 6-variant compact mobile strip (390x158) & mobile 3D focus (390x550)
    const compactMobile = [
        { index: 0, anchorX: 110, anchorY: 50, width: 114, height: 17 },
        { index: 1, anchorX: 195, anchorY: 42, width: 114, height: 17 },
        { index: 2, anchorX: 280, anchorY: 36, width: 114, height: 17 },
        { index: 3, anchorX: 120, anchorY: 75, width: 114, height: 17 },
        { index: 4, anchorX: 200, anchorY: 66, width: 114, height: 17 },
        { index: 5, anchorX: 285, anchorY: 58, width: 114, height: 17 }
    ]
    const resolvedCompact = resolveVariantLabelPositions(compactMobile, 390, 158, {
        gapAboveAnchor: 4,
        gapX: 4,
        gapY: 3,
        edgePadding: 4
    })
    assert.equal(resolvedCompact.length, 6)
    assertNoPairwiseOverlap(resolvedCompact, 390, 158)

    const focusMobile = [
        { index: 0, anchorX: 90, anchorY: 210, width: 145, height: 22 },
        { index: 1, anchorX: 195, anchorY: 190, width: 148, height: 22 },
        { index: 2, anchorX: 300, anchorY: 170, width: 150, height: 22 },
        { index: 3, anchorX: 110, anchorY: 270, width: 140, height: 22 },
        { index: 4, anchorX: 210, anchorY: 250, width: 140, height: 22 },
        { index: 5, anchorX: 310, anchorY: 230, width: 144, height: 22 }
    ]
    const resolvedFocus = resolveVariantLabelPositions(focusMobile, 390, 550)
    assert.equal(resolvedFocus.length, 6)
    assertNoPairwiseOverlap(resolvedFocus, 390, 550)
})

test('VersionTree SVG continuity: emits seamless viewBox, bleed lead-ins, finite tree SVG height, and multi-branch/merge connectors', () => {
    const base = makeVersion('v-base', 0, 1, 0, 1700000000000, [], 'Base')
    const branchA = makeVersion('v-a', 0, 2, 0, 1700001000000, ['v-base'], 'Branch A')
    const branchB = makeVersion('v-b', 0, 3, 0, 1700002000000, ['v-base'], 'Branch B fork')
    const branchB2 = makeVersion('v-b2', 0, 4, 0, 1700002500000, ['v-b'], 'Branch B step 2')
    const mergeAB = makeVersion('v-merge', 0, 5, 0, 1700003000000, ['v-a', 'v-b2'], 'Merge A + B')

    const html = renderPane({
        versions: [base, branchA, branchB, branchB2, mergeAB],
        contextVersionId: 'v-merge'
    })

    // Row SVGs use height="100%" rather than 100000px so subpixel row heights never rely on giant overflow hacks
    assert.equal(html.includes('100000px'), false)
    assert.ok(html.includes('height="100%"'))

    // Between SVGs provide explicit viewBox + preserveAspectRatio="none" + 36px (32px curve + 2px top/bottom bleed)
    assert.ok(html.includes('height="36"'))
    assert.ok(html.includes('viewBox="0 0 72 36"'))
    assert.ok(html.includes('preserveAspectRatio="none"'))

    // Multi-branch / merge curves include purely vertical lead-in (L x1 2) and lead-out (, x3 34 L x3 36) segments
    assert.ok(html.includes('M 24 0 L 24 2 Q'))
    assert.ok(html.includes(', 48 34 L 48 36'))
    assert.ok(html.includes('M 48 0 L 48 2 Q'))
    assert.ok(html.includes(', 24 34 L 24 36'))

    // Straight pass-through segments (both afterFirst and afterRest) emit full 0..36 vertical lines
    assert.ok(html.includes('x1="24" y1="0" x2="24" y2="36"'))
    assert.ok(html.includes('x1="48" y1="0" x2="48" y2="36"'))

    // Branch color transitions use userSpaceOnUse gradients spanning the 2..34 curve zone
    assert.ok(html.includes('gradientUnits="userSpaceOnUse"'))
    assert.ok(html.includes('y1="2" x2="0" y2="34"'))
})

test('VersionTree collage CSS & stage toolbar CSS: enforces 1:1 square preview tiles across all collage layouts and balanced toolbar padding', () => {
    const resolveStyle = (rel: string): string => {
        const candidates = [
            path.resolve(__dirname, '..', '..', '..', 'src', 'styles', rel),
            path.resolve(__dirname, '..', 'src', 'styles', rel)
        ]
        for (const candidate of candidates) {
            if (fs.existsSync(candidate)) {
                return fs.readFileSync(candidate, 'utf8')
            }
        }
        throw new Error(`Could not locate CSS file ${rel} from ${__dirname}`)
    }

    const treeCss = resolveStyle(path.join('widgets', 'VersionTree.css'))
    const productVersionCss = resolveStyle(path.join('views', 'ProductVersion.css'))
    const modelViewCss = resolveStyle(path.join('widgets', 'ModelView3D.css'))

    // Variant collage containers never stretch vertically to card height
    assert.equal(/\.version-variant-collage\s*\{[^}]*height:\s*100%/.test(treeCss), false)
    assert.equal(/\.version-variant-collage\.(?:collage-2|collage-3|collage-4|collage-many)[^}]*grid-(?:template|auto)-rows:\s*(?:repeat\([^)]*minmax\(0,\s*1fr\)|minmax\(0,\s*1fr\))/.test(treeCss), false)
    assert.ok(/\.model\.has-variant-collage\s*\{[^}]*align-items:\s*center;/.test(treeCss))
    assert.ok(/\.version-variant-collage\s*\{[^}]*align-self:\s*center;[^}]*height:\s*auto;/s.test(treeCss))

    // Every collage tile & image enforces 1:1 square aspect ratio and overlay dividers don't shrink image boxes
    assert.ok(/\.version-variant-collage-tile\s*\{[^}]*aspect-ratio:\s*1\s*\/\s*1;/s.test(treeCss))
    assert.ok(/img\.version-variant-collage-img\s*\{[^}]*aspect-ratio:\s*1\s*\/\s*1;/s.test(treeCss))
    assert.ok(/\.version-variant-collage-tile::after\s*\{[^}]*position:\s*absolute;\s*inset:\s*0;/s.test(treeCss))

    // Incomplete grid rows never stretch/span a tile across multiple columns; empty grid cells stay blank
    assert.equal(/\.version-variant-collage[^{}]*>\s*\.version-variant-collage-tile[^{}]*\{[^}]*grid-column\s*:/s.test(treeCss), false)
    assert.ok(/\.version-variant-collage\.collage-3\s*>\s*\.version-variant-collage-tile:nth-child\(odd\)::after\b/.test(treeCss))
    assert.ok(/\.version-variant-collage\.collage-3\s*>\s*\.version-variant-collage-tile:nth-child\(-n\+2\)::after\b/.test(treeCss))
    assert.ok(/\.version-variant-collage\.collage-many\s*>\s*\.version-variant-collage-tile:nth-child\(3n\+1\):nth-last-child\(-n\+3\)::after\b/.test(treeCss))
    assert.ok(/\.version-variant-collage-tile\s*>\s*\.version-variant-collage-fallback\s+svg\s*\{[^}]*width:\s*1rem;\s*height:\s*1rem;/s.test(treeCss))

    // All collage counts (2, 3, 4, 5+) emit expected grid classes without truncation
    for (const [count, expectedClass] of [[2, 'collage-2'], [3, 'collage-3'], [4, 'collage-4'], [5, 'collage-many']] as const) {
        const names = Array.from({ length: count }, (_, idx) => `variant-${idx + 1}`)
        const html = renderPane({
            uvrSummaries: {
                'ver-3': { isUvr: true, variantNames: names }
            }
        })
        assert.ok(html.includes(`class="version-variant-collage ${expectedClass}"`), `Missing ${expectedClass} for ${count} variants`)
        assert.ok(html.includes(`data-variant-count="${count}"`))
    }

    // .version-stage-toolbar uses uniform var(--space-lg) padding on top/right/bottom/left across all breakpoints
    const toolbarMatches = [...productVersionCss.matchAll(/\.version-stage-toolbar\s*\{([^}]*)\}/g)]
    assert.equal(toolbarMatches.length, 3)
    for (const match of toolbarMatches) {
        const block = match[1]
        assert.ok(block.includes('padding-top: var(--space-lg);'), `Expected --space-lg padding-top in:\n${block}`)
        assert.ok(block.includes('padding-right: var(--space-lg);'), `Expected --space-lg padding-right in:\n${block}`)
        assert.ok(block.includes('padding-bottom: var(--space-lg);'), `Expected --space-lg padding-bottom in:\n${block}`)
        assert.ok(block.includes('padding-left: var(--space-lg);'), `Expected --space-lg padding-left in:\n${block}`)
    }

    // Collage bottom caption strip + responsive widths + 3D variant label pills
    assert.ok(/img\.version-variant-collage-img\s*\{[^}]*padding-bottom:\s*var\(--space-lg\);/s.test(treeCss))
    assert.ok(/\.version-variant-collage-tile\.has-preview\s*>\s*\.version-variant-collage-label\s*\{[^}]*position:\s*absolute;[^}]*bottom:\s*0;[^}]*background:/s.test(treeCss))
    assert.ok(/\.model\.has-variant-collage:has\(>\s*div\.version-variant-collage\.collage-many\)\s*\{\s*width:\s*15\.5rem;\s*\}/.test(treeCss))
    assert.ok(/max-width:\s*639px[^@]*\.model\.has-variant-collage\s*\{\s*width:\s*10rem;/s.test(treeCss))
    assert.ok(/max-width:\s*639px[^@]*\.model\.has-variant-collage:has\(>\s*div\.version-variant-collage\.collage-many\)\s*\{\s*width:\s*10\.75rem;/s.test(treeCss))

    assert.ok(/div\.widget\.model_view_3d\s*\{[^}]*position:\s*relative;/s.test(modelViewCss))
    assert.ok(/\.model-variant-labels\s*\{[^}]*position:\s*absolute;[^}]*inset:\s*0;[^}]*pointer-events:\s*none;/s.test(modelViewCss))
    assert.ok(/\.model-variant-label\s*\{[^}]*position:\s*absolute;[^}]*border-radius:\s*var\(--radius-pill\);[^}]*visibility:\s*hidden;[^}]*pointer-events:\s*none;/s.test(modelViewCss))
    assert.ok(/\.model-variant-labels\.compact\s*>\s*span\.model-variant-label\s*\{[^}]*line-height:\s*1\.25;/s.test(modelViewCss))
    assert.ok(/\.model-variant-labels\.compare-b\s*>\s*span\.model-variant-label\s*\{[^}]*color:\s*#14532d;/s.test(modelViewCss))
    assert.ok(/\.version-variant-collage\.collage-many\s*>\s*\.version-variant-collage-tile\.has-preview\s*>\s*\.version-variant-collage-label\s*\{[^}]*-webkit-line-clamp:\s*2;/s.test(treeCss))
})
