import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as path from 'node:path'
import test from 'node:test'

import * as React from 'react'
import * as ReactDOMServer from 'react-dom/server'
import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from 'three'

import { createFpvDroneUvrDocument, findUvrConfiguration, parseUvrModel } from 'productboard-ldraw'

import { HistoryTreeDrawer } from '../src/scripts/components/editor/HistoryTreeDrawer'
import {
    applyVisibilityFilter,
    collectConflictFeatureIds,
    serializeModelWithInsertedPart
} from '../src/scripts/components/uvr/ProductVersionEditorWithUvr'
import { UvrEditorPanel } from '../src/scripts/components/uvr/UvrEditorPanel'
import { buildGraphProxyTree, type EditorSlotBridge } from '../src/scripts/components/views/ProductVersionEditor'
import { humanizeUvrIdentifier } from '../src/scripts/functions/plainLabels'
import {
    activateUvrFeatureSelection,
    findMatchingUvrConfigurationId,
    sameFeatureSet,
    toggleUvrFeatureSelection
} from '../src/scripts/functions/uvrStudioHelpers'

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
    root.add(ftActive, ftInactive, rootBrick)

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
        'reparentPartsInDocument',
        'ensureUvrPartModuleForFeature',
        'deriveUvrVariant',
        'upsertUvrConfiguration',
        'createUvrPartModule',
        'ToolbarDropdown',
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
        'editor-stage-pill-clear',
        'editor-stage-pill-target',
        'editor-stage-pill-notice',
        "className='uvr-selection-wrap-btn'"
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
    assert.match(
        editorUvrTsx,
        /const extraHistoryTabs = \[\s*\{\s*id:\s*'variants',\s*label:\s*'Variants',\s*icon:\s*<VariantsIcon\/>,\s*render:/s
    )

    const drawerBridgeProps = [
        'isDrawerExpanded={slotBundle?.isDrawerExpanded}',
        'readOnly={isReadOnly}',
        'onReparentParts={slotBundle?.onReparentParts}',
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
        'onSaveCurrentVariant={slotBundle?.onSaveCurrentVariant}'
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
})

test('ProductVersionEditorWithUvr state sync keeps previewConfigId, UvrEditorPanel, and HistoryTreeDrawer Named Variants toolbar synchronized', () => {
    const editorUvrTsx = resolveFrontendSrcFile('scripts', 'components', 'uvr', 'ProductVersionEditorWithUvr.tsx')
    assert.match(
        editorUvrTsx,
        /onSelectedFeatureIdsChange=\{nextIds => \{[\s\S]*?setSelectedFeatureIds\(nextIds\)[\s\S]*?setPreviewConfigId\(findMatchingUvrConfigurationId\(uvrModel, nextIds\)\)[\s\S]*?\}\}/
    )
    assert.match(
        editorUvrTsx,
        /const activePreviewCfg = \(\s*resolvedPreviewCfg\s*&& sameFeatureSet\(resolvedPreviewCfg\.requiredFeatures, activeSelectedFeatureIds\)\s*\)\s*\?\s*resolvedPreviewCfg\s*:\s*\(matchingConfigId \? findUvrConfiguration\(uvrModel, matchingConfigId\) : undefined\)/
    )

    const uvrModel = parseUvrModel(createFpvDroneUvrDocument())
    const namedVariants = uvrModel.configurations.map(cfg => ({
        id: cfg.id,
        name: humanizeUvrIdentifier(cfg.name)
    }))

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
        applyDocument: async () => {},
        mutateModel: () => {},
        clearSelection: () => {},
        selectPartById: () => {},
        openInspectorTab: () => {},
        toggleInspectorTab: () => {},
        closeInspector: () => {},
        resetCamera: () => {},
        currentUserId: 'eng-1'
    })

    const renderPartsAndVariants = (previewConfigId: string | null, selectedIds: string[]) => {
        const { matchingConfigId, activePreviewCfg, canSaveCurrentVariant } = computeSyncView(previewConfigId, selectedIds)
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
                namedVariants,
                selectedVariantId: matchingConfigId,
                onSelectNamedVariant: () => {},
                canSaveCurrentVariant,
                onSaveCurrentVariant: canSaveCurrentVariant ? () => {} : undefined
            })
        )
        const panelHtml = ReactDOMServer.renderToStaticMarkup(
            React.createElement(UvrEditorPanel, {
                bridge: createBridge(),
                uvrModel,
                previewConfigId,
                selectedFeatureIds: selectedIds
            })
        )
        return { matchingConfigId, activePreviewCfg, canSaveCurrentVariant, drawerHtml, panelHtml }
    }

    // 1. Initial Ultralight match -> activePreviewCfg is Ultralight, dropdown selects ct_ultralight, Save Variant hidden
    let previewId: string | null = 'ct_ultralight'
    let selectedIds = [...uvrModel.configurations.find(c => c.id === 'ct_ultralight')!.requiredFeatures]
    const initial = renderPartsAndVariants(previewId, selectedIds)
    assert.equal(initial.matchingConfigId, 'ct_ultralight')
    assert.equal(initial.activePreviewCfg?.id, 'ct_ultralight')
    assert.equal(initial.canSaveCurrentVariant, false)
    assert.match(initial.drawerHtml, /<option\b(?=[^>]*\bvalue="ct_ultralight")(?=[^>]*\bselected="")[^>]*>Ultralight<\/option>/)
    assert.equal(initial.drawerHtml.includes('Custom mix'), false)
    assert.equal(initial.drawerHtml.includes('Save as Named Variant'), false)
    assert.equal(initial.panelHtml.includes('uvr-custom-mix-banner'), false)

    // 2. Toggle/change feature selection into a custom mix -> onSelectedFeatureIdsChange syncs previewConfigId to null
    selectedIds = activateUvrFeatureSelection(uvrModel, selectedIds, 'ft_c_frame_large')
    previewId = findMatchingUvrConfigurationId(uvrModel, selectedIds)
    assert.equal(previewId, null)
    const customMix = renderPartsAndVariants(previewId, selectedIds)
    assert.equal(customMix.matchingConfigId, null)
    assert.equal(customMix.activePreviewCfg, undefined)
    assert.equal(customMix.canSaveCurrentVariant, true)
    assert.ok(customMix.drawerHtml.includes('editor-parts-variants-select is-custom-mix'))
    assert.ok(customMix.drawerHtml.includes('Custom mix'))
    assert.ok(customMix.drawerHtml.includes('Save as Named Variant'))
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
    assert.equal(matchedLongRange.drawerHtml.includes('Save as Named Variant'), false)
    assert.equal(matchedLongRange.panelHtml.includes('uvr-custom-mix-banner'), false)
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
    assert.match(
        editorUvrTsx,
        /needsAutoPartModuleForFeatureId[\s\S]*?bridge\.selectPartById\(partId\)[\s\S]*?bridge\.revealInsertedNode\(\{\s*partId,\s*submodelName: ensured\.moduleSubmodelName\s*\}\)/
    )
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
