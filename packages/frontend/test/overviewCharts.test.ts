import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as path from 'node:path'
import test from 'node:test'

import * as React from 'react'
import { Route, StaticRouter } from 'react-router-dom'

import * as ReactDOMServer from 'react-dom/server'

import { CacheAPI } from 'productboard-client'
import { CommentRead, IssueRead, MemberRead, MilestoneRead, ProductRead, UserRead } from 'productboard-common'

import { EditIcon, IssueIcon } from '../src/scripts/components/icons/EditorIcons'
import { isFullscreenWorkbenchPath } from '../src/scripts/components/layout/BorderLayout'
import { ProductMemberView } from '../src/scripts/components/views/ProductMember'
import { IssuesOverviewChart } from '../src/scripts/components/widgets/IssuesOverviewChart'
import { MembersCircleChart } from '../src/scripts/components/widgets/MembersCircleChart'
import { MilestoneRoadmapChart } from '../src/scripts/components/widgets/MilestoneRoadmapChart'
import { UserContext } from '../src/scripts/contexts/User'
import {
    classifyMilestoneStatus,
    computeIssuesOverviewData,
    computeMembersCircleData,
    computeMilestoneRoadmapData,
    DAY_MS,
    resolveIssueClosedAt,
    resolveMilestoneIssueCounts,
    ROLE_VISUALS,
    selectActiveMilestone
} from '../src/scripts/functions/overviewCharts'

const BASE_NOW = new Date('2026-06-15T12:00:00Z').getTime()

function makeMilestone(overrides: Partial<MilestoneRead> = {}): MilestoneRead {
    return {
        userId: 'user-mgr',
        productId: 'prod-1',
        milestoneId: 'ms-1',
        created: BASE_NOW - 30 * DAY_MS,
        updated: BASE_NOW - 10 * DAY_MS,
        deleted: 0,
        label: 'Sprint 1',
        start: BASE_NOW - 10 * DAY_MS,
        end: BASE_NOW + 10 * DAY_MS,
        openIssueCount: 0,
        closedIssueCount: 0,
        ...overrides
    }
}

function makeIssue(overrides: Partial<IssueRead> = {}): IssueRead {
    return {
        userId: 'user-mgr',
        productId: 'prod-1',
        issueId: 'iss-1',
        created: BASE_NOW - 9 * DAY_MS,
        updated: BASE_NOW - 2 * DAY_MS,
        deleted: 0,
        number: 1,
        label: 'Fix motor mount clearance',
        state: 'open',
        milestoneId: 'ms-1',
        assignedUserIds: [],
        commentCount: 0,
        attachmentCount: 0,
        partCount: 0,
        ...overrides
    }
}

function makeMember(overrides: Partial<MemberRead> = {}): MemberRead {
    return {
        productId: 'prod-1',
        memberId: 'mem-1',
        userId: 'user-1',
        role: 'engineer',
        created: BASE_NOW - 20 * DAY_MS,
        updated: BASE_NOW - 20 * DAY_MS,
        deleted: 0,
        ...overrides
    }
}

function makeUser(overrides: Partial<UserRead> = {}): UserRead {
    return {
        userId: 'user-1',
        pictureId: 'pic-1',
        created: BASE_NOW - 40 * DAY_MS,
        updated: BASE_NOW - 20 * DAY_MS,
        deleted: 0,
        email: 'user@example.com',
        name: 'Alice Builder',
        consent: true,
        emailNotification: false,
        ...overrides
    }
}

function makeComment(overrides: Partial<CommentRead> = {}): CommentRead {
    return {
        userId: 'user-1',
        productId: 'prod-1',
        issueId: 'iss-1',
        commentId: 'com-1',
        created: BASE_NOW - 1 * DAY_MS,
        updated: BASE_NOW - 1 * DAY_MS,
        deleted: 0,
        action: 'none',
        text: 'Status update',
        ...overrides
    }
}

function renderWithRouter(node: React.ReactElement): string {
    return ReactDOMServer.renderToStaticMarkup(
        React.createElement(StaticRouter, { location: '/products/prod-1/issues' }, node)
    )
}

function resolveFrontendSrcFile(...segments: string[]): string {
    const candidates = [
        path.resolve(__dirname, '..', '..', '..', 'src', ...segments),
        path.resolve(__dirname, '..', 'src', ...segments)
    ]
    for (const candidate of candidates) {
        if (fs.existsSync(candidate)) {
            return fs.readFileSync(candidate, 'utf8')
        }
    }
    throw new Error(`Could not locate src/${segments.join('/')} from ${__dirname}`)
}

