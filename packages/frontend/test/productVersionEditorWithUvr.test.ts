import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as path from 'node:path'
import test from 'node:test'

import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from 'three'

import { createFpvDroneUvrDocument, parseUvrModel } from 'productboard-ldraw'

import {
    applyVisibilityFilter,
    collectConflictFeatureIds,
    serializeModelWithInsertedPart
} from '../src/scripts/components/uvr/ProductVersionEditorWithUvr'
import { buildGraphProxyTree } from '../src/scripts/components/views/ProductVersionEditor'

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
    assert.ok(historyDrawerTsx.includes('onActivateFeatureSelection?: (featureIds: readonly string[]) => void'))
    assert.ok(historyDrawerTsx.includes('onActivateFeatureSelection={onActivateFeatureSelection}'))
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
