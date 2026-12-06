import { CommentRead, IssueRead, MemberRead, MemberRole, MilestoneRead, UserRead } from 'productboard-common'

import { formatDate, formatMonth } from './time'

export const DAY_MS = 24 * 60 * 60 * 1000
export const DUE_SOON_DAYS = 7
export const DUE_SOON_MS = DUE_SOON_DAYS * DAY_MS

export type MilestoneRoadmapStatus = 'active' | 'upcoming' | 'overdue' | 'completed'
export type MilestoneRoadmapFilter = 'all' | 'active' | 'completed'

export interface MilestoneIssueCounts {
    open: number
    closed: number
}

export interface MilestoneRoadmapEntry {
    milestone: MilestoneRead
    milestoneId: string
    label: string
    start: number
    end: number
    openCount: number
    closedCount: number
    totalCount: number
    progressPct: number
    status: MilestoneRoadmapStatus
    isOverdue: boolean
    daysRemaining: number
    startPct: number
    widthPct: number
}

export interface MilestoneRoadmapSummary {
    totalMilestones: number
    activeMilestones: number
    completedMilestones: number
    overdueMilestones: number
    upcomingMilestones: number
    totalIssues: number
    openIssues: number
    closedIssues: number
    overallProgressPct: number
    nextDeadlineEnd?: number
}

export interface MilestoneRoadmapTick {
    time: number
    label: string
    pct: number
}

export interface MilestoneRoadmapModel {
    entries: MilestoneRoadmapEntry[]
    summary: MilestoneRoadmapSummary
    domainStart: number
    domainEnd: number
    nowPct: number | null
    ticks: MilestoneRoadmapTick[]
}

export type IssuesOverviewScope = 'all' | 'active' | 'unscheduled' | string
export type DeadlineBucketKey = 'overdue' | 'due_soon' | 'later' | 'no_deadline'

export interface DeadlineBucketEntry {
    key: DeadlineBucketKey
    label: string
    open: number
    closed: number
    closedLate: number
    total: number
}

export interface AssigneeWorkloadEntry {
    userId: string
    label: string
    role?: MemberRole
    open: number
    closed: number
    total: number
}

export interface LateIssueEntry {
    issue: IssueRead
    issueId: string
    number: number
    label: string
    state: 'open' | 'closed'
    milestoneId?: string
    milestoneLabel: string
    deadline: number
    kind: 'open_overdue' | 'closed_late'
    lateDays: number
    assignedCount: number
}

export interface ActiveMilestoneSummary {
    milestone?: MilestoneRead
    totalCount: number
    openCount: number
    closedCount: number
    progressPct: number
    isPastDue: boolean
    daysDelta: number
    lateOpenCount: number
    lateClosedCount: number
    lateIssues: LateIssueEntry[]
}

export interface IssuesOverviewModel {
    activeMilestone?: MilestoneRead
    scopedMilestone?: MilestoneRead
    scopeLabel: string
    totalIssues: number
    openCount: number
    closedCount: number
    completionPct: number
    assignedCount: number
    unassignedCount: number
    matrix: {
        openAssigned: number
        openUnassigned: number
        closedAssigned: number
        closedUnassigned: number
    }
    deadlineBuckets: DeadlineBucketEntry[]
    assigneeWorkload: AssigneeWorkloadEntry[]
    activeMilestoneSummary: ActiveMilestoneSummary
    scopedLateIssues: LateIssueEntry[]
}

export type MembersCircleMetric = 'all' | 'open'

export interface MemberRoleVisual {
    role: MemberRole
    label: string
    shortLabel: string
    stroke: string
    fillTint: string
    badgeBg: string
    badgeText: string
    ringStyle: 'double' | 'solid' | 'dashed'
    dashArray?: string
}

export interface MembersCircleNode {
    member: MemberRead
    memberId: string
    userId: string
    name: string
    shortName: string
    role: MemberRole
    roleVisual: MemberRoleVisual
    assignedTotal: number
    assignedOpen: number
    assignedClosed: number
    metricCount: number
    radius: number
    x: number
    y: number
    angle: number
    labelSide: 'top' | 'bottom'
    pictureId?: string
}

export interface MembersCircleModel {
    nodes: MembersCircleNode[]
    width: number
    height: number
    cx: number
    cy: number
    orbitRadius: number
    summary: {
        totalMembers: number
        visibleMembers: number
        roleCounts: Record<MemberRole, number>
        totalAssignedIssues: number
        openAssignedIssues: number
        unassignedOpenIssues: number
        maxMetricCount: number
    }
}

