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

import { isFullscreenWorkbenchPath } from '../src/scripts/components/layout/BorderLayout'

import { filterModelPickerCandidates } from '../src/scripts/components/views/ModelPickerModal'
import {
    ProductVersionCompareModal,
    ProductVersionCompareModalProps
} from '../src/scripts/components/views/ProductVersionCompareModal'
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
import {
    ProductVersionMergeModal,
    ProductVersionMergeModalProps
} from '../src/scripts/components/views/ProductVersionMergeModal'
import {
    getCompareCandidateNotice,
    getCompareRelationLabel,
    getCompareTargetCandidates,
    haveDifferentCompareModelTypes,
    pickCompareSourceVersion,
    pickDefaultCompareTarget
} from '../src/scripts/functions/compareHelpers'
import { formatDateHourMinute } from '../src/scripts/functions/time'
import {
    arrangeVariantCollageGroups,
    buildVariantCollageOverlay,
    computeCollageCameraPlacement,
    computeVariantBoxBounds,
    deriveAllUvrVariantEntries,
    disposeVariantCollageOverlay,
    getCompactVariantLabelMetrics,
    getVariantCollageBoxBounds,
    getVariantCollageLayout,
    isVariantCollageGroup,
    isVariantCollageOverlay,
    projectVariantBoxAnchors,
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
        versionCount: versions.length,
        mergeableCount: versions.filter(isVersionMergeable).length,
        compareActive: false,
        mergeActive: false,
        actionsMenuOpen: true,
        onFocus3D: () => {},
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
    assert.equal(html.includes('© 2023–2026 FHOOE'), false)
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

    // Consistent Model terminology, semantic Toolbar & zero Build strings
    assert.ok(html.includes('role="toolbar" aria-label="Models toolbar"'))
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

    // Role-gated & auth-gated states also use Toolbar and Model terminology
    const roleGatedHtml = renderPane({ hasUser: true, canAuthor: false })
    assert.ok(roleGatedHtml.includes('role="toolbar" aria-label="Models toolbar"'))
    assert.ok(roleGatedHtml.includes('disabled=""'))
    assert.ok(roleGatedHtml.includes('<span class="badge">requires role</span>'))
    assert.ok(roleGatedHtml.includes('<strong>New</strong> model'))
    assert.equal(/\bbuild(s)?\b/i.test(roleGatedHtml), false)

    const emptyHtml = renderPane({ versions: [], hasUser: false, canAuthor: false })
    assert.ok(emptyHtml.includes('role="toolbar" aria-label="Models toolbar"'))
    assert.ok(emptyHtml.includes('href="/auth/email"'))
    assert.ok(emptyHtml.includes('<span class="badge">requires login</span>'))
    assert.ok(emptyHtml.includes('No models yet. Start a new 3D brick model above!'))
    assert.ok(emptyHtml.includes('<strong>New</strong> model'))
    assert.equal(/\bbuild(s)?\b/i.test(emptyHtml), false)

    assertNoLegalFooter(html)
    assertNoLegalFooter(roleGatedHtml)
    assertNoLegalFooter(emptyHtml)
})

