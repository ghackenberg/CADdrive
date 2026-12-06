import assert from 'node:assert/strict'
import test from 'node:test'

import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from 'three'

import {
    createFpvDroneUvrDocument,
    CustomLDrawDocument,
    parseUvrModel,
    UvrBomEntry,
    UvrModel
} from 'productboard-ldraw'

import { PlainConstraintMessage } from '../src/scripts/functions/plainLabels'
import {
    applyConstraintAutoFixSelection,
    computeBomDeltaLabels,
    defaultFeatureSelection,
    findMatchingUvrConfigurationId,
    IDENTITY_ORIENTATION_16,
    resolveDropInsertTarget,
    sameFeatureSet,
    toggleUvrFeatureSelection,
    wrapDocumentAsVariantKit
} from '../src/scripts/functions/uvrStudioHelpers'

function makeSubmodelGroup(
    submodelName: string,
    id: string,
    options?: { visible?: boolean; transient?: boolean }
): Group {
    const group = new Group()
    group.name = submodelName
    group.userData['id'] = id
    group.userData['submodel'] = submodelName
    group.userData['isSubmodel'] = true
    if (options?.visible === false) {
        group.visible = false
    }
    if (options?.transient) {
        group.userData['isTransientNewPart'] = true
    }
    return group
}

function makeLeafMesh(name = '3001.dat', visible = true): Mesh {
    const mesh = new Mesh(new BoxGeometry(10, 10, 10), new MeshBasicMaterial())
    mesh.name = name
    mesh.visible = visible
    return mesh
}

test('IDENTITY_ORIENTATION_16 and sameFeatureSet handle 16-element matrix and canonical set equality', () => {
    assert.equal(IDENTITY_ORIENTATION_16.length, 16)
    assert.deepEqual(IDENTITY_ORIENTATION_16, [
        1, 0, 0, 0,
        0, 1, 0, 0,
        0, 0, 1, 0,
        0, 0, 0, 1
    ])

    assert.equal(
        sameFeatureSet(
            ['ft_c_frame_small.ldr', 'ft_c_cover_small (REQ: ft_c_frame_small).ldr', 'ft_c_frame_small'],
            ['ft_c_cover_small', 'ft_c_frame_small']
        ),
        true
    )
    assert.equal(sameFeatureSet(['ft_c_frame_small'], ['ft_c_frame_small', 'ft_c_prop_small']), false)
    assert.equal(sameFeatureSet(['ft_c_frame_small'], ['ft_c_frame_large']), false)
})

test('defaultFeatureSelection picks first valid configuration or mandatory xor/or defaults when no configs exist', () => {
    const droneUvr = parseUvrModel(createFpvDroneUvrDocument())
    const fromConfig = defaultFeatureSelection(droneUvr)
    assert.ok(fromConfig.length > 0)
    assert.deepEqual(fromConfig, droneUvr.configurations[0]?.requiredFeatures)

    // Invalid config first -> skips to second valid config
    const baseDoc = createFpvDroneUvrDocument()
    const invalidFirstDoc: CustomLDrawDocument = {
        ...baseDoc,
        parts: [
            {
                id: 'bad-cfg-ref',
                name: 'ct_invalid (ft_c_frame_small + ft_c_prop_large).ldr',
                submodel: 'ct_invalid (ft_c_frame_small + ft_c_prop_large).ldr',
                color: '16',
                position: { x: 0, y: 0, z: 0 },
                orientation: [...IDENTITY_ORIENTATION_16]
            },
            ...baseDoc.parts
        ],
        submodels: [
            { name: 'ct_invalid (ft_c_frame_small + ft_c_prop_large).ldr', parts: [] },
            ...baseDoc.submodels
        ]
    }
    const invalidFirstUvr = parseUvrModel(invalidFirstDoc)
    const skippedInvalid = defaultFeatureSelection(invalidFirstUvr)
    assert.deepEqual(skippedInvalid, invalidFirstUvr.configurations[1]?.requiredFeatures)

    // Without configurations -> selects first child of mandatory abstract xor/or groups only
    const noConfigDoc: CustomLDrawDocument = {
        version: 2,
        rootName: 'no-cfg.ldr',
        parts: [
            { id: 'r1', name: 'ft_ma_xor_frame.ldr', submodel: 'ft_ma_xor_frame.ldr', color: '16', position: { x: 0, y: 0, z: 0 }, orientation: [...IDENTITY_ORIENTATION_16] },
            { id: 'r2', name: 'ft_oa_or_extras.ldr', submodel: 'ft_oa_or_extras.ldr', color: '16', position: { x: 0, y: 0, z: 0 }, orientation: [...IDENTITY_ORIENTATION_16] }
        ],
        submodels: [
            {
                name: 'ft_ma_xor_frame.ldr',
                parts: [
                    { id: 'c1', name: 'ft_c_small.ldr', submodel: 'ft_c_small.ldr', color: '16', position: { x: 0, y: 0, z: 0 }, orientation: [...IDENTITY_ORIENTATION_16] },
                    { id: 'c2', name: 'ft_c_large.ldr', submodel: 'ft_c_large.ldr', color: '16', position: { x: 0, y: 0, z: 0 }, orientation: [...IDENTITY_ORIENTATION_16] }
                ]
            },
            { name: 'ft_c_small.ldr', parts: [] },
            { name: 'ft_c_large.ldr', parts: [] },
            {
                name: 'ft_oa_or_extras.ldr',
                parts: [
                    { id: 'c3', name: 'ft_c_led.ldr', submodel: 'ft_c_led.ldr', color: '16', position: { x: 0, y: 0, z: 0 }, orientation: [...IDENTITY_ORIENTATION_16] }
                ]
            },
            { name: 'ft_c_led.ldr', parts: [] }
        ]
    }
    const noCfgUvr: UvrModel = parseUvrModel(noConfigDoc)
    assert.deepEqual(defaultFeatureSelection(noCfgUvr), ['ft_c_small'])
})

