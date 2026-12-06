import assert from 'node:assert/strict'
import test from 'node:test'

import { Euler, Vector3 } from 'three'

import { VersionRead } from 'productboard-common'
import {
    ColorOperation,
    createFpvDroneUvrDocument,
    createMergePlan,
    DeleteOperation,
    InsertOperation,
    MoveOperation,
    RotateOperation,
    UvrFeatureNode
} from 'productboard-ldraw'

import {
    applyMergeDecisionSnapshot,
    buildMergeReferenceSteps,
    buildPartNameIndex,
    canConfirmMergeSave,
    canMoveMergeStep,
    canRedoMerge,
    canUndoMerge,
    captureMergeDecisionSnapshot,
    createMergeDecisionHistory,
    deriveInitialMergeStage,
    evaluateMergePlanUvrStatus,
    evaluateMergeUvrStatus,
    findFirstChangedStepIndex,
    formatVersionSemVerLabel,
    getAdjacentConflictIndex,
    getMergeableTargetCandidates,
    getMergeSaveGateState,
    pickDefaultMergeReference,
    pickDefaultMergeTarget,
    pickHighestSemVerVersion,
    pickMergeSourceVersion,
    pushMergeSnapshot,
    redoMergeSnapshot,
    resolveMergeUrlSelection,
    resolveOperationDeltaDetail,
    resolveOperationPlainSummary,
    undoMergeSnapshot
} from '../src/scripts/functions/mergeHelpers'
import {
    deriveIdeaPathLabel,
    formatFriendlyOperationSummary,
    formatModelGraphNodeName,
    getPlainPartLabel,
    getPlainPartSearchText,
    humanizeGlobalConstraintExpr,
    humanizeOperationType,
    humanizeUvrIdentifier,
    humanizeUvrPresence,
    humanizeUvrViolation
} from '../src/scripts/functions/plainLabels'
import {
    branchTimelineBeforeEdit,
    buildBranchLabel,
    computeCommonTimelineIndex,
    MAX_TIME_TRAVEL_BRANCHES,
    TimeTravelBranch,
    TimelineOperationLike
} from '../src/scripts/functions/timeTravel'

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

test('plainLabels: translates LDraw part IDs, search text, UVR identifiers and presence badges', () => {
    assert.equal(getPlainPartLabel('3001.dat'), '2×4 Brick')
    assert.equal(getPlainPartLabel('3068b.dat'), '2×2 Flat Tile')
    assert.equal(getPlainPartLabel('pt_motor_mount.ldr'), 'Motor Mount')
    assert.equal(getPlainPartLabel(undefined), 'Brick')

    const searchText = getPlainPartSearchText('3001.dat')
    assert.ok(searchText.includes('2×4 brick'))
    assert.ok(searchText.includes('2x4 brick'))

    assert.equal(humanizeUvrIdentifier('ct_ultralight'), 'Ultralight')
    assert.equal(humanizeUvrIdentifier('ct_ultralight (ft_c_frame_small + ft_c_cover_small).ldr'), 'Ultralight')
    assert.equal(humanizeUvrIdentifier('ft_mc_flight_controller'), 'Flight Controller')
    assert.equal(humanizeUvrIdentifier('ft_ma_xor_frame_size.ldr'), 'Frame Size')
    assert.equal(humanizeUvrIdentifier('ft_ma_or_sensor_suite.ldr'), 'Sensor Suite')
    assert.equal(humanizeUvrIdentifier('ft_oc_enclosure.ldr'), 'Enclosure')
    assert.equal(humanizeUvrIdentifier('ft_cst_lift_rule(ft_c_frame_large -> ft_c_prop_large).ldr'), 'Lift Rule')
    assert.equal(humanizeUvrIdentifier('pt_prop_guard.ldr'), 'Prop Guard')

    assert.equal(formatModelGraphNodeName('3001.dat'), '2×4 Brick')
    assert.equal(formatModelGraphNodeName('pt_fc_board'), 'Fc Board')
    assert.equal(formatModelGraphNodeName('ft_mc_flight_controller.ldr'), 'Flight Controller')
    assert.equal(formatModelGraphNodeName('ft_ma_xor_frame_size.ldr'), 'Frame Size')
    assert.equal(formatModelGraphNodeName('ft_ma_or_sensor_suite.ldr'), 'Sensor Suite')
    assert.equal(formatModelGraphNodeName('ft_oc_enclosure.ldr'), 'Enclosure')
    assert.equal(
        formatModelGraphNodeName('ft_c_frame_small (EXCL: ft_c_batt_large, ft_c_prop_large) (REQ: ft_c_cover_small).ldr'),
        'Frame Small'
    )
    assert.equal(formatModelGraphNodeName('ct_ultralight'), 'Ultralight')
    assert.equal(formatModelGraphNodeName('ct_ultralight (ft_c_frame_small + ft_c_cover_small).ldr'), 'Ultralight')
    assert.equal(formatModelGraphNodeName('ct_long-range (ft_c_frame_large).ldr'), 'Long Range')
    assert.equal(formatModelGraphNodeName('ft_cst_lift_rule(ft_c_frame_large -> ft_c_prop_large).ldr'), 'Lift Rule')

    assert.equal(humanizeUvrPresence('mandatory', 'xor').badge, 'Pick 1')
    assert.equal(humanizeUvrPresence('optional', 'or').badge, 'Pick 1 or more')
    assert.equal(humanizeUvrPresence('mandatory').badge, 'Always included')
    assert.equal(humanizeUvrPresence('optional').badge, 'Optional add-on')
})