export const ROLE_VISUALS: Record<MemberRole, MemberRoleVisual> = {
    manager: {
        role: 'manager',
        label: 'Manager',
        shortLabel: 'MGR',
        stroke: 'var(--accent-danger)',
        fillTint: 'var(--accent-danger-bg)',
        badgeBg: 'var(--accent-danger)',
        badgeText: 'var(--ink-on-accent)',
        ringStyle: 'double'
    },
    engineer: {
        role: 'engineer',
        label: 'Engineer',
        shortLabel: 'ENG',
        stroke: 'var(--accent-primary)',
        fillTint: 'var(--accent-primary-tint)',
        badgeBg: 'var(--accent-primary)',
        badgeText: 'var(--ink-on-accent)',
        ringStyle: 'solid'
    },
    customer: {
        role: 'customer',
        label: 'Customer',
        shortLabel: 'CUST',
        stroke: 'var(--accent-focus)',
        fillTint: 'var(--accent-info-bg)',
        badgeBg: 'var(--accent-focus)',
        badgeText: 'var(--ink-on-accent)',
        ringStyle: 'dashed',
        dashArray: '6 3'
    }
}

const ROLE_SORT_ORDER: Record<MemberRole, number> = {
    manager: 0,
    engineer: 1,
    customer: 2
}

export function resolveMilestoneIssueCounts(
    milestones: MilestoneRead[],
    issues?: IssueRead[]
): Map<string, MilestoneIssueCounts> {
    const activeIssues = (issues || []).filter(issue => !issue.deleted)
    const countedByMilestone = new Map<string, MilestoneIssueCounts>()
    for (const issue of activeIssues) {
        if (!issue.milestoneId) {
            continue
        }
        const entry = countedByMilestone.get(issue.milestoneId) || { open: 0, closed: 0 }
        if (issue.state === 'closed') {
            entry.closed += 1
        } else {
            entry.open += 1
        }
        countedByMilestone.set(issue.milestoneId, entry)
    }

    const result = new Map<string, MilestoneIssueCounts>()
    const hasLoadedIssues = issues !== undefined && activeIssues.length > 0

    for (const milestone of milestones) {
        if (milestone.deleted) {
            continue
        }
        const counted = countedByMilestone.get(milestone.milestoneId)
        const fallbackOpen = Math.max(0, milestone.openIssueCount ?? 0)
        const fallbackClosed = Math.max(0, milestone.closedIssueCount ?? 0)

        if (counted) {
            result.set(milestone.milestoneId, counted)
        } else if (!hasLoadedIssues && (fallbackOpen > 0 || fallbackClosed > 0)) {
            result.set(milestone.milestoneId, { open: fallbackOpen, closed: fallbackClosed })
        } else {
            result.set(milestone.milestoneId, { open: 0, closed: 0 })
        }
    }

    return result
}

export function classifyMilestoneStatus(
    start: number,
    end: number,
    openCount: number,
    closedCount: number,
    now: number
): MilestoneRoadmapStatus {
    const safeStart = Math.min(start, end)
    const safeEnd = Math.max(start, end)
    const total = openCount + closedCount

    if ((total > 0 && openCount === 0) || (total === 0 && now > safeEnd)) {
        return 'completed'
    }
    if (now > safeEnd && openCount > 0) {
        return 'overdue'
    }
    if (now < safeStart) {
        return 'upcoming'
    }
    return 'active'
}

