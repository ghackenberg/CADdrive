import * as assert from 'node:assert/strict'
import { test } from 'node:test'

import { Euler, Group, Mesh, MeshStandardMaterial, Vector3, BoxGeometry, BoxHelper } from 'three'
import type { LDrawLoader } from 'three/examples/jsm/loaders/LDrawLoader'

import {
    ColorOperation,
    computeNextSemVer,
    correctColorChanges,
    createMergePlan,
    customDocumentToLDrawText,
    CustomLDrawDocument,
    CustomLDrawModelPart,
    DeleteOperation,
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
    parseCustomLDrawDelta,
    Parser,
    resolveMergeConflict,
    RotateOperation,
    selectCleanup,
    SelectOperation,
    serializeCustomLDrawModel,
    toggleMergeStep,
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