test('ProductVersionPane Compare selection mode: renders banner, A/B badges, and Cancel/Done actions without merge-pick artifacts', () => {
    const compareIdleHtml = renderPane({
        selectionMode: 'compare',
        compareIds: [],
        onCancelMode: () => {}
    })
    assert.ok(compareIdleHtml.includes('class="version-mode-banner mode-compare"'))
    assert.ok(compareIdleHtml.includes('Tap two models to compare in 3D.'))
    assert.ok(compareIdleHtml.includes('version-mode-cancel-btn">Cancel</button>'))
    assert.equal(compareIdleHtml.includes('mode-merge'), false)
    assert.equal(compareIdleHtml.includes('version-mode-start-btn'), false)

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
    assert.equal(compareOneHtml.includes('merge-picked'), false)
    assert.equal(compareOneHtml.includes('merge-disabled'), false)

    const versionsWithStep = [
        ...makeSampleVersions(),
        makeVersion('ver-step', 1, 0, 0, 1700010800000, [], 'STEP enclosure', 'stp', null)
    ]
    const compareTwoHtml = renderPane({
        versions: versionsWithStep,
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
    assert.equal(compareTwoHtml.includes('mode-merge'), false)
    assert.equal(compareTwoHtml.includes('merge-picked'), false)
    assert.equal(compareTwoHtml.includes('merge-disabled'), false)
    assert.equal(compareTwoHtml.includes('version-merge-unavailable'), false)
    assert.equal(compareTwoHtml.includes('Not mergeable'), false)
    assert.equal(compareTwoHtml.includes('pick-1'), false)
    assert.equal(compareTwoHtml.includes('pick-2'), false)
    assert.equal(/\bbuild(s)?\b/i.test(compareTwoHtml), false)
    assertNoLegalFooter(compareTwoHtml)
})

test('ProductVersionStageToolbar (LDraw): renders Actions dropdown (Edit, Compare, Merge, Download) and Settings button without Model Tree or Variants', () => {
    const toolbarHtml = renderStageToolbar({
        compareActive: true,
        mergeActive: false,
        actionsMenuOpen: true
    })

    assert.ok(toolbarHtml.includes('class="app-toolbar"'))
    assert.ok(toolbarHtml.includes('role="toolbar" aria-label="Model actions toolbar"'))
    assert.equal(toolbarHtml.includes('version-stage-toolbar'), false)
    assert.equal(toolbarHtml.includes('version-stage-badge'), false)
    assert.equal(toolbarHtml.includes('>v0.2.0<'), false)

    assert.ok(toolbarHtml.includes('class="app-toolbar-btn app-toolbar-dropdown-trigger primary is-open"'))
    assert.ok(toolbarHtml.includes('aria-haspopup="menu" aria-expanded="true"'))
    assert.ok(toolbarHtml.includes('>Actions<'))
    assert.ok(toolbarHtml.includes('role="menu"'))
    assert.ok(toolbarHtml.includes('class="app-toolbar-menu-items"'))
    assert.equal(toolbarHtml.includes('app-toolbar-menu-scroll-btn'), false)
    assert.ok(toolbarHtml.includes('href="/products/prod-1/versions/ver-2/editor"'))
    assert.ok(toolbarHtml.includes('>Edit<'))
    assert.equal(toolbarHtml.includes('>Open<'), false)

    assert.ok(toolbarHtml.includes('class="app-toolbar-menu-item is-active"'))
    assert.ok(toolbarHtml.includes('>Compare<'))
    assert.ok(toolbarHtml.includes('>Merge<'))
    assert.equal(toolbarHtml.includes('>Combine<'), false)
    assert.ok(toolbarHtml.includes('class="app-toolbar-menu-separator" role="separator"'))
    assert.ok(toolbarHtml.includes('>Download<'))

    assert.equal(toolbarHtml.includes('app-toolbar-group'), false)
    assert.equal(toolbarHtml.includes('app-toolbar-separator'), false)
    assert.equal(toolbarHtml.includes('>Model Tree<'), false)
    assert.equal(toolbarHtml.includes('Hide model tree'), false)
    assert.equal(toolbarHtml.includes('Show model tree'), false)
    assert.equal(toolbarHtml.includes('>Variants<'), false)
    assert.equal(toolbarHtml.includes('/variants"'), false)

    assert.ok(toolbarHtml.includes('class="app-toolbar-spacer"'))
    assert.ok(toolbarHtml.includes('class="app-toolbar-btn subtle" title="Model settings" aria-label="Model settings"'))
    assert.ok(toolbarHtml.includes('>Settings<'))
    assert.equal(toolbarHtml.includes('/settings"'), false)
    assert.equal(/\bbuild(s)?\b/i.test(toolbarHtml), false)

    assertNoLegalFooter(toolbarHtml)
})

test('ProductVersionMergeModal SSR: renders fixed source card, filters targets, preselects direct base partner & handles edge cases', () => {
    const renderModal = (overrides: Partial<ProductVersionMergeModalProps> = {}): string => {
        const versions = makeSampleVersions()
        const props: ProductVersionMergeModalProps = {
            isOpen: true,
            sourceVersion: versions.find(v => v.versionId === 'ver-3'),
            versions,
            portal: false,
            onConfirm: () => {},
            onClose: () => {},
            ...overrides
        }
        return ReactDOMServer.renderToStaticMarkup(
            React.createElement(ProductVersionMergeModal, props)
        )
    }

    assert.equal(renderModal({ isOpen: false }), '')

    const baseVersions = makeSampleVersions()
    const deletedVersion: VersionRead = {
        ...makeVersion('ver-del', 0, 4, 0, 1700009000000, ['ver-3'], 'Deleted model'),
        deleted: 1700009500000
    }
    const stepVersion = makeVersion('ver-step', 1, 0, 0, 1700010800000, [], 'STEP enclosure', 'stp', null)
    const allVersions = [...baseVersions, deletedVersion, stepVersion]

    const modalHtml = renderModal({
        versions: allVersions,
        sourceVersion: baseVersions.find(v => v.versionId === 'ver-3')
    })

    assert.ok(modalHtml.includes('class="app-modal app-modal--dialog app-modal--md merge-target-modal app-modal--form app-modal--tone-primary"'))
    assert.ok(modalHtml.includes('>Merge Models<'))
    assert.ok(modalHtml.includes('Choose the target brick model to merge with the active model.'))
    assert.ok(modalHtml.includes('aria-label="Cancel merge model selection"'))
    assert.ok(modalHtml.includes('class="badge merge-modal-version-badge"'))
    assert.ok(modalHtml.includes('>Source model (active)<'))
    assert.ok(modalHtml.includes('class="merge-modal-source-card"'))
    assert.ok(modalHtml.includes('Long range battery bay'))
    assert.ok(modalHtml.includes('>Target model to merge<'))
    assert.ok(modalHtml.includes('class="merge-modal-target-list" role="radiogroup" aria-labelledby="merge-target-group-label"'))
    assert.equal((modalHtml.match(/class="merge-modal-thumb-fallback"/g) || []).length, 3)
    assert.ok(modalHtml.includes('<span class="merge-modal-thumb-fallback" aria-hidden="true"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="22" height="22"'))

    // Source, deleted, and non-LDraw versions must not appear as target radio candidates
    assert.equal(modalHtml.includes('value="ver-3"'), false)
    assert.equal(modalHtml.includes('value="ver-del"'), false)
    assert.equal(modalHtml.includes('value="ver-step"'), false)
    assert.equal(modalHtml.includes('Deleted model'), false)
    assert.equal(modalHtml.includes('STEP enclosure'), false)

    // Preselects direct base partner (ver-2) and marks only direct base relationship with "Base model"
    assert.ok(modalHtml.includes('value="ver-2" checked=""'))
    assert.ok(modalHtml.includes('value="ver-1"'))
    assert.equal((modalHtml.match(/class="merge-modal-target-option is-selected"/g) || []).length, 1)
    assert.equal((modalHtml.match(/class="merge-modal-target-relation">Base model<\/span>/g) || []).length, 1)
    assert.ok(modalHtml.includes('>Cancel<'))
    assert.ok(modalHtml.includes('>Start Merge<'))
    assert.equal(/<button type="submit"[^>]*disabled=""/.test(modalHtml), false)
    assert.equal(/\bbuild(s)?\b/i.test(modalHtml), false)

    // Custom confirmLabel + renderThumb + child base-partner badge when starting from root (ver-1)
    const customHtml = renderModal({
        versions: [
            makeVersion('ver-1', 0, 1, 0, 1700000000000, [], 'Initial base chassis'),
            makeVersion('ver-2', 0, 2, 0, 1700003600000, ['ver-1'], 'Child branch')
        ],
        sourceVersion: makeVersion('ver-1', 0, 1, 0, 1700000000000, [], 'Initial base chassis'),
        confirmLabel: 'Open Merge',
        renderThumb: version => React.createElement('span', { className: 'custom-merge-thumb' }, version.versionId)
    })
    assert.ok(customHtml.includes('class="custom-merge-thumb">ver-1</span>'))
    assert.ok(customHtml.includes('class="custom-merge-thumb">ver-2</span>'))
    assert.equal(customHtml.includes('merge-modal-thumb-fallback'), false)
    assert.ok(customHtml.includes('>Base model<'))
    assert.ok(customHtml.includes('>Open Merge<'))

    // Non-mergeable sourceVersion falls back to first mergeable version (ver-3)
    const fallbackSourceHtml = renderModal({
        versions: allVersions,
        sourceVersion: stepVersion
    })
    assert.ok(fallbackSourceHtml.includes('Long range battery bay'))
    assert.equal(fallbackSourceHtml.includes('value="ver-3"'), false)
    assert.ok(fallbackSourceHtml.includes('value="ver-2" checked=""'))

    // Single mergeable version -> shows empty target hint & disables submit
    const singleMergeableHtml = renderModal({
        versions: [baseVersions[1], stepVersion],
        sourceVersion: baseVersions[1]
    })
    assert.ok(singleMergeableHtml.includes('No compatible brick models are available to merge with this model.'))
    assert.equal(singleMergeableHtml.includes('role="radiogroup"'), false)
    assert.ok(/<button type="submit"[^>]*disabled=""/.test(singleMergeableHtml))

    // Zero mergeable versions -> shows both empty hints & disables submit
    const noneMergeableHtml = renderModal({
        versions: [stepVersion],
        sourceVersion: undefined
    })
    assert.ok(noneMergeableHtml.includes('No brick model created with the 3D editor is selected.'))
    assert.ok(noneMergeableHtml.includes('No compatible brick models are available to merge with this model.'))
    assert.ok(/<button type="submit"[^>]*disabled=""/.test(noneMergeableHtml))
})

test('ProductVersionStageToolbar (non-LDraw): uses View 3D in Actions menu, omits Merge, Model Tree & Variants, and keeps Download & Settings', () => {
    const stepVersion = makeVersion('ver-step', 1, 0, 0, 1700010000000, [], 'STEP enclosure', 'stp', null)
    const toolbarHtml = renderStageToolbar({
        activeVersion: stepVersion,
        versionCount: 1,
        mergeableCount: 0,
        actionsMenuOpen: true
    })

    assert.equal(/\bbuild(s)?\b/i.test(toolbarHtml), false)
    assert.equal(toolbarHtml.includes('version-stage-badge'), false)
    assert.ok(toolbarHtml.includes('class="app-toolbar-btn app-toolbar-dropdown-trigger primary is-open"'))
    assert.ok(toolbarHtml.includes('>View 3D<'))
    assert.equal(toolbarHtml.includes('>Edit<'), false)
    assert.equal(toolbarHtml.includes('>Open<'), false)
    assert.equal(toolbarHtml.includes('app-toolbar-group'), false)
    assert.equal(toolbarHtml.includes('app-toolbar-separator'), false)
    assert.equal(toolbarHtml.includes('>Model Tree<'), false)
    assert.equal(toolbarHtml.includes('>Variants<'), false)
    assert.equal(toolbarHtml.includes('>Merge<'), false)
    assert.equal(toolbarHtml.includes('>Combine<'), false)
    assert.ok(toolbarHtml.includes('disabled=""'))
    assert.ok(toolbarHtml.includes('class="app-toolbar-menu-separator" role="separator"'))
    assert.ok(toolbarHtml.includes('>Download<'))
    assert.ok(toolbarHtml.includes('class="app-toolbar-btn subtle" title="Model settings" aria-label="Model settings"'))
    assert.ok(toolbarHtml.includes('>Settings<'))
    assert.equal(toolbarHtml.includes('/settings"'), false)

    assertNoLegalFooter(toolbarHtml)
})

test('ProductVersionMergeModal SSR: renders fixed source card, filters targets, preselects direct base partner & handles edge cases', () => {
    const renderModal = (overrides: Partial<ProductVersionMergeModalProps> = {}): string => {
        const versions = makeSampleVersions()
        const props: ProductVersionMergeModalProps = {
            isOpen: true,
            sourceVersion: versions.find(v => v.versionId === 'ver-3'),
            versions,
            portal: false,
            onConfirm: () => {},
            onClose: () => {},
            ...overrides
        }
        return ReactDOMServer.renderToStaticMarkup(
            React.createElement(ProductVersionMergeModal, props)
        )
    }

    assert.equal(renderModal({ isOpen: false }), '')

    const baseVersions = makeSampleVersions()
    const deletedVersion: VersionRead = {
        ...makeVersion('ver-del', 0, 4, 0, 1700009000000, ['ver-3'], 'Deleted model'),
        deleted: 1700009500000
    }
    const stepVersion = makeVersion('ver-step', 1, 0, 0, 1700010800000, [], 'STEP enclosure', 'stp', null)
    const allVersions = [...baseVersions, deletedVersion, stepVersion]

    const modalHtml = renderModal({
        versions: allVersions,
        sourceVersion: baseVersions.find(v => v.versionId === 'ver-3')
    })

    assert.ok(modalHtml.includes('class="app-modal app-modal--dialog app-modal--md merge-target-modal app-modal--form app-modal--tone-primary"'))
    assert.ok(modalHtml.includes('>Merge Models<'))
    assert.ok(modalHtml.includes('Choose the target brick model to merge with the active model.'))
    assert.ok(modalHtml.includes('aria-label="Cancel merge model selection"'))
    assert.ok(modalHtml.includes('class="badge merge-modal-version-badge"'))
    assert.ok(modalHtml.includes('>Source model (active)<'))
    assert.ok(modalHtml.includes('class="merge-modal-source-card"'))
    assert.ok(modalHtml.includes('Long range battery bay'))
    assert.ok(modalHtml.includes('>Target model to merge<'))
    assert.ok(modalHtml.includes('class="merge-modal-target-list" role="radiogroup" aria-labelledby="merge-target-group-label"'))
    assert.equal((modalHtml.match(/class="merge-modal-thumb-fallback"/g) || []).length, 3)
    assert.ok(modalHtml.includes('<span class="merge-modal-thumb-fallback" aria-hidden="true"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="22" height="22"'))

    // Source, deleted, and non-LDraw versions must not appear as target radio candidates
    assert.equal(modalHtml.includes('value="ver-3"'), false)
    assert.equal(modalHtml.includes('value="ver-del"'), false)
    assert.equal(modalHtml.includes('value="ver-step"'), false)
    assert.equal(modalHtml.includes('Deleted model'), false)
    assert.equal(modalHtml.includes('STEP enclosure'), false)

    // Preselects direct base partner (ver-2) and marks only direct base relationship with "Base model"
    assert.ok(modalHtml.includes('value="ver-2" checked=""'))
    assert.ok(modalHtml.includes('value="ver-1"'))
    assert.equal((modalHtml.match(/class="merge-modal-target-option is-selected"/g) || []).length, 1)
    assert.equal((modalHtml.match(/class="merge-modal-target-relation">Base model<\/span>/g) || []).length, 1)
    assert.ok(modalHtml.includes('>Cancel<'))
    assert.ok(modalHtml.includes('>Start Merge<'))
    assert.equal(/<button type="submit"[^>]*disabled=""/.test(modalHtml), false)
    assert.equal(/\bbuild(s)?\b/i.test(modalHtml), false)

    // Custom confirmLabel + renderThumb + child base-partner badge when starting from root (ver-1)
    const customHtml = renderModal({
        versions: [
            makeVersion('ver-1', 0, 1, 0, 1700000000000, [], 'Initial base chassis'),
            makeVersion('ver-2', 0, 2, 0, 1700003600000, ['ver-1'], 'Child branch')
        ],
        sourceVersion: makeVersion('ver-1', 0, 1, 0, 1700000000000, [], 'Initial base chassis'),
        confirmLabel: 'Open Merge',
        renderThumb: version => React.createElement('span', { className: 'custom-merge-thumb' }, version.versionId)
    })
    assert.ok(customHtml.includes('class="custom-merge-thumb">ver-1</span>'))
    assert.ok(customHtml.includes('class="custom-merge-thumb">ver-2</span>'))
    assert.equal(customHtml.includes('merge-modal-thumb-fallback'), false)
    assert.ok(customHtml.includes('>Base model<'))
    assert.ok(customHtml.includes('>Open Merge<'))

    // Non-mergeable sourceVersion falls back to first mergeable version (ver-3)
    const fallbackSourceHtml = renderModal({
        versions: allVersions,
        sourceVersion: stepVersion
    })
    assert.ok(fallbackSourceHtml.includes('Long range battery bay'))
    assert.equal(fallbackSourceHtml.includes('value="ver-3"'), false)
    assert.ok(fallbackSourceHtml.includes('value="ver-2" checked=""'))

    // Single mergeable version -> shows empty target hint & disables submit
    const singleMergeableHtml = renderModal({
        versions: [baseVersions[1], stepVersion],
        sourceVersion: baseVersions[1]
    })
    assert.ok(singleMergeableHtml.includes('No compatible brick models are available to merge with this model.'))
    assert.equal(singleMergeableHtml.includes('role="radiogroup"'), false)
    assert.ok(/<button type="submit"[^>]*disabled=""/.test(singleMergeableHtml))

    // Zero mergeable versions -> shows both empty hints & disables submit
    const noneMergeableHtml = renderModal({
        versions: [stepVersion],
        sourceVersion: undefined
    })
    assert.ok(noneMergeableHtml.includes('No brick model created with the 3D editor is selected.'))
    assert.ok(noneMergeableHtml.includes('No compatible brick models are available to merge with this model.'))
    assert.ok(/<button type="submit"[^>]*disabled=""/.test(noneMergeableHtml))
})

test('ProductVersionPane single variant collage preview: uses uniform div.model for single and multi-variant versions without multi-tile collage markup', () => {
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
    assert.ok(fallbackHtml.includes('class="model" data-variant-count="3"'))
    assert.equal(fallbackHtml.includes('has-variant-collage'), false)
    assert.equal(fallbackHtml.includes('version-variant-collage'), false)
    assert.equal(fallbackHtml.includes('version-variant-collage-tile'), false)
    assert.equal(fallbackHtml.includes('version-variant-collage-label'), false)
    assert.ok(fallbackHtml.includes('/thumb/ver-3.png'))
    assert.ok(fallbackHtml.includes('/thumb/ver-2.png'))
    assert.ok(fallbackHtml.includes('/thumb/ver-1.png'))

    const collageInvocations: Array<{ versionId: string; variants: string[] }> = []
    const previewInvocations: string[] = []
    const renderedHtml = renderPane({
        uvrSummaries,
        renderPreview: v => {
            previewInvocations.push(v.versionId)
            return React.createElement('img', { className: 'image', src: `/thumb/${v.versionId}.png`, alt: v.versionId })
        },
        renderVariantCollagePreview: (version, variantNames) => {
            collageInvocations.push({ versionId: version.versionId, variants: variantNames })
            return React.createElement('em', null, React.createElement('img', {
                className: 'image',
                'data-variant-collage-preview': 'true',
                src: `data:image/png;base64,${version.versionId}-collage`,
                alt: variantNames.join(', ')
            }))
        }
    })

    assert.deepEqual(collageInvocations, [
        { versionId: 'ver-3', variants: ['ultralight', 'freestyle', 'long-range'] }
    ])
    assert.deepEqual(previewInvocations, ['ver-2', 'ver-1'])
    assert.equal((renderedHtml.match(/data-variant-collage-preview="true"/g) || []).length, 1)
    assert.ok(renderedHtml.includes('src="data:image/png;base64,ver-3-collage"'))
    assert.equal(renderedHtml.includes('has-variant-collage'), false)
    assert.equal(renderedHtml.includes('version-variant-collage-tile'), false)

    for (const count of [2, 3, 6, 12]) {
        const names = Array.from({ length: count }, (_, idx) => `variant-${idx + 1}`)
        const multiHtml = renderPane({
            uvrSummaries: {
                'ver-3': { isUvr: true, variantNames: names }
            },
            renderVariantCollagePreview: (version, variantNames) =>
                React.createElement('em', null, React.createElement('img', {
                    className: 'image',
                    'data-variant-collage-preview': 'true',
                    src: `data:image/png;base64,${version.versionId}-${variantNames.length}`,
                    alt: `${variantNames.length} variants`
                }))
        })
        assert.ok(multiHtml.includes(`class="model" data-variant-count="${count}"`))
        assert.equal(multiHtml.includes('version-variant-collage'), false)
        assert.equal(multiHtml.includes('has-variant-collage'), false)
        assert.equal((multiHtml.match(/data-variant-collage-preview="true"/g) || []).length, 1)
    }

    assert.equal(/\bbuild(s)?\b/i.test(renderedHtml), false)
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

test('variantCollageLayout compact preview projection & metrics: projects 3 and 6 variant boxes into non-overlapping 480x480 pills', () => {
    const m2 = getCompactVariantLabelMetrics(2, 480)
    const m3 = getCompactVariantLabelMetrics(3, 480)
    const m4 = getCompactVariantLabelMetrics(4, 480)
    const m6 = getCompactVariantLabelMetrics(6, 480)
    const m8 = getCompactVariantLabelMetrics(8, 480)
    const m12 = getCompactVariantLabelMetrics(12, 480)
    assert.equal(m2.fontSize, 34)
    assert.equal(m3.fontSize, 30)
    assert.equal(m4.fontSize, 28)
    assert.equal(m6.fontSize, 25)
    assert.equal(m8.fontSize, 22)
    assert.equal(m12.fontSize, 18)
    assert.ok(m2.pillHeight > m3.pillHeight && m3.pillHeight > m4.pillHeight && m4.pillHeight > m6.pillHeight && m6.pillHeight > m8.pillHeight && m8.pillHeight > m12.pillHeight)

    for (const count of [3, 6]) {
        const collageGroup = new Group()
        const inputs = Array.from({ length: count }, (_, idx) => {
            const g = new Group()
            g.add(new Mesh(new BoxGeometry(90 + idx * 8, 35 + idx * 4, 85 + idx * 6), new MeshBasicMaterial()))
            collageGroup.add(g)
            return {
                id: `var-${idx + 1}`,
                name: `variant-${idx + 1}`,
                displayName: `Variant ${idx + 1}`,
                group: g
            }
        })
        const layout = arrangeVariantCollageGroups(inputs)
        collageGroup.userData[VARIANT_COLLAGE_GROUP_FLAG] = true
        collageGroup.userData['variantLayout'] = layout.placed
        collageGroup.updateMatrixWorld(true)

        const boundsList = getVariantCollageBoxBounds(collageGroup)
        const placement = computeCollageCameraPlacement(layout.totalBounds, 1, 45)
        const cam = new PerspectiveCamera(45, 1, placement.near, placement.far)
        cam.position.set(...placement.position)
        cam.lookAt(...placement.target)
        cam.updateMatrixWorld(true)

        const projected = projectVariantBoxAnchors(boundsList, collageGroup.matrixWorld, cam, 480, 480)
        assert.equal(projected.length, count)
        for (const item of projected) {
            assert.ok(item.anchorX > 0 && item.anchorX < 480)
            assert.ok(item.anchorY > 0 && item.anchorY < 480)
        }

        const metrics = getCompactVariantLabelMetrics(count, 480)
        const resolved = resolveVariantLabelPositions(
            projected.map(item => ({
                index: item.index,
                anchorX: item.anchorX,
                anchorY: item.anchorY,
                width: metrics.maxPillWidth,
                height: metrics.pillHeight
            })),
            480,
            480,
            {
                gapAboveAnchor: metrics.gapAboveAnchor,
                gapX: metrics.gapX,
                gapY: metrics.gapY,
                edgePadding: metrics.edgePadding
            }
        )
        assert.equal(resolved.length, count)
        for (const r of resolved) {
            assert.ok(r.left >= 0 && r.right <= 480)
            assert.ok(r.top >= 0 && r.bottom <= 480)
        }
        for (let i = 0; i < resolved.length; i++) {
            for (let j = i + 1; j < resolved.length; j++) {
                const a = resolved[i]
                const b = resolved[j]
                const overlapX = a.left < b.right && a.right > b.left
                const overlapY = a.top < b.bottom && a.bottom > b.top
                assert.equal(overlapX && overlapY, false)
            }
        }
    }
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

test('VersionTree uniform preview CSS & modular toolbar/stage CSS: enforces fixed compact square preview dimensions, controlled graph rules & shared toolbar layout', () => {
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
    const modalCss = resolveStyle(path.join('components', 'modal.css'))
    const toolbarCss = resolveStyle(path.join('components', 'toolbar.css'))
    const liveModelStageCss = resolveStyle(path.join('widgets', 'LiveModelStage.css'))
    const fileViewCss = resolveStyle(path.join('widgets', 'FileView3D.css'))

    // Multi-tile collage CSS & obsolete tree merge-pick CSS rules are completely removed
    assert.equal(treeCss.includes('version-variant-collage'), false)
    assert.equal(treeCss.includes('has-variant-collage'), false)
    assert.equal(treeCss.includes('.merge-picked'), false)
    assert.equal(treeCss.includes('.merge-disabled'), false)
    assert.equal(treeCss.includes('.pick-1'), false)
    assert.equal(treeCss.includes('.pick-2'), false)
    assert.equal(treeCss.includes('.version-merge-unavailable'), false)

    // Obsolete stage toolbar, variant overlay, graph-open & tree merge-pick rules removed from ProductVersion.css
    assert.equal(productVersionCss.includes('.version-mode-banner.mode-merge'), false)
    assert.equal(productVersionCss.includes('.version-mode-start-btn'), false)
    assert.equal(productVersionCss.includes('.version-stage-toolbar'), false)

    // Model Picker & Merge Target Selection Modal CSS rules & 44px touch targets in modal.css
    assert.ok(modalCss.includes('.model-picker-source-card'))
    assert.ok(modalCss.includes('.model-picker-search'))
    assert.ok(modalCss.includes('.model-picker-target-list'))
    assert.ok(modalCss.includes('.model-picker-target-option'))
    assert.ok(modalCss.includes('.model-picker-target-option.is-selected'))
    assert.ok(modalCss.includes('.model-picker-target-radio'))
    assert.ok(modalCss.includes('.model-picker-thumb-fallback'))
    assert.ok(
        /\.model-picker-thumb,\s*\.model-picker-thumb-fallback,\s*\.merge-modal-thumb,\s*\.merge-modal-thumb-fallback\s*\{[^}]*width:\s*3\.5rem;[^}]*height:\s*3\.5rem;[^}]*object-fit:\s*contain;/s.test(
            modalCss
        )
    )
    assert.ok(
        /\.model-picker-card-body,\s*\.merge-modal-card-body\s*\{[^}]*gap:\s*var\(--space-sm\);/s.test(
            modalCss
        )
    )
    assert.ok(
        /\.model-picker-target-desc,\s*\.merge-modal-target-desc\s*\{[^}]*line-height:\s*1\.5rem;/s.test(
            modalCss
        )
    )
    assert.ok(modalCss.includes('.model-picker-target-badge'))
    assert.ok(modalCss.includes('.model-picker-version-badge'))
    assert.ok(modalCss.includes('.model-picker-target-relation'))
    assert.ok(modalCss.includes('.model-picker-target-notice'))
    assert.ok(modalCss.includes('.merge-modal-source-card'))
    assert.ok(modalCss.includes('.merge-modal-target-list'))
    assert.ok(modalCss.includes('.merge-modal-target-option'))
    assert.ok(modalCss.includes('.merge-modal-target-option.is-selected'))
    assert.ok(modalCss.includes('.merge-modal-target-radio'))
    assert.ok(modalCss.includes('.merge-modal-thumb-fallback'))
    assert.ok(modalCss.includes('.merge-modal-target-badge'))
    assert.ok(modalCss.includes('.merge-modal-version-badge'))
    assert.ok(
        /\.app-modal\s+span\.badge\.model-picker-target-badge,\s*\.app-modal\s+span\.badge\.model-picker-version-badge,\s*\.app-modal\s+span\.badge\.merge-modal-target-badge,\s*\.app-modal\s+span\.badge\.merge-modal-version-badge\s*\{[^}]*display:\s*inline-flex;[^}]*margin:\s*0;[^}]*padding:\s*0 var\(--space-sm\);[^}]*height:\s*1\.5rem;[^}]*line-height:\s*1;[^}]*color:\s*var\(--ink-on-accent\);[^}]*text-shadow:\s*0 1px 1px var\(--backdrop-scrim\);/s.test(
            modalCss
        )
    )
    assert.ok(modalCss.includes('.merge-modal-target-relation'))
    assert.ok(/max-width:\s*1023px[^@]*\.model-picker-target-option[^}]*min-height:\s*44px;/s.test(modalCss))
    assert.ok(/max-width:\s*1023px[^@]*\.merge-modal-target-option[^}]*min-height:\s*44px;/s.test(modalCss))
    assert.equal(productVersionCss.includes('.version-stage-badge'), false)
    assert.equal(productVersionCss.includes('.version-stage-actions'), false)
    assert.equal(productVersionCss.includes('.version-action-btn'), false)
    assert.equal(productVersionCss.includes('.version-stage-canvas'), false)
    assert.equal(productVersionCss.includes('.version-split-stage.graph-open'), false)
    assert.equal(productVersionCss.includes('.variant-overlay-'), false)
    assert.equal(productVersionCss.includes('.variant-preset-pill'), false)
    assert.equal(productVersionCss.includes('.variant-group-card'), false)
    assert.ok(/main\.view\.product-version\s+\.version-split-stage\s*\{[^}]*right:\s*0;/s.test(productVersionCss))

    // Shared toolbar & LiveModelStage & FileView3D controlled graph CSS rules
    assert.ok(/\.app-toolbar\s*\{[^}]*display:\s*flex;[^}]*padding-top:\s*var\(--space-sm\);[^}]*padding-right:\s*var\(--space-lg\);/s.test(toolbarCss))
    assert.ok(/\.app-toolbar-menu\s*\{[^}]*height:\s*auto;[^}]*overflow:\s*hidden;/s.test(toolbarCss))
    assert.ok(/\.app-toolbar-menu-items\s*\{[^}]*overflow-y:\s*auto;[^}]*overflow-x:\s*hidden;[^}]*scrollbar-width:\s*none;/s.test(toolbarCss))
    assert.ok(/\.app-toolbar-menu-items::-webkit-scrollbar\s*\{[^}]*display:\s*none;/s.test(toolbarCss))
    assert.ok(toolbarCss.includes('.app-toolbar-menu-scroll-up'))
    assert.ok(toolbarCss.includes('.app-toolbar-menu-scroll-down'))
    assert.ok(/\.app-toolbar-menu\.align-right\s*\{[^}]*right:\s*0;/s.test(toolbarCss))
    assert.ok(/max-width:\s*1023px[^@]*\.app-toolbar-btn,[^}]*min-height:\s*44px;/s.test(toolbarCss))
    assert.ok(/max-height:\s*500px\)\s*and\s*\(orientation:\s*landscape\)[^@]*\.app-toolbar-btn,[^}]*min-height:\s*44px;/s.test(toolbarCss))

    assert.ok(/div\.widget\.live_model_stage\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*column;/s.test(liveModelStageCss))
    assert.ok(/div\.widget\.live_model_stage\s*>\s*div\.live-model-stage-canvas\s*\{[^}]*flex:\s*1 1 auto;[^}]*overflow:\s*hidden;/s.test(liveModelStageCss))

    assert.ok(/div\.widget\.file_view_3d\.graph-controlled\.graph-closed\s*>\s*aside\.file-view-graph-sidebar\s*\{[^}]*display:\s*none;/s.test(fileViewCss))
    assert.ok(/div\.widget\.file_view_3d\.graph-controlled\.graph-open\s*>\s*aside\.file-view-graph-sidebar\s*\{[^}]*z-index:\s*2;/s.test(fileViewCss))
    assert.ok(/min-width:\s*100\.0625em[^@]*div\.widget\.file_view_3d\.graph-controlled\.graph-open\s*>\s*aside\.file-view-graph-sidebar\s*\{[^}]*background-color:\s*var\(--surface-card\);[^}]*box-shadow:\s*none;/s.test(fileViewCss))
    assert.ok(/min-width:\s*100\.0625em[^@]*div\.widget\.file_view_3d\.graph-controlled\.graph-open\s*>\s*div\.widget\.model_view_3d\s*\{[^}]*right:\s*20em;/s.test(fileViewCss))
    assert.ok(/min-width:\s*100\.0625em[^@]*div\.widget\.file_view_3d\.graph-controlled\.graph-open\s*>\s*div\.progress_bar\s*\{[^}]*right:\s*calc\(20em \+ var\(--space-lg\)\);/s.test(fileViewCss))
    assert.ok(/div\.widget\.file_view_3d\.graph-expanded\s*>\s*aside\.file-view-graph-sidebar\s*\{[^}]*width:\s*clamp\(24rem,\s*36vw,\s*36rem\);/s.test(fileViewCss))
    assert.ok(/min-width:\s*100\.0625em[^@]*div\.widget\.file_view_3d\.graph-controlled\.graph-open\.graph-expanded\s*>\s*aside\.file-view-graph-sidebar\s*\{[^}]*width:\s*clamp\(24rem,\s*36vw,\s*36rem\);/s.test(fileViewCss))
    assert.ok(/min-width:\s*100\.0625em[^@]*div\.widget\.file_view_3d\.graph-controlled\.graph-open\.graph-expanded\s*>\s*div\.widget\.model_view_3d\s*\{[^}]*right:\s*clamp\(24rem,\s*36vw,\s*36rem\);/s.test(fileViewCss))
    assert.ok(/max-width:\s*1023px[^@]*div\.widget\.file_view_3d\.graph-expanded\s*>\s*aside\.file-view-graph-sidebar/s.test(fileViewCss))
    assert.ok(/max-width:\s*1023px[^@]*div\.widget\.file_view_3d\s*>\s*button\.file-view-graph-toggle\s*\{[^}]*min-width:\s*44px;\s*min-height:\s*44px;/s.test(fileViewCss))

    // Uniform fixed compact square preview box across all 4 breakpoints + object-fit: contain
    assert.ok(/div\.widget\.version_tree\s*>\s*div\.version\s*>\s*div\.model\s*\{[^}]*width:\s*7\.5rem;\s*height:\s*7\.5rem;\s*min-width:\s*7\.5rem;\s*min-height:\s*7\.5rem;\s*max-width:\s*7\.5rem;\s*max-height:\s*7\.5rem;/s.test(treeCss))
    assert.ok(/div\.widget\.version_tree\s*>\s*div\.version\s*>\s*div\.model\s*>\s*em\s*\{[^}]*display:\s*flex;[^}]*width:\s*100%;\s*height:\s*100%;/s.test(treeCss))
    assert.ok(/div\.widget\.version_tree\s*>\s*div\.version\s*>\s*div\.model\s*>\s*em\s*>\s*img\.image\s*\{[^}]*width:\s*100%;\s*height:\s*100%;[^}]*object-fit:\s*contain;/s.test(treeCss))
    assert.ok(/max-width:\s*1023px[^@]*div\.widget\.version_tree\s*>\s*div\.version\s*>\s*div\.model\s*\{[^}]*width:\s*6\.5rem;\s*height:\s*6\.5rem;\s*min-width:\s*6\.5rem;\s*min-height:\s*6\.5rem;\s*max-width:\s*6\.5rem;\s*max-height:\s*6\.5rem;/s.test(treeCss))
    assert.ok(/max-width:\s*639px[^@]*div\.widget\.version_tree\s*>\s*div\.version\s*>\s*div\.model\s*\{[^}]*width:\s*5\.5rem;\s*height:\s*5\.5rem;\s*min-width:\s*5\.5rem;\s*min-height:\s*5\.5rem;\s*max-width:\s*5\.5rem;\s*max-height:\s*5\.5rem;/s.test(treeCss))
    assert.ok(/max-height:\s*500px\)\s*and\s*\(orientation:\s*landscape\)[^@]*div\.widget\.version_tree\s*>\s*div\.version\s*>\s*div\.model\s*\{[^}]*grid-column:\s*2;\s*grid-row:\s*2;[^}]*width:\s*5rem;\s*height:\s*5rem;\s*min-width:\s*5rem;\s*min-height:\s*5rem;\s*max-width:\s*5rem;\s*max-height:\s*5rem;/s.test(treeCss))

    assert.ok(/div\.widget\.model_view_3d\s*\{[^}]*position:\s*relative;/s.test(modelViewCss))
    assert.ok(/\.model-variant-labels\s*\{[^}]*position:\s*absolute;[^}]*inset:\s*0;[^}]*pointer-events:\s*none;/s.test(modelViewCss))
    assert.ok(/\.model-variant-label\s*\{[^}]*position:\s*absolute;[^}]*border-radius:\s*var\(--radius-pill\);[^}]*visibility:\s*hidden;[^}]*pointer-events:\s*none;/s.test(modelViewCss))
    assert.ok(/\.model-variant-labels\.compact\s*>\s*span\.model-variant-label\s*\{[^}]*line-height:\s*1\.25;/s.test(modelViewCss))
    assert.ok(/\.model-variant-labels\.compare-b\s*>\s*span\.model-variant-label\s*\{[^}]*color:\s*#14532d;/s.test(modelViewCss))
})

