import assert from 'node:assert/strict'
import test from 'node:test'

import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from 'three'

import {
    createFpvDroneUvrDocument,
    CustomLDrawDocument,
    parseUvrModel,
    UvrModel,
    validateUvrSelection
} from 'productboard-ldraw'

import { PlainConstraintMessage } from '../src/scripts/functions/plainLabels'
import {
    activateUvrFeatureSelection,
    applyConstraintAutoFixSelection,
    defaultFeatureSelection,
    findMatchingUvrConfigurationId,
    IDENTITY_ORIENTATION_16,
    isValidBrickInsertSubmodelGroup,
    resolveCommonInsertGroupForSelection,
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

test('isValidBrickInsertSubmodelGroup and P2 raycast reject pick-1 (xor) / pick-any (or) groups as direct brick parents', () => {
    const uvrDoc = createFpvDroneUvrDocument()
    const uvr = parseUvrModel(uvrDoc)

    const scene = new Group()
    scene.name = 'main.ldr'

    const xorGroup = makeSubmodelGroup('ft_ma_xor_frame_size.ldr', 'ft-xor-frame')
    const orGroup = makeSubmodelGroup('ft_oa_or_sensors.ldr', 'ft-or-sensors')
    const choiceSmall = makeSubmodelGroup('ft_c_frame_small.ldr', 'ft-frame-small', { visible: true })
    const ptArmSm = makeSubmodelGroup('pt_arm_sm.ldr', 'pt-arm-sm-1', { visible: true })
    const choiceLarge = makeSubmodelGroup('ft_c_frame_large.ldr', 'ft-frame-large', { visible: false })
    const ctGroup = makeSubmodelGroup('ct_ultralight (ft_c_frame_small).ldr', 'ct-ultralight')
    const cstGroup = makeSubmodelGroup('ft_cst_rule (ft_c_frame_small => ft_oc_payload_bay).ldr', 'cst-rule')
    const emptyChoice = makeSubmodelGroup('ft_oc_payload_bay.ldr', 'ft-payload', { visible: true })
    const regularGroup = makeSubmodelGroup('custom_chassis.ldr', 'grp-chassis')

    choiceSmall.add(ptArmSm)
    xorGroup.add(choiceSmall, choiceLarge)
    scene.add(xorGroup, orGroup, ctGroup, cstGroup, emptyChoice, regularGroup)

    assert.equal(isValidBrickInsertSubmodelGroup(xorGroup, uvr), false)
    assert.equal(isValidBrickInsertSubmodelGroup(orGroup, uvr), false)
    assert.equal(isValidBrickInsertSubmodelGroup(ctGroup, uvr), false)
    assert.equal(isValidBrickInsertSubmodelGroup(cstGroup, uvr), false)
    assert.equal(isValidBrickInsertSubmodelGroup(choiceSmall, uvr), true)
    assert.equal(isValidBrickInsertSubmodelGroup(ptArmSm, uvr), true)
    assert.equal(isValidBrickInsertSubmodelGroup(emptyChoice, uvr), true)
    assert.equal(isValidBrickInsertSubmodelGroup(regularGroup, uvr), true)
    // Also works without uvrModel (e.g. non-UVR/direct check in ProductVersionEditor)
    assert.equal(isValidBrickInsertSubmodelGroup(xorGroup), false)
    assert.equal(isValidBrickInsertSubmodelGroup(orGroup), false)

    // P2: Hovering/selecting ft_ma_xor_frame_size with active ft_c_frame_small resolves into pt_arm_sm, never xorGroup
    const xorResolvedToActiveChoice = resolveDropInsertTarget({
        activeModel: scene,
        hoveredObject: xorGroup,
        uvrModel: uvr,
        selectedFeatureIds: ['ft_c_frame_small']
    })
    assert.notEqual(xorResolvedToActiveChoice.targetGroup, xorGroup)
    assert.equal(xorResolvedToActiveChoice.targetGroup, ptArmSm)
    assert.equal(xorResolvedToActiveChoice.partModuleId, 'pt_arm_sm')

    // P2: Hovering/selecting an empty concrete feature/choice resolves directly to the feature/choice
    const emptyChoiceRes = resolveDropInsertTarget({
        activeModel: scene,
        hoveredObject: emptyChoice,
        uvrModel: uvr,
        activeFeatureIds: ['ft_c_frame_small', 'ft_oc_payload_bay']
    })
    assert.equal(emptyChoiceRes.priority, 'raycast')
    assert.equal(emptyChoiceRes.targetGroup, emptyChoice)
    assert.equal(emptyChoiceRes.featureId, 'ft_oc_payload_bay')

    // P2: Hovering/selecting xorGroup without uvrModel (or without active child) never inserts into xorGroup
    const xorNoUvrRes = resolveDropInsertTarget({
        activeModel: scene,
        hoveredObject: xorGroup,
        uvrModel: null
    })
    assert.equal(xorNoUvrRes.priority, 'root')
    assert.equal(xorNoUvrRes.targetGroup, scene)
})

test('resolveCommonInsertGroupForSelection finds lowest valid common ancestor across multi-selected nodes', () => {
    const model = new Group()
    model.name = 'main.ldr'

    const componentA = makeSubmodelGroup('component_a.ldr', 'comp-a')
    const xorGroup = makeSubmodelGroup('ft_ma_xor_style.ldr', 'ft-xor')
    const choice1 = makeSubmodelGroup('ft_c_style_one.ldr', 'ft-c-1')
    const choice2 = makeSubmodelGroup('ft_c_style_two.ldr', 'ft-c-2')
    const pt1 = makeSubmodelGroup('pt_part_one.ldr', 'pt-1')
    const brick1a = makeLeafMesh('3001.dat')
    const brick1b = makeLeafMesh('3002.dat')
    const brick2 = makeLeafMesh('3003.dat')

    const groupB = makeSubmodelGroup('group_b.ldr', 'grp-b')
    const brickB = makeLeafMesh('3004.dat')

    pt1.add(brick1a, brick1b)
    choice1.add(pt1)
    choice2.add(brick2)
    xorGroup.add(choice1, choice2)
    componentA.add(xorGroup)
    groupB.add(brickB)
    model.add(componentA, groupB)

    // Same group -> returns pt1
    assert.equal(resolveCommonInsertGroupForSelection(model, [brick1a, brick1b]), pt1)
    // Different choices under xor -> skips invalid xorGroup and returns valid componentA
    assert.equal(resolveCommonInsertGroupForSelection(model, [brick1a, brick2]), componentA)
    // Different root branches -> falls back to null (root)
    assert.equal(resolveCommonInsertGroupForSelection(model, [brick1a, brickB]), null)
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

function makeTestPart(id: string, name: string, submodel?: string) {
    return {
        id,
        name,
        ...(submodel ? { submodel } : {}),
        color: '16',
        position: { x: 0, y: 0, z: 0 },
        orientation: [...IDENTITY_ORIENTATION_16]
    }
}

test('activateUvrFeatureSelection handles XOR-in-XOR, OR-in-XOR, Optional-in-Choice, idempotency, and multi-parent chains', () => {
    const nestedDoc: CustomLDrawDocument = {
        version: 2,
        rootName: 'nested-choices.ldr',
        parts: [
            makeTestPart('p-outer', 'ft_ma_xor_outer.ldr', 'ft_ma_xor_outer.ldr'),
            makeTestPart('p-opt-bay', 'ft_oc_payload_bay.ldr', 'ft_oc_payload_bay.ldr'),
            makeTestPart('p-opt-sensors', 'ft_oa_or_sensors.ldr', 'ft_oa_or_sensors.ldr')
        ],
        submodels: [
            {
                name: 'ft_ma_xor_outer.ldr',
                parts: [
                    makeTestPart('p-outer-a', 'ft_c_outer_a.ldr', 'ft_c_outer_a.ldr'),
                    makeTestPart('p-outer-b', 'ft_a_xor_outer_b.ldr', 'ft_a_xor_outer_b.ldr'),
                    makeTestPart('p-outer-c', 'ft_c_outer_c.ldr', 'ft_c_outer_c.ldr'),
                    makeTestPart('p-outer-or', 'ft_a_or_outer_d.ldr', 'ft_a_or_outer_d.ldr')
                ]
            },
            {
                name: 'ft_c_outer_a.ldr',
                parts: [makeTestPart('b-outer-a', '3001.dat')]
            },
            {
                name: 'ft_a_xor_outer_b.ldr',
                parts: [
                    makeTestPart('p-inner-1', 'ft_c_inner_1.ldr', 'ft_c_inner_1.ldr'),
                    makeTestPart('p-inner-2', 'ft_c_inner_2.ldr', 'ft_c_inner_2.ldr')
                ]
            },
            {
                name: 'ft_c_inner_1.ldr',
                parts: [makeTestPart('b-inner-1', '3002.dat')]
            },
            {
                name: 'ft_c_inner_2.ldr',
                parts: [makeTestPart('b-inner-2', '3003.dat')]
            },
            {
                name: 'ft_c_outer_c.ldr',
                parts: [
                    makeTestPart('p-mand-inner', 'ft_ma_xor_inner.ldr', 'ft_ma_xor_inner.ldr')
                ]
            },
            {
                name: 'ft_ma_xor_inner.ldr',
                parts: [
                    makeTestPart('p-sub-1', 'ft_c_sub_1.ldr', 'ft_c_sub_1.ldr'),
                    makeTestPart('p-sub-2', 'ft_c_sub_2.ldr', 'ft_c_sub_2.ldr')
                ]
            },
            { name: 'ft_c_sub_1.ldr', parts: [] },
            { name: 'ft_c_sub_2.ldr', parts: [] },
            {
                name: 'ft_a_or_outer_d.ldr',
                parts: [
                    makeTestPart('p-d-opt1', 'ft_oc_outer_d_opt1.ldr', 'ft_oc_outer_d_opt1.ldr'),
                    makeTestPart('p-d-opt2', 'ft_oc_outer_d_opt2.ldr', 'ft_oc_outer_d_opt2.ldr')
                ]
            },
            { name: 'ft_oc_outer_d_opt1.ldr', parts: [] },
            { name: 'ft_oc_outer_d_opt2.ldr', parts: [] },
            {
                name: 'ft_oc_payload_bay.ldr',
                parts: [
                    makeTestPart('p-mount-a', 'ft_oc_mount_left.ldr', 'ft_oc_mount_left.ldr'),
                    makeTestPart('p-mount-b', 'ft_oc_mount_right.ldr', 'ft_oc_mount_right.ldr')
                ]
            },
            { name: 'ft_oc_mount_left.ldr', parts: [] },
            { name: 'ft_oc_mount_right.ldr', parts: [] },
            {
                name: 'ft_oa_or_sensors.ldr',
                parts: [
                    makeTestPart('p-gps', 'ft_oc_gps_module.ldr', 'ft_oc_gps_module.ldr'),
                    makeTestPart('p-lidar', 'ft_oc_lidar_module.ldr', 'ft_oc_lidar_module.ldr')
                ]
            },
            { name: 'ft_oc_gps_module.ldr', parts: [] },
            { name: 'ft_oc_lidar_module.ldr', parts: [] }
        ]
    }
    const uvr = parseUvrModel(nestedDoc)

    // 1. XOR-in-XOR via abstract derived XOR child (ft_ma_xor_outer -> ft_a_xor_outer_b -> ft_c_inner_2)
    const fromOuterAToInner2 = activateUvrFeatureSelection(uvr, ['ft_c_outer_a'], 'ft_c_inner_2')
    assert.equal(fromOuterAToInner2.includes('ft_c_outer_a'), false)
    assert.equal(fromOuterAToInner2.includes('ft_a_xor_outer_b'), true)
    assert.equal(fromOuterAToInner2.includes('ft_c_inner_2'), true)
    assert.equal(validateUvrSelection(uvr, fromOuterAToInner2).valid, true)

    // Switching back from nested ft_c_inner_2 -> ft_c_outer_a clears both ft_a_xor_outer_b and its descendants
    const backToOuterA = activateUvrFeatureSelection(uvr, fromOuterAToInner2, 'ft_c_outer_a')
    assert.equal(backToOuterA.includes('ft_c_outer_a'), true)
    assert.equal(backToOuterA.includes('ft_a_xor_outer_b'), false)
    assert.equal(backToOuterA.includes('ft_c_inner_2'), false)
    assert.equal(validateUvrSelection(uvr, backToOuterA).valid, true)

    // 2. XOR-in-XOR via concrete option containing mandatory nested XOR group (ft_c_outer_c -> ft_ma_xor_inner -> ft_c_sub_2)
    const toSub2 = activateUvrFeatureSelection(uvr, backToOuterA, 'ft_c_sub_2')
    assert.equal(toSub2.includes('ft_c_outer_a'), false)
    assert.equal(toSub2.includes('ft_c_outer_c'), true)
    assert.equal(toSub2.includes('ft_c_sub_2'), true)
    assert.equal(toSub2.includes('ft_ma_xor_inner'), false)
    assert.equal(validateUvrSelection(uvr, toSub2).valid, true)

    const backFromSub2 = activateUvrFeatureSelection(uvr, toSub2, 'ft_c_outer_a')
    assert.equal(backFromSub2.includes('ft_c_outer_a'), true)
    assert.equal(backFromSub2.includes('ft_c_outer_c'), false)
    assert.equal(backFromSub2.includes('ft_c_sub_2'), false)
    assert.equal(validateUvrSelection(uvr, backFromSub2).valid, true)

    // 3. OR-in-XOR (ft_ma_xor_outer -> ft_a_or_outer_d -> ft_oc_outer_d_opt1)
    const toOrInXor = activateUvrFeatureSelection(uvr, backFromSub2, 'ft_oc_outer_d_opt1')
    assert.equal(toOrInXor.includes('ft_c_outer_a'), false)
    assert.equal(toOrInXor.includes('ft_a_or_outer_d'), true)
    assert.equal(toOrInXor.includes('ft_oc_outer_d_opt1'), true)
    assert.equal(validateUvrSelection(uvr, toOrInXor).valid, true)

    // 4. Optional-in-Choice & standalone OR group activation + idempotency
    const withMountAndGps = activateUvrFeatureSelection(
        uvr,
        toOrInXor,
        ['ft_oc_mount_left', 'ft_oc_gps_module']
    )
    assert.equal(withMountAndGps.includes('ft_oc_payload_bay'), true)
    assert.equal(withMountAndGps.includes('ft_oc_mount_left'), true)
    assert.equal(withMountAndGps.includes('ft_oa_or_sensors'), true)
    assert.equal(withMountAndGps.includes('ft_oc_gps_module'), true)
    assert.equal(validateUvrSelection(uvr, withMountAndGps).valid, true)

    // Re-activating an already active OR / optional choice chain keeps it active (idempotent)
    const reActivatedOr = activateUvrFeatureSelection(uvr, withMountAndGps, ['ft_oa_or_sensors', 'ft_oc_gps_module'])
    assert.equal(sameFeatureSet(reActivatedOr, withMountAndGps), true)
    const reActivatedOptional = activateUvrFeatureSelection(uvr, withMountAndGps, 'ft_oc_payload_bay')
    assert.equal(sameFeatureSet(reActivatedOptional, withMountAndGps), true)

    // Empty or unknown target is a safe no-op
    assert.deepEqual(activateUvrFeatureSelection(uvr, ['ft_c_outer_a.ldr'], []), ['ft_c_outer_a'])
    assert.deepEqual(activateUvrFeatureSelection(uvr, ['ft_c_outer_a.ldr'], 'ft_nonexistent'), ['ft_c_outer_a'])
})

test('toggleUvrFeatureSelection activates nested chains and cleans up empty optional or/xor ancestors on last-child deselection', () => {
    const doc: CustomLDrawDocument = {
        version: 2,
        rootName: 'nested-cleanup.ldr',
        parts: [
            makeTestPart('p-xor', 'ft_ma_xor_frame.ldr', 'ft_ma_xor_frame.ldr'),
            makeTestPart('p-sensors', 'ft_oa_or_sensors.ldr', 'ft_oa_or_sensors.ldr'),
            makeTestPart('p-payload', 'ft_oc_payload_bay.ldr', 'ft_oc_payload_bay.ldr'),
            makeTestPart('p-opt-xor', 'ft_oa_xor_gimbal.ldr', 'ft_oa_xor_gimbal.ldr')
        ],
        submodels: [
            {
                name: 'ft_ma_xor_frame.ldr',
                parts: [
                    makeTestPart('p-fa', 'ft_c_frame_a.ldr', 'ft_c_frame_a.ldr'),
                    makeTestPart('p-fb', 'ft_a_xor_frame_b.ldr', 'ft_a_xor_frame_b.ldr')
                ]
            },
            { name: 'ft_c_frame_a.ldr', parts: [] },
            {
                name: 'ft_a_xor_frame_b.ldr',
                parts: [
                    makeTestPart('p-fb1', 'ft_c_frame_b1.ldr', 'ft_c_frame_b1.ldr'),
                    makeTestPart('p-fb2', 'ft_c_frame_b2.ldr', 'ft_c_frame_b2.ldr')
                ]
            },
            { name: 'ft_c_frame_b1.ldr', parts: [] },
            { name: 'ft_c_frame_b2.ldr', parts: [] },
            {
                name: 'ft_oa_or_sensors.ldr',
                parts: [
                    makeTestPart('p-gps', 'ft_oc_gps_module.ldr', 'ft_oc_gps_module.ldr'),
                    makeTestPart('p-lidar', 'ft_oc_lidar_module.ldr', 'ft_oc_lidar_module.ldr')
                ]
            },
            { name: 'ft_oc_gps_module.ldr', parts: [] },
            { name: 'ft_oc_lidar_module.ldr', parts: [] },
            {
                name: 'ft_oc_payload_bay.ldr',
                parts: [
                    makeTestPart('p-mounts', 'ft_oa_or_mounts.ldr', 'ft_oa_or_mounts.ldr')
                ]
            },
            {
                name: 'ft_oa_or_mounts.ldr',
                parts: [
                    makeTestPart('p-m1', 'ft_c_mount_iso.ldr', 'ft_c_mount_iso.ldr')
                ]
            },
            { name: 'ft_c_mount_iso.ldr', parts: [] },
            {
                name: 'ft_oa_xor_gimbal.ldr',
                parts: [
                    makeTestPart('p-gimbal-or', 'ft_oa_or_gimbal_opts.ldr', 'ft_oa_or_gimbal_opts.ldr'),
                    makeTestPart('p-gimbal-fixed', 'ft_c_gimbal_fixed.ldr', 'ft_c_gimbal_fixed.ldr')
                ]
            },
            {
                name: 'ft_oa_or_gimbal_opts.ldr',
                parts: [
                    makeTestPart('p-gimbal-stab', 'ft_oc_gimbal_stab.ldr', 'ft_oc_gimbal_stab.ldr')
                ]
            },
            { name: 'ft_oc_gimbal_stab.ldr', parts: [] },
            { name: 'ft_c_gimbal_fixed.ldr', parts: [] }
        ]
    }
    const uvr = parseUvrModel(doc)

    // Nested toggle onto ft_c_frame_b2 activates parent ft_a_xor_frame_b and clears ft_c_frame_a
    const nestedSwitched = toggleUvrFeatureSelection(uvr, ['ft_c_frame_a'], 'ft_c_frame_b2')
    assert.equal(nestedSwitched.includes('ft_c_frame_a'), false)
    assert.equal(nestedSwitched.includes('ft_a_xor_frame_b'), true)
    assert.equal(nestedSwitched.includes('ft_c_frame_b2'), true)
    assert.equal(validateUvrSelection(uvr, nestedSwitched).valid, true)

    // Toggle on ft_oc_gps_module & ft_oc_lidar_module activates ft_oa_or_sensors; removing last leaves no group_or violation
    const withGps = toggleUvrFeatureSelection(uvr, nestedSwitched, 'ft_oc_gps_module')
    const withBothSensors = toggleUvrFeatureSelection(uvr, withGps, 'ft_oc_lidar_module')
    assert.equal(withBothSensors.includes('ft_oa_or_sensors'), true)

    const onlyLidar = toggleUvrFeatureSelection(uvr, withBothSensors, 'ft_oc_gps_module')
    assert.equal(onlyLidar.includes('ft_oa_or_sensors'), true)
    assert.equal(onlyLidar.includes('ft_oc_lidar_module'), true)
    assert.equal(validateUvrSelection(uvr, onlyLidar).valid, true)

    const noSensors = toggleUvrFeatureSelection(uvr, onlyLidar, 'ft_oc_lidar_module')
    assert.equal(noSensors.includes('ft_oc_lidar_module'), false)
    assert.equal(noSensors.includes('ft_oa_or_sensors'), false)
    assert.equal(validateUvrSelection(uvr, noSensors).valid, true)

    // Optional concrete parent (ft_oc_payload_bay) -> optional abstract OR (ft_oa_or_mounts) -> ft_c_mount_iso
    const withMount = toggleUvrFeatureSelection(uvr, noSensors, 'ft_c_mount_iso')
    assert.equal(withMount.includes('ft_oc_payload_bay'), true)
    assert.equal(withMount.includes('ft_oa_or_mounts'), true)
    assert.equal(withMount.includes('ft_c_mount_iso'), true)
    assert.equal(validateUvrSelection(uvr, withMount).valid, true)

    const withoutMount = toggleUvrFeatureSelection(uvr, withMount, 'ft_c_mount_iso')
    assert.equal(withoutMount.includes('ft_c_mount_iso'), false)
    assert.equal(withoutMount.includes('ft_oa_or_mounts'), false)
    assert.equal(withoutMount.includes('ft_oc_payload_bay'), true)
    assert.equal(validateUvrSelection(uvr, withoutMount).valid, true)

    // Cascading cleanup: optional abstract XOR (ft_oa_xor_gimbal) -> optional abstract OR (ft_oa_or_gimbal_opts) -> ft_oc_gimbal_stab
    const withGimbalStab = toggleUvrFeatureSelection(uvr, ['ft_c_frame_a'], 'ft_oc_gimbal_stab')
    assert.equal(withGimbalStab.includes('ft_oa_xor_gimbal'), true)
    assert.equal(withGimbalStab.includes('ft_oa_or_gimbal_opts'), true)
    assert.equal(withGimbalStab.includes('ft_oc_gimbal_stab'), true)
    assert.equal(validateUvrSelection(uvr, withGimbalStab).valid, true)

    const afterGimbalDeselect = toggleUvrFeatureSelection(uvr, withGimbalStab, 'ft_oc_gimbal_stab')
    assert.equal(afterGimbalDeselect.includes('ft_oc_gimbal_stab'), false)
    assert.equal(afterGimbalDeselect.includes('ft_oa_or_gimbal_opts'), false)
    assert.equal(afterGimbalDeselect.includes('ft_oa_xor_gimbal'), false)
    const gimbalValidation = validateUvrSelection(uvr, afterGimbalDeselect)
    assert.equal(gimbalValidation.valid, true)
    assert.equal(gimbalValidation.violations.some(v => v.kind === 'group_or' || v.kind === 'group_xor'), false)
})