test('wrapDocumentAsVariantKit splits parts 65/35 with 16-element orientations and handles single-part/null docs', () => {
    const emptyWrapped = wrapDocumentAsVariantKit(null)
    assert.equal(emptyWrapped.version, 2)
    assert.ok(emptyWrapped.submodels.some(s => s.name === 'ct_standard_build (ft_mc_core_build).ldr'))
    for (const part of [...emptyWrapped.parts, ...emptyWrapped.submodels.flatMap(s => s.parts)]) {
        assert.equal(part.orientation.length, 16)
    }

    const flatDoc: CustomLDrawDocument = {
        version: 2,
        rootName: 'brick-car.ldr',
        parts: Array.from({ length: 10 }, (_, idx) => ({
            id: `p-${idx + 1}`,
            name: '3001.dat',
            color: '4',
            position: { x: idx * 20, y: 0, z: 0 },
            orientation: [...IDENTITY_ORIENTATION_16]
        })),
        submodels: []
    }

    const wrapped = wrapDocumentAsVariantKit(flatDoc)
    const corePt = wrapped.submodels.find(s => s.name === 'pt_core_build.ldr')
    const addonPt = wrapped.submodels.find(s => s.name === 'pt_top_details.ldr')
    assert.equal(corePt?.parts.length, 7)
    assert.equal(addonPt?.parts.length, 3)

    for (const part of [...wrapped.parts, ...wrapped.submodels.flatMap(s => s.parts)]) {
        assert.equal(part.orientation.length, 16)
    }

    // Input document and its parts were cloned, not mutated
    corePt?.parts[0]?.orientation.fill(0)
    assert.deepEqual(flatDoc.parts[0]?.orientation, IDENTITY_ORIENTATION_16)

    const uvr = parseUvrModel(wrapped)
    assert.equal(uvr.isUvrModel, true)
    assert.equal(uvr.configurations.length, 2)
})

test('applyConstraintAutoFixSelection deselects conflicting XOR siblings and applies explicit additions/removals', () => {
    const uvr = parseUvrModel(createFpvDroneUvrDocument())
    const fix: PlainConstraintMessage = {
        headline: 'Frame size needs cover match',
        detail: 'Switch to large frame',
        selectFeatureIds: ['ft_c_frame_large'],
        deselectFeatureIds: ['ft_c_prop_small']
    }

    const prev = ['ft_c_frame_small', 'ft_c_prop_small', 'ft_c_cover_large']
    const next = applyConstraintAutoFixSelection(prev, fix, uvr)

    assert.equal(next.includes('ft_c_frame_small'), false)
    assert.equal(next.includes('ft_c_prop_small'), false)
    assert.equal(next.includes('ft_c_frame_large'), true)
    assert.equal(next.includes('ft_c_cover_large'), true)

    // Without uvrModel still applies direct select/deselect without duplicating existing items
    const noModelFix = applyConstraintAutoFixSelection(['ft_c_cover_large'], {
        headline: 'Add cover',
        detail: 'Keep existing without duplicates',
        selectFeatureIds: ['ft_c_cover_large', 'ft_c_prop_large']
    })
    assert.deepEqual(noModelFix, ['ft_c_cover_large', 'ft_c_prop_large'])
})