test('plainLabels: humanizes UVR violations, global constraints, idea paths and operations', () => {
    const featureMap = new Map<string, UvrFeatureNode>([
        ['ft_frame_mini', {
            id: 'ft_frame_mini',
            label: 'Mini Frame',
            submodelName: 'ft_frame_mini.ldr',
            presence: 'optional',
            nature: 'concrete',
            groupLogic: 'none',
            localConstraints: [],
            parentIds: ['ft_frame'],
            childFeatureIds: [],
            partModuleRefs: [],
            directLeafCount: 0
        }],
        ['ft_cam_hd', {
            id: 'ft_cam_hd',
            label: 'HD Camera',
            submodelName: 'ft_cam_hd.ldr',
            presence: 'optional',
            nature: 'concrete',
            groupLogic: 'none',
            localConstraints: [],
            parentIds: [],
            childFeatureIds: [],
            partModuleRefs: [],
            directLeafCount: 0
        }],
        ['ft_fc', {
            id: 'ft_fc',
            label: 'Flight Controller',
            submodelName: 'ft_fc.ldr',
            presence: 'mandatory',
            nature: 'concrete',
            groupLogic: 'none',
            localConstraints: [],
            parentIds: [],
            childFeatureIds: [],
            partModuleRefs: [],
            directLeafCount: 0
        }]
    ])

    const reqMsg = humanizeUvrViolation({
        kind: 'local_req',
        message: 'REQ violation',
        sourceFeatureId: 'ft_cam_hd',
        targetFeatureIds: ['ft_fc'],
        conflictingFeatureIds: []
    }, featureMap)
    assert.equal(reqMsg.headline, 'HD Camera needs Flight Controller')
    assert.equal(reqMsg.fixLabel, 'Add Flight Controller')
    assert.deepEqual(reqMsg.selectFeatureIds, ['ft_fc'])

    const exclMsg = humanizeUvrViolation({
        kind: 'local_excl',
        message: 'EXCL violation',
        sourceFeatureId: 'ft_frame_mini',
        targetFeatureIds: [],
        conflictingFeatureIds: ['ft_cam_hd']
    }, featureMap)
    assert.equal(exclMsg.headline, 'Mini Frame can\'t mix with HD Camera')
    assert.deepEqual(exclMsg.deselectFeatureIds, ['ft_cam_hd'])

    assert.equal(
        humanizeGlobalConstraintExpr('ft_frame_mini -> !ft_cam_hd', featureMap),
        'Mini Frame can\'t mix with HD Camera'
    )
    assert.equal(
        humanizeGlobalConstraintExpr('ft_cam_hd -> ft_fc', featureMap),
        'HD Camera needs Flight Controller'
    )

    const vRoot = makeVersion('v1', 0, 1, 0, [], 'Base drone')
    const vBranchA = makeVersion('v2', 0, 2, 0, ['v1'], 'Long range frame')
    const vBranchB = makeVersion('v3', 0, 3, 0, ['v1'], 'Freestyle canopy')
    const vMerge = makeVersion('v4', 0, 4, 0, ['v2', 'v3'], 'Combine builds')

    assert.equal(deriveIdeaPathLabel(vRoot, [vRoot, vBranchA, vBranchB, vMerge]), 'Main Line')
    assert.equal(deriveIdeaPathLabel(vBranchA, [vRoot, vBranchA, vBranchB, vMerge]), 'Idea: Long range frame')
    assert.equal(deriveIdeaPathLabel(vMerge, [vRoot, vBranchA, vBranchB, vMerge]), 'Combined Idea')

    assert.equal(humanizeOperationType('insert'), 'Added brick')
    assert.equal(humanizeOperationType('color change'), 'Changed color')
    assert.equal(formatFriendlyOperationSummary('color change', ['3068b.dat']), 'Changed color: 2×2 Flat Tile')
    assert.equal(formatFriendlyOperationSummary('move', [], 3), 'Moved brick (3 bricks)')
})

