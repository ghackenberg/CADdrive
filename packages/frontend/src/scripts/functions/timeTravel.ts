export interface TimelineOperationLike {
    operationId: string
    type: string
}

export interface TimeTravelBranch<T extends TimelineOperationLike = TimelineOperationLike> {
    id: string
    createdAt: number
    branchAtIndex: number
    label: string
    operations: T[]
}

export const MAX_TIME_TRAVEL_BRANCHES = 12

export function computeCommonTimelineIndex<T extends TimelineOperationLike>(
    baseOps: readonly T[],
    targetOps: readonly T[]
): number {
    const limit = Math.min(baseOps.length, targetOps.length)
    let common = -1
    for (let i = 0; i < limit; i++) {
        if (baseOps[i].operationId !== targetOps[i].operationId) {
            break
        }
        common = i
    }
    return common
}

export function buildBranchLabel<T extends TimelineOperationLike>(lostOps: readonly T[]): string {
    const visibleCount = lostOps.filter(op => op.type !== 'select').length
    return `Idea branch (${visibleCount} step${visibleCount === 1 ? '' : 's'})`
}

export function branchTimelineBeforeEdit<T extends TimelineOperationLike>(
    currentOps: readonly T[],
    currentIdx: number,
    newOps: readonly T[],
    existingBranches: readonly TimeTravelBranch<T>[],
    options?: { id?: string; createdAt?: number; label?: string }
): {
    nextOps: T[]
    nextIdx: number
    branches: TimeTravelBranch<T>[]
    createdBranch?: TimeTravelBranch<T>
} {
    const clampedIdx = Math.max(-1, Math.min(currentIdx, currentOps.length - 1))
    const base = clampedIdx >= 0 ? currentOps.slice(0, clampedIdx + 1) : []
    const lostFuture = currentOps.slice(clampedIdx + 1)
    const hasVisibleLostFuture = lostFuture.some(op => op.type !== 'select')
    const hasVisibleNewOps = newOps.some(op => op.type !== 'select')

    if (!hasVisibleNewOps && hasVisibleLostFuture) {
        const nextOps = [...base, ...newOps, ...lostFuture]
        return {
            nextOps,
            nextIdx: clampedIdx + newOps.length,
            branches: [...existingBranches]
        }
    }

    let branches = [...existingBranches]
    let createdBranch: TimeTravelBranch<T> | undefined

    if (hasVisibleLostFuture && newOps.length > 0) {
        const createdAt = options?.createdAt ?? Date.now()
        createdBranch = {
            id: options?.id ?? `branch-${createdAt}-${Math.random().toString(36).slice(2, 7)}`,
            createdAt,
            branchAtIndex: clampedIdx,
            label: options?.label ?? buildBranchLabel(lostFuture),
            operations: [...currentOps]
        }
        branches = [createdBranch, ...branches].slice(0, MAX_TIME_TRAVEL_BRANCHES)
    }

    const nextOps = [...base, ...newOps]
    return {
        nextOps,
        nextIdx: nextOps.length - 1,
        branches,
        createdBranch
    }
}