test('ProductVersion source contracts: disables Model Tree in ProductVersion, removes VariantOverlayPanel & versionExtraActions, and integrates Dual-Model-Tree in Compare and ModelTreeDiff in Merge', () => {
    const resolveFrontendRoot = (): string => {
        const candidates = [
            path.resolve(__dirname, '..', '..', '..'),
            path.resolve(__dirname, '..')
        ]
        for (const candidate of candidates) {
            if (fs.existsSync(path.join(candidate, 'src', 'scripts', 'components', 'views', 'ProductVersion.tsx'))) {
                return candidate
            }
        }
        throw new Error(`Could not locate frontend root from ${__dirname}`)
    }

    const frontendRoot = resolveFrontendRoot()
    const readScript = (...segments: string[]) => fs.readFileSync(
        path.join(frontendRoot, 'src', 'scripts', ...segments),
        'utf8'
    )

    const productVersionSrc = readScript('components', 'views', 'ProductVersion.tsx')
    assert.ok(productVersionSrc.includes('hideGraph={true}'))
    assert.ok(productVersionSrc.includes('variantCollage={true}'))
    assert.ok(productVersionSrc.includes('ProductVersionCompareModal'))
    assert.ok(productVersionSrc.includes('pickCompareSourceVersion'))
    assert.ok(productVersionSrc.includes('compareModalOpen'))
    assert.ok(productVersionSrc.includes('compareSourceVersion'))
    assert.ok(productVersionSrc.includes('handleToggleCompare'))
    assert.ok(productVersionSrc.includes('handleConfirmCompareTarget'))
    assert.ok(productVersionSrc.includes('/products/${productId}/versions/${source.versionId}+${target.versionId}/compare'))
    assert.ok(productVersionSrc.includes('ProductVersionMergeModal'))
    assert.ok(productVersionSrc.includes('pickMergeSourceVersion'))
    assert.ok(productVersionSrc.includes('mergeModalOpen'))
    assert.ok(productVersionSrc.includes('mergeSourceVersion'))
    assert.ok(productVersionSrc.includes('handleToggleMerge'))
    assert.ok(productVersionSrc.includes('handleConfirmMergeTarget'))
    assert.ok(productVersionSrc.includes('/products/${productId}/versions/${source.versionId}+${target.versionId}/merge'))

    const modelPickerSrc = readScript('components', 'views', 'ModelPickerModal.tsx')
    const mergeModalSrc = readScript('components', 'views', 'ProductVersionMergeModal.tsx')
    const compareModalSrc = readScript('components', 'views', 'ProductVersionCompareModal.tsx')
    assert.ok(mergeModalSrc.includes('<ModelPickerModal'))
    assert.ok(compareModalSrc.includes('<ModelPickerModal'))
    assert.equal(modelPickerSrc.includes('app-mono-icon'), false)
    assert.equal(mergeModalSrc.includes('app-mono-icon'), false)
    assert.equal(compareModalSrc.includes('app-mono-icon'), false)
    assert.equal(productVersionSrc.includes('merge-pick'), false)
    assert.equal(productVersionSrc.includes('mergeIds'), false)
    assert.equal(productVersionSrc.includes('onStartMerge'), false)
    assert.equal(productVersionSrc.includes('isMobilePortraitViewport'), false)
    assert.equal(productVersionSrc.includes('VariantOverlayPanel'), false)
    assert.equal(productVersionSrc.includes('VersionExtraActionContext'), false)
    assert.equal(productVersionSrc.includes('versionExtraActions'), false)
    assert.equal(productVersionSrc.includes('graphOpen'), false)
    assert.equal(productVersionSrc.includes('graph-open'), false)
    assert.equal(productVersionSrc.includes('onToggleVariants'), false)
    assert.equal(productVersionSrc.includes('onToggleGraph'), false)

    const productVersionContentSrc = readScript('components', 'views', 'ProductVersionContent.tsx')
    assert.ok(productVersionContentSrc.includes("export type VersionTreeSelectionMode = 'single' | 'compare'"))
    assert.equal(productVersionContentSrc.includes('mergeIds'), false)
    assert.equal(productVersionContentSrc.includes('onStartMerge'), false)
    assert.equal(productVersionContentSrc.includes('mergeSelectedVersions'), false)
    assert.equal(productVersionContentSrc.includes('mode-merge'), false)
    assert.equal(productVersionContentSrc.includes('version-mode-start-btn'), false)
    assert.equal(productVersionContentSrc.includes('merge-picked'), false)
    assert.equal(productVersionContentSrc.includes('merge-disabled'), false)
    assert.equal(productVersionContentSrc.includes('Not mergeable'), false)
    assert.equal(productVersionContentSrc.includes('pick-1'), false)
    assert.equal(productVersionContentSrc.includes('pick-2'), false)

    assert.equal(
        fs.existsSync(path.join(frontendRoot, 'src', 'scripts', 'components', 'views', 'VariantOverlayPanel.tsx')),
        false
    )
    assert.equal(
        fs.existsSync(path.join(frontendRoot, 'src', 'scripts', 'components', 'views', 'ProductVersionVariant.tsx')),
        false
    )
    assert.equal(
        fs.existsSync(path.join(frontendRoot, 'src', 'styles', 'views', 'ProductVersionVariant.css')),
        false
    )
    assert.equal(
        fs.existsSync(path.join(frontendRoot, 'src', 'scripts', 'hooks', 'useVariantStudio.ts')),
        false
    )

    const productRouterSrc = readScript('components', 'routers', 'Product.tsx')
    assert.ok(productRouterSrc.includes('path="/products/:productId/versions/:versionId/variants"'))
    assert.ok(productRouterSrc.includes("params.set('tab', 'tree')"))
    assert.ok(productRouterSrc.includes('pathname: `/products/${match.params[\'productId\']}/versions/${match.params[\'versionId\']}/editor`'))
    assert.ok(productRouterSrc.includes('component={ProductVersionEditorWithUvr}'))

    const uvrVersionSlotsSrc = readScript('components', 'uvr', 'UvrVersionSlots.tsx')
    assert.equal(uvrVersionSlotsSrc.includes('versionExtraActions'), false)
    assert.equal(uvrVersionSlotsSrc.includes('VariantsIcon'), false)
    assert.ok(uvrVersionSlotsSrc.includes('uvrSummaries={summaries}'))

    const compareSrc = readScript('components', 'views', 'ProductVersionCompare.tsx')
    assert.equal(compareSrc.includes('renderModelGraph'), false)
    assert.equal(compareSrc.includes('ModelGraph'), false)

    const compareContentSrc = readScript('components', 'views', 'ProductVersionCompareContent.tsx')
    assert.ok(compareContentSrc.includes('CompareModelTreeHeader'))
    assert.ok(compareContentSrc.includes('CompareModelTreeBody'))
    assert.equal(compareContentSrc.includes('CompareSyncToggle'), false)
    assert.equal(/<ModelTreeDiff[\s>/]/.test(compareContentSrc), false)
    assert.equal(compareContentSrc.includes('compare-detail-card'), false)
    assert.equal(compareContentSrc.includes('activeDetailTab'), false)
    assert.equal(compareContentSrc.includes('Parts / Meshes'), false)

    const mergeContentSrc = readScript('components', 'views', 'ProductVersionMergeContent.tsx')
    assert.ok(mergeContentSrc.includes('CompareModelTreeHeader'))
    assert.ok(mergeContentSrc.includes('CompareModelTreeBody'))
    assert.ok(mergeContentSrc.includes('rowDecorator={partsRowDecorator}'))
    assert.equal(mergeContentSrc.includes('merge-inspector-card'), false)

    const productView3DSrc = readScript('components', 'widgets', 'ProductView3D.tsx')
    assert.ok(productView3DSrc.includes('hideGraph?: boolean'))
    assert.ok(productView3DSrc.includes('hideGraph={props.hideGraph}'))
    assert.ok(productView3DSrc.includes('onGraphOpenChange={props.hideGraph ? undefined : handleGraphOpenChange}'))

    const fileView3DSrc = readScript('components', 'widgets', 'FileView3D.tsx')
    assert.ok(fileView3DSrc.includes('<SignatureSidebar'))
    assert.ok(fileView3DSrc.includes("className='file-view-graph-sidebar'"))
    assert.ok(fileView3DSrc.includes("className='file-view-graph-toggle'"))
    assert.ok(fileView3DSrc.includes('aria-expanded={effectiveGraphOpen}'))
    assert.equal(fileView3DSrc.includes('<a onClick={handleToggleGraph}>'), false)
})