test('timeTravel: supports non-destructive branching, ignores select-only edits, and enforces max branch cap', () => {
    const ops: TimelineOperationLike[] = [
        { operationId: 'op-1', type: 'insert' },
        { operationId: 'op-2', type: 'move' },
        { operationId: 'op-3', type: 'color change' }
    ]

    assert.equal(computeCommonTimelineIndex(ops, ops.slice(0, 2)), 1)
    assert.equal(computeCommonTimelineIndex(ops, [{ operationId: 'other', type: 'insert' }]), -1)
    assert.equal(buildBranchLabel([ops[1], { operationId: 'sel', type: 'select' }, ops[2]]), 'Idea branch (2 steps)')

    // Pure select operation from past should NOT cut off future operations or spawn a branch
    const selectRes = branchTimelineBeforeEdit(ops, 0, [{ operationId: 'sel-1', type: 'select' }], [])
    assert.equal(selectRes.createdBranch, undefined)
    assert.equal(selectRes.nextOps.length, 4)
    assert.equal(selectRes.nextIdx, 1)
    assert.equal(selectRes.branches.length, 0)

    // Real edit from past saves previous full timeline into branches
    const editRes = branchTimelineBeforeEdit(
        ops,
        0,
        [{ operationId: 'op-new', type: 'insert' }],
        [],
        { id: 'br-1', createdAt: 42 }
    )
    assert.ok(editRes.createdBranch)
    assert.equal(editRes.createdBranch?.id, 'br-1')
    assert.equal(editRes.createdBranch?.branchAtIndex, 0)
    assert.equal(editRes.createdBranch?.operations.length, 3)
    assert.deepEqual(editRes.nextOps.map(o => o.operationId), ['op-1', 'op-new'])
    assert.equal(editRes.nextIdx, 1)

    // Cap at MAX_TIME_TRAVEL_BRANCHES = 12
    let cappedBranches: TimeTravelBranch<TimelineOperationLike>[] = []
    for (let i = 0; i < MAX_TIME_TRAVEL_BRANCHES + 4; i++) {
        const res = branchTimelineBeforeEdit(
            ops,
            0,
            [{ operationId: `op-edit-${i}`, type: 'move' }],
            cappedBranches,
            { id: `br-${i}`, createdAt: 100 + i }
        )
        cappedBranches = res.branches
    }
    assert.equal(cappedBranches.length, MAX_TIME_TRAVEL_BRANCHES)
    assert.equal(cappedBranches[0].id, `br-${MAX_TIME_TRAVEL_BRANCHES + 3}`)
})

