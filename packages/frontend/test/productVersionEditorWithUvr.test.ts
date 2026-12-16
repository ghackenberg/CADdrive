import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as path from 'node:path'
import test from 'node:test'

import * as React from 'react'
import * as ReactDOM from 'react-dom'
import * as ReactDOMServer from 'react-dom/server'
import { BoxGeometry, Group, Material, Mesh, MeshBasicMaterial } from 'three'

import { createFpvDroneUvrDocument, findUvrConfiguration, parseUvrModel, removeUvrConfiguration, type UvrModel } from 'productboard-ldraw'

import { HistoryTreeDrawer } from '../src/scripts/components/editor/HistoryTreeDrawer'
import {
    applyVisibilityFilter,
    collectConflictFeatureIds,
    serializeModelWithInsertedPart
} from '../src/scripts/components/uvr/ProductVersionEditorWithUvr'
import { UvrEditorPanel } from '../src/scripts/components/uvr/UvrEditorPanel'
import { buildGraphProxyTree, type EditorSlotBridge } from '../src/scripts/components/views/ProductVersionEditor'
import { type ResolvedTheme } from '../src/scripts/contexts/Theme'
import { humanizeUvrIdentifier } from '../src/scripts/functions/plainLabels'
import {
    activateUvrFeatureSelection,
    findMatchingUvrConfigurationId,
    sameFeatureSet,
    toggleUvrFeatureSelection
} from '../src/scripts/functions/uvrStudioHelpers'
import {
    useUvrVariantPreviews,
    type UvrVariantPreviewRendererDeps
} from '../src/scripts/hooks/useUvrVariantPreviews'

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

function makeSubmodelGroup(submodelName: string, id: string): Group {
    const group = new Group()
    group.name = submodelName
    group.userData['id'] = id
    group.userData['submodel'] = submodelName
    group.userData['isSubmodel'] = true
    return group
}

function makeBrickMesh(id: string, name = '3001.dat'): Mesh {
    const mesh = new Mesh(new BoxGeometry(20, 24, 40), new MeshBasicMaterial())
    mesh.name = name
    mesh.userData['id'] = id
    return mesh
}

test('applyVisibilityFilter supports dryRun inspection, nested active submodels, and root brick preservation', () => {
    const root = new Group()
    const ftActive = makeSubmodelGroup('ft_c_frame_small.ldr', 'ft-small')
    const ptActive = makeSubmodelGroup('pt_frame_small.ldr', 'pt-small')
    const brickActive = makeBrickMesh('b-small')
    ptActive.add(brickActive)
    ftActive.add(ptActive)

    const ftInactive = makeSubmodelGroup('ft_c_frame_large.ldr', 'ft-large')
    const ptSharedUnderInactive = makeSubmodelGroup('pt_frame_small.ldr', 'pt-shared-inactive')
    const brickUnderInactive = makeBrickMesh('b-large')
    ptSharedUnderInactive.add(brickUnderInactive)
    ftInactive.add(ptSharedUnderInactive)

    const rootBrick = makeBrickMesh('b-root')
    const rootRegularGroup = makeSubmodelGroup('custom_chassis.ldr', 'grp-chassis')
    const rootRegularBrick = makeBrickMesh('b-regular')
    rootRegularGroup.add(rootRegularBrick)
    const rootPtGroup = makeSubmodelGroup('pt_stand_alone.ldr', 'pt-standalone')
    const rootPtBrick = makeBrickMesh('b-pt-standalone')
    rootPtGroup.add(rootPtBrick)
    root.add(ftActive, ftInactive, rootBrick, rootRegularGroup, rootPtGroup)

    const activeSet = new Set(['ft_c_frame_small.ldr', 'pt_frame_small.ldr'])

    // dryRun detects needed updates without mutating visibility
    assert.equal(applyVisibilityFilter(root, activeSet, { dryRun: true }), true)
    assert.equal(ftInactive.visible, true)
    assert.equal(brickUnderInactive.visible, true)

    // Mutate pass hides inactive subtree (including shared pt_* inside it) and keeps active & root bricks visible
    assert.equal(applyVisibilityFilter(root, activeSet), true)
    assert.equal(ftActive.visible, true)
    assert.equal(ptActive.visible, true)
    assert.equal(brickActive.visible, true)
    assert.equal(ftInactive.visible, false)
    assert.equal(ptSharedUnderInactive.visible, false)
    assert.equal(brickUnderInactive.visible, false)
    assert.equal(rootBrick.visible, true)
    assert.equal(rootRegularGroup.visible, true)
    assert.equal(rootRegularBrick.visible, true)
    assert.equal(rootPtGroup.visible, true)
    assert.equal(rootPtBrick.visible, true)

    // Subsequent dryRun sees tree already matches
    assert.equal(applyVisibilityFilter(root, activeSet, { dryRun: true }), false)

    // null restores Full Kit visibility
    assert.equal(applyVisibilityFilter(root, null), true)
    assert.equal(ftInactive.visible, true)
    assert.equal(ptSharedUnderInactive.visible, true)
    assert.equal(brickUnderInactive.visible, true)
})

test('collectConflictFeatureIds returns conflicting IDs only on invalid UVR selection', () => {
    const uvr = parseUvrModel(createFpvDroneUvrDocument())
    assert.deepEqual(collectConflictFeatureIds(uvr, uvr.configurations[0]!.requiredFeatures), [])

    const conflictIds = collectConflictFeatureIds(uvr, ['ft_c_frame_small', 'ft_c_prop_large'])
    assert.ok(conflictIds.includes('ft_c_frame_small'))
    assert.ok(conflictIds.includes('ft_c_prop_large'))
})

