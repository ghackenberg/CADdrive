import { IssueRead, IssueUpdate, MemberRead, MilestoneRead, UserRead } from 'productboard-common'

import { classifyMilestoneStatus, MilestoneRoadmapStatus, selectActiveMilestone } from './overviewCharts'
import { computeMilestoneProgress } from './tableEngine'

export const UNSCHEDULED_GROUP_ID = 'unscheduled'

export type PlanningScope = 'all' | 'unscheduled' | string
export type PlanningGroupMode = 'milestone'
export type PlanningStageMode = 'roadmap' | 'burndown' | 'workload'

export interface PlanningQueryState {
    scope: 'all'
    group: PlanningGroupMode
    stage: PlanningStageMode
}

export interface PlanningMilestoneSection {
    id: string
    kind: 'milestone' | 'backlog'
    label: string
    milestone?: MilestoneRead
    status?: MilestoneRoadmapStatus
    start?: number
    end?: number
    openCount: number
    closedCount: number
    totalCount: number
    progressPct: number
    issues: IssueRead[]
}

export interface BacklogSummary {
    openCount: number
    closedCount: number
    totalCount: number
    issues: IssueRead[]
}

const SECTION_STATUS_ORDER: Record<MilestoneRoadmapStatus, number> = {
    overdue: 0,
    active: 1,
    upcoming: 2,
    completed: 3
}

export function isMilestoneScope(scope: PlanningScope): boolean {
    return scope !== 'all' && scope !== 'unscheduled' && Boolean(scope.trim())
}

export function getDefaultStageForScope(scope: PlanningScope): PlanningStageMode {
    return isMilestoneScope(scope) ? 'burndown' : 'roadmap'
}

export function resolvePlanningQueryFromSearch(search: string | undefined | null): PlanningQueryState {
    const params = new URLSearchParams(search || '')
    const scope = 'all'
    const group: PlanningGroupMode = 'milestone'
    const rawStage = (params.get('stage') || '').trim()
    const stage: PlanningStageMode = (
        rawStage === 'roadmap' || rawStage === 'burndown' || rawStage === 'workload'
    )
        ? rawStage
        : getDefaultStageForScope(scope)

    return { scope, group, stage }
}

export function buildPlanningSearch(
    currentSearch: string | undefined | null,
    patch: Partial<PlanningQueryState>
): string {
    const params = new URLSearchParams(currentSearch || '')

    params.delete('scope')
    params.delete('group')

    if (patch.stage !== undefined) {
        const defaultStage = getDefaultStageForScope('all')
        if (patch.stage === defaultStage) {
            params.delete('stage')
        } else {
            params.set('stage', patch.stage)
        }
    }

    const serialized = params.toString()
    return serialized ? `?${serialized}` : ''
}

export function isUnscheduledIssue(
    issue: IssueRead,
    activeMilestoneIds?: ReadonlySet<string>
): boolean {
    if (!issue.milestoneId) {
        return true
    }
    if (activeMilestoneIds) {
        return !activeMilestoneIds.has(issue.milestoneId)
    }
    return false
}

export function resolveBacklogSummary(
    milestones: readonly MilestoneRead[],
    issues: readonly IssueRead[]
): BacklogSummary {
    const activeMilestoneIds = new Set(
        milestones.filter(milestone => !milestone.deleted).map(milestone => milestone.milestoneId)
    )
    const backlogIssues = issues.filter(
        issue => !issue.deleted && isUnscheduledIssue(issue, activeMilestoneIds)
    )
    let openCount = 0
    let closedCount = 0
    for (const issue of backlogIssues) {
        if (issue.state === 'closed') {
            closedCount += 1
        } else {
            openCount += 1
        }
    }
    return {
        openCount,
        closedCount,
        totalCount: backlogIssues.length,
        issues: backlogIssues
    }
}

export function buildMilestoneIssueGroups(
    milestones: readonly MilestoneRead[],
    issues: readonly IssueRead[],
    now: number = Date.now()
): PlanningMilestoneSection[] {
    const activeMilestones = milestones.filter(milestone => !milestone.deleted)
    const activeIssues = issues.filter(issue => !issue.deleted)
    const activeMilestoneIds = new Set(activeMilestones.map(milestone => milestone.milestoneId))

    const issuesByMilestone = new Map<string, IssueRead[]>()
    const backlogIssues: IssueRead[] = []

    for (const issue of activeIssues) {
        if (issue.milestoneId && activeMilestoneIds.has(issue.milestoneId)) {
            const list = issuesByMilestone.get(issue.milestoneId)
            if (list) {
                list.push(issue)
            } else {
                issuesByMilestone.set(issue.milestoneId, [issue])
            }
        } else {
            backlogIssues.push(issue)
        }
    }

    const milestoneSections: PlanningMilestoneSection[] = activeMilestones.map(milestone => {
        const start = Math.min(milestone.start, milestone.end)
        const end = Math.max(milestone.start, milestone.end)
        const sectionIssues = issuesByMilestone.get(milestone.milestoneId) || []
        let openCount = 0
        let closedCount = 0
        for (const issue of sectionIssues) {
            if (issue.state === 'closed') {
                closedCount += 1
            } else {
                openCount += 1
            }
        }
        const totalCount = openCount + closedCount
        return {
            id: milestone.milestoneId,
            kind: 'milestone',
            label: milestone.label,
            milestone,
            status: classifyMilestoneStatus(start, end, openCount, closedCount, now),
            start,
            end,
            openCount,
            closedCount,
            totalCount,
            progressPct: computeMilestoneProgress({ openIssueCount: openCount, closedIssueCount: closedCount }),
            issues: sectionIssues
        }
    })

    milestoneSections.sort((a, b) => {
        const orderA = a.status ? SECTION_STATUS_ORDER[a.status] : 99
        const orderB = b.status ? SECTION_STATUS_ORDER[b.status] : 99
        if (orderA !== orderB) {
            return orderA - orderB
        }
        const startDiff = (a.start ?? 0) - (b.start ?? 0)
        if (startDiff !== 0) {
            return startDiff
        }
        const endDiff = (a.end ?? 0) - (b.end ?? 0)
        if (endDiff !== 0) {
            return endDiff
        }
        return (a.milestone?.created ?? 0) - (b.milestone?.created ?? 0)
    })

    let backlogOpen = 0
    let backlogClosed = 0
    for (const issue of backlogIssues) {
        if (issue.state === 'closed') {
            backlogClosed += 1
        } else {
            backlogOpen += 1
        }
    }
    const backlogTotal = backlogOpen + backlogClosed

    const backlogSection: PlanningMilestoneSection = {
        id: UNSCHEDULED_GROUP_ID,
        kind: 'backlog',
        label: 'Backlog (Unscheduled)',
        openCount: backlogOpen,
        closedCount: backlogClosed,
        totalCount: backlogTotal,
        progressPct: computeMilestoneProgress({ openIssueCount: backlogOpen, closedIssueCount: backlogClosed }),
        issues: backlogIssues
    }

    return [...milestoneSections, backlogSection]
}

