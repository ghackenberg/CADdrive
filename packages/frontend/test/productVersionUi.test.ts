import assert from 'node:assert/strict'
import test from 'node:test'

import * as React from 'react'
import * as ReactDOMServer from 'react-dom/server'
import { StaticRouter } from 'react-router-dom'

import { VersionRead } from 'productboard-common'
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
    assert.ok(toolbarHtml.includes('class="badge version-stage-badge"'))
    assert.ok(toolbarHtml.includes('background-color:hsl(180, 50%, 50%)'))
    assert.ok(toolbarHtml.includes('>v0.2.0<'))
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
