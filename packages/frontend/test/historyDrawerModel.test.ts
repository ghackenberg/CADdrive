import assert from 'node:assert/strict'
import test from 'node:test'

import { Euler, Group, Object3D, Vector3 } from 'three'

import { VersionRead } from 'productboard-common'
import {
    ColorOperation,
    DeleteOperation,
    InsertOperation,
    MoveOperation,
    RotateOperation,
    SelectOperation
} from 'productboard-ldraw'

import {
    buildPartNameIndex,
    collectScenePartNameIndex,
    formatVersionSemVerLabel,
    groupHistoryOperationsByVersion,
    resolveOperationPlainSummary
} from '../src/scripts/functions/operationSummary'
import { getVersionHSL } from '../src/scripts/hooks/useEditorOperations'

function makeVersion(
    versionId: string,
    major: number,
    minor: number,
    patch: number,
    created: number,
    description = `Version ${major}.${minor}.${patch}`
): VersionRead {
    return {
        userId: 'eng-1',
        productId: 'prod-1',
        versionId,
        created,
        updated: created,
        deleted: 0,
        modelType: 'ldraw-model',
        deltaType: 'ldraw-delta',
        imageType: 'png',
        baseVersionIds: [],
        major,
        minor,
        patch,
        description
    }
}

test('operationSummary builds scene + operation part index and formats plain operation summaries', () => {
    const ins = new InsertOperation(
        'op-ins',
        'eng-1',
        'ver-1',
        1700000100000,
        ['part-1'],
        ['3001.dat'],
        ['4'],
        [new Vector3(10, 0, 20)],
        [new Euler(0, 0, 0)]
    )
    const mov = new MoveOperation(
        'op-mov',
        'eng-1',
        'ver-1',
        1700000200000,
        ['part-base'],
        new Vector3(20, 0, -40)
    )
    const rot = new RotateOperation(
        'op-rot',
        'eng-1',
        'ver-1',
        1700000300000,
        ['part-1'],
        'part-1',
        Math.PI / 2
    )
    const col = new ColorOperation(
        'op-col',
        'eng-1',
        'ver-1',
        1700000400000,
        ['part-base'],
        ['4'],
        '14'
    )
    const del = new DeleteOperation(
        'op-del',
        'eng-1',
        'ver-1',
        1700000500000,
        ['part-deleted'],
        ['3020.dat'],
        ['4'],
        [new Vector3(0, 0, 0)],
        [new Euler(0, 0, 0)]
    )

    const proxyRoot = new Group()
    const baseNode = new Object3D()
    baseNode.name = '3004.dat'
    baseNode.userData = { id: 'part-base', isSubmodel: false }
    proxyRoot.add(baseNode)

    const manipulatorNode = new Object3D()
    manipulatorNode.name = 'manipulator'
    manipulatorNode.userData = { id: 'part-base' }
    proxyRoot.add(manipulatorNode)

    const index = collectScenePartNameIndex(proxyRoot, buildPartNameIndex([ins, mov, rot, col, del]))
    assert.equal(index.get('part-1'), '3001.dat')
    assert.equal(index.get('part-base'), '3004.dat')
    assert.equal(index.get('part-deleted'), '3020.dat')

    const insSummary = resolveOperationPlainSummary(ins, index)
    assert.equal(insSummary.headline, 'Added brick: 2×4 Brick')
    assert.equal(insSummary.detail, 'Red · at (10, 0, 20)')

    const movSummary = resolveOperationPlainSummary(mov, index)
    assert.equal(movSummary.headline, 'Moved brick: 1×2 Brick')
    assert.equal(movSummary.detail, 'Shift X +20, Y 0, Z -40')

    const rotSummary = resolveOperationPlainSummary(rot, index)
    assert.equal(rotSummary.headline, 'Turned brick: 2×4 Brick')
    assert.equal(rotSummary.detail, 'Turned +90°')

    const colSummary = resolveOperationPlainSummary(col, index)
    assert.equal(colSummary.headline, 'Changed color: 1×2 Brick')
    assert.equal(colSummary.detail, 'Red → Yellow')

    const delSummary = resolveOperationPlainSummary(del, index)
    assert.equal(delSummary.headline, 'Removed brick: 2×4 Plate')
    assert.equal(delSummary.detail, 'Removed from build')
})