test('computeMilestoneRoadmapData: classifies statuses, resolves counts, computes timeline & filters entries', () => {
    const completedMs = makeMilestone({
        milestoneId: 'ms-done',
        label: 'Prototype Alpha',
        start: BASE_NOW - 40 * DAY_MS,
        end: BASE_NOW - 20 * DAY_MS,
        openIssueCount: 99,
        closedIssueCount: 1
    })
    const overdueMs = makeMilestone({
        milestoneId: 'ms-late',
        label: 'Safety Review',
        start: BASE_NOW - 25 * DAY_MS,
        end: BASE_NOW - 3 * DAY_MS
    })
    const activeMs = makeMilestone({
        milestoneId: 'ms-active',
        label: 'Flight Test',
        start: BASE_NOW - 5 * DAY_MS,
        end: BASE_NOW + 5 * DAY_MS
    })
    const upcomingMs = makeMilestone({
        milestoneId: 'ms-next',
        label: 'Release 1.0',
        // Deliberately reversed start/end to verify normalization
        start: BASE_NOW + 30 * DAY_MS,
        end: BASE_NOW + 12 * DAY_MS
    })
    const deletedMs = makeMilestone({
        milestoneId: 'ms-deleted',
        label: 'Obsolete',
        deleted: BASE_NOW - 1 * DAY_MS
    })

    // Before issues load, resolveMilestoneIssueCounts falls back to milestone summary counters
    const fallbackCounts = resolveMilestoneIssueCounts([completedMs, activeMs])
    assert.deepEqual(fallbackCounts.get('ms-done'), { open: 99, closed: 1 })

    const issues: IssueRead[] = [
        makeIssue({ issueId: 'i1', milestoneId: 'ms-done', state: 'closed' }),
        makeIssue({ issueId: 'i2', milestoneId: 'ms-done', state: 'closed' }),
        makeIssue({ issueId: 'i3', milestoneId: 'ms-late', state: 'open' }),
        makeIssue({ issueId: 'i4', milestoneId: 'ms-late', state: 'closed' }),
        makeIssue({ issueId: 'i5', milestoneId: 'ms-active', state: 'open' }),
        makeIssue({ issueId: 'i6', milestoneId: 'ms-next', state: 'open' }),
        makeIssue({ issueId: 'i7', milestoneId: 'ms-active', state: 'open', deleted: BASE_NOW })
    ]

    assert.equal(classifyMilestoneStatus(BASE_NOW - 20 * DAY_MS, BASE_NOW - 10 * DAY_MS, 0, 0, BASE_NOW), 'completed')
    assert.equal(classifyMilestoneStatus(BASE_NOW - 20 * DAY_MS, BASE_NOW - 10 * DAY_MS, 1, 2, BASE_NOW), 'overdue')
    assert.equal(classifyMilestoneStatus(BASE_NOW + 5 * DAY_MS, BASE_NOW + 10 * DAY_MS, 2, 0, BASE_NOW), 'upcoming')
    assert.equal(classifyMilestoneStatus(BASE_NOW - 5 * DAY_MS, BASE_NOW + 5 * DAY_MS, 1, 1, BASE_NOW), 'active')

    const allModel = computeMilestoneRoadmapData(
        [upcomingMs, deletedMs, completedMs, activeMs, overdueMs],
        issues,
        'all',
        BASE_NOW
    )

    assert.equal(allModel.summary.totalMilestones, 4)
    assert.equal(allModel.summary.completedMilestones, 1)
    assert.equal(allModel.summary.overdueMilestones, 1)
    assert.equal(allModel.summary.activeMilestones, 1)
    assert.equal(allModel.summary.upcomingMilestones, 1)
    assert.equal(allModel.summary.totalIssues, 6)
    assert.equal(allModel.summary.closedIssues, 3)
    assert.equal(allModel.summary.openIssues, 3)
    assert.equal(allModel.summary.overallProgressPct, 50)
    assert.equal(allModel.summary.nextDeadlineEnd, activeMs.end)

    assert.deepEqual(
        allModel.entries.map(e => [e.milestoneId, e.status, e.progressPct]),
        [
            ['ms-done', 'completed', 100],
            ['ms-late', 'overdue', 50],
            ['ms-active', 'active', 0],
            ['ms-next', 'upcoming', 0]
        ]
    )
    assert.ok(allModel.nowPct !== null && allModel.nowPct > 0 && allModel.nowPct < 100)
    assert.equal(allModel.ticks.length, 5)
    for (const entry of allModel.entries) {
        assert.ok(entry.start <= entry.end)
        assert.ok(entry.startPct >= 0 && entry.startPct <= 98)
        assert.ok(entry.widthPct >= 2 && entry.startPct + entry.widthPct <= 100.01)
    }

    const activeOnly = computeMilestoneRoadmapData(
        [completedMs, activeMs, overdueMs, upcomingMs],
        issues,
        'active',
        BASE_NOW
    )
    assert.deepEqual(activeOnly.entries.map(e => e.milestoneId), ['ms-late', 'ms-active', 'ms-next'])

    const completedOnly = computeMilestoneRoadmapData(
        [completedMs, activeMs, overdueMs, upcomingMs],
        issues,
        'completed',
        BASE_NOW
    )
    assert.deepEqual(completedOnly.entries.map(e => e.milestoneId), ['ms-done'])
})