export function computeMilestoneRoadmapData(
    milestones: MilestoneRead[],
    issues?: IssueRead[],
    filter: MilestoneRoadmapFilter = 'all',
    now: number = Date.now()
): MilestoneRoadmapModel {
    const activeMilestones = milestones
        .filter(milestone => !milestone.deleted)
        .slice()
        .sort((a, b) => a.start - b.start || a.end - b.end || a.created - b.created)

    const countsMap = resolveMilestoneIssueCounts(activeMilestones, issues)

    const allEntries = activeMilestones.map(milestone => {
        const start = Math.min(milestone.start, milestone.end)
        const end = Math.max(milestone.start, milestone.end)
        const counts = countsMap.get(milestone.milestoneId) || { open: 0, closed: 0 }
        const totalCount = counts.open + counts.closed
        const progressPct = totalCount > 0 ? Math.round((counts.closed / totalCount) * 100) : 0
        const status = classifyMilestoneStatus(start, end, counts.open, counts.closed, now)
        const daysRemaining = Math.ceil((end - now) / DAY_MS)
        return {
            milestone,
            milestoneId: milestone.milestoneId,
            label: milestone.label,
            start,
            end,
            openCount: counts.open,
            closedCount: counts.closed,
            totalCount,
            progressPct,
            status,
            isOverdue: status === 'overdue',
            daysRemaining,
            startPct: 0,
            widthPct: 100
        }
    })

    const filteredEntries = allEntries.filter(entry => {
        if (filter === 'active') {
            return entry.status !== 'completed'
        }
        if (filter === 'completed') {
            return entry.status === 'completed'
        }
        return true
    })

    const domainSource = filteredEntries.length > 0 ? filteredEntries : allEntries

    let domainStart = now
    let domainEnd = now + DAY_MS
    if (domainSource.length > 0) {
        const minStart = Math.min(...domainSource.map(entry => entry.start))
        const maxEnd = Math.max(...domainSource.map(entry => entry.end))
        const rawSpan = Math.max(DAY_MS, maxEnd - minStart)
        const pad = Math.max(DAY_MS * 0.5, rawSpan * 0.06)
        domainStart = minStart - pad
        domainEnd = maxEnd + pad
    }
    const domainSpan = Math.max(1, domainEnd - domainStart)

    const entries: MilestoneRoadmapEntry[] = filteredEntries.map(entry => {
        const rawStartPct = ((entry.start - domainStart) / domainSpan) * 100
        const rawEndPct = ((entry.end - domainStart) / domainSpan) * 100
        const startPct = Math.max(0, Math.min(98, rawStartPct))
        const widthPct = Math.max(2, Math.min(100 - startPct, rawEndPct - startPct))
        return {
            ...entry,
            startPct: Number(startPct.toFixed(2)),
            widthPct: Number(widthPct.toFixed(2))
        }
    })

    const nowPctRaw = ((now - domainStart) / domainSpan) * 100
    const nowPct = nowPctRaw >= 0 && nowPctRaw <= 100 ? Number(nowPctRaw.toFixed(2)) : null

    const ticks: MilestoneRoadmapTick[] = []
    if (domainSource.length > 0) {
        const tickCount = 5
        const useMonthFormat = domainSpan > 90 * DAY_MS
        for (let i = 0; i < tickCount; i++) {
            const ratio = i / (tickCount - 1)
            const time = domainStart + domainSpan * ratio
            const date = new Date(time)
            ticks.push({
                time,
                label: useMonthFormat ? formatMonth(date) : formatDate(date),
                pct: Number((ratio * 100).toFixed(2))
            })
        }
    }

    let totalIssues = 0
    let openIssues = 0
    let closedIssues = 0
    let activeCount = 0
    let completedCount = 0
    let overdueCount = 0
    let upcomingCount = 0
    let nextDeadlineEnd: number | undefined

    for (const entry of allEntries) {
        totalIssues += entry.totalCount
        openIssues += entry.openCount
        closedIssues += entry.closedCount
        if (entry.status === 'active') {
            activeCount += 1
        } else if (entry.status === 'completed') {
            completedCount += 1
        } else if (entry.status === 'overdue') {
            overdueCount += 1
        } else if (entry.status === 'upcoming') {
            upcomingCount += 1
        }
        if (entry.status !== 'completed' && entry.end >= now) {
            if (nextDeadlineEnd === undefined || entry.end < nextDeadlineEnd) {
                nextDeadlineEnd = entry.end
            }
        }
    }

    const overallProgressPct = totalIssues > 0 ? Math.round((closedIssues / totalIssues) * 100) : 0

    return {
        entries,
        summary: {
            totalMilestones: allEntries.length,
            activeMilestones: activeCount,
            completedMilestones: completedCount,
            overdueMilestones: overdueCount,
            upcomingMilestones: upcomingCount,
            totalIssues,
            openIssues,
            closedIssues,
            overallProgressPct,
            nextDeadlineEnd
        },
        domainStart,
        domainEnd,
        nowPct,
        ticks
    }
}