test('mergeHelpers: enforces Save review gate, immutable undo/redo snapshots, and plain part resolution', () => {
    const gateBlocked = getMergeSaveGateState(['conflict-1', 'conflict-2'], ['conflict-1'])
    assert.equal(gateBlocked.allowed, false)
    assert.equal(gateBlocked.openConflicts, 1)
    assert.equal(canConfirmMergeSave(['conflict-1', 'conflict-2'], ['conflict-1']), false)

    const gateOpen = getMergeSaveGateState(['conflict-1', 'conflict-2'], ['conflict-1', 'conflict-2'])
    assert.equal(gateOpen.allowed, true)
    assert.equal(gateOpen.openConflicts, 0)
    assert.equal(canConfirmMergeSave(['conflict-1', 'conflict-2'], ['conflict-1', 'conflict-2']), true)

    const baseInsert = new InsertOperation(
        'op-base',
        'u1',
        'ver-base',
        10,
        ['r1CoJA_b_'],
        ['3068b.dat'],
        ['16'],
        [new Vector3(0, 0, 0)],
        [new Euler(0, 0, 0)]
    )
    const colorA = new ColorOperation('op-a', 'u1', 'ver-a', 20, ['r1CoJA_b_'], ['4'], '14')
    const colorB = new ColorOperation('op-b', 'u2', 'ver-b', 30, ['r1CoJA_b_'], ['4'], '1')
    const moveCompat = new MoveOperation('op-c', 'u2', 'ver-b', 40, ['r1CoJA_b_'], new Vector3(20, 0, -10))
    const rotCompat = new RotateOperation('op-r', 'u2', 'ver-b', 50, ['r1CoJA_b_'], 'r1CoJA_b_', Math.PI / 2)

    const plan = createMergePlan([
        [baseInsert, colorA],
        [baseInsert, colorB, moveCompat, rotCompat]
    ])

    assert.equal(plan.conflicts.length, 1)
    const partIndex = buildPartNameIndex(plan.steps)
    const summaryA = resolveOperationPlainSummary(colorA, partIndex)
    assert.equal(summaryA.headline, 'Changed color: 2×2 Flat Tile')
    assert.equal(summaryA.detail, 'Red → Yellow')
    assert.ok(!summaryA.headline.includes('r1CoJA_b_'))
    assert.ok(!summaryA.detail.includes('r1CoJA_b_'))
    assert.equal(resolveOperationDeltaDetail(moveCompat), 'Shift X +20, Y 0, Z -10')
    assert.equal(resolveOperationDeltaDetail(rotCompat), 'Turned +90°')

    const versions = [
        makeVersion('ver-base', 0, 1, 0, [], 'Base'),
        makeVersion('ver-a', 0, 2, 0, ['ver-base'], 'Yellow tile'),
        makeVersion('ver-b', 0, 3, 0, ['ver-base'], 'Blue tile')
    ]
    assert.equal(formatVersionSemVerLabel('ver-a', versions), 'v0.2.0')
    assert.equal(formatVersionSemVerLabel('ver-b', versions), 'v0.3.0')
    assert.equal(formatVersionSemVerLabel('unknown-uuid', versions, 'Branch'), 'Branch')

    // Snapshot Undo / Redo stack
    const initialSnap = captureMergeDecisionSnapshot(plan, [], {
        focusedConflictId: plan.conflicts[0].conflictId,
        inspectedOpId: 'op-a'
    })
    let history = createMergeDecisionHistory(initialSnap)
    assert.equal(canUndoMerge(history), false)
    assert.equal(canRedoMerge(history), false)

    const updatedPlan = {
        ...plan,
        steps: plan.steps.map(s => {
            if (s.operation.operationId === 'op-a') {
                return { ...s, disabled: true }
            }
            if (s.operation.operationId === 'op-b') {
                return { ...s, disabled: false }
            }
            return s
        })
    }
    const nextSnap = captureMergeDecisionSnapshot(updatedPlan, [plan.conflicts[0].conflictId], {
        focusedConflictId: plan.conflicts[0].conflictId,
        inspectedOpId: 'op-b'
    })
    history = pushMergeSnapshot(history, nextSnap)
    assert.equal(canUndoMerge(history), true)
    assert.equal(canRedoMerge(history), false)

    const undone = undoMergeSnapshot(history)
    assert.ok(undone)
    history = undone.history
    const restoredPlan = applyMergeDecisionSnapshot(updatedPlan, undone.snapshot)
    assert.equal(restoredPlan.steps.find(s => s.operation.operationId === 'op-a')?.disabled, false)
    assert.equal(restoredPlan.steps.find(s => s.operation.operationId === 'op-b')?.disabled, true)
    assert.deepEqual(undone.snapshot.reviewedConflictIds, [])
    assert.equal(canRedoMerge(history), true)

    const redone = redoMergeSnapshot(history)
    assert.ok(redone)
    const reappliedPlan = applyMergeDecisionSnapshot(restoredPlan, redone.snapshot)
    assert.equal(reappliedPlan.steps.find(s => s.operation.operationId === 'op-b')?.disabled, false)
    assert.deepEqual(redone.snapshot.reviewedConflictIds, [plan.conflicts[0].conflictId])
})