test('computeIssuesOverviewData: calculates matrix, deadline buckets, active milestone & closed-late tracking', () => {
    const pastMs = makeMilestone({
        milestoneId: 'ms-past',
        label: 'Past Sprint',
        start: BASE_NOW - 20 * DAY_MS,
        end: BASE_NOW - 5 * DAY_MS
    })
    const activeMs = makeMilestone({
        milestoneId: 'ms-active',
        label: 'Active Sprint',
        start: BASE_NOW - 10 * DAY_MS,
        end: BASE_NOW + 4 * DAY_MS
    })
    const futureMs = makeMilestone({
        milestoneId: 'ms-future',
        label: 'Future Sprint',
        start: BASE_NOW + 12 * DAY_MS,
        end: BASE_NOW + 30 * DAY_MS
    })

    // selectActiveMilestone picks the currently running milestone with open issues first
    const chosenActive = selectActiveMilestone(
        [pastMs, futureMs, activeMs],
        [makeIssue({ issueId: 'iss-a', milestoneId: 'ms-active', state: 'open' })],
        BASE_NOW
    )
    assert.equal(chosenActive?.milestoneId, 'ms-active')

    // If no milestone is currently running, selectActiveMilestone picks the nearest past overdue or nearest upcoming
    const pastActive = makeMilestone({
        milestoneId: 'ms-just-past',
        label: 'Overdue Active',
        start: BASE_NOW - 12 * DAY_MS,
        end: BASE_NOW - 2 * DAY_MS
    })

    const issues: IssueRead[] = [
        // Past milestone: 1 open overdue, 1 closed late via comment history, 1 closed on time
        makeIssue({
            issueId: 'iss-1',
            number: 101,
            label: 'Resolve brake fade',
            state: 'open',
            milestoneId: 'ms-just-past',
            assignedUserIds: ['u-eng']
        }),
        makeIssue({
            issueId: 'iss-2',
            number: 102,
            label: 'Seal battery pack',
            state: 'closed',
            milestoneId: 'ms-just-past',
            assignedUserIds: ['u-mgr', 'u-eng'],
            updated: BASE_NOW - 1 * DAY_MS
        }),
        makeIssue({
            issueId: 'iss-3',
            number: 103,
            label: 'Early frame check',
            state: 'closed',
            milestoneId: 'ms-just-past',
            assignedUserIds: [],
            updated: BASE_NOW - 3 * DAY_MS
        }),
        // Due within 7d
        makeIssue({
            issueId: 'iss-4',
            number: 104,
            label: 'Tune PID loop',
            state: 'open',
            milestoneId: 'ms-active',
            assignedUserIds: []
        }),
        // Later (>7d)
        makeIssue({
            issueId: 'iss-5',
            number: 105,
            label: 'Packaging',
            state: 'open',
            milestoneId: 'ms-future',
            assignedUserIds: ['u-eng']
        }),
        // Unscheduled
        makeIssue({
            issueId: 'iss-6',
            number: 106,
            label: 'Backlog cleanup',
            state: 'closed',
            milestoneId: '',
            assignedUserIds: []
        })
    ]

    const comments: Record<string, CommentRead[]> = {
        'iss-2': [
            makeComment({ issueId: 'iss-2', commentId: 'c1', action: 'close', created: BASE_NOW - 4 * DAY_MS }),
            makeComment({ issueId: 'iss-2', commentId: 'c2', action: 'reopen', created: BASE_NOW - 3 * DAY_MS }),
            // Closed 1 day after ms-just-past.end (BASE_NOW - 2d -> closed at BASE_NOW - 1d)
            makeComment({ issueId: 'iss-2', commentId: 'c3', action: 'close', created: BASE_NOW - 1 * DAY_MS })
        ],
        'iss-3': [
            makeComment({ issueId: 'iss-3', commentId: 'c4', action: 'close', created: BASE_NOW - 4 * DAY_MS })
        ]
    }

    assert.equal(resolveIssueClosedAt(issues[1], comments), BASE_NOW - 1 * DAY_MS)
    assert.equal(resolveIssueClosedAt(issues[0], comments), undefined)

    const members: MemberRead[] = [
        makeMember({ memberId: 'm1', userId: 'u-mgr', role: 'manager' }),
        makeMember({ memberId: 'm2', userId: 'u-eng', role: 'engineer' })
    ]
    const usersById: Record<string, UserRead> = {
        'u-mgr': makeUser({ userId: 'u-mgr', name: 'Mina Lead' }),
        'u-eng': makeUser({ userId: 'u-eng', name: 'Evan Mech' })
    }

    const overview = computeIssuesOverviewData({
        issues,
        milestones: [pastActive, activeMs, futureMs],
        members,
        comments,
        usersById,
        scope: 'all',
        now: BASE_NOW
    })

    assert.equal(overview.totalIssues, 6)
    assert.equal(overview.openCount, 3)
    assert.equal(overview.closedCount, 3)
    assert.equal(overview.completionPct, 50)
    assert.equal(overview.assignedCount, 3)
    assert.equal(overview.unassignedCount, 3)
    assert.deepEqual(overview.matrix, {
        openAssigned: 2,
        openUnassigned: 1,
        closedAssigned: 1,
        closedUnassigned: 2
    })

    const bucketByKey = new Map(overview.deadlineBuckets.map(b => [b.key, b]))
    assert.deepEqual(bucketByKey.get('overdue'), { key: 'overdue', label: 'Past due', open: 1, closed: 2, closedLate: 1, total: 3 })
    assert.deepEqual(bucketByKey.get('due_soon'), { key: 'due_soon', label: 'Due <= 7d', open: 1, closed: 0, closedLate: 0, total: 1 })
    assert.deepEqual(bucketByKey.get('later'), { key: 'later', label: 'Later (> 7d)', open: 1, closed: 0, closedLate: 0, total: 1 })
    assert.deepEqual(bucketByKey.get('no_deadline'), { key: 'no_deadline', label: 'No deadline', open: 0, closed: 1, closedLate: 0, total: 1 })

    const scopedFuture = computeIssuesOverviewData({
        issues,
        milestones: [pastActive, activeMs, futureMs],
        members,
        comments,
        usersById,
        scope: 'ms-future',
        now: BASE_NOW
    })
    assert.equal(scopedFuture.scopedMilestone?.milestoneId, 'ms-future')
    assert.equal(scopedFuture.totalIssues, 1)
    assert.equal(scopedFuture.scopeLabel, 'Future Sprint')

    assert.deepEqual(overview.assigneeWorkload, [
        { userId: 'u-eng', label: 'Evan Mech', role: 'engineer', open: 2, closed: 1, total: 3 },
        { userId: 'u-mgr', label: 'Mina Lead', role: 'manager', open: 0, closed: 1, total: 1 }
    ])

    // Active milestone is activeMs (currently running with open issues); verify scoped past-milestone late summary too
    assert.equal(overview.activeMilestone?.milestoneId, 'ms-active')
    assert.equal(overview.scopedLateIssues.length, 2)
    assert.deepEqual(
        overview.scopedLateIssues.map(entry => [entry.number, entry.kind, entry.lateDays]),
        [
            [101, 'open_overdue', 2],
            [102, 'closed_late', 1]
        ]
    )

    const pastOnly = computeIssuesOverviewData({
        issues,
        milestones: [pastActive],
        members,
        comments,
        usersById,
        scope: 'active',
        now: BASE_NOW
    })
    assert.equal(pastOnly.activeMilestone?.milestoneId, 'ms-just-past')
    assert.equal(pastOnly.activeMilestoneSummary.lateOpenCount, 1)
    assert.equal(pastOnly.activeMilestoneSummary.lateClosedCount, 1)
    assert.equal(pastOnly.activeMilestoneSummary.isPastDue, true)

    const unscheduled = computeIssuesOverviewData({
        issues,
        milestones: [pastActive, activeMs, futureMs],
        members,
        comments,
        usersById,
        scope: 'unscheduled',
        now: BASE_NOW
    })
    assert.equal(unscheduled.totalIssues, 1)
    assert.equal(unscheduled.scopeLabel, 'Unscheduled')
})