export function resolveIssueClosedAt(
    issue: IssueRead,
    comments?: Record<string, CommentRead[]>
): number | undefined {
    if (issue.state !== 'closed') {
        return undefined
    }
    const issueComments = comments?.[issue.issueId]
    if (issueComments && issueComments.length > 0) {
        const sorted = issueComments
            .filter(comment => !comment.deleted)
            .slice()
            .sort((a, b) => a.created - b.created)
        let closedAt: number | undefined
        for (const comment of sorted) {
            if (comment.action === 'close') {
                closedAt = comment.created
            } else if (comment.action === 'reopen') {
                closedAt = undefined
            }
        }
        if (closedAt !== undefined) {
            return closedAt
        }
    }
    return issue.updated || issue.created
}

export function selectActiveMilestone(
    milestones: MilestoneRead[],
    issues: IssueRead[],
    now: number = Date.now()
): MilestoneRead | undefined {
    const activeMilestones = milestones.filter(milestone => !milestone.deleted)
    if (activeMilestones.length === 0) {
        return undefined
    }
    const countsMap = resolveMilestoneIssueCounts(activeMilestones, issues)

    const running = activeMilestones.filter(m => Math.min(m.start, m.end) <= now && now <= Math.max(m.start, m.end))
    if (running.length > 0) {
        return running.slice().sort((a, b) => {
            const aOpen = (countsMap.get(a.milestoneId)?.open || 0) > 0 ? 0 : 1
            const bOpen = (countsMap.get(b.milestoneId)?.open || 0) > 0 ? 0 : 1
            if (aOpen !== bOpen) {
                return aOpen - bOpen
            }
            return Math.max(a.start, a.end) - Math.max(b.start, b.end) || a.created - b.created
        })[0]
    }

    const upcoming = activeMilestones.filter(m => Math.max(m.start, m.end) >= now)
    if (upcoming.length > 0) {
        return upcoming.slice().sort((a, b) => {
            const aOpen = (countsMap.get(a.milestoneId)?.open || 0) > 0 ? 0 : 1
            const bOpen = (countsMap.get(b.milestoneId)?.open || 0) > 0 ? 0 : 1
            if (aOpen !== bOpen) {
                return aOpen - bOpen
            }
            return Math.max(a.start, a.end) - Math.max(b.start, b.end) || a.created - b.created
        })[0]
    }

    const withOpen = activeMilestones.filter(m => (countsMap.get(m.milestoneId)?.open || 0) > 0)
    const pool = withOpen.length > 0 ? withOpen : activeMilestones
    return pool.slice().sort((a, b) => Math.max(b.start, b.end) - Math.max(a.start, a.end) || b.created - a.created)[0]
}

function buildLateIssuesForSet(
    issues: IssueRead[],
    milestoneById: Map<string, MilestoneRead>,
    comments: Record<string, CommentRead[]> | undefined,
    now: number
): LateIssueEntry[] {
    const late: LateIssueEntry[] = []
    for (const issue of issues) {
        const milestone = issue.milestoneId ? milestoneById.get(issue.milestoneId) : undefined
        if (!milestone) {
            continue
        }
        const deadline = Math.max(milestone.start, milestone.end)
        if (issue.state === 'open' && now > deadline) {
            late.push({
                issue,
                issueId: issue.issueId,
                number: issue.number,
                label: issue.label,
                state: issue.state,
                milestoneId: milestone.milestoneId,
                milestoneLabel: milestone.label,
                deadline,
                kind: 'open_overdue',
                lateDays: Math.max(1, Math.ceil((now - deadline) / DAY_MS)),
                assignedCount: issue.assignedUserIds.length
            })
        } else if (issue.state === 'closed') {
            const closedAt = resolveIssueClosedAt(issue, comments)
            if (closedAt !== undefined && closedAt > deadline) {
                late.push({
                    issue,
                    issueId: issue.issueId,
                    number: issue.number,
                    label: issue.label,
                    state: issue.state,
                    milestoneId: milestone.milestoneId,
                    milestoneLabel: milestone.label,
                    deadline,
                    kind: 'closed_late',
                    lateDays: Math.max(1, Math.ceil((closedAt - deadline) / DAY_MS)),
                    assignedCount: issue.assignedUserIds.length
                })
            }
        }
    }

    return late.sort((a, b) => {
        if (a.kind !== b.kind) {
            return a.kind === 'open_overdue' ? -1 : 1
        }
        return b.lateDays - a.lateDays || a.number - b.number
    })
}

