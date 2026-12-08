import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as path from 'node:path'
import test from 'node:test'

import * as React from 'react'
import * as ReactDOM from 'react-dom'
import * as ReactDOMServer from 'react-dom/server'
import * as ReactTestUtils from 'react-dom/test-utils'
import { BoxGeometry, Euler, Group, Mesh, MeshBasicMaterial, Vector3 } from 'three'

import { VersionRead } from 'productboard-common'
import {
    ColorOperation,
    createFpvDroneUvrDocument,
    createMergePlan,
    CustomLDrawDocument,
    CustomLDrawModelPart,
    InsertOperation
} from 'productboard-ldraw'

import {
    ColorSwatchPopover,
    ContextualSelectionBar
} from '../src/scripts/components/editor/ContextualSelectionBar'
import { EditorBottomToolbar, EditorToolbar } from '../src/scripts/components/editor/EditorToolbar'
import { PinIcon, ResetCameraIcon, ResetGridIcon, RotateIcon, VariantsIcon } from '../src/scripts/components/icons/EditorIcons'
import {
    BorderLayout,
    isFullscreenWorkbenchPath
} from '../src/scripts/components/layout/BorderLayout'
import { ToolbarButton } from '../src/scripts/components/toolbar/Toolbar'
import {
    clampSplitRatio,
    countModelParts,
    parseCompareVersionIds,
    ProductVersionCompareContent
} from '../src/scripts/components/views/ProductVersionCompareContent'
import { ProductVersionMergeContent } from '../src/scripts/components/views/ProductVersionMergeContent'
import { resolveCompareUrlSelection } from '../src/scripts/functions/compareHelpers'
import { VariantSelection } from '../src/scripts/functions/compareVariants'
import {
    evaluateMergePlanUvrStatus,
    getMergeSaveGateState,
    resolveMergeUrlSelection
} from '../src/scripts/functions/mergeHelpers'
import { MergeSessionActions, MergeSessionState } from '../src/scripts/hooks/useMergeSession'

function makeVersion(
    versionId: string,
    major: number,
    minor: number,
    patch: number,
    created: number,
    baseVersionIds: string[],
    description: string,
    deleted = 0
): VersionRead {
    return {
        userId: 'user-1',
        productId: 'prod-1',
        versionId,
        created,
        updated: created,
        deleted,
        modelType: 'ldraw-model',
        deltaType: 'ldraw-delta',
        imageType: 'png',
        baseVersionIds,
        major,
        minor,
        patch,
        description
    }
}

function makeVersions(): VersionRead[] {
    return [
        makeVersion('ver-2', 0, 2, 0, 1700003600000, ['ver-1'], 'Added camera mount'),
        makeVersion('ver-1', 0, 1, 0, 1700000000000, [], 'Base chassis'),
        makeVersion('ver-3', 0, 3, 0, 1700007200000, ['ver-2'], 'Battery tray')
    ]
}

function resolveFrontendSrcFile(...segments: string[]): string {
    const candidates = [
        path.resolve(__dirname, '..', '..', '..', 'src', ...segments),
        path.resolve(__dirname, '..', 'src', ...segments)
    ]
    for (const candidate of candidates) {
        if (fs.existsSync(candidate)) {
            return fs.readFileSync(candidate, 'utf8')
        }
    }
    throw new Error(`Could not locate src/${segments.join('/')} from ${__dirname}`)
}

test('BorderLayout: matches fullscreen workbench routes and renders 5 regions with far-right Close button', () => {
    assert.equal(isFullscreenWorkbenchPath('/products/p1/versions/v1/editor'), true)
    assert.equal(isFullscreenWorkbenchPath('/products/p1/versions/v1+v2/compare'), true)
    assert.equal(isFullscreenWorkbenchPath('/products/p1/versions/v1+v2/merge/'), true)
    assert.equal(isFullscreenWorkbenchPath('/products/p1/versions'), false)
    assert.equal(isFullscreenWorkbenchPath('/products/p1/issues'), false)
    assert.equal(isFullscreenWorkbenchPath('/products/p1/members'), false)
    assert.equal(isFullscreenWorkbenchPath('/products/p1/versions/v1/settings'), false)
    assert.equal(isFullscreenWorkbenchPath('/products/p1/versions/v1/editor/'), true)
    assert.equal(isFullscreenWorkbenchPath('/products/p1/versions/v1/variants'), false) // Legacy /variants redirects to /editor?tab=variants
    assert.equal(isFullscreenWorkbenchPath(undefined), false)
    assert.equal(isFullscreenWorkbenchPath(null), false)

    const desktopHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(
            BorderLayout,
            {
                className: 'test-workbench',
                closeTitle: 'Leave workbench',
                closeAriaLabel: 'Leave workbench',
                isCompact: false,
                leftOpen: true,
                rightOpen: false,
                onClose: () => {},
                topBar: React.createElement('span', { className: 'top-item' }, 'Toolbar'),
                bottomBar: React.createElement('span', { className: 'bottom-item' }, 'Controls'),
                leftSidebar: React.createElement('div', null, 'Left'),
                rightSidebar: React.createElement('div', null, 'Right'),
                overlay: React.createElement('div', { className: 'test-overlay' }, 'Modal'),
                children: React.createElement('div', { className: 'viewport-stub' }, '3D')
            }
        )
    )

    assert.ok(desktopHtml.includes('class="view border-layout desktop test-workbench"'))
    const topContentIdx = desktopHtml.indexOf('class="border-layout-top-content"')
    const closeBtnIdx = desktopHtml.indexOf('class="border-layout-close-btn"')
    assert.ok(topContentIdx > -1 && closeBtnIdx > topContentIdx, 'Close button must follow top-content')
    assert.ok(desktopHtml.includes('aria-label="Leave workbench"'))
    assert.ok(desktopHtml.includes('class="border-layout-sidebar border-layout-left open" aria-label="Left sidebar" aria-hidden="false"'))
    assert.ok(desktopHtml.includes('class="border-layout-sidebar border-layout-right collapsed" aria-label="Right sidebar" aria-hidden="true"'))
    assert.ok(desktopHtml.includes('class="border-layout-bottom"'))
    assert.ok(desktopHtml.includes('class="test-overlay"'))
    assert.equal(desktopHtml.includes('border-layout-backdrop'), false)

    const compactOpenHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(
            BorderLayout,
            {
                isCompact: true,
                leftOpen: false,
                rightOpen: true,
                rightPassthrough: true,
                onClose: () => {},
                topBar: React.createElement('span', null, 'Top'),
                leftSidebar: React.createElement('div', null, 'Left'),
                rightSidebar: React.createElement('div', null, 'Right'),
                children: React.createElement('div', null, 'Center')
            }
        )
    )
    assert.ok(compactOpenHtml.includes('class="view border-layout compact"'))
    assert.ok(compactOpenHtml.includes('border-layout-sidebar border-layout-right open passthrough'))
    assert.ok(compactOpenHtml.includes('class="border-layout-backdrop passthrough"'))

    const compactClosedHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(
            BorderLayout,
            {
                isCompact: true,
                leftOpen: false,
                rightOpen: false,
                onClose: () => {},
                topBar: React.createElement('span', null, 'Top'),
                leftSidebar: React.createElement('div', null, 'Left'),
                rightSidebar: React.createElement('div', null, 'Right'),
                children: React.createElement('div', null, 'Center')
            }
        )
    )
    assert.equal(compactClosedHtml.includes('border-layout-backdrop'), false)

    const noTopHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(
            BorderLayout,
            {
                className: 'no-top-workbench',
                isCompact: false,
                leftOpen: true,
                rightOpen: false,
                leftSidebar: React.createElement('div', null, 'Left'),
                bottomBar: React.createElement('span', null, 'Bottom'),
                children: React.createElement('div', null, 'Center')
            }
        )
    )
    assert.ok(noTopHtml.includes('class="view border-layout desktop no-top-workbench"'))
    assert.equal(noTopHtml.includes('border-layout-top'), false)
    assert.equal(noTopHtml.includes('border-layout-close-btn'), false)
    assert.ok(noTopHtml.includes('class="border-layout-middle"'))
    assert.ok(noTopHtml.includes('class="border-layout-bottom"'))
})