test('computeMembersCircleData: scales circles by assigned issues, differentiates role visuals & avoids overlaps', () => {
    const members: MemberRead[] = [
        makeMember({ memberId: 'm-cust', userId: 'u-cust', role: 'customer' }),
        makeMember({ memberId: 'm-mgr', userId: 'u-mgr', role: 'manager' }),
        makeMember({ memberId: 'm-eng1', userId: 'u-eng1', role: 'engineer' }),
        makeMember({ memberId: 'm-eng2', userId: 'u-eng2', role: 'engineer' }),
        makeMember({ memberId: 'm-del', userId: 'u-del', role: 'engineer', deleted: BASE_NOW })
    ]
    const usersById: Record<string, UserRead> = {
        'u-mgr': makeUser({ userId: 'u-mgr', name: 'Maria Manager', pictureId: 'mgr-pic' }),
        'u-eng1': makeUser({ userId: 'u-eng1', name: 'Erik Engineer', pictureId: 'eng-pic' }),
        'u-eng2': makeUser({ userId: 'u-eng2', name: 'Elena Zero', pictureId: '' }),
        'u-cust': makeUser({ userId: 'u-cust', name: 'Carl Customer', pictureId: '' })
    }
    const issues: IssueRead[] = [
        makeIssue({ issueId: 'i1', state: 'open', assignedUserIds: ['u-eng1'] }),
        makeIssue({ issueId: 'i2', state: 'open', assignedUserIds: ['u-eng1'] }),
        makeIssue({ issueId: 'i3', state: 'open', assignedUserIds: ['u-eng1'] }),
        makeIssue({ issueId: 'i4', state: 'closed', assignedUserIds: ['u-eng1'] }),
        makeIssue({ issueId: 'i5', state: 'closed', assignedUserIds: ['u-mgr'] }),
        makeIssue({ issueId: 'i6', state: 'open', assignedUserIds: ['u-cust'] }),
        makeIssue({ issueId: 'i7', state: 'open', assignedUserIds: [] })
    ]

    const allModel = computeMembersCircleData({ members, issues, usersById, metric: 'all' })
    assert.equal(allModel.summary.totalMembers, 4)
    assert.equal(allModel.summary.visibleMembers, 4)
    assert.equal(allModel.summary.unassignedOpenIssues, 1)
    assert.deepEqual(allModel.summary.roleCounts, { manager: 1, engineer: 2, customer: 1 })
    assert.equal(allModel.summary.maxMetricCount, 4)

    const byUser = Object.fromEntries(allModel.nodes.map(n => [n.userId, n]))
    assert.ok(byUser['u-eng1'].radius > byUser['u-mgr'].radius)
    assert.equal(byUser['u-mgr'].radius, byUser['u-cust'].radius)
    assert.ok(byUser['u-cust'].radius > byUser['u-eng2'].radius)

    assert.equal(ROLE_VISUALS.manager.ringStyle, 'double')
    assert.equal(ROLE_VISUALS.engineer.ringStyle, 'solid')
    assert.equal(ROLE_VISUALS.customer.ringStyle, 'dashed')
    assert.ok(ROLE_VISUALS.customer.dashArray)
    assert.notEqual(ROLE_VISUALS.manager.stroke, ROLE_VISUALS.engineer.stroke)
    assert.notEqual(ROLE_VISUALS.engineer.stroke, ROLE_VISUALS.customer.stroke)

    const openModel = computeMembersCircleData({ members, issues, usersById, metric: 'open', roleFilter: 'engineer' })
    assert.equal(openModel.summary.visibleMembers, 2)
    assert.equal(openModel.nodes[0].userId, 'u-eng1')
    assert.equal(openModel.nodes[0].metricCount, 3)
    assert.equal(openModel.nodes[1].userId, 'u-eng2')
    assert.equal(openModel.nodes[1].metricCount, 0)

    const emptyModel = computeMembersCircleData({ members: [members[1]], issues: [] })
    assert.equal(emptyModel.orbitRadius, 0)
    assert.equal(emptyModel.nodes.length, 1)
    assert.equal(emptyModel.nodes[0].radius, 38)

    // Large team anti-overlap & bounds check (14 members)
    const denseMembers: MemberRead[] = Array.from({ length: 14 }, (_, idx) =>
        makeMember({
            memberId: `dense-${idx}`,
            userId: `u-dense-${idx}`,
            role: idx === 0 ? 'manager' : (idx < 10 ? 'engineer' : 'customer')
        })
    )
    const denseIssues: IssueRead[] = [
        makeIssue({ issueId: 'dense-i1', state: 'open', assignedUserIds: ['u-dense-0', 'u-dense-1'] }),
        makeIssue({ issueId: 'dense-i2', state: 'open', assignedUserIds: ['u-dense-0'] })
    ]
    const denseModel = computeMembersCircleData({ members: denseMembers, issues: denseIssues })
    assert.equal(denseModel.nodes.length, 14)
    for (let i = 0; i < denseModel.nodes.length; i++) {
        const a = denseModel.nodes[i]
        assert.ok(a.x - a.radius >= 0 && a.x + a.radius <= denseModel.width)
        assert.ok(a.y - a.radius >= 0 && a.y + a.radius <= denseModel.height)
        const distToHub = Math.hypot(a.x - denseModel.cx, a.y - denseModel.cy)
        assert.ok(distToHub > a.radius + 36, 'Member node must stay clear of central hub circle')
        for (let j = i + 1; j < denseModel.nodes.length; j++) {
            const b = denseModel.nodes[j]
            const dist = Math.hypot(a.x - b.x, a.y - b.y)
            assert.ok(dist > a.radius + b.radius, `Nodes ${i} and ${j} overlap (${dist} <= ${a.radius + b.radius})`)
        }
    }
})