test('serializeModelWithInsertedPart syncs brick inserted into secondary submodel instance', () => {
    const root = new Group()
    const inst1 = makeSubmodelGroup('pt_arm.ldr', 'arm-1')
    inst1.add(makeBrickMesh('brick-orig'))

    const inst2 = makeSubmodelGroup('pt_arm.ldr', 'arm-2')
    const existingClone = makeBrickMesh('brick-orig-2')
    const newlyInserted = makeBrickMesh('brick-new')
    inst2.add(existingClone, newlyInserted)

    root.add(inst1, inst2)

    const result = serializeModelWithInsertedPart(root, inst2, 'pt_arm.ldr', newlyInserted)
    assert.equal(result.syncedMultiInstance, true)
    const armSub = result.document.submodels.find(s => s.name === 'pt_arm.ldr')
    assert.ok(armSub?.parts.some(p => p.id === 'brick-new'))
    assert.ok(armSub?.parts.some(p => p.id === 'brick-orig'))

    // Inserting into first instance does not trigger duplicate sync
    const firstResult = serializeModelWithInsertedPart(root, inst1, 'pt_arm.ldr', inst1.children[0]!)
    assert.equal(firstResult.syncedMultiInstance, false)
})

test('buildGraphProxyTree propagates userData.submodel and isSubmodel recursively for ModelGraph', () => {
    const root = new Group()
    root.name = 'kit.ldr'
    const ft = makeSubmodelGroup('ft_c_wing.ldr', 'ft-wing')
    const pt = makeSubmodelGroup('pt_wing.ldr', 'pt-wing')
    const brick = makeBrickMesh('brick-1')
    pt.add(brick)
    ft.add(pt)
    root.add(ft)

    const proxy = buildGraphProxyTree(root)
    assert.ok(proxy)
    const proxyFt = proxy.children[0]
    const proxyPt = proxyFt?.children[0]
    const proxyBrick = proxyPt?.children[0]
    assert.equal(proxyFt?.userData['submodel'], 'ft_c_wing.ldr')
    assert.equal(proxyFt?.userData['isSubmodel'], true)
    assert.equal(proxyPt?.userData['submodel'], 'pt_wing.ldr')
    assert.equal(proxyPt?.userData['isSubmodel'], true)
    assert.equal(proxyBrick?.userData['id'], 'brick-1')
})

test('ProductVersionEditorWithUvr, ProductVersionEditor, and CSS preserve P3-D wiring and test contracts', () => {
    const editorUvrTsx = resolveFrontendSrcFile('scripts', 'components', 'uvr', 'ProductVersionEditorWithUvr.tsx')
    const editorTsx = resolveFrontendSrcFile('scripts', 'components', 'views', 'ProductVersionEditor.tsx')
    const editorCss = resolveFrontendSrcFile('styles', 'views', 'ProductVersionEditor.css')

    const requiredUvrTokens = [
        'applyVisibilityFilter',
        'isPreparingSaveRef',
        'deriveUvrVariant',
        'upsertUvrConfiguration',
        'activateUvrFeatureSelection',
        'toggleUvrFeatureSelection',
        'findMatchingUvrConfigurationId',
        'handleActivateFeatureFromParts',
        'handleToggleFeatureFromParts',
        'canSaveCurrentVariant',
        'handleSaveCurrentVariant',
        'uvrVariantSelectionEnabled: uvrModel.isUvrModel',
        'namedVariants,',
        'selectedVariantId: uvrModel.isUvrModel ? matchingConfigId : undefined',
        'onSelectNamedVariant:',
        'setPreviewConfigId(findMatchingUvrConfigurationId(uvrModel, nextIds))',
        'sameFeatureSet(resolvedPreviewCfg.requiredFeatures, activeSelectedFeatureIds)',
        'onToggleFeatureSelection:',
        'onActivateFeatureSelection:',
        'onSaveCurrentVariant:',
        'editor-stage-pill-notice'
    ]
    for (const token of requiredUvrTokens) {
        assert.ok(editorUvrTsx.includes(token), `ProductVersionEditorWithUvr.tsx missing ${token}`)
    }

    assert.equal(editorUvrTsx.includes('extraToolbarActions'), false)
    assert.equal(editorUvrTsx.includes('uvr-toolbar-switch'), false)
    assert.equal(editorUvrTsx.includes('Show All'), false)
    assert.equal(editorUvrTsx.includes('previewDisplayMode'), false)
    assert.equal(editorUvrTsx.includes('compareActive'), false)
    assert.equal(editorUvrTsx.includes('EditorSaveModal'), false)
    assert.equal(editorUvrTsx.includes('collectGhostMarkedPaths'), false)
    assert.equal(editorUvrTsx.includes('handleRevealInVariants'), false)
    assert.equal(/<button[^>]*uvr-selection-wrap-btn/.test(editorUvrTsx), false)
    assert.equal(editorUvrTsx.includes("id: 'variants'"), false)
    assert.equal(editorUvrTsx.includes('extraHistoryTabs'), false)
    assert.equal(editorUvrTsx.includes('<UvrEditorPanel'), false)
    assert.ok(editorUvrTsx.includes('useUvrVariantPreviews(currentUvr, resolvedTheme)'))
    assert.equal(editorTsx.includes('externalEditCount'), false)
    assert.equal(editorTsx.includes('markModified'), false)
    assert.equal(editorUvrTsx.includes('applyDocument('), false)
    assert.equal(editorUvrTsx.includes('mutateModel'), false)

    const drawerBridgeProps = [
        'isDrawerExpanded={slotBundle?.isDrawerExpanded}',
        'readOnly={isReadOnly}',
        'onReparentParts={slotBundle?.onReparentParts ?? (!isReadOnly ? handleDefaultReparentParts : undefined)}',
        'focusedPartModuleId={slotBundle?.focusedPartModuleId}',
        'onInspectUvrFeature={slotBundle?.onInspectUvrFeature}',
        'uvrVariantSelectionEnabled={slotBundle?.uvrVariantSelectionEnabled}',
        'selectedFeatureIds={slotBundle?.selectedFeatureIds}',
        'activeFeatureIds={slotBundle?.activeFeatureIds}',
        'onToggleFeatureSelection={slotBundle?.onToggleFeatureSelection}',
        'onActivateFeatureSelection={slotBundle?.onActivateFeatureSelection}',
        'namedVariants={slotBundle?.namedVariants}',
        'selectedVariantId={slotBundle?.selectedVariantId}',
        'onSelectNamedVariant={slotBundle?.onSelectNamedVariant}',
        'canSaveCurrentVariant={slotBundle?.canSaveCurrentVariant}',
        'onSaveCurrentVariant={slotBundle?.onSaveCurrentVariant}',
        'onDeleteNamedVariant={slotBundle?.onDeleteNamedVariant}'
    ]
    for (const prop of drawerBridgeProps) {
        assert.ok(editorTsx.includes(prop), `ProductVersionEditor.tsx missing ${prop}`)
    }
    assert.equal(editorTsx.includes('onRevealInVariants'), false)
    assert.equal(editorTsx.includes('variantDisplayMode'), false)
    assert.equal(editorTsx.includes('showDesignRules'), false)
    assert.equal(editorTsx.includes('onMoveSelectionToGroup'), false)
    assert.equal(editorTsx.includes('partGroupTargets'), false)

    assert.ok(editorCss.includes('.editor-stage-pill-clear'))
    assert.ok(editorCss.includes('.editor-stage-pill-target'))
    assert.ok(editorCss.includes('.editor-stage-pill-notice'))

    const historyDrawerTsx = resolveFrontendSrcFile('scripts', 'components', 'editor', 'HistoryTreeDrawer.tsx')
    assert.ok(historyDrawerTsx.includes('export interface NamedVariantOption'))
    assert.ok(historyDrawerTsx.includes('namedVariants?: ReadonlyArray<NamedVariantOption>'))
    assert.ok(historyDrawerTsx.includes('selectedVariantId?: string | null'))
    assert.ok(historyDrawerTsx.includes('onSelectNamedVariant?: (variantId: string) => void'))
    assert.ok(historyDrawerTsx.includes("subHeader={resolvedTab === 'tree' && uvrVariantSelectionEnabled ? partsVariantsToolbar : undefined}"))
    assert.ok(historyDrawerTsx.includes('onActivateFeatureSelection?: (featureIds: readonly string[]) => void'))
    assert.ok(historyDrawerTsx.includes('onActivateFeatureSelection={onActivateFeatureSelection}'))
    assert.ok(historyDrawerTsx.includes('onDeleteNamedVariant?: (variantId: string) => Promise<void> | void'))
})