test('ProductVersionPane optional stage sidebar toggle & ProductVersion BorderLayout + SignatureSidebar + CSS contracts', () => {
    const versions = [
        makeVersion('ver-2', 0, 2, 0, 2000, ['ver-1'], 'Added bracket'),
        makeVersion('ver-1', 0, 1, 0, 1000, [], 'Base chassis')
    ]

    const paneClosedHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(
            StaticRouter,
            { location: '/products/prod-1/versions' },
            React.createElement(ProductVersionPane, {
                productId: 'prod-1',
                versions,
                hasUser: true,
                canAuthor: true,
                contextVersionId: 'ver-2',
                renderAuthor: () => React.createElement('span', null, 'Alice'),
                renderPreview: () => React.createElement('span', null, 'Preview'),
                onSelectVersion: () => {},
                isStageSidebarOpen: false,
                onToggleStageSidebar: () => {}
            })
        )
    )
    assert.ok(paneClosedHtml.includes('class="version-list-pane product-split-center"'))
    assert.ok(paneClosedHtml.includes('aria-label="Toggle 3D Model sidebar"'))
    assert.ok(paneClosedHtml.includes('aria-expanded="false"'))
    assert.ok(paneClosedHtml.includes('>3D Model<'))
    assert.equal(paneClosedHtml.includes('selected-compare'), false)

    const paneOpenHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(
            StaticRouter,
            { location: '/products/prod-1/versions' },
            React.createElement(ProductVersionPane, {
                productId: 'prod-1',
                versions,
                hasUser: true,
                canAuthor: true,
                contextVersionId: 'ver-2',
                renderAuthor: () => React.createElement('span', null, 'Alice'),
                renderPreview: () => React.createElement('span', null, 'Preview'),
                onSelectVersion: () => {},
                isStageSidebarOpen: true,
                onToggleStageSidebar: () => {}
            })
        )
    )
    assert.ok(paneOpenHtml.includes('aria-expanded="true"'))
    assert.ok(paneOpenHtml.includes('selected-compare'))

    assert.equal(isFullscreenWorkbenchPath('/products/prod-1/versions'), false)

    const resolveFrontendRoot = (): string => {
        const candidates = [
            path.resolve(__dirname, '..', '..', '..'),
            path.resolve(__dirname, '..')
        ]
        for (const candidate of candidates) {
            if (fs.existsSync(path.join(candidate, 'src', 'styles', 'elements', 'main.css'))) {
                return candidate
            }
        }
        throw new Error(`Could not locate frontend root from ${__dirname}`)
    }

    const frontendRoot = resolveFrontendRoot()
    const productVersionSrc = fs.readFileSync(path.join(frontendRoot, 'src', 'scripts', 'components', 'views', 'ProductVersion.tsx'), 'utf8')
    const productVersionContentSrc = fs.readFileSync(path.join(frontendRoot, 'src', 'scripts', 'components', 'views', 'ProductVersionContent.tsx'), 'utf8')
    const toolbarSrc = fs.readFileSync(path.join(frontendRoot, 'src', 'scripts', 'components', 'toolbar', 'Toolbar.tsx'), 'utf8')
    const mainCss = fs.readFileSync(path.join(frontendRoot, 'src', 'styles', 'elements', 'main.css'), 'utf8')
    const signatureSidebarCss = fs.readFileSync(path.join(frontendRoot, 'src', 'styles', 'components', 'signature-sidebar.css'), 'utf8')
    const productVersionCss = fs.readFileSync(path.join(frontendRoot, 'src', 'styles', 'views', 'ProductVersion.css'), 'utf8')

    for (const token of [
        'useCompactLayout()',
        '<BorderLayout',
        'product-version product-split-view persistent-split',
        'is-sidebar-expanded',
        '<SignatureSidebar',
        "side='right'",
        "mode='docked'",
        'keepMounted={true}',
        'bodyScrollable={false}',
        "ariaLabel='3D Model sidebar'",
        "title='3D Model'",
        'expanded={isStageSidebarExpanded}',
        'onExpandToggle={() => setIsStageSidebarExpanded(prev => !prev)}',
        "expandButtonClassName='product-sidebar-expand-btn'",
        'rightExpanded={isStageSidebarExpanded}',
        'handleSetStageSidebarOpen',
        'handleToggleStageSidebar',
        "idPrefix='models-rail'",
        "className='workbench-landscape-rail'",
        'onToggleStageSidebar={handleToggleStageSidebar}'
    ]) {
        assert.ok(productVersionSrc.includes(token), `ProductVersion.tsx must include ${token}`)
    }

    assert.ok(productVersionContentSrc.includes('isStageSidebarOpen?: boolean'))
    assert.ok(productVersionContentSrc.includes('onToggleStageSidebar?: () => void'))
    assert.ok(productVersionContentSrc.includes("className='version-list-pane product-split-center'"))

    assert.ok(mainCss.includes('main.view.border-layout.product-split-view'))
    assert.ok(mainCss.includes('main.view.border-layout.product-split-view.is-sidebar-expanded > .border-layout-middle > aside.border-layout-right.open'))
    assert.ok(mainCss.includes('main.view.border-layout.product-split-view .sig-sidebar .widget.overview_stage'))
    assert.ok(signatureSidebarCss.includes('.sig-sidebar-expand-btn'))
    assert.ok(signatureSidebarCss.includes('.sig-sidebar-expand-btn.is-active'))
    assert.ok(productVersionCss.includes('main.view.product-version div.version-list-pane'))
    assert.ok(productVersionCss.includes('main.view.border-layout.product-version.persistent-split > nav.workbench-landscape-rail'))
    assert.equal(productVersionCss.includes('.sidebar.persistent-split > div.version-stage-pane'), false)
    assert.ok(toolbarSrc.includes("'.version-stage-pane'"))
    assert.ok(toolbarSrc.includes("'.widget.live_model_stage'"))
    assert.ok(toolbarSrc.includes("'.sig-sidebar-body'"))
    assert.ok(toolbarSrc.includes('app-toolbar-menu-scroll-up'))
    assert.ok(toolbarSrc.includes('app-toolbar-menu-scroll-down'))
})