test('MilestoneRoadmapChart SSR: renders roadmap bars, Today guide, KPIs, toolbar & Actions dropdown', () => {
    const msActive = makeMilestone({ milestoneId: 'ms-1', label: 'Alpha Build', start: BASE_NOW - 5 * DAY_MS, end: BASE_NOW + 5 * DAY_MS })
    const msOverdue = makeMilestone({ milestoneId: 'ms-2', label: 'Safety Audit', start: BASE_NOW - 15 * DAY_MS, end: BASE_NOW - 2 * DAY_MS })
    const issues = [
        makeIssue({ issueId: 'i1', milestoneId: 'ms-1', state: 'closed' }),
        makeIssue({ issueId: 'i2', milestoneId: 'ms-1', state: 'open' }),
        makeIssue({ issueId: 'i3', milestoneId: 'ms-2', state: 'open' })
    ]

    const html = renderWithRouter(
        React.createElement(MilestoneRoadmapChart, {
            milestones: [msActive, msOverdue],
            issues,
            now: BASE_NOW,
            actionsMenuOpen: true,
            toolbarActions: [
                { key: 'new-ms', label: 'New milestone', icon: React.createElement(EditIcon, { size: 16 }), onSelect: () => undefined }
            ]
        })
    )

    assert.ok(html.includes('class="widget overview_stage milestone_roadmap_chart"'))
    assert.ok(html.includes('role="toolbar" aria-label="Milestone roadmap toolbar"'))
    assert.ok(html.includes('>All<'))
    assert.ok(html.includes('>Active<'))
    assert.ok(html.includes('>Completed<'))
    assert.ok(html.includes('>Today<'))
    assert.ok(html.includes('>Issue Bars<'))
    assert.ok(html.includes('>Reset roadmap view<'))
    assert.ok(html.includes('>New milestone<'))
    assert.ok(html.includes('Alpha Build'))
    assert.ok(html.includes('Safety Audit'))
    assert.ok(html.includes('class="roadmap-now-line"'))
    assert.ok(html.includes('class="overview-status-pill status-active">Active</span>'))
    assert.ok(html.includes('class="overview-status-pill status-overdue">Overdue</span>'))
    assert.ok(html.includes('Issues per Milestone'))

    const backlogHtml = renderWithRouter(
        React.createElement(MilestoneRoadmapChart, {
            milestones: [msActive],
            issues: [
                makeIssue({ issueId: 'i1', milestoneId: 'ms-1', state: 'closed' }),
                makeIssue({ issueId: 'i-backlog', milestoneId: undefined, state: 'open' })
            ],
            selectedScope: 'ms-1',
            now: BASE_NOW,
            onOpenBurndown: () => undefined
        })
    )
    assert.ok(backlogHtml.includes('roadmap-row is-backlog'))
    assert.ok(backlogHtml.includes('Backlog (Unscheduled)'))
    assert.ok(backlogHtml.includes('class="roadmap-selection-bar"'))
    assert.ok(backlogHtml.includes('>Open Burndown<'))

    const emptyHtml = renderWithRouter(
        React.createElement(MilestoneRoadmapChart, { milestones: [], issues: [], now: BASE_NOW })
    )
    assert.ok(emptyHtml.includes('No milestones yet'))
})

test('IssuesOverviewChart SSR: renders KPIs, 2x2 matrix, scope selector, late issues & empty state', () => {
    const overdueMs = makeMilestone({ milestoneId: 'ms-late', label: 'Design Freeze', start: BASE_NOW - 20 * DAY_MS, end: BASE_NOW - 4 * DAY_MS })
    const issues = [
        makeIssue({ issueId: 'i1', number: 42, label: 'Motor shaft tolerance', state: 'open', milestoneId: 'ms-late', assignedUserIds: ['u-1'] }),
        makeIssue({ issueId: 'i2', number: 43, label: 'Battery latch CAD', state: 'closed', milestoneId: 'ms-late', assignedUserIds: [], updated: BASE_NOW - 1 * DAY_MS })
    ]
    const members = [makeMember({ memberId: 'm-1', userId: 'u-1', role: 'engineer' })]

    const html = renderWithRouter(
        React.createElement(IssuesOverviewChart, {
            issues,
            milestones: [overdueMs],
            members,
            now: BASE_NOW,
            actionsMenuOpen: true,
            toolbarActions: [
                { key: 'milestones', label: 'Milestones', icon: React.createElement(IssueIcon, { size: 16 }), to: '/products/prod-1/milestones' }
            ]
        })
    )

    assert.ok(html.includes('class="widget overview_stage issues_overview_chart"'))
    assert.ok(html.includes('aria-label="Select issue overview scope"'))
    assert.ok(html.includes('>All issues</option>'))
    assert.ok(html.includes('>Active: Design Freeze</option>'))
    assert.ok(html.includes('>Unscheduled</option>'))
    assert.ok(html.includes('Status &amp; Assignment'))
    assert.ok(html.includes('Deadline Distribution'))
    assert.ok(html.includes('Assignee Workload'))
    assert.ok(html.includes('Active Milestone Late Issues'))
    assert.ok(html.includes('#42'))
    assert.ok(html.includes('Motor shaft tolerance'))
    assert.ok(html.includes('4d overdue'))
    assert.ok(html.includes('Closed 3d late'))
    assert.ok(html.includes('>Reset overview<'))
    assert.ok(html.includes('href="/products/prod-1/milestones"'))

    const emptyHtml = renderWithRouter(
        React.createElement(IssuesOverviewChart, { issues: [], milestones: [overdueMs], members, now: BASE_NOW })
    )
    assert.ok(emptyHtml.includes('No issues recorded'))
})

