import * as assert from 'node:assert/strict'
import { test } from 'node:test'

import { Box3, BoxGeometry, BoxHelper, BufferGeometry, Euler, GridHelper, Group, LineBasicMaterial, LineSegments, Material, Matrix4, Mesh, MeshStandardMaterial, Quaternion, ShaderMaterial, Vector3 } from 'three'
import type { LDrawLoader } from 'three/examples/jsm/loaders/LDrawLoader'

import {
    addUvrFeatureNode,
    addUvrLocalConstraintTarget,
    applyOperationsToCustomDocument,
    applyStandardMaterial,
    assignPartModuleToFeature,
    classifyUvrConstraintExpression,
    clearOriginalMaterial,
    ColorOperation,
    computeDocumentPatch,
    computeNextSemVer,
    ConstraintOperation,
    correctColorChanges,
    createFpvDroneUvrDocument,
    createMergePlan,
    createModularAutomationCellUvrDocument,
    createUvrPartModule,
    customDocumentToLDrawText,
    CustomLDrawDocument,
    CustomLDrawModelPart,
    DeleteOperation,
    deleteUvrFeatureNode,
    deriveUvrVariant,
    disposeObjectResources,
    ensureUvrPartModuleForFeature,
    evaluateBooleanExpression,
    exportUvrToUvl,
    finalizeMergedOperations,
    findEditableObjectById,
    findUvrGlobalConstraintByName,
    findVersionForOperation,
    flattenCustomLDrawModel,
    formatUvrBooleanExpression,
    getOriginalMaterial,
    getVersionColorHSL,
    InsertOperation,
    insertUvrHierarchyNode,
    instantiateWrappedPart,
    isConditionalLineSegments,
    isCustomLDrawDocument,
    isEditableModelObject,
    isSharedLDrawGeometry,
    isSharedLDrawMaterial,
    ldrawModelToCustomDocument,
    MoveOperation,
    moveMergeStep,
    normalizeCustomLDrawModel,
    orientationToRowMajorMatrix3,
    parseCustomLDrawDelta,
    parseCustomLDrawModel,
    parseLDrawSnippet,
    Parser,
    parseUvrBooleanExpression,
    parseUvrModel,
    parseUvrSubmodelName,
    renameUvrSubmodel,
    removeGridHelpers,
    removeUvrLocalConstraintTarget,
    renderPreparation,
    ReparentOperation,
    reparentPartsInDocument,
    reparentUvrFeatureNode,
    resolveMergeConflict,
    RotateOperation,
    selectbyId,
    selectCleanup,
    SelectOperation,
    serializeCustomLDrawModel,
    setOriginalMaterial,
    SubmodelOperation,
    toggleMergeStep,
    tokenizeUvrBooleanExpression,
    unselectbyId,
    updateBox,
    updateGrid,
    updateHelper,
    updateUvrFeatureConstraints,
    updateUvrFeatureMetadata,
    updateUvrGlobalConstraint,
    VariantOperation,
    upsertUvrConfiguration,
    upsertUvrGlobalConstraint,
    UvrExprNode,
    UvrFormulaError,
    validateBooleanExpression,
    validateUvrFormula,
    validateUvrSelection,
    validateVersionsForMerge,
    wrapPartGroup
} from '../src/main'

function createMockLoader(): LDrawLoader {
    const materials = new Map<string, MaterialMock>()
    class MaterialMock extends MeshStandardMaterial {
        constructor(code: string) {
            super()
            this.userData['code'] = code
            this.userData['edgeMaterial'] = undefined
        }
    }
    const getMaterial = (code: string) => {
        if (!materials.has(code)) {
            materials.set(code, new MaterialMock(code))
        }
        return materials.get(code)
    }
    const loader = {
        getMaterial,
        parse: (snippet: string, onLoad: (group: Group) => void) => {
            const tokens = snippet.trim().split(/\s+/)
            const color = tokens[1] || '16'
            const partName = tokens[tokens.length - 1] || '3001.dat'
            const wrapper = new Group()
            const part = new Group()
            part.name = partName
            const mesh = new Mesh(new BoxGeometry(20, 24, 40), getMaterial(color))
            part.add(mesh)
            wrapper.add(part)
            onLoad(wrapper)
        }
    }
    return loader as unknown as LDrawLoader
}

function createEditorTestScene(): Group {
    const model = new Group()
    const manipulator = new Group()
    manipulator.name = 'manipulator'
    manipulator.visible = false
    const box = new BoxHelper(new Mesh(new BoxGeometry()))
    box.name = 'box'
    box.visible = false
    model.add(manipulator)
    model.add(box)
    return model
}

test('CustomLDrawModel remains backwards compatible with flat part arrays', () => {
    const legacy: CustomLDrawModelPart[] = [
        {
            id: 'p1',
            name: '3001.dat',
            color: '4',
            position: { x: 0, y: -24, z: 0 },
            orientation: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
        }
    ]
    assert.equal(isCustomLDrawDocument(legacy), false)
    const normalized = normalizeCustomLDrawModel(legacy)
    assert.equal(normalized.version, 2)
    assert.equal(normalized.parts.length, 1)
    assert.equal(normalized.submodels.length, 0)
    assert.equal(serializeCustomLDrawModel(normalized), JSON.stringify(legacy))
})

test('Hierarchical submodels convert losslessly between LDraw MPD and CustomLDrawDocument', () => {
    const mpd = [
        '0 FILE main.ldr',
        '0 !CADDRIVE_ID asm-1',
        '1 16 40 0 0 1 0 0 0 1 0 0 0 1 wing.ldr',
        '0 !CADDRIVE_ID p-root',
        '1 4 0 0 0 1 0 0 0 1 0 0 0 1 3001.dat',
        '0 NOFILE',
        '0 FILE wing.ldr',
        '0 !CADDRIVE_ID p-wing',
        '1 14 20 0 0 1 0 0 0 1 0 0 0 1 3020.dat',
        '0 NOFILE'
    ].join('\n')

    const parsed = new Parser().parse(mpd)
    const doc: CustomLDrawDocument = ldrawModelToCustomDocument(parsed)

    assert.equal(isCustomLDrawDocument(doc), true)
    assert.equal(doc.rootName, 'main.ldr')
    assert.equal(doc.parts.length, 2)
    assert.equal(doc.parts[0].submodel, 'wing.ldr')
    assert.equal(doc.submodels.length, 1)
    assert.equal(doc.submodels[0].name, 'wing.ldr')

    const flattened = flattenCustomLDrawModel(doc)
    assert.equal(flattened.length, 2)
    assert.equal(flattened[0].id, 'asm-1/p-wing')
    assert.equal(flattened[0].position.x, 60)
    assert.equal(flattened[1].id, 'p-root')

    const exported = customDocumentToLDrawText(doc)
    const reparsed = ldrawModelToCustomDocument(new Parser().parse(exported))
    assert.equal(reparsed.parts[0].id, 'asm-1')
    assert.equal(reparsed.submodels[0].parts[0].id, 'p-wing')
})

test('Operations execute redo and undo cleanly without leaking or crashing', async () => {
    const loader = createMockLoader()
    const model = createEditorTestScene()

    const insertOp = new InsertOperation(
        'op-ins',
        'u1',
        '0.1.0',
        100,
        ['part-1'],
        ['3001.dat'],
        ['4'],
        [new Vector3(0, -24, 0)],
        [new Euler(0, 0, 0)]
    )
    await insertOp.redo(model, loader)
    assert.ok(model.children.some(c => c.userData['id'] === 'part-1'))

    const moveOp = new MoveOperation('op-mov', 'u1', '0.1.0', 200, ['part-1'], new Vector3(20, 0, 0))
    await moveOp.redo(model)
    assert.equal(model.children.find(c => c.userData['id'] === 'part-1')?.position.x, 20)

    const rotOp = new RotateOperation('op-rot', 'u1', '0.1.0', 300, ['part-1'], 'part-1', Math.PI / 2)
    await rotOp.redo(model)
    await rotOp.undo(model)
    await moveOp.undo(model)
    assert.equal(model.children.find(c => c.userData['id'] === 'part-1')?.position.x, 0)

    const colorOp = new ColorOperation('op-col', 'u1', '0.1.0', 400, ['part-1'], ['4'], '14')
    await colorOp.redo(model, loader)
    const partMesh = model.children.find(c => c.userData['id'] === 'part-1')?.children[0] as Mesh
    assert.equal((partMesh.material as MeshStandardMaterial).userData['code'], '14')
    await colorOp.undo(model, loader)
    assert.equal((partMesh.material as MeshStandardMaterial).userData['code'], '4')

    const deleteOp = new DeleteOperation(
        'op-del',
        'u1',
        '0.1.0',
        500,
        ['part-1'],
        ['3001.dat'],
        ['4'],
        [new Vector3(0, -24, 0)],
        [new Euler(0, 0, 0)]
    )
    await deleteOp.redo(model)
    assert.equal(model.children.some(c => c.userData['id'] === 'part-1'), false)
    await deleteOp.undo(model, loader)
    assert.equal(model.children.some(c => c.userData['id'] === 'part-1'), true)
})

test('parseCustomLDrawDelta and selectCleanup normalize operations consistently', async () => {
    const raw = JSON.stringify([
        new InsertOperation('op-1', 'u1', '0.1.0', 1, ['p1'], ['3001.dat'], ['4'], [new Vector3(0, 0, 0)], [new Euler(0, 0, 0)]),
        new SelectOperation('op-s1', 'u1', '0.1.0', 2, ['p1'], []),
        new MoveOperation('op-2', 'u1', '0.1.0', 3, ['p1'], new Vector3(20, 0, 0))
    ])

    const parsed = await parseCustomLDrawDelta(raw)
    assert.equal(parsed.length, 3)
    assert.ok(parsed[0] instanceof InsertOperation)
    assert.ok(parsed[1] instanceof SelectOperation)
    assert.ok(parsed[2] instanceof MoveOperation)

    const cleaned = selectCleanup(parsed, 'u1', '0.1.0')
    assert.equal(cleaned.length, 2)
    assert.equal(cleaned[0].operationId, 'op-1')
    assert.equal(cleaned[1].operationId, 'op-2')
})

test('Merge engine detects common ancestors, isolates conflicts, and stays immutable', () => {
    const baseInsert = new InsertOperation('op-base', 'u1', '0.1.0', 1, ['p1'], ['3001.dat'], ['4'], [new Vector3(0, 0, 0)], [new Euler(0, 0, 0)])
    const branchAMove = new MoveOperation('op-a1', 'u1', '0.2.0', 2, ['p1'], new Vector3(20, 0, 0))
    const branchBMove = new MoveOperation('op-b1', 'u2', '0.3.0', 3, ['p1'], new Vector3(-20, 0, 0))
    const branchBInsert = new InsertOperation('op-b2', 'u2', '0.3.0', 4, ['p2'], ['3004.dat'], ['1'], [new Vector3(40, 0, 0)], [new Euler(0, 0, 0)])

    const plan = createMergePlan([
        [baseInsert, branchAMove],
        [baseInsert, branchBMove, branchBInsert]
    ])

    assert.equal(plan.baseCount, 1)
    assert.equal(plan.conflicts.length, 1)
    assert.deepEqual(plan.conflicts[0].partIds, ['p1'])
    assert.equal(plan.compatibleCount, 2)

    // Default keeps primary conflict op and disables competing op
    const stepA = plan.steps.find(s => s.operation.operationId === 'op-a1')
    const stepB = plan.steps.find(s => s.operation.operationId === 'op-b1')
    assert.equal(stepA?.disabled, false)
    assert.equal(stepB?.disabled, true)

    // Switch conflict to branch B immutably
    const resolved = resolveMergeConflict(plan, plan.conflicts[0].conflictId, ['op-b1'])
    assert.equal(plan.steps.find(s => s.operation.operationId === 'op-b1')?.disabled, true)
    assert.equal(resolved.steps.find(s => s.operation.operationId === 'op-b1')?.disabled, false)
    assert.equal(resolved.steps.find(s => s.operation.operationId === 'op-a1')?.disabled, true)

    // Base steps cannot be toggled or moved
    const toggleBase = toggleMergeStep(resolved, 'op-base', false)
    assert.equal(toggleBase.steps[0].disabled, false)
    const moveBase = moveMergeStep(resolved, 0, 1)
    assert.equal(moveBase.steps[0].operation.operationId, 'op-base')

    // Finalize assigns target SemVer cleanly when reordering crosses branches
    const finalized = finalizeMergedOperations(resolved, 'u1', '0.4.0')
    assert.ok(finalized.some(op => op.operationId === 'op-b1'))
    assert.equal(finalized.some(op => op.operationId === 'op-a1'), false)
})

test('Merge validation, SemVer bump, color correction and HSL helpers are null-safe', () => {
    const versions = [
        { versionId: 'v1', major: 0, minor: 1, patch: 0, modelType: 'ldraw-model', deltaType: 'ldraw-delta' },
        { versionId: 'v2', major: 0, minor: 2, patch: 0, modelType: 'stl', deltaType: null },
        { versionId: 'v3', major: 0, minor: 3, patch: 0, modelType: 'ldraw-model', deltaType: 'ldraw-delta' }
    ]

    assert.equal(validateVersionsForMerge([versions[0], versions[1]]).valid, false)
    assert.equal(validateVersionsForMerge([versions[0], versions[2]]).valid, true)

    assert.deepEqual(computeNextSemVer(versions, versions[2], 'patch'), { major: 0, minor: 3, patch: 1 })
    assert.deepEqual(computeNextSemVer(versions, versions[2], 'minor'), { major: 0, minor: 4, patch: 0 })

    assert.equal(findVersionForOperation('0.3.0', versions)?.versionId, 'v3')
    assert.equal(findVersionForOperation('missing', versions), undefined)
    assert.equal(getVersionColorHSL(null, { v1: 240 }, versions), 'rgb(60, 60, 60)')
    assert.equal(getVersionColorHSL('0.1.0', { v1: 240 }, versions), 'hsl(240, 50%, 50%)')

    const ins = new InsertOperation('i1', 'u1', '0.1.0', 1, ['p1'], ['3001.dat'], ['4'], [new Vector3()], [new Euler()])
    const col1 = new ColorOperation('c1', 'u1', '0.1.0', 2, ['p1'], ['99'], '14')
    const corrected = correctColorChanges([ins, col1])
    assert.equal((corrected[1] as ColorOperation).oldcolor[0], '4')
    assert.equal(col1.oldcolor[0], '99')
})

test('Parser preserves LDraw submodel names with spaces and UVR classification tags', () => {
    const ctParsed = parseUvrSubmodelName('ct_ultralight (ft_c_frame_small + ft_c_batt_small).ldr')
    assert.equal(ctParsed.tier, 'configuration')
    if (ctParsed.tier === 'configuration') {
        assert.equal(ctParsed.id, 'ct_ultralight')
        assert.equal(ctParsed.name, 'ultralight')
        assert.deepEqual(ctParsed.requiredFeatures, ['ft_c_frame_small', 'ft_c_batt_small'])
    }

    const ftParsed = parseUvrSubmodelName('ft_c_frame_small (EXCL: ft_c_batt_large, ft_c_prop_large) (REQ: ft_c_cover_small).ldr')
    assert.equal(ftParsed.tier, 'feature')
    if (ftParsed.tier === 'feature') {
        assert.equal(ftParsed.id, 'ft_c_frame_small')
        assert.equal(ftParsed.presence, 'derived')
        assert.equal(ftParsed.nature, 'concrete')
        assert.equal(ftParsed.localConstraints.length, 2)
        assert.deepEqual(ftParsed.localConstraints[0], { type: 'EXCL', targets: ['ft_c_batt_large', 'ft_c_prop_large'] })
        assert.deepEqual(ftParsed.localConstraints[1], { type: 'REQ', targets: ['ft_c_cover_small'] })
    }

    const cstParsed = parseUvrSubmodelName('ft_cst_lift_rule(ft_c_frame_large -> ft_c_prop_large).ldr')
    assert.equal(cstParsed.tier, 'constraint')
    if (cstParsed.tier === 'constraint') {
        assert.equal(cstParsed.id, 'ft_cst_lift_rule')
        assert.equal(cstParsed.expression, 'ft_c_frame_large -> ft_c_prop_large')
    }

    const ptParsed = parseUvrSubmodelName('pt_m2_screw.ldr')
    assert.equal(ptParsed.tier, 'part')
    assert.equal(ptParsed.id, 'pt_m2_screw')

    // Round-trip LDraw MPD text with spaces in submodel names
    const doc = createFpvDroneUvrDocument()
    const ldrText = customDocumentToLDrawText(doc)
    const reparsed = parseUvrModel(ldrText)
    assert.equal(reparsed.isUvrModel, true)
    assert.equal(reparsed.is150Percent, true)
    assert.equal(reparsed.configurations.length, 3)
    assert.equal(reparsed.globalConstraints.length, 2)
    assert.equal(Object.keys(reparsed.parts).length, 12)
})