test('mergeHelpers: evaluates Merge x UVR status and catches broken variant constraints after deletion', () => {
    const fpvDoc = createFpvDroneUvrDocument()
    const validStatus = evaluateMergeUvrStatus(fpvDoc)
    assert.equal(validStatus.isUvrModel, true)
    assert.equal(validStatus.totalVariants, 3)
    assert.equal(validStatus.validVariants, 3)
    assert.equal(validStatus.allValid, true)
    assert.equal(validStatus.badgeLabel, 'Variants Check: 3 / 3 valid ✓')

    // Simulate deleting a required feature submodel referenced by ct_ultralight & ct_freestyle
    const isFrameSmall = (name?: string) => Boolean(name && name.toLowerCase().startsWith('ft_c_frame_small'))
    const delFrameSmall = new DeleteOperation(
        'op-del-frame',
        'u1',
        '0.2.0',
        100,
        ['frame-small-ref'],
        ['ft_c_frame_small (EXCL: ft_c_batt_large, ft_c_prop_large) (REQ: ft_c_cover_small).ldr'],
        ['16'],
        [new Vector3(0, 0, 0)],
        [new Euler(0, 0, 0)]
    )
    const strippedDoc = {
        ...fpvDoc,
        parts: fpvDoc.parts.filter(p => !isFrameSmall(p.submodel || p.name)),
        submodels: fpvDoc.submodels.map(sub => ({
            ...sub,
            parts: sub.parts.filter(p => !isFrameSmall(p.submodel || p.name))
        })).filter(s => !isFrameSmall(s.name))
    }
    const brokenStatus = evaluateMergeUvrStatus(strippedDoc)
    assert.equal(brokenStatus.isUvrModel, true)
    assert.equal(brokenStatus.totalVariants, 3)
    assert.equal(brokenStatus.validVariants, 1)
    assert.equal(brokenStatus.allValid, false)
    assert.equal(brokenStatus.badgeLabel, 'Variants Check: 1 / 3 valid')
    assert.ok(brokenStatus.variants.some(v => !v.valid && v.issues.length > 0))

    // Verify evaluateMergePlanUvrStatus preserves ct_* metadata from baseDoc while reflecting live deletions
    const planWithDelete = createMergePlan([[delFrameSmall], []])
    const liveWithoutMeta = {
        ...strippedDoc,
        submodels: strippedDoc.submodels.filter(s => !s.name.toLowerCase().startsWith('ct_')),
        parts: strippedDoc.parts.filter(p => !(p.submodel || p.name).toLowerCase().startsWith('ct_'))
    }
    const planStatus = evaluateMergePlanUvrStatus(planWithDelete, fpvDoc, liveWithoutMeta)
    assert.equal(planStatus.totalVariants, 3)
    assert.equal(planStatus.validVariants, 1)
    assert.equal(planStatus.allValid, false)
})