test('ProductVersionCompareContent: helpers & SSR markup for desktop, compact, and <2 versions guard', () => {
    assert.equal(clampSplitRatio(Number.NaN), 0.5)
    assert.equal(clampSplitRatio(Number.POSITIVE_INFINITY), 0.5)
    assert.equal(clampSplitRatio(-0.2), 0.05)
    assert.equal(clampSplitRatio(1.4), 0.95)
    assert.equal(clampSplitRatio(0.35), 0.35)

    const ordered = [
        makeVersion('ver-3', 0, 3, 0, 3000, ['ver-2'], 'Latest'),
        makeVersion('ver-2', 0, 2, 0, 2000, ['ver-1'], 'Middle'),
        makeVersion('ver-1', 0, 1, 0, 1000, [], 'Base')
    ]
    assert.deepEqual(parseCompareVersionIds(undefined, []), {})
    assert.deepEqual(parseCompareVersionIds('', ordered), {})
    const explicitPair = parseCompareVersionIds('ver-1+ver-3', ordered)
    assert.equal(explicitPair.versionA?.versionId, 'ver-1')
    assert.equal(explicitPair.versionB?.versionId, 'ver-3')

    const singleOnly = parseCompareVersionIds('ver-3', ordered)
    assert.equal(singleOnly.versionA?.versionId, 'ver-3')
    assert.equal(singleOnly.versionB, undefined)

    const missingOnly = parseCompareVersionIds('missing', ordered)
    assert.equal(missingOnly.versionA, undefined)
    assert.equal(missingOnly.versionB, undefined)

    const duplicateOnly = parseCompareVersionIds('ver-3+ver-3', ordered)
    assert.equal(duplicateOnly.versionA?.versionId, 'ver-3')
    assert.equal(duplicateOnly.versionB, undefined)

    assert.equal(resolveCompareUrlSelection(undefined, undefined).reasonCode, 'loading')
    assert.equal(resolveCompareUrlSelection('ver-1', [ordered[2]]).reasonCode, 'too_few_versions')
    assert.equal(resolveCompareUrlSelection(undefined, ordered).reasonCode, 'missing_versions')
    const missingTargetSel = resolveCompareUrlSelection('ver-3', ordered)
    assert.equal(missingTargetSel.valid, false)
    assert.equal(missingTargetSel.needsTarget, true)
    assert.equal(missingTargetSel.reasonCode, 'missing_target')
    assert.equal(missingTargetSel.singleSourceCandidate?.versionId, 'ver-3')

    const duplicateSel = resolveCompareUrlSelection('ver-3+ver-3', ordered)
    assert.equal(duplicateSel.valid, false)
    assert.equal(duplicateSel.needsTarget, true)
    assert.equal(duplicateSel.reasonCode, 'duplicate_target')
    assert.equal(duplicateSel.singleSourceCandidate?.versionId, 'ver-3')

    const unavailableSel = resolveCompareUrlSelection('ver-3+deleted-id', [
        ...ordered,
        makeVersion('deleted-id', 0, 4, 0, 4000, [], 'Deleted', 1)
    ])
    assert.equal(unavailableSel.valid, false)
    assert.equal(unavailableSel.needsTarget, false)
    assert.equal(unavailableSel.reasonCode, 'unavailable')
    assert.equal(unavailableSel.singleSourceCandidate?.versionId, 'ver-3')

    const multiIdSel = resolveCompareUrlSelection('ver-3+ver-2+ver-1', ordered)
    assert.equal(multiIdSel.valid, false)
    assert.equal(multiIdSel.needsTarget, true)
    assert.equal(multiIdSel.singleSourceCandidate?.versionId, 'ver-3')

    const validSel = resolveCompareUrlSelection('ver-3+ver-1', ordered)
    assert.equal(validSel.valid, true)
    assert.equal(validSel.source?.versionId, 'ver-3')
    assert.equal(validSel.target?.versionId, 'ver-1')

    const group = new Group()
    const meshA = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial())
    meshA.name = 'brick-1'
    const meshB = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial())
    meshB.name = 'brick-2'
    group.add(meshA, meshB)
    assert.deepEqual(countModelParts(undefined), { meshes: 0, nodes: 0 })
    assert.deepEqual(countModelParts(group), { meshes: 2, nodes: 2 })

    const guardHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ProductVersionCompareContent, {
            productId: 'prod-1',
            versions: [makeVersion('ver-1', 0, 1, 0, 1000, [], 'Only one')],
            isCompact: false,
            onClose: () => {}
        })
    )
    assert.ok(guardHtml.includes('compare-guard-view'))
    assert.ok(guardHtml.includes('At least two models in this product are needed to compare side by side.'))
    assert.ok(guardHtml.includes('Back to models'))
    assert.equal(guardHtml.includes('Pick a model'), false)
    assert.equal(guardHtml.includes('version-split-divider'), false)
    assert.equal(guardHtml.includes('border-layout-top'), false)
    assert.equal(guardHtml.includes('border-layout-close-btn'), false)
    assert.equal(guardHtml.includes('compare-toolbar'), false)

    const singleGuardHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ProductVersionCompareContent, {
            productId: 'prod-1',
            versionIdParam: 'ver-3',
            versions: makeVersions(),
            isCompact: false,
            onClose: () => {}
        })
    )
    assert.ok(singleGuardHtml.includes('Pick a model to compare with'))
    assert.ok(singleGuardHtml.includes('Back to models'))
    assert.ok(singleGuardHtml.includes('role="dialog"'))
    assert.ok(singleGuardHtml.includes('Compare models'))

    const unavailableGuardHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ProductVersionCompareContent, {
            productId: 'prod-1',
            versionIdParam: 'ver-3+missing-ver',
            versions: makeVersions(),
            isCompact: false,
            onClose: () => {}
        })
    )
    assert.ok(unavailableGuardHtml.includes('Model unavailable'))
    assert.ok(unavailableGuardHtml.includes('This model is no longer available.'))
    assert.ok(unavailableGuardHtml.includes('Pick another model'))
    assert.ok(unavailableGuardHtml.includes('Back to models'))
    assert.equal(unavailableGuardHtml.includes('role="dialog"'), false)

    const desktopHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ProductVersionCompareContent, {
            productId: 'prod-1',
            versionIdParam: 'ver-3+ver-1',
            versions: makeVersions(),
            isCompact: false,
            renderViewport: ({ versionA, versionB, splitRatio, compareDisplayMode }) => (
                React.createElement('div', { className: 'stub-3d' }, `${versionA.versionId}:${versionB.versionId}:${splitRatio}:${compareDisplayMode}`)
            ),
            onClose: () => {}
        })
    )
    assert.ok(desktopHtml.includes('class="view border-layout desktop product-version-compare"'))
    assert.equal(desktopHtml.includes('border-layout-top'), false)
    assert.equal(desktopHtml.includes('border-layout-close-btn'), false)
    assert.equal(desktopHtml.includes('aria-label="Models sidebar"'), false)
    assert.equal(desktopHtml.includes('compare-version-list'), false)
    assert.equal(desktopHtml.includes('Toggle Models sidebar'), false)
    assert.equal(desktopHtml.includes('compare-toolbar-meta'), false)
    assert.equal(desktopHtml.includes('Compare Models'), false)
    assert.equal(desktopHtml.includes('Swap A ↔ B'), false)
    assert.equal(desktopHtml.includes('A: v0.3.0'), false)
    assert.equal(desktopHtml.includes('B: v0.1.0'), false)
    assert.equal(desktopHtml.includes('Pick A'), false)
    assert.equal(desktopHtml.includes('Pick B'), false)

    assert.equal(desktopHtml.includes('compare-context-bar'), false)
    assert.equal(desktopHtml.includes('Your model'), false)
    assert.equal(desktopHtml.includes('Compared with'), false)
    assert.equal(desktopHtml.includes('Swap sides'), false)
    assert.equal(desktopHtml.includes('Change...'), false)

    const centerStart = desktopHtml.indexOf('aria-label="3D split comparison viewport"')
    const rightSidebarStart = desktopHtml.indexOf('aria-label="Changes sidebar"')
    const bottomBarStart = desktopHtml.indexOf('<footer class="border-layout-bottom')
    assert.ok(centerStart > -1 && rightSidebarStart > centerStart && bottomBarStart > rightSidebarStart)

    const centerHtml = desktopHtml.slice(centerStart, rightSidebarStart)
    assert.ok(centerHtml.includes('compare-viewport-topbar'))
    assert.ok(centerHtml.includes('aria-label="3D display mode toolbar"'))
    assert.ok(centerHtml.includes('aria-label="3D display mode"'))
    assert.ok(centerHtml.includes('>Normal<'))
    assert.ok(centerHtml.includes('>Transparent<'))
    assert.ok(centerHtml.includes('>Outline<'))
    const topbarPos = centerHtml.indexOf('compare-viewport-topbar')
    const viewportPos = centerHtml.indexOf('class="compare-viewport"')
    assert.ok(topbarPos > -1 && viewportPos > topbarPos)
    const centerDisplayButtons: string[] = centerHtml.match(/<button\b[^>]*id="compare-display-mode-tab-[^"]+"[^>]*>/g) ?? []
    assert.equal(centerDisplayButtons.length, 3)
    const normalSsrBtn = centerDisplayButtons.find(tag => tag.includes('id="compare-display-mode-tab-normal"'))
    const transparentSsrBtn = centerDisplayButtons.find(tag => tag.includes('id="compare-display-mode-tab-transparent"'))
    const outlineSsrBtn = centerDisplayButtons.find(tag => tag.includes('id="compare-display-mode-tab-outline"'))
    assert.ok(normalSsrBtn && transparentSsrBtn && outlineSsrBtn)
    assert.ok(transparentSsrBtn.includes('aria-pressed="true"'))
    assert.ok(normalSsrBtn.includes('aria-pressed="false"'))
    assert.ok(outlineSsrBtn.includes('aria-pressed="false"'))

    const rightSidebarHtml = desktopHtml.slice(rightSidebarStart, bottomBarStart)
    assert.equal(rightSidebarHtml.includes('compare-swap-btn'), false)
    assert.equal(rightSidebarHtml.includes('compare-diff-pair-badges'), false)
    assert.ok(rightSidebarHtml.includes('sig-sidebar-expand-btn'))
    assert.ok(rightSidebarHtml.includes('aria-expanded="false"'))
    assert.ok(rightSidebarHtml.includes('sig-sidebar-close-btn'))
    assert.ok(rightSidebarHtml.includes('aria-label="Close Changes sidebar"'))
    assert.ok(rightSidebarHtml.includes('sig-sidebar-header-actions'))
    const waitingRightButtons = rightSidebarHtml.match(/<button\b[^>]*>/g) ?? []
    assert.equal(waitingRightButtons.length, 2)
    for (const btnTag of waitingRightButtons) {
        assert.ok(
            btnTag.includes('sig-sidebar-expand-btn') || btnTag.includes('sig-sidebar-close-btn'),
            `Unexpected button in waiting Changes sidebar: ${btnTag}`
        )
    }
    assert.ok(rightSidebarHtml.includes('<h3>Changes</h3>'))
    assert.equal(rightSidebarHtml.includes('A: v0.3.0'), false)
    assert.equal(rightSidebarHtml.includes('B: v0.1.0'), false)
    assert.ok(rightSidebarHtml.includes('model-tree-diff-waiting'))
    assert.ok(rightSidebarHtml.includes('is-tree-only'))
    assert.ok(rightSidebarHtml.includes('Waiting for both 3D models...'))
    assert.equal(rightSidebarHtml.includes('compare-detail-card'), false)
    assert.equal(rightSidebarHtml.includes('Model Hierarchy'), false)
    assert.equal(rightSidebarHtml.includes('Model A'), false)
    assert.equal(rightSidebarHtml.includes('Model B'), false)
    assert.equal(rightSidebarHtml.includes('Parts / Meshes'), false)
    assert.equal(rightSidebarHtml.includes('Format'), false)
    assert.equal(rightSidebarHtml.includes('Created'), false)
    assert.equal(rightSidebarHtml.includes('Battery tray'), false)
    assert.equal(rightSidebarHtml.includes('ldraw-model'), false)

    assert.ok(desktopHtml.includes('role="slider"'))
    assert.ok(desktopHtml.includes('aria-valuenow="50"'))
    assert.ok(desktopHtml.includes('left:50%'))
    assert.ok(desktopHtml.includes('class="stub-3d">ver-3:ver-1:0.5:transparent</div>'))
    assert.ok(desktopHtml.includes('type="range"'))
    assert.ok(desktopHtml.includes('aria-expanded="true" title="Toggle Changes sidebar"'))
    const compareBottomHtml = desktopHtml.slice(bottomBarStart)
    assert.ok(compareBottomHtml.includes('<div class="app-toolbar is-embedded">'))
    assert.equal((compareBottomHtml.match(/role="toolbar"/g) || []).length, 1)
    assert.ok(compareBottomHtml.includes('>v0.3.0<'))
    assert.ok(compareBottomHtml.includes('>v0.1.0<'))
    assert.equal(compareBottomHtml.includes('>Swap<'), false)
    assert.ok(compareBottomHtml.includes('>50%<'))
    assert.equal(compareBottomHtml.includes('compare-display-mode'), false)
    assert.equal(compareBottomHtml.includes('3D display mode'), false)
    assert.equal(compareBottomHtml.includes('>Normal<'), false)
    assert.equal(compareBottomHtml.includes('>Transparent<'), false)
    assert.equal(compareBottomHtml.includes('>Outline<'), false)
    assert.equal(rightSidebarHtml.includes('sig-tabs'), false)
    assert.ok(compareBottomHtml.includes('>Changes<'))

    const modelAGroup = new Group()
    modelAGroup.name = 'Assembly'
    const partA1 = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ color: 0x2563eb }))
    partA1.name = '3001.dat'
    partA1.userData['id'] = 'part-1'
    const partAOnly = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ color: 0x111111 }))
    partAOnly.name = '3004.dat'
    partAOnly.userData['id'] = 'part-a-only'
    modelAGroup.add(partA1, partAOnly)

    const modelBGroup = new Group()
    modelBGroup.name = 'Assembly'
    const partB1 = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ color: 0x15803d }))
    partB1.name = '3001.dat'
    partB1.userData['id'] = 'part-1'
    partB1.position.set(10, 0, 0)
    const partBOnly = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ color: 0x222222 }))
    partBOnly.name = '3005.dat'
    partBOnly.userData['id'] = 'part-b-only'
    modelBGroup.add(partB1, partBOnly)

    const loadedHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ProductVersionCompareContent, {
            productId: 'prod-1',
            versionIdParam: 'ver-3+ver-1',
            versions: makeVersions(),
            isCompact: false,
            initialModels: { model: modelAGroup, compareModel: modelBGroup },
            onClose: () => {}
        })
    )
    const loadedRightStart = loadedHtml.indexOf('aria-label="Changes sidebar"')
    const loadedBottomStart = loadedHtml.indexOf('<footer class="border-layout-bottom')
    assert.ok(loadedRightStart > -1 && loadedBottomStart > loadedRightStart)
    const loadedRightHtml = loadedHtml.slice(loadedRightStart, loadedBottomStart)
    assert.ok(loadedRightHtml.includes('model-tree-diff is-tree-only'))
    assert.ok(loadedRightHtml.includes('model-tree-diff-tree-scroll'))
    assert.ok(loadedRightHtml.includes('model-tree-toggle-btn'))
    assert.ok(loadedRightHtml.includes('>Only in v0.3.0<'))
    assert.ok(loadedRightHtml.includes('>Only in v0.1.0<'))
    assert.ok(loadedRightHtml.includes('>Changed<'))
    assert.ok(loadedRightHtml.includes('>Moved<'))
    assert.ok(loadedRightHtml.includes('>Color<'))
    assert.ok(loadedRightHtml.includes('sig-sidebar-expand-btn'))
    assert.ok(loadedRightHtml.includes('sig-sidebar-close-btn'))
    assert.equal(loadedRightHtml.includes('model-tree-diff-summary'), false)
    assert.equal(loadedRightHtml.includes('model-tree-diff-toolbar'), false)
    assert.equal(loadedRightHtml.includes('model-tree-diff-hidden-banner'), false)
    assert.equal(loadedRightHtml.includes('model-tree-diff-identical'), false)
    assert.equal(loadedRightHtml.includes('model-tree-diff-inspector'), false)
    assert.equal(loadedRightHtml.includes('model-tree-diff-inspector-hint'), false)
    const loadedRightButtons: string[] = loadedRightHtml.match(/<button\b[^>]*>/g) ?? []
    assert.ok(loadedRightButtons.length > 2)
    for (const btnTag of loadedRightButtons) {
        assert.ok(
            btnTag.includes('sig-sidebar-expand-btn')
            || btnTag.includes('sig-sidebar-close-btn')
            || btnTag.includes('model-tree-toggle-btn')
            || btnTag.includes('model-tree-diff-node-btn'),
            `Unexpected button in Changes sidebar: ${btnTag}`
        )
    }
    assert.ok(loadedRightButtons.some(btnTag => btnTag.includes('model-tree-diff-node-btn')))
    assert.equal(loadedRightHtml.includes('compare-detail-card'), false)
    assert.equal(loadedRightHtml.includes('Parts / Meshes'), false)

    const compactHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ProductVersionCompareContent, {
            productId: 'prod-1',
            versionIdParam: 'ver-3+ver-2',
            versions: makeVersions(),
            isCompact: true,
            onClose: () => {}
        })
    )
    assert.ok(compactHtml.includes('class="view border-layout compact product-version-compare"'))
    assert.equal(compactHtml.includes('border-layout-top'), false)
    assert.equal(compactHtml.includes('border-layout-close-btn'), false)
    assert.equal(compactHtml.includes('compare-slot-btn'), false)
    assert.equal(compactHtml.includes('compare-swap-btn'), false)
    assert.equal(compactHtml.includes('compare-context-bar'), false)
    assert.equal(compactHtml.includes('Swap sides'), false)
    assert.equal(compactHtml.includes('Toggle Models sidebar'), false)
    assert.ok(compactHtml.includes('aria-expanded="false" title="Toggle Changes sidebar"'))
    assert.equal(compactHtml.includes('border-layout-backdrop'), false)
})

test('ProductVersionCompareContent: omits top context bar, renders bottom split version badges, and omits modelType or A/B jargon', () => {
    const versions: VersionRead[] = [
        { ...makeVersion('ver-2', 0, 2, 0, 1700003600000, ['ver-1'], 'Added camera mount'), userId: 'user-2', modelType: 'stp' },
        { ...makeVersion('ver-1', 0, 1, 0, 1700000000000, [], 'Base chassis'), userId: 'user-1' },
        { ...makeVersion('ver-3', 0, 3, 0, 1700007200000, ['ver-2'], 'Battery tray'), userId: 'user-1' }
    ]

    const html = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ProductVersionCompareContent, {
            productId: 'prod-1',
            versionIdParam: 'ver-3+ver-2',
            versions,
            isCompact: false,
            onClose: () => {}
        })
    )
    const rightStart = html.indexOf('aria-label="Changes sidebar"')
    const footerStart = html.indexOf('<footer class="border-layout-bottom')
    assert.ok(rightStart > -1 && footerStart > rightStart)

    assert.equal(html.includes('compare-context-bar'), false)
    assert.equal(html.includes('ldraw-model'), false)
    assert.equal(html.includes('>A<'), false)
    assert.equal(html.includes('>B<'), false)

    const bottomHtml = html.slice(footerStart)
    assert.equal((bottomHtml.match(/class="badge version-badge"/g) || []).length, 2)
    assert.ok(bottomHtml.includes('style="background-color:hsl('))
    assert.ok(bottomHtml.includes('>v0.3.0<'))
    assert.ok(bottomHtml.includes('>v0.2.0<'))
    assert.equal(bottomHtml.includes('A: v0.3.0'), false)
    assert.equal(bottomHtml.includes('B: v0.2.0'), false)
})

test('ProductVersionCompareContent: Changes sidebar omits unchanged branches and compresses one-sided subtrees to their topmost node', () => {
    const makeSubGroup = (name: string, id: string): Group => {
        const g = new Group()
        g.name = name
        g.userData['id'] = id
        g.userData['isSubmodel'] = true
        return g
    }
    const makeNamedMesh = (name: string, id: string): Mesh => {
        const m = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ color: 0x2563eb }))
        m.name = name
        m.userData['id'] = id
        return m
    }

    const modelA = new Group()
    modelA.name = 'Model'
    const sharedFrameA = makeSubGroup('Shared Frame', 'frame')
    sharedFrameA.add(makeNamedMesh('Core Brick', 'core-1'))
    const unchangedWingA = makeSubGroup('Unchanged Wing', 'unchanged-wing')
    unchangedWingA.add(makeNamedMesh('Unchanged Wing Brick', 'unchanged-wing-brick'))
    const removedSub = makeSubGroup('Removed Assembly', 'rem-asm')
    const removedDeep = makeSubGroup('Hidden Removed Subassembly', 'rem-sub')
    removedDeep.add(makeNamedMesh('Hidden Removed Part', 'rem-leaf'))
    removedSub.add(removedDeep)
    modelA.add(sharedFrameA, unchangedWingA, removedSub)

    const modelB = new Group()
    modelB.name = 'Model'
    const sharedFrameB = makeSubGroup('Shared Frame', 'frame')
    sharedFrameB.add(makeNamedMesh('Core Brick', 'core-1'))
    const nestedAdded = makeSubGroup('Nested Added Bracket', 'nested-add')
    nestedAdded.add(makeNamedMesh('Hidden Nested Bolt', 'nested-bolt'))
    sharedFrameB.add(nestedAdded)
    const unchangedWingB = makeSubGroup('Unchanged Wing', 'unchanged-wing')
    unchangedWingB.add(makeNamedMesh('Unchanged Wing Brick', 'unchanged-wing-brick'))
    const addedSub = makeSubGroup('Added Assembly', 'add-asm')
    addedSub.add(makeNamedMesh('Hidden Added Part', 'add-leaf'))
    modelB.add(sharedFrameB, unchangedWingB, addedSub)

    const html = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ProductVersionCompareContent, {
            productId: 'prod-1',
            versionIdParam: 'ver-3+ver-1',
            versions: makeVersions(),
            isCompact: false,
            initialModels: { model: modelA, compareModel: modelB },
            onClose: () => {}
        })
    )
    const rightStart = html.indexOf('aria-label="Changes sidebar"')
    const bottomStart = html.indexOf('<footer class="border-layout-bottom')
    assert.ok(rightStart > -1 && bottomStart > rightStart)
    const changesHtml = html.slice(rightStart, bottomStart)

    assert.ok(changesHtml.includes('Shared Frame'))
    assert.equal(changesHtml.includes('Core Brick'), false)
    assert.equal(changesHtml.includes('Unchanged Wing'), false)
    assert.equal(changesHtml.includes('Unchanged Wing Brick'), false)
    assert.ok(changesHtml.includes('Removed Assembly'))
    assert.ok(changesHtml.includes('Added Assembly'))
    assert.ok(changesHtml.includes('Nested Added Bracket'))
    assert.equal(changesHtml.includes('Hidden Removed Subassembly'), false)
    assert.equal(changesHtml.includes('Hidden Removed Part'), false)
    assert.equal(changesHtml.includes('Hidden Nested Bolt'), false)
    assert.equal(changesHtml.includes('Hidden Added Part'), false)
    assert.equal(changesHtml.includes('Collapse Removed Assembly'), false)
    assert.equal(changesHtml.includes('Collapse Added Assembly'), false)
    assert.equal(changesHtml.includes('Collapse Nested Added Bracket'), false)
    assert.ok(changesHtml.includes('Collapse Shared Frame'))

    const identicalHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ProductVersionCompareContent, {
            productId: 'prod-1',
            versionIdParam: 'ver-3+ver-1',
            versions: makeVersions(),
            isCompact: false,
            initialModels: { model: modelA, compareModel: modelA },
            onClose: () => {}
        })
    )
    const identicalRightStart = identicalHtml.indexOf('aria-label="Changes sidebar"')
    const identicalBottomStart = identicalHtml.indexOf('<footer class="border-layout-bottom')
    assert.ok(identicalRightStart > -1 && identicalBottomStart > identicalRightStart)
    const identicalChangesHtml = identicalHtml.slice(identicalRightStart, identicalBottomStart)
    assert.ok(identicalChangesHtml.includes('No changes to display.'))
    assert.equal(identicalChangesHtml.includes('model-tree-diff-tree-scroll'), false)
    assert.equal(identicalChangesHtml.includes('Shared Frame'), false)
    assert.equal(identicalChangesHtml.includes('Unchanged Wing'), false)
})

