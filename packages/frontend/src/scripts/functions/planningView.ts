import { IssueRead, MilestoneRead } from 'productboard-common'

import { classifyMilestoneStatus, MilestoneRoadmapStatus, selectActiveMilestone } from './overviewCharts'
import { computeMilestoneProgress } from './tableEngine'

export type PlanningScope = 'all' | 'unscheduled' | string
export type PlanningGroupMode = 'milestone' | 'flat'
export type PlanningStageMode = 'roadmap' | 'burndown' | 'workload'

export interface PlanningQueryState {
    scope: PlanningScope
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
    const rawScope = (params.get('scope') || '').trim()
    const scope: PlanningScope = rawScope || 'all'
    const rawGroup = (params.get('group') || '').trim()
    const group: PlanningGroupMode = rawGroup === 'flat' ? 'flat' : 'milestone'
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
    const current = resolvePlanningQueryFromSearch(currentSearch)
    const nextScope = patch.scope !== undefined ? (patch.scope.trim() || 'all') : current.scope

    if (patch.scope !== undefined) {
        if (nextScope === 'all') {
            params.delete('scope')
        } else {
            params.set('scope', nextScope)
        }
    }

    if (patch.group !== undefined) {
        if (patch.group === 'milestone') {
            params.delete('group')
        } else {
            params.set('group', 'flat')
        }
    }

    if (patch.stage !== undefined) {
        const defaultStage = getDefaultStageForScope(nextScope)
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
        id: 'unscheduled',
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