test('Boolean constraint expression parser evaluates !, &, |, ->, <-> and catches syntax errors', () => {
    const active = new Set(['ft_c_frame_large', 'ft_c_prop_large'])
    assert.equal(evaluateBooleanExpression('ft_c_frame_large -> ft_c_prop_large', active), true)
    assert.equal(evaluateBooleanExpression('!(ft_c_frame_small & ft_c_prop_large)', active), true)
    assert.equal(evaluateBooleanExpression('ft_c_frame_large -> ft_c_batt_large', active), false)
    assert.equal(evaluateBooleanExpression('(ft_c_frame_large | ft_c_frame_small) & !ft_c_batt_small', active), true)

    const bad = validateBooleanExpression('ft_c_frame_large -> (ft_c_prop_large')
    assert.equal(bad.valid, false)
})

test('Three-Tier UVR 5-step derivation succeeds for valid FPV Drone variants and detects constraint violations', () => {
    const uvr = parseUvrModel(createFpvDroneUvrDocument())

    // All 3 paper variants derive cleanly into 100% models without ct_* or ft_cst_*
    for (const configId of ['ct_ultralight', 'ct_freestyle', 'ct_long-range']) {
        const derived = deriveUvrVariant(uvr, configId)
        assert.equal(derived.validation.valid, true, `${configId} should be valid`)
        assert.equal(derived.validation.violations.length, 0)
        assert.ok(derived.derivedDocument.submodels.every(sub => !sub.name.startsWith('ct_') && !sub.name.startsWith('ft_cst_')))
        assert.ok(derived.validation.activeFeatureIds.includes('ft_mc_flight_controller'))

        // Derived 100% model is classified as UVR but no longer 150%
        const derivedParsed = parseUvrModel(derived.ldrawText)
        assert.equal(derivedParsed.isUvrModel, true)
        assert.equal(derivedParsed.is150Percent, false)
    }

    // Check 4x propeller multiplicity in BOM
    const freestyle = validateUvrSelection(uvr, 'ct_freestyle')
    const propBom = freestyle.bom.find(item => item.moduleId === 'pt_blade_3in')
    assert.equal(propBom?.instances, 4)

    // Invalid: Small Frame + Large Battery (static space constraint) + Large Cover mismatch
    const smallPlusLargeBatt = validateUvrSelection(uvr, [
        'ft_c_frame_small',
        'ft_c_cover_small',
        'ft_c_batt_large',
        'ft_c_prop_small'
    ])
    assert.equal(smallPlusLargeBatt.valid, false)
    assert.ok(smallPlusLargeBatt.violations.some(v => v.kind === 'local_excl' && v.targetFeatureIds.includes('ft_c_batt_large')))

    // Invalid: Small Frame + 5-inch Propeller (dynamic space constraint EXCL + global constraint)
    const smallPlus5InProp = validateUvrSelection(uvr, [
        'ft_c_frame_small',
        'ft_c_cover_small',
        'ft_c_batt_small',
        'ft_c_prop_large'
    ])
    assert.equal(smallPlus5InProp.valid, false)
    assert.ok(smallPlus5InProp.violations.some(v => v.kind === 'local_excl'))
    assert.ok(smallPlus5InProp.violations.some(v => v.kind === 'global_cst'))

    // Invalid: XOR group violated (2 batteries selected)
    const doubleBattery = validateUvrSelection(uvr, [
        'ft_c_frame_small',
        'ft_c_cover_small',
        'ft_c_batt_small',
        'ft_c_batt_medium',
        'ft_c_prop_small'
    ])
    assert.equal(doubleBattery.valid, false)
    assert.ok(doubleBattery.violations.some(v => v.kind === 'group_xor'))
})

test('Immutable UVR authoring helpers build valid 3-tier models and export UVL', () => {
    let doc: CustomLDrawDocument = { version: 2, rootName: 'demo.ldr', parts: [], submodels: [] }
    doc = addUvrFeatureNode(doc, { desc: 'mount', presence: 'mandatory', nature: 'abstract', groupLogic: 'xor' })
    doc = addUvrFeatureNode(doc, { desc: 'mount_a', presence: 'derived', nature: 'concrete', parentFeatureId: 'ft_ma_xor_mount' })
    doc = addUvrFeatureNode(doc, { desc: 'mount_b', presence: 'derived', nature: 'concrete', parentFeatureId: 'ft_ma_xor_mount' })
    doc = updateUvrFeatureConstraints(doc, 'ft_c_mount_a', [{ type: 'EXCL', targets: ['ft_c_mount_b'] }])
    doc = createUvrPartModule(doc, 'bracket_a', [
        { id: 'b1', name: '3001.dat', color: '4', position: { x: 0, y: 0, z: 0 }, orientation: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }
    ])
    doc = assignPartModuleToFeature(doc, 'ft_c_mount_a', 'pt_bracket_a')
    doc = upsertUvrGlobalConstraint(doc, 'no_conflict', '!(ft_c_mount_a & ft_c_mount_b)')
    doc = upsertUvrConfiguration(doc, 'standard', ['ft_c_mount_a'])

    const uvr = parseUvrModel(doc)
    assert.equal(uvr.configurations.length, 1)
    assert.equal(uvr.parts['pt_bracket_a']?.usedByFeatures.includes('ft_c_mount_a'), true)
    assert.equal(validateUvrSelection(uvr, 'ct_standard').valid, true)

    const uvl = exportUvrToUvl(uvr)
    assert.ok(uvl.includes('features'))
    assert.ok(uvl.includes('alternative'))
    assert.ok(uvl.includes('constraints'))
})

test('Modular Automation Cell 150% UVR validates 6 industrial variants, _or groups, and constraints', () => {
    const doc = createModularAutomationCellUvrDocument()
    const uvr = parseUvrModel(doc)

    assert.equal(uvr.isUvrModel, true)
    assert.equal(uvr.is150Percent, true)
    assert.ok(doc.submodels.length >= 24, `expected >= 24 submodels, got ${doc.submodels.length}`)
    assert.equal(uvr.configurations.length, 6)
    assert.equal(Object.keys(uvr.parts).length, 12)
    assert.equal(uvr.globalConstraints.length, 3)

    // All 6 industrial configurations derive cleanly into 100% models
    for (const cfg of uvr.configurations) {
        const derived = deriveUvrVariant(uvr, cfg.id)
        assert.equal(derived.validation.valid, true, `${cfg.id} should be valid`)
        assert.equal(derived.validation.violations.length, 0)
        const reparsed = parseUvrModel(derived.ldrawText)
        assert.equal(reparsed.is150Percent, false)
    }

    // _or group allows 1, 2, or 3 sensor selections, rejects 0 selections
    const twoSensors = validateUvrSelection(uvr, [
        'ft_c_gantry_compact',
        'ft_c_tool_gripper',
        'ft_c_sens_curtain',
        'ft_c_sens_vision',
        'ft_c_psu_24v'
    ])
    assert.equal(twoSensors.valid, true)
    assert.equal(twoSensors.bom.find(item => item.moduleId === 'pt_light_curtain')?.instances, 2)

    const zeroSensors = validateUvrSelection(uvr, [
        'ft_c_gantry_compact',
        'ft_c_tool_gripper',
        'ft_c_psu_24v'
    ])
    assert.equal(zeroSensors.valid, false)
    assert.ok(zeroSensors.violations.some(v => v.kind === 'group_or'))

    // Spindle without torque transducer violates both local REQ and global constraint
    const spindleWithoutTorque = validateUvrSelection(uvr, [
        'ft_c_gantry_compact',
        'ft_c_tool_spindle',
        'ft_c_sens_curtain',
        'ft_c_psu_24v'
    ])
    assert.equal(spindleWithoutTorque.valid, false)
    assert.ok(spindleWithoutTorque.violations.some(v => v.kind === 'local_req'))
    assert.ok(spindleWithoutTorque.violations.some(v => v.kind === 'global_cst'))

    // Compact gantry with 48V PSU violates EXCL
    const compactWith48V = validateUvrSelection(uvr, [
        'ft_c_gantry_compact',
        'ft_c_tool_gripper',
        'ft_c_sens_curtain',
        'ft_c_psu_48v'
    ])
    assert.equal(compactWith48V.valid, false)
    assert.ok(compactWith48V.violations.some(v => v.kind === 'local_excl'))
})

test('UVR validation detects cyclic feature hierarchies safely without stack overflow', () => {
    const cyclicDoc: CustomLDrawDocument = {
        version: 2,
        rootName: 'cyclic.ldr',
        parts: [
            {
                id: 'r1',
                name: 'ft_ma_cycle_a.ldr',
                submodel: 'ft_ma_cycle_a.ldr',
                color: '16',
                position: { x: 0, y: 0, z: 0 },
                orientation: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
            }
        ],
        submodels: [
            {
                name: 'ft_ma_cycle_a.ldr',
                parts: [
                    {
                        id: 'r2',
                        name: 'ft_ma_cycle_b.ldr',
                        submodel: 'ft_ma_cycle_b.ldr',
                        color: '16',
                        position: { x: 0, y: 0, z: 0 },
                        orientation: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
                    }
                ]
            },
            {
                name: 'ft_ma_cycle_b.ldr',
                parts: [
                    {
                        id: 'r3',
                        name: 'ft_ma_cycle_a.ldr',
                        submodel: 'ft_ma_cycle_a.ldr',
                        color: '16',
                        position: { x: 0, y: 0, z: 0 },
                        orientation: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
                    }
                ]
            }
        ]
    }
    const parsed = parseUvrModel(cyclicDoc)
    const validation = validateUvrSelection(parsed, [])
    assert.equal(validation.valid, false)
    assert.ok(validation.violations.some(v => v.kind === 'cycle_detected'))
})

test('Three-way delta merge preserves 150% UVR validity and updates derived variants on FPV Drone', () => {
    const baseDoc = createFpvDroneUvrDocument()

    // Base ops establish common ancestor edits
    const baseOp1 = new ColorOperation('op-base-col', 'u1', '0.1.0', 100, ['fc-pcb'], ['72'], '71')
    const baseOp2 = new MoveOperation('op-base-mov', 'u1', '0.1.0', 200, ['cov-sm-tile'], new Vector3(0, -2, 0))

    // Branch A modifies shared cov-sm-tile color + inserts camera brick into pt_cover_sm
    const branchAConflict = new ColorOperation('op-a-col', 'u1', '0.2.0', 300, ['cov-sm-tile'], ['9'], '4')
    const branchACompat = new InsertOperation(
        'op-a-cam',
        'u1',
        '0.2.0',
        310,
        ['cam-fpv-1'],
        ['3024.dat'],
        ['0'],
        [new Vector3(0, -16, 20)],
        [new Euler(0, 0, 0)]
    )

    // Branch B modifies the SAME cov-sm-tile color (conflict!) + inserts GPS brick
    const branchBConflict = new ColorOperation('op-b-col', 'u2', '0.3.0', 320, ['cov-sm-tile'], ['9'], '14')
    const branchBCompat = new InsertOperation(
        'op-b-gps',
        'u2',
        '0.3.0',
        330,
        ['gps-mod-1'],
        ['3070b.dat'],
        ['14'],
        [new Vector3(0, -16, -20)],
        [new Euler(0, 0, 0)]
    )

    const plan = createMergePlan([
        [baseOp1, baseOp2],
        [baseOp1, baseOp2, branchAConflict, branchACompat],
        [baseOp1, baseOp2, branchBConflict, branchBCompat]
    ])
    assert.equal(plan.baseCount, 2)
    assert.equal(plan.conflicts.length, 1)
    assert.deepEqual(plan.conflicts[0].partIds, ['cov-sm-tile'])

    // Choose Branch B color while keeping both compatible additions
    const resolved = resolveMergeConflict(plan, plan.conflicts[0].conflictId, ['op-b-col'])
    const finalized = finalizeMergedOperations(resolved, 'u1', '0.4.0')
    assert.ok(finalized.some(op => op.operationId === 'op-b-col'))
    assert.ok(finalized.some(op => op.operationId === 'op-a-cam'))
    assert.ok(finalized.some(op => op.operationId === 'op-b-gps'))
    assert.equal(finalized.some(op => op.operationId === 'op-a-col'), false)

    const mergedDoc = applyOperationsToCustomDocument(baseDoc, finalized, 'pt_cover_sm.ldr')
    const mergedUvr = parseUvrModel(mergedDoc)
    assert.equal(mergedUvr.isUvrModel, true)
    assert.equal(mergedUvr.is150Percent, true)

    // Verify all 3 FPV configurations still derive validly and reflect merged changes
    for (const cfgId of ['ct_ultralight', 'ct_freestyle', 'ct_long-range']) {
        const derived = deriveUvrVariant(mergedUvr, cfgId)
        assert.equal(derived.validation.valid, true, `${cfgId} must remain valid after merge`)
    }
    const ultralight = deriveUvrVariant(mergedUvr, 'ct_ultralight')
    const coverSub = ultralight.derivedDocument.submodels.find(s => s.name === 'pt_cover_sm.ldr')
    assert.ok(coverSub)
    assert.equal(coverSub.parts.find(p => p.id === 'cov-sm-tile')?.color, '14')
    assert.equal(coverSub.parts.find(p => p.id === 'cov-sm-tile')?.position.y, -10)
    assert.ok(coverSub.parts.some(p => p.id === 'cam-fpv-1'))
    assert.ok(coverSub.parts.some(p => p.id === 'gps-mod-1'))
})

test('Three-way delta merge updates Modular Automation Cell 150% across all 6 variants and exports valid UVL', () => {
    const baseDoc = createModularAutomationCellUvrDocument()
    const baseOp = new ColorOperation('ac-base-c1', 'u1', '0.1.0', 100, ['ac-base-1'], ['72'], '71')
    const branchAOp = new MoveOperation('ac-a-m1', 'u1', '0.2.0', 200, ['ac-gr-body'], new Vector3(0, 8, 0))
    const branchBOp = new MoveOperation('ac-b-m1', 'u2', '0.3.0', 210, ['ac-gr-body'], new Vector3(0, 12, 0))
    const branchBNew = new InsertOperation(
        'ac-b-ins',
        'u2',
        '0.3.0',
        220,
        ['ac-beac-1'],
        ['4073.dat'],
        ['4'],
        [new Vector3(0, -16, 0)],
        [new Euler(0, 0, 0)]
    )

    const plan = createMergePlan([
        [baseOp],
        [baseOp, branchAOp],
        [baseOp, branchBOp, branchBNew]
    ])
    assert.equal(plan.conflicts.length, 1)
    assert.deepEqual(plan.conflicts[0].partIds, ['ac-gr-body'])

    const resolved = resolveMergeConflict(plan, plan.conflicts[0].conflictId, ['ac-a-m1'])
    const finalized = finalizeMergedOperations(resolved, 'u1', '0.4.0')
    const mergedDoc = applyOperationsToCustomDocument(baseDoc, finalized, 'pt_cell_base_plate.ldr')
    const mergedUvr = parseUvrModel(mergedDoc)

    for (const cfg of mergedUvr.configurations) {
        const derived = deriveUvrVariant(mergedUvr, cfg.id)
        assert.equal(derived.validation.valid, true, `${cfg.id} must derive after merge`)
    }
    const uvl = exportUvrToUvl(mergedUvr)
    assert.ok(uvl.includes('ft_ma_or_sensor_suite {abstract}'))
    assert.ok(uvl.includes('        or'))
    assert.ok(uvl.includes('ft_c_tool_spindle => ft_c_sens_torque'))
})

test('All UVR template parts and submodels have invertible 3x3 orientation matrices (det != 0)', () => {
    for (const doc of [createFpvDroneUvrDocument(), createModularAutomationCellUvrDocument()]) {
        const allParts = [...doc.parts, ...doc.submodels.flatMap(s => s.parts)]
        for (const p of allParts) {
            const [a, b, c, d, e, f, g, h, i] = orientationToRowMajorMatrix3(p.orientation)
            const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g)
            assert.ok(Math.abs(det) > 0.99, `Singular orientation matrix on ${doc.rootName}/${p.id}: det=${det}`)
        }
    }
})