test('ProductVersionCompareContent: renders Options sidebar & toggle for UVR (with & without Named Variants), single-sided notice, compact mutual exclusion, isUvrLoading, and ModelTreeDiff onRevealOption wiring', async () => {
    const versions = makeVersions()
    const uvrDrone = createFpvDroneUvrDocument()

    // 1) Non-UVR baseline: omits Options sidebar & toggle and passes variantSelection: undefined
    let nonUvrVariantSelection: VariantSelection | undefined = { mode: 'all' }
    let nonUvrLoadingFlag: boolean | undefined
    const nonUvrHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ProductVersionCompareContent, {
            productId: 'prod-1',
            versionIdParam: 'ver-3+ver-1',
            versions,
            isCompact: false,
            renderViewport: ({ variantSelection, isUvrLoading }) => {
                nonUvrVariantSelection = variantSelection
                nonUvrLoadingFlag = isUvrLoading
                return React.createElement('div', { className: 'stub-3d' })
            },
            onClose: () => {}
        })
    )
    assert.equal(nonUvrHtml.includes('aria-label="Options sidebar"'), false)
    assert.equal(nonUvrHtml.includes('title="Toggle Options sidebar"'), false)
    assert.equal(nonUvrVariantSelection, undefined)
    assert.equal(nonUvrLoadingFlag, false)

    // 2) Full UVR pair (with Named Variants) + isUvrLoading forwarding
    let uvrLoadingSeen: boolean | undefined
    let uvrSelectionSeen: VariantSelection | undefined
    const fullUvrHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ProductVersionCompareContent, {
            productId: 'prod-1',
            versionIdParam: 'ver-3+ver-1',
            versions,
            uvrA: uvrDrone,
            uvrB: uvrDrone,
            isUvrLoading: true,
            isCompact: false,
            renderViewport: ({ variantSelection, isUvrLoading }) => {
                uvrLoadingSeen = isUvrLoading
                uvrSelectionSeen = variantSelection
                return React.createElement('div', { className: 'stub-3d' })
            },
            onClose: () => {}
        })
    )
    assert.ok(fullUvrHtml.includes('aria-label="Options sidebar"'))
    assert.ok(fullUvrHtml.includes('<h3>Options</h3>'))
    assert.ok(fullUvrHtml.includes('aria-label="Named variants"'))
    assert.ok(fullUvrHtml.includes('aria-label="Named variant"'))
    assert.ok(fullUvrHtml.includes('compare-variants-toolbar'))
    assert.ok(fullUvrHtml.includes('compare-variants-select'))
    assert.ok(fullUvrHtml.includes('compare-options-sidebar-body'))
    assert.ok(fullUvrHtml.includes('compare-options-panel'))
    assert.ok(fullUvrHtml.includes('aria-expanded="true" title="Toggle Options sidebar"'))
    assert.equal(uvrLoadingSeen, true)
    assert.ok(uvrSelectionSeen && uvrSelectionSeen.mode === 'features')

    // 3) Single-sided UVR notice
    const singleSideAHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ProductVersionCompareContent, {
            productId: 'prod-1',
            versionIdParam: 'ver-3+ver-1',
            versions,
            uvrA: uvrDrone,
            uvrB: null,
            isCompact: false,
            onClose: () => {}
        })
    )
    assert.ok(singleSideAHtml.includes('Only v0.3.0 has options.'))

    const singleSideBHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ProductVersionCompareContent, {
            productId: 'prod-1',
            versionIdParam: 'ver-3+ver-1',
            versions,
            uvrA: null,
            uvrB: uvrDrone,
            isCompact: false,
            onClose: () => {}
        })
    )
    assert.ok(singleSideBHtml.includes('Only v0.1.0 has options.'))

    // 4) E2E/Unit scenario: UVR WITHOUT Named Variants (configurations: [])
    const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
    const makeUvrPart = (id: string, name: string, color: string, submodel?: string): CustomLDrawModelPart => ({
        id,
        name,
        color,
        position: { x: 0, y: 0, z: 0 },
        orientation: [...IDENTITY],
        ...(submodel ? { submodel } : {})
    })
    const noNamedA: CustomLDrawDocument = {
        version: 2,
        parts: [
            makeUvrPart('m-grp', 'ft_ma_xor_motor.ldr', '16', 'ft_ma_xor_motor.ldr')
        ],
        submodels: [
            {
                name: 'ft_ma_xor_motor.ldr',
                parts: [
                    makeUvrPart('m-1', 'ft_c_motor_light.ldr', '16', 'ft_c_motor_light.ldr'),
                    makeUvrPart('m-2', 'ft_c_motor_heavy.ldr', '16', 'ft_c_motor_heavy.ldr')
                ]
            },
            {
                name: 'ft_c_motor_light.ldr',
                parts: [makeUvrPart('p-1', '3005.dat', '1')]
            },
            {
                name: 'ft_c_motor_heavy.ldr',
                parts: [makeUvrPart('p-2', '3003.dat', '4')]
            }
        ]
    }
    const noNamedB: CustomLDrawDocument = JSON.parse(JSON.stringify(noNamedA)) as CustomLDrawDocument
    noNamedB.submodels[1]!.parts[0]!.color = '14'
    noNamedB.submodels[2]!.parts[0]!.color = '2'

    let noNamedVariantSelection: VariantSelection | undefined
    const noNamedHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ProductVersionCompareContent, {
            productId: 'prod-1',
            versionIdParam: 'ver-3+ver-1',
            versions,
            uvrA: noNamedA,
            uvrB: noNamedB,
            isCompact: false,
            renderViewport: ({ variantSelection }) => {
                noNamedVariantSelection = variantSelection
                return React.createElement('div', { className: 'stub-3d' })
            },
            onClose: () => {}
        })
    )
    assert.ok(noNamedHtml.includes('aria-label="Options sidebar"'))
    assert.ok(noNamedHtml.includes('No saved variants'))
    assert.ok(noNamedHtml.includes('Motor Light'))
    assert.ok(noNamedHtml.includes('Motor Heavy'))
    assert.ok(noNamedHtml.includes('● Changed'))
    assert.equal(noNamedVariantSelection?.mode, 'features')
    assert.ok(noNamedVariantSelection?.featureIds?.includes('ft_c_motor_light'))
    assert.equal(noNamedVariantSelection?.featureIds?.includes('ft_c_motor_heavy'), false)

    // 5) Interactive DOM wiring: ModelTreeDiff Show button triggers onRevealOption -> updates variantSelection & compact mutual exclusion
    type Listener = (event: Record<string, unknown>) => void
    class CompareMockNode {
        nodeType: number
        ownerDocument: CompareMockDoc
        childNodes: CompareMockNode[] = []
        parentNode: CompareMockNode | null = null
        nodeValue: string | null = null
        listeners = new Map<string, Set<Listener>>()
        constructor(nodeType: number, ownerDocument: CompareMockDoc) {
            this.nodeType = nodeType
            this.ownerDocument = ownerDocument
        }
        get firstChild(): CompareMockNode | null { return this.childNodes[0] ?? null }
        get nextSibling(): CompareMockNode | null {
            if (!this.parentNode) return null
            const i = this.parentNode.childNodes.indexOf(this)
            return i >= 0 && i + 1 < this.parentNode.childNodes.length ? (this.parentNode.childNodes[i + 1] ?? null) : null
        }
        get textContent(): string {
            return this.nodeType === 3 ? (this.nodeValue ?? '') : this.childNodes.map(c => c.textContent).join('')
        }
        set textContent(v: string) {
            if (this.nodeType === 3) {
                this.nodeValue = v
                return
            }
            this.childNodes = []
            if (v) this.appendChild(this.ownerDocument.createTextNode(v))
        }
        appendChild(child: CompareMockNode): CompareMockNode {
            if (child.parentNode) {
                const idx = child.parentNode.childNodes.indexOf(child)
                if (idx >= 0) child.parentNode.childNodes.splice(idx, 1)
            }
            child.parentNode = this
            this.childNodes.push(child)
            return child
        }
        insertBefore(child: CompareMockNode, ref: CompareMockNode | null): CompareMockNode {
            if (!ref) return this.appendChild(child)
            if (child.parentNode) {
                const oldIdx = child.parentNode.childNodes.indexOf(child)
                if (oldIdx >= 0) child.parentNode.childNodes.splice(oldIdx, 1)
            }
            const idx = this.childNodes.indexOf(ref)
            child.parentNode = this
            if (idx >= 0) this.childNodes.splice(idx, 0, child)
            else this.childNodes.push(child)
            return child
        }
        removeChild(child: CompareMockNode): CompareMockNode {
            const idx = this.childNodes.indexOf(child)
            if (idx >= 0) {
                this.childNodes.splice(idx, 1)
                child.parentNode = null
            }
            return child
        }
        contains(other: CompareMockNode | null): boolean {
            let cur = other
            while (cur) {
                if (cur === this) return true
                cur = cur.parentNode
            }
            return false
        }
        addEventListener(type: string, fn: Listener): void {
            let set = this.listeners.get(type)
            if (!set) {
                set = new Set()
                this.listeners.set(type, set)
            }
            set.add(fn)
        }
        removeEventListener(type: string, fn: Listener): void {
            this.listeners.get(type)?.delete(fn)
        }
        dispatchEvent(event: Record<string, unknown>): boolean {
            if (!('target' in event)) event['target'] = this
            const bubbles = event['bubbles'] !== false
            let cur: CompareMockNode | null = this
            while (cur) {
                event['currentTarget'] = cur
                const set = cur.listeners.get(String(event['type']))
                if (set) {
                    for (const fn of Array.from(set)) fn(event)
                }
                if (!bubbles) break
                cur = cur.parentNode
            }
            return true
        }
    }
    class CompareMockElement extends CompareMockNode {
        tagName: string
        nodeName: string
        namespaceURI = 'http://www.w3.org/1999/xhtml'
        attributes = new Map<string, string>()
        style: Record<string, string> = {}
        dataset: Record<string, string> = {}
        clientWidth = 0
        value = ''
        checked = false
        disabled = false
        constructor(tagName: string, ownerDocument: CompareMockDoc) {
            super(1, ownerDocument)
            this.tagName = tagName.toUpperCase()
            this.nodeName = this.tagName
        }
        get classList(): {
            contains: (token: string) => boolean
            add: (...tokens: string[]) => void
            remove: (...tokens: string[]) => void
            toggle: (token: string, force?: boolean) => boolean
        } {
            const tokens = () => this.className.split(/\s+/).filter(Boolean)
            return {
                contains: (token: string) => tokens().includes(token),
                add: (...next: string[]) => {
                    const set = new Set(tokens())
                    for (const t of next) set.add(t)
                    this.className = Array.from(set).join(' ')
                },
                remove: (...next: string[]) => {
                    const drop = new Set(next)
                    this.className = tokens().filter(t => !drop.has(t)).join(' ')
                },
                toggle: (token: string, force?: boolean) => {
                    const set = new Set(tokens())
                    const shouldAdd = force !== undefined ? force : !set.has(token)
                    if (shouldAdd) set.add(token)
                    else set.delete(token)
                    this.className = Array.from(set).join(' ')
                    return shouldAdd
                }
            }
        }
        get children(): CompareMockElement[] {
            return this.childNodes.filter((n): n is CompareMockElement => n.nodeType === 1)
        }
        get options(): CompareMockElement[] {
            return this.querySelectorAll('option')
        }
        selected = false
        defaultSelected = false
        get className(): string { return this.attributes.get('class') || '' }
        set className(v: string) {
            if (v) this.attributes.set('class', v)
            else this.attributes.delete('class')
        }
        setAttribute(k: string, v: string): void {
            const s = String(v)
            if (k === 'disabled') this.disabled = true
            else if (k === 'checked') this.checked = true
            else if (k === 'value') this.value = s
            this.attributes.set(k, s)
        }
        getAttribute(k: string): string | null { return this.attributes.has(k) ? this.attributes.get(k)! : null }
        removeAttribute(k: string): void {
            if (k === 'disabled') this.disabled = false
            else if (k === 'checked') this.checked = false
            this.attributes.delete(k)
        }
        querySelectorAll(selector: string): CompareMockElement[] {
            const out: CompareMockElement[] = []
            const cls = selector.startsWith('.') ? selector.slice(1) : null
            const attrMatch = selector.match(/^\[([a-z0-9-]+)="([^"]*)"\]$/i)
            const walk = (el: CompareMockElement) => {
                for (const child of el.children) {
                    const matched = cls
                        ? child.className.split(/\s+/).includes(cls)
                        : attrMatch
                            ? child.getAttribute(attrMatch[1]!) === attrMatch[2]
                            : child.tagName === selector.toUpperCase()
                    if (matched) out.push(child)
                    walk(child)
                }
            }
            walk(this)
            return out
        }
        querySelector(selector: string): CompareMockElement | null {
            return this.querySelectorAll(selector)[0] ?? null
        }
        click(): void {
            this.dispatchEvent({
                type: 'click',
                bubbles: true,
                cancelable: true,
                preventDefault: () => {},
                stopPropagation: () => {}
            })
        }
    }
    class CompareMockDoc {
        nodeType = 9
        documentElement: CompareMockElement
        body: CompareMockElement
        activeElement: CompareMockElement | null = null
        constructor() {
            this.documentElement = new CompareMockElement('html', this)
            this.body = new CompareMockElement('body', this)
            this.documentElement.appendChild(this.body)
            this.activeElement = this.body
        }
        createElement(t: string): CompareMockElement { return new CompareMockElement(t, this) }
        createElementNS(_ns: string, t: string): CompareMockElement { return new CompareMockElement(t, this) }
        createTextNode(text: string): CompareMockNode {
            const n = new CompareMockNode(3, this)
            n.nodeValue = text
            return n
        }
        contains(other: CompareMockNode | null): boolean { return this.documentElement.contains(other) }
        addEventListener(): void { /* noop */ }
        removeEventListener(): void { /* noop */ }
    }

    const g = globalThis as unknown as { document?: unknown; window?: unknown; Node?: unknown; HTMLElement?: unknown }
    const prevDoc = g.document
    const prevWin = g.window
    const prevNode = g.Node
    const prevEl = g.HTMLElement
    const mockDoc = new CompareMockDoc()
    const rootEl = mockDoc.createElement('div')
    mockDoc.body.appendChild(rootEl)
    g.document = mockDoc
    g.window = {
        document: mockDoc,
        HTMLIFrameElement: class MockHTMLIFrameElement {},
        getSelection: (): null => null,
        getComputedStyle: () => ({ display: 'none' }),
        addEventListener: () => {},
        removeEventListener: () => {},
        setTimeout: globalThis.setTimeout.bind(globalThis),
        clearTimeout: globalThis.clearTimeout.bind(globalThis),
        requestAnimationFrame: () => 1,
        cancelAnimationFrame: () => {}
    }
    g.Node = CompareMockNode
    g.HTMLElement = CompareMockElement

    const modelGroupA = new Group()
    modelGroupA.name = 'Assembly'
    const partA = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ color: 0x2563eb }))
    partA.name = '3005.dat'
    partA.userData['id'] = 'p-1'
    modelGroupA.add(partA)

    const modelGroupB = new Group()
    modelGroupB.name = 'Assembly'
    const partB = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ color: 0xf2cd37 }))
    partB.name = '3005.dat'
    partB.userData['id'] = 'p-1'
    modelGroupB.add(partB)

    try {
        let interactiveVariantSelection: VariantSelection | undefined
        ReactDOM.render(
            React.createElement(ProductVersionCompareContent, {
                productId: 'prod-1',
                versionIdParam: 'ver-3+ver-1',
                versions,
                uvrA: noNamedA,
                uvrB: noNamedB,
                isCompact: false,
                initialModels: { model: modelGroupA, compareModel: modelGroupB },
                renderViewport: ({ variantSelection }) => {
                    interactiveVariantSelection = variantSelection
                    return React.createElement('div', { className: 'stub-3d' })
                },
                onClose: () => {}
            }),
            rootEl as unknown as Element
        )
        await new Promise(resolve => setTimeout(resolve, 25))

        assert.ok(interactiveVariantSelection?.featureIds?.includes('ft_c_motor_light'))
        assert.equal(interactiveVariantSelection?.featureIds?.includes('ft_c_motor_heavy'), false)

        assert.equal(rootEl.querySelector('.model-tree-diff-hidden-banner'), null)
        assert.equal(rootEl.querySelector('.model-tree-diff-hidden-btn'), null)

        const changesAside = rootEl.querySelector('[aria-label="Changes"]')
        assert.ok(changesAside)
        const expandBtn = changesAside.querySelector('.sig-sidebar-expand-btn')
        const closeBtn = changesAside.querySelector('.sig-sidebar-close-btn')
        const rightBorderAside = rootEl.querySelector('.border-layout-right')
        assert.ok(expandBtn && closeBtn && rightBorderAside)
        const changesButtons = changesAside.querySelectorAll('button')
        assert.equal(changesButtons.length, 5)

        assert.equal(expandBtn.getAttribute('aria-expanded'), 'false')
        assert.equal(rightBorderAside.classList.contains('is-expanded'), false)
        expandBtn.click()
        await new Promise(resolve => setTimeout(resolve, 25))
        assert.equal(expandBtn.getAttribute('aria-expanded'), 'true')
        assert.ok(changesAside.classList.contains('is-expanded'))
        assert.ok(rightBorderAside.classList.contains('is-expanded'))
        expandBtn.click()
        await new Promise(resolve => setTimeout(resolve, 25))
        assert.equal(expandBtn.getAttribute('aria-expanded'), 'false')
        assert.equal(rightBorderAside.classList.contains('is-expanded'), false)

        const desktopChangesToggle = rootEl.querySelector('[title="Toggle Changes sidebar"]')
        assert.ok(desktopChangesToggle)
        assert.equal(desktopChangesToggle.getAttribute('aria-expanded'), 'true')
        closeBtn.click()
        await new Promise(resolve => setTimeout(resolve, 25))
        assert.equal(desktopChangesToggle.getAttribute('aria-expanded'), 'false')
        assert.ok(changesAside.classList.contains('is-closed'))
        assert.ok(rightBorderAside.classList.contains('collapsed'))
        desktopChangesToggle.click()
        await new Promise(resolve => setTimeout(resolve, 25))
        assert.equal(desktopChangesToggle.getAttribute('aria-expanded'), 'true')
        assert.equal(changesAside.classList.contains('is-closed'), false)

        const chevronToggle = changesAside.querySelector('.model-tree-toggle-btn')
        assert.ok(chevronToggle)
        assert.equal(chevronToggle.getAttribute('aria-expanded'), 'true')
        chevronToggle.click()
        await new Promise(resolve => setTimeout(resolve, 25))
        assert.equal(chevronToggle.getAttribute('aria-expanded'), 'false')
        chevronToggle.click()
        await new Promise(resolve => setTimeout(resolve, 25))
        assert.equal(chevronToggle.getAttribute('aria-expanded'), 'true')

        const nextBtn = rootEl.querySelector('.compare-options-next-btn')
        assert.ok(nextBtn)
        nextBtn.click()
        await new Promise(resolve => setTimeout(resolve, 25))

        assert.ok(interactiveVariantSelection?.featureIds?.includes('ft_c_motor_heavy'))
        assert.equal(interactiveVariantSelection?.featureIds?.includes('ft_c_motor_light'), false)

        // Compact mutual exclusion: Options toggle closes Changes, Changes toggle closes Options
        ReactDOM.render(
            React.createElement(ProductVersionCompareContent, {
                productId: 'prod-1',
                versionIdParam: 'ver-3+ver-1',
                versions,
                uvrA: noNamedA,
                uvrB: noNamedB,
                isCompact: true,
                onClose: () => {}
            }),
            rootEl as unknown as Element
        )
        await new Promise(resolve => setTimeout(resolve, 25))

        const optionsToggle = rootEl.querySelector('[title="Toggle Options sidebar"]')
        const changesToggle = rootEl.querySelector('[title="Toggle Changes sidebar"]')
        assert.ok(optionsToggle && changesToggle)
        assert.equal(optionsToggle.getAttribute('aria-expanded'), 'false')
        assert.equal(changesToggle.getAttribute('aria-expanded'), 'false')

        optionsToggle.click()
        await new Promise(resolve => setTimeout(resolve, 25))
        assert.equal(optionsToggle.getAttribute('aria-expanded'), 'true')
        assert.equal(changesToggle.getAttribute('aria-expanded'), 'false')

        changesToggle.click()
        await new Promise(resolve => setTimeout(resolve, 25))
        assert.equal(optionsToggle.getAttribute('aria-expanded'), 'false')
        assert.equal(changesToggle.getAttribute('aria-expanded'), 'true')

        // 6) Named variants subHeader sync (Named Variants present with ● indicator <-> Custom mix, plus disabled state without Named Variants)
        const namedA = JSON.parse(JSON.stringify(uvrDrone)) as CustomLDrawDocument
        const namedB = JSON.parse(JSON.stringify(uvrDrone)) as CustomLDrawDocument
        const battMedB = namedB.submodels.find(s => s.name === 'pt_lipo_850mAh.ldr')
        assert.ok(battMedB?.parts[0])
        battMedB.parts[0].color = '4'

        let namedVariantSelection: VariantSelection | undefined
        ReactDOM.render(
            React.createElement(ProductVersionCompareContent, {
                productId: 'prod-1',
                versionIdParam: 'ver-3+ver-1',
                versions,
                uvrA: namedA,
                uvrB: namedB,
                isCompact: false,
                renderViewport: ({ variantSelection }) => {
                    namedVariantSelection = variantSelection
                    return React.createElement('div', { className: 'stub-3d' })
                },
                onClose: () => {}
            }),
            rootEl as unknown as Element
        )
        await new Promise(resolve => setTimeout(resolve, 25))

        const variantsRegion = rootEl.querySelector('[aria-label="Named variants"]')
        assert.ok(variantsRegion)
        const topVariantSelect = rootEl.querySelector('[aria-label="Named variant"]')
        assert.ok(topVariantSelect)
        assert.equal(topVariantSelect.disabled, false)
        assert.ok(topVariantSelect.className.split(/\s+/).includes('compare-variants-select'))
        assert.ok(topVariantSelect.textContent.includes('Freestyle ●'))

        // Selecting a named variant via subHeader updates variantSelection and drops .is-custom-mix
        topVariantSelect.value = 'ct_freestyle'
        ReactTestUtils.Simulate.change(
            topVariantSelect as unknown as Element,
            { currentTarget: topVariantSelect, target: topVariantSelect } as unknown as ReactTestUtils.SyntheticEventData
        )
        await new Promise(resolve => setTimeout(resolve, 25))
        assert.equal(topVariantSelect.className.split(/\s+/).includes('is-custom-mix'), false)
        assert.equal(topVariantSelect.getAttribute('title'), 'Viewing design: Freestyle')
        assert.ok(namedVariantSelection?.featureIds?.includes('ft_c_batt_medium'))
        assert.ok(namedVariantSelection?.featureIds?.includes('ft_c_prop_medium'))

        // Toggling a single feature in Options panel turns subHeader into Custom mix (.is-custom-mix)
        const propLargeRadio = rootEl.querySelectorAll('input').find(el => el.getAttribute('aria-label') === 'Prop Large')
        assert.ok(propLargeRadio)
        ReactTestUtils.Simulate.change(propLargeRadio as unknown as Element)
        await new Promise(resolve => setTimeout(resolve, 25))
        assert.ok(topVariantSelect.className.split(/\s+/).includes('is-custom-mix'))
        assert.equal(topVariantSelect.getAttribute('title'), 'Unsaved custom mix')
        assert.ok(topVariantSelect.textContent.includes('Custom mix'))

        // Without Named Variants: subHeader <select> is disabled with clear empty label
        ReactDOM.render(
            React.createElement(ProductVersionCompareContent, {
                productId: 'prod-1',
                versionIdParam: 'ver-3+ver-1',
                versions,
                uvrA: noNamedA,
                uvrB: noNamedB,
                isCompact: false,
                onClose: () => {}
            }),
            rootEl as unknown as Element
        )
        await new Promise(resolve => setTimeout(resolve, 25))
        const disabledVariantSelect = rootEl.querySelector('[aria-label="Named variant"]')
        assert.ok(disabledVariantSelect)
        assert.equal(disabledVariantSelect.disabled, true)
        assert.ok(disabledVariantSelect.className.split(/\s+/).includes('is-custom-mix'))
        assert.equal(disabledVariantSelect.getAttribute('title'), 'No saved variants')
        assert.ok(disabledVariantSelect.textContent.includes('Custom mix (no saved variants)'))
    } finally {
        try {
            ReactDOM.unmountComponentAtNode(rootEl as unknown as Element)
        } finally {
            if (prevDoc === undefined) delete g.document; else g.document = prevDoc
            if (prevWin === undefined) delete g.window; else g.window = prevWin
            if (prevNode === undefined) delete g.Node; else g.Node = prevNode
            if (prevEl === undefined) delete g.HTMLElement; else g.HTMLElement = prevEl
        }
    }
})