test('mergeHelpers: picks source/target merge candidates, resolves base partner defaults & validates merge URL selections', () => {
    const v1 = makeVersion('v1', 0, 1, 0, [], 'Base')
    const v2 = makeVersion('v2', 0, 2, 0, ['v1'], 'Branch A')
    const v3 = makeVersion('v3', 0, 3, 0, ['v1'], 'Branch B')
    const v4 = makeVersion('v4', 0, 4, 0, ['v3', 'v2'], 'Merged child')
    const vDeleted: VersionRead = {
        ...makeVersion('v-del', 0, 5, 0, ['v3'], 'Deleted'),
        deleted: 1700000000000
    }
    const vStep: VersionRead = {
        ...makeVersion('v-step', 1, 0, 0, [], 'STEP export'),
        modelType: 'stp',
        deltaType: null
    }
    const vLdr: VersionRead = {
        ...makeVersion('v-ldr', 1, 1, 0, [], 'Uploaded LDR'),
        modelType: 'ldr',
        deltaType: null
    }

    const ordered = [vDeleted, vStep, v4, v3, v2, v1, vLdr]

    // pickMergeSourceVersion
    assert.equal(pickMergeSourceVersion(v2, ordered)?.versionId, 'v2')
    assert.equal(pickMergeSourceVersion(vDeleted, ordered)?.versionId, 'v4')
    assert.equal(pickMergeSourceVersion(vStep, ordered)?.versionId, 'v4')
    assert.equal(pickMergeSourceVersion(undefined, [vDeleted, vStep, vLdr]), undefined)

    // getMergeableTargetCandidates
    assert.deepEqual(getMergeableTargetCandidates(undefined, ordered), [])
    assert.deepEqual(
        getMergeableTargetCandidates(v4, ordered).map(v => v.versionId),
        ['v3', 'v2', 'v1']
    )

    // pickDefaultMergeTarget: base parent order > direct child > first candidate
    assert.equal(pickDefaultMergeTarget(undefined, [v1, v2]), undefined)
    assert.equal(pickDefaultMergeTarget(v4, []), undefined)
    assert.equal(pickDefaultMergeTarget(v4, [v2, v3, v1])?.versionId, 'v3')
    assert.equal(pickDefaultMergeTarget(v4, [v1, v2])?.versionId, 'v2')
    assert.equal(pickDefaultMergeTarget(v1, [v3, v2])?.versionId, 'v3')
    assert.equal(pickDefaultMergeTarget(v2, [v3, v1])?.versionId, 'v1')
    assert.equal(pickDefaultMergeTarget(v2, [v3])?.versionId, 'v3')

    // resolveMergeUrlSelection
    const loadingSel = resolveMergeUrlSelection('v2+v3', undefined)
    assert.equal(loadingSel.valid, false)
    assert.equal(loadingSel.isLoading, true)
    assert.deepEqual(loadingSel.versionIds, [])

    const emptySel = resolveMergeUrlSelection('  + ', ordered)
    assert.equal(emptySel.valid, false)
    assert.equal(emptySel.isLoading, false)
    assert.equal(emptySel.reason, 'Select two brick models created with the 3D editor to combine them.')
    assert.equal(emptySel.singleSourceCandidate, undefined)

    const missingSel = resolveMergeUrlSelection('v2+missing', ordered)
    assert.equal(missingSel.valid, false)
    assert.equal(missingSel.reason, 'One or more selected models could not be found in this product.')
    assert.equal(missingSel.singleSourceCandidate, undefined)

    const deletedSel = resolveMergeUrlSelection('v2+v-del', ordered)
    assert.equal(deletedSel.valid, false)
    assert.equal(deletedSel.reason, 'One or more selected models could not be found in this product.')

    const dupSingleCandidateSel = resolveMergeUrlSelection('v2+v2', ordered)
    assert.equal(dupSingleCandidateSel.valid, false)
    assert.equal(dupSingleCandidateSel.reason, 'Select two different brick models to combine.')
    assert.equal(dupSingleCandidateSel.singleSourceCandidate?.versionId, 'v2')

    const dupOnlyOneMergeableSel = resolveMergeUrlSelection('v1+v1', [v1, vStep])
    assert.equal(dupOnlyOneMergeableSel.valid, false)
    assert.equal(dupOnlyOneMergeableSel.reason, 'Select two different brick models to combine.')
    assert.equal(dupOnlyOneMergeableSel.singleSourceCandidate, undefined)

    const dupNonMergeableSel = resolveMergeUrlSelection('v-step+v-step', ordered)
    assert.equal(dupNonMergeableSel.valid, false)
    assert.equal(dupNonMergeableSel.reason, 'Select two different brick models to combine.')
    assert.equal(dupNonMergeableSel.singleSourceCandidate, undefined)

    const singleNonMergeableSel = resolveMergeUrlSelection('v-step', ordered)
    assert.equal(singleNonMergeableSel.valid, false)
    assert.equal(singleNonMergeableSel.singleSourceCandidate, undefined)
    assert.ok(singleNonMergeableSel.reason?.includes('Only versions created with the 3D editor (ldraw-delta) can be merged.'))
    assert.ok(singleNonMergeableSel.reason?.includes('1.0.0 (stp)'))

    const singleMergeableSel = resolveMergeUrlSelection('v3', ordered)
    assert.equal(singleMergeableSel.valid, false)
    assert.equal(singleMergeableSel.singleSourceCandidate?.versionId, 'v3')
    assert.equal(
        singleMergeableSel.reason,
        'Choose a target brick model created with the 3D editor to combine with this model.'
    )

    const singleMergeableInsufficientSel = resolveMergeUrlSelection('v1', [v1, vDeleted, vStep])
    assert.equal(singleMergeableInsufficientSel.valid, false)
    assert.equal(singleMergeableInsufficientSel.singleSourceCandidate, undefined)
    assert.equal(
        singleMergeableInsufficientSel.reason,
        'Create at least two brick models with the 3D editor to combine them.'
    )

    const incompatiblePairSel = resolveMergeUrlSelection('v2+v-step', ordered)
    assert.equal(incompatiblePairSel.valid, false)
    assert.equal(incompatiblePairSel.singleSourceCandidate, undefined)
    assert.ok(incompatiblePairSel.reason?.includes('Incompatible:'))

    const validSel = resolveMergeUrlSelection('v3+v2', ordered)
    assert.equal(validSel.valid, true)
    assert.equal(validSel.isLoading, false)
    assert.deepEqual(validSel.versionIds, ['v3', 'v2'])
    assert.deepEqual(validSel.selectedVersions.map(v => v.versionId), ['v3', 'v2'])
    assert.equal(validSel.singleSourceCandidate, undefined)
    assert.equal(validSel.reason, undefined)
})