test('RotateOperation rotates tilted parts around model Y axis and keeps multi-part pivot invariant on undo/redo', async () => {
    const loader = createMockLoader()
    const model = createEditorTestScene()

    const ins1 = new InsertOperation('i1', 'u1', '0.1.0', 100, ['p1'], ['3001.dat'], ['4'], [new Vector3(0, 0, 0)], [new Euler(Math.PI / 4, 0, 0)])
    const ins2 = new InsertOperation('i2', 'u1', '0.1.0', 101, ['p2'], ['3005.dat'], ['14'], [new Vector3(60, 0, 20)], [new Euler(0, 0, 0)])
    await ins1.redo(model, loader)
    await ins2.redo(model, loader)

    const p1 = model.children.find(c => c.userData['id'] === 'p1')
    const p2 = model.children.find(c => c.userData['id'] === 'p2')
    assert.ok(p1 && p2)
    const p1PosBefore = p1.position.clone()
    const p2PosBefore = p2.position.clone()
    const p1QuatBefore = p1.quaternion.clone()

    const rotOp = new RotateOperation('r1', 'u1', '0.1.0', 200, ['p1', 'p2'], undefined, Math.PI / 4)
    await rotOp.redo(model)

    const expectedWorldYQuat = p1QuatBefore.clone().premultiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 4))
    assert.ok(Math.abs(Math.abs(p1.quaternion.dot(expectedWorldYQuat)) - 1) < 1e-6, 'Tilted part must rotate around model Y axis')

    await rotOp.undo(model)
    assert.ok(p1.position.distanceTo(p1PosBefore) < 1e-5, 'p1 position must return cleanly after undo')
    assert.ok(p2.position.distanceTo(p2PosBefore) < 1e-5, 'p2 position must return cleanly after undo')
    assert.ok(Math.abs(Math.abs(p1.quaternion.dot(p1QuatBefore)) - 1) < 1e-6, 'p1 orientation must return cleanly after undo')

    const serialized = JSON.stringify([rotOp])
    const reparsed = await parseCustomLDrawDelta(serialized)
    assert.ok(reparsed[0] instanceof RotateOperation)
    assert.ok((reparsed[0] as RotateOperation).center instanceof Vector3)
})

test('parseLDrawSnippet uses partsCache.parseModel and propagates rejection instead of hanging', async () => {
    let appliedMaterials = false
    let computedSteps = false
    const expectedGroup = new Group()
    const loaderWithCache = {
        materialLibrary: {},
        partsCache: {
            parseModel: async () => expectedGroup
        },
        applyMaterialsToMesh: (group: Group, mainCode: string) => {
            appliedMaterials = group === expectedGroup && mainCode === '16'
        },
        computeBuildingSteps: (group: Group) => {
            computedSteps = group === expectedGroup
        },
        parse: () => {
            throw new Error('Should not call 2-arg parse when partsCache is available')
        }
    } as unknown as LDrawLoader

    const resolved = await parseLDrawSnippet(loaderWithCache, '1 4 0 0 0 1 0 0 0 1 0 0 0 1 3005.dat')
    assert.equal(resolved, expectedGroup)
    assert.equal(appliedMaterials, true)
    assert.equal(computedSteps, true)
    assert.equal(resolved.userData['fileName'], '')

    const failingLoader = {
        materialLibrary: {},
        partsCache: {
            parseModel: async () => {
                throw new Error('LDrawLoader: Subobject "3005.dat" could not be loaded.')
            }
        },
        applyMaterialsToMesh: (): void => undefined,
        computeBuildingSteps: (): void => undefined,
        parse: (): void => undefined
    } as unknown as LDrawLoader

    await assert.rejects(
        () => parseLDrawSnippet(failingLoader, '1 4 0 0 0 1 0 0 0 1 0 0 0 1 3005.dat'),
        /Subobject "3005\.dat" could not be loaded/
    )
})

function createRichMockLoader(): { loader: LDrawLoader, getMaterial: (code: string) => MeshStandardMaterial, sharedGeometries: BufferGeometry[] } {
    const materials = new Map<string, MeshStandardMaterial>()
    const sharedGeometries: BufferGeometry[] = []

    const getMaterial = (code: string): MeshStandardMaterial => {
        const existing = materials.get(code)
        if (existing) {
            return existing
        }
        const mat = new MeshStandardMaterial()
        mat.name = ` Color_${code}`
        mat.userData['code'] = code
        const edgeMat = new LineBasicMaterial()
        edgeMat.userData['code'] = code
        const condMat = new ShaderMaterial()
        ;(condMat as unknown as { isLDrawConditionalLineMaterial: boolean }).isLDrawConditionalLineMaterial = true
        condMat.userData['code'] = code
        edgeMat.userData['conditionalEdgeMaterial'] = condMat
        mat.userData['edgeMaterial'] = edgeMat
        materials.set(code, mat)
        return mat
    }

    const partCache = new Map<string, { meshGeo: BufferGeometry, edgeGeo: BufferGeometry, condGeo: BufferGeometry }>()

    const loader = {
        getMaterial,
        parse: (snippet: string, onLoad: (group: Group) => void) => {
            const tokens = snippet.trim().split(/\s+/)
            const color = tokens[1] || '16'
            const partName = tokens[tokens.length - 1] || '3001.dat'
            let geos = partCache.get(partName)
            if (!geos) {
                geos = {
                    meshGeo: new BoxGeometry(20, 24, 40),
                    edgeGeo: new BoxGeometry(20, 24, 40),
                    condGeo: new BoxGeometry(20, 24, 40)
                }
                partCache.set(partName, geos)
                sharedGeometries.push(geos.meshGeo, geos.edgeGeo, geos.condGeo)
            }
            const mat = getMaterial(color)
            const edgeMat = mat.userData['edgeMaterial'] as LineBasicMaterial
            const condMat = edgeMat.userData['conditionalEdgeMaterial'] as Material

            // Intentionally return loose sibling Mesh/LineSegments/ConditionalLineSegments directly on root
            const root = new Group()
            const mesh = new Mesh(geos.meshGeo, mat)
            const lines = new LineSegments(geos.edgeGeo, edgeMat)
            const condLines = new LineSegments(geos.condGeo, condMat)
            ;(condLines as unknown as { isConditionalLine: boolean }).isConditionalLine = true
            root.add(mesh, lines, condLines)
            onLoad(root)
        }
    }

    return { loader: loader as unknown as LDrawLoader, getMaterial, sharedGeometries }
}

test('isEditableModelObject is case-insensitive and isConditionalLineSegments identifies conditional lines', () => {
    const upper = new Group()
    upper.name = '3001.DAT'
    const mixed = new Group()
    mixed.name = 'Brick_1x2.Dat'
    const submodel = new Group()
    submodel.name = 'wing.ldr'
    submodel.userData['isSubmodel'] = true
    const helper = new Group()
    helper.name = 'manipulator'

    assert.equal(isEditableModelObject(upper), true)
    assert.equal(isEditableModelObject(mixed), true)
    assert.equal(isEditableModelObject(submodel), true)
    assert.equal(isEditableModelObject(helper), false)

    const normalLine = new LineSegments(new BoxGeometry())
    const condLine = new LineSegments(new BoxGeometry())
    ;(condLine as unknown as { isConditionalLine: boolean }).isConditionalLine = true
    assert.equal(isConditionalLineSegments(normalLine), false)
    assert.equal(isConditionalLineSegments(condLine), true)
})

test('wrapPartGroup, parseLDrawSnippet, parseCustomLDrawModel and InsertOperation keep sibling Mesh/LineSegments bundled in one Part Group', async () => {
    const { loader } = createRichMockLoader()

    const parsed = await parseLDrawSnippet(loader, '1 4 0 0 0 1 0 0 0 1 0 0 0 1 3001.DAT')
    assert.equal(parsed.children.length, 1)
    const wrapped = parsed.children[0]
    assert.ok(wrapped instanceof Group)
    assert.equal(wrapped.name, '3001.DAT')
    assert.ok(typeof wrapped.userData['id'] === 'string' && wrapped.userData['id'].length > 0)
    assert.equal(wrapped.children.length, 3)

    // Direct wrapPartGroup on loose siblings normalizes in-place without losing children
    const looseRoot = new Group()
    looseRoot.add(new Mesh(new BoxGeometry()), new LineSegments(new BoxGeometry()))
    const sameRoot = wrapPartGroup(looseRoot, '3020.dat', 'fixed-id')
    assert.equal(sameRoot, looseRoot)
    assert.equal(sameRoot.children.length, 1)
    assert.equal(sameRoot.children[0].userData['id'], 'fixed-id')
    assert.equal(sameRoot.children[0].children.length, 2)

    // parseCustomLDrawModel clones the full part Group instead of flattening siblings with identical IDs
    const docJson = JSON.stringify([
        {
            id: 'brick-1',
            name: '3001.dat',
            color: '4',
            position: { x: 10, y: 0, z: 0 },
            orientation: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
        }
    ])
    const loadedModel = await parseCustomLDrawModel(loader, Promise.resolve(), docJson)
    const matchingRootParts = loadedModel.children.filter(c => c.userData['id'] === 'brick-1')
    assert.equal(matchingRootParts.length, 1)
    assert.equal(matchingRootParts[0].children.length, 3)

    // InsertOperation.redo also inserts a single wrapped part Group with all children intact
    const scene = createEditorTestScene()
    const insertOp = new InsertOperation('ins-1', 'u1', '0.1.0', 100, ['brick-2'], ['3001.dat'], ['4'], [new Vector3(20, 0, 0)], [new Euler()])
    await insertOp.redo(scene, loader)
    const insertedMatches = scene.children.filter(c => c.userData['id'] === 'brick-2')
    assert.equal(insertedMatches.length, 1)
    assert.equal(insertedMatches[0].children.length, 3)
})

test('WeakMap material management, Material[], ConditionalLineSegments, ColorOperation emissive and renderPreparation work without userData corruption', async () => {
    const { loader, getMaterial } = createRichMockLoader()
    const model = createEditorTestScene()

    const red = getMaterial('4')
    const blue = getMaterial('1')
    const green = getMaterial('2')
    green.name = ' Green'
    const transClear = getMaterial('47')
    transClear.name = ' Trans_Clear'

    // Build a multi-material part (Material[]) + LineSegments + ConditionalLineSegments
    const part = new Group()
    part.name = '3001.dat'
    part.userData['id'] = 'multi-1'
    const multiMesh = new Mesh(new BoxGeometry(20, 24, 40), [red, blue])
    const lines = new LineSegments(new BoxGeometry(), red.userData['edgeMaterial'] as LineBasicMaterial)
    const condLines = new LineSegments(new BoxGeometry(), (red.userData['edgeMaterial'] as LineBasicMaterial).userData['conditionalEdgeMaterial'] as Material)
    ;(condLines as unknown as { isConditionalLine: boolean }).isConditionalLine = true
    part.add(multiMesh, lines, condLines)
    model.add(part)

    // Select & clone: originalMaterial stays in WeakMap, never leaks into userData JSON
    selectbyId(model, ['multi-1'])
    assert.equal(multiMesh.userData['originalMaterial'], undefined)
    assert.ok(Array.isArray(getOriginalMaterial(multiMesh)))
    assert.ok(Array.isArray(multiMesh.material))
    assert.equal((multiMesh.material[0] as MeshStandardMaterial).emissive.r, 0.1)

    const cloned = part.clone(true)
    const clonedMesh = cloned.children[0] as Mesh
    assert.equal(clonedMesh.userData['originalMaterial'], undefined)
    assert.equal(getOriginalMaterial(clonedMesh), undefined)

    unselectbyId(model, ['multi-1'])
    assert.ok(Array.isArray(multiMesh.material))
    assert.equal(multiMesh.material[0], red)
    assert.equal(multiMesh.material[1], blue)

    // ColorOperation on unselected part uses emissiveScalar = 0 and updates ConditionalLineSegments
    const colorUnselected = new ColorOperation('c-unsel', 'u1', '0.1.0', 200, ['multi-1'], ['4'], '1')
    await colorUnselected.redo(model, loader)
    assert.ok(multiMesh.material instanceof MeshStandardMaterial)
    assert.equal(multiMesh.material.userData['code'], '1')
    assert.equal(multiMesh.material.emissive.r, 0)
    assert.equal(lines.material, blue.userData['edgeMaterial'])
    assert.equal(condLines.material, (blue.userData['edgeMaterial'] as LineBasicMaterial).userData['conditionalEdgeMaterial'])

    // ColorOperation on selected part keeps emissiveScalar = 0.1
    selectbyId(model, ['multi-1'])
    const colorSelected = new ColorOperation('c-sel', 'u1', '0.1.0', 300, ['multi-1'], ['1'], '4')
    await colorSelected.redo(model, loader)
    assert.ok(multiMesh.material instanceof MeshStandardMaterial)
    assert.equal(multiMesh.material.emissive.r, 0.1)

    // setOriginalMaterial / clearOriginalMaterial round-trip & applyStandardMaterial with Material[]
    applyStandardMaterial(multiMesh, [red, blue], 0)
    assert.ok(Array.isArray(getOriginalMaterial(multiMesh)))
    clearOriginalMaterial(multiMesh)
    assert.equal(getOriginalMaterial(multiMesh), undefined)
    setOriginalMaterial(multiMesh, [red, blue])
    assert.ok(Array.isArray(getOriginalMaterial(multiMesh)))

    // renderPreparation handles Material[] and ConditionalLineSegments cleanly
    const renderModel = new Group()
    const renderPart = part.clone(true)
    const rMesh = renderPart.children[0] as Mesh
    rMesh.material = [red, blue]
    renderModel.add(renderPart)

    const moveOp = new MoveOperation('mov-rp', 'u1', '0.1.0', 400, ['multi-1'], new Vector3(10, 0, 0))
    const blueMat = getMaterial('1')
    blueMat.name = ' Blue'
    await renderPreparation(moveOp, renderModel, [green, blueMat, transClear], loader)
    assert.equal(rMesh.material, blueMat)
    assert.equal((renderPart.children[2] as LineSegments).material, (blueMat.userData['edgeMaterial'] as LineBasicMaterial).userData['conditionalEdgeMaterial'])
})

test('disposeObjectResources preserves shared LDraw geometries and palette/edge materials while disposing transient clones', async () => {
    const { loader, getMaterial, sharedGeometries } = createRichMockLoader()
    const parsed = await parseLDrawSnippet(loader, '1 4 0 0 0 1 0 0 0 1 0 0 0 1 3001.dat')
    const part = parsed.children[0] as Group

    for (const geo of sharedGeometries) {
        assert.equal(isSharedLDrawGeometry(geo), true)
    }

    let sharedGeoDisposed = 0
    for (const geo of sharedGeometries) {
        const origDispose = geo.dispose.bind(geo)
        geo.dispose = () => {
            sharedGeoDisposed++
            origDispose()
        }
    }

    const red = getMaterial('4')
    const redEdge = red.userData['edgeMaterial'] as LineBasicMaterial
    const redCond = redEdge.userData['conditionalEdgeMaterial'] as Material
    let paletteDisposed = 0
    for (const mat of [red, redEdge, redCond]) {
        const origDispose = mat.dispose.bind(mat)
        mat.dispose = () => {
            paletteDisposed++
            origDispose()
        }
    }

    // Transient helper geometry and transient selected material MUST still be disposed
    const transientGeo = new BoxGeometry(1, 1, 1)
    assert.equal(isSharedLDrawGeometry(transientGeo), false)
    let transientGeoDisposed = 0
    transientGeo.dispose = () => {
        transientGeoDisposed++
    }
    const transientMesh = new Mesh(transientGeo, red.clone())
    let transientMatDisposed = 0
    const origTransientMatDispose = transientMesh.material.dispose.bind(transientMesh.material)
    transientMesh.material.dispose = () => {
        transientMatDisposed++
        origTransientMatDispose()
    }

    const scene = createEditorTestScene()
    scene.add(part)
    selectbyId(scene, [String(part.userData['id'])])

    let selectionCloneDisposed = 0
    const partMesh = part.children[0] as Mesh
    const selMat = partMesh.material as Material
    const origSelDispose = selMat.dispose.bind(selMat)
    selMat.dispose = () => {
        selectionCloneDisposed++
        origSelDispose()
    }

    disposeObjectResources(part, [red])
    disposeObjectResources(transientMesh, [red])

    assert.equal(sharedGeoDisposed, 0)
    assert.equal(paletteDisposed, 0)
    assert.equal(selectionCloneDisposed, 1)
    assert.equal(transientGeoDisposed, 1)
    assert.equal(transientMatDisposed, 1)
})