test('ProductVersionMergeContent: SSR markup for guard, desktop result/split, compact, and tree diff', () => {
    const versions = makeVersions()
    const noopActions: MergeSessionActions = {
        setStage: () => {},
        resolveConflict: () => {},
        toggleStep: () => {},
        moveStep: () => {},
        undo: () => {},
        redo: () => {},
        focusConflict: () => {},
        inspectOperation: () => {},
        focusIn3D: () => {},
        setIsolateIn3D: () => {},
        setThumbnailsEnabled: () => {},
        requestThumbnail: () => {},
        retry: () => {},
        dismissReplayError: () => {}
    }

    const guardSelection = resolveMergeUrlSelection('ver-x', versions)
    const guardHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ProductVersionMergeContent, {
            productId: 'prod-1',
            versions,
            isCompact: false,
            selection: guardSelection,
            actions: noopActions,
            onRequestSave: () => {},
            onLeave: () => {}
        })
    )
    assert.ok(guardHtml.includes('merge-guard-view'))
    assert.ok(guardHtml.includes('merge-guard-actions'))
    assert.ok(guardHtml.includes('Back to models'))
    assert.equal(guardHtml.includes('border-layout-top'), false)
    assert.equal(guardHtml.includes('border-layout-close-btn'), false)
    assert.equal(guardHtml.includes('version-split-divider'), false)

    const singleGuardSelection = resolveMergeUrlSelection('ver-3', versions)
    const singleGuardHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ProductVersionMergeContent, {
            productId: 'prod-1',
            versions,
            isCompact: false,
            selection: singleGuardSelection,
            actions: noopActions,
            onRequestSave: () => {},
            onLeave: () => {}
        })
    )
    assert.ok(singleGuardHtml.includes('Choose Target Model'))
    assert.ok(singleGuardHtml.includes('Back to models'))

    const baseInsert = new InsertOperation(
        'op-base',
        'u1',
        'ver-1',
        10,
        ['part-1'],
        ['3001.dat'],
        ['16'],
        [new Vector3(0, 0, 0)],
        [new Euler(0, 0, 0)]
    )
    const colorA = new ColorOperation('op-a', 'u1', 'ver-3', 20, ['part-1'], ['16'], '14')
    const colorB = new ColorOperation('op-b', 'u2', 'ver-2', 30, ['part-1'], ['16'], '1')
    const plan = createMergePlan([
        [baseInsert, colorA],
        [baseInsert, colorB]
    ])
    const conflictIds = plan.conflicts.map(c => c.conflictId)
    const session: MergeSessionState = {
        plan,
        isLoading: false,
        stage: 'choices',
        focusedConflictId: conflictIds[0],
        inspectedOpId: undefined,
        isolateIn3D: false,
        reviewedConflictIds: [],
        canUndo: false,
        canRedo: false,
        thumbnails: {},
        thumbnailsEnabled: false,
        thumbnailsGenerating: false,
        partNameIndex: new Map(),
        uvrStatus: evaluateMergePlanUvrStatus(plan, null, null),
        saveGate: getMergeSaveGateState(conflictIds, []),
        friendlySaveStatus: 'Pick all choices first (1 open)',
        hasUnsavedChanges: false,
        activeBranchCount: 1,
        baseVersionLabel: 'v0.1.0',
        nextSemVer: { major: 0, minor: 4, patch: 0 },
        sceneTick: 1
    }
    const validSelection = resolveMergeUrlSelection('ver-3+ver-2', versions)

    const desktopHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ProductVersionMergeContent, {
            productId: 'prod-1',
            versions,
            isCompact: false,
            selection: validSelection,
            session,
            actions: noopActions,
            renderViewport: ({ viewMode, splitRatio }) => (
                React.createElement('div', { className: 'stub-3d' }, `${viewMode}:${Math.round(splitRatio * 100)}`)
            ),
            onRequestSave: () => {},
            onLeave: () => {}
        })
    )
    assert.ok(desktopHtml.includes('class="view border-layout desktop product-version-merge"'))
    assert.equal(desktopHtml.includes('border-layout-top'), false)
    assert.equal(desktopHtml.includes('border-layout-close-btn'), false)

    const stepsStart = desktopHtml.indexOf('aria-label="Steps sidebar"')
    const detailsStart = desktopHtml.indexOf('aria-label="Details sidebar"')
    const bottomStart = desktopHtml.indexOf('<footer class="border-layout-bottom merge-bottom-bar')
    assert.ok(stepsStart > -1 && detailsStart > stepsStart && bottomStart > detailsStart)

    const leftHtml = desktopHtml.slice(stepsStart, detailsStart)
    assert.ok(leftHtml.includes('sig-sidebar--size-wide'))
    assert.ok(leftHtml.includes('<h3>Combine</h3>'))
    assert.ok(leftHtml.includes('sig-sidebar-expand-btn'))
    assert.ok(leftHtml.includes('aria-expanded="false"'))
    assert.ok(leftHtml.includes('merge-wizard-stepper'))
    assert.ok(leftHtml.includes('role="tablist" aria-label="Combine progress"'))
    assert.ok(leftHtml.includes('sig-sidebar-search'))
    assert.ok(leftHtml.includes('role="tabpanel"'))
    assert.ok(leftHtml.includes('merge-conflict-card focused" role="button" tabIndex="0" aria-pressed="true"') || leftHtml.includes('merge-conflict-card focused" role="button" tabindex="0" aria-pressed="true"'))
    assert.ok(leftHtml.includes('class="merge-option-body" role="button" tabindex="0"'))

    const rightHtml = desktopHtml.slice(detailsStart, bottomStart)
    assert.ok(rightHtml.includes('<h3>Differences</h3>'))
    assert.ok(rightHtml.includes('sig-sidebar-expand-btn'))
    assert.ok(rightHtml.includes('aria-expanded="false"'))
    assert.ok(rightHtml.includes('merge-reference-picker'))
    assert.ok(rightHtml.includes('role="tablist" aria-label="Compare result against"'))
    assert.ok(rightHtml.includes('merge-actions-card'))
    assert.ok(rightHtml.includes('model-tree-diff-waiting'))
    assert.equal(rightHtml.includes('merge-inspector'), false)
    assert.equal(rightHtml.includes('Merge Summary'), false)

    assert.ok(desktopHtml.includes('class="stub-3d">result:50<'))
    assert.equal(desktopHtml.includes('role="slider"'), false)

    const bottomHtml = desktopHtml.slice(bottomStart)
    assert.ok(bottomHtml.includes('role="tablist" aria-label="3D viewport mode"'))
    assert.ok(bottomHtml.includes('title="Toggle Steps sidebar"'))
    assert.ok(bottomHtml.includes('aria-expanded="true" title="Toggle Steps sidebar"') || bottomHtml.includes('aria-expanded="true"'))
    assert.ok(bottomHtml.includes('title="Toggle Details sidebar"'))
    assert.match(bottomHtml, /<button[^>]*class="button fill green editor-icon-btn"[^>]*disabled=""/)
    assert.ok(bottomHtml.includes('<div class="app-toolbar is-embedded">'))
    assert.equal((bottomHtml.match(/role="toolbar"/g) || []).length, 1)
    assert.equal(desktopHtml.includes('Swap'), false)
    assert.equal(desktopHtml.includes('merge-toolbar'), false)

    const matchingHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ProductVersionMergeContent, {
            productId: 'prod-1',
            versions,
            isCompact: false,
            selection: validSelection,
            session: { ...session, stage: 'matching', inspectedOpId: 'op-a' },
            actions: noopActions,
            initialShowAllSteps: true,
            onRequestSave: () => {},
            onLeave: () => {}
        })
    )
    assert.ok(matchingHtml.includes('merge-step-card selected'))
    assert.ok(matchingHtml.includes('role="button" tabindex="0" aria-pressed="true"'))

    const splitHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ProductVersionMergeContent, {
            productId: 'prod-1',
            versions,
            isCompact: false,
            selection: validSelection,
            session,
            actions: noopActions,
            initialViewMode: 'split',
            renderViewport: ({ viewMode, splitRatio }) => (
                React.createElement('div', { className: 'stub-3d' }, `${viewMode}:${splitRatio}`)
            ),
            onRequestSave: () => {},
            onLeave: () => {}
        })
    )
    assert.ok(splitHtml.includes('role="slider"'))
    assert.ok(splitHtml.includes('aria-valuenow="50"'))
    assert.ok(splitHtml.includes('left:50%'))
    assert.ok(splitHtml.includes('type="range"'))
    assert.ok(splitHtml.includes('class="stub-3d">split:0.5<'))

    const groupResult = new Group()
    groupResult.name = 'Assembly'
    const resPart = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ color: 0x2563eb }))
    resPart.name = '3001.dat'
    resPart.userData['id'] = 'part-1'
    const resOnly = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ color: 0x111111 }))
    resOnly.name = '3004.dat'
    resOnly.userData['id'] = 'part-res-only'
    groupResult.add(resPart, resOnly)

    const groupRef = new Group()
    groupRef.name = 'Assembly'
    const refPart = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ color: 0x15803d }))
    refPart.name = '3001.dat'
    refPart.userData['id'] = 'part-1'
    refPart.position.set(10, 0, 0)
    const refOnly = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ color: 0x222222 }))
    refOnly.name = '3005.dat'
    refOnly.userData['id'] = 'part-ref-only'
    groupRef.add(refPart, refOnly)

    const diffHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ProductVersionMergeContent, {
            productId: 'prod-1',
            versions,
            isCompact: false,
            selection: validSelection,
            session,
            actions: noopActions,
            initialModels: { result: groupResult, reference: groupRef },
            onRequestSave: () => {},
            onLeave: () => {}
        })
    )
    const diffRightStart = diffHtml.indexOf('aria-label="Details sidebar"')
    const diffBottomStart = diffHtml.indexOf('<footer class="border-layout-bottom')
    assert.ok(diffRightStart > -1 && diffBottomStart > diffRightStart)
    const diffRightHtml = diffHtml.slice(diffRightStart, diffBottomStart)
    assert.ok(diffRightHtml.includes('Only in Result: 1'))
    assert.ok(diffRightHtml.includes('>Moved<'))

    const compactHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ProductVersionMergeContent, {
            productId: 'prod-1',
            versions,
            isCompact: true,
            selection: validSelection,
            session,
            actions: noopActions,
            onRequestSave: () => {},
            onLeave: () => {}
        })
    )
    assert.ok(compactHtml.includes('class="view border-layout compact product-version-merge"'))
    assert.ok(compactHtml.includes('aria-expanded="false" title="Toggle Steps sidebar"'))
    assert.ok(compactHtml.includes('aria-expanded="false" title="Toggle Details sidebar"'))
    assert.equal(compactHtml.includes('border-layout-backdrop'), false)
})