test('MembersCircleChart SSR: renders SVG team circle with clipped avatars, scaled node radii, role rings & no toolbar', () => {
    const members: MemberRead[] = [
        makeMember({ memberId: 'm-mgr', userId: 'u-mgr', role: 'manager' }),
        makeMember({ memberId: 'm-eng', userId: 'u-eng', role: 'engineer' }),
        makeMember({ memberId: 'm-cust', userId: 'u-cust', role: 'customer' })
    ]
    const issues: IssueRead[] = [
        makeIssue({ issueId: 'i1', state: 'open', assignedUserIds: ['u-eng'] }),
        makeIssue({ issueId: 'i2', state: 'open', assignedUserIds: ['u-eng'] }),
        makeIssue({ issueId: 'i3', state: 'open', assignedUserIds: ['u-eng'] }),
        makeIssue({ issueId: 'i4', state: 'closed', assignedUserIds: ['u-mgr'] })
    ]

    const html = renderWithRouter(
        React.createElement(MembersCircleChart, {
            productId: 'prod-1',
            members,
            issues
        })
    )

    assert.ok(html.includes('class="widget overview_stage members_circle_chart"'))
    assert.ok(html.includes('<svg class="members-circle-svg" viewBox="0 0 640 480"'))
    assert.ok(html.includes('<clipPath id="member-avatar-clip-prod-1-m-mgr">'))
    assert.ok(html.includes('<clipPath id="member-avatar-clip-prod-1-m-eng">'))
    assert.ok(html.includes('<clipPath id="member-avatar-clip-prod-1-m-cust">'))
    assert.ok(html.includes('clip-path="url(#member-avatar-clip-prod-1-m-eng)"'))
    assert.ok(html.includes('class="member-avatar-placeholder"'))
    assert.ok(html.includes('M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2'))
    assert.equal(html.includes('/src/images/user.png'), false)
    assert.ok(html.includes('class="member-circle-node role-manager is-focused"'))
    assert.ok(html.includes('class="member-circle-node role-engineer"'))
    assert.ok(html.includes('class="member-circle-node role-customer"'))
    assert.ok(html.includes('class="member-role-outer-ring"'))
    assert.ok(html.includes('stroke-dasharray="6 3"'))
    assert.ok(html.includes('>MGR</text>'))
    assert.ok(html.includes('>ENG</text>'))
    assert.ok(html.includes('>CUST</text>'))
    assert.equal(html.includes('role="toolbar"'), false)
    assert.equal(html.includes('Team members chart toolbar'), false)
    assert.equal(html.includes('aria-label="Circle scale metric"'), false)
    assert.equal(html.includes('id="members-metric-tab-all"'), false)
    assert.equal(html.includes('id="members-metric-tab-open"'), false)
    assert.equal(html.includes('class="members-metric-tabs"'), false)
    assert.equal(html.includes('app-toolbar-separator'), false)
    assert.equal(html.includes('>All Issues<'), false)
    assert.equal(html.includes('>Open Issues<'), false)
    assert.equal(html.includes('aria-label="Filter members by role"'), false)
    assert.equal(html.includes('>All roles</option>'), false)
    assert.equal(html.includes('>Show all roles<'), false)
    assert.equal(html.includes('>Labels<'), false)
    assert.equal(html.includes('>Actions<'), false)
    assert.equal(html.includes('>Reset team view<'), false)
    assert.equal(html.includes('>Add member<'), false)
    assert.equal(html.includes('app-toolbar-dropdown'), false)

    // Verify scaled radii differ in rendered SVG nodes
    const mgrMatch = html.match(/data-user-id="u-mgr"[^>]*data-radius="([0-9.]+)"/)
    const engMatch = html.match(/data-user-id="u-eng"[^>]*data-radius="([0-9.]+)"/)
    const custMatch = html.match(/data-user-id="u-cust"[^>]*data-radius="([0-9.]+)"/)
    assert.ok(mgrMatch && engMatch && custMatch)
    assert.ok(Number(engMatch[1]) > Number(mgrMatch[1]))
    assert.ok(Number(mgrMatch[1]) > Number(custMatch[1]))

    const openMetricHtml = renderWithRouter(
        React.createElement(MembersCircleChart, {
            productId: 'prod-1',
            members,
            issues,
            metric: 'open'
        })
    )
    assert.equal(openMetricHtml.includes('role="toolbar"'), false)
    assert.equal(openMetricHtml.includes('class="members-metric-tabs"'), false)
    assert.equal(openMetricHtml.includes('app-toolbar-separator'), false)
    assert.equal(openMetricHtml.includes('aria-label="Filter members by role"'), false)
    assert.ok(openMetricHtml.includes('Open assignments'))
    assert.ok(openMetricHtml.includes('Node size reflects open assigned issues'))
    assert.ok(openMetricHtml.includes('data-user-id="u-mgr" data-role="manager" data-issues="0"'))
    assert.ok(openMetricHtml.includes('data-user-id="u-eng" data-role="engineer" data-issues="3"'))
    const openMgrMatch = openMetricHtml.match(/data-user-id="u-mgr"[^>]*data-radius="([0-9.]+)"/)
    const openEngMatch = openMetricHtml.match(/data-user-id="u-eng"[^>]*data-radius="([0-9.]+)"/)
    const openCustMatch = openMetricHtml.match(/data-user-id="u-cust"[^>]*data-radius="([0-9.]+)"/)
    assert.ok(openMgrMatch && openEngMatch && openCustMatch)
    assert.ok(Number(openEngMatch[1]) > Number(openMgrMatch[1]))
    assert.equal(Number(openMgrMatch[1]), Number(openCustMatch[1]))

    const emptyHtml = renderWithRouter(
        React.createElement(MembersCircleChart, { productId: 'prod-1', members: [], issues: [] })
    )
    assert.ok(emptyHtml.includes('No team members'))
})