test('groupHistoryOperationsByVersion groups newest-first, skips select ops, resolves SemVer/colors, and tracks time-travel state', () => {
    const versions = [
        makeVersion('ver-1', 0, 1, 0, 1700000000000, 'Initial frame'),
        makeVersion('ver-2', 0, 2, 0, 1700002000000, 'Added wings')
    ]
    const versionColors = {
        'ver-1': 240,
        'ver-2': 20
    }

    const op0 = new InsertOperation('op-0', 'eng-1', '0.1.0', 1700000100000, ['p1'], ['3001.dat'], ['4'], [new Vector3()], [new Euler()])
    const sel1 = new SelectOperation('op-sel', 'eng-1', 'ver-1', 1700000150000, ['p1'], [])
    const op2 = new MoveOperation('op-2', 'eng-1', 'ver-1', 1700000200000, ['p1'], new Vector3(20, 0, 0))
    const op3 = new RotateOperation('op-3', 'eng-1', 'ver-2', 1700002100000, ['p1'], 'p1', Math.PI / 2)
    const op4 = new ColorOperation('op-4', 'eng-2', null as unknown as string, 1700003100000, ['p1'], ['4'], '1')
    const op5 = new InsertOperation('op-5', 'eng-2', 'new', 1700003200000, ['p2'], ['3020.dat'], ['14'], [new Vector3()], [new Euler()])

    // effectiveOperationIndex = 3 -> op3 is selected, op4 & op5 are undone/future
    const groups = groupHistoryOperationsByVersion([op0, sel1, op2, op3, op4, op5], versions, versionColors, 3)

    // Newest group first: Draft (op5, op4) -> v0.2.0 (op3) -> v0.1.0 (op2, op0)
    assert.equal(groups.length, 3)

    assert.equal(groups[0].isDraft, true)
    assert.equal(groups[0].versionLabel, 'Draft')
    assert.equal(groups[0].description, 'Unsaved steps')
    assert.equal(groups[0].hasFutureSteps, true)
    assert.equal(groups[0].containsSelected, false)
    assert.deepEqual(groups[0].entries.map(e => ({ id: e.operation.operationId, idx: e.index, num: e.stepNumber, status: e.status })), [
        { id: 'op-5', idx: 5, num: 5, status: 'future' },
        { id: 'op-4', idx: 4, num: 4, status: 'future' }
    ])

    assert.equal(groups[1].isDraft, false)
    assert.equal(groups[1].versionLabel, 'v0.2.0')
    assert.equal(groups[1].description, 'Added wings')
    assert.equal(groups[1].color, 'hsl(20, 50%, 50%)')
    assert.equal(groups[1].containsSelected, true)
    assert.equal(groups[1].hasFutureSteps, false)
    assert.deepEqual(groups[1].entries.map(e => ({ id: e.operation.operationId, idx: e.index, num: e.stepNumber, status: e.status })), [
        { id: 'op-3', idx: 3, num: 3, status: 'selected' }
    ])

    // op0 ('0.1.0') and op2 ('ver-1') resolve to the same v0.1.0 version group
    assert.equal(groups[2].versionLabel, 'v0.1.0')
    assert.equal(groups[2].color, 'hsl(240, 50%, 50%)')
    assert.equal(groups[2].containsSelected, false)
    assert.deepEqual(groups[2].entries.map(e => ({ id: e.operation.operationId, idx: e.index, num: e.stepNumber, status: e.status })), [
        { id: 'op-2', idx: 2, num: 2, status: 'applied' },
        { id: 'op-0', idx: 0, num: 1, status: 'applied' }
    ])

    // When effectiveOperationIndex === -1, all visible steps are marked future
    const allUndone = groupHistoryOperationsByVersion([op0, op3], versions, versionColors, -1)
    assert.equal(allUndone.every(g => g.hasFutureSteps && !g.containsSelected), true)
    assert.equal(allUndone.flatMap(g => g.entries).every(e => e.isFuture && e.status === 'future'), true)

    // Unknown UUID never exposes raw UUID string as Snapshot v<uuid>
    const orphanOp = new MoveOperation('op-x', 'eng-1', 'unknown-uuid-1234', 1700004000000, ['p1'], new Vector3())
    const orphanGroups = groupHistoryOperationsByVersion([orphanOp], versions, versionColors, 0)
    assert.equal(orphanGroups[0].versionLabel, 'Snapshot')
    assert.equal(formatVersionSemVerLabel('unknown-uuid-1234', versions, 'Snapshot'), 'Snapshot')

    // getVersionHSL handles both UUID and SemVer strings
    assert.equal(getVersionHSL('ver-1', versionColors, versions), 'hsl(240, 50%, 50%)')
    assert.equal(getVersionHSL('0.2.0', versionColors, versions), 'hsl(20, 50%, 50%)')
    assert.equal(getVersionHSL(null, versionColors, versions), '#475569')
    assert.equal(getVersionHSL('new', versionColors, versions), '#475569')
    assert.equal(getVersionHSL('unknown-uuid-1234', versionColors, versions), '#64748b')
})
