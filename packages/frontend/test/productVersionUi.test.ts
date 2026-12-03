import assert from 'node:assert/strict'
import test from 'node:test'

import * as React from 'react'
import * as ReactDOMServer from 'react-dom/server'
import { StaticRouter } from 'react-router-dom'

import { VersionRead } from 'productboard-common'
import { CustomLDrawDocument } from 'productboard-ldraw'

import {
    BomDeltaSummary,
    computeBomDelta,
    formatVersionTag,
    isVersionLDrawEditable,
    isVersionMergeable,
    orderVersionsNewestFirst,
    ProductVersionPane,
    ProductVersionPaneProps,
    ProductVersionStagePanels,
    ProductVersionStagePanelsProps,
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
        comparePanelOpen: false,
        combinePanelOpen: false,
        onFocus3D: () => {},
        onToggleComparePanel: () => {},
        onToggleCombinePanel: () => {},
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

function renderStagePanels(overrides: Partial<ProductVersionStagePanelsProps> = {}): string {
    const versions = makeSampleVersions()
    const props: ProductVersionStagePanelsProps = {
        productId: 'prod-1',
        versions,
        activeVersion: versions[0],
        compareIds: [],
        compareActive: false,
        comparePanelOpen: false,
        combinePanelOpen: false,
        splitRatio: 0.5,
        bomDelta: null,
        mergeIds: [],
        onSetCompareIds: () => {},
        onSetCompareActive: () => {},
        onCloseComparePanel: () => {},
        onSwapCompare: () => {},
        onSplitRatioChange: () => {},
        onSetMergeIds: () => {},
        onCloseCombinePanel: () => {},
        ...overrides
    }

    return ReactDOMServer.renderToStaticMarkup(
        React.createElement(
            StaticRouter,
            { location: '/products/prod-1/versions' },
            React.createElement(ProductVersionStagePanels, props)
        )
    )
}

function assertNoLegalFooter(html: string): void {
    assert.equal(html.includes('class="footer"'), false)
    assert.equal(html.includes('© 2023 FHOOE'), false)
    assert.equal(html.includes('caddrive.org'), false)
    assert.equal(/\b(About|Terms|Privacy|Imprint)\b/.test(html), false)
}

test('ProductVersion helpers: sorts newest-first, formats tags, detects mergeable & BOM delta', () => {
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

    const docA: CustomLDrawDocument = {
        version: 2,
        rootName: 'A',
        parts: [
            { id: 'p1', name: '3001.dat', color: '4', position: { x: 0, y: 0, z: 0 }, orientation: [1, 0, 0, 0, 1, 0, 0, 0, 1] },
            { id: 'p2', name: '3005.dat', color: '1', position: { x: 20, y: 0, z: 0 }, orientation: [1, 0, 0, 0, 1, 0, 0, 0, 1] }
        ],
        submodels: []
    }
    const docB: CustomLDrawDocument = {
        version: 2,
        rootName: 'B',
        parts: [
            { id: 'p1', name: '3001.dat', color: '14', position: { x: 0, y: 0, z: 0 }, orientation: [1, 0, 0, 0, 1, 0, 0, 0, 1] },
            { id: 'p3', name: '3068b.dat', color: '15', position: { x: 40, y: 0, z: 0 }, orientation: [1, 0, 0, 0, 1, 0, 0, 0, 1] }
        ],
        submodels: []
    }

    const delta = computeBomDelta(docA, docB)
    assert.equal(delta.addedCount, 1)
    assert.equal(delta.removedCount, 1)
    assert.equal(delta.changedCount, 1)
    assert.ok(delta.items.includes('+1 2×2 Flat Tile'))
    assert.ok(delta.items.includes('-1 1×1 Brick'))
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

test('ProductVersionStageToolbar & Panels: renders Edit (not Open), Variants, Compare, Combine, Settings, Download & Panels', () => {
    const bomDelta: BomDeltaSummary = {
        loading: false,
        isLDraw: true,
        addedCount: 2,
        removedCount: 1,
        changedCount: 1,
        items: ['+2 2×2 Flat Tile', '-1 1×1 Brick'],
        moreCount: 3
    }

    const toolbarHtml = renderStageToolbar({
        activeHue: 180,
        comparePanelOpen: true,
        combinePanelOpen: true,
        versionExtraActions: v => React.createElement(
            'a',
            { className: 'version-action-btn', href: `/products/prod-1/versions/${v.versionId}/variants` },
            React.createElement('span', null, 'Variants')
        )
    })

    // Toolbar badge & all 6 actions with Edit instead of Open
    assert.ok(toolbarHtml.includes('class="version-stage-toolbar"'))
    assert.ok(toolbarHtml.includes('class="badge version-stage-badge"'))
    assert.ok(toolbarHtml.includes('background-color:hsl(180, 50%, 50%)'))
    assert.ok(toolbarHtml.includes('>v0.2.0<'))
    assert.ok(toolbarHtml.includes('href="/products/prod-1/versions/ver-2/editor"'))
    assert.ok(toolbarHtml.includes('>Edit<'))
    assert.equal(toolbarHtml.includes('>Open<'), false)
    assert.ok(toolbarHtml.includes('href="/products/prod-1/versions/ver-2/variants"'))
    assert.ok(toolbarHtml.includes('>Variants<'))
    assert.ok(toolbarHtml.includes('>Compare<'))
    assert.ok(toolbarHtml.includes('>Combine<'))
    assert.ok(toolbarHtml.includes('href="/products/prod-1/versions/ver-2/settings"'))
    assert.ok(toolbarHtml.includes('>Settings<'))
    assert.ok(toolbarHtml.includes('href="#ver-2.ldraw-model"'))
    assert.ok(toolbarHtml.includes('>Download<'))
    assert.equal(/\bbuild(s)?\b/i.test(toolbarHtml), false)

    const panelsHtml = renderStagePanels({
        comparePanelOpen: true,
        combinePanelOpen: true,
        compareIds: ['ver-2', 'ver-1'],
        compareActive: true,
        bomDelta,
        mergeIds: ['ver-2', 'ver-1']
    })

    assert.ok(panelsHtml.includes('class="version-stage-panels"'))
    assert.equal(panelsHtml.includes('version-bottom-bar'), false)
    assert.equal(/\bbuild(s)?\b/i.test(panelsHtml), false)
    assert.ok(panelsHtml.includes('A: v0.2.0'))
    assert.ok(panelsHtml.includes('Swap A ⇄ B'))
    assert.ok(panelsHtml.includes('3D Split (50% A / 50% B)'))
    assert.ok(panelsHtml.includes('Parts Delta (A → B):'))
    assert.ok(panelsHtml.includes('+2 added, -1 removed, ~1 color changed'))
    assert.ok(panelsHtml.includes('badge added'))
    assert.ok(panelsHtml.includes('badge removed'))
    assert.ok(panelsHtml.includes('+3 more'))

    assert.ok(panelsHtml.includes('href="/products/prod-1/versions/ver-2+ver-1/merge"'))
    assert.ok(panelsHtml.includes('class="button blue fill"'))
    assert.ok(panelsHtml.includes('Open Combine Workspace (2)'))

    assertNoLegalFooter(toolbarHtml)
    assertNoLegalFooter(panelsHtml)
})

test('ProductVersionStageToolbar (non-LDraw) & closed Panels: uses View 3D button and omits Combine button', () => {
    const stepVersion = makeVersion('ver-step', 1, 0, 0, 1700010000000, [], 'STEP enclosure', 'stp', null)
    const toolbarHtml = renderStageToolbar({
        activeVersion: stepVersion,
        versionCount: 1
    })

    assert.equal(/\bbuild(s)?\b/i.test(toolbarHtml), false)
    assert.ok(toolbarHtml.includes('<button type="button" class="version-action-btn primary"'))
    assert.ok(toolbarHtml.includes('>View 3D<'))
    assert.equal(toolbarHtml.includes('>Edit<'), false)
    assert.equal(toolbarHtml.includes('>Open<'), false)
    assert.equal(toolbarHtml.includes('>Combine<'), false)
    assert.ok(toolbarHtml.includes('href="/products/prod-1/versions/ver-step/settings"'))
    assert.ok(toolbarHtml.includes('href="#ver-step.stp"'))

    const closedPanelsHtml = renderStagePanels({
        activeVersion: stepVersion,
        comparePanelOpen: false,
        combinePanelOpen: false
    })
    assert.equal(closedPanelsHtml, '')
    assertNoLegalFooter(toolbarHtml)
})