test('STEER amend 1+2 wiring: overview views show charts while issue detail sidebars keep ProductView3D', () => {
    const issueView = resolveFrontendSrcFile('scripts', 'components', 'views', 'ProductIssue.tsx')
    const memberView = resolveFrontendSrcFile('scripts', 'components', 'views', 'ProductMember.tsx')
    const planningStage = resolveFrontendSrcFile('scripts', 'components', 'widgets', 'PlanningOverviewStage.tsx')
    const membersChart = resolveFrontendSrcFile('scripts', 'components', 'widgets', 'MembersCircleChart.tsx')
    const issueCommentView = resolveFrontendSrcFile('scripts', 'components', 'views', 'ProductIssueComment.tsx')
    const rootCss = resolveFrontendSrcFile('styles', 'root.css')
    const overviewCss = resolveFrontendSrcFile('styles', 'widgets', 'OverviewCharts.css')

    assert.ok(issueView.includes('<PlanningOverviewStage'))
    assert.equal(issueView.includes('hideStageTabs'), false)
    assert.equal(issueView.includes('ProductView3D'), false)
    assert.equal(issueView.includes('stageContextActions'), false)
    assert.equal(issueView.includes('toolbarActions'), false)
    assert.ok(issueView.includes("text: 'Chart view'"))

    assert.ok(memberView.includes('<MembersCircleChart'))
    assert.ok(memberView.includes("title='Team Overview'"))
    assert.ok(memberView.includes('titleIcon={<MembersIcon/>}'))
    assert.equal(memberView.includes('metric={metric}'), false)
    assert.equal(memberView.includes('onMetricChange'), false)
    assert.equal(memberView.includes('MEMBERS_METRIC_TABS'), false)
    assert.equal(memberView.includes('hideMetricTabs'), false)
    assert.equal(memberView.includes('ProductView3D'), false)
    assert.equal(memberView.includes('stageContextActions'), false)
    assert.equal(memberView.includes('toolbarActions'), false)
    assert.ok(memberView.includes("text: 'Chart view'"))

    assert.equal(planningStage.includes('hideStageTabs'), false)
    assert.equal(planningStage.includes('planning-stage-tabs'), false)
    assert.ok(planningStage.includes('Select burndown milestone'))
    assert.ok(planningStage.includes('Burndown milestone toolbar'))
    assert.equal(planningStage.includes('Select issue overview scope'), false)
    assert.equal(planningStage.includes('toolbarActions'), false)
    assert.equal(planningStage.includes('actionsMenuOpen'), false)
    assert.equal(planningStage.includes('onResetView'), false)
    assert.equal(planningStage.includes('Milestone filter'), false)
    assert.equal(planningStage.includes('Issue Bars'), false)
    assert.equal(planningStage.includes('Today'), false)
    assert.equal(planningStage.includes('Guides'), false)

    assert.equal(membersChart.includes('MEMBERS_METRIC_TABS'), false)
    assert.equal(membersChart.includes('hideMetricTabs'), false)
    assert.equal(membersChart.includes('members-metric-tabs'), false)
    assert.equal(membersChart.includes('Filter members by role'), false)
    assert.equal(membersChart.includes('roleFilter'), false)
    assert.equal(membersChart.includes('toolbarActions'), false)
    assert.equal(membersChart.includes('actionsMenuOpen'), false)
    assert.equal(membersChart.includes('onResetView'), false)
    assert.equal(membersChart.includes('showLabels'), false)

    // STEER amend 2: Issue detail views MUST keep 3D model sidebar!
    assert.ok(issueCommentView.includes('<ProductView3D'))
    assert.ok(issueCommentView.includes("text: 'Model view'"))

    assert.ok(rootCss.includes('@import url(./widgets/OverviewCharts.css);'))
    assert.ok(overviewCss.includes('svg.members-circle-svg'))
    assert.ok(overviewCss.includes('background-color: var(--stage-bg);'))
    assert.ok(overviewCss.includes('div.widget.overview_stage > .app-toolbar'))
    assert.ok(overviewCss.includes('flex-wrap: nowrap;'))
    assert.ok(/div\.widget\.overview_stage\s*>\s*\.app-toolbar\s*\{[^}]*flex-wrap:\s*nowrap;/s.test(overviewCss))
    assert.equal(/overview_stage\s*>\s*\.app-toolbar\s*\{[^}]*flex-wrap:\s*wrap;/s.test(overviewCss), false)
})