test('MoveOperation transforms deltas into rotated submodel parent coordinates on redo and undo', async () => {
    const { loader } = createRichMockLoader()
    const model = createEditorTestScene()
    model.rotation.x = Math.PI

    const sub = new Group()
    sub.name = 'wing.ldr'
    sub.userData['id'] = 'asm-rot'
    sub.userData['submodel'] = 'wing.ldr'
    sub.userData['isSubmodel'] = true
    sub.rotation.y = Math.PI / 2
    model.add(sub)

    const parsed = await parseLDrawSnippet(loader, '1 4 0 0 0 1 0 0 0 1 0 0 0 1 3001.dat')
    const child = parsed.children[0] as Group
    child.userData['id'] = 'wing-brick'
    child.position.set(10, 0, 5)
    sub.add(child)

    model.updateMatrixWorld(true)
    const modelPosBefore = model.worldToLocal(child.getWorldPosition(new Vector3()))

    const moveOp = new MoveOperation('mov-sub', 'u1', '0.1.0', 100, ['wing-brick'], new Vector3(20, -8, 12))
    await moveOp.redo(model)

    model.updateMatrixWorld(true)
    const modelPosAfter = model.worldToLocal(child.getWorldPosition(new Vector3()))
    assert.ok(modelPosAfter.distanceTo(modelPosBefore.clone().add(new Vector3(20, -8, 12))) < 1e-5)

    await moveOp.undo(model)
    model.updateMatrixWorld(true)
    const modelPosUndone = model.worldToLocal(child.getWorldPosition(new Vector3()))
    assert.ok(modelPosUndone.distanceTo(modelPosBefore) < 1e-5)
})

test('DeleteOperation restores deleted submodels and nested children into their parent submodel across delta serialization', async () => {
    const { loader } = createRichMockLoader()
    const model = createEditorTestScene()

    const doc: CustomLDrawDocument = {
        version: 2,
        rootName: 'main.ldr',
        parts: [
            {
                id: 'asm-1',
                name: 'wing.ldr',
                submodel: 'wing.ldr',
                color: '16',
                position: { x: 40, y: 0, z: 0 },
                orientation: [0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 0, 1]
            }
        ],
        submodels: [
            {
                name: 'wing.ldr',
                parts: [
                    {
                        id: 'w-part-1',
                        name: '3020.dat',
                        color: '14',
                        position: { x: 20, y: -8, z: 0 },
                        orientation: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
                    },
                    {
                        id: 'w-part-2',
                        name: '3001.dat',
                        color: '4',
                        position: { x: 0, y: 0, z: 20 },
                        orientation: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
                    }
                ]
            }
        ]
    }
    const loaded = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(doc))
    for (const child of [...loaded.children]) {
        model.add(child)
    }

    // 1. Delete single child inside submodel -> undo restores it back into asm-1
    const nestedTarget = findEditableObjectById(model, 'w-part-1')
    assert.ok(nestedTarget)
    const delChild = new DeleteOperation(
        'del-child',
        'u1',
        '0.1.0',
        100,
        ['w-part-1'],
        ['3020.dat'],
        ['14'],
        [nestedTarget.position.clone()],
        [nestedTarget.rotation.clone()]
    )
    await delChild.redo(model)
    assert.equal(findEditableObjectById(model, 'w-part-1'), undefined)

    // Verify delta JSON serialization round-trip preserves parentIds and snapshots
    const reparsedOps = await parseCustomLDrawDelta(JSON.stringify([delChild]))
    const reparsedDelChild = reparsedOps[0] as DeleteOperation
    await reparsedDelChild.undo(model, loader)
    const restoredChild = findEditableObjectById(model, 'w-part-1')
    assert.ok(restoredChild)
    assert.equal(restoredChild.parent?.userData['id'], 'asm-1')
    assert.equal(restoredChild.children.length, 3)

    // 2. Delete entire submodel -> undo restores submodel and all nested children
    const asmTarget = findEditableObjectById(model, 'asm-1')
    assert.ok(asmTarget)
    const delSubmodel = new DeleteOperation(
        'del-sub',
        'u1',
        '0.1.0',
        200,
        ['asm-1'],
        ['wing.ldr'],
        ['16'],
        [asmTarget.position.clone()],
        [asmTarget.rotation.clone()]
    )
    await delSubmodel.redo(model)
    assert.equal(findEditableObjectById(model, 'asm-1'), undefined)
    assert.equal(findEditableObjectById(model, 'w-part-2'), undefined)

    const reparsedSubOps = await parseCustomLDrawDelta(JSON.stringify([delSubmodel]))
    await reparsedSubOps[0].undo(model, loader)
    const restoredAsm = findEditableObjectById(model, 'asm-1')
    const restoredChild2 = findEditableObjectById(model, 'w-part-2')
    assert.ok(restoredAsm && restoredAsm.userData['isSubmodel'])
    assert.ok(restoredChild2)
    assert.equal(restoredChild2.parent, restoredAsm)
    assert.ok(Math.abs(restoredAsm.position.x - 40) < 1e-6)
})

test('updateBox computes accurate world bounding box on unrendered parent transforms', () => {
    const model = createEditorTestScene()
    model.rotation.x = Math.PI
    // Deliberately keep model.matrixWorld stale (identity) before calling updateBox
    const part = new Group()
    part.name = '3001.dat'
    part.userData['id'] = 'box-part'
    part.position.set(10, -24, 30)
    const mesh = new Mesh(new BoxGeometry(20, 24, 40))
    part.add(mesh)
    model.add(part)

    const box = model.children.find(obj => obj.name === 'box') as BoxHelper
    updateBox({ part, parts: [part] }, box)
    assert.equal(box.visible, true)

    const helperBounds = new Box3().setFromObject(box)
    const worldCenter = helperBounds.getCenter(new Vector3())
    const localCenter = model.worldToLocal(worldCenter.clone())
    // With model.rotation.x = Math.PI, local (10, -24, 30) maps to world (10, 24, -30);
    // updateBox places SCRATCH_BOX_MESH in model space at (cx, -cy, -cz) = (10, -22, 30),
    // which transforms under model.rotation.x = Math.PI to world z = -30.
    assert.ok(Math.abs(localCenter.x - 10) < 1e-4, `expected local x near 10, got ${localCenter.x}`)
    assert.ok(Math.abs(localCenter.z - 30) < 1e-4, `expected local z near 30, got ${localCenter.z}`)
    assert.ok(Math.abs(worldCenter.z + 30) < 1e-4, `expected world z near -30, got ${worldCenter.z}`)
})

test('disposeObjectResources, unselectbyId and updateGrid tolerate plain-object userData.originalMaterial and non-Material slots without throwing', () => {
    const model = new Group()
    const part = new Group()
    part.name = '3001.dat'
    part.userData['id'] = 'p-corrupt'

    const mat4 = new MeshStandardMaterial({ color: 0xcc0000 })
    const lineMat = new LineBasicMaterial({ color: 0x111111 })
    const meshGeo = new BoxGeometry(10, 10, 10)
    const lineGeo = new BufferGeometry()
    const mesh = new Mesh(meshGeo, [mat4, '16' as unknown as Material, { uuid: 'plain-slot' } as unknown as Material])
    mesh.userData['originalMaterial'] = { uuid: 'stale-json', type: 'MeshStandardMaterial' }
    const lines = new LineSegments(lineGeo, lineMat)
    lines.userData['originalMaterial'] = [{ uuid: 'stale-line' }]
    part.add(mesh, lines)
    model.add(part)

    // select + unselect with stale/plain material entries must not throw "dispose is not a function"
    assert.doesNotThrow(() => {
        unselectbyId(model, ['p-corrupt'])
    })

    // updateGrid with a GridHelper containing a non-disposable slot must not throw
    const badGrid = new GridHelper(10, 10)
    const badGridMutable = badGrid as unknown as { geometry: unknown; material: unknown }
    badGridMutable.geometry = { broken: true }
    badGridMutable.material = [{ broken: true }, '16']
    model.add(badGrid)
    assert.doesNotThrow(() => {
        updateGrid(model)
    })
    assert.equal(model.children.some(child => child instanceof GridHelper), false)

    // disposeObjectResources must tolerate plain-object userData.originalMaterial and non-Material slots
    assert.doesNotThrow(() => {
        disposeObjectResources(part)
    })
})

test('instantiateWrappedPart preserves shared resources and ORIGINAL_MATERIALS across clone and disposeObjectResources', () => {
    const parsedGroup = new Group()
    const brickGeo = new BoxGeometry(20, 24, 40)
    const edgeGeo = new BufferGeometry()
    const condGeo = new BufferGeometry()

    const mat4 = new MeshStandardMaterial({ color: 0xc91a09 })
    mat4.userData['code'] = '4'
    const directMat = new MeshStandardMaterial({ color: 0xff8800 })
    directMat.userData['code'] = '-1'
    const missingColorMat = new MeshStandardMaterial({ color: 0xeeeeee })
    const edgeMat = new LineBasicMaterial({ color: 0x000000 })
    const condMat = new ShaderMaterial()
    const condMatFlag = condMat as unknown as { isLDrawConditionalLineMaterial: boolean }
    condMatFlag.isLDrawConditionalLineMaterial = true

    let meshGeoDisposed = 0
    let missingMatDisposed = 0
    let directMatDisposed = 0
    const origGeoDispose = brickGeo.dispose.bind(brickGeo)
    brickGeo.dispose = () => {
        meshGeoDisposed += 1
        origGeoDispose()
    }
    const origMissingDispose = missingColorMat.dispose.bind(missingColorMat)
    missingColorMat.dispose = () => {
        missingMatDisposed += 1
        origMissingDispose()
    }
    const origDirectDispose = directMat.dispose.bind(directMat)
    directMat.dispose = () => {
        directMatDisposed += 1
        origDirectDispose()
    }

    const mesh = new Mesh(brickGeo, [mat4, directMat, missingColorMat])
    const edges = new LineSegments(edgeGeo, edgeMat)
    const condEdges = new LineSegments(condGeo, condMat)
    const condEdgesFlag = condEdges as unknown as { isConditionalLine: boolean }
    condEdgesFlag.isConditionalLine = true
    parsedGroup.add(mesh, edges, condEdges)

    const instantiated = instantiateWrappedPart(parsedGroup, 'inst-1', '3001.dat')
    assert.ok(instantiated)

    const clonedMesh = instantiated.children.find((c): c is Mesh => c instanceof Mesh)
    assert.ok(clonedMesh)
    assert.ok(getOriginalMaterial(clonedMesh), 'instantiated mesh should retain ORIGINAL_MATERIALS')
    assert.equal(isSharedLDrawGeometry(clonedMesh.geometry), true)
    assert.equal(isSharedLDrawMaterial(missingColorMat), true)
    assert.equal(isSharedLDrawMaterial(directMat), true)

    // Disposing parsedGroup (as editor placement does right after instantiateWrappedPart) must keep shared resources intact
    disposeObjectResources(parsedGroup, [mat4])
    assert.equal(meshGeoDisposed, 0)
    assert.equal(missingMatDisposed, 0)
    assert.equal(directMatDisposed, 0)
})

test('renameUvrSubmodel propagates feature renames across ct_*, REQ/EXCL, and ft_cst_* with token safety and collision guards', () => {
    const idOrientation = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
    const doc: CustomLDrawDocument = {
        version: 2,
        rootName: 'token-safety.ldr',
        parts: [
            { id: 'r-ct', name: 'ct_base (ft_c_frame + ft_c_cover).ldr', submodel: 'ct_base (ft_c_frame + ft_c_cover).ldr', color: '16', position: { x: 0, y: 0, z: 0 }, orientation: [...idOrientation] },
            { id: 'r-f1', name: 'ft_c_frame.ldr', submodel: 'ft_c_frame.ldr', color: '16', position: { x: 0, y: 0, z: 0 }, orientation: [...idOrientation] },
            { id: 'r-f2', name: 'ft_c_frame_large.ldr', submodel: 'ft_c_frame_large.ldr', color: '16', position: { x: 0, y: 0, z: 0 }, orientation: [...idOrientation] },
            { id: 'r-cov', name: 'ft_c_cover (REQ: ft_c_frame).ldr', submodel: 'ft_c_cover (REQ: ft_c_frame).ldr', color: '16', position: { x: 0, y: 0, z: 0 }, orientation: [...idOrientation] },
            { id: 'r-alt', name: 'ft_c_alt (EXCL: ft_c_frame).ldr', submodel: 'ft_c_alt (EXCL: ft_c_frame).ldr', color: '16', position: { x: 0, y: 0, z: 0 }, orientation: [...idOrientation] },
            { id: 'r-cst', name: 'ft_cst_clearance(!(ft_c_frame & ft_c_frame_large) & ft_c_frame).ldr', submodel: 'ft_cst_clearance(!(ft_c_frame & ft_c_frame_large) & ft_c_frame).ldr', color: '16', position: { x: 0, y: 0, z: 0 }, orientation: [...idOrientation] }
        ],
        submodels: [
            { name: 'ct_base (ft_c_frame + ft_c_cover).ldr', parts: [] },
            {
                name: 'ft_c_frame.ldr',
                parts: [{ id: 'ref-pt', name: 'pt_arm.ldr', submodel: 'pt_arm.ldr', color: '16', position: { x: 0, y: 0, z: 0 }, orientation: [...idOrientation] }]
            },
            { name: 'ft_c_frame_large.ldr', parts: [] },
            { name: 'ft_c_cover (REQ: ft_c_frame).ldr', parts: [] },
            { name: 'ft_c_alt (EXCL: ft_c_frame).ldr', parts: [] },
            { name: 'ft_cst_clearance(!(ft_c_frame & ft_c_frame_large) & ft_c_frame).ldr', parts: [] },
            { name: 'pt_arm.ldr', parts: [{ id: 'b1', name: '3001.dat', color: '4', position: { x: 0, y: 0, z: 0 }, orientation: [...idOrientation] }] }
        ]
    }

    const renamed = renameUvrSubmodel(doc, 'ft_c_frame.ldr', 'chassis')
    // Original doc remains untouched
    assert.ok(doc.submodels.some(s => s.name === 'ft_c_frame.ldr'))

    assert.ok(renamed.submodels.some(s => s.name === 'ft_c_chassis.ldr'))
    assert.ok(renamed.submodels.some(s => s.name === 'ft_c_frame_large.ldr'))
    assert.ok(renamed.parts.some(p => p.submodel === 'ft_c_chassis.ldr'))
    assert.ok(renamed.submodels.some(s => s.name === 'ct_base (ft_c_chassis + ft_c_cover).ldr'))
    assert.ok(renamed.submodels.some(s => s.name === 'ft_c_cover (REQ: ft_c_chassis).ldr'))
    assert.ok(renamed.submodels.some(s => s.name === 'ft_c_alt (EXCL: ft_c_chassis).ldr'))
    assert.ok(
        renamed.submodels.some(s => s.name === 'ft_cst_clearance(!(ft_c_chassis & ft_c_frame_large) & ft_c_chassis).ldr'),
        'token-safe replacement must preserve ft_c_frame_large while updating ft_c_frame'
    )

    // Collision guard appends _2 when renaming another feature to the same label
    const collided = renameUvrSubmodel(renamed, 'ft_c_frame_large.ldr', 'chassis')
    assert.ok(collided.submodels.some(s => s.name === 'ft_c_chassis_2.ldr'))

    // Part module & configuration & constraint tier renames
    const ptRenamed = renameUvrSubmodel(collided, 'pt_arm.ldr', 'wing_arm')
    const chassisSub = ptRenamed.submodels.find(s => s.name === 'ft_c_chassis.ldr')
    assert.equal(chassisSub?.parts[0]?.submodel, 'pt_wing_arm.ldr')

    const uvr = parseUvrModel(ptRenamed)
    assert.equal(uvr.isUvrModel, true)
    assert.equal(validateUvrSelection(uvr, 'ct_base').valid, true)
})