test('compareHelpers: resolves source, all-format candidates, default predecessor/successor/newest target, relation labels & type notices', () => {
    const v1 = makeVersion('ver-1', 0, 1, 0, 1700000000000, [], 'Base chassis')
    const v2 = makeVersion('ver-2', 0, 2, 0, 1700003600000, ['ver-1'], 'Added camera mount')
    const v3 = makeVersion('ver-3', 0, 3, 0, 1700007200000, ['ver-2'], 'Battery bay')
    const vStep = makeVersion('ver-step', 1, 0, 0, 1700010800000, [], 'STEP enclosure', 'stp', null)
    const vGlb = makeVersion('ver-glb', 1, 1, 0, 1700014400000, ['ver-step'], 'GLB preview', 'glb', null)
    const vLdr = makeVersion('ver-ldr', 0, 4, 0, 1700018000000, ['ver-3'], 'Imported LDR', 'ldr', null)
    const vDeleted: VersionRead = {
        ...makeVersion('ver-del', 2, 0, 0, 1700021600000, [], 'Deleted model', 'stl', null),
        deleted: 1700022000000
    }
    const ordered = [vLdr, vGlb, vStep, v3, v2, v1, vDeleted]

    assert.equal(pickCompareSourceVersion(vStep, ordered)?.versionId, 'ver-step')
    assert.equal(pickCompareSourceVersion(vDeleted, ordered)?.versionId, 'ver-ldr')
    assert.equal(pickCompareSourceVersion(undefined, [vDeleted]), undefined)

    const candidatesForV2 = getCompareTargetCandidates(v2, ordered)
    assert.deepEqual(
        candidatesForV2.map(c => c.versionId),
        ['ver-ldr', 'ver-glb', 'ver-step', 'ver-3', 'ver-1']
    )
    assert.deepEqual(getCompareTargetCandidates(undefined, ordered), [])

    // Default target: predecessor first, then successor, then newest candidate
    assert.equal(pickDefaultCompareTarget(v2, candidatesForV2)?.versionId, 'ver-1')
    assert.equal(pickDefaultCompareTarget(vStep, getCompareTargetCandidates(vStep, ordered))?.versionId, 'ver-glb')
    const standalone = makeVersion('ver-solo', 3, 0, 0, 1700025000000, [], 'Standalone', 'FCStd', null)
    assert.equal(
        pickDefaultCompareTarget(standalone, getCompareTargetCandidates(standalone, ordered))?.versionId,
        'ver-ldr'
    )
    assert.equal(pickDefaultCompareTarget(v1, []), undefined)

    assert.equal(getCompareRelationLabel(v2, v1), 'Previous version')
    assert.equal(getCompareRelationLabel(v2, v3), 'Next version')
    assert.equal(getCompareRelationLabel(v2, vStep), undefined)

    assert.equal(haveDifferentCompareModelTypes(v3, vLdr), false)
    assert.equal(getCompareCandidateNotice(v3, vLdr), undefined)
    assert.equal(haveDifferentCompareModelTypes(v3, vStep), true)
    assert.equal(
        getCompareCandidateNotice(v3, vStep),
        'Different file type – only the 3D picture can be compared'
    )
})