test('ProductVersionEditorWithUvr state sync keeps previewConfigId and HistoryTreeDrawer Named Variants toolbar synchronized', () => {
    const editorUvrTsx = resolveFrontendSrcFile('scripts', 'components', 'uvr', 'ProductVersionEditorWithUvr.tsx')
    assert.ok(editorUvrTsx.includes('removeUvrConfiguration'))
    assert.match(
        editorUvrTsx,
        /const handleDeleteNamedVariant = async \(variantId: string\) => \{[\s\S]*?removeUvrConfiguration\(doc, targetCfg\.id\)[\s\S]*?await bridge\.commitDocumentOperation\([\s\S]*?new VariantOperation[\s\S]*?\}/
    )
    assert.match(
        editorUvrTsx,
        /const handleToggleFeatureFromParts = \(featureId: string\) => \{[\s\S]*?setSelectedFeatureIds\(nextIds\)[\s\S]*?setPreviewConfigId\(findMatchingUvrConfigurationId\(uvrModel, nextIds\)\)[\s\S]*?\}/
    )
    assert.match(
        editorUvrTsx,
        /const handleActivateFeatureFromParts = \(featureIds: readonly string\[\]\) => \{[\s\S]*?setSelectedFeatureIds\(nextIds\)[\s\S]*?setPreviewConfigId\(findMatchingUvrConfigurationId\(uvrModel, nextIds\)\)[\s\S]*?\}/
    )
    assert.match(
        editorUvrTsx,
        /const activePreviewCfg = \(\s*resolvedPreviewCfg\s*&& sameFeatureSet\(resolvedPreviewCfg\.requiredFeatures, activeSelectedFeatureIds\)\s*\)\s*\?\s*resolvedPreviewCfg\s*:\s*\(matchingConfigId \? findUvrConfiguration\(uvrModel, matchingConfigId\) : undefined\)/
    )

    const uvrModel = parseUvrModel(createFpvDroneUvrDocument())

    // Mirror ProductVersionEditorWithUvr previewConfigId / activePreviewCfg / selectedVariantId state transitions
    const computeSyncView = (previewConfigId: string | null, selectedIds: string[]) => {
        const matchingConfigId = findMatchingUvrConfigurationId(uvrModel, selectedIds)
        const resolvedPreviewCfg = previewConfigId
            ? findUvrConfiguration(uvrModel, previewConfigId)
            : undefined
        const activePreviewCfg = (
            resolvedPreviewCfg
            && sameFeatureSet(resolvedPreviewCfg.requiredFeatures, selectedIds)
        )
            ? resolvedPreviewCfg
            : (matchingConfigId ? findUvrConfiguration(uvrModel, matchingConfigId) : undefined)
        const canSaveCurrentVariant = !matchingConfigId
        return { matchingConfigId, activePreviewCfg, canSaveCurrentVariant }
    }

    const createBridge = (): EditorSlotBridge => ({
        productId: 'prod-uvr',
        versionId: 'ver-1',
        model: new Group(),
        revision: 1,
        modelRevision: 1,
        selection: { parts: [], part: undefined },
        availableMaterials: undefined,
        selectedMaterial: undefined,
        activeInspectorTab: 'tree',
        isInspectorOpen: true,
        isCompactLayout: false,
        isReadOnly: false,
        commitDocumentOperation: async () => {},
        applyDisplayVisibility: () => {},
        reparentParts: () => {},
        clearSelection: () => {},
        selectPartById: () => {},
        openInspectorTab: () => {},
        toggleInspectorTab: () => {},
        closeInspector: () => {},
        resetCamera: () => {},
        currentUserId: 'eng-1'
    })

    const renderPartsAndVariants = (
        previewConfigId: string | null,
        selectedIds: string[],
        activeModel: UvrModel = uvrModel
    ) => {
        const currentMatchingConfigId = findMatchingUvrConfigurationId(activeModel, selectedIds)
        const resolvedPreviewCfg = previewConfigId
            ? findUvrConfiguration(activeModel, previewConfigId)
            : undefined
        const activePreviewCfg = (
            resolvedPreviewCfg
            && sameFeatureSet(resolvedPreviewCfg.requiredFeatures, selectedIds)
        )
            ? resolvedPreviewCfg
            : (currentMatchingConfigId ? findUvrConfiguration(activeModel, currentMatchingConfigId) : undefined)
        const canSaveCurrentVariant = !currentMatchingConfigId
        const currentNamedVariants = activeModel.configurations.map(cfg => ({
            id: cfg.id,
            name: humanizeUvrIdentifier(cfg.name)
        }))
        const drawerHtml = ReactDOMServer.renderToStaticMarkup(
            React.createElement(HistoryTreeDrawer, {
                isOpen: true,
                docked: true,
                activeTab: 'tree',
                onTabChange: () => {},
                operations: [],
                effectiveOperationIndex: -1,
                thumbnails: {},
                thumbnailsGenerating: false,
                versions: undefined,
                versionColors: {},
                onSelectOperation: () => {},
                graphModel: new Group(),
                selectedGraphPaths: [],
                onSelectGraphObject: () => {},
                uvrVariantSelectionEnabled: true,
                namedVariants: currentNamedVariants,
                selectedVariantId: currentMatchingConfigId,
                onSelectNamedVariant: () => {},
                canSaveCurrentVariant,
                onSaveCurrentVariant: canSaveCurrentVariant ? () => {} : undefined,
                onDeleteNamedVariant: () => {}
            })
        )
        const panelHtml = ReactDOMServer.renderToStaticMarkup(
            React.createElement(UvrEditorPanel, {
                bridge: createBridge(),
                uvrModel: activeModel,
                previewConfigId,
                selectedFeatureIds: selectedIds
            })
        )
        return { matchingConfigId: currentMatchingConfigId, activePreviewCfg, canSaveCurrentVariant, drawerHtml, panelHtml }
    }

    // 1. Initial Ultralight match -> activePreviewCfg is Ultralight, dropdown selects ct_ultralight, Save hidden, Delete shown
    let previewId: string | null = 'ct_ultralight'
    let selectedIds = [...uvrModel.configurations.find(c => c.id === 'ct_ultralight')!.requiredFeatures]
    const initial = renderPartsAndVariants(previewId, selectedIds)
    assert.equal(initial.matchingConfigId, 'ct_ultralight')
    assert.equal(initial.activePreviewCfg?.id, 'ct_ultralight')
    assert.equal(initial.canSaveCurrentVariant, false)
    assert.match(initial.drawerHtml, /<option\b(?=[^>]*\bvalue="ct_ultralight")(?=[^>]*\bselected="")[^>]*>Ultralight<\/option>/)
    assert.equal(initial.drawerHtml.includes('Custom mix'), false)
    assert.equal(initial.drawerHtml.includes('editor-parts-variants-save-btn'), false)
    assert.equal(initial.drawerHtml.includes('Save as Named Variant'), false)
    assert.ok(initial.drawerHtml.includes('editor-parts-variants-delete-btn'))
    assert.ok(initial.drawerHtml.includes('aria-label="Delete variant Ultralight"'))
    assert.equal(initial.panelHtml.includes('uvr-custom-mix-banner'), false)

    // 2. Toggle/change feature selection into a custom mix -> onSelectedFeatureIdsChange syncs previewConfigId to null, Save shown, Delete hidden
    selectedIds = activateUvrFeatureSelection(uvrModel, selectedIds, 'ft_c_frame_large')
    previewId = findMatchingUvrConfigurationId(uvrModel, selectedIds)
    assert.equal(previewId, null)
    const customMix = renderPartsAndVariants(previewId, selectedIds)
    assert.equal(customMix.matchingConfigId, null)
    assert.equal(customMix.activePreviewCfg, undefined)
    assert.equal(customMix.canSaveCurrentVariant, true)
    assert.ok(customMix.drawerHtml.includes('editor-parts-variants-select is-custom-mix'))
    assert.ok(customMix.drawerHtml.includes('Custom mix'))
    assert.ok(customMix.drawerHtml.includes('editor-parts-variants-save-btn'))
    assert.ok(customMix.drawerHtml.includes('>Save<'))
    assert.equal(customMix.drawerHtml.includes('Save as Named Variant'), false)
    assert.equal(customMix.drawerHtml.includes('editor-parts-variants-delete-btn'), false)
    assert.ok(customMix.panelHtml.includes('uvr-custom-mix-banner'))

    // 3. Stale previewConfigId (e.g. still pointing at ct_ultralight while selectedIds is custom) still falls back safely
    const staleGuard = computeSyncView('ct_ultralight', selectedIds)
    assert.equal(staleGuard.matchingConfigId, null)
    assert.equal(staleGuard.activePreviewCfg, undefined)
    assert.equal(staleGuard.canSaveCurrentVariant, true)

    // 4. Complete selection to match ct_long-range (reversed feature order) -> syncs back to ct_long-range
    const longRangeFeatures = [...uvrModel.configurations.find(c => c.id === 'ct_long-range')!.requiredFeatures].reverse()
    selectedIds = toggleUvrFeatureSelection(uvrModel, selectedIds, 'ft_c_cover_large')
    selectedIds = activateUvrFeatureSelection(uvrModel, selectedIds, longRangeFeatures)
    previewId = findMatchingUvrConfigurationId(uvrModel, selectedIds)
    assert.equal(previewId, 'ct_long-range')
    const matchedLongRange = renderPartsAndVariants(previewId, selectedIds)
    assert.equal(matchedLongRange.matchingConfigId, 'ct_long-range')
    assert.equal(matchedLongRange.activePreviewCfg?.id, 'ct_long-range')
    assert.equal(matchedLongRange.canSaveCurrentVariant, false)
    assert.match(matchedLongRange.drawerHtml, /<option\b(?=[^>]*\bvalue="ct_long-range")(?=[^>]*\bselected="")[^>]*>Long Range<\/option>/)
    assert.equal(matchedLongRange.drawerHtml.includes('is-custom-mix'), false)
    assert.equal(matchedLongRange.drawerHtml.includes('editor-parts-variants-save-btn'), false)
    assert.ok(matchedLongRange.drawerHtml.includes('editor-parts-variants-delete-btn'))
    assert.ok(matchedLongRange.drawerHtml.includes('aria-label="Delete variant Long Range"'))
    assert.equal(matchedLongRange.panelHtml.includes('uvr-custom-mix-banner'), false)

    // 5. Removing ct_long-range via removeUvrConfiguration drops the variant while keeping active features as Custom mix
    const afterDeleteDoc = removeUvrConfiguration(createFpvDroneUvrDocument(), 'ct_long-range')
    const afterDeleteModel = parseUvrModel(afterDeleteDoc)
    assert.equal(afterDeleteModel.isUvrModel, true)
    assert.equal(afterDeleteModel.configurations.some(c => c.id === 'ct_long-range'), false)
    const afterDeleteView = renderPartsAndVariants(null, selectedIds, afterDeleteModel)
    assert.equal(afterDeleteView.matchingConfigId, null)
    assert.equal(afterDeleteView.canSaveCurrentVariant, true)
    assert.ok(afterDeleteView.drawerHtml.includes('editor-parts-variants-select is-custom-mix'))
    assert.ok(afterDeleteView.drawerHtml.includes('>Save<'))
    assert.equal(afterDeleteView.drawerHtml.includes('editor-parts-variants-delete-btn'), false)
})

test('ProductVersionEditor and ProductVersionEditorWithUvr wire revealInsertedNode across all insert paths and clear stale reveal state', () => {
    const editorUvrTsx = resolveFrontendSrcFile('scripts', 'components', 'uvr', 'ProductVersionEditorWithUvr.tsx')
    const editorTsx = resolveFrontendSrcFile('scripts', 'components', 'views', 'ProductVersionEditor.tsx')

    // EditorSlotBridge & ProductVersionEditor core wiring
    assert.ok(editorTsx.includes("revealInsertedNode?: (target: Omit<ModelGraphRevealTarget, 'nonce'>) => void"))
    assert.ok(editorTsx.includes('const [revealedInsertedNode, setRevealedInsertedNode] = React.useState<ModelGraphRevealTarget | null>(null)'))
    assert.ok(editorTsx.includes('revealNodeNonceRef.current += 1'))
    assert.ok(editorTsx.includes('revealInsertedNode: revealInsertedNodeFromBridge'))
    assert.ok(editorTsx.includes('onTabChange={handleHistoryTabChange}'))
    assert.ok(editorTsx.includes('revealInsertedNode={revealedInsertedNode}'))

    // All 4 local insert paths in ProductVersionEditor.tsx trigger revealInsertedNode
    assert.match(editorTsx, /function positionNewDraggedPart\([\s\S]*?revealInsertedNode\(\{ partId: primaryInsertedId \}\)/)
    assert.match(editorTsx, /function onPlacementTap\([\s\S]*?revealInsertedNode\(\{ partId: insertedTapPartId \}, \{ keepStageFocusOnCompact: true \}\)/)
    assert.match(editorTsx, /function pasteSelection\([\s\S]*?revealInsertedNode\(\{ partId: primaryId \}\)/)
    assert.match(editorTsx, /const handleDefaultInsertHierarchyNode = React\.useCallback\([\s\S]*?revealInsertedNode\(\{\s*partId: result\.partId,\s*submodelName: result\.submodelName,\s*canonicalId: result\.canonicalId\s*\}\)/)

    // Tab switches away from 'tree' and model switches clear stale revealedInsertedNode
    assert.match(editorTsx, /const openInspectorTab = React\.useCallback\([\s\S]*?if \(tabId !== 'tree'\) \{\s*setRevealedInsertedNode\(null\)\s*\}/)
    assert.match(editorTsx, /const handleHistoryTabChange = React\.useCallback\([\s\S]*?if \(tabId !== 'tree'\) \{\s*setRevealedInsertedNode\(null\)\s*\}/)
    assert.match(editorTsx, /const toggleInspectorTab = React\.useCallback\([\s\S]*?if \(tabId !== 'tree'\) \{\s*setRevealedInsertedNode\(null\)\s*\}/)
    assert.match(editorTsx, /React\.useEffect\(\(\) => \{\s*setRevealedInsertedNode\(null\)\s*\}, \[productId, versionId\]\)/)

    // ProductVersionEditorWithUvr wires revealInsertedNode on hierarchy node insert & submodel brick inserts
    assert.match(
        editorUvrTsx,
        /const handleInsertHierarchyNode = async[\s\S]*?if \(bridge\.revealInsertedNode\) \{\s*bridge\.revealInsertedNode\(\{\s*partId: result\.partId,\s*submodelName: result\.submodelName,\s*canonicalId: result\.canonicalId\s*\}\)\s*\} else \{\s*bridge\.openInspectorTab\('tree'\)\s*\}/
    )
    assert.equal(editorUvrTsx.includes('needsAutoPartModuleForFeatureId'), false)
    assert.match(
        editorUvrTsx,
        /if \(syncedMultiInstance\) \{[\s\S]*?bridge\.selectPartById\(partId\)[\s\S]*?bridge\.revealInsertedNode\(\{\s*partId,\s*submodelName: details\.submodelName\s*\}\)/
    )
})

test('ProductVersionEditor and ModelGraph enforce 3D canvas selection sync contracts without breaking graph click or deselect cleanup', () => {
    const editorTsx = resolveFrontendSrcFile('scripts', 'components', 'views', 'ProductVersionEditor.tsx')
    const modelGraphTsx = resolveFrontendSrcFile('scripts', 'components', 'widgets', 'ModelGraph.tsx')

    // applyClickSelection accepts options?: { revealInPartsTree?: boolean } and onClick opts in
    assert.match(
        editorTsx,
        /function applyClickSelection\(\s*part:\s*Object3D \| null,\s*isCtrlPressed:\s*boolean,\s*options\?:\s*\{\s*revealInPartsTree\?:\s*boolean\s*\}\s*\)/
    )
    assert.match(
        editorTsx,
        /function onClick\(part:\s*Object3D \| null,[\s\S]*?applyClickSelection\(part,\s*isCtrlPressed,\s*\{\s*revealInPartsTree:\s*true\s*\}\)/
    )

    // Only newly added selection on 3D click triggers revealInsertedNode with keepStageFocusOnCompact: true
    assert.match(
        editorTsx,
        /if \(options\?\.revealInPartsTree && addedSelectedPart\)[\s\S]*?revealInsertedNode\(\s*\{\s*partId:\s*selectedPartId,\s*\.\.\.\(submodelName \? \{ submodelName \} : \{\}\)\s*\},\s*\{\s*keepStageFocusOnCompact:\s*true\s*\}\s*\)/
    )
    assert.match(
        editorTsx,
        /else if \(part == null \|\| removedSelectedPart \|\| nextParts\.length === 0\) \{\s*setRevealedInsertedNode\(null\)\s*\}/
    )

    // Tree clicks (onSelectGraphObject), bridge selectPartById, unselect, and deleteParts keep reveal state clean
    assert.match(
        editorTsx,
        /function onSelectGraphObject\([\s\S]*?applyClickSelection\(realPart,\s*false\)\s*setRevealedInsertedNode\(null\)/
    )
    assert.match(
        editorTsx,
        /const unselect = React\.useCallback\(\(\) => \{[\s\S]*?updateSelectionState\(undefined,\s*\[\]\)\s*setRevealedInsertedNode\(null\)/
    )
    assert.match(
        editorTsx,
        /function deleteParts\([\s\S]*?updateSelectionState\(undefined,\s*\[\]\)\s*setRevealedInsertedNode\(null\)/
    )
    assert.match(
        editorTsx,
        /selectPartByIdRef\.current = \(partId:\s*string\) => \{[\s\S]*?applyClickSelection\(found,\s*false\)/
    )

    // ModelGraph re-expands on revealNonce changes and only auto-expands newly added selected paths
    assert.match(
        modelGraphTsx,
        /const revealNonce = props\.revealInsertedNode\?\.nonce \?\? null/
    )
    assert.match(
        modelGraphTsx,
        /collectRevealExpandKeys\(analysis,\s*\[revealAnchorPath\]\)[\s\S]*?\}, \[analysis,\s*revealAnchorPath,\s*revealNonce\]\)/
    )
    assert.match(
        modelGraphTsx,
        /const addedPaths = prev\.analysis === analysis\s*\?\s*currentSelected\.filter\(path => !prev\.paths\.has\(path\)\)\s*:\s*currentSelected[\s\S]*?collectSelectedExpandKeys\(analysis,\s*addedPaths\)/
    )
})

async function withHookDom(run: (root: Element) => Promise<void>): Promise<void> {
    class HookMockNode {
        nodeType: number
        ownerDocument: unknown = null
        childNodes: HookMockNode[] = []
        parentNode: HookMockNode | null = null
        nodeValue: string | null = null
        constructor(nodeType: number, ownerDocument: unknown = null) {
            this.nodeType = nodeType
            this.ownerDocument = ownerDocument
        }
        get firstChild(): HookMockNode | null {
            return this.childNodes[0] ?? null
        }
        get nextSibling(): HookMockNode | null {
            if (!this.parentNode) {
                return null
            }
            const idx = this.parentNode.childNodes.indexOf(this)
            return idx >= 0 && idx + 1 < this.parentNode.childNodes.length ? this.parentNode.childNodes[idx + 1] : null
        }
        get textContent(): string {
            if (this.nodeType === 3) {
                return this.nodeValue ?? ''
            }
            return this.childNodes.map(c => c.textContent).join('')
        }
        set textContent(value: string) {
            if (this.nodeType === 3) {
                this.nodeValue = value
                return
            }
            this.childNodes = []
            if (value && this.ownerDocument && typeof (this.ownerDocument as { createTextNode?: unknown }).createTextNode === 'function') {
                this.appendChild((this.ownerDocument as { createTextNode: (t: string) => HookMockNode }).createTextNode(value))
            }
        }
        appendChild(child: HookMockNode): HookMockNode {
            if (child.parentNode) {
                const idx = child.parentNode.childNodes.indexOf(child)
                if (idx >= 0) {
                    child.parentNode.childNodes.splice(idx, 1)
                }
            }
            child.parentNode = this
            this.childNodes.push(child)
            return child
        }
        insertBefore(child: HookMockNode, ref: HookMockNode | null): HookMockNode {
            if (!ref) {
                return this.appendChild(child)
            }
            if (child.parentNode) {
                const oldIdx = child.parentNode.childNodes.indexOf(child)
                if (oldIdx >= 0) {
                    child.parentNode.childNodes.splice(oldIdx, 1)
                }
            }
            const idx = this.childNodes.indexOf(ref)
            child.parentNode = this
            if (idx >= 0) {
                this.childNodes.splice(idx, 0, child)
            } else {
                this.childNodes.push(child)
            }
            return child
        }
        removeChild(child: HookMockNode): HookMockNode {
            const idx = this.childNodes.indexOf(child)
            if (idx >= 0) {
                this.childNodes.splice(idx, 1)
                child.parentNode = null
            }
            return child
        }
        contains(other: HookMockNode | null): boolean {
            let cur: HookMockNode | null = other
            while (cur) {
                if (cur === this) {
                    return true
                }
                cur = cur.parentNode
            }
            return false
        }
    }
    class HookMockElement extends HookMockNode {
        tagName: string
        nodeName: string
        namespaceURI = 'http://www.w3.org/1999/xhtml'
        children: HookMockElement[] = []
        style: Record<string, string> = {}
        dataset: Record<string, string> = {}
        constructor(tagName: string, ownerDocument: unknown = null) {
            super(1, ownerDocument)
            this.tagName = tagName.toUpperCase()
            this.nodeName = this.tagName
        }
        override appendChild(child: HookMockNode): HookMockNode {
            super.appendChild(child)
            if (child instanceof HookMockElement && !this.children.includes(child)) {
                this.children.push(child)
            }
            return child
        }
        override removeChild(child: HookMockNode): HookMockNode {
            super.removeChild(child)
            if (child instanceof HookMockElement) {
                const idx = this.children.indexOf(child)
                if (idx >= 0) {
                    this.children.splice(idx, 1)
                }
            }
            return child
        }
        setAttribute(): void {}
        removeAttribute(): void {}
        addEventListener(): void {}
        removeEventListener(): void {}
    }

    const g = globalThis as unknown as {
        document?: unknown
        window?: unknown
        Node?: unknown
        HTMLElement?: unknown
    }
    const prevDocument = g.document
    const prevWindow = g.window
    const prevNode = g.Node
    const prevHTMLElement = g.HTMLElement
    const doc = {
        nodeType: 9,
        documentElement: null as unknown as HookMockElement,
        body: null as unknown as HookMockElement,
        activeElement: null as unknown as HookMockElement | null,
        createElement: (tag: string) => new HookMockElement(tag, doc),
        createElementNS: (_ns: string, tag: string) => new HookMockElement(tag, doc),
        createTextNode: (text: string) => {
            const node = new HookMockNode(3, doc)
            node.nodeValue = text
            return node
        },
        contains: (other: HookMockNode | null) => doc.documentElement.contains(other),
        addEventListener: () => {},
        removeEventListener: () => {}
    }
    doc.documentElement = new HookMockElement('html', doc)
    doc.body = new HookMockElement('body', doc)
    doc.documentElement.appendChild(doc.body)
    doc.activeElement = doc.body
    const root = new HookMockElement('div', doc)
    doc.body.appendChild(root)
    g.document = doc
    g.Node = HookMockNode
    g.HTMLElement = HookMockElement
    g.window = {
        document: doc,
        HTMLIFrameElement: class MockHTMLIFrameElement {},
        getSelection: (): null => null,
        addEventListener: () => {},
        removeEventListener: () => {},
        setTimeout: globalThis.setTimeout.bind(globalThis),
        clearTimeout: globalThis.clearTimeout.bind(globalThis),
        requestAnimationFrame: () => 1,
        cancelAnimationFrame: () => {}
    }

    try {
        await run(root as unknown as Element)
    } finally {
        ReactDOM.unmountComponentAtNode(root as unknown as Element)
        await new Promise(resolve => setTimeout(resolve, 15))
        if (prevDocument === undefined) {
            delete g.document
        } else {
            g.document = prevDocument
        }
        if (prevWindow === undefined) {
            delete g.window
        } else {
            g.window = prevWindow
        }
        if (prevNode === undefined) {
            delete g.Node
        } else {
            g.Node = prevNode
        }
        if (prevHTMLElement === undefined) {
            delete g.HTMLElement
        } else {
            g.HTMLElement = prevHTMLElement
        }
    }
}

test('useUvrVariantPreviews generates background variant previews, caches by signature, revokes stale URLs, disposes groups, and cleans up on unmount', async () => {
    const flush = () => new Promise(resolve => setTimeout(resolve, 25))
    const baseDoc = createFpvDroneUvrDocument()
    const baseUvr = parseUvrModel(baseDoc)
    assert.ok(baseUvr.configurations.length >= 2)

    let urlSeq = 0
    let renderCalls = 0
    let disposeCalls = 0
    let probeDraws = 0
    let latestPreviews: Record<string, string | null> = {}
    const parsedRotations: number[] = []
    const revokedUrls: string[] = []
    const sharedMaterials = [new MeshBasicMaterial()]
    const seenSharedMaterials: Material[][] = []
    let failVariantJsonToken: string | null = null

    const deps: UvrVariantPreviewRendererDeps = {
        parseModel: async docJson => {
            const group = new Group()
            group.userData['docJson'] = docJson
            return group
        },
        renderPreviewBlob: async (group, width, height, theme) => {
            renderCalls += 1
            parsedRotations.push(group.rotation.x)
            assert.equal(width, 320)
            assert.equal(height, 200)
            if (failVariantJsonToken && String(group.userData['docJson'] || '').includes(failVariantJsonToken)) {
                throw new Error('simulated render failure')
            }
            return { size: 42, type: `image/png;theme=${theme}` } as unknown as Blob
        },
        disposeGroup: (_group, mats) => {
            disposeCalls += 1
            seenSharedMaterials.push(mats)
        },
        getSharedMaterials: () => sharedMaterials,
        createObjectUrl: blob => {
            urlSeq += 1
            return `blob:mock-${urlSeq}-${blob.type}`
        },
        revokeObjectUrl: url => {
            revokedUrls.push(url)
        }
    }

    const Probe: React.FC<{ uvrModel: UvrModel; theme: ResolvedTheme }> = ({ uvrModel, theme }) => {
        probeDraws += 1
        latestPreviews = useUvrVariantPreviews(uvrModel, theme, deps)
        return React.createElement('div', null, Object.keys(latestPreviews).join(','))
    }

    await withHookDom(async root => {
        // 1. Initial mount generates previews for all configurations and disposes each temporary Group in finally
        ReactDOM.render(React.createElement(Probe, { uvrModel: baseUvr, theme: 'light' }), root)
        await flush()

        assert.equal(renderCalls, baseUvr.configurations.length)
        assert.equal(disposeCalls, baseUvr.configurations.length)
        assert.ok(parsedRotations.every(rot => rot === Math.PI))
        assert.ok(seenSharedMaterials.every(mats => mats === sharedMaterials))
        assert.equal(revokedUrls.length, 0)
        const lightUrls = { ...latestPreviews }
        for (const cfg of baseUvr.configurations) {
            assert.match(String(lightUrls[cfg.id]), /^blob:mock-\d+-image\/png;theme=light$/)
        }

        // 2. New UvrModel object identity with identical derived signatures reuses cache with 0 extra renders & 0 state churn
        const drawsBeforeCacheCheck = probeDraws
        const clonedUvr = parseUvrModel(createFpvDroneUvrDocument())
        ReactDOM.render(React.createElement(Probe, { uvrModel: clonedUvr, theme: 'light' }), root)
        await flush()
        assert.equal(renderCalls, baseUvr.configurations.length)
        assert.equal(revokedUrls.length, 0)
        assert.equal(probeDraws, drawsBeforeCacheCheck + 1)
        assert.deepEqual(latestPreviews, lightUrls)

        // 3. Theme switch invalidates signatures, revokes all prior light URLs, and renders dark previews
        ReactDOM.render(React.createElement(Probe, { uvrModel: clonedUvr, theme: 'dark' }), root)
        await flush()
        assert.equal(renderCalls, baseUvr.configurations.length * 2)
        assert.equal(disposeCalls, baseUvr.configurations.length * 2)
        for (const cfg of baseUvr.configurations) {
            assert.ok(revokedUrls.includes(String(lightUrls[cfg.id])))
            assert.match(String(latestPreviews[cfg.id]), /^blob:mock-\d+-image\/png;theme=dark$/)
        }
        const darkUrls = { ...latestPreviews }

        // 4. Removing a configuration revokes only the removed entry and leaves remaining cached entries untouched
        const removedCfg = clonedUvr.configurations[1]!
        const keptCfg = clonedUvr.configurations[0]!
        const reducedDoc = removeUvrConfiguration(baseDoc, removedCfg.id)
        const reducedUvr = parseUvrModel(reducedDoc)
        ReactDOM.render(React.createElement(Probe, { uvrModel: reducedUvr, theme: 'dark' }), root)
        await flush()
        assert.ok(revokedUrls.includes(String(darkUrls[removedCfg.id])))
        assert.equal(revokedUrls.includes(String(darkUrls[keptCfg.id])), false)
        assert.equal(latestPreviews[keptCfg.id], darkUrls[keptCfg.id])
        assert.equal(latestPreviews[removedCfg.id], undefined)

        // 5. Render failure still invokes disposeGroup in finally and safely maps failed preview to null
        failVariantJsonToken = 'pt_fc_board.ldr'
        ReactDOM.render(React.createElement(Probe, { uvrModel: reducedUvr, theme: 'light' }), root)
        await flush()
        assert.equal(latestPreviews[keptCfg.id], null)
        assert.equal(disposeCalls, baseUvr.configurations.length * 2 + reducedUvr.configurations.length)

        // Restore valid render for keptCfg and verify unmount revokes all active cached URLs
        failVariantJsonToken = null
        ReactDOM.render(React.createElement(Probe, { uvrModel: reducedUvr, theme: 'dark' }), root)
        await flush()
        const activeUrlBeforeUnmount = latestPreviews[keptCfg.id]
        assert.match(String(activeUrlBeforeUnmount), /^blob:mock-/)

        ReactDOM.unmountComponentAtNode(root)
        await flush()
        assert.ok(revokedUrls.includes(String(activeUrlBeforeUnmount)))
    })
})