test('updateUvrFeatureMetadata updates presence, nature, groupLogic (concrete forces none), and propagates references', () => {
    const idOrientation = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
    const doc: CustomLDrawDocument = {
        version: 2,
        rootName: 'meta-update.ldr',
        parts: [
            { id: 'r1', name: 'ct_kit (ft_oa_xor_sensor + ft_c_addon).ldr', submodel: 'ct_kit (ft_oa_xor_sensor + ft_c_addon).ldr', color: '16', position: { x: 0, y: 0, z: 0 }, orientation: [...idOrientation] },
            { id: 'r2', name: 'ft_oa_xor_sensor.ldr', submodel: 'ft_oa_xor_sensor.ldr', color: '16', position: { x: 0, y: 0, z: 0 }, orientation: [...idOrientation] },
            { id: 'r3', name: 'ft_c_addon (REQ: ft_oa_xor_sensor).ldr', submodel: 'ft_c_addon (REQ: ft_oa_xor_sensor).ldr', color: '16', position: { x: 0, y: 0, z: 0 }, orientation: [...idOrientation] },
            { id: 'r4', name: 'ft_cst_rule(ft_oa_xor_sensor -> ft_c_addon).ldr', submodel: 'ft_cst_rule(ft_oa_xor_sensor -> ft_c_addon).ldr', color: '16', position: { x: 0, y: 0, z: 0 }, orientation: [...idOrientation] }
        ],
        submodels: [
            { name: 'ct_kit (ft_oa_xor_sensor + ft_c_addon).ldr', parts: [] },
            { name: 'ft_oa_xor_sensor.ldr', parts: [] },
            { name: 'ft_c_addon (REQ: ft_oa_xor_sensor).ldr', parts: [] },
            { name: 'ft_cst_rule(ft_oa_xor_sensor -> ft_c_addon).ldr', parts: [] }
        ]
    }

    const updatedGroup = updateUvrFeatureMetadata(doc, 'ft_oa_xor_sensor', { groupLogic: 'or' })
    assert.ok(updatedGroup.submodels.some(s => s.name === 'ft_oa_or_sensor.ldr'))

    const updatedConcrete = updateUvrFeatureMetadata(updatedGroup, 'ft_oa_or_sensor', {
        presence: 'mandatory',
        nature: 'concrete',
        groupLogic: 'xor',
        desc: 'lidar'
    })
    assert.ok(updatedConcrete.submodels.some(s => s.name === 'ft_mc_lidar.ldr'))
    assert.ok(updatedConcrete.submodels.some(s => s.name === 'ct_kit (ft_mc_lidar + ft_c_addon).ldr'))
    assert.ok(updatedConcrete.submodels.some(s => s.name === 'ft_c_addon (REQ: ft_mc_lidar).ldr'))
    assert.ok(updatedConcrete.submodels.some(s => s.name === 'ft_cst_rule(ft_mc_lidar -> ft_c_addon).ldr'))

    const uvr = parseUvrModel(updatedConcrete)
    assert.equal(uvr.features['ft_mc_lidar']?.presence, 'mandatory')
    assert.equal(uvr.features['ft_mc_lidar']?.nature, 'concrete')
    assert.equal(uvr.features['ft_mc_lidar']?.groupLogic, 'none')
})

test('reparentUvrFeatureNode moves features between parents/root and prevents direct and transitive cycles', () => {
    const idOrientation = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
    const doc: CustomLDrawDocument = {
        version: 2,
        rootName: 'reparent-tree.ldr',
        parts: [
            { id: 'r-grp', name: 'ft_ma_xor_root_group.ldr', submodel: 'ft_ma_xor_root_group.ldr', color: '16', position: { x: 0, y: 0, z: 0 }, orientation: [...idOrientation] },
            { id: 'r-other', name: 'ft_mc_other.ldr', submodel: 'ft_mc_other.ldr', color: '16', position: { x: 0, y: 0, z: 0 }, orientation: [...idOrientation] }
        ],
        submodels: [
            {
                name: 'ft_ma_xor_root_group.ldr',
                parts: [
                    { id: 'ref-child', name: 'ft_oa_or_child_group.ldr', submodel: 'ft_oa_or_child_group.ldr', color: '16', position: { x: 0, y: 0, z: 0 }, orientation: [...idOrientation] }
                ]
            },
            {
                name: 'ft_oa_or_child_group.ldr',
                parts: [
                    { id: 'ref-leaf-1', name: 'ft_oc_leaf.ldr', submodel: 'ft_oc_leaf.ldr', color: '4', position: { x: 10, y: 20, z: 30 }, orientation: [...idOrientation] }
                ]
            },
            { name: 'ft_oc_leaf.ldr', parts: [] },
            { name: 'ft_mc_other.ldr', parts: [] }
        ]
    }

    // Direct self-cycle is ignored
    const selfBlocked = reparentUvrFeatureNode(doc, 'ft_ma_xor_root_group', 'ft_ma_xor_root_group')
    assert.equal(selfBlocked.submodels.find(s => s.name === 'ft_ma_xor_root_group.ldr')?.parts.some(p => p.submodel === 'ft_ma_xor_root_group.ldr'), false)

    // Transitive cycle (root_group -> leaf, where root_group -> child_group -> leaf) is blocked
    const transitiveBlocked = reparentUvrFeatureNode(doc, 'ft_ma_xor_root_group', 'ft_oc_leaf')
    assert.ok(transitiveBlocked.parts.some(p => p.submodel === 'ft_ma_xor_root_group.ldr'))
    assert.equal(transitiveBlocked.submodels.find(s => s.name === 'ft_oc_leaf.ldr')?.parts.length, 0)

    // Valid reparent to another feature preserves original reference metadata
    const movedToOther = reparentUvrFeatureNode(doc, 'ft_oc_leaf', 'ft_mc_other')
    assert.equal(movedToOther.submodels.find(s => s.name === 'ft_oa_or_child_group.ldr')?.parts.length, 0)
    const movedRef = movedToOther.submodels.find(s => s.name === 'ft_mc_other.ldr')?.parts[0]
    assert.equal(movedRef?.id, 'ref-leaf-1')
    assert.deepEqual(movedRef?.position, { x: 10, y: 20, z: 30 })

    // Move to root (null)
    const movedToRoot = reparentUvrFeatureNode(movedToOther, 'ft_oc_leaf', null)
    assert.equal(movedToRoot.submodels.find(s => s.name === 'ft_mc_other.ldr')?.parts.length, 0)
    assert.ok(movedToRoot.parts.some(p => p.submodel === 'ft_oc_leaf.ldr' && p.id === 'ref-leaf-1'))
})

test('deleteUvrFeatureNode handles reparent-to-parent, move-to-root, cascade, shared pt_*, transform composition, and constraint cleanup', () => {
    const idOrientation = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
    const rotY90 = [0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 0, 1]
    const doc: CustomLDrawDocument = {
        version: 2,
        rootName: 'delete-feature.ldr',
        parts: [
            { id: 'c1', name: 'ct_build (ft_mc_base + ft_oc_bracket + ft_mc_other).ldr', submodel: 'ct_build (ft_mc_base + ft_oc_bracket + ft_mc_other).ldr', color: '16', position: { x: 0, y: 0, z: 0 }, orientation: [...idOrientation] },
            { id: 'f-base', name: 'ft_mc_base.ldr', submodel: 'ft_mc_base.ldr', color: '16', position: { x: 10, y: 0, z: 0 }, orientation: [...idOrientation] },
            { id: 'f-other', name: 'ft_mc_other (REQ: ft_oc_bracket, ft_mc_base) (EXCL: ft_oc_bracket).ldr', submodel: 'ft_mc_other (REQ: ft_oc_bracket, ft_mc_base) (EXCL: ft_oc_bracket).ldr', color: '16', position: { x: 0, y: 0, z: 0 }, orientation: [...idOrientation] },
            { id: 'cst-del', name: 'ft_cst_bracket_rule(ft_oc_bracket -> ft_mc_base).ldr', submodel: 'ft_cst_bracket_rule(ft_oc_bracket -> ft_mc_base).ldr', color: '16', position: { x: 0, y: 0, z: 0 }, orientation: [...idOrientation] },
            { id: 'cst-keep', name: 'ft_cst_base_rule(ft_mc_base -> ft_mc_other).ldr', submodel: 'ft_cst_base_rule(ft_mc_base -> ft_mc_other).ldr', color: '16', position: { x: 0, y: 0, z: 0 }, orientation: [...idOrientation] }
        ],
        submodels: [
            { name: 'ct_build (ft_mc_base + ft_oc_bracket + ft_mc_other).ldr', parts: [] },
            {
                name: 'ft_mc_base.ldr',
                parts: [
                    { id: 'ref-bracket', name: 'ft_oc_bracket.ldr', submodel: 'ft_oc_bracket.ldr', color: '16', position: { x: 40, y: 0, z: 0 }, orientation: [...rotY90] }
                ]
            },
            {
                name: 'ft_oc_bracket.ldr',
                parts: [
                    { id: 'loose-brick', name: '3001.dat', color: '4', position: { x: 20, y: -8, z: 0 }, orientation: [...idOrientation] },
                    { id: 'ref-unique-pt', name: 'pt_unique_cap.ldr', submodel: 'pt_unique_cap.ldr', color: '16', position: { x: 0, y: 0, z: 10 }, orientation: [...idOrientation] },
                    { id: 'ref-shared-pt-1', name: 'pt_m2_screw.ldr', submodel: 'pt_m2_screw.ldr', color: '16', position: { x: 0, y: 0, z: 0 }, orientation: [...idOrientation] },
                    { id: 'ref-grandchild', name: 'ft_oc_grandchild.ldr', submodel: 'ft_oc_grandchild.ldr', color: '16', position: { x: 0, y: -24, z: 0 }, orientation: [...idOrientation] }
                ]
            },
            {
                name: 'ft_oc_grandchild.ldr',
                parts: [
                    { id: 'ref-gc-pt', name: 'pt_gc_tip.ldr', submodel: 'pt_gc_tip.ldr', color: '16', position: { x: 0, y: 0, z: 0 }, orientation: [...idOrientation] }
                ]
            },
            {
                name: 'ft_mc_other (REQ: ft_oc_bracket, ft_mc_base) (EXCL: ft_oc_bracket).ldr',
                parts: [
                    { id: 'ref-shared-pt-2', name: 'pt_m2_screw.ldr', submodel: 'pt_m2_screw.ldr', color: '16', position: { x: 0, y: 0, z: 0 }, orientation: [...idOrientation] }
                ]
            },
            { name: 'ft_cst_bracket_rule(ft_oc_bracket -> ft_mc_base).ldr', parts: [] },
            { name: 'ft_cst_base_rule(ft_mc_base -> ft_mc_other).ldr', parts: [] },
            { name: 'pt_unique_cap.ldr', parts: [{ id: 'cap-1', name: '3020.dat', color: '1', position: { x: 0, y: 0, z: 0 }, orientation: [...idOrientation] }] },
            { name: 'pt_gc_tip.ldr', parts: [{ id: 'tip-1', name: '3070b.dat', color: '14', position: { x: 0, y: 0, z: 0 }, orientation: [...idOrientation] }] },
            { name: 'pt_m2_screw.ldr', parts: [{ id: 'm2-head', name: '4073.dat', color: '71', position: { x: 0, y: 0, z: 0 }, orientation: [...idOrientation] }] }
        ]
    }

    const beforeFlat = flattenCustomLDrawModel(doc)
    const findLeaf = (parts: CustomLDrawModelPart[], leafId: string) => parts.find(p => p.id.endsWith(`/${leafId}`) || p.id === leafId)

    // 1. reparent-to-parent + preserveBricks: true
    const reparented = deleteUvrFeatureNode(doc, 'ft_oc_bracket', { childStrategy: 'reparent-to-parent', preserveBricks: true })
    assert.equal(reparented.submodels.some(s => s.name === 'ft_oc_bracket.ldr'), false)
    const baseSub = reparented.submodels.find(s => s.name === 'ft_mc_base.ldr')
    assert.ok(baseSub)
    assert.ok(baseSub.parts.some(p => p.id === 'loose-brick'))
    assert.ok(baseSub.parts.some(p => p.submodel === 'pt_unique_cap.ldr'))
    assert.ok(baseSub.parts.some(p => p.submodel === 'ft_oc_grandchild.ldr'))
    // Shared pt_m2_screw.ldr stays intact via ft_mc_other and is not duplicated into base
    assert.equal(baseSub.parts.some(p => p.submodel === 'pt_m2_screw.ldr'), false)
    assert.ok(reparented.submodels.some(s => s.name === 'pt_m2_screw.ldr'))
    // Transform composition keeps world coordinates identical
    const afterReparentFlat = flattenCustomLDrawModel(reparented)
    for (const leafId of ['loose-brick', 'cap-1', 'tip-1']) {
        const prevLeaf = findLeaf(beforeFlat, leafId)
        const nextLeaf = findLeaf(afterReparentFlat, leafId)
        assert.ok(prevLeaf && nextLeaf, `missing leaf ${leafId}`)
        assert.ok(Math.hypot(prevLeaf.position.x - nextLeaf.position.x, prevLeaf.position.y - nextLeaf.position.y, prevLeaf.position.z - nextLeaf.position.z) < 1e-5)
    }
    // ct_*, local REQ/EXCL, and ft_cst_* cleaned up
    assert.ok(reparented.submodels.some(s => s.name === 'ct_build (ft_mc_base + ft_mc_other).ldr'))
    assert.ok(reparented.submodels.some(s => s.name === 'ft_mc_other (REQ: ft_mc_base).ldr'))
    assert.equal(reparented.submodels.some(s => s.name.startsWith('ft_cst_bracket_rule')), false)
    assert.ok(reparented.submodels.some(s => s.name.startsWith('ft_cst_base_rule')))

    // 2. move-to-root + preserveBricks: true
    const movedToRoot = deleteUvrFeatureNode(doc, 'ft_oc_bracket', { childStrategy: 'move-to-root', preserveBricks: true })
    assert.ok(movedToRoot.parts.some(p => p.id === 'loose-brick'))
    assert.ok(movedToRoot.parts.some(p => p.submodel === 'pt_unique_cap.ldr'))
    assert.ok(movedToRoot.parts.some(p => p.submodel === 'ft_oc_grandchild.ldr'))
    const afterRootFlat = flattenCustomLDrawModel(movedToRoot)
    const prevBrick = findLeaf(beforeFlat, 'loose-brick')
    const rootBrick = findLeaf(afterRootFlat, 'loose-brick')
    assert.ok(prevBrick && rootBrick)
    assert.ok(Math.hypot(prevBrick.position.x - rootBrick.position.x, prevBrick.position.y - rootBrick.position.y, prevBrick.position.z - rootBrick.position.z) < 1e-5)

    // 3. cascade + preserveBricks: false prunes grandchild & unshared pt_*, keeps shared pt_m2_screw.ldr
    const cascaded = deleteUvrFeatureNode(doc, 'ft_oc_bracket', { childStrategy: 'cascade', preserveBricks: false })
    assert.equal(cascaded.submodels.some(s => s.name === 'ft_oc_bracket.ldr'), false)
    assert.equal(cascaded.submodels.some(s => s.name === 'ft_oc_grandchild.ldr'), false)
    assert.equal(cascaded.submodels.some(s => s.name === 'pt_unique_cap.ldr'), false)
    assert.equal(cascaded.submodels.some(s => s.name === 'pt_gc_tip.ldr'), false)
    assert.ok(cascaded.submodels.some(s => s.name === 'pt_m2_screw.ldr'))
})