export function computeIssuesOverviewData(params: {
    issues: IssueRead[]
    milestones: MilestoneRead[]
    members: MemberRead[]
    comments?: Record<string, CommentRead[]>
    usersById?: Record<string, UserRead | undefined>
    scope?: IssuesOverviewScope
    now?: number
}): IssuesOverviewModel {
    const {
        issues,
        milestones,
        members,
        comments,
        usersById = {},
        scope = 'all',
        now = Date.now()
    } = params

    const activeIssues = issues.filter(issue => !issue.deleted)
    const activeMilestones = milestones.filter(milestone => !milestone.deleted)
    const activeMembers = members.filter(member => !member.deleted)

    const milestoneById = new Map<string, MilestoneRead>()
    for (const milestone of activeMilestones) {
        milestoneById.set(milestone.milestoneId, milestone)
    }

    const memberRoleByUserId = new Map<string, MemberRole>()
    for (const member of activeMembers) {
        memberRoleByUserId.set(member.userId, member.role)
    }

    const activeMilestone = selectActiveMilestone(activeMilestones, activeIssues, now)

    let scopedMilestone: MilestoneRead | undefined
    let scopeLabel = 'All issues'
    let scopedIssues = activeIssues

    if (scope === 'active') {
        scopedMilestone = activeMilestone
        if (activeMilestone) {
            scopeLabel = `Active: ${activeMilestone.label}`
            scopedIssues = activeIssues.filter(issue => issue.milestoneId === activeMilestone.milestoneId)
        } else {
            scopeLabel = 'Active milestone'
            scopedIssues = []
        }
    } else if (scope === 'unscheduled') {
        scopeLabel = 'Unscheduled'
        scopedIssues = activeIssues.filter(issue => !issue.milestoneId || !milestoneById.has(issue.milestoneId))
    } else if (scope !== 'all') {
        const target = milestoneById.get(scope)
        scopedMilestone = target
        scopeLabel = target ? target.label : 'Selected milestone'
        scopedIssues = target ? activeIssues.filter(issue => issue.milestoneId === target.milestoneId) : []
    }

    let openCount = 0
    let closedCount = 0
    let assignedCount = 0
    let unassignedCount = 0
    let openAssigned = 0
    let openUnassigned = 0
    let closedAssigned = 0
    let closedUnassigned = 0

    const bucketMap: Record<DeadlineBucketKey, DeadlineBucketEntry> = {
        overdue: { key: 'overdue', label: 'Past due', open: 0, closed: 0, closedLate: 0, total: 0 },
        due_soon: { key: 'due_soon', label: `Due <= ${DUE_SOON_DAYS}d`, open: 0, closed: 0, closedLate: 0, total: 0 },
        later: { key: 'later', label: `Later (> ${DUE_SOON_DAYS}d)`, open: 0, closed: 0, closedLate: 0, total: 0 },
        no_deadline: { key: 'no_deadline', label: 'No deadline', open: 0, closed: 0, closedLate: 0, total: 0 }
    }

    const workloadMap = new Map<string, { open: number; closed: number }>()
    for (const member of activeMembers) {
        workloadMap.set(member.userId, { open: 0, closed: 0 })
    }

    for (const issue of scopedIssues) {
        const isClosed = issue.state === 'closed'
        const isAssigned = issue.assignedUserIds.length > 0

        if (isClosed) {
            closedCount += 1
        } else {
            openCount += 1
        }

        if (isAssigned) {
            assignedCount += 1
            if (isClosed) {
                closedAssigned += 1
            } else {
                openAssigned += 1
            }
        } else {
            unassignedCount += 1
            if (isClosed) {
                closedUnassigned += 1
            } else {
                openUnassigned += 1
            }
        }

        for (const userId of issue.assignedUserIds) {
            const entry = workloadMap.get(userId) || { open: 0, closed: 0 }
            if (isClosed) {
                entry.closed += 1
            } else {
                entry.open += 1
            }
            workloadMap.set(userId, entry)
        }

        const milestone = issue.milestoneId ? milestoneById.get(issue.milestoneId) : undefined
        let bucketKey: DeadlineBucketKey = 'no_deadline'
        let closedLate = false
        if (milestone) {
            const deadline = Math.max(milestone.start, milestone.end)
            if (deadline < now) {
                bucketKey = 'overdue'
            } else if (deadline <= now + DUE_SOON_MS) {
                bucketKey = 'due_soon'
            } else {
                bucketKey = 'later'
            }
            if (isClosed) {
                const closedAt = resolveIssueClosedAt(issue, comments)
                closedLate = closedAt !== undefined && closedAt > deadline
            }
        }

        const bucket = bucketMap[bucketKey]
        bucket.total += 1
        if (isClosed) {
            bucket.closed += 1
            if (closedLate) {
                bucket.closedLate += 1
            }
        } else {
            bucket.open += 1
        }
    }

    const assigneeWorkload: AssigneeWorkloadEntry[] = Array.from(workloadMap.entries())
        .map(([userId, counts]) => {
            const user = usersById[userId]
            return {
                userId,
                label: (user && user.name) || `${userId.slice(0, 8)}`,
                role: memberRoleByUserId.get(userId),
                open: counts.open,
                closed: counts.closed,
                total: counts.open + counts.closed
            }
        })
        .filter(entry => entry.total > 0)
        .sort((a, b) => b.open - a.open || b.total - a.total || a.label.localeCompare(b.label))

    const activeMilestoneIssues = activeMilestone
        ? activeIssues.filter(issue => issue.milestoneId === activeMilestone.milestoneId)
        : []
    const activeOpenCount = activeMilestoneIssues.filter(i => i.state === 'open').length
    const activeClosedCount = activeMilestoneIssues.filter(i => i.state === 'closed').length
    const activeTotalCount = activeMilestoneIssues.length
    const activeDeadline = activeMilestone ? Math.max(activeMilestone.start, activeMilestone.end) : now
    const activeLateIssues = activeMilestone
        ? buildLateIssuesForSet(activeMilestoneIssues, milestoneById, comments, now)
        : []

    const activeMilestoneSummary: ActiveMilestoneSummary = {
        milestone: activeMilestone,
        totalCount: activeTotalCount,
        openCount: activeOpenCount,
        closedCount: activeClosedCount,
        progressPct: activeTotalCount > 0 ? Math.round((activeClosedCount / activeTotalCount) * 100) : 0,
        isPastDue: Boolean(activeMilestone && now > activeDeadline),
        daysDelta: activeMilestone ? Math.ceil((activeDeadline - now) / DAY_MS) : 0,
        lateOpenCount: activeLateIssues.filter(item => item.kind === 'open_overdue').length,
        lateClosedCount: activeLateIssues.filter(item => item.kind === 'closed_late').length,
        lateIssues: activeLateIssues
    }

    const scopedLateIssues = buildLateIssuesForSet(scopedIssues, milestoneById, comments, now)
    const totalIssues = scopedIssues.length
    const completionPct = totalIssues > 0 ? Math.round((closedCount / totalIssues) * 100) : 0

    return {
        activeMilestone,
        scopedMilestone,
        scopeLabel,
        totalIssues,
        openCount,
        closedCount,
        completionPct,
        assignedCount,
        unassignedCount,
        matrix: {
            openAssigned,
            openUnassigned,
            closedAssigned,
            closedUnassigned
        },
        deadlineBuckets: [
            bucketMap.overdue,
            bucketMap.due_soon,
            bucketMap.later,
            bucketMap.no_deadline
        ],
        assigneeWorkload,
        activeMilestoneSummary,
        scopedLateIssues
    }
}