test('EditorToolbar: renders shared Toolbar, Save status, Undo/Redo, extraActions, embedded mode, and no abort button', () => {
    const standaloneHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(EditorToolbar, {
            canUndo: true,
            canRedo: false,
            canSave: true,
            pendingCount: 3,
            autoSaveStatus: 'saved',
            onSave: () => {},
            onUndo: () => {},
            onRedo: () => {},
            extraActions: React.createElement('button', { type: 'button', className: 'extra-sim-btn' }, 'Simulate')
        })
    )

    assert.ok(standaloneHtml.startsWith('<div class="app-toolbar editor-top-toolbar" role="toolbar" aria-label="Model editor toolbar">'))
    assert.ok(standaloneHtml.includes('class="app-toolbar-group" role="group"'))
    assert.ok(standaloneHtml.includes('class="app-toolbar-separator" role="separator" aria-orientation="vertical"'))
    assert.ok(standaloneHtml.includes('class="app-toolbar-spacer" aria-hidden="true"'))
    assert.ok(standaloneHtml.includes('class="app-toolbar-btn success editor-save-btn"'))
    assert.ok(standaloneHtml.includes('aria-label="Save Snapshot"'))
    assert.ok(standaloneHtml.includes('class="editor-count-badge" title="3 unsaved change(s)">3</span>'))
    assert.ok(standaloneHtml.includes('status-saved'))
    assert.ok(standaloneHtml.includes('✓ Auto-saved'))
    assert.ok(standaloneHtml.includes('aria-label="Undo"'))
    assert.ok(standaloneHtml.includes('disabled="" class="app-toolbar-btn" title="Redo next operation (Ctrl+Y)" aria-label="Redo"'))
    assert.ok(standaloneHtml.includes('class="app-toolbar-spacer"'))
    assert.ok(standaloneHtml.includes('class="app-toolbar-group editor-extra-actions"'))
    assert.ok(standaloneHtml.includes('class="extra-sim-btn">Simulate</button>'))
    assert.equal(standaloneHtml.includes('Leave editor'), false)

    const embeddedHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(EditorToolbar, {
            embedded: true,
            canUndo: false,
            canRedo: true,
            pendingCount: 0,
            onSave: () => {},
            onUndo: () => {},
            onRedo: () => {}
        })
    )
    assert.ok(embeddedHtml.startsWith('<div class="app-toolbar is-embedded editor-top-toolbar">'))
    assert.equal(embeddedHtml.includes('role="toolbar"'), false)
    assert.equal(embeddedHtml.includes('editor-autosave-pill'), false)
    assert.equal(embeddedHtml.includes('editor-count-badge'), false)
    assert.equal(embeddedHtml.includes('app-toolbar-spacer'), false)
    assert.equal(embeddedHtml.includes('editor-extra-actions'), false)
})

test('EditorBottomToolbar: renders shared Toolbar with Steps, Grid/Camera controls, Placement pill, Bricks & BorderLayout embedding', () => {
    const standaloneHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(EditorBottomToolbar, {
            isHistoryOpen: true,
            isPaletteOpen: false,
            visibleOpsCount: 4,
            displayLevel: 2,
            activePlacementBlock: '3001.dat',
            onToggleHistory: () => {},
            onTogglePalette: () => {},
            onGridUp: () => {},
            onGridDown: () => {},
            onResetGrid: () => {},
            onResetCamera: () => {},
            onCancelPlacement: () => {}
        })
    )

    assert.ok(standaloneHtml.startsWith('<div class="app-toolbar editor-bottom-toolbar" role="toolbar" aria-label="Model editor bottom toolbar">'))
    assert.ok(standaloneHtml.includes('class="app-toolbar-btn selected-compare" title="Toggle Steps &amp; Parts drawer" aria-label="Toggle Steps &amp; Parts drawer" aria-expanded="true"'))
    assert.ok(standaloneHtml.includes('>Steps<'))
    assert.ok(standaloneHtml.includes('class="editor-tab-badge">4</span>'))
    assert.ok(standaloneHtml.includes('class="app-toolbar-group editor-grid-group" role="group" aria-label="Grid and camera controls"'))
    assert.ok(standaloneHtml.includes('title="Insertion grid level: 2"'))
    assert.ok(standaloneHtml.includes('<strong>2</strong>'))
    assert.ok(standaloneHtml.includes('aria-label="Move insertion grid upwards"'))
    assert.ok(standaloneHtml.includes('aria-label="Move insertion grid downwards"'))
    assert.ok(standaloneHtml.includes('title="Reset insertion grid to level 0" aria-label="Reset insertion grid to level 0"'))
    assert.equal(standaloneHtml.includes('aria-label="Snap grid to highest part"'), false)
    assert.equal(standaloneHtml.includes('aria-label="Snap grid to lowest part"'), false)
    const gridGroupStart = standaloneHtml.indexOf('class="app-toolbar-group editor-grid-group"')
    const gridSepIndex = standaloneHtml.indexOf('class="app-toolbar-separator"', gridGroupStart)
    assert.ok(gridGroupStart >= 0 && gridSepIndex > gridGroupStart)
    const gridControlSection = standaloneHtml.slice(gridGroupStart, gridSepIndex)
    assert.equal(gridControlSection.match(/<button\b/g)?.length, 3)
    const resetGridSvg = ReactDOMServer.renderToStaticMarkup(React.createElement(ResetGridIcon))
    const resetCameraSvg = ReactDOMServer.renderToStaticMarkup(React.createElement(ResetCameraIcon))
    const rotateSvg = ReactDOMServer.renderToStaticMarkup(React.createElement(RotateIcon))
    assert.ok(resetGridSvg.includes('stroke="currentColor"'))
    assert.notEqual(resetGridSvg, resetCameraSvg)
    assert.notEqual(resetGridSvg, rotateSvg)
    assert.ok(gridControlSection.includes(resetGridSvg))
    assert.ok(standaloneHtml.includes('class="app-toolbar-separator" role="separator" aria-orientation="vertical"'))
    assert.ok(standaloneHtml.includes('aria-label="Reset camera"'))
    assert.ok(standaloneHtml.includes('class="editor-placement-pill"'))
    assert.ok(standaloneHtml.includes('Place 2×4 Brick'))
    assert.ok(standaloneHtml.includes('aria-label="Cancel placement mode"'))
    assert.ok(standaloneHtml.includes('class="app-toolbar-btn" title="Toggle Bricks &amp; Parts drawer" aria-label="Toggle Bricks &amp; Parts drawer" aria-expanded="false"'))
    assert.ok(standaloneHtml.includes('>Bricks<'))

    const shellHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(BorderLayout, {
            className: 'product-version-editor',
            topClassName: 'editor-toolbar',
            bottomClassName: 'editor-bottom-bar',
            topAriaLabel: 'Model editor toolbar',
            bottomAriaLabel: 'Model editor bottom toolbar',
            onClose: () => {},
            topBar: React.createElement(EditorToolbar, {
                embedded: true,
                canUndo: true,
                canRedo: false,
                pendingCount: 0,
                onSave: () => {},
                onUndo: () => {},
                onRedo: () => {}
            }),
            bottomBar: React.createElement(EditorBottomToolbar, {
                embedded: true,
                isHistoryOpen: false,
                isPaletteOpen: true,
                visibleOpsCount: 0,
                displayLevel: 0,
                onToggleHistory: () => {},
                onTogglePalette: () => {},
                onGridUp: () => {},
                onGridDown: () => {},
                onResetGrid: () => {},
                onResetCamera: () => {},
                onCancelPlacement: () => {}
            }),
            children: React.createElement('div', null, 'Viewport')
        })
    )

    assert.equal(shellHtml.match(/role="toolbar"/g)?.length, 2, 'BorderLayout + embedded top/bottom toolbars must not nest role="toolbar"')
    assert.ok(shellHtml.includes('<header class="border-layout-top editor-toolbar" role="toolbar" aria-label="Model editor toolbar"><div class="border-layout-top-content"><div class="app-toolbar is-embedded editor-top-toolbar">'))
    assert.ok(shellHtml.includes('<footer class="border-layout-bottom editor-bottom-bar" role="toolbar" aria-label="Model editor bottom toolbar"><div class="app-toolbar is-embedded editor-bottom-toolbar">'))
})