test('reparentPartsInDocument preserves flattened world transforms, skips same-container no-ops, and guards submodel cycles', () => {
    const idOrientation = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
    const rotY90 = [0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 0, 1]
    const rotX90 = [1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1]
    const c45 = Math.SQRT1_2
    const rotY45 = [c45, 0, c45, 0, 0, 1, 0, 0, -c45, 0, c45, 0, 0, 0, 0, 1]

    const doc: CustomLDrawDocument = {
        version: 2,
        rootName: 'reparent-parts.ldr',
        parts: [
            { id: 'asm-a', name: 'sub_a.ldr', submodel: 'sub_a.ldr', color: '16', position: { x: 40, y: -8, z: 20 }, orientation: [...rotY90] },
            { id: 'asm-b', name: 'sub_b.ldr', submodel: 'sub_b.ldr', color: '16', position: { x: -20, y: 16, z: 10 }, orientation: [...rotX90] },
            { id: 'root-brick', name: '3001.dat', color: '4', position: { x: 15, y: -24, z: 5 }, orientation: [...rotY45] }
        ],
        submodels: [
            {
                name: 'sub_a.ldr',
                parts: [
                    { id: 'brick-a1', name: '3020.dat', color: '14', position: { x: 10, y: 4, z: -5 }, orientation: [...rotY45] },
                    { id: 'ref-c', name: 'sub_c.ldr', submodel: 'sub_c.ldr', color: '16', position: { x: 0, y: 0, z: 0 }, orientation: [...idOrientation] }
                ]
            },
            {
                name: 'sub_b.ldr',
                parts: [
                    { id: 'brick-b1', name: '3005.dat', color: '1', position: { x: 12, y: -8, z: 3 }, orientation: [...idOrientation] }
                ]
            },
            {
                name: 'sub_c.ldr',
                parts: [
                    { id: 'brick-c1', name: '3004.dat', color: '2', position: { x: 5, y: 0, z: 0 }, orientation: [...idOrientation] }
                ]
            }
        ]
    }

    const flatBefore = flattenCustomLDrawModel(doc)
    const findLeaf = (parts: CustomLDrawModelPart[], leafId: string) => parts.find(p => p.id === leafId || p.id.endsWith(`/${leafId}`))

    // Move brick-a1 (from rotated sub_a) and root-brick (from root) into rotated sub_b
    const movedIntoB = reparentPartsInDocument(doc, ['brick-a1', 'root-brick'], 'sub_b.ldr')
    const subB = movedIntoB.submodels.find(s => s.name === 'sub_b.ldr')
    assert.ok(subB?.parts.some(p => p.id === 'brick-a1'))
    assert.ok(subB?.parts.some(p => p.id === 'root-brick'))
    assert.equal(movedIntoB.parts.some(p => p.id === 'root-brick'), false)
    assert.equal(movedIntoB.submodels.find(s => s.name === 'sub_a.ldr')?.parts.some(p => p.id === 'brick-a1'), false)

    const flatAfterMove = flattenCustomLDrawModel(movedIntoB)
    for (const leafId of ['brick-a1', 'root-brick']) {
        const before = findLeaf(flatBefore, leafId)
        const after = findLeaf(flatAfterMove, leafId)
        assert.ok(before && after)
        assert.ok(Math.hypot(before.position.x - after.position.x, before.position.y - after.position.y, before.position.z - after.position.z) < 1e-5)
        for (let i = 0; i < 16; i++) {
            assert.ok(Math.abs((before.orientation[i] ?? 0) - (after.orientation[i] ?? 0)) < 1e-5)
        }
    }

    // Move brick-a1 back to root (null) and verify world transform invariance again
    const movedToRoot = reparentPartsInDocument(movedIntoB, ['brick-a1'], null)
    const flatAfterRoot = flattenCustomLDrawModel(movedToRoot)
    const beforeA1 = findLeaf(flatBefore, 'brick-a1')
    const rootA1 = findLeaf(flatAfterRoot, 'brick-a1')
    assert.ok(beforeA1 && rootA1)
    assert.ok(Math.hypot(beforeA1.position.x - rootA1.position.x, beforeA1.position.y - rootA1.position.y, beforeA1.position.z - rootA1.position.z) < 1e-5)
    for (let i = 0; i < 16; i++) {
        assert.ok(Math.abs((beforeA1.orientation[i] ?? 0) - (rootA1.orientation[i] ?? 0)) < 1e-5)
    }

    // Same-container no-op leaves part untouched
    const sameContainer = reparentPartsInDocument(doc, ['brick-b1'], 'sub_b.ldr')
    assert.deepEqual(
        sameContainer.submodels.find(s => s.name === 'sub_b.ldr')?.parts,
        doc.submodels.find(s => s.name === 'sub_b.ldr')?.parts
    )

    // Submodel cycle protection: cannot move asm-a (sub_a.ldr) into itself or descendant sub_c.ldr
    const selfCycle = reparentPartsInDocument(doc, ['asm-a'], 'sub_a.ldr')
    assert.ok(selfCycle.parts.some(p => p.id === 'asm-a'))
    assert.equal(selfCycle.submodels.find(s => s.name === 'sub_a.ldr')?.parts.some(p => p.id === 'asm-a'), false)

    const descCycle = reparentPartsInDocument(doc, ['asm-a'], 'sub_c.ldr')
    assert.ok(descCycle.parts.some(p => p.id === 'asm-a'))
    assert.equal(descCycle.submodels.find(s => s.name === 'sub_c.ldr')?.parts.some(p => p.id === 'asm-a'), false)
})

test('ensureUvrPartModuleForFeature reuses existing pt_*, handles _2 collisions, and attaches preferredModuleName while pruning root proxy', () => {
    const idOrientation = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
    const doc: CustomLDrawDocument = {
        version: 2,
        rootName: 'ensure-pt.ldr',
        parts: [
            { id: 'r-fc', name: 'ft_mc_flight_controller.ldr', submodel: 'ft_mc_flight_controller.ldr', color: '16', position: { x: 0, y: 0, z: 0 }, orientation: [...idOrientation] },
            { id: 'r-empty', name: 'ft_oc_empty_slot.ldr', submodel: 'ft_oc_empty_slot.ldr', color: '16', position: { x: 0, y: 0, z: 0 }, orientation: [...idOrientation] },
            { id: 'r-sensor', name: 'ft_oc_sensor.ldr', submodel: 'ft_oc_sensor.ldr', color: '16', position: { x: 0, y: 0, z: 0 }, orientation: [...idOrientation] },
            { id: 'loose-tray', name: 'pt_custom_tray.ldr', submodel: 'pt_custom_tray.ldr', color: '16', position: { x: 0, y: 0, z: 0 }, orientation: [...idOrientation] }
        ],
        submodels: [
            {
                name: 'ft_mc_flight_controller.ldr',
                parts: [{ id: 'ref-fc', name: 'pt_fc_board.ldr', submodel: 'pt_fc_board.ldr', color: '16', position: { x: 0, y: 0, z: 0 }, orientation: [...idOrientation] }]
            },
            { name: 'pt_fc_board.ldr', parts: [] },
            { name: 'ft_oc_empty_slot.ldr', parts: [] },
            { name: 'ft_oc_sensor.ldr', parts: [] },
            { name: 'pt_sensor.ldr', parts: [] },
            { name: 'pt_custom_tray.ldr', parts: [{ id: 'tray-1', name: '3020.dat', color: '72', position: { x: 0, y: 0, z: 0 }, orientation: [...idOrientation] }] }
        ]
    }

    // 1. Existing pt_* inside feature -> created: false
    const existing = ensureUvrPartModuleForFeature(doc, 'ft_mc_flight_controller')
    assert.equal(existing.created, false)
    assert.equal(existing.moduleSubmodelName, 'pt_fc_board.ldr')

    // 2. Missing pt_* -> created: true
    const createdFresh = ensureUvrPartModuleForFeature(doc, 'ft_oc_empty_slot', undefined, () => 'new-pt-id')
    assert.equal(createdFresh.created, true)
    assert.equal(createdFresh.moduleSubmodelName, 'pt_empty_slot.ldr')
    assert.ok(createdFresh.document.submodels.some(s => s.name === 'pt_empty_slot.ldr'))
    assert.ok(createdFresh.document.submodels.find(s => s.name === 'ft_oc_empty_slot.ldr')?.parts.some(p => p.submodel === 'pt_empty_slot.ldr' && p.id === 'new-pt-id'))

    // 3. Collision with existing unrelated pt_sensor.ldr -> _2 suffix
    const collided = ensureUvrPartModuleForFeature(doc, 'ft_oc_sensor')
    assert.equal(collided.created, true)
    assert.equal(collided.moduleSubmodelName, 'pt_sensor_2.ldr')
    assert.ok(collided.document.submodels.some(s => s.name === 'pt_sensor_2.ldr'))

    // 4. preferredModuleName reuses existing pt_custom_tray.ldr, removes loose root proxy, and links into feature
    const preferred = ensureUvrPartModuleForFeature(doc, 'ft_oc_empty_slot', 'custom_tray', () => 'tray-ref')
    assert.equal(preferred.created, true)
    assert.equal(preferred.moduleSubmodelName, 'pt_custom_tray.ldr')
    assert.equal(preferred.document.parts.some(p => p.submodel === 'pt_custom_tray.ldr'), false)
    assert.ok(preferred.document.submodels.find(s => s.name === 'ft_oc_empty_slot.ldr')?.parts.some(p => p.submodel === 'pt_custom_tray.ldr' && p.id === 'tray-ref'))
})

test('InsertOperation inserts into rotated/translated submodel via parentIds and preserves parentIds across undo, delta serialization, and redo', async () => {
    const { loader } = createRichMockLoader()
    const model = createEditorTestScene()

    const doc: CustomLDrawDocument = {
        version: 2,
        rootName: 'main.ldr',
        parts: [
            {
                id: 'asm-1',
                name: 'wing.ldr',
                submodel: 'wing.ldr',
                color: '16',
                position: { x: 40, y: 0, z: 0 },
                orientation: [0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 0, 1]
            }
        ],
        submodels: [
            {
                name: 'wing.ldr',
                parts: [
                    {
                        id: 'w-existing',
                        name: '3020.dat',
                        color: '14',
                        position: { x: 0, y: 0, z: 0 },
                        orientation: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
                    }
                ]
            }
        ]
    }
    const loaded = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(doc))
    for (const child of [...loaded.children]) {
        model.add(child)
    }

    const asm1 = findEditableObjectById(model, 'asm-1')
    assert.ok(asm1)

    const localPos = new Vector3(20, -8, 10)
    const localRot = new Euler(0, Math.PI / 4, 0)
    const insertOp = new InsertOperation(
        'ins-wing-1',
        'u1',
        '0.1.0',
        100,
        ['wing-new-1'],
        ['3001.dat'],
        ['4'],
        [localPos],
        [localRot],
        ['asm-1']
    )

    await insertOp.redo(model, loader)
    const inserted = findEditableObjectById(model, 'wing-new-1')
    assert.ok(inserted)
    assert.equal(inserted.parent?.userData['id'], 'asm-1')
    assert.ok(inserted.position.distanceTo(localPos) < 1e-6)

    model.updateMatrixWorld(true)
    const expectedWorld = asm1.localToWorld(localPos.clone())
    const actualWorld = inserted.getWorldPosition(new Vector3())
    assert.ok(actualWorld.distanceTo(expectedWorld) < 1e-5)
    // Verify world coordinates reflect asm-1's translation (40,0,0) and 90deg Y rotation on local (20,-8,10) -> (50,-8,-20)
    const expectedMatrix = new Matrix4().makeTranslation(40, 0, 0).multiply(new Matrix4().makeRotationY(Math.PI / 2))
    const checkWorld = localPos.clone().applyMatrix4(expectedMatrix)
    assert.ok(actualWorld.distanceTo(checkWorld) < 1e-4)

    await insertOp.undo(model)
    assert.equal(findEditableObjectById(model, 'wing-new-1'), undefined)

    // Serialize delta -> parseCustomLDrawDelta -> redo preserves parentIds and inserts back into asm-1
    const serialized = JSON.stringify([insertOp])
    const reparsedOps = await parseCustomLDrawDelta(serialized)
    const reparsedInsert = reparsedOps[0] as InsertOperation
    assert.deepEqual(reparsedInsert.parentIds, ['asm-1'])

    await reparsedInsert.redo(model, loader)
    const restored = findEditableObjectById(model, 'wing-new-1')
    assert.ok(restored)
    assert.equal(restored.parent?.userData['id'], 'asm-1')
    assert.ok(restored.position.distanceTo(localPos) < 1e-6)
    assert.ok(Math.abs(restored.rotation.y - Math.PI / 4) < 1e-6)
})

test('insertUvrHierarchyNode inserts features, components, and groups with type-safe parents, unique names, no bricks, and Three.js roundtrip', async () => {
    const { loader } = createRichMockLoader()

    // 1. Start from an empty model [] and insert all 8 hierarchy node kinds without bricks
    const emptyDoc: CustomLDrawDocument = { version: 2, rootName: 'drone.ldr', parts: [], submodels: [] }

    const xorGroupRes = insertUvrHierarchyNode(emptyDoc, {
        kind: 'group-xor',
        name: 'Frame Size',
        presence: 'mandatory'
    }, () => 'id-xor')
    assert.equal(xorGroupRes.submodelName, 'ft_ma_xor_Frame_Size.ldr')
    assert.equal(xorGroupRes.canonicalId, 'ft_ma_xor_Frame_Size')
    assert.equal(xorGroupRes.parentSubmodelName, null)
    assert.equal(xorGroupRes.partId, 'id-xor')

    const optOrRes = insertUvrHierarchyNode(xorGroupRes.document, {
        kind: 'group-or',
        name: 'Sensors',
        presence: 'optional'
    }, () => 'id-or')
    assert.equal(optOrRes.submodelName, 'ft_oa_or_Sensors.ldr')
    assert.equal(optOrRes.parentSubmodelName, null)

    const featGroupRes = insertUvrHierarchyNode(optOrRes.document, {
        kind: 'group-feature',
        name: 'Avionics',
        presence: 'mandatory'
    }, () => 'id-fgroup')
    assert.equal(featGroupRes.submodelName, 'ft_ma_Avionics.ldr')

    const mandFeatRes = insertUvrHierarchyNode(featGroupRes.document, {
        kind: 'feature-mandatory',
        name: 'Flight Controller',
        parentSubmodelName: featGroupRes.submodelName
    }, () => 'id-fmc')
    assert.equal(mandFeatRes.submodelName, 'ft_mc_Flight_Controller.ldr')
    assert.equal(mandFeatRes.parentSubmodelName, 'ft_ma_Avionics.ldr')

    const optFeatRes = insertUvrHierarchyNode(mandFeatRes.document, {
        kind: 'feature-optional',
        name: 'Enclosure',
        parentSubmodelName: optOrRes.submodelName
    }, () => 'id-foc')
    assert.equal(optFeatRes.submodelName, 'ft_oc_Enclosure.ldr')
    assert.equal(optFeatRes.parentSubmodelName, 'ft_oa_or_Sensors.ldr')

    const choiceFeatRes = insertUvrHierarchyNode(optFeatRes.document, {
        kind: 'feature-choice',
        name: 'Small Frame',
        parentSubmodelName: xorGroupRes.submodelName
    }, () => 'id-fc')
    assert.equal(choiceFeatRes.submodelName, 'ft_c_Small_Frame.ldr')
    assert.equal(choiceFeatRes.parentSubmodelName, 'ft_ma_xor_Frame_Size.ldr')

    // 2. Brick Group (pt_*) nested under Feature, plus Component nested under Brick Group
    const brickGroupRes = insertUvrHierarchyNode(choiceFeatRes.document, {
        kind: 'group-brick',
        name: 'FC Board',
        parentSubmodelName: mandFeatRes.submodelName
    }, () => 'id-pt')
    assert.equal(brickGroupRes.submodelName, 'pt_FC_Board.ldr')
    assert.equal(brickGroupRes.parentSubmodelName, 'ft_mc_Flight_Controller.ldr')

    // Component must strip .dat brick extension and UVR prefixes (ft_/pt_/ct_)
    const compFromDatRes = insertUvrHierarchyNode(brickGroupRes.document, {
        kind: 'component',
        name: '3001.dat',
        parentSubmodelName: brickGroupRes.submodelName
    }, () => 'id-comp-dat')
    assert.equal(compFromDatRes.submodelName, '3001.ldr')
    assert.equal(compFromDatRes.parentSubmodelName, 'pt_FC_Board.ldr')

    const compStrippedUvrRes = insertUvrHierarchyNode(compFromDatRes.document, {
        kind: 'component',
        name: 'ft_mc_pt_Wing_Assembly.ldr',
        parentSubmodelName: compFromDatRes.submodelName
    }, () => 'id-comp-wing')
    assert.equal(compStrippedUvrRes.submodelName, 'Wing_Assembly.ldr')
    assert.equal(compStrippedUvrRes.parentSubmodelName, '3001.ldr')
    assert.equal(parseUvrSubmodelName(compStrippedUvrRes.submodelName).tier, 'other')

    // 3. Type-safe parent guard: feature cannot be nested inside pt_* or component -> falls back to Build Root (null)
    const guardedFeatRes = insertUvrHierarchyNode(compStrippedUvrRes.document, {
        kind: 'feature-optional',
        name: 'Standalone Telemetry',
        parentSubmodelName: brickGroupRes.submodelName
    }, () => 'id-guarded')
    assert.equal(guardedFeatRes.parentSubmodelName, null)
    assert.ok(guardedFeatRes.document.parts.some(p => p.submodel === guardedFeatRes.submodelName))

    // 4. Uniqueness collision suffix & rootName collision guard
    const dupGroupRes = insertUvrHierarchyNode(guardedFeatRes.document, {
        kind: 'group-brick',
        name: 'FC Board'
    }, () => 'id-pt-2')
    assert.equal(dupGroupRes.submodelName, 'pt_FC_Board_2.ldr')

    const rootNameGuardRes = insertUvrHierarchyNode(dupGroupRes.document, {
        kind: 'component',
        name: 'drone'
    }, () => 'id-root-guard')
    assert.equal(rootNameGuardRes.submodelName, 'drone_2.ldr')

    // 5. Verify UVR model & Three.js parseCustomLDrawModel roundtrip preserve empty submodels
    const uvr = parseUvrModel(rootNameGuardRes.document)
    assert.equal(uvr.isUvrModel, true)
    assert.ok(uvr.features['ft_ma_Avionics']?.childFeatureIds.includes('ft_mc_Flight_Controller'))
    assert.ok(uvr.features['ft_mc_Flight_Controller']?.partModuleRefs.some(r => r.moduleId === 'pt_FC_Board'))
    assert.equal(uvr.parts['pt_FC_Board']?.leafPartCount, 0)

    const scene = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(rootNameGuardRes.document))
    const avionicsGroup = scene.children.find(c => c.userData['submodel'] === 'ft_ma_Avionics.ldr') as Group
    assert.ok(avionicsGroup && avionicsGroup.userData['isSubmodel'])
    const fcGroup = avionicsGroup.children.find(c => c.userData['submodel'] === 'ft_mc_Flight_Controller.ldr') as Group
    assert.ok(fcGroup && fcGroup.userData['isSubmodel'])
    const ptGroup = fcGroup.children.find(c => c.userData['submodel'] === 'pt_FC_Board.ldr') as Group
    assert.ok(ptGroup && ptGroup.userData['isSubmodel'])
    const compGroup = ptGroup.children.find(c => c.userData['submodel'] === '3001.ldr') as Group
    assert.ok(compGroup && compGroup.userData['isSubmodel'])
})