export interface IssueMilestoneMoveTarget {
    targetGroupId: string
    targetMilestoneId: string | null
    targetLabel: string
}

/**
 * Mirrors Firestore update rules: only admins, managers, or engineers may reassign issues.
 */
export function canUserMoveIssues(
    contextUser?: UserRead | null,
    members?: readonly MemberRead[]
): boolean {
    if (!contextUser || !members) {
        return false
    }
    if (contextUser.admin) {
        return true
    }
    return members.some(
        member => !member.deleted &&
            member.userId === contextUser.userId &&
            (member.role === 'manager' || member.role === 'engineer')
    )
}

export function resolveIssueGroupId(
    issue: IssueRead,
    activeMilestoneIds: ReadonlySet<string>
): string {
    if (issue.milestoneId && activeMilestoneIds.has(issue.milestoneId)) {
        return issue.milestoneId
    }
    return UNSCHEDULED_GROUP_ID
}

export function resolveMilestoneMoveTarget(
    issue: IssueRead,
    targetGroupId: string,
    milestones: readonly MilestoneRead[]
): IssueMilestoneMoveTarget | null {
    const activeMilestones = milestones.filter(milestone => !milestone.deleted)
    const activeMilestoneIds = new Set(activeMilestones.map(milestone => milestone.milestoneId))
    const currentGroupId = resolveIssueGroupId(issue, activeMilestoneIds)
    if (currentGroupId === targetGroupId) {
        return null
    }
    if (targetGroupId === UNSCHEDULED_GROUP_ID) {
        return {
            targetGroupId,
            targetMilestoneId: null,
            targetLabel: 'Backlog (Unscheduled)'
        }
    }
    const targetMilestone = activeMilestones.find(milestone => milestone.milestoneId === targetGroupId)
    if (!targetMilestone) {
        return null
    }
    return {
        targetGroupId,
        targetMilestoneId: targetMilestone.milestoneId,
        targetLabel: targetMilestone.label
    }
}

export function applyOptimisticIssueMilestones(
    issues: readonly IssueRead[] | undefined,
    overrides: Readonly<Record<string, string | null>>
): IssueRead[] | undefined {
    if (!issues) {
        return undefined
    }
    if (Object.keys(overrides).length === 0) {
        return issues as IssueRead[]
    }
    return issues.map(issue => (
        Object.prototype.hasOwnProperty.call(overrides, issue.issueId)
            ? { ...issue, milestoneId: overrides[issue.issueId] as string }
            : issue
    ))
}

export function buildIssueDropFeedbackLabel(
    issue: IssueRead,
    targetGroupId: string,
    milestones: readonly MilestoneRead[]
): string {
    if (targetGroupId === UNSCHEDULED_GROUP_ID) {
        return `Move #${issue.number} to Backlog (Unscheduled)`
    }
    const targetMilestone = milestones.find(milestone => !milestone.deleted && milestone.milestoneId === targetGroupId)
    return targetMilestone
        ? `Move #${issue.number} to ${targetMilestone.label}`
        : `Move #${issue.number} here`
}

export function buildIssueMilestoneUpdatePayload(
    issue: IssueRead,
    targetMilestoneId: string | null
): IssueUpdate {
    return {
        label: issue.label,
        assignedUserIds: issue.assignedUserIds || [],
        milestoneId: targetMilestoneId as string
    }
}

export function resolveBurndownMilestone(
    scope: PlanningScope,
    milestones: readonly MilestoneRead[],
    issues: readonly IssueRead[] = [],
    now: number = Date.now()
): MilestoneRead | undefined {
    const activeMilestones = milestones.filter(milestone => !milestone.deleted)
    if (isMilestoneScope(scope)) {
        const selected = activeMilestones.find(milestone => milestone.milestoneId === scope)
        if (selected) {
            return selected
        }
    }
    return selectActiveMilestone(
        activeMilestones,
        issues.filter(issue => !issue.deleted),
        now
    )
}