test('ProductVersionCompareModal SSR & search filter: supports all formats, plain labels, relation badges, cross-type notice & search threshold', () => {
    const renderCompareModal = (overrides: Partial<ProductVersionCompareModalProps> = {}): string => {
        const versions = [
            ...makeSampleVersions(),
            makeVersion('ver-step', 1, 0, 0, 1700010800000, [], 'STEP enclosure', 'stp', null),
            makeVersion('ver-glb', 1, 1, 0, 1700014400000, ['ver-step'], 'GLB preview', 'glb', null)
        ]
        const props: ProductVersionCompareModalProps = {
            isOpen: true,
            sourceVersion: versions.find(v => v.versionId === 'ver-2'),
            versions,
            portal: false,
            onConfirm: () => {},
            onClose: () => {},
            ...overrides
        }
        return ReactDOMServer.renderToStaticMarkup(
            React.createElement(ProductVersionCompareModal, props)
        )
    }

    assert.equal(renderCompareModal({ isOpen: false }), '')

    const deletedVersion: VersionRead = {
        ...makeVersion('ver-del', 2, 0, 0, 1700020000000, [], 'Deleted STL', 'stl', null),
        deleted: 1700021000000
    }
    const baseVersions = makeSampleVersions()
    const stepVersion = makeVersion('ver-step', 1, 0, 0, 1700010800000, [], 'STEP enclosure', 'stp', null)
    const glbVersion = makeVersion('ver-glb', 1, 1, 0, 1700014400000, ['ver-step'], 'GLB preview', 'glb', null)
    const ldrVersion = makeVersion('ver-ldr', 0, 4, 0, 1700018000000, [], 'Imported LDR', 'ldr', null)
    const allVersions = [...baseVersions, stepVersion, glbVersion, ldrVersion, deletedVersion]

    const modalHtml = renderCompareModal({
        versions: allVersions,
        sourceVersion: baseVersions.find(v => v.versionId === 'ver-2')
    })

    assert.ok(modalHtml.includes('class="app-modal app-modal--dialog app-modal--md model-picker-modal compare-target-modal app-modal--form app-modal--tone-primary"'))
    assert.ok(modalHtml.includes('>Compare models<'))
    assert.ok(modalHtml.includes('Pick the model you want to put next to yours.'))
    assert.ok(modalHtml.includes('aria-label="Cancel model comparison selection"'))
    assert.ok(modalHtml.includes('class="badge model-picker-version-badge"'))
    assert.ok(modalHtml.includes('>Your model<'))
    assert.ok(modalHtml.includes('class="model-picker-source-card"'))
    assert.ok(modalHtml.includes('Added camera mount'))
    assert.ok(modalHtml.includes('>Compare with<'))
    assert.ok(modalHtml.includes('class="model-picker-target-list" role="radiogroup" aria-labelledby="compare-target-group-label"'))
    assert.equal((modalHtml.match(/class="model-picker-thumb-fallback"/g) || []).length, 6)
    assert.ok(modalHtml.includes('<span class="model-picker-thumb-fallback" aria-hidden="true"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="22" height="22"'))

    // Source and deleted versions excluded; STEP/GLB/LDR versions included
    assert.equal(modalHtml.includes('value="ver-2"'), false)
    assert.equal(modalHtml.includes('value="ver-del"'), false)
    assert.equal(modalHtml.includes('Deleted STL'), false)
    assert.ok(modalHtml.includes('value="ver-1" checked=""'))
    assert.ok(modalHtml.includes('value="ver-3"'))
    assert.ok(modalHtml.includes('value="ver-step"'))
    assert.ok(modalHtml.includes('value="ver-glb"'))
    assert.ok(modalHtml.includes('value="ver-ldr"'))

    // Relation badges & cross-type notice (only for non-brick models)
    assert.equal((modalHtml.match(/class="model-picker-target-relation">Previous version<\/span>/g) || []).length, 1)
    assert.equal((modalHtml.match(/class="model-picker-target-relation">Next version<\/span>/g) || []).length, 1)
    assert.equal(
        (modalHtml.match(/class="model-picker-target-notice">Different file type – only the 3D picture can be compared<\/span>/g) || []).length,
        2
    )
    assert.equal((modalHtml.match(/class="model-picker-target-option is-selected"/g) || []).length, 1)
    assert.ok(modalHtml.includes('>Cancel<'))
    assert.ok(modalHtml.includes('>Compare<'))
    assert.equal(/<button type="submit"[^>]*disabled=""/.test(modalHtml), false)
    assert.equal(/\bbuild(s)?\b/i.test(modalHtml), false)
    assert.equal(modalHtml.includes('app-mono-icon'), false)
    // <= 8 candidates -> no search input by default
    assert.equal(modalHtml.includes('sig-sidebar-search'), false)

    // defaultTargetId override + custom confirmLabel + renderThumb + explicit searchable
    const overrideHtml = renderCompareModal({
        versions: [baseVersions[0], baseVersions[1], stepVersion],
        sourceVersion: stepVersion,
        defaultTargetId: 'ver-1',
        confirmLabel: 'Compare side by side',
        searchable: true,
        renderThumb: version => React.createElement('span', { className: 'custom-compare-thumb' }, version.versionId)
    })
    assert.ok(overrideHtml.includes('value="ver-1" checked=""'))
    assert.ok(overrideHtml.includes('class="custom-compare-thumb">ver-step</span>'))
    assert.ok(overrideHtml.includes('class="custom-compare-thumb">ver-1</span>'))
    assert.ok(overrideHtml.includes('sig-sidebar-search'))
    assert.ok(overrideHtml.includes('placeholder="Search models..."'))
    assert.ok(overrideHtml.includes('>Compare side by side<'))

    // >8 candidates automatically enables search
    const manyVersions: VersionRead[] = Array.from({ length: 10 }, (_, idx) =>
        makeVersion(`ver-many-${idx + 1}`, 0, idx + 1, 0, 1700000000000 + idx * 1000, idx > 0 ? [`ver-many-${idx}`] : [], `Iteration ${idx + 1}`)
    )
    const manyHtml = renderCompareModal({
        versions: manyVersions,
        sourceVersion: manyVersions[9]
    })
    assert.ok(manyHtml.includes('sig-sidebar-search'))

    // Empty states
    const singleVersionHtml = renderCompareModal({
        versions: [stepVersion],
        sourceVersion: stepVersion
    })
    assert.ok(singleVersionHtml.includes('There is no other model in this product yet.'))
    assert.equal(singleVersionHtml.includes('role="radiogroup"'), false)
    assert.ok(/<button type="submit"[^>]*disabled=""/.test(singleVersionHtml))

    const zeroVersionHtml = renderCompareModal({
        versions: [],
        sourceVersion: undefined
    })
    assert.ok(zeroVersionHtml.includes('No model is available to compare yet.'))
    assert.ok(zeroVersionHtml.includes('There is no other model in this product yet.'))
    assert.ok(/<button type="submit"[^>]*disabled=""/.test(zeroVersionHtml))

    // Pure search filter across version tag, description & plain model type
    const searchableCandidates = [baseVersions[1], stepVersion, glbVersion]
    assert.deepEqual(filterModelPickerCandidates(searchableCandidates, 'v1.0').map(v => v.versionId), ['ver-step'])
    assert.deepEqual(filterModelPickerCandidates(searchableCandidates, 'chassis').map(v => v.versionId), ['ver-1'])
    assert.deepEqual(filterModelPickerCandidates(searchableCandidates, 'glb model').map(v => v.versionId), ['ver-glb'])
    assert.deepEqual(filterModelPickerCandidates(searchableCandidates, 'nonexistent'), [])
})
