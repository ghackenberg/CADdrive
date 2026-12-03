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
    ProductVersionPaneProps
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

function renderPane(overrides: Partial<ProductVersionPaneProps> = {}): string {
    const v1 = makeVersion('ver-1', 0, 1, 0, 1700000000000, [], 'Initial base chassis')
    const v2 = makeVersion('ver-2', 0, 2, 0, 1700003600000, ['ver-1'], 'Added camera mount')
    const v3 = makeVersion('ver-3', 0, 3, 0, 1700007200000, ['ver-2'], 'Long range battery bay')

    const props: ProductVersionPaneProps = {
        productId: 'prod-1',
        versions: [v2, v1, v3],
        hasUser: true,
        canAuthor: true,
        contextVersionId: 'ver-3',
        expandedVersionId: null,
        compareIds: [],
        compareActive: false,
        splitRatio: 0.5,
        bomDelta: null,
        mergeIds: [],
        renderAuthor: v => React.createElement('span', { className: 'test-author' }, `Maker-${v.userId}`),
        renderPreview: v => React.createElement('img', { className: 'image', src: `/thumb/${v.versionId}.png`, alt: v.versionId }),
        onToggleVersion: () => {},
        onFocus3D: () => {},
        onDownloadVersion: () => {},
        onSetCompareIds: () => {},
        onSetCompareActive: () => {},
        onSwapCompare: () => {},
        onSplitRatioChange: () => {},
        onSetMergeIds: () => {},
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

test('Collapsed Tree Overview: renders calm chronological tree with Model wording, aria-expanded, zero clutter, and no LegalFooter', () => {
    const html = renderPane({ expandedVersionId: null })

    // Clean chronological order (newest first)
    const idx3 = html.indexOf('v0.3.0')
    const idx2 = html.indexOf('v0.2.0')
    const idx1 = html.indexOf('v0.1.0')
    assert.ok(idx3 > -1 && idx2 > idx3 && idx1 > idx2, 'Expected versions ordered newest-first')

    // Consistent Model terminology & zero Build strings
    assert.ok(html.includes('<strong>New</strong> model'))
    assert.ok(html.includes('<strong>Upload</strong> model'))
    assert.equal(/\bbuild(s)?\b/i.test(html), false)

    // Shows preview, timestamp, author, description, collapsed aria-expanded, and chevron affordance
    assert.ok(html.includes('/thumb/ver-3.png'))
    assert.ok(html.includes(formatDateHourMinute(new Date(1700007200000))))
    assert.ok(html.includes('Maker-user-1'))
    assert.ok(html.includes('Long range battery bay'))
    assert.ok(html.includes('version-card-chevron'))
    assert.ok(html.includes('aria-expanded="false"'))
    assert.equal(html.includes('aria-expanded="true"'), false)

    // Zero search, filters, confusing badges, or collapsed inline drawers/actions
    assert.equal(html.includes('<input'), false)
    assert.equal(html.includes('version-inline-drawer'), false)
    assert.equal(html.includes('Back to version history'), false)
    assert.equal(html.includes('Product Families'), false)
    assert.equal(html.includes('Ready Designs'), false)
    assert.equal(html.includes('Main Line'), false)
    assert.equal(html.includes('Combined Idea'), false)
    assert.equal(html.includes('Product Family'), false)
    assert.equal(html.includes('Ready Design'), false)
    assert.equal(html.includes('Combine ideas'), false)
    assert.equal(html.includes('version-action-btn'), false)
    assert.equal(html.includes('>Download<'), false)
    assert.equal(html.includes('>Settings<'), false)
    assert.equal(html.includes('>Compare<'), false)

    // Empty & auth-gated states also use Model terminology
    const emptyHtml = renderPane({ versions: [], hasUser: false, canAuthor: false })
    assert.ok(emptyHtml.includes('No models yet. Start a new 3D brick model above!'))
    assert.ok(emptyHtml.includes('<strong>New</strong> model'))
    assert.equal(/\bbuild(s)?\b/i.test(emptyHtml), false)

    // ProductVersions must not render LegalFooter or its legal links
    assertNoLegalFooter(html)
    assertNoLegalFooter(emptyHtml)
})

test('Inline Expanded Card: keeps version tree visible with inline actions, Compare BOM delta, and Combine link', () => {
    const bomDelta: BomDeltaSummary = {
        loading: false,
        isLDraw: true,
        addedCount: 2,
        removedCount: 1,
        changedCount: 1,
        items: ['+2 2×2 Flat Tile', '-1 1×1 Brick'],
        moreCount: 3
    }

    const html = renderPane({
        expandedVersionId: 'ver-2',
        compareIds: ['ver-2', 'ver-1'],
        compareActive: true,
        bomDelta,
        mergeIds: ['ver-2', 'ver-1'],
        initialCompareOpen: true,
        initialCombineOpen: true,
        versionExtraActions: v => React.createElement(
            'a',
            { className: 'version-action-btn', href: `/products/prod-1/versions/${v.versionId}/variants` },
            React.createElement('span', null, 'Variants')
        )
    })

    // Tree stays visible (no separate detail view / no Back button)
    assert.equal(html.includes('Back to version history'), false)
    assert.ok(html.includes('widget version_tree'))
    assert.ok(html.includes('v0.3.0'))
    assert.ok(html.includes('v0.2.0'))
    assert.ok(html.includes('v0.1.0'))
    assert.ok(html.includes('/thumb/ver-2.png'))
    assert.ok(html.includes('Added camera mount'))

    // Expanded state + inline drawer inside ver-2
    assert.ok(html.includes('aria-expanded="true"'))
    assert.ok(html.includes('aria-controls="version-drawer-ver-2"'))
    assert.ok(html.includes('id="version-drawer-ver-2"'))
    assert.ok(html.includes('class="version-inline-drawer"'))

    // All 6 inline actions
    assert.ok(html.includes('href="/products/prod-1/versions/ver-2/editor"'))
    assert.ok(html.includes('>Open<'))
    assert.ok(html.includes('href="/products/prod-1/versions/ver-2/variants"'))
    assert.ok(html.includes('>Variants<'))
    assert.ok(html.includes('>Compare<'))
    assert.ok(html.includes('>Combine<'))
    assert.ok(html.includes('href="/products/prod-1/versions/ver-2/settings"'))
    assert.ok(html.includes('>Settings<'))
    assert.ok(html.includes('href="#ver-2.ldraw-model"'))
    assert.ok(html.includes('>Download<'))

    // Inline Compare without duplicating bottom bar
    assert.equal(html.includes('version-bottom-bar'), false)
    assert.equal(/\bbuild(s)?\b/i.test(html), false)
    assert.ok(html.includes('A: v0.2.0'))
    assert.ok(html.includes('Swap A ⇄ B'))
    assert.ok(html.includes('3D Split (50% A / 50% B)'))
    assert.ok(html.includes('Parts Delta (A → B):'))
    assert.ok(html.includes('+2 added, -1 removed, ~1 color changed'))
    assert.ok(html.includes('badge added'))
    assert.ok(html.includes('badge removed'))
    assert.ok(html.includes('+3 more'))

    // Inline Combine workspace link via validateVersionsForMerge
    assert.ok(html.includes('href="/products/prod-1/versions/ver-2+ver-1/merge"'))
    assert.ok(html.includes('class="button blue fill"'))
    assert.ok(html.includes('Open Combine Workspace (2)'))

    // ProductVersions must not render LegalFooter or its legal links when expanded
    assertNoLegalFooter(html)
})

test('Inline Expanded (non-LDraw) & bottom compare fallback: uses 3D focus Open button and omits Combine button', () => {
    const stepVersion = makeVersion('ver-step', 1, 0, 0, 1700010000000, [], 'STEP enclosure', 'stp', null)
    const html = renderPane({
        versions: [stepVersion],
        expandedVersionId: 'ver-step'
    })

    assert.equal(html.includes('Back to version history'), false)
    assert.equal(/\bbuild(s)?\b/i.test(html), false)
    assert.ok(html.includes('STEP enclosure'))
    assert.ok(html.includes('aria-expanded="true"'))
    assert.ok(html.includes('<button type="button" class="version-action-btn primary"'))
    assert.ok(html.includes('>Open<'))
    assert.equal(html.includes('>Combine<'), false)
    assert.ok(html.includes('href="/products/prod-1/versions/ver-step/settings"'))
    assert.ok(html.includes('href="#ver-step.stp"'))

    // When collapsed with active 3D compare, compact bottom bar appears
    const compareBarHtml = renderPane({
        expandedVersionId: null,
        compareIds: ['ver-3', 'ver-2'],
        compareActive: true
    })
    assert.ok(compareBarHtml.includes('version-bottom-bar'))
    assert.ok(compareBarHtml.includes('A: v0.3.0'))
    assert.ok(compareBarHtml.includes('B: v0.2.0'))
    assertNoLegalFooter(html)
    assertNoLegalFooter(compareBarHtml)
})
