import assert from 'node:assert/strict'
import test from 'node:test'

import { Euler, Vector3 } from 'three'

import { VersionRead } from 'productboard-common'
import {
    ColorOperation,
    createMergePlan,
    DeleteOperation,
    InsertOperation,
    MergeConflict,
    MoveOperation,
    resolveMergeConflict,
    RotateOperation,
    toggleMergeStep
} from 'productboard-ldraw'

import {
    buildMergeChangeEntries,
    buildMergeOriginPartIds,
    buildMergeSides,
    canCombineConflictOperations,
    countMergeChangeEntries,
    deriveConflictOutcome,
    describeMergeStartState,
    findNextOpenConflictId,
    findPreviewedConflictSide,
    getConflictOutcomeKeepIds,
    groupConflictSides,
    isNonGeometricChange,
    MergeChangeEntry,
    MergeConflictOutcome
} from '../src/scripts/functions/mergeHelpers'

function makeVersion(
    versionId: string,
    major: number,
    minor: number,
    patch: number,
    baseVersionIds: string[],
    description: string
): VersionRead {
    return {
        userId: 'user-1',
        productId: 'prod-1',
        versionId,
        created: 1000,
        updated: 1000,
        deleted: 0,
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

function makeBaseInsert(id: string, part: string, opId = `base-${id}`): InsertOperation {
    return new InsertOperation(
        opId,
        'u-base',
        'ver-base',
        10,
        [id],
        [part],
        ['16'],
        [new Vector3(0, 0, 0)],
        [new Euler(0, 0, 0)]
    )
}

test('mergeResultBlueprint (1): buildMergeSides assigns letters A/B/C and tones a/b/other', () => {
    const vA = makeVersion('ver-a', 0, 2, 0, ['ver-base'], 'Side A')
    const vB = makeVersion('ver-b', 0, 3, 0, ['ver-base'], 'Side B')
    const vC = makeVersion('ver-c', 0, 4, 0, ['ver-base'], 'Side C')

    const sides = buildMergeSides([vA, vB, vC])
    assert.deepEqual(
        sides.map(s => ({ versionId: s.versionId, letter: s.letter, tone: s.tone })),
        [
            { versionId: 'ver-a', letter: 'A', tone: 'a' },
            { versionId: 'ver-b', letter: 'B', tone: 'b' },
            { versionId: 'ver-c', letter: 'C', tone: 'other' }
        ]
    )
})

test('mergeResultBlueprint (2): groupConflictSides groups 2 A ops + 1 B op, prefers origins map over op.versionId, and falls back via findVersionForOperation', () => {
    const vA = makeVersion('ver-a', 0, 2, 0, ['ver-base'], 'Side A')
    const vB = makeVersion('ver-b', 0, 3, 0, ['ver-base'], 'Side B')
    const sides = buildMergeSides([vA, vB])
    const base = makeBaseInsert('part-1', '3001.dat')

    // op.versionId uses semver strings (0.2.0 / 0.3.0) to verify fallback via findVersionForOperation
    const opA1 = new MoveOperation('op-a1', 'u1', '0.2.0', 20, ['part-1'], new Vector3(10, 0, 0))
    const opA2 = new RotateOperation('op-a2', 'u1', '0.2.0', 25, ['part-1'], 'part-1', Math.PI / 2)
    const opB1 = new MoveOperation('op-b1', 'u2', '0.3.0', 30, ['part-1'], new Vector3(-10, 0, 0))

    const plan = createMergePlan([
        [base, opA1, opA2],
        [base, opB1]
    ])
    assert.equal(plan.conflicts.length, 1)
    const conflict = plan.conflicts[0]

    // Fallback without origins map via findVersionForOperation
    const groupedFallback = groupConflictSides(conflict, plan.steps, sides, undefined, [vA, vB])
    assert.deepEqual(
        groupedFallback.map(s => ({ letter: s.letter, operationIds: s.operationIds })),
        [
            { letter: 'A', operationIds: ['op-a1', 'op-a2'] },
            { letter: 'B', operationIds: ['op-b1'] }
        ]
    )

    // Origins map overrides op.versionId
    const overrideOrigins = new Map<string, string>([
        ['op-a1', 'ver-b'],
        ['op-a2', 'ver-a'],
        ['op-b1', 'ver-a']
    ])
    const groupedOverride = groupConflictSides(conflict, plan.steps, sides, overrideOrigins, [vA, vB])
    assert.deepEqual(
        groupedOverride.map(s => ({ letter: s.letter, operationIds: s.operationIds })),
        [
            { letter: 'A', operationIds: ['op-a2', 'op-b1'] },
            { letter: 'B', operationIds: ['op-a1'] }
        ]
    )
})

test('mergeResultBlueprint (3): deriveConflictOutcome covers unreviewed, start, use:A, use:B, both and mixed', () => {
    const vA = makeVersion('ver-a', 0, 2, 0, ['ver-base'], 'Side A')
    const vB = makeVersion('ver-b', 0, 3, 0, ['ver-base'], 'Side B')
    const sides = buildMergeSides([vA, vB])
    const base = makeBaseInsert('part-1', '3001.dat')

    const opA1 = new MoveOperation('op-a1', 'u1', 'ver-a', 20, ['part-1'], new Vector3(10, 0, 0))
    const opA2 = new RotateOperation('op-a2', 'u1', 'ver-a', 25, ['part-1'], 'part-1', Math.PI / 2)
    const opB1 = new MoveOperation('op-b1', 'u2', 'ver-b', 30, ['part-1'], new Vector3(-10, 0, 0))

    const plan = createMergePlan([
        [base, opA1, opA2],
        [base, opB1]
    ])
    const conflictId = plan.conflicts[0].conflictId
    const origins = new Map<string, string>([
        ['op-a1', 'ver-a'],
        ['op-a2', 'ver-a'],
        ['op-b1', 'ver-b']
    ])
    const conflictSides = groupConflictSides(plan.conflicts[0], plan.steps, sides, origins, [vA, vB])

    // Unreviewed -> undefined
    assert.equal(deriveConflictOutcome(conflictId, plan.steps, conflictSides, false), undefined)
    // Only opA1 is active initially (1 of 2 A-ops) -> mixed if reviewed, previewed side undefined
    assert.deepEqual(deriveConflictOutcome(conflictId, plan.steps, conflictSides, true), { kind: 'mixed' })
    assert.equal(findPreviewedConflictSide(conflictId, plan.steps, conflictSides), undefined)

    // Keep starting point (0 active)
    const startPlan = resolveMergeConflict(plan, conflictId, [])
    assert.deepEqual(deriveConflictOutcome(conflictId, startPlan.steps, conflictSides, true), { kind: 'start' })

    // Use A (all A ops active)
    const useAPlan = resolveMergeConflict(plan, conflictId, ['op-a1', 'op-a2'])
    assert.deepEqual(deriveConflictOutcome(conflictId, useAPlan.steps, conflictSides, true), { kind: 'use', versionId: 'ver-a' })
    assert.equal(findPreviewedConflictSide(conflictId, useAPlan.steps, conflictSides)?.letter, 'A')

    // Use B
    const useBPlan = resolveMergeConflict(plan, conflictId, ['op-b1'])
    assert.deepEqual(deriveConflictOutcome(conflictId, useBPlan.steps, conflictSides, true), { kind: 'use', versionId: 'ver-b' })
    assert.equal(findPreviewedConflictSide(conflictId, useBPlan.steps, conflictSides)?.letter, 'B')

    // Use both
    const bothPlan = resolveMergeConflict(plan, conflictId, ['op-a1', 'op-a2', 'op-b1'])
    assert.deepEqual(deriveConflictOutcome(conflictId, bothPlan.steps, conflictSides, true), { kind: 'both' })
})

test('mergeResultBlueprint (4): resolveMergeConflict + getConflictOutcomeKeepIds roundtrips cleanly for start, use and both', () => {
    const vA = makeVersion('ver-a', 0, 2, 0, ['ver-base'], 'Side A')
    const vB = makeVersion('ver-b', 0, 3, 0, ['ver-base'], 'Side B')
    const sides = buildMergeSides([vA, vB])
    const base = makeBaseInsert('part-1', '3001.dat')

    const opA1 = new MoveOperation('op-a1', 'u1', 'ver-a', 20, ['part-1'], new Vector3(10, 0, 0))
    const opA2 = new RotateOperation('op-a2', 'u1', 'ver-a', 25, ['part-1'], 'part-1', Math.PI / 2)
    const opB1 = new MoveOperation('op-b1', 'u2', 'ver-b', 30, ['part-1'], new Vector3(-10, 0, 0))

    const plan = createMergePlan([
        [base, opA1, opA2],
        [base, opB1]
    ])
    const conflict = plan.conflicts[0]
    const conflictSides = groupConflictSides(conflict, plan.steps, sides, undefined, [vA, vB])

    const outcomes: Exclude<MergeConflictOutcome, { kind: 'mixed' }>[] = [
        { kind: 'start' },
        { kind: 'use', versionId: 'ver-a' },
        { kind: 'use', versionId: 'ver-b' },
        { kind: 'both' }
    ]

    for (const outcome of outcomes) {
        const keepIds = getConflictOutcomeKeepIds(outcome, conflictSides)
        const resolved = resolveMergeConflict(plan, conflict.conflictId, keepIds)
        assert.deepEqual(deriveConflictOutcome(conflict.conflictId, resolved.steps, conflictSides, true), outcome)
    }
})

test('mergeResultBlueprint (5): canCombineConflictOperations returns false for delete(A) before color(B) and true for move vs rotate', () => {
    const base = makeBaseInsert('part-1', '3001.dat')
    const delA = new DeleteOperation(
        'op-del',
        'u1',
        'ver-a',
        20,
        ['part-1'],
        ['3001.dat'],
        ['4'],
        [new Vector3(0, 0, 0)],
        [new Euler(0, 0, 0)]
    )
    const colorB = new ColorOperation('op-col', 'u2', 'ver-b', 30, ['part-1'], ['4'], '14')
    const deletePlan = createMergePlan([
        [base, delA],
        [base, colorB]
    ])
    assert.equal(deletePlan.conflicts.length, 1)
    assert.equal(canCombineConflictOperations(deletePlan.conflicts[0], deletePlan.steps), false)

    const moveA = new MoveOperation('op-mov', 'u1', 'ver-a', 20, ['part-1'], new Vector3(10, 0, 0))
    const rotB = new RotateOperation('op-rot', 'u2', 'ver-b', 30, ['part-1'], 'part-1', Math.PI / 2)
    const moveRotPlan = createMergePlan([
        [base, moveA],
        [base, rotB]
    ])
    assert.equal(moveRotPlan.conflicts.length, 1)
    assert.equal(canCombineConflictOperations(moveRotPlan.conflicts[0], moveRotPlan.steps), true)
})

test('mergeResultBlueprint (6): buildMergeChangeEntries and countMergeChangeEntries track perSide, toChoose, left-out and total', () => {
    const vA = makeVersion('ver-a', 0, 2, 0, ['ver-base'], 'Side A')
    const vB = makeVersion('ver-b', 0, 3, 0, ['ver-base'], 'Side B')
    const sides = buildMergeSides([vA, vB])

    const base1 = makeBaseInsert('part-1', '3001.dat', 'base-1')
    const base2 = makeBaseInsert('part-2', '3068b.dat', 'base-2')
    const base3 = makeBaseInsert('part-3', '3003.dat', 'base-3')

    const conflictA = new MoveOperation('op-c-a', 'u1', 'ver-a', 20, ['part-1'], new Vector3(20, 0, 0))
    const conflictB = new RotateOperation('op-c-b', 'u2', 'ver-b', 25, ['part-1'], 'part-1', Math.PI / 2)
    const compatA = new ColorOperation('op-compat-a', 'u1', 'ver-a', 30, ['part-2'], ['4'], '14')
    const compatB = new MoveOperation('op-compat-b', 'u2', 'ver-b', 35, ['part-3'], new Vector3(0, 8, 0))

    const initialPlan = createMergePlan([
        [base1, base2, base3, conflictA, compatA],
        [base1, base2, base3, conflictB, compatB]
    ])
    const partNameIndex = new Map<string, string>([
        ['part-1', '3001.dat'],
        ['part-2', '3068b.dat'],
        ['part-3', '3003.dat']
    ])

    const initialEntries = buildMergeChangeEntries(initialPlan, {
        sides,
        origins: undefined,
        selectedVersions: [vA, vB],
        reviewedConflictIds: [],
        partNameIndex
    })
    const initialCounts = countMergeChangeEntries(initialEntries)
    assert.equal(initialCounts.total, initialEntries.length)
    assert.equal(initialCounts.total, 3)
    assert.equal(initialCounts.toChoose, 1)
    assert.equal(initialCounts.perSide.get('ver-a'), 1)
    assert.equal(initialCounts.perSide.get('ver-b'), 1)
    assert.equal(initialCounts.leftOut, 0)

    const toggledPlan = toggleMergeStep(initialPlan, 'op-compat-b', false)
    const afterToggleEntries = buildMergeChangeEntries(toggledPlan, {
        sides,
        origins: undefined,
        selectedVersions: [vA, vB],
        reviewedConflictIds: [],
        partNameIndex
    })
    assert.equal(afterToggleEntries.find(e => e.key === 'op-compat-b')?.state, 'left-out')

    const afterToggleCounts = countMergeChangeEntries(afterToggleEntries)
    assert.equal(afterToggleCounts.total, afterToggleEntries.length)
    assert.equal(afterToggleCounts.toChoose, 1)
    assert.equal(afterToggleCounts.perSide.get('ver-a'), 1)
    assert.equal(afterToggleCounts.perSide.get('ver-b'), undefined)
    assert.equal(afterToggleCounts.leftOut, 1)
})

test('mergeResultBlueprint (7): isNonGeometricChange detects ct_* and ft_cst_* metadata parts', () => {
    const ctOp = new MoveOperation('op-ct', 'u1', 'ver-a', 10, ['p-ct'], new Vector3(1, 0, 0))
    const cstOp = new MoveOperation('op-cst', 'u1', 'ver-a', 20, ['p-cst'], new Vector3(1, 0, 0))
    const brickOp = new MoveOperation('op-brick', 'u1', 'ver-a', 30, ['p-brick'], new Vector3(1, 0, 0))
    const index = new Map<string, string>([
        ['p-ct', 'submodels/ct_variant.ldr'],
        ['p-cst', 'ft_cst_x.ldr'],
        ['p-brick', '3001.dat']
    ])

    assert.equal(isNonGeometricChange(ctOp, index), true)
    assert.equal(isNonGeometricChange(cstOp, index), true)
    assert.equal(isNonGeometricChange(brickOp, index), false)
})

test('mergeResultBlueprint (8): findNextOpenConflictId skips reviewed cyclically and falls back when all reviewed', () => {
    const mkConflict = (conflictId: string): MergeConflict => ({
        conflictId,
        partIds: [conflictId],
        types: ['move'],
        operations: [],
        versionIds: ['ver-a', 'ver-b']
    })
    const conflicts = [mkConflict('c1'), mkConflict('c2'), mkConflict('c3')]

    // Skips c2 (reviewed) when stepping forward from c1
    assert.equal(findNextOpenConflictId(conflicts, ['c2'], 'c1', 1), 'c3')
    // Wraps around cyclically backward from c1 skipping c2
    assert.equal(findNextOpenConflictId(conflicts, ['c2'], 'c1', -1), 'c3')
    // Wraps around forward from c3 to c1 when c2 is reviewed
    assert.equal(findNextOpenConflictId(conflicts, ['c2'], 'c3', 1), 'c1')
    // When all conflicts are reviewed, falls back to adjacent conflict index
    assert.equal(findNextOpenConflictId(conflicts, ['c1', 'c2', 'c3'], 'c1', 1), 'c2')
    assert.equal(findNextOpenConflictId(conflicts, ['c1', 'c2', 'c3'], 'c1', -1), 'c3')
})

test('mergeResultBlueprint (9): describeMergeStartState resolves color label from oldcolor and labels for move/rotate/insert/delete', () => {
    const colorRed = new ColorOperation('op-c1', 'u1', 'ver-a', 10, ['p1'], ['4'], '14')
    const colorMixed = new ColorOperation('op-c2', 'u1', 'ver-a', 15, ['p1', 'p2'], ['4', '1'], '14')
    const moveOp = new MoveOperation('op-m', 'u1', 'ver-a', 20, ['p1'], new Vector3(10, 0, 0))
    const rotOp = new RotateOperation('op-r', 'u1', 'ver-a', 30, ['p1'], 'p1', Math.PI / 2)
    const insOp = makeBaseInsert('p2', '3001.dat', 'op-i')
    const delOp = new DeleteOperation(
        'op-d',
        'u1',
        'ver-a',
        40,
        ['p1'],
        ['3001.dat'],
        ['4'],
        [new Vector3(0, 0, 0)],
        [new Euler(0, 0, 0)]
    )

    assert.equal(describeMergeStartState(colorRed), 'Red')
    assert.equal(describeMergeStartState(colorMixed), 'Original color')
    assert.equal(describeMergeStartState(moveOp), 'Original position')
    assert.equal(describeMergeStartState(rotOp), 'Original angle')
    assert.equal(describeMergeStartState(insOp), 'Not in the model')
    assert.equal(describeMergeStartState(delOp), 'In the model')
})

test('mergeResultBlueprint (10): buildMergeOriginPartIds lets decide win over A/B and later entries overwrite earlier ones', () => {
    const vA = makeVersion('ver-a', 0, 2, 0, ['ver-base'], 'Side A')
    const vB = makeVersion('ver-b', 0, 3, 0, ['ver-base'], 'Side B')
    const sides = buildMergeSides([vA, vB])

    const entries: MergeChangeEntry[] = [
        {
            key: 'c1',
            kind: 'choice',
            conflictId: 'c1',
            operationIds: ['op-1'],
            partIds: ['part-decide'],
            state: 'to-choose',
            headline: '2×4 Brick',
            detail: 'Moved brick vs Changed color',
            partLabels: ['2×4 Brick'],
            nonGeometric: false,
            isDelete: false
        },
        {
            key: 'op-2',
            kind: 'change',
            operationIds: ['op-2'],
            partIds: ['part-a-only', 'part-ab-overwrite'],
            state: 'from-side',
            originVersionId: 'ver-a',
            headline: 'Changed color',
            detail: 'Red → Yellow',
            partLabels: ['2×4 Brick'],
            nonGeometric: false,
            isDelete: false
        },
        {
            key: 'op-3',
            kind: 'change',
            operationIds: ['op-3'],
            partIds: ['part-decide', 'part-ab-overwrite', 'part-b-only'],
            state: 'from-side',
            originVersionId: 'ver-b',
            headline: 'Moved brick',
            detail: 'Shift X +20, Y 0, Z 0',
            partLabels: ['2×4 Brick'],
            nonGeometric: false,
            isDelete: false
        },
        {
            key: 'op-4',
            kind: 'change',
            operationIds: ['op-4'],
            partIds: ['part-a-only'],
            state: 'left-out',
            originVersionId: 'ver-b',
            headline: 'Turned brick',
            detail: 'Turned +90°',
            partLabels: ['2×4 Brick'],
            nonGeometric: false,
            isDelete: false
        }
    ]

    const ids = buildMergeOriginPartIds(entries, sides)
    assert.deepEqual(ids.decide, ['part-decide'])
    assert.deepEqual(ids.a, ['part-a-only'])
    assert.deepEqual(ids.b, ['part-ab-overwrite', 'part-b-only'])
})