test('computeBomDeltaLabels computes signed human-readable diffs and respects limit', () => {
    const baseBom: UvrBomEntry[] = [
        { moduleId: 'pt_a', label: '3001.dat', submodelName: 'pt_a.ldr', instances: 2, leafPartsPerInstance: 1, totalLeafParts: 2 },
        { moduleId: 'pt_b', label: '3005.dat', submodelName: 'pt_b.ldr', instances: 4, leafPartsPerInstance: 1, totalLeafParts: 4 },
        { moduleId: 'pt_same', label: '3020.dat', submodelName: 'pt_same.ldr', instances: 1, leafPartsPerInstance: 1, totalLeafParts: 1 }
    ]
    const compareBom: UvrBomEntry[] = [
        { moduleId: 'pt_a', label: '3001.dat', submodelName: 'pt_a.ldr', instances: 5, leafPartsPerInstance: 1, totalLeafParts: 5 },
        { moduleId: 'pt_b', label: '3005.dat', submodelName: 'pt_b.ldr', instances: 2, leafPartsPerInstance: 1, totalLeafParts: 2 },
        { moduleId: 'pt_same', label: '3020.dat', submodelName: 'pt_same.ldr', instances: 1, leafPartsPerInstance: 1, totalLeafParts: 1 },
        { moduleId: '3004.dat', label: 'Brick 1x2', submodelName: '3004.dat', instances: 3, leafPartsPerInstance: 1, totalLeafParts: 3 }
    ]

    const diffs = computeBomDeltaLabels(baseBom, compareBom)
    assert.deepEqual(diffs, ['+3 A', '-2 B', '+3 1×2 Brick'])

    const limited = computeBomDeltaLabels(baseBom, compareBom, 2)
    assert.deepEqual(limited, ['+3 A', '-2 B'])
    assert.deepEqual(computeBomDeltaLabels(baseBom, compareBom, 0), [])
})