export function truncateMemberLabel(name: string, maxLen = 14): string {
    const trimmed = name.trim()
    if (trimmed.length <= maxLen) {
        return trimmed
    }
    return `${trimmed.slice(0, maxLen - 1)}…`
}

export function computeMembersCircleData(params: {
    members: MemberRead[]
    issues: IssueRead[]
    usersById?: Record<string, UserRead | undefined>
    metric?: MembersCircleMetric
    roleFilter?: 'all' | MemberRole
    width?: number
    height?: number
}): MembersCircleModel {
    const {
        members,
        issues,
        usersById = {},
        metric = 'all',
        roleFilter = 'all',
        width = 640,
        height = 480
    } = params

    const activeMembers = members.filter(member => !member.deleted)
    const activeIssues = issues.filter(issue => !issue.deleted)

    const issueCountsByUser = new Map<string, { open: number; closed: number }>()
    let unassignedOpenIssues = 0

    for (const issue of activeIssues) {
        if (issue.assignedUserIds.length === 0) {
            if (issue.state === 'open') {
                unassignedOpenIssues += 1
            }
            continue
        }
        for (const userId of issue.assignedUserIds) {
            const current = issueCountsByUser.get(userId) || { open: 0, closed: 0 }
            if (issue.state === 'closed') {
                current.closed += 1
            } else {
                current.open += 1
            }
            issueCountsByUser.set(userId, current)
        }
    }

    const roleCounts: Record<MemberRole, number> = {
        manager: 0,
        engineer: 0,
        customer: 0
    }
    for (const member of activeMembers) {
        roleCounts[member.role] += 1
    }

    const filteredMembers = activeMembers
        .filter(member => roleFilter === 'all' || member.role === roleFilter)
        .map(member => {
            const counts = issueCountsByUser.get(member.userId) || { open: 0, closed: 0 }
            const assignedTotal = counts.open + counts.closed
            const metricCount = metric === 'open' ? counts.open : assignedTotal
            const user = usersById[member.userId]
            const name = (user && user.name) ? user.name : `Member ${member.userId.slice(0, 6)}`
            return {
                member,
                memberId: member.memberId,
                userId: member.userId,
                name,
                shortName: truncateMemberLabel(name),
                role: member.role,
                roleVisual: ROLE_VISUALS[member.role],
                assignedTotal,
                assignedOpen: counts.open,
                assignedClosed: counts.closed,
                metricCount,
                pictureId: user?.pictureId || undefined
            }
        })
        .sort((a, b) => {
            const roleDiff = ROLE_SORT_ORDER[a.role] - ROLE_SORT_ORDER[b.role]
            if (roleDiff !== 0) {
                return roleDiff
            }
            if (b.metricCount !== a.metricCount) {
                return b.metricCount - a.metricCount
            }
            return a.name.localeCompare(b.name)
        })

    const maxMetricCount = filteredMembers.reduce((max, item) => Math.max(max, item.metricCount), 0)
    const count = filteredMembers.length
    const cx = width / 2
    const cy = height / 2

    let baseMinR = count > 10 ? 18 : 24
    let baseMaxR = count > 10 ? 34 : 46
    let neutralR = count > 10 ? 22 : 30

    let orbitRadius = 0
    if (count >= 2) {
        const maxOrbit = Math.max(60, Math.min(width / 2 - baseMaxR - 54, height / 2 - baseMaxR - 52))
        const minChordOrbit = (baseMaxR * 2 + 18) / (2 * Math.sin(Math.PI / count))
        if (minChordOrbit > maxOrbit) {
            const shrink = Math.max(0.55, maxOrbit / minChordOrbit)
            baseMinR = Math.round(baseMinR * shrink)
            baseMaxR = Math.round(baseMaxR * shrink)
            neutralR = Math.round(neutralR * shrink)
            orbitRadius = maxOrbit
        } else {
            orbitRadius = Math.max(Math.min(maxOrbit, Math.max(125, minChordOrbit)), 105)
        }
    }

    const nodes: MembersCircleNode[] = filteredMembers.map((item, index) => {
        const radius = maxMetricCount > 0
            ? Number((baseMinR + (baseMaxR - baseMinR) * Math.sqrt(item.metricCount / maxMetricCount)).toFixed(1))
            : neutralR

        if (count === 1) {
            return {
                ...item,
                radius: maxMetricCount > 0 ? Math.max(radius, 42) : 38,
                x: Number(cx.toFixed(1)),
                y: Number((cy - 18).toFixed(1)),
                angle: -Math.PI / 2,
                labelSide: 'bottom'
            }
        }

        const angle = -Math.PI / 2 + (2 * Math.PI * index) / count
        const x = Number((cx + orbitRadius * Math.cos(angle)).toFixed(1))
        const y = Number((cy + orbitRadius * Math.sin(angle)).toFixed(1))
        const labelSide: 'top' | 'bottom' = Math.sin(angle) < -0.55 ? 'top' : 'bottom'

        return {
            ...item,
            radius,
            x,
            y,
            angle,
            labelSide
        }
    })

    const totalAssignedIssues = filteredMembers.reduce((sum, item) => sum + item.assignedTotal, 0)
    const openAssignedIssues = filteredMembers.reduce((sum, item) => sum + item.assignedOpen, 0)

    return {
        nodes,
        width,
        height,
        cx,
        cy,
        orbitRadius: Number(orbitRadius.toFixed(1)),
        summary: {
            totalMembers: activeMembers.length,
            visibleMembers: filteredMembers.length,
            roleCounts,
            totalAssignedIssues,
            openAssignedIssues,
            unassignedOpenIssues,
            maxMetricCount
        }
    }
}