test('Docked drawers, fullscreen routing, and BorderLayout CSS/TSX contracts hold across Editor, Compare, and Merge', () => {
    const rootTsx = resolveFrontendSrcFile('scripts', 'components', 'Root.tsx')
    const headerContentTsx = resolveFrontendSrcFile('scripts', 'components', 'layout', 'AppHeaderContent.tsx')
    const productTsx = resolveFrontendSrcFile('scripts', 'components', 'routers', 'Product.tsx')
    const historyDrawerTsx = resolveFrontendSrcFile('scripts', 'components', 'editor', 'HistoryTreeDrawer.tsx')
    const paletteDrawerTsx = resolveFrontendSrcFile('scripts', 'components', 'editor', 'PartPaletteDrawer.tsx')
    const editorTsx = resolveFrontendSrcFile('scripts', 'components', 'views', 'ProductVersionEditor.tsx')
    const editorUvrTsx = resolveFrontendSrcFile('scripts', 'components', 'uvr', 'ProductVersionEditorWithUvr.tsx')
    const simulationPanelTsx = resolveFrontendSrcFile('scripts', 'components', 'editor', 'SimulationPanel.tsx')
    const compareContentTsx = resolveFrontendSrcFile('scripts', 'components', 'views', 'ProductVersionCompareContent.tsx')
    const mergeTsx = resolveFrontendSrcFile('scripts', 'components', 'views', 'ProductVersionMerge.tsx')

    const rootCss = resolveFrontendSrcFile('styles', 'root.css')
    const borderCss = resolveFrontendSrcFile('styles', 'widgets', 'BorderLayout.css')
    const compareCss = resolveFrontendSrcFile('styles', 'views', 'ProductVersionCompare.css')
    const editorCss = resolveFrontendSrcFile('styles', 'views', 'ProductVersionEditor.css')
    const mergeCss = resolveFrontendSrcFile('styles', 'views', 'ProductVersionMerge.css')

    // Routing & CSS imports: AppHeader stays mounted on fullscreen workbench routes while ProductNavTabs stay hidden
    assert.ok(rootTsx.includes('<AppHeader/>'))
    assert.equal(rootTsx.includes('!isFullscreenWorkbenchPath(pathname) && <AppHeader/>'), false)
    assert.equal(headerContentTsx.includes('if (isFullscreenRoute(pathname))'), false)
    assert.ok(productTsx.includes('!isFullscreenWorkbenchPath(pathname) && <ProductNavTabs/>'))
    assert.ok(productTsx.includes('/products/:productId/versions/:versionId/compare'))
    assert.ok(productTsx.includes('path="/products/:productId/versions/:versionId/variants"'))
    assert.ok(productTsx.includes("params.set('tab', 'tree')"))
    assert.ok(productTsx.includes('component={ProductVersionEditorWithUvr}'))
    assert.equal(productTsx.includes('ProductVersionVariant'), false)
    assert.match(borderCss, /main\.view\.border-layout\s*\{[^}]*flex:\s*1 1 0%;[^}]*min-height:\s*0;/s)
    assert.ok(rootCss.includes('@import url(./widgets/BorderLayout.css);'))
    assert.ok(rootCss.includes('@import url(./views/ProductVersionCompare.css);'))
    assert.ok(rootCss.includes('@import url(./components/uvr-feature-tree.css);'))
    assert.equal(rootCss.includes('ProductVersionVariant.css'), false)

    // Docked drawers stay DOM-mounted inside BorderLayout sidebars
    assert.ok(historyDrawerTsx.includes('docked?: boolean'))
    assert.ok(historyDrawerTsx.includes('if (!isOpen && !embeddedInSheet && !docked)'))
    assert.ok(historyDrawerTsx.includes("${docked ? 'docked' : ''}"))
    assert.ok(paletteDrawerTsx.includes('docked?: boolean'))
    assert.ok(paletteDrawerTsx.includes('if (!isOpen && !embeddedInSheet && !docked)'))
    assert.ok(paletteDrawerTsx.includes("${docked ? 'docked' : ''}"))

    // Editor & Merge migrated to BorderLayout, moved top toolbar into AppHeader portal, and cleaned up legacy HUD/rail/sheet/footer
    assert.ok(editorTsx.includes('<BorderLayout'))
    assert.ok(editorTsx.includes('useCompactLayout()'))
    assert.ok(editorTsx.includes('rightPassthrough={isDraggingNewPart}'))
    assert.equal(editorTsx.includes('editor-bottom-sheet'), false)
    assert.equal(editorTsx.includes('editor-landscape-rail'), false)
    assert.equal(editorTsx.includes('topBar='), false)
    assert.equal(editorTsx.includes('topClassName='), false)
    assert.equal(editorTsx.includes('topAriaLabel='), false)
    assert.equal(editorTsx.includes('onClose={handleAbort}'), false)
    assert.equal(editorTsx.includes('handleAbort'), false)
    assert.equal(editorTsx.includes('closeTitle='), false)
    assert.equal(editorTsx.includes('closeAriaLabel='), false)
    assert.ok(editorTsx.includes('createPortal'))
    assert.ok(editorTsx.includes('useOptionalHeaderWorkbench'))
    assert.ok(editorTsx.includes('editor-header-toolbar'))

    assert.equal(editorUvrTsx.includes('extraToolbarActions'), false)
    assert.equal(editorUvrTsx.includes('uvr-toolbar-switch'), false)
    assert.equal(editorUvrTsx.includes('Show All'), false)

    assert.ok(historyDrawerTsx.includes("label: 'Parts'"))
    assert.ok(historyDrawerTsx.includes("ariaLabel='Steps and parts'"))
    assert.ok(editorTsx.includes("leftAriaLabel='Steps and parts sidebar'"))

    assert.equal(simulationPanelTsx.includes('extraToolbarActions'), false)
    assert.equal(simulationPanelTsx.includes('fem-toolbar-btn'), false)
    assert.equal(simulationPanelTsx.includes('fem-toolbar-dot'), false)
    assert.ok(simulationPanelTsx.includes("label: 'Simulations'"))
    assert.ok(simulationPanelTsx.includes('extraPaletteTabs:'))
    assert.equal(simulationPanelTsx.includes('extraHistoryTabs:'), false)
    assert.ok(simulationPanelTsx.includes('Run Strength Test'))

    assert.ok(paletteDrawerTsx.includes("className='editor-palette-colors'"))
    assert.ok(paletteDrawerTsx.includes('headerActions={extraHeaderSlot}'))
    assert.ok(editorCss.includes('main.view.product-version-editor .editor-palette-colors'))
    assert.ok(/main\.view\.product-version-editor\s+\.editor-quick-colors\s*\{[^}]*flex-wrap:\s*nowrap;[^}]*overflow:\s*hidden;/s.test(editorCss))
    assert.equal(/\.editor-quick-colors\s*\{[^}]*flex-wrap:\s*wrap;/s.test(editorCss), false)
    assert.equal(/\.editor-quick-colors\s*\{[^}]*overflow-x:\s*auto;/s.test(editorCss), false)
    assert.ok(editorCss.includes('main.view.product-version-editor .editor-palette-drawer .sig-sidebar-subheader'))
    assert.ok(editorTsx.includes('rightSize={activeResolvedPaletteTab === FEM_SIMULATION_TAB_ID ? \'wide\' : \'standard\'}'))
    assert.ok(editorTsx.includes("urlQuery.tab === FEM_SIMULATION_TAB_ID"))
    assert.equal(simulationPanelTsx.includes('Will it hold?'), false)

    const mergeContentTsx = resolveFrontendSrcFile('scripts', 'components', 'views', 'ProductVersionMergeContent.tsx')
    assert.ok(mergeTsx.includes('<ProductVersionMergeContent'))
    assert.ok(mergeTsx.includes('useCompactLayout()'))
    assert.ok(mergeTsx.includes('resolveMergeUrlSelection(versionId, versions)'))
    assert.ok(mergeTsx.includes('const { goBack, push, replace } = useAsyncHistory()'))
    assert.ok(mergeTsx.includes('/products/${productId}/versions/${source.versionId}+${target.versionId}/merge'))
    assert.ok(mergeTsx.includes('compareModel={'))
    assert.ok(mergeContentTsx.includes('<BorderLayout'))
    assert.ok(mergeContentTsx.includes("leftSize='wide'"))
    assert.ok(mergeContentTsx.includes('<SignatureSidebar'))
    assert.ok(mergeContentTsx.includes('<SignatureTabs'))
    assert.ok(mergeContentTsx.includes('<SignatureTabPanel'))
    assert.equal(mergeContentTsx.includes('topBar='), false)
    const mergeBorderLayoutTags = mergeContentTsx.match(/<BorderLayout[\s\S]*?>/g) ?? []
    assert.ok(mergeBorderLayoutTags.length >= 2)
    for (const tag of mergeBorderLayoutTags) {
        assert.equal(tag.includes('onClose={'), false)
    }
    assert.ok(mergeContentTsx.includes('<ModelTreeDiff'))
    assert.ok(mergeContentTsx.includes('version-split-stage'))
    assert.ok(mergeContentTsx.includes('clampSplitRatio'))
    assert.ok(mergeContentTsx.includes('orderVersionsChronological(visibleVersions)'))
    assert.ok(mergeContentTsx.includes('computeColor(chronologicalVersions)'))
    assert.ok(mergeContentTsx.includes('<ProductVersionMergeModal'))
    assert.ok(mergeContentTsx.includes('merge-guard-view'))
    assert.ok(mergeContentTsx.includes('merge-guard-actions'))
    assert.ok(mergeContentTsx.includes('Choose Target Model'))
    assert.ok(mergeContentTsx.includes('Back to models'))
    assert.equal(mergeContentTsx.includes('merge-inspector-panel'), false)
    assert.equal(mergeContentTsx.includes('Merge Inspector'), false)
    assert.equal(mergeContentTsx.includes('merge-toolbar'), false)
    assert.equal(mergeContentTsx.includes('guidedMode'), false)
    for (const src of [mergeTsx, mergeContentTsx]) {
        assert.equal(src.includes('Swap'), false)
        assert.equal(src.includes('compare-swap-btn'), false)
        assert.equal(src.includes('merge-pick'), false)
        assert.equal(src.includes('ProductFooter'), false)
        assert.equal(src.includes('workbench-landscape-rail'), false)
        assert.equal(src.includes('merge-preview-hud'), false)
    }

    // Compare omits redundant BorderLayout topBar, compare-context-bar, and Changes header/body buttons (tree-only edge-to-edge)
    assert.ok(compareContentTsx.includes('<SignatureSidebar'))
    assert.ok(compareContentTsx.includes('<ProductVersionCompareModal'))
    assert.equal(compareContentTsx.includes('compare-context-bar'), false)
    assert.ok(compareContentTsx.includes('compare-guard-view'))
    const compareRightStart = compareContentTsx.indexOf('const rightSidebar = (')
    const compareBottomStart = compareContentTsx.indexOf('const bottomBar = (')
    const compareReturnStart = compareContentTsx.indexOf('return (', compareBottomStart)
    const compareViewportStart = compareContentTsx.indexOf("<div className='compare-viewport'>", compareReturnStart)
    assert.ok(compareRightStart > -1 && compareBottomStart > compareRightStart && compareReturnStart > compareBottomStart && compareViewportStart > compareReturnStart)
    assert.equal(compareContentTsx.slice(compareRightStart, compareBottomStart).includes('<SignatureTabs'), false)
    const compareBottomSlice = compareContentTsx.slice(compareBottomStart, compareReturnStart)
    assert.equal(compareBottomSlice.includes('<SignatureTabs'), false)
    assert.equal(compareBottomSlice.includes('compare-display-mode'), false)
    const compareTopbarSlice = compareContentTsx.slice(compareReturnStart, compareViewportStart)
    assert.ok(compareTopbarSlice.includes('compare-viewport-topbar'))
    assert.ok(compareTopbarSlice.includes('<SignatureTabs'))
    assert.ok(compareTopbarSlice.includes("idPrefix='compare-display-mode'"))
    assert.equal(compareContentTsx.includes('<SignatureSidebarSearch'), false)
    assert.equal(compareContentTsx.includes('<SignatureSidebarEmpty'), false)
    assert.equal(compareContentTsx.includes('compare-version-list'), false)
    assert.equal(compareContentTsx.includes('topBar='), false)
    assert.equal(compareContentTsx.includes('compare-toolbar-meta'), false)
    assert.equal(compareContentTsx.includes('activeDetailTab'), false)
    assert.equal(compareContentTsx.includes('compare-detail-card'), false)
    assert.equal(compareContentTsx.includes('renderModelGraph'), false)
    assert.ok(compareContentTsx.includes('<ModelTreeDiff'))
    assert.ok(compareContentTsx.includes('collapseOneSidedSubtrees={true}'))
    assert.ok(compareContentTsx.includes('treeOnly={true}'))
    assert.equal(compareContentTsx.includes('compare-slot-btn'), false)
    assert.equal(compareContentTsx.includes('compare-swap-btn'), false)
    assert.equal(compareContentTsx.includes('compare-diff-pair-badges'), false)
    assert.equal(compareContentTsx.includes('version.modelType'), false)
    assert.equal(compareContentTsx.includes('compare-version-dot'), false)
    assert.equal(compareContentTsx.includes('ProductUserPicture'), false)
    assert.equal(compareContentTsx.includes('ProductUserName'), false)
    assert.ok(compareContentTsx.includes('badge version-badge'))
    assert.equal(compareContentTsx.includes('handleSwap'), false)
    assert.ok(compareContentTsx.includes("closeLabel='Close Changes sidebar'"))
    assert.ok(compareContentTsx.includes('expanded={!isCompact && rightExpanded}'))
    assert.ok(compareContentTsx.includes('rightExpanded={!isCompact && rightExpanded}'))
    assert.ok(compareContentTsx.includes('onExpandToggle={() => setRightExpanded(prev => !prev)}'))

    const compareTsx = resolveFrontendSrcFile('scripts', 'components', 'views', 'ProductVersionCompare.tsx')
    assert.ok(compareTsx.includes('useCompareSelection'))
    assert.ok(compareTsx.includes('isUvrLoading'))
    assert.ok(compareTsx.includes('compare-viewport-loading'))
    assert.ok(compareTsx.includes('variantSelection={variantSelection}'))
    assert.ok(compareTsx.includes('selected={selected}'))
    assert.ok(compareTsx.includes('compareSelected={compareSelected}'))
    assert.equal(compareTsx.includes('variantCollage={true}'), false)

    const versionView3dTsx = resolveFrontendSrcFile('scripts', 'components', 'widgets', 'VersionView3D.tsx')
    const fileView3dTsx = resolveFrontendSrcFile('scripts', 'components', 'widgets', 'FileView3D.tsx')
    assert.ok(versionView3dTsx.includes('compareSelected?: string[]'))
    assert.ok(versionView3dTsx.includes('compareSelected={props.compareSelected}'))
    assert.ok(fileView3dTsx.includes('compareSelected?: string[]'))
    assert.ok(fileView3dTsx.includes('const isCompareView = Boolean(props.comparePath)'))
    assert.ok(fileView3dTsx.includes('isCompareView ? undefined : function(object)'))
    assert.ok(fileView3dTsx.includes('isCompareView ? undefined : function()'))
    assert.ok(fileView3dTsx.includes('compareSelected={props.compareSelected}'))

    assert.ok(compareCss.includes('.compare-viewport-loading'))
    assert.ok(compareCss.includes('.compare-options-panel'))
    assert.ok(compareCss.includes('.compare-variants-toolbar'))
    assert.ok(compareCss.includes('.compare-variants-select'))
    assert.ok(compareCss.includes('.compare-options-groups.model-tree'))
    assert.ok(compareCss.includes('.compare-options-toggle-btn'))
    assert.ok(compareCss.includes('.model-tree-diff-hidden-banner'))

    // CSS contracts: far-right Close button, compact overlays, >=44px touch targets, non-wrapping toolbars
    assert.ok(/\.border-layout-close-btn\s*\{[^}]*margin-left:\s*auto;/s.test(borderCss))
    assert.ok(/\.border-layout-top-content\s*\{[^}]*flex-wrap:\s*nowrap;/s.test(borderCss))
    assert.ok(/\.border-layout-bottom\s*\{[^}]*flex-wrap:\s*nowrap;/s.test(borderCss))
    assert.ok(/\.border-layout-sidebar\.collapsed\s*\{[^}]*width:\s*0;[^}]*visibility:\s*hidden;/s.test(borderCss))
    assert.ok(/\.border-layout-close-btn,\s*\n\s*main\.view\.border-layout \.border-layout-toggle-btn\s*\{[^}]*min-width:\s*44px;\s*\n\s*height:\s*44px;\s*\n\s*min-height:\s*44px;/s.test(borderCss))
    assert.ok(borderCss.includes('main.view.border-layout > .border-layout-middle > div'))
    assert.ok(borderCss.includes('main.view.border-layout:not(.product-split-view) > .border-layout-middle > aside.border-layout-sidebar.open.is-expanded'))
    assert.ok(borderCss.includes('main.view.border-layout:not(.product-split-view) > .border-layout-middle > aside.border-layout-sidebar.open:has(> .border-layout-sidebar-inner > .sig-sidebar.is-expanded)'))
    assert.ok(compareCss.includes('.version-split-divider'))
    assert.ok(compareCss.includes('.compare-sidebar-actions'))
    assert.ok(compareCss.includes('.compare-diff-pair-badges'))
    assert.ok(compareCss.includes('.model-tree-diff'))
    assert.equal(compareCss.includes('.compare-version-dot'), false)
    assert.equal(compareCss.includes('.compare-version-tag'), false)
    assert.equal(compareCss.includes('.compare-version-list'), false)
    assert.equal(compareCss.includes('.compare-version-item'), false)
    assert.equal(compareCss.includes('.compare-version-heading'), false)
    assert.equal(compareCss.includes('.compare-version-author'), false)
    assert.equal(compareCss.includes('.compare-context-bar'), false)
    assert.equal(compareCss.includes('.compare-context-model'), false)
    assert.equal(compareCss.includes('.compare-context-meta'), false)
    assert.equal(compareCss.includes('.compare-context-actions'), false)
    assert.ok(compareCss.includes('main.view.product-version-compare .compare-split-controls > .badge.version-badge'))
    assert.match(compareCss, /main\.view\.product-version-compare\s+\.compare-details-body\s*\{[^}]*gap:\s*0;\s*\n\s*padding:\s*0;/s)
    assert.match(compareCss, /main\.view\.product-version-compare\s+\.model-tree-diff\.is-tree-only\s+\.model-tree-diff-tree-scroll\s*\{[^}]*border:\s*0;\s*\n\s*border-radius:\s*0;/s)
    assert.equal(compareCss.includes('cursor: default'), false)
    assert.ok(compareCss.includes('main.view.product-version-compare .model-tree-diff-row.status-only-a:not(.is-selected)'))
    assert.ok(compareCss.includes('main.view.product-version-compare .model-tree-diff-row.status-only-b:not(.is-selected)'))
    assert.ok(compareCss.includes('main.view.product-version-compare .model-tree-diff-row.status-modified.has-own-changes:not(.is-selected)'))
    assert.match(compareCss, /main\.view\.product-version-compare\s+\.model-tree-diff-row\.is-selected,[\s\S]*?background:\s*var\(--accent-info-bg-hover\);\s*\n\s*border-color:\s*var\(--accent-info-border-strong\);\s*\n\s*box-shadow:\s*inset 0 0 0 1px var\(--accent-info-border-strong\);/)
    assert.ok(compareCss.includes('.compare-empty-actions'))
    assert.equal(compareCss.includes('.compare-detail-card'), false)
    assert.equal(compareCss.includes('.compare-detail-stats'), false)
    assert.equal(compareCss.includes('.compare-details-graph'), false)
    assert.equal(compareCss.includes('.compare-toolbar-meta'), false)
    assert.equal(compareCss.includes('.compare-toolbar-title'), false)
    assert.equal(compareCss.includes('.compare-toolbar-vs'), false)
    assert.equal(compareCss.includes('.compare-toolbar-actions'), false)
    assert.ok(editorCss.includes('.editor-drawer.docked'))
    assert.ok(editorCss.includes('header.app-header .editor-header-toolbar'))
    assert.ok(editorTsx.includes("className='editor-draft-banner'"))
    assert.ok(editorTsx.includes("className='editor-draft-message'"))
    assert.ok(editorTsx.includes("className='editor-draft-actions'"))
    assert.ok(editorTsx.includes("className='button fill blue editor-draft-btn'"))
    assert.ok(editorTsx.includes("className='button stroke gray editor-draft-btn'"))
    assert.match(editorCss, /main\.view\.product-version-editor\s+\.editor-draft-banner\s*\{[^}]*flex-wrap:\s*nowrap;[^}]*height:\s*calc\(2\.25rem \+ var\(--space-lg\) \+ 1px\);\s*\n\s*min-height:\s*calc\(2\.25rem \+ var\(--space-lg\) \+ 1px\);\s*\n\s*padding:\s*var\(--space-sm\) var\(--space-lg\);[^}]*line-height:\s*1\.25;\s*\n\s*box-sizing:\s*border-box;/s)
    assert.match(editorCss, /main\.view\.product-version-editor\s+\.editor-draft-banner\s+\.editor-draft-message\s*\{[^}]*min-width:\s*0;\s*\n\s*overflow:\s*hidden;\s*\n\s*text-overflow:\s*ellipsis;\s*\n\s*white-space:\s*nowrap;\s*\n\s*line-height:\s*1\.25;/s)
    assert.match(editorCss, /main\.view\.product-version-editor\s+\.editor-draft-banner\s+\.editor-draft-actions\s*\{[^}]*flex:\s*0 0 auto;\s*\n\s*display:\s*inline-flex;/s)
    assert.match(editorCss, /main\.view\.product-version-editor\s+\.editor-draft-banner\s+\.editor-draft-btn\s*\{[^}]*height:\s*2\.25rem;\s*\n\s*min-height:\s*2\.25rem;\s*\n\s*padding:\s*0 var\(--space-lg\);[^}]*line-height:\s*1\.25;[^}]*box-sizing:\s*border-box;/s)
    assert.match(editorCss, /max-width:\s*1023px[^@]*main\.view\.product-version-editor\s+\.editor-draft-banner\s*\{[^}]*height:\s*calc\(44px \+ var\(--space-lg\) \+ 1px\);\s*\n\s*min-height:\s*calc\(44px \+ var\(--space-lg\) \+ 1px\);\s*\n\s*padding:\s*var\(--space-sm\);/s)
    assert.match(editorCss, /max-width:\s*1023px[^@]*main\.view\.product-version-editor\s+\.editor-draft-banner\s+\.editor-draft-btn[^}]*\{[^}]*height:\s*44px;\s*\n\s*min-height:\s*44px;/s)
    assert.match(editorCss, /max-width:\s*639px[^@]*main\.view\.product-version-editor\s+\.editor-draft-banner\s*\{[^}]*font-size:\s*var\(--font-size-sm\);/s)
    assert.match(editorCss, /max-width:\s*639px[^@]*main\.view\.product-version-editor\s+\.editor-draft-banner\s+\.editor-draft-btn\s*\{[^}]*padding:\s*0 var\(--space-sm\);/s)
    assert.ok(editorTsx.includes("className='editor-auth-banner'"))
    assert.ok(editorTsx.includes("className='editor-auth-message'"))
    assert.ok(editorTsx.includes("className='button fill green editor-auth-cta'"))
    assert.match(editorCss, /main\.view\.product-version-editor\s+\.editor-auth-banner\s*\{[^}]*flex-wrap:\s*nowrap;[^}]*height:\s*calc\(2\.25rem \+ var\(--space-lg\) \+ 1px\);\s*\n\s*min-height:\s*calc\(2\.25rem \+ var\(--space-lg\) \+ 1px\);\s*\n\s*padding:\s*var\(--space-sm\) var\(--space-lg\);[^}]*box-sizing:\s*border-box;/s)
    assert.match(editorCss, /main\.view\.product-version-editor\s+\.editor-auth-banner\s+\.editor-auth-message\s*\{[^}]*min-width:\s*0;\s*\n\s*overflow:\s*hidden;\s*\n\s*text-overflow:\s*ellipsis;\s*\n\s*white-space:\s*nowrap;/s)
    assert.match(editorCss, /main\.view\.product-version-editor\s+\.editor-auth-banner\s+\.editor-auth-cta\s*\{[^}]*height:\s*2\.25rem;\s*\n\s*min-height:\s*2\.25rem;[^}]*box-sizing:\s*border-box;/s)
    assert.match(editorCss, /max-width:\s*1023px[^@]*main\.view\.product-version-editor\s+\.editor-auth-banner\s*\{[^}]*height:\s*calc\(44px \+ var\(--space-lg\) \+ 1px\);\s*\n\s*min-height:\s*calc\(44px \+ var\(--space-lg\) \+ 1px\);\s*\n\s*padding:\s*var\(--space-sm\);/s)
    assert.match(editorCss, /max-width:\s*1023px[^@]*main\.view\.product-version-editor\s+\.editor-auth-banner\s+\.editor-auth-cta[^}]*\{[^}]*height:\s*44px;\s*\n\s*min-height:\s*44px;/s)
    assert.equal(editorCss.includes('.editor-bottom-sheet'), false)
    assert.equal(editorCss.includes('.editor-landscape-rail'), false)
    assert.equal(editorCss.includes('.uvr-toolbar-switch'), false)
    assert.equal(editorCss.includes('.fem-toolbar-dot'), false)
    assert.equal(editorCss.includes('.fem-toolbar-btn'), false)
    assert.equal(editorCss.includes('.editor-toolbar'), false)
    assert.ok(mergeCss.includes('.merge-left-panel'))
    assert.ok(mergeCss.includes('.merge-bottom-stepper'))
    assert.ok(mergeCss.includes('.merge-viewport'))
    assert.ok(mergeCss.includes('.merge-actions-card'))
    assert.ok(mergeCss.includes('.merge-reference-picker'))
    assert.equal(mergeCss.includes('.merge-inspector-panel'), false)
    assert.equal(mergeCss.includes('.merge-toolbar'), false)
    assert.equal(mergeCss.includes('.merge-version-pill'), false)
    assert.ok(/main\.view\.product-version-merge\s+\.merge-guard-actions\s*\{[^}]*display:\s*flex;[^}]*flex-wrap:\s*wrap;[^}]*justify-content:\s*center;/s.test(mergeCss))
    assert.equal(mergeCss.includes('.merge-preview-hud'), false)
    assert.ok(compareCss.includes('main.view.product-version-merge .version-split-divider'))
    assert.ok(compareCss.includes('main.view.product-version-merge .model-tree-diff'))
    assert.ok(compareCss.includes('main.view.product-version-merge .sig-sidebar-header'))
    assert.match(compareCss, /main\.view\.product-version-compare\s+\.sig-sidebar-header,\s*\nmain\.view\.product-version-merge\s+\.sig-sidebar-header\s*\{[^}]*height:\s*auto;\s*\n\s*flex-wrap:\s*wrap;/s)
    assert.equal(compareCss.includes('.compare-slot-tabs'), false)
    assert.equal(compareCss.includes('.compare-slot-btn'), false)
    assert.equal(compareCss.includes('.compare-swap-btn'), false)
    assert.equal(compareCss.includes('--model-tree-diff-connector-top'), false)
    assert.equal(compareCss.includes('.model-tree-diff-toggle-spacer'), false)
    assert.equal(compareCss.includes('.model-tree-diff-item'), false)
    assert.ok(compareCss.includes('ul.model-tree-list.model-tree-diff-list'))
    assert.match(compareCss, /ul\.model-tree-list\.model-tree-diff-list\.root\s*\{[^}]*box-sizing:\s*border-box;\s*\n\s*min-width:\s*100%;\s*\n\s*width:\s*fit-content;\s*\n\s*padding:\s*var\(--space-lg\);/s)
    assert.match(compareCss, /\.model-tree-diff-row\s*\{[^}]*flex-wrap:\s*nowrap;[^}]*white-space:\s*nowrap;/s)
    assert.match(compareCss, /max-width:\s*1023px[^@]*\.model-tree-diff\s*\{[^}]*--model-tree-toggle-size:\s*2\.75rem;/s)
    assert.equal(compareCss.includes('.compare-sidebar-panel'), false)
    assert.equal(compareCss.includes('.compare-sidebar-header'), false)
    assert.equal(/\.merge-wizard-stepper\s*\{[^}]*flex-wrap:\s*wrap;/s.test(mergeCss), false)
    assert.equal(/\.merge-reference-picker\s*\{[^}]*flex-wrap:\s*wrap;/s.test(mergeCss), false)
})