test('resolveDropInsertTarget resolves P1 pin -> P2 raycast -> P3 variant -> P4 root with visibility and constraint guards', () => {
    const uvr = parseUvrModel(createFpvDroneUvrDocument())

    const scene = new Group()
    scene.name = 'model-root'

    const ctFull = makeSubmodelGroup('ct_ultralight (ft_c_frame_small + ft_c_cover_small + ft_c_batt_small + ft_c_prop_small).ldr', 'ct-ultra')
    const ftFc = makeSubmodelGroup('ft_mc_flight_controller.ldr', 'ft-fc')
    const ptFc = makeSubmodelGroup('pt_fc_board.ldr', 'pt-fc-1')
    const fcMesh = makeLeafMesh('3022.dat')
    ptFc.add(fcMesh)
    ftFc.add(ptFc)

    const ftAbstractFrame = makeSubmodelGroup('ft_ma_xor_frame_size.ldr', 'ft-frame-grp')
    const ftFrameSmall = makeSubmodelGroup('ft_c_frame_small (EXCL: ft_c_batt_large, ft_c_prop_large) (REQ: ft_c_cover_small).ldr', 'ft-frame-sm')
    const ptArmSm = makeSubmodelGroup('pt_arm_sm.ldr', 'pt-arm-sm-1')
    const armMesh = makeLeafMesh('3031.dat')
    ptArmSm.add(armMesh)
    ftFrameSmall.add(ptArmSm)

    const ftFrameLarge = makeSubmodelGroup('ft_c_frame_large (REQ: ft_c_cover_large, ft_c_prop_large).ldr', 'ft-frame-lg', { visible: false })
    const ptArmLg = makeSubmodelGroup('pt_arm_lg.ldr', 'pt-arm-lg-1')
    const armLgMesh = makeLeafMesh('3035.dat')
    ptArmLg.add(armLgMesh)
    ftFrameLarge.add(ptArmLg)
    ftAbstractFrame.add(ftFrameSmall, ftFrameLarge)

    const ftEmpty = makeSubmodelGroup('ft_oc_payload_bay.ldr', 'ft-payload')
    const customSub = makeSubmodelGroup('wing.ldr', 'asm-wing')
    const wingMesh = makeLeafMesh('3020.dat')
    customSub.add(wingMesh)

    const ctHitMesh = makeLeafMesh('3001.dat')
    ctFull.add(ctHitMesh)

    const cstSub = makeSubmodelGroup('ft_cst_lift_rule(ft_c_frame_large -> ft_c_prop_large).ldr', 'cst-1')
    const cstMesh = makeLeafMesh('3004.dat')
    cstSub.add(cstMesh)

    const transientPt = makeSubmodelGroup('pt_arm_sm.ldr', 'pt-transient', { transient: true })
    const transientMesh = makeLeafMesh('3001.dat')
    transientPt.add(transientMesh)

    scene.add(ctFull, ftFc, ftAbstractFrame, ftEmpty, customSub, cstSub, transientPt)

    // P1: Explicit part-module pin (even if raycast hits a different submodel)
    const pinPartRes = resolveDropInsertTarget({
        activeModel: scene,
        hoveredObject: armMesh,
        uvrModel: uvr,
        activeInsertTarget: { kind: 'part-module', id: 'pt_fc_board', groupId: 'pt-fc-1', label: 'FC Board' },
        previewConfigId: 'ct_ultralight'
    })
    assert.equal(pinPartRes.priority, 'pin')
    assert.equal(pinPartRes.parentId, 'pt-fc-1')
    assert.equal(pinPartRes.partModuleId, 'pt_fc_board')
    assert.equal(pinPartRes.featureId, 'ft_mc_flight_controller')

    // P1: Abstract feature pin resolves to active child option in preview
    const pinAbstractRes = resolveDropInsertTarget({
        activeModel: scene,
        uvrModel: uvr,
        activeInsertTarget: { kind: 'feature', id: 'ft_ma_xor_frame_size' },
        previewConfigId: 'ct_ultralight'
    })
    assert.equal(pinAbstractRes.priority, 'pin')
    assert.equal(pinAbstractRes.featureId, 'ft_c_frame_small')
    assert.equal(pinAbstractRes.partModuleId, 'pt_arm_sm')
    assert.equal(pinAbstractRes.parentId, 'pt-arm-sm-1')

    // P1: Empty feature without pt_* requests auto part-module creation
    const pinEmptyFtRes = resolveDropInsertTarget({
        activeModel: scene,
        uvrModel: uvr,
        activeInsertTarget: { kind: 'feature', id: 'ft_oc_payload_bay' }
    })
    assert.equal(pinEmptyFtRes.priority, 'pin')
    assert.equal(pinEmptyFtRes.featureId, 'ft_oc_payload_bay')
    assert.equal(pinEmptyFtRes.needsAutoPartModuleForFeatureId, 'ft_oc_payload_bay')
    assert.equal(pinEmptyFtRes.parentId, 'ft-payload')

    // P1 hidden/inactive pin -> sets pinnedTargetHiddenFallback: true and falls back to P2 raycast
    const hiddenPinFallbackToRaycast = resolveDropInsertTarget({
        activeModel: scene,
        hoveredObject: wingMesh,
        uvrModel: uvr,
        activeInsertTarget: { kind: 'feature', id: 'ft_c_frame_large' },
        previewConfigId: 'ct_ultralight'
    })
    assert.equal(hiddenPinFallbackToRaycast.pinnedTargetHiddenFallback, true)
    assert.equal(hiddenPinFallbackToRaycast.priority, 'raycast')
    assert.equal(hiddenPinFallbackToRaycast.submodelName, 'wing.ldr')
    assert.equal(hiddenPinFallbackToRaycast.parentId, 'asm-wing')

    // P2: Raycast prefers pt_* > ft_* > non-UVR submodel
    const raycastPt = resolveDropInsertTarget({
        activeModel: scene,
        hoveredObject: armMesh,
        uvrModel: uvr
    })
    assert.equal(raycastPt.priority, 'raycast')
    assert.equal(raycastPt.partModuleId, 'pt_arm_sm')
    assert.equal(raycastPt.featureId, 'ft_c_frame_small')
    assert.equal(raycastPt.parentId, 'pt-arm-sm-1')

    const raycastFt = resolveDropInsertTarget({
        activeModel: scene,
        hoveredObject: ftEmpty,
        uvrModel: uvr
    })
    assert.equal(raycastFt.priority, 'raycast')
    assert.equal(raycastFt.featureId, 'ft_oc_payload_bay')
    assert.equal(raycastFt.parentId, 'ft-payload')

    // P2: Ignores ct_*, ft_cst_*, invisible objects, and transient dragged parts -> falls back to P4 root (or P3)
    for (const ignoredHit of [ctHitMesh, cstMesh, armLgMesh, transientMesh]) {
        const ignoredRes = resolveDropInsertTarget({
            activeModel: scene,
            hoveredObject: ignoredHit,
            uvrModel: uvr
        })
        assert.equal(ignoredRes.priority, 'root')
        assert.equal(ignoredRes.targetGroup, scene)
        assert.equal(ignoredRes.parentId, undefined)
    }

    // P3: Active variant preview prefers lastEditedFeatureId > variant concrete > mandatory concrete
    const variantLastEdited = resolveDropInsertTarget({
        activeModel: scene,
        uvrModel: uvr,
        previewConfigId: 'ct_ultralight',
        lastEditedFeatureId: 'ft_mc_flight_controller'
    })
    assert.equal(variantLastEdited.priority, 'variant')
    assert.equal(variantLastEdited.featureId, 'ft_mc_flight_controller')
    assert.equal(variantLastEdited.partModuleId, 'pt_fc_board')

    const variantSpecific = resolveDropInsertTarget({
        activeModel: scene,
        uvrModel: uvr,
        previewConfigId: 'ct_ultralight'
    })
    assert.equal(variantSpecific.priority, 'variant')
    assert.equal(variantSpecific.featureId, 'ft_c_frame_small')
    assert.equal(variantSpecific.partModuleId, 'pt_arm_sm')

    // When only mandatory core feature is visible/active -> picks mandatory core concrete feature
    const variantCoreOnly = resolveDropInsertTarget({
        activeModel: scene,
        uvrModel: uvr,
        activeFeatureIds: ['ft_mc_flight_controller']
    })
    assert.equal(variantCoreOnly.priority, 'variant')
    assert.equal(variantCoreOnly.featureId, 'ft_mc_flight_controller')
    assert.equal(variantCoreOnly.partModuleId, 'pt_fc_board')

    // P4: Root fallback with hidden pin sets pinnedTargetHiddenFallback: true
    const rootFromHiddenPin = resolveDropInsertTarget({
        activeModel: scene,
        hoveredObject: armLgMesh,
        uvrModel: uvr,
        activeInsertTarget: { kind: 'part-module', id: 'pt_arm_lg' }
    })
    assert.equal(rootFromHiddenPin.priority, 'root')
    assert.equal(rootFromHiddenPin.pinnedTargetHiddenFallback, true)
    assert.equal(rootFromHiddenPin.targetGroup, scene)
})