test('classifyUvrConstraintExpression classifies simple REQ/EXCL rules and rejects complex formulas', () => {
    assert.deepEqual(
        classifyUvrConstraintExpression('ft_c_frame_large -> ft_c_prop_large'),
        { type: 'REQ', sourceId: 'ft_c_frame_large', targetId: 'ft_c_prop_large' }
    )
    assert.deepEqual(
        classifyUvrConstraintExpression('ft_a->ft_b'),
        { type: 'REQ', sourceId: 'ft_a', targetId: 'ft_b' }
    )
    assert.deepEqual(
        classifyUvrConstraintExpression('(ft_a -> ft_b)'),
        { type: 'REQ', sourceId: 'ft_a', targetId: 'ft_b' }
    )
    assert.deepEqual(
        classifyUvrConstraintExpression('ft_a -> !ft_b'),
        { type: 'EXCL', sourceId: 'ft_a', targetId: 'ft_b' }
    )
    assert.deepEqual(
        classifyUvrConstraintExpression('!(ft_c_frame_small & ft_c_prop_large)'),
        { type: 'EXCL', sourceId: 'ft_c_frame_small', targetId: 'ft_c_prop_large' }
    )
    assert.deepEqual(
        classifyUvrConstraintExpression('!(ft_a && ft_b)'),
        { type: 'EXCL', sourceId: 'ft_a', targetId: 'ft_b' }
    )

    for (const complexOrInvalid of [
        '',
        '   ',
        'ft_a | ft_b',
        'ft_a & ft_b',
        'ft_a <-> ft_b',
        '!(ft_a | ft_b)',
        'ft_a -> (ft_b & ft_c)',
        '(ft_a & ft_b) -> ft_c',
        '!ft_a -> ft_b',
        'ft_a -> ('
    ]) {
        assert.equal(classifyUvrConstraintExpression(complexOrInvalid), null, `Expected null for "${complexOrInvalid}"`)
    }
})

test('addUvrLocalConstraintTarget and removeUvrLocalConstraintTarget merge, dedupe, prune, and roundtrip cleanly', () => {
    const step1 = addUvrLocalConstraintTarget([], 'REQ', 'ft_c_cover_small.ldr')
    assert.deepEqual(step1, [{ type: 'REQ', targets: ['ft_c_cover_small'] }])

    const step2 = addUvrLocalConstraintTarget(step1, 'REQ', 'ft_c_cover_small')
    assert.deepEqual(step2, [{ type: 'REQ', targets: ['ft_c_cover_small'] }])

    const step3 = addUvrLocalConstraintTarget(
        [{ type: 'REQ', targets: ['ft_a'] }, { type: 'REQ', targets: ['ft_b'] }],
        'REQ',
        'ft_c'
    )
    assert.deepEqual(step3, [{ type: 'REQ', targets: ['ft_a', 'ft_b', 'ft_c'] }])

    const step4 = addUvrLocalConstraintTarget(step1, 'EXCL', 'ft_c_batt_large')
    assert.deepEqual(step4, [
        { type: 'REQ', targets: ['ft_c_cover_small'] },
        { type: 'EXCL', targets: ['ft_c_batt_large'] }
    ])

    const afterRemoveOne = removeUvrLocalConstraintTarget(step4, 'REQ', 'ft_c_cover_small')
    assert.deepEqual(afterRemoveOne, [{ type: 'EXCL', targets: ['ft_c_batt_large'] }])

    const afterRemoveAll = removeUvrLocalConstraintTarget(afterRemoveOne, 'EXCL', 'ft_c_batt_large.ldr')
    assert.deepEqual(afterRemoveAll, [])

    const droneDoc = createFpvDroneUvrDocument()
    const droneUvr = parseUvrModel(droneDoc)
    const updatedConstraints = addUvrLocalConstraintTarget(
        droneUvr.features['ft_c_batt_small'].localConstraints,
        'REQ',
        'ft_c_cover_small'
    )
    const updatedDoc = updateUvrFeatureConstraints(droneDoc, 'ft_c_batt_small', updatedConstraints)
    const reparsed = parseUvrModel(updatedDoc)
    assert.deepEqual(
        reparsed.features['ft_c_batt_small'].localConstraints,
        [{ type: 'REQ', targets: ['ft_c_cover_small'] }]
    )
    const invalidSelection = validateUvrSelection(reparsed, ['ft_c_frame_large', 'ft_c_cover_large', 'ft_c_batt_small', 'ft_c_prop_large'])
    assert.ok(invalidSelection.violations.some(v => v.kind === 'local_req' && v.sourceFeatureId === 'ft_c_batt_small'))

    // Backwards-compatibility snapshot counts on built-in 150% models
    assert.equal(droneUvr.globalConstraints.length, 2)
    assert.equal(droneUvr.features['ft_c_frame_small'].localConstraints.length, 2)
    const cellUvr = parseUvrModel(createModularAutomationCellUvrDocument())
    assert.equal(cellUvr.globalConstraints.length, 3)
    assert.deepEqual(cellUvr.features['ft_c_gantry_compact']?.localConstraints, [
        { type: 'EXCL', targets: ['ft_c_psu_48v'] }
    ])
})

test('tokenizeUvrBooleanExpression tracks positions, normalizes &&/|| and .ldr, distinguishes -> vs hyphen idents, and reports unexpected_char index', () => {
    const expr = 'ft_long-range.ldr && !(ft_c_a->ft_c_b || ft_c_c) <-> ft_c_d-2'
    const tokens = tokenizeUvrBooleanExpression(expr)
    assert.deepEqual(tokens, [
        { kind: 'ident', value: 'ft_long-range', start: 0, end: 17 },
        { kind: 'op', op: 'and', start: 18, end: 20 },
        { kind: 'not', start: 21, end: 22 },
        { kind: 'lparen', start: 22, end: 23 },
        { kind: 'ident', value: 'ft_c_a', start: 23, end: 29 },
        { kind: 'op', op: 'implies', start: 29, end: 31 },
        { kind: 'ident', value: 'ft_c_b', start: 31, end: 37 },
        { kind: 'op', op: 'or', start: 38, end: 40 },
        { kind: 'ident', value: 'ft_c_c', start: 41, end: 47 },
        { kind: 'rparen', start: 47, end: 48 },
        { kind: 'op', op: 'iff', start: 49, end: 52 },
        { kind: 'ident', value: 'ft_c_d-2', start: 53, end: 61 }
    ])
    for (const tok of tokens) {
        assert.ok(tok.start >= 0 && tok.end > tok.start && tok.end <= expr.length)
        assert.equal(expr.slice(tok.start, tok.end).trim().length, tok.end - tok.start)
    }

    assert.throws(
        () => tokenizeUvrBooleanExpression('ft_a & #ft_b'),
        (err: unknown) => err instanceof UvrFormulaError && err.code === 'unexpected_char' && err.index === 7
    )
})

test('parseUvrBooleanExpression and formatUvrBooleanExpression preserve AST roundtrip, operator precedence, associativity, and idempotency', () => {
    const droneCsts = parseUvrModel(createFpvDroneUvrDocument()).globalConstraints.map(c => c.expression)
    const cellCsts = parseUvrModel(createModularAutomationCellUvrDocument()).globalConstraints.map(c => c.expression)
    const corpus = [
        ...droneCsts,
        ...cellCsts,
        'a -> b',
        'a -> !b',
        '!(a & b)',
        '(a | b) & !c',
        'a | b & c',
        'a -> b -> c',
        '(a -> b) -> c',
        'a <-> b <-> c',
        'a <-> (b <-> c)',
        '!!a',
        '((a && b))',
        'a & (b & c)',
        '(a | b) & (c | d)'
    ]

    for (const expr of corpus) {
        const ast = parseUvrBooleanExpression(expr)
        const formatted = formatUvrBooleanExpression(ast)
        const reparsed = parseUvrBooleanExpression(formatted)
        assert.deepEqual(reparsed, ast, `AST roundtrip mismatch for "${expr}" -> "${formatted}"`)
        assert.equal(formatUvrBooleanExpression(reparsed), formatted, `Format not idempotent for "${expr}"`)
    }

    assert.equal(formatUvrBooleanExpression(parseUvrBooleanExpression('a | b & c')), 'a | (b & c)')
    assert.equal(formatUvrBooleanExpression(parseUvrBooleanExpression('((a && b))')), 'a & b')
    assert.equal(formatUvrBooleanExpression(parseUvrBooleanExpression('!!a')), '!!a')

    const rightAssoc: UvrExprNode = parseUvrBooleanExpression('a -> b -> c')
    assert.deepEqual(rightAssoc, {
        kind: 'binary',
        op: 'implies',
        left: { kind: 'ident', id: 'a' },
        right: {
            kind: 'binary',
            op: 'implies',
            left: { kind: 'ident', id: 'b' },
            right: { kind: 'ident', id: 'c' }
        }
    })
    assert.equal(formatUvrBooleanExpression(rightAssoc), 'a -> b -> c')
    assert.equal(formatUvrBooleanExpression(parseUvrBooleanExpression('(a -> b) -> c')), '(a -> b) -> c')

    const leftAssoc: UvrExprNode = parseUvrBooleanExpression('a <-> b <-> c')
    assert.deepEqual(leftAssoc, {
        kind: 'binary',
        op: 'iff',
        left: {
            kind: 'binary',
            op: 'iff',
            left: { kind: 'ident', id: 'a' },
            right: { kind: 'ident', id: 'b' }
        },
        right: { kind: 'ident', id: 'c' }
    })
    assert.equal(formatUvrBooleanExpression(leftAssoc), 'a <-> b <-> c')
    assert.equal(formatUvrBooleanExpression(parseUvrBooleanExpression('a <-> (b <-> c)')), 'a <-> (b <-> c)')
})

test('validateUvrFormula reports structured error codes with tokenIndex, unknownFeatures, mixed_and_or warnings, and backwards-compatible messages', () => {
    const emptyRes = validateUvrFormula('   ')
    assert.equal(emptyRes.valid, false)
    assert.equal(emptyRes.errors[0]?.code, 'empty')
    assert.equal(validateBooleanExpression('   ').error, 'Empty constraint expression')

    const badCharRes = validateUvrFormula('ft_a & #')
    assert.equal(badCharRes.valid, false)
    assert.equal(badCharRes.errors[0]?.code, 'unexpected_char')
    assert.equal(badCharRes.errors[0]?.index, 7)
    assert.equal(validateBooleanExpression('ft_a & #').error, 'Unexpected character "#" in constraint expression')

    const missingOperandEnd = validateUvrFormula('ft_a &')
    assert.equal(missingOperandEnd.valid, false)
    assert.equal(missingOperandEnd.errors[0]?.code, 'missing_operand')
    assert.equal(missingOperandEnd.errors[0]?.tokenIndex, 1)
    assert.equal(validateBooleanExpression('ft_a &').error, 'Unexpected end of expression')

    const missingOperandNot = validateUvrFormula('!')
    assert.equal(missingOperandNot.errors[0]?.code, 'missing_operand')
    assert.equal(missingOperandNot.errors[0]?.tokenIndex, 0)

    const missingOperandGroup = validateUvrFormula('(ft_a | )')
    assert.equal(missingOperandGroup.errors[0]?.code, 'missing_operand')
    assert.equal(missingOperandGroup.errors[0]?.tokenIndex, 2)

    const missingOperandOp = validateUvrFormula('ft_a & | ft_b')
    assert.equal(missingOperandOp.errors[0]?.code, 'missing_operand')
    assert.equal(missingOperandOp.errors[0]?.tokenIndex, 2)
    assert.equal(validateBooleanExpression('ft_a & | ft_b').error, 'Unexpected token "or"')

    const missingOpRes = validateUvrFormula('ft_a ft_b')
    assert.equal(missingOpRes.errors[0]?.code, 'missing_operator')
    assert.equal(missingOpRes.errors[0]?.tokenIndex, 1)
    assert.equal(validateBooleanExpression('ft_a ft_b').error, 'Unexpected trailing token "ident"')

    const unclosedParenRes = validateUvrFormula('ft_a -> (ft_b')
    assert.equal(unclosedParenRes.errors[0]?.code, 'unclosed_paren')
    assert.equal(unclosedParenRes.errors[0]?.tokenIndex, 2)
    assert.equal(validateBooleanExpression('ft_a -> (ft_b').error, 'Missing closing parenthesis ")"')

    const unexpectedRparenTrailing = validateUvrFormula('ft_a)')
    assert.equal(unexpectedRparenTrailing.errors[0]?.code, 'unexpected_rparen')
    assert.equal(unexpectedRparenTrailing.errors[0]?.tokenIndex, 1)
    assert.equal(validateBooleanExpression('ft_a)').error, 'Unexpected trailing token "rparen"')

    const unexpectedRparenMid = validateUvrFormula('ft_a & )')
    assert.equal(unexpectedRparenMid.errors[0]?.code, 'unexpected_rparen')
    assert.equal(unexpectedRparenMid.errors[0]?.tokenIndex, 2)
    assert.equal(validateBooleanExpression('ft_a & )').error, 'Unexpected token "rparen"')

    const emptyGroupRes = validateUvrFormula('ft_a & ()')
    assert.equal(emptyGroupRes.errors[0]?.code, 'empty_group')
    assert.equal(emptyGroupRes.errors[0]?.tokenIndex, 2)
    assert.equal(validateBooleanExpression('()').error, 'Unexpected token "rparen"')

    const unknownRes = validateUvrFormula('ft_a & !ft_missing', { knownFeatureIds: ['ft_a.ldr', 'ft_b'] })
    assert.equal(unknownRes.valid, false)
    assert.deepEqual(unknownRes.referencedFeatures, ['ft_a', 'ft_missing'])
    assert.deepEqual(unknownRes.unknownFeatures, ['ft_missing'])
    assert.equal(unknownRes.errors[0]?.code, 'unknown_feature')
    assert.equal(unknownRes.errors[0]?.tokenIndex, 3)
    assert.equal(unknownRes.errors[0]?.featureId, 'ft_missing')

    const mixedWarn = validateUvrFormula('ft_a | ft_b & ft_c', { knownFeatureIds: ['ft_a', 'ft_b', 'ft_c'] })
    assert.equal(mixedWarn.valid, true)
    assert.equal(mixedWarn.errors.length, 0)
    assert.equal(mixedWarn.warnings.length, 1)
    assert.equal(mixedWarn.warnings[0]?.code, 'mixed_and_or')

    const explicitParens = validateUvrFormula('ft_a | (ft_b & ft_c)')
    assert.equal(explicitParens.valid, true)
    assert.equal(explicitParens.warnings.length, 0)

    const impliesSeparate = validateUvrFormula('ft_a & ft_b -> ft_c | ft_d')
    assert.equal(impliesSeparate.valid, true)
    assert.equal(impliesSeparate.warnings.length, 0)
})