test('ContextualSelectionBar & ColorSwatchPopover: use shared Toolbar primitives and non-wrapping overlay CSS contracts', () => {
    const emptyHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ContextualSelectionBar, {
            selectedCount: 0,
            onSelectColor: () => {},
            onDuplicate: () => {},
            onDelete: () => {},
            onClearSelection: () => {}
        })
    )
    assert.equal(emptyHtml, '')

    const redMaterial = new MeshBasicMaterial({ color: 0xdc2626 })
    redMaterial.name = 'Bright Red'

    const singleHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ContextualSelectionBar, {
            selectedCount: 1,
            selectedPartLabel: '2x4 Brick',
            availableMaterials: [redMaterial],
            selectedMaterial: redMaterial,
            onSelectColor: () => {},
            onDuplicate: () => {},
            onDelete: () => {},
            onClearSelection: () => {}
        })
    )

    assert.ok(singleHtml.startsWith('<div class="app-toolbar editor-contextual-bar" role="toolbar" aria-label="Selected part actions">'))
    assert.ok(singleHtml.includes('class="app-toolbar-group editor-selection-summary-group" role="group" aria-label="Selected part"'))
    assert.ok(singleHtml.includes('class="editor-selection-badge" title="2x4 Brick">2x4 Brick</span>'))
    assert.ok(singleHtml.includes('class="app-toolbar-separator editor-selection-summary-separator" role="separator" aria-orientation="vertical"'))
    assert.ok(singleHtml.includes('class="app-toolbar-group" role="group" aria-label="Part editing actions"'))
    assert.ok(singleHtml.includes('class="app-toolbar-btn editor-swatch-trigger" title="Change selected part color: Bright Red" aria-expanded="false" aria-haspopup="dialog"'))
    assert.ok(singleHtml.includes('class="editor-swatch-dot" style="background-color:rgb(220,38,38)"'))
    assert.ok(singleHtml.includes('<span class="app-toolbar-btn-label">Color</span>'))
    assert.ok(singleHtml.includes('class="app-toolbar-btn info" title="Duplicate selection (Ctrl+C / Ctrl+V)" aria-label="Duplicate selection"'))
    assert.ok(singleHtml.includes('<span class="app-toolbar-btn-label">Duplicate</span>'))
    assert.ok(singleHtml.includes('class="app-toolbar-btn danger" title="Delete selection (Del)" aria-label="Delete selection"'))
    assert.ok(singleHtml.includes('<span class="app-toolbar-btn-label">Delete</span>'))
    assert.equal(singleHtml.includes('editor-contextual-extra-actions'), false)
    assert.ok(singleHtml.includes('class="app-toolbar-group" role="group" aria-label="Selection controls"'))
    assert.ok(singleHtml.includes('class="app-toolbar-btn subtle" title="Clear selection (Esc)" aria-label="Clear selection"'))

    const withExtrasHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ContextualSelectionBar, {
            selectedCount: 2,
            selectedMaterial: redMaterial,
            onSelectColor: () => {},
            onDuplicate: () => {},
            onDelete: () => {},
            onClearSelection: () => {},
            extraActions: React.createElement(
                React.Fragment,
                null,
                React.createElement(ToolbarButton, {
                    label: 'Pinned ✓',
                    icon: React.createElement(PinIcon),
                    active: true,
                    activeTone: 'compare',
                    pressed: true,
                    className: 'fem-selection-pin-btn',
                    title: 'Unpin brick for strength test',
                    ariaLabel: 'Pinned ✓',
                    onClick: () => {}
                }),
                React.createElement(ToolbarButton, {
                    label: 'Make Brick Group',
                    icon: React.createElement(VariantsIcon),
                    variant: 'info',
                    className: 'uvr-selection-wrap-btn',
                    title: 'Group selected bricks into a reusable Brick Group',
                    ariaLabel: 'Make Brick Group',
                    onClick: () => {}
                })
            )
        })
    )

    assert.ok(withExtrasHtml.includes('class="editor-selection-badge" title="2 selected">2 selected</span>'))
    assert.ok(withExtrasHtml.includes('class="app-toolbar-group editor-contextual-extra-actions" role="group" aria-label="Context actions"'))
    assert.ok(withExtrasHtml.includes('class="app-toolbar-btn selected-compare fem-selection-pin-btn" title="Unpin brick for strength test" aria-label="Pinned ✓" aria-pressed="true"'))
    assert.ok(withExtrasHtml.includes('<span class="app-toolbar-btn-label">Pinned ✓</span>'))
    assert.ok(withExtrasHtml.includes('class="app-toolbar-btn info uvr-selection-wrap-btn" title="Group selected bricks into a reusable Brick Group" aria-label="Make Brick Group"'))
    assert.ok(withExtrasHtml.includes('<span class="app-toolbar-btn-label">Make Brick Group</span>'))

    const drawerPopoverHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ColorSwatchPopover, {
            selectedMaterial: redMaterial,
            onSelectMaterial: () => {},
            title: 'More colors',
            placement: 'bottom',
            align: 'right'
        })
    )
    assert.ok(drawerPopoverHtml.includes('class="app-toolbar-btn editor-swatch-trigger" title="More colors: Bright Red" aria-label="More colors: Bright Red" aria-expanded="false" aria-haspopup="dialog"'))
    assert.equal(drawerPopoverHtml.includes('app-toolbar-btn-label'), false)

    const contextualBarTsx = resolveFrontendSrcFile('scripts', 'components', 'editor', 'ContextualSelectionBar.tsx')
    const simulationPanelTsx = resolveFrontendSrcFile('scripts', 'components', 'editor', 'SimulationPanel.tsx')
    const editorUvrTsx = resolveFrontendSrcFile('scripts', 'components', 'uvr', 'ProductVersionEditorWithUvr.tsx')
    const toolbarCss = resolveFrontendSrcFile('styles', 'components', 'toolbar.css')
    const editorCss = resolveFrontendSrcFile('styles', 'views', 'ProductVersionEditor.css')

    assert.ok(contextualBarTsx.includes("<Toolbar label='Selected part actions' className='editor-contextual-bar'>"))
    assert.equal(contextualBarTsx.includes('editor-icon-btn'), false)
    assert.equal(contextualBarTsx.includes('editor-btn-label'), false)
    assert.equal(contextualBarTsx.includes('editor-swatch-label'), false)
    assert.equal(/<button[^>]*fem-selection-pin-btn/.test(simulationPanelTsx), false)
    assert.equal(/<button[^>]*uvr-selection-wrap-btn/.test(editorUvrTsx), false)
    assert.ok(simulationPanelTsx.includes("className='fem-selection-pin-btn'"))
    assert.ok(editorUvrTsx.includes("className='uvr-selection-wrap-btn'"))

    assert.ok(/\.app-toolbar-btn\s*\{[^}]*white-space:\s*nowrap;[^}]*flex:\s*0 0 auto;/s.test(toolbarCss))
    assert.ok(/\.app-toolbar-btn-label\s*\{[^}]*white-space:\s*nowrap;/s.test(toolbarCss))
    assert.ok(/main\.view\.product-version-editor\s+\.editor-contextual-bar\s*\{[^}]*flex-wrap:\s*nowrap;[^}]*justify-content:\s*center;[^}]*width:\s*max-content;[^}]*max-width:\s*calc\(100% - var\(--space-lg\)\);/s.test(editorCss))
    assert.ok(/main\.view\.product-version-editor\s+\.editor-contextual-bar\s+\.app-toolbar-group\s*\{[^}]*justify-content:\s*center;[^}]*max-width:\s*100%;/s.test(editorCss))
})

type CompareTreeListener = (event: Record<string, unknown>) => void

class CompareTreeMockNode {
    nodeType: number
    ownerDocument: CompareTreeMockDoc
    childNodes: CompareTreeMockNode[] = []
    parentNode: CompareTreeMockNode | null = null
    nodeValue: string | null = null
    listeners = new Map<string, Set<CompareTreeListener>>()
    constructor(nodeType: number, ownerDocument: CompareTreeMockDoc) {
        this.nodeType = nodeType
        this.ownerDocument = ownerDocument
    }
    get firstChild(): CompareTreeMockNode | null { return this.childNodes[0] ?? null }
    get nextSibling(): CompareTreeMockNode | null {
        if (!this.parentNode) return null
        const i = this.parentNode.childNodes.indexOf(this)
        return i >= 0 && i + 1 < this.parentNode.childNodes.length ? (this.parentNode.childNodes[i + 1] ?? null) : null
    }
    get textContent(): string {
        return this.nodeType === 3 ? (this.nodeValue ?? '') : this.childNodes.map(c => c.textContent).join('')
    }
    set textContent(v: string) {
        if (this.nodeType === 3) {
            this.nodeValue = v
            return
        }
        this.childNodes = []
        if (v) this.appendChild(this.ownerDocument.createTextNode(v))
    }
    appendChild(child: CompareTreeMockNode): CompareTreeMockNode {
        if (child.parentNode) {
            const idx = child.parentNode.childNodes.indexOf(child)
            if (idx >= 0) child.parentNode.childNodes.splice(idx, 1)
        }
        child.parentNode = this
        this.childNodes.push(child)
        return child
    }
    insertBefore(child: CompareTreeMockNode, ref: CompareTreeMockNode | null): CompareTreeMockNode {
        if (!ref) return this.appendChild(child)
        if (child.parentNode) {
            const oldIdx = child.parentNode.childNodes.indexOf(child)
            if (oldIdx >= 0) child.parentNode.childNodes.splice(oldIdx, 1)
        }
        const idx = this.childNodes.indexOf(ref)
        child.parentNode = this
        if (idx >= 0) this.childNodes.splice(idx, 0, child)
        else this.childNodes.push(child)
        return child
    }
    removeChild(child: CompareTreeMockNode): CompareTreeMockNode {
        const idx = this.childNodes.indexOf(child)
        if (idx >= 0) {
            this.childNodes.splice(idx, 1)
            child.parentNode = null
        }
        return child
    }
    contains(other: CompareTreeMockNode | null): boolean {
        let cur = other
        while (cur) {
            if (cur === this) return true
            cur = cur.parentNode
        }
        return false
    }
    addEventListener(type: string, fn: CompareTreeListener): void {
        let set = this.listeners.get(type)
        if (!set) {
            set = new Set()
            this.listeners.set(type, set)
        }
        set.add(fn)
    }
    removeEventListener(type: string, fn: CompareTreeListener): void {
        this.listeners.get(type)?.delete(fn)
    }
    dispatchEvent(event: Record<string, unknown>): boolean {
        if (!('target' in event)) event['target'] = this
        const bubbles = event['bubbles'] !== false
        let cur: CompareTreeMockNode | null = this
        while (cur) {
            event['currentTarget'] = cur
            const set = cur.listeners.get(String(event['type']))
            if (set) {
                for (const fn of Array.from(set)) fn(event)
            }
            if (!bubbles) break
            cur = cur.parentNode
        }
        return true
    }
}