test('resolveDropInsertTarget handles null hoveredObject, shared pt_* root fallback, and missing activeModel', () => {
    const uvr = parseUvrModel(createFpvDroneUvrDocument())

    const scene = new Group()
    scene.name = 'model-root'

    const sharedPt = makeSubmodelGroup('pt_fc_board.ldr', 'pt-shared-fc')
    const sharedMesh = makeLeafMesh('3022.dat')
    sharedPt.add(sharedMesh)

    const rootBrick = makeLeafMesh('3001.dat')
    const manipulator = new Group()
    manipulator.name = 'manipulator'
    const manipulatorMesh = makeLeafMesh('3005.dat')
    manipulator.add(manipulatorMesh)

    scene.add(sharedPt, rootBrick, manipulator)

    // Pure P4 root fallback: hoveredObject null + no pin + no active preview
    const pureRoot = resolveDropInsertTarget({
        activeModel: scene,
        hoveredObject: null,
        uvrModel: uvr
    })
    assert.equal(pureRoot.priority, 'root')
    assert.equal(pureRoot.targetGroup, scene)
    assert.equal(pureRoot.parentId, undefined)
    assert.equal(pureRoot.submodelName, undefined)
    assert.equal(pureRoot.pinnedTargetHiddenFallback, undefined)

    // Root-level brick and manipulator helper do not match P2 submodels -> fall back to P4 root
    for (const nonSubHit of [rootBrick, manipulatorMesh]) {
        const res = resolveDropInsertTarget({
            activeModel: scene,
            hoveredObject: nonSubHit,
            uvrModel: uvr
        })
        assert.equal(res.priority, 'root')
        assert.equal(res.targetGroup, scene)
        assert.equal(res.parentId, undefined)
    }

    // P2 raycast on a shared pt_* placed outside ft_* resolves enclosing owner feature from uvrModel.parts
    const sharedPtRaycast = resolveDropInsertTarget({
        activeModel: scene,
        hoveredObject: sharedMesh,
        uvrModel: uvr,
        previewConfigId: 'ct_ultralight'
    })
    assert.equal(sharedPtRaycast.priority, 'raycast')
    assert.equal(sharedPtRaycast.partModuleId, 'pt_fc_board')
    assert.equal(sharedPtRaycast.parentId, 'pt-shared-fc')
    assert.equal(sharedPtRaycast.featureId, 'ft_mc_flight_controller')

    // Without activeModel: P1 part-module pin resolves metadata directly
    const noModelPinPart = resolveDropInsertTarget({
        activeModel: null,
        uvrModel: uvr,
        activeInsertTarget: { kind: 'part-module', id: 'pt_fc_board', groupId: 'custom-fc-gid' }
    })
    assert.equal(noModelPinPart.priority, 'pin')
    assert.equal(noModelPinPart.targetGroup, undefined)
    assert.equal(noModelPinPart.parentId, 'custom-fc-gid')
    assert.equal(noModelPinPart.submodelName, 'pt_fc_board.ldr')
    assert.equal(noModelPinPart.partModuleId, 'pt_fc_board')
    assert.equal(noModelPinPart.featureId, 'ft_mc_flight_controller')

    // Without activeModel: P1 feature pin without pt_* requests auto part-module creation
    const noModelEmptyFt = resolveDropInsertTarget({
        activeModel: undefined,
        uvrModel: uvr,
        activeInsertTarget: { kind: 'feature', id: 'ft_oc_payload_bay' }
    })
    assert.equal(noModelEmptyFt.priority, 'pin')
    assert.equal(noModelEmptyFt.targetGroup, undefined)
    assert.equal(noModelEmptyFt.featureId, 'ft_oc_payload_bay')
    assert.equal(noModelEmptyFt.needsAutoPartModuleForFeatureId, 'ft_oc_payload_bay')

    // Without activeModel: P3 active variant preview resolves partModuleRefs[0] of lastEditedFeatureId
    const noModelVariant = resolveDropInsertTarget({
        activeModel: null,
        uvrModel: uvr,
        previewConfigId: 'ct_ultralight',
        lastEditedFeatureId: 'ft_c_frame_small'
    })
    assert.equal(noModelVariant.priority, 'variant')
    assert.equal(noModelVariant.targetGroup, undefined)
    assert.equal(noModelVariant.featureId, 'ft_c_frame_small')
    assert.equal(noModelVariant.partModuleId, 'pt_arm_sm')
    assert.equal(noModelVariant.submodelName, 'pt_arm_sm.ldr')

    // Without activeModel, uvrModel, or hoveredObject: P4 root fallback yields undefined targetGroup
    const emptyFallback = resolveDropInsertTarget({
        activeModel: null,
        hoveredObject: null,
        uvrModel: null
    })
    assert.equal(emptyFallback.priority, 'root')
    assert.equal(emptyFallback.targetGroup, undefined)
    assert.equal(emptyFallback.parentId, undefined)
})