test('mergeHelpers: reference steps, conflict navigation, step move guards & highest semver', () => {
    const baseInsert = new InsertOperation(
        'op-base',
        'u1',
        'ver-base',
        10,
        ['p1'],
        ['3001.dat'],
        ['16'],
        [new Vector3(0, 0, 0)],
        [new Euler(0, 0, 0)]
    )
    const colorA = new ColorOperation('op-a', 'u1', 'ver-a', 20, ['p1'], ['16'], '14')
    const colorB = new ColorOperation('op-b', 'u2', 'ver-b', 30, ['p1'], ['16'], '1')
    const moveB = new MoveOperation('op-c', 'u2', 'ver-b', 40, ['p1'], new Vector3(20, 0, 0))
    const plan = createMergePlan([
        [baseInsert, colorA],
        [baseInsert, colorB, moveB]
    ])

    const startRefSteps = buildMergeReferenceSteps(plan.steps, 'start')
    assert.deepEqual(startRefSteps.map(s => s.operation.operationId), ['op-base'])
    assert.ok(startRefSteps.every(s => s.isBase && !s.disabled))

    const versions = [
        makeVersion('ver-base', 0, 1, 0, [], 'Base'),
        makeVersion('ver-a', 0, 2, 0, ['ver-base'], 'A'),
        makeVersion('ver-b', 0, 3, 0, ['ver-base'], 'B')
    ]
    const verBRefSteps = buildMergeReferenceSteps(plan.steps, 'ver-b', { versions })
    assert.deepEqual(verBRefSteps.map(s => s.operation.operationId), ['op-base', 'op-b', 'op-c'])
    assert.ok(verBRefSteps.every(s => !s.disabled))

    const mappedRefSteps = buildMergeReferenceSteps(plan.steps, 'ver-a', {
        versions,
        operationVersionMap: new Map([['op-c', 'ver-a']])
    })
    assert.deepEqual(mappedRefSteps.map(s => s.operation.operationId), ['op-base', 'op-a', 'op-c'])

    assert.equal(getAdjacentConflictIndex(-1, 3, 1), 0)
    assert.equal(getAdjacentConflictIndex(2, 3, 1), 0)
    assert.equal(getAdjacentConflictIndex(0, 3, -1), 2)
    assert.equal(getAdjacentConflictIndex(-1, 3, -1), 2)
    assert.equal(getAdjacentConflictIndex(0, 0, 1), -1)

    // Steps layout: [op-base (base), op-a (ver-a), op-b (ver-b), op-c (ver-b)]
    assert.equal(canMoveMergeStep(plan.steps, 0, 1), false)
    assert.equal(canMoveMergeStep(plan.steps, 1, -1), false)
    assert.equal(canMoveMergeStep(plan.steps, 1, 1), true)
    assert.equal(canMoveMergeStep(plan.steps, 2, -1), true)
    assert.equal(canMoveMergeStep(plan.steps, 2, 1, false), false)
    assert.equal(canMoveMergeStep(plan.steps, 2, 1, true), true)
    assert.equal(canMoveMergeStep(plan.steps, 3, 1, true), false)

    const vLow = makeVersion('v-low', 0, 9, 9, [], 'Low')
    const vMid = makeVersion('v-mid', 1, 2, 0, [], 'Mid')
    const vHighPatch = makeVersion('v-hp', 1, 2, 3, [], 'High patch')
    const vHighMajor = makeVersion('v-hm', 2, 0, 0, [], 'High major')
    assert.equal(pickHighestSemVerVersion([vLow, vHighPatch, vMid])?.versionId, 'v-hp')
    assert.equal(pickHighestSemVerVersion([vHighPatch, vHighMajor, vMid])?.versionId, 'v-hm')
    assert.equal(pickHighestSemVerVersion([]), undefined)

    assert.equal(findFirstChangedStepIndex(plan.steps, plan.steps), plan.steps.length)
    const toggledSteps = plan.steps.map((s, idx) => (idx === 1 ? { ...s, disabled: !s.disabled } : s))
    assert.equal(findFirstChangedStepIndex(plan.steps, toggledSteps), 1)

    assert.equal(deriveInitialMergeStage(0), 'matching')
    assert.equal(deriveInitialMergeStage(2), 'choices')

    assert.equal(pickDefaultMergeReference([versions[1], versions[2]], 1), 'ver-b')
    assert.equal(pickDefaultMergeReference([versions[1]], 1), 'start')
    assert.equal(pickDefaultMergeReference([versions[1]], 0), 'ver-a')
    assert.equal(pickDefaultMergeReference([], 0), 'start')
})