class CompareTreeMockElement extends CompareTreeMockNode {
    tagName: string
    nodeName: string
    namespaceURI = 'http://www.w3.org/1999/xhtml'
    attributes = new Map<string, string>()
    style: Record<string, string> = {}
    dataset: Record<string, string> = {}
    clientWidth = 0
    value = ''
    checked = false
    disabled = false
    constructor(tagName: string, ownerDocument: CompareTreeMockDoc) {
        super(1, ownerDocument)
        this.tagName = tagName.toUpperCase()
        this.nodeName = this.tagName
    }
    get classList(): {
        contains: (token: string) => boolean
        add: (...tokens: string[]) => void
        remove: (...tokens: string[]) => void
        toggle: (token: string, force?: boolean) => boolean
    } {
        const tokens = () => this.className.split(/\s+/).filter(Boolean)
        return {
            contains: (token: string) => tokens().includes(token),
            add: (...next: string[]) => {
                const set = new Set(tokens())
                for (const t of next) set.add(t)
                this.className = Array.from(set).join(' ')
            },
            remove: (...next: string[]) => {
                const drop = new Set(next)
                this.className = tokens().filter(t => !drop.has(t)).join(' ')
            },
            toggle: (token: string, force?: boolean) => {
                const set = new Set(tokens())
                const shouldAdd = force !== undefined ? force : !set.has(token)
                if (shouldAdd) set.add(token)
                else set.delete(token)
                this.className = Array.from(set).join(' ')
                return shouldAdd
            }
        }
    }
    get children(): CompareTreeMockElement[] {
        return this.childNodes.filter((n): n is CompareTreeMockElement => n.nodeType === 1)
    }
    get className(): string { return this.attributes.get('class') || '' }
    set className(v: string) {
        if (v) this.attributes.set('class', v)
        else this.attributes.delete('class')
    }
    setAttribute(k: string, v: string): void {
        const s = String(v)
        if (k === 'disabled') this.disabled = true
        else if (k === 'checked') this.checked = true
        else if (k === 'value') this.value = s
        this.attributes.set(k, s)
    }
    getAttribute(k: string): string | null { return this.attributes.has(k) ? this.attributes.get(k)! : null }
    removeAttribute(k: string): void {
        if (k === 'disabled') this.disabled = false
        else if (k === 'checked') this.checked = false
        this.attributes.delete(k)
    }
    querySelectorAll(selector: string): CompareTreeMockElement[] {
        const out: CompareTreeMockElement[] = []
        const parts = selector.split(',').map(s => s.trim()).filter(Boolean)
        const matchesPart = (child: CompareTreeMockElement, part: string): boolean => {
            if (part.startsWith('.')) {
                return child.className.split(/\s+/).includes(part.slice(1))
            }
            if (part.startsWith('#')) {
                return child.getAttribute('id') === part.slice(1)
            }
            const attrMatch = part.match(/^\[([a-z0-9-]+)="([^"]*)"\]$/i)
            if (attrMatch) {
                return child.getAttribute(attrMatch[1]!) === attrMatch[2]
            }
            return child.tagName === part.toUpperCase()
        }
        const walk = (el: CompareTreeMockElement) => {
            for (const child of el.children) {
                if (parts.some(part => matchesPart(child, part))) out.push(child)
                walk(child)
            }
        }
        walk(this)
        return out
    }
    querySelector(selector: string): CompareTreeMockElement | null {
        return this.querySelectorAll(selector)[0] ?? null
    }
    click(): void {
        this.dispatchEvent({
            type: 'click',
            bubbles: true,
            cancelable: true,
            preventDefault: () => {},
            stopPropagation: () => {}
        })
    }
}

class CompareTreeMockDoc {
    nodeType = 9
    documentElement: CompareTreeMockElement
    body: CompareTreeMockElement
    activeElement: CompareTreeMockElement | null = null
    constructor() {
        this.documentElement = new CompareTreeMockElement('html', this)
        this.body = new CompareTreeMockElement('body', this)
        this.documentElement.appendChild(this.body)
        this.activeElement = this.body
    }
    createElement(t: string): CompareTreeMockElement { return new CompareTreeMockElement(t, this) }
    createElementNS(_ns: string, t: string): CompareTreeMockElement { return new CompareTreeMockElement(t, this) }
    createTextNode(text: string): CompareTreeMockNode {
        const n = new CompareTreeMockNode(3, this)
        n.nodeValue = text
        return n
    }
    contains(other: CompareTreeMockNode | null): boolean { return this.documentElement.contains(other) }
    addEventListener(): void { /* noop */ }
    removeEventListener(): void { /* noop */ }
}

test('ProductVersionCompareContent: clicking Changes tree nodes drives viewport selected/compareSelected, toggles off, and resets on pairKey change', async () => {

    const g = globalThis as unknown as { document?: unknown; window?: unknown; Node?: unknown; HTMLElement?: unknown }
    const prevDoc = g.document
    const prevWin = g.window
    const prevNode = g.Node
    const prevEl = g.HTMLElement
    const mockDoc = new CompareTreeMockDoc()
    const rootEl = mockDoc.createElement('div')
    mockDoc.body.appendChild(rootEl)
    g.document = mockDoc
    g.window = {
        document: mockDoc,
        HTMLIFrameElement: class MockHTMLIFrameElement {},
        getSelection: (): null => null,
        getComputedStyle: () => ({ display: 'none' }),
        addEventListener: () => {},
        removeEventListener: () => {},
        setTimeout: globalThis.setTimeout.bind(globalThis),
        clearTimeout: globalThis.clearTimeout.bind(globalThis),
        requestAnimationFrame: () => 1,
        cancelAnimationFrame: () => {}
    }
    g.Node = CompareTreeMockNode
    g.HTMLElement = CompareTreeMockElement

    const makePart = (name: string, id: string, color: number, x: number): Group => {
        const grp = new Group()
        grp.name = name
        grp.userData['id'] = id
        grp.position.set(x, 0, 0)
        grp.add(new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ color })))
        return grp
    }

    const modelA = new Group()
    modelA.name = 'Assembly'
    modelA.add(
        makePart('3001.dat', 'part-shared', 0x2563eb, 0),   // 0-0
        makePart('3004.dat', 'part-only-a', 0x111111, 20)   // 0-1
    )

    const modelB = new Group()
    modelB.name = 'Assembly'
    modelB.add(
        makePart('3005.dat', 'part-only-b', 0x222222, 40),  // 0-0
        makePart('3001.dat', 'part-shared', 0xf2cd37, 10)   // 0-1
    )

    try {
        let lastSelected: string[] | undefined
        let lastCompareSelected: string[] | undefined
        const versions = makeVersions()

        const renderPair = (versionIdParam: string, initialModels?: { model?: Group; compareModel?: Group }) => {
            ReactDOM.render(
                React.createElement(ProductVersionCompareContent, {
                    productId: 'prod-1',
                    versionIdParam,
                    versions,
                    isCompact: false,
                    initialModels,
                    renderViewport: ({ selected, compareSelected }) => {
                        lastSelected = selected
                        lastCompareSelected = compareSelected
                        return React.createElement('div', { className: 'stub-3d' })
                    },
                    onClose: () => {}
                }),
                rootEl as unknown as Element
            )
        }

        renderPair('ver-3+ver-1', { model: modelA, compareModel: modelB })
        await new Promise(resolve => setTimeout(resolve, 25))

        assert.deepEqual(lastSelected, [])
        assert.deepEqual(lastCompareSelected, [])

        const findChangesBtn = (label: string) =>
            rootEl.querySelectorAll('.model-tree-diff-node-btn').find(btn => btn.textContent.includes(label))

        // 1) Shared modified brick -> both selected & compareSelected populated with side-specific scene paths
        const sharedBtn = findChangesBtn('2×4 Brick')
        const onlyABtn = findChangesBtn('1×2 Brick')
        const onlyBBtn = findChangesBtn('1×1 Brick')
        assert.ok(sharedBtn && onlyABtn && onlyBBtn)

        sharedBtn.click()
        await new Promise(resolve => setTimeout(resolve, 25))
        assert.deepEqual(lastSelected, ['0-0'])
        assert.deepEqual(lastCompareSelected, ['0-1'])
        assert.equal(rootEl.querySelectorAll('[aria-selected="true"]').length, 1)

        // 2) Only-A part -> only selected populated
        onlyABtn.click()
        await new Promise(resolve => setTimeout(resolve, 25))
        assert.deepEqual(lastSelected, ['0-1'])
        assert.deepEqual(lastCompareSelected, [])

        // 3) Only-B part -> only compareSelected populated
        onlyBBtn.click()
        await new Promise(resolve => setTimeout(resolve, 25))
        assert.deepEqual(lastSelected, [])
        assert.deepEqual(lastCompareSelected, ['0-0'])

        // 4) Toggle-deselect on same node clears both
        onlyBBtn.click()
        await new Promise(resolve => setTimeout(resolve, 25))
        assert.deepEqual(lastSelected, [])
        assert.deepEqual(lastCompareSelected, [])
        assert.equal(rootEl.querySelectorAll('.is-selected').length, 0)

        // 5) Switching pairKey resets selectedDiffNode and clears loadedModels
        sharedBtn.click()
        await new Promise(resolve => setTimeout(resolve, 25))
        assert.deepEqual(lastSelected, ['0-0'])
        assert.deepEqual(lastCompareSelected, ['0-1'])

        renderPair('ver-3+ver-2', { model: modelA, compareModel: modelB })
        await new Promise(resolve => setTimeout(resolve, 25))
        assert.deepEqual(lastSelected, [])
        assert.deepEqual(lastCompareSelected, [])
    } finally {
        try {
            ReactDOM.unmountComponentAtNode(rootEl as unknown as Element)
        } finally {
            if (prevDoc === undefined) delete g.document; else g.document = prevDoc
            if (prevWin === undefined) delete g.window; else g.window = prevWin
            if (prevNode === undefined) delete g.Node; else g.Node = prevNode
            if (prevEl === undefined) delete g.HTMLElement; else g.HTMLElement = prevEl
        }
    }
})

test('ProductVersionCompareContent: toggles 3D display mode (Normal/Transparent/Outline) and propagates roleMaps on load and stream updates', async () => {
    const g = globalThis as unknown as {
        document?: unknown
        window?: unknown
        Node?: unknown
        HTMLElement?: unknown
    }
    const prevDoc = g.document
    const prevWin = g.window
    const prevNode = g.Node
    const prevEl = g.HTMLElement
    const mockDoc = new CompareTreeMockDoc()
    const rootEl = mockDoc.createElement('div')
    mockDoc.body.appendChild(rootEl)
    g.document = mockDoc
    g.window = {
        document: mockDoc,
        HTMLIFrameElement: class MockHTMLIFrameElement {},
        getSelection: (): null => null,
        getComputedStyle: () => ({ display: 'none' }),
        addEventListener: () => {},
        removeEventListener: () => {},
        setTimeout: globalThis.setTimeout.bind(globalThis),
        clearTimeout: globalThis.clearTimeout.bind(globalThis),
        requestAnimationFrame: () => 1,
        cancelAnimationFrame: () => {}
    }
    g.Node = CompareTreeMockNode
    g.HTMLElement = CompareTreeMockElement

    const makePart = (name: string, id: string, color: number, x: number): Group => {
        const grp = new Group()
        grp.name = name
        grp.userData['id'] = id
        grp.position.set(x, 0, 0)
        grp.add(new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ color })))
        return grp
    }

    const modelA = new Group()
    modelA.name = 'Assembly'
    modelA.add(
        makePart('3001.dat', 'part-unchanged', 0x2563eb, 0),
        makePart('3004.dat', 'part-only-a', 0x111111, 20)
    )
    const modelB = new Group()
    modelB.name = 'Assembly'
    modelB.add(
        makePart('3001.dat', 'part-unchanged', 0x2563eb, 0),
        makePart('3005.dat', 'part-only-b', 0x222222, 40)
    )

    try {
        let lastDisplayMode: string | undefined
        let lastRoleMapA: Record<string, string> | undefined
        let lastRoleMapB: Record<string, string> | undefined
        let triggerModelsLoaded: ((models: { model?: Group; compareModel?: Group }) => void) | undefined

        ReactDOM.render(
            React.createElement(ProductVersionCompareContent, {
                productId: 'prod-1',
                versionIdParam: 'ver-3+ver-1',
                versions: makeVersions(),
                isCompact: false,
                initialModels: { model: modelA, compareModel: modelB },
                renderViewport: ({
                    compareDisplayMode,
                    compareRoleMap,
                    compareCompareRoleMap,
                    onModelsLoaded
                }) => {
                    lastDisplayMode = compareDisplayMode
                    lastRoleMapA = compareRoleMap
                    lastRoleMapB = compareCompareRoleMap
                    triggerModelsLoaded = onModelsLoaded
                    return React.createElement('div', { className: 'stub-3d' })
                },
                onClose: () => {}
            }),
            rootEl as unknown as Element
        )
        await new Promise(resolve => setTimeout(resolve, 25))

        assert.equal(lastDisplayMode, 'transparent')
        assert.equal(lastRoleMapA?.['0-0'], 'unchanged')
        assert.equal(lastRoleMapA?.['0-1'], 'only-a')
        assert.equal(lastRoleMapB?.['0-0'], 'unchanged')
        assert.equal(lastRoleMapB?.['0-1'], 'only-b')

        const centerEl = rootEl.querySelector('.border-layout-center')
        const bottomEl = rootEl.querySelector('.border-layout-bottom')
        assert.ok(centerEl && bottomEl)
        const topbarEl = centerEl.querySelector('.compare-viewport-topbar')
        const viewportEl = centerEl.querySelector('.compare-viewport')
        assert.ok(topbarEl && viewportEl)
        assert.ok(centerEl.children.indexOf(topbarEl) > -1 && centerEl.children.indexOf(viewportEl) > centerEl.children.indexOf(topbarEl))
        assert.equal(
            bottomEl.querySelectorAll('#compare-display-mode-tab-normal, #compare-display-mode-tab-transparent, #compare-display-mode-tab-outline').length,
            0
        )

        const findModeBtn = (label: string) =>
            topbarEl.querySelectorAll('#compare-display-mode-tab-normal, #compare-display-mode-tab-transparent, #compare-display-mode-tab-outline')
                .find(btn => btn.textContent.includes(label))

        const normalBtn = findModeBtn('Normal')
        const transparentBtn = findModeBtn('Transparent')
        const outlineBtn = findModeBtn('Outline')
        assert.ok(normalBtn && transparentBtn && outlineBtn)
        assert.equal(transparentBtn.getAttribute('aria-pressed'), 'true')
        assert.equal(normalBtn.getAttribute('aria-pressed'), 'false')
        assert.equal(outlineBtn.getAttribute('aria-pressed'), 'false')

        normalBtn.click()
        await new Promise(resolve => setTimeout(resolve, 25))
        assert.equal(lastDisplayMode, 'normal')
        assert.equal(normalBtn.getAttribute('aria-pressed'), 'true')
        assert.equal(transparentBtn.getAttribute('aria-pressed'), 'false')

        outlineBtn.click()
        await new Promise(resolve => setTimeout(resolve, 25))
        assert.equal(lastDisplayMode, 'outline')
        assert.equal(outlineBtn.getAttribute('aria-pressed'), 'true')

        // Simulate in-place LDraw streaming mutation emitted with a new { model, compareModel } object
        modelB.add(makePart('3006.dat', 'part-streamed-b', 0x333333, 60))
        triggerModelsLoaded?.({ model: modelA, compareModel: modelB })
        await new Promise(resolve => setTimeout(resolve, 25))
        assert.equal(lastRoleMapB?.['0-2'], 'only-b')

        transparentBtn.click()
        await new Promise(resolve => setTimeout(resolve, 25))
        assert.equal(lastDisplayMode, 'transparent')
        assert.equal(transparentBtn.getAttribute('aria-pressed'), 'true')
    } finally {
        try {
            ReactDOM.unmountComponentAtNode(rootEl as unknown as Element)
        } finally {
            if (prevDoc === undefined) delete g.document; else g.document = prevDoc
            if (prevWin === undefined) delete g.window; else g.window = prevWin
            if (prevNode === undefined) delete g.Node; else g.Node = prevNode
            if (prevEl === undefined) delete g.HTMLElement; else g.HTMLElement = prevEl
        }
    }
})