test('toggleUvrFeatureSelection and findMatchingUvrConfigurationId handle XOR single-choice, OR multi-choice, and optional descendant cleanup', () => {
    const baseDoc = createFpvDroneUvrDocument()
    const multiDoc: CustomLDrawDocument = {
        ...baseDoc,
        parts: [
            ...baseDoc.parts,
            {
                id: 'ft-sensors',
                name: 'ft_oa_or_sensors.ldr',
                submodel: 'ft_oa_or_sensors.ldr',
                color: '16',
                position: { x: 0, y: 0, z: 0 },
                orientation: [...IDENTITY_ORIENTATION_16]
            },
            {
                id: 'ft-led',
                name: 'ft_oc_led_kit.ldr',
                submodel: 'ft_oc_led_kit.ldr',
                color: '16',
                position: { x: 0, y: 0, z: 0 },
                orientation: [...IDENTITY_ORIENTATION_16]
            }
        ],
        submodels: [
            ...baseDoc.submodels,
            {
                name: 'ft_oa_or_sensors.ldr',
                parts: [
                    {
                        id: 'ref-gps',
                        name: 'ft_oc_gps_module.ldr',
                        submodel: 'ft_oc_gps_module.ldr',
                        color: '16',
                        position: { x: 0, y: 0, z: 0 },
                        orientation: [...IDENTITY_ORIENTATION_16]
                    },
                    {
                        id: 'ref-lidar',
                        name: 'ft_oc_lidar_module.ldr',
                        submodel: 'ft_oc_lidar_module.ldr',
                        color: '16',
                        position: { x: 0, y: 0, z: 0 },
                        orientation: [...IDENTITY_ORIENTATION_16]
                    }
                ]
            },
            { name: 'ft_oc_gps_module.ldr', parts: [] },
            { name: 'ft_oc_lidar_module.ldr', parts: [] },
            { name: 'ft_oc_led_kit.ldr', parts: [] }
        ]
    }
    const uvr = parseUvrModel(multiDoc)

    // Matching preset lookup works regardless of order / non-canonical suffixes
    const ultralightCfg = uvr.configurations.find(c => c.id === 'ct_ultralight')
    assert.ok(ultralightCfg)
    assert.equal(
        findMatchingUvrConfigurationId(uvr, [...ultralightCfg.requiredFeatures].reverse().map(id => `${id}.ldr`)),
        'ct_ultralight'
    )

    // XOR single-choice switches sibling exclusively and preserves other groups
    const switchedXor = toggleUvrFeatureSelection(uvr, ultralightCfg.requiredFeatures, 'ft_c_frame_large')
    assert.equal(switchedXor.includes('ft_c_frame_small'), false)
    assert.equal(switchedXor.includes('ft_c_frame_large'), true)
    assert.equal(switchedXor.includes('ft_c_batt_small'), true)
    assert.equal(findMatchingUvrConfigurationId(uvr, switchedXor), null)

    // Clicking the already selected XOR choice keeps it selected
    const reClickedXor = toggleUvrFeatureSelection(uvr, switchedXor, 'ft_c_frame_large')
    assert.deepEqual(reClickedXor, switchedXor)

    // OR multiple-choice allows selecting multiple siblings and toggling one off independently
    const withGps = toggleUvrFeatureSelection(uvr, ultralightCfg.requiredFeatures, 'ft_oc_gps_module')
    const withGpsAndLidar = toggleUvrFeatureSelection(uvr, withGps, 'ft_oc_lidar_module')
    assert.equal(withGpsAndLidar.includes('ft_oc_gps_module'), true)
    assert.equal(withGpsAndLidar.includes('ft_oc_lidar_module'), true)

    const withoutGps = toggleUvrFeatureSelection(uvr, withGpsAndLidar, 'ft_oc_gps_module')
    assert.equal(withoutGps.includes('ft_oc_gps_module'), false)
    assert.equal(withoutGps.includes('ft_oc_lidar_module'), true)

    // Optional standalone feature toggles on and off
    const withLed = toggleUvrFeatureSelection(uvr, ultralightCfg.requiredFeatures, 'ft_oc_led_kit')
    assert.equal(withLed.includes('ft_oc_led_kit'), true)
    const withoutLed = toggleUvrFeatureSelection(uvr, withLed, 'ft_oc_led_kit')
    assert.equal(withoutLed.includes('ft_oc_led_kit'), false)

    // Deselecting an optional parent clears selected descendants so activateParents does not re-enable it
    const clearedSensors = toggleUvrFeatureSelection(uvr, withGpsAndLidar, 'ft_oa_or_sensors')
    assert.equal(clearedSensors.includes('ft_oa_or_sensors'), false)
    assert.equal(clearedSensors.includes('ft_oc_gps_module'), false)
    assert.equal(clearedSensors.includes('ft_oc_lidar_module'), false)

    // Unknown feature ID leaves canonicalized selection untouched
    assert.deepEqual(
        toggleUvrFeatureSelection(uvr, ['ft_c_frame_small.ldr'], 'ft_nonexistent'),
        ['ft_c_frame_small']
    )
})