test('updateUvrGlobalConstraint updates name and expression in place, validates syntax, rejects duplicate names, and keeps classification consistent', () => {
    const baseDoc = createFpvDroneUvrDocument()
    const origIndex = baseDoc.parts.findIndex(p => (p.submodel || p.name).startsWith('ft_cst_lift_rule'))
    const origPart = baseDoc.parts[origIndex]
    const origSubIndex = baseDoc.submodels.findIndex(s => s.name.startsWith('ft_cst_lift_rule'))
    assert.ok(origIndex >= 0 && origSubIndex >= 0 && origPart)

    // Lookup helper supports both UvrModel and CustomLDrawDocument
    const baseUvr = parseUvrModel(baseDoc)
    assert.equal(findUvrGlobalConstraintByName(baseUvr, 'Lift Rule')?.id, 'ft_cst_lift_rule')
    assert.equal(findUvrGlobalConstraintByName(baseDoc, 'ft_cst_small_clearance')?.id, 'ft_cst_small_clearance')
    assert.equal(findUvrGlobalConstraintByName(baseUvr, 'nonexistent'), undefined)

    // In-place rename + canonicalized expression update
    const updated = updateUvrGlobalConstraint(baseDoc, 'ft_cst_lift_rule', {
        name: 'heavy_lift_rule',
        expression: 'ft_c_frame_large && !ft_c_prop_small'
    })
    assert.equal(updated.parts.length, baseDoc.parts.length)
    assert.equal(updated.submodels.length, baseDoc.submodels.length)
    const updatedPart = updated.parts[origIndex]
    assert.ok(updatedPart)
    assert.equal(updatedPart.id, origPart.id)
    assert.deepEqual(updatedPart.position, origPart.position)
    assert.deepEqual(updatedPart.orientation, origPart.orientation)
    assert.equal(updatedPart.submodel, 'ft_cst_heavy_lift_rule(ft_c_frame_large & !ft_c_prop_small).ldr')
    assert.equal(updated.submodels[origSubIndex]?.name, 'ft_cst_heavy_lift_rule(ft_c_frame_large & !ft_c_prop_small).ldr')

    const parsedUpdated = parseUvrModel(updated)
    const updatedCst = parsedUpdated.globalConstraints.find(c => c.id === 'ft_cst_heavy_lift_rule')
    assert.ok(updatedCst)
    assert.equal(parsedUpdated.globalConstraints.some(c => c.id === 'ft_cst_lift_rule'), false)
    assert.equal(updatedCst.expression, 'ft_c_frame_large & !ft_c_prop_small')
    assert.equal(classifyUvrConstraintExpression(updatedCst.expression), null)

    // Self-update keeping same name with simple EXCL expression stays consistent
    const exclUpdated = updateUvrGlobalConstraint(updated, 'ft_cst_heavy_lift_rule', {
        name: 'heavy_lift_rule',
        expression: 'ft_c_frame_large -> !ft_c_prop_small'
    })
    const exclExpr = parseUvrModel(exclUpdated).globalConstraints.find(c => c.id === 'ft_cst_heavy_lift_rule')?.expression
    assert.ok(exclExpr)
    assert.equal(exclExpr, 'ft_c_frame_large -> !ft_c_prop_small')
    assert.deepEqual(classifyUvrConstraintExpression(exclExpr), {
        type: 'EXCL',
        sourceId: 'ft_c_frame_large',
        targetId: 'ft_c_prop_small'
    })

    // Invalid expression throws UvrFormulaError
    assert.throws(
        () => updateUvrGlobalConstraint(exclUpdated, 'ft_cst_heavy_lift_rule', { name: 'heavy_lift_rule', expression: 'ft_c_frame_large ->' }),
        (err: unknown) => err instanceof UvrFormulaError && err.code === 'missing_operand'
    )

    // Collision with another rule name throws UvrFormulaError{code:'duplicate_name'}
    assert.throws(
        () => updateUvrGlobalConstraint(exclUpdated, 'ft_cst_heavy_lift_rule', { name: 'small_clearance', expression: 'ft_c_frame_large -> ft_c_prop_large' }),
        (err: unknown) => err instanceof UvrFormulaError && err.code === 'duplicate_name'
    )
})

test('updateGrid, updateHelper, removeGridHelpers and edit operations never spawn GridHelper and strip legacy GridHelpers', async () => {
    const countGridHelpers = (root: Group): number => {
        let count = 0
        root.traverse(node => {
            if (node instanceof GridHelper) {
                count += 1
            }
        })
        return count
    }

    const loader = createMockLoader()
    const model = createEditorTestScene()

    // Empty and populated models must never receive a GridHelper from updateGrid or updateHelper
    updateGrid(model)
    assert.equal(countGridHelpers(model), 0)
    updateHelper(model, [], new Vector3(20, 0, 0))
    assert.equal(countGridHelpers(model), 0)

    const nestedLegacyGrid = new GridHelper(240, 12)
    let geoDisposed = 0
    let matDisposed = 0
    const origGeoDispose = nestedLegacyGrid.geometry.dispose.bind(nestedLegacyGrid.geometry)
    nestedLegacyGrid.geometry.dispose = () => {
        geoDisposed += 1
        origGeoDispose()
    }
    const gridMats = Array.isArray(nestedLegacyGrid.material) ? nestedLegacyGrid.material : [nestedLegacyGrid.material]
    for (const mat of gridMats) {
        const origMatDispose = mat.dispose.bind(mat)
        mat.dispose = () => {
            matDisposed += 1
            origMatDispose()
        }
    }
    const wrapper = new Group()
    wrapper.add(nestedLegacyGrid)
    model.add(new GridHelper(120, 6))
    model.add(wrapper)

    assert.equal(removeGridHelpers(model), 2)
    assert.equal(countGridHelpers(model), 0)
    assert.equal(geoDisposed, 1)
    assert.equal(matDisposed, gridMats.length)
    assert.equal(removeGridHelpers(null), 0)

    // Edit operations (Insert, Move, Rotate, Delete redo & undo) must leave 0 GridHelpers
    const ins = new InsertOperation('op-ins', 'u1', '0.1.0', 100, ['p-single-grid'], ['3001.dat'], ['4'], [new Vector3(0, -24, 0)], [new Euler()])
    await ins.redo(model, loader)
    assert.equal(countGridHelpers(model), 0)

    const mov = new MoveOperation('op-mov', 'u1', '0.1.0', 110, ['p-single-grid'], new Vector3(20, 0, 0))
    await mov.redo(model)
    assert.equal(countGridHelpers(model), 0)
    await mov.undo(model)
    assert.equal(countGridHelpers(model), 0)

    const rot = new RotateOperation('op-rot', 'u1', '0.1.0', 120, ['p-single-grid'], 'p-single-grid', Math.PI / 2)
    await rot.redo(model)
    assert.equal(countGridHelpers(model), 0)
    await rot.undo(model)
    assert.equal(countGridHelpers(model), 0)

    const del = new DeleteOperation(
        'op-del',
        'u1',
        '0.1.0',
        130,
        ['p-single-grid'],
        ['3001.dat'],
        ['4'],
        [new Vector3(0, -24, 0)],
        [new Euler()]
    )
    await del.redo(model)
    assert.equal(countGridHelpers(model), 0)
    await del.undo(model, loader)
    assert.equal(countGridHelpers(model), 0)

    await ins.undo(model)
    assert.equal(countGridHelpers(model), 0)
})

test('ReparentOperation supports undo/redo, cycle guards, delta serialization, and merge conflict/replay', async () => {
    const model = new Group()
    const subA = new Group()
    subA.name = 'sub_a.ldr'
    subA.userData['isSubmodel'] = true
    subA.userData['submodel'] = 'sub_a.ldr'
    subA.userData['id'] = 'sub-a'
    subA.position.set(100, 0, 0)

    const subB = new Group()
    subB.name = 'sub_b.ldr'
    subB.userData['isSubmodel'] = true
    subB.userData['submodel'] = 'sub_b.ldr'
    subB.userData['id'] = 'sub-b'
    subB.position.set(0, 0, 50)

    const brick = new Group()
    brick.name = '3001.dat'
    brick.userData['id'] = 'sub-a/brick-1'
    brick.position.set(20, -24, 0)

    subA.add(brick)
    model.add(subA, subB)
    model.updateMatrixWorld(true)

    const reparent = new ReparentOperation(
        'op-rep-1',
        'u1',
        '0.1.0',
        200,
        ['sub-a/brick-1'],
        ['sub-a'],
        ['sub-b'],
        [new Vector3(20, -24, 0)],
        [new Vector3(120, -24, -50)],
        [new Euler(0, 0, 0)],
        [new Euler(0, Math.PI / 2, 0)],
        ['sub-b/brick-1']
    )

    assert.equal(reparent.operatesWithId('sub-a/brick-1'), true)
    assert.equal(reparent.operatesWithId('sub-b/brick-1'), true)
    assert.equal(reparent.operatesWithId('brick-1'), true)

    await reparent.redo(model)
    assert.equal(brick.parent, subB)
    assert.equal(brick.userData['id'], 'sub-b/brick-1')
    assert.equal(brick.position.x, 120)

    await reparent.undo(model)
    assert.equal(brick.parent, subA)
    assert.equal(brick.userData['id'], 'sub-a/brick-1')
    assert.equal(brick.position.x, 20)

    // Cycle guard: cannot reparent subA into itself or descendant
    const cycleOp = new ReparentOperation(
        'op-rep-cycle',
        'u1',
        '0.1.0',
        210,
        ['sub-a'],
        [undefined],
        ['sub-a'],
        [new Vector3(100, 0, 0)],
        [new Vector3(0, 0, 0)],
        [new Euler()],
        [new Euler()],
        ['sub-a/sub-a']
    )
    await cycleOp.redo(model)
    assert.equal(subA.parent, model)

    // Delta serialization roundtrip
    const serialized = JSON.stringify([reparent])
    const parsed = await parseCustomLDrawDelta(serialized)
    assert.equal(parsed.length, 1)
    assert.equal(parsed[0]?.type, 'reparent')
    assert.deepEqual(parsed[0]?.getIds(), ['sub-a/brick-1', 'sub-b/brick-1'])

    // Merge conflict detection: concurrent reparents & reparent into deleted parent
    const baseOp = new InsertOperation('op-base', 'u1', '0.1.0', 100, ['brick-1'], ['3001.dat'], ['4'], [new Vector3()], [new Euler()])
    const branchAReparent = reparent.cloneWithMeta({ operationId: 'op-rep-a', versionId: '0.2.0' })
    const branchBReparent = new ReparentOperation(
        'op-rep-b',
        'u2',
        '0.3.0',
        205,
        ['sub-a/brick-1'],
        ['sub-a'],
        [undefined],
        [new Vector3(20, -24, 0)],
        [new Vector3(120, -24, 0)],
        [new Euler()],
        [new Euler()],
        ['brick-1']
    )
    const conflictPlan = createMergePlan([
        [baseOp, branchAReparent],
        [baseOp, branchBReparent]
    ])
    assert.equal(conflictPlan.conflicts.length, 1)

    const branchBDeleteParent = new DeleteOperation(
        'op-del-b',
        'u2',
        '0.3.0',
        206,
        ['sub-b'],
        ['sub_b.ldr'],
        ['16'],
        [new Vector3(0, 0, 50)],
        [new Euler()]
    )
    const parentDeleteConflictPlan = createMergePlan([
        [baseOp, branchAReparent],
        [baseOp, branchBDeleteParent]
    ])
    assert.equal(parentDeleteConflictPlan.conflicts.length, 1)

    // applyOperationsToCustomDocument replay
    const baseDoc: CustomLDrawDocument = {
        version: 2,
        parts: [
            { id: 'sub-a', name: 'sub_a.ldr', color: '16', position: { x: 100, y: 0, z: 0 }, orientation: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], submodel: 'sub_a.ldr' },
            { id: 'sub-b', name: 'sub_b.ldr', color: '16', position: { x: 0, y: 0, z: 50 }, orientation: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], submodel: 'sub_b.ldr' }
        ],
        submodels: [
            {
                name: 'sub_a.ldr',
                parts: [{ id: 'brick-1', name: '3001.dat', color: '4', position: { x: 20, y: -24, z: 0 }, orientation: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }]
            },
            {
                name: 'sub_b.ldr',
                parts: []
            }
        ]
    }
    const mergedDoc = applyOperationsToCustomDocument(baseDoc, [reparent])
    assert.equal(mergedDoc.submodels[0]?.parts.length, 0)
    assert.equal(mergedDoc.submodels[1]?.parts.length, 1)
    assert.equal(mergedDoc.submodels[1]?.parts[0]?.id, 'brick-1')
    assert.equal(mergedDoc.submodels[1]?.parts[0]?.position.x, 120)
})

test('SubmodelOperation, ConstraintOperation, and VariantOperation support delta serialization, merge conflicts, and document replay', async () => {
    const baseDoc: CustomLDrawDocument = {
        version: 2,
        parts: [],
        submodels: []
    }
    const insertedRes = insertUvrHierarchyNode(baseDoc, {
        kind: 'feature-mandatory',
        name: 'Chassis'
    }, () => 'id-chassis')
    const subPatch = computeDocumentPatch(baseDoc, insertedRes.document, [insertedRes.canonicalId, insertedRes.submodelName])
    const subOp = new SubmodelOperation('op-sub-1', 'u1', '0.1.0', 100, 'insert', subPatch)

    const withVariant = {
        ...insertedRes.document,
        parts: [
            ...insertedRes.document.parts,
            { id: 'id-var-1', name: 'ct_Standard.ldr', color: '16', position: { x: 0, y: 0, z: 0 }, orientation: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], submodel: 'ct_Standard.ldr' }
        ],
        submodels: [
            ...insertedRes.document.submodels,
            { name: 'ct_Standard.ldr', parts: [] }
        ]
    }
    const varPatch = computeDocumentPatch(insertedRes.document, withVariant, ['ct_standard'])
    const varOp = new VariantOperation('op-var-1', 'u1', '0.2.0', 200, 'upsert', varPatch)

    const withConstraint = updateUvrFeatureConstraints(
        withVariant,
        insertedRes.canonicalId,
        addUvrLocalConstraintTarget([], 'REQ', 'ft_mc_battery')
    )
    const cstPatch = computeDocumentPatch(withVariant, withConstraint, [insertedRes.canonicalId])
    const cstOp = new ConstraintOperation('op-cst-1', 'u2', '0.3.0', 300, 'local', cstPatch)

    const serialized = JSON.stringify([subOp, varOp, cstOp])
    const parsed = await parseCustomLDrawDelta(serialized)
    assert.equal(parsed.length, 3)
    assert.equal(parsed[0]?.type, 'submodel')
    assert.equal(parsed[1]?.type, 'variant')
    assert.equal(parsed[2]?.type, 'constraint')

    const replayed = applyOperationsToCustomDocument(baseDoc, parsed)
    assert.ok(replayed.submodels.some(s => s.name === 'ft_mc_Chassis (REQ: ft_mc_battery).ldr'))
    assert.ok(replayed.parts.some(p => p.submodel === 'ft_mc_Chassis (REQ: ft_mc_battery).ldr'))
    assert.ok(replayed.submodels.some(s => s.name === 'ct_Standard.ldr'))

    // Merge conflict: concurrent constraint and submodel edit on same feature vs clean merge on independent variant
    const cleanPlan = createMergePlan([
        [subOp, varOp],
        [subOp, cstOp]
    ])
    assert.equal(cleanPlan.conflicts.length, 0)

    const conflictingSubOp = new SubmodelOperation('op-sub-conflict', 'u2', '0.3.0', 310, 'delete', computeDocumentPatch(insertedRes.document, baseDoc, ['ft_mc_chassis', 'ft_mc_Chassis.ldr']))
    const conflictPlan = createMergePlan([
        [subOp, cstOp],
        [subOp, conflictingSubOp]
    ])
    assert.equal(conflictPlan.conflicts.length, 1)
})

test('updateBox ignores invisible descendants inside selected groups and places box accurately in translated parent space', () => {
    const model = new Group()
    model.rotation.x = Math.PI
    model.position.set(100, 50, -30)

    const group = new Group()
    group.name = 'ft_ma_xor_test.ldr'
    group.userData = { isSubmodel: true, submodel: 'ft_ma_xor_test.ldr' }

    const visibleBrick = new Mesh(new BoxGeometry(20, 24, 20))
    visibleBrick.position.set(20, 0, 0)
    visibleBrick.visible = true

    const hiddenBrick = new Mesh(new BoxGeometry(20, 24, 20))
    hiddenBrick.position.set(200, 0, 0)
    hiddenBrick.visible = false

    group.add(visibleBrick, hiddenBrick)
    model.add(group)

    const box = new BoxHelper(new Mesh(new BoxGeometry(1, 1, 1)))
    model.add(box)

    updateBox({ part: group, parts: [group] }, box)
    assert.equal(box.visible, true)

    model.updateMatrixWorld(true)
    const boxWorld = new Box3().setFromObject(box)
    const boxCenter = boxWorld.getCenter(new Vector3())
    const expectedCenter = visibleBrick.getWorldPosition(new Vector3())
    // Account for 4 LDU top stud trim (24 -> 20 height => center shifted by -2 in world Y)
    assert.ok(Math.abs(boxCenter.x - expectedCenter.x) < 1e-4)
    assert.ok(Math.abs(boxCenter.y - (expectedCenter.y - 2)) < 1e-4)
    assert.ok(Math.abs(boxCenter.z - expectedCenter.z) < 1e-4)
})