test('ProductMemberView SSR renders BorderLayout, Team Overview SignatureSidebar, Team Chart toggle, and MembersCircleChart without sidebar toolbar', () => {
    assert.equal(isFullscreenWorkbenchPath('/products/prod-1/members'), false)

    const product: ProductRead = {
        userId: 'user-mgr',
        productId: 'prod-1',
        created: BASE_NOW - 40 * DAY_MS,
        updated: BASE_NOW - 10 * DAY_MS,
        deleted: 0,
        name: 'Chassis',
        description: 'Modular chassis',
        versionCount: 1,
        openIssueCount: 1,
        closedIssueCount: 0,
        openMilestoneCount: 0,
        closedMilestoneCount: 0,
        public: true
    }
    const members: MemberRead[] = [
        makeMember({ memberId: 'm-mgr', userId: 'user-mgr', role: 'manager' }),
        makeMember({ memberId: 'm-eng', userId: 'user-eng', role: 'engineer' })
    ]
    const issues: IssueRead[] = [
        makeIssue({ issueId: 'i-1', number: 1, label: 'Frame weld', state: 'open', assignedUserIds: ['user-eng'] })
    ]
    const managerUser: UserRead = {
        userId: 'user-mgr',
        email: 'mgr@example.com',
        name: 'Morgan Manager',
        pictureId: '',
        consent: true,
        emailNotification: false,
        admin: false,
        created: BASE_NOW,
        updated: BASE_NOW,
        deleted: 0
    }

    const origGetProduct = CacheAPI.getProduct
    const origGetMembers = CacheAPI.getMembers
    const origGetIssues = CacheAPI.getIssues
    const origGetUser = CacheAPI.getUser

    try {
        CacheAPI.getProduct = () => product
        CacheAPI.getMembers = () => members
        CacheAPI.getIssues = () => issues
        CacheAPI.getUser = (id: string) => ({
            ...managerUser,
            userId: id,
            name: id === 'user-mgr' ? 'Morgan Manager' : 'Evan Engineer'
        })

        const memberHtml = ReactDOMServer.renderToStaticMarkup(
            React.createElement(
                UserContext.Provider,
                { value: { contextUser: managerUser, setContextUser: () => undefined } },
                React.createElement(
                    StaticRouter,
                    { location: '/products/prod-1/members' },
                    React.createElement(Route, {
                        path: '/products/:productId/members',
                        component: ProductMemberView
                    })
                )
            )
        )

        assert.ok(memberHtml.includes('class="view border-layout desktop product-member product-split-view"'))
        assert.ok(memberHtml.includes('class="product-split-center"'))
        assert.ok(memberHtml.includes('aria-label="Toggle Team Overview sidebar"'))
        assert.ok(memberHtml.includes('aria-expanded="true"'))
        assert.ok(memberHtml.includes('>Team Chart<'))
        assert.ok(memberHtml.includes('class="border-layout-sidebar border-layout-right open" aria-label="Team overview sidebar" aria-hidden="false"'))
        assert.equal(memberHtml.includes('sig-sidebar-header--tabs-only'), false)
        assert.equal(memberHtml.includes('sig-sidebar-header-tabs'), false)
        assert.equal(memberHtml.includes('sig-sidebar-tabs-bar'), false)
        assert.ok(memberHtml.includes('class="sig-sidebar-title-group"'))
        assert.ok(memberHtml.includes('class="sig-sidebar-title-icon"'))
        assert.ok(memberHtml.includes('<h3>Team Overview</h3>'))
        const sidebarHeaderStart = memberHtml.indexOf('class="sig-sidebar-header"')
        const sidebarBodyStart = memberHtml.indexOf('class="sig-sidebar-body')
        assert.ok(sidebarHeaderStart > -1 && sidebarBodyStart > sidebarHeaderStart)
        const sidebarHeaderMarkup = memberHtml.slice(sidebarHeaderStart, sidebarBodyStart)
        assert.ok(sidebarHeaderMarkup.includes('<h3>Team Overview</h3>'))
        assert.ok(sidebarHeaderMarkup.includes('<svg'))
        assert.equal(sidebarHeaderMarkup.includes('All Issues'), false)
        assert.equal(sidebarHeaderMarkup.includes('Open Issues'), false)
        const sidebarStart = memberHtml.indexOf('aria-label="Team overview sidebar"')
        assert.ok(sidebarStart > -1)
        const sidebarMarkup = memberHtml.slice(sidebarStart)
        assert.equal(sidebarMarkup.includes('role="toolbar"'), false)
        assert.equal(sidebarMarkup.includes('Team members chart toolbar'), false)
        assert.equal(sidebarMarkup.includes('aria-label="Circle scale metric"'), false)
        assert.equal(sidebarMarkup.includes('members-metric-tab-all'), false)
        assert.equal(sidebarMarkup.includes('members-metric-tab-open'), false)
        assert.equal(sidebarMarkup.includes('class="members-metric-tabs"'), false)
        assert.equal(sidebarMarkup.includes('app-toolbar-separator'), false)
        assert.equal(sidebarMarkup.includes('aria-label="Filter members by role"'), false)
        assert.equal(sidebarMarkup.includes('All Issues'), false)
        assert.equal(sidebarMarkup.includes('Open Issues'), false)
        assert.ok(memberHtml.includes('product-sidebar-expand-btn'))
        assert.ok(memberHtml.includes('sig-sidebar-close-btn'))
        assert.ok(memberHtml.includes('svg class="members-circle-svg"'))
        assert.ok(memberHtml.includes('Team Circle &amp; Role Distribution'))
    } finally {
        CacheAPI.getProduct = origGetProduct
        CacheAPI.getMembers = origGetMembers
        CacheAPI.getIssues = origGetIssues
        CacheAPI.getUser = origGetUser
    }

    const mainCss = resolveFrontendSrcFile('styles', 'elements', 'main.css')
    assert.ok(mainCss.includes('main.view.border-layout.product-split-view .sig-sidebar .widget.overview_stage'))
    assert.ok(mainCss.includes('background-color: var(--surface-subtle);'))
    assert.ok(mainCss.includes('min-width: 1024px'))
})
