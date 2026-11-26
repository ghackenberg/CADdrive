import * as assert from 'node:assert/strict'
import { test } from 'node:test'

import { BoxGeometry, BoxHelper, Euler, Group, Mesh, MeshStandardMaterial, Quaternion, Vector3 } from 'three'
import type { LDrawLoader } from 'three/examples/jsm/loaders/LDrawLoader'

import {
    addUvrFeatureNode,
    applyOperationsToCustomDocument,
    assignPartModuleToFeature,
    ColorOperation,
    computeNextSemVer,
    correctColorChanges,
    createFpvDroneUvrDocument,
    createMergePlan,
    createModularAutomationCellUvrDocument,
    createUvrPartModule,
    customDocumentToLDrawText,
    CustomLDrawDocument,
    CustomLDrawModelPart,
    DeleteOperation,
    deriveUvrVariant,
    evaluateBooleanExpression,
    exportUvrToUvl,
    finalizeMergedOperations,
    findVersionForOperation,
    flattenCustomLDrawModel,
    getVersionColorHSL,
    InsertOperation,
    isCustomLDrawDocument,
    ldrawModelToCustomDocument,
    MoveOperation,
    moveMergeStep,
    normalizeCustomLDrawModel,
    orientationToRowMajorMatrix3,
    parseCustomLDrawDelta,
    parseLDrawSnippet,
    Parser,
    parseUvrModel,
    parseUvrSubmodelName,
    resolveMergeConflict,
    RotateOperation,
    selectCleanup,
    SelectOperation,
    serializeCustomLDrawModel,
    toggleMergeStep,
    updateUvrFeatureConstraints,
    upsertUvrConfiguration,
    upsertUvrGlobalConstraint,
    validateBooleanExpression,
    validateUvrSelection,
    validateVersionsForMerge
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
