import assert from 'node:assert/strict'
import test from 'node:test'

import * as React from 'react'
import { Route, StaticRouter } from 'react-router-dom'

import * as ReactDOMServer from 'react-dom/server'

import { CacheAPI } from 'productboard-client'
import { CommentRead, IssueRead, MemberRead, MilestoneRead, ProductRead, UserRead } from 'productboard-common'

import { isFullscreenWorkbenchPath } from '../src/scripts/components/layout/BorderLayout'
import { ProductIssueView } from '../src/scripts/components/views/ProductIssue'
import { PlanningOverviewStage } from '../src/scripts/components/widgets/PlanningOverviewStage'
import { Column, Table, TableGroup } from '../src/scripts/components/widgets/Table'
import { UserContext } from '../src/scripts/contexts/User'
import { DAY_MS } from '../src/scripts/functions/overviewCharts'
import {
    applyOptimisticIssueMilestones,
    buildIssueMilestoneUpdatePayload,
    buildMilestoneIssueGroups,
    buildPlanningSearch,
    canUserMoveIssues,
    getDefaultStageForScope,
    isMilestoneScope,
    isUnscheduledIssue,
    resolveBacklogSummary,
    resolveBurndownMilestone,
    resolveIssueGroupId,
    resolveMilestoneMoveTarget,
    resolvePlanningQueryFromSearch,
    UNSCHEDULED_GROUP_ID
} from '../src/scripts/functions/planningView'
import { processGroupedTableRows } from '../src/scripts/functions/tableEngine'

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
        text: 'Progress update',
        ...overrides
    }
}

function renderWithRouter(node: React.ReactElement, location: string = '/products/prod-1/issues'): string {
    return ReactDOMServer.renderToStaticMarkup(
        React.createElement(StaticRouter, { location }, node)
    )
}

test('resolvePlanningQueryFromSearch & buildPlanningSearch preserve state/emulators, handle defaults & clean query params', () => {
    assert.equal(isMilestoneScope('all'), false)
    assert.equal(isMilestoneScope('unscheduled'), false)
    assert.equal(isMilestoneScope('   '), false)
    assert.equal(isMilestoneScope('ms-1'), true)

    assert.equal(getDefaultStageForScope('all'), 'roadmap')
    assert.equal(getDefaultStageForScope('unscheduled'), 'roadmap')
    assert.equal(getDefaultStageForScope('ms-1'), 'burndown')

    assert.deepEqual(resolvePlanningQueryFromSearch(''), {
        scope: 'all',
        group: 'milestone',
        stage: 'roadmap'
    })
    assert.deepEqual(resolvePlanningQueryFromSearch(undefined), {
        scope: 'all',
        group: 'milestone',
        stage: 'roadmap'
    })
    assert.deepEqual(resolvePlanningQueryFromSearch('?scope=ms-2'), {
        scope: 'all',
        group: 'milestone',
        stage: 'roadmap'
    })
    assert.deepEqual(resolvePlanningQueryFromSearch('?scope=unscheduled&group=flat&stage=workload&state=closed'), {
        scope: 'all',
        group: 'milestone',
        stage: 'workload'
    })
    assert.deepEqual(resolvePlanningQueryFromSearch('?stage=invalid&group=unknown'), {
        scope: 'all',
        group: 'milestone',
        stage: 'roadmap'
    })

    // Preserves state & useEmulators while updating stage and dropping legacy scope & group params
    const withPreserved = buildPlanningSearch('?state=closed&useEmulators=true&scope=ms-1&group=flat', {
        stage: 'burndown'
    })
    assert.equal(withPreserved, '?state=closed&useEmulators=true&stage=burndown')

    const toWorkload = buildPlanningSearch(withPreserved, {
        stage: 'workload'
    })
    assert.equal(toWorkload, '?state=closed&useEmulators=true&stage=workload')

    // Deletes default values when resetting back to defaults
    const backToDefaults = buildPlanningSearch(toWorkload, {
        scope: 'all',
        group: 'milestone',
        stage: 'roadmap'
    })
    assert.equal(backToDefaults, '?state=closed&useEmulators=true')

    // Strips planning params completely down to empty string when no other params exist
    assert.equal(
        buildPlanningSearch('?scope=ms-1&group=flat&stage=workload', {
            scope: 'all',
            group: 'milestone',
            stage: 'roadmap'
        }),
        ''
    )
    assert.equal(buildPlanningSearch('?scope=unscheduled&stage=burndown', {}), '?stage=burndown')
    assert.equal(buildPlanningSearch('?scope=ms-1&group=flat', {}), '')
})

test('buildMilestoneIssueGroups, resolveBacklogSummary & resolveBurndownMilestone sort statuses and include orphaned issues in backlog', () => {
    const msCompleted = makeMilestone({
        milestoneId: 'ms-completed',
        label: 'Done Alpha',
        start: BASE_NOW - 30 * DAY_MS,
        end: BASE_NOW - 10 * DAY_MS
    })
    const msUpcoming = makeMilestone({
        milestoneId: 'ms-upcoming',
        label: 'Future Beta',
        start: BASE_NOW + 10 * DAY_MS,
        end: BASE_NOW + 25 * DAY_MS
    })
    const msActive = makeMilestone({
        milestoneId: 'ms-active',
        label: 'Active Sprint',
        start: BASE_NOW - 5 * DAY_MS,
        end: BASE_NOW + 5 * DAY_MS
    })
    const msOverdue = makeMilestone({
        milestoneId: 'ms-overdue',
        label: 'Late Audit',
        start: BASE_NOW - 15 * DAY_MS,
        end: BASE_NOW - 2 * DAY_MS
    })
    const msDeleted = makeMilestone({
        milestoneId: 'ms-deleted',
        label: 'Removed Milestone',
        deleted: 1
    })

    const issues: IssueRead[] = [
        makeIssue({ issueId: 'i-done', milestoneId: 'ms-completed', state: 'closed', number: 1 }),
        makeIssue({ issueId: 'i-late', milestoneId: 'ms-overdue', state: 'open', number: 2 }),
        makeIssue({ issueId: 'i-act-open', milestoneId: 'ms-active', state: 'open', number: 3 }),
        makeIssue({ issueId: 'i-act-closed', milestoneId: 'ms-active', state: 'closed', number: 4 }),
        makeIssue({ issueId: 'i-up', milestoneId: 'ms-upcoming', state: 'open', number: 5 }),
        makeIssue({ issueId: 'i-unscheduled', milestoneId: undefined, state: 'open', number: 6 }),
        makeIssue({ issueId: 'i-orphan-deleted-ms', milestoneId: 'ms-deleted', state: 'closed', number: 7 }),
        makeIssue({ issueId: 'i-orphan-missing-ms', milestoneId: 'ms-nonexistent', state: 'open', number: 8 }),
        makeIssue({ issueId: 'i-deleted', milestoneId: undefined, state: 'open', deleted: 1, number: 9 })
    ]

    const activeIds = new Set(['ms-completed', 'ms-upcoming', 'ms-active', 'ms-overdue'])
    assert.equal(isUnscheduledIssue(issues[2], activeIds), false)
    assert.equal(isUnscheduledIssue(issues[5], activeIds), true)
    assert.equal(isUnscheduledIssue(issues[6], activeIds), true)
    assert.equal(isUnscheduledIssue(issues[7], activeIds), true)

    const milestones = [msCompleted, msUpcoming, msActive, msOverdue, msDeleted]
    const groups = buildMilestoneIssueGroups(milestones, issues, BASE_NOW)

    assert.deepEqual(
        groups.map(section => section.id),
        ['ms-overdue', 'ms-active', 'ms-upcoming', 'ms-completed', 'unscheduled']
    )
    assert.deepEqual(
        groups.map(section => section.status ?? section.kind),
        ['overdue', 'active', 'upcoming', 'completed', 'backlog']
    )

    const activeSection = groups[1]
    assert.equal(activeSection.openCount, 1)
    assert.equal(activeSection.closedCount, 1)
    assert.equal(activeSection.totalCount, 2)
    assert.equal(activeSection.progressPct, 50)

    const backlogSection = groups[4]
    assert.equal(backlogSection.label, 'Backlog (Unscheduled)')
    assert.equal(backlogSection.openCount, 2)
    assert.equal(backlogSection.closedCount, 1)
    assert.equal(backlogSection.totalCount, 3)
    assert.deepEqual(
        backlogSection.issues.map(issue => issue.issueId),
        ['i-unscheduled', 'i-orphan-deleted-ms', 'i-orphan-missing-ms']
    )

    const backlogSummary = resolveBacklogSummary(milestones, issues)
    assert.equal(backlogSummary.openCount, 2)
    assert.equal(backlogSummary.closedCount, 1)
    assert.equal(backlogSummary.totalCount, 3)

    // resolveBurndownMilestone picks explicit active milestone, or falls back to selectActiveMilestone (running first)
    assert.equal(resolveBurndownMilestone('ms-upcoming', milestones, issues, BASE_NOW)?.milestoneId, 'ms-upcoming')
    assert.equal(resolveBurndownMilestone('ms-deleted', milestones, issues, BASE_NOW)?.milestoneId, 'ms-active')
    assert.equal(resolveBurndownMilestone('all', milestones, issues, BASE_NOW)?.milestoneId, 'ms-active')
    assert.equal(resolveBurndownMilestone('unscheduled', [msOverdue, msCompleted], issues, BASE_NOW)?.milestoneId, 'ms-overdue')
})

test('processGroupedTableRows filters across all groups, reports counts & facets, and sorts each group independently', () => {
    const columns: Column<IssueRead>[] = [
        {
            id: 'number',
            label: '#',
            field: 'number',
            dataType: 'number',
            content: item => item.number
        },
        {
            id: 'label',
            label: 'Label',
            field: 'label',
            dataType: 'text',
            content: item => item.label
        },
        {
            id: 'status',
            label: 'Status',
            field: 'state',
            dataType: 'enum',
            filterKind: 'select',
            content: item => item.state
        }
    ]

    const groups = [
        {
            id: 'ms-1',
            items: [
                makeIssue({ issueId: 'a1', number: 1, label: 'Gearbox bracket', state: 'open' }),
                makeIssue({ issueId: 'a2', number: 4, label: 'Motor shaft', state: 'closed' }),
                makeIssue({ issueId: 'a3', number: 2, label: 'Gearbox cover', state: 'open' })
            ]
        },
        {
            id: 'unscheduled',
            items: [
                makeIssue({ issueId: 'b1', number: 10, label: 'Battery latch', state: 'closed', milestoneId: undefined }),
                makeIssue({ issueId: 'b2', number: 8, label: 'Gearbox seal', state: 'open', milestoneId: undefined })
            ]
        }
    ]

    const result = processGroupedTableRows(groups, columns, {
        filters: {
            label: { kind: 'text', query: 'gearbox' },
            status: { kind: 'select', values: ['open'] }
        },
        sort: { columnId: 'number', direction: 'desc' }
    })

    assert.equal(result.totalCount, 5)
    assert.equal(result.filteredCount, 3)
    assert.equal(result.activeFilterCount, 2)
    assert.deepEqual(
        result.facetOptionsByColumn['status'].map(opt => ({ value: opt.value, count: opt.count })),
        [
            { value: 'closed', count: 2 },
            { value: 'open', count: 3 }
        ]
    )
    assert.equal(result.groups[0].id, 'ms-1')
    assert.equal(result.groups[0].totalCount, 3)
    assert.deepEqual(result.groups[0].rows.map(row => row.number), [2, 1])
    assert.equal(result.groups[1].id, 'unscheduled')
    assert.equal(result.groups[1].totalCount, 2)
    assert.deepEqual(result.groups[1].rows.map(row => row.number), [8])
})

test('Table SSR grouped mode renders single table/thead, group tbodies, aria-expanded, and hideEmptyGroupsOnFilter', () => {
    const columns: Column<IssueRead>[] = [
        {
            id: 'number',
            label: '#',
            field: 'number',
            dataType: 'number',
            content: issue => `#${issue.number}`
        },
        {
            id: 'label',
            label: 'Label',
            field: 'label',
            dataType: 'text',
            content: issue => issue.label
        }
    ]

    const issueA = makeIssue({ issueId: 'i1', number: 11, label: 'Alpha axle' })
    const issueB = makeIssue({ issueId: 'i2', number: 12, label: 'Beta bracket', milestoneId: undefined })

    const groups: TableGroup<IssueRead>[] = [
        {
            id: 'ms-1',
            label: 'Sprint 1',
            ariaLabel: 'Toggle milestone Sprint 1',
            items: [issueA],
            badge: React.createElement('span', { className: 'overview-status-pill status-active' }, 'Active')
        },
        {
            id: 'ms-empty',
            label: 'Empty Milestone',
            ariaLabel: 'Toggle milestone Empty Milestone',
            items: [],
            emptyMessage: React.createElement('em', null, 'Nothing scheduled yet.')
        },
        {
            id: 'unscheduled',
            label: 'Backlog (Unscheduled)',
            className: 'is-backlog-group',
            ariaLabel: 'Toggle Backlog (Unscheduled)',
            items: [issueB]
        }
    ]

    // 1) Unfiltered grouped table with collapsed backlog group
    const html = ReactDOMServer.renderToStaticMarkup(
        React.createElement(Table<IssueRead>, {
            columns,
            items: [issueA, issueB],
            groups,
            collapsedGroupIds: ['unscheduled'],
            rowKey: issue => issue.issueId
        })
    )

    assert.equal((html.match(/<table>/g) || []).length, 1)
    assert.equal((html.match(/<thead>/g) || []).length, 1)
    assert.equal((html.match(/class="table-group-tbody/g) || []).length, 3)
    assert.equal((html.match(/class="table-group-row"/g) || []).length, 3)
    assert.match(html, /<tr class="table-group-row"><th\b(?=[^>]*colspan="2")(?=[^>]*scope="colgroup")(?=[^>]*class="table-group-cell")[^>]*>/i)
    assert.ok(html.includes('aria-expanded="true" aria-label="Toggle milestone Sprint 1"'))
    assert.ok(html.includes('tbody class="table-group-tbody is-collapsed is-backlog-group"'))
    assert.ok(html.includes('aria-expanded="false" aria-label="Toggle Backlog (Unscheduled)"'))
    assert.ok(html.includes('Alpha axle'))
    assert.ok(!html.includes('Beta bracket'), 'Collapsed group rows must be hidden')
    assert.ok(html.includes('Nothing scheduled yet.'))

    // 2) Active filter hides empty groups by default (ms-empty + unscheduled -> 2 hidden groups)
    const filteredHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(Table<IssueRead>, {
            columns,
            items: [issueA, issueB],
            groups,
            filters: { label: { kind: 'text', query: 'Alpha' } },
            rowKey: issue => issue.issueId
        })
    )
    assert.ok(filteredHtml.includes('Alpha axle'))
    assert.ok(!filteredHtml.includes('Beta bracket'))
    assert.ok(filteredHtml.includes('class="table-groups-hidden-tbody"'))
    assert.ok(filteredHtml.includes('2 empty groups hidden by active filters.'))

    // 3) hideEmptyGroupsOnFilter: false keeps empty groups visible instead of hidden summary
    const keepEmptyHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(Table<IssueRead>, {
            columns,
            items: [issueA, issueB],
            groups,
            hideEmptyGroupsOnFilter: false,
            filters: { label: { kind: 'text', query: 'Alpha' } },
            rowKey: issue => issue.issueId
        })
    )
    assert.ok(!keepEmptyHtml.includes('table-groups-hidden-tbody'))
    assert.ok(keepEmptyHtml.includes('Empty Milestone'))

    // 4) Filter matching zero rows across all groups shows empty filtered row when hiding empty groups
    const noMatchHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(Table<IssueRead>, {
            columns,
            items: [issueA, issueB],
            groups,
            filters: { label: { kind: 'text', query: 'nonexistent' } },
            emptyFilteredMessage: 'No matching issues.',
            rowKey: issue => issue.issueId
        })
    )
    assert.ok(noMatchHtml.includes('class="table-empty-filtered-row"'))
    assert.ok(noMatchHtml.includes('No matching issues.'))
    assert.ok(noMatchHtml.includes('>Reset filters<'))
})

test('ProductIssue grouped Table with hideEmptyGroupsOnFilter: false keeps all milestone sections visible across status and table filters', () => {
    const columns: Column<IssueRead>[] = [
        {
            id: 'number',
            label: '#',
            field: 'number',
            dataType: 'number',
            content: issue => `#${issue.number}`
        },
        {
            id: 'label',
            label: 'Label',
            field: 'label',
            dataType: 'text',
            content: issue => issue.label
        },
        {
            id: 'status',
            label: 'Status',
            field: 'state',
            dataType: 'enum',
            filterKind: 'select',
            content: issue => issue.state
        }
    ]

    const openActive = makeIssue({ issueId: 'i-open-1', number: 1, label: 'Motor bracket', state: 'open', milestoneId: 'ms-active' })
    const closedActive = makeIssue({ issueId: 'i-closed-1', number: 2, label: 'Legacy flange', state: 'closed', milestoneId: 'ms-active' })
    const closedCompleted = makeIssue({ issueId: 'i-closed-2', number: 3, label: 'Initial frame', state: 'closed', milestoneId: 'ms-completed' })
    const closedBacklog = makeIssue({ issueId: 'i-closed-3', number: 4, label: 'Old prototype', state: 'closed', milestoneId: undefined })
    const allIssues = [openActive, closedActive, closedCompleted, closedBacklog]

    const groups: TableGroup<IssueRead>[] = [
        {
            id: 'ms-active',
            label: 'Active Sprint',
            ariaLabel: 'Toggle milestone Active Sprint',
            items: [openActive, closedActive],
            emptyMessage: React.createElement('em', null, 'No issues in this milestone yet.'),
            emptyFilteredMessage: React.createElement('em', null, 'No matching issues in this milestone.')
        },
        {
            id: 'ms-completed',
            label: 'Completed Sprint',
            ariaLabel: 'Toggle milestone Completed Sprint',
            items: [closedCompleted],
            emptyMessage: React.createElement('em', null, 'No issues in this milestone yet.'),
            emptyFilteredMessage: React.createElement('em', null, 'No matching issues in this milestone.')
        },
        {
            id: 'ms-empty',
            label: 'Empty Upcoming Sprint',
            ariaLabel: 'Toggle milestone Empty Upcoming Sprint',
            items: [],
            emptyMessage: React.createElement('em', null, 'No issues in this milestone yet.'),
            emptyFilteredMessage: React.createElement('em', null, 'No matching issues in this milestone.')
        },
        {
            id: 'unscheduled',
            label: 'Backlog (Unscheduled)',
            className: 'is-backlog-group',
            ariaLabel: 'Toggle Backlog (Unscheduled)',
            items: [closedBacklog],
            emptyMessage: React.createElement('em', null, 'No unscheduled backlog issues.'),
            emptyFilteredMessage: React.createElement('em', null, 'No matching backlog issues.')
        }
    ]

    // 1) Status filter = open keeps Completed Sprint, Empty Upcoming Sprint & Backlog visible
    const openOnlyHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(Table<IssueRead>, {
            columns,
            items: allIssues,
            groups,
            hideEmptyGroupsOnFilter: false,
            filters: { status: { kind: 'select', values: ['open'] } },
            emptyFilteredMessage: 'No matching issues.',
            rowKey: issue => issue.issueId
        })
    )
    assert.equal((openOnlyHtml.match(/class="table-group-tbody/g) || []).length, 4)
    assert.ok(!openOnlyHtml.includes('table-groups-hidden-tbody'))
    assert.ok(!openOnlyHtml.includes('table-empty-filtered-row'))
    assert.ok(openOnlyHtml.includes('Active Sprint'))
    assert.ok(openOnlyHtml.includes('Motor bracket'))
    assert.ok(!openOnlyHtml.includes('Legacy flange'))
    assert.ok(openOnlyHtml.includes('Completed Sprint'))
    assert.ok(openOnlyHtml.includes('Empty Upcoming Sprint'))
    assert.ok(openOnlyHtml.includes('Backlog (Unscheduled)'))
    assert.ok(openOnlyHtml.includes('No matching issues in this milestone.'))
    assert.ok(openOnlyHtml.includes('No issues in this milestone yet.'))
    assert.ok(openOnlyHtml.includes('No matching backlog issues.'))

    // 2) Combined status + table text filter matching 0 issues across all groups still keeps ALL sections visible + shows Reset filters
    const zeroMatchHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(Table<IssueRead>, {
            columns,
            items: allIssues,
            groups,
            hideEmptyGroupsOnFilter: false,
            filters: {
                status: { kind: 'select', values: ['open'] },
                label: { kind: 'text', query: 'nonexistent' }
            },
            emptyFilteredMessage: 'No matching issues.',
            rowKey: issue => issue.issueId
        })
    )
    assert.equal((zeroMatchHtml.match(/class="table-group-tbody/g) || []).length, 4)
    assert.ok(!zeroMatchHtml.includes('table-groups-hidden-tbody'))
    assert.ok(zeroMatchHtml.includes('class="table-empty-filtered-tbody"'))
    assert.ok(zeroMatchHtml.includes('class="table-empty-filtered-row"'))
    assert.ok(zeroMatchHtml.includes('No matching issues.'))
    assert.ok(zeroMatchHtml.includes('>Reset filters<'))
    assert.ok(zeroMatchHtml.includes('Active Sprint'))
    assert.ok(zeroMatchHtml.includes('Completed Sprint'))
    assert.ok(zeroMatchHtml.includes('Empty Upcoming Sprint'))
    assert.ok(zeroMatchHtml.includes('Backlog (Unscheduled)'))

    // 3) Zero issues total with milestones present & default open status filter keeps all sections visible without zero-match banner
    const emptyItemsGroups = groups.map(group => ({ ...group, items: [] }))
    const noIssuesYetHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(Table<IssueRead>, {
            columns,
            items: [],
            groups: emptyItemsGroups,
            hideEmptyGroupsOnFilter: false,
            filters: { status: { kind: 'select', values: ['open'] } },
            emptyFilteredMessage: 'No matching issues.',
            rowKey: issue => issue.issueId
        })
    )
    assert.equal((noIssuesYetHtml.match(/class="table-group-tbody/g) || []).length, 4)
    assert.ok(!noIssuesYetHtml.includes('table-groups-hidden-tbody'))
    assert.ok(!noIssuesYetHtml.includes('table-empty-filtered-row'))
    assert.ok(noIssuesYetHtml.includes('Active Sprint'))
    assert.ok(noIssuesYetHtml.includes('No issues in this milestone yet.'))
    assert.ok(noIssuesYetHtml.includes('No unscheduled backlog issues.'))
})

test('PlanningOverviewStage SSR renders Roadmap, Burndown, Workload stages, Backlog row, selection bar & empty states', () => {
    const msActive = makeMilestone({
        milestoneId: 'ms-1',
        label: 'Sprint 1',
        start: BASE_NOW - 5 * DAY_MS,
        end: BASE_NOW + 5 * DAY_MS
    })
    const issues: IssueRead[] = [
        makeIssue({ issueId: 'i1', number: 1, milestoneId: 'ms-1', state: 'closed', assignedUserIds: ['u-1'] }),
        makeIssue({ issueId: 'i2', number: 2, milestoneId: 'ms-1', state: 'open', assignedUserIds: ['u-1'] }),
        makeIssue({ issueId: 'i3', number: 3, milestoneId: undefined, state: 'open', label: 'Unscheduled idea' })
    ]
    const members = [makeMember({ userId: 'u-1', role: 'engineer' })]
    const comments: Record<string, CommentRead[]> = {
        i1: [makeComment({ issueId: 'i1', action: 'close', created: BASE_NOW - 2 * DAY_MS })]
    }

    // 1) Roadmap stage with milestone selected -> selection bar + Open Burndown + Backlog row
    const roadmapHtml = renderWithRouter(
        React.createElement(PlanningOverviewStage, {
            milestones: [msActive],
            issues,
            members,
            comments,
            scope: 'ms-1',
            stageMode: 'roadmap',
            now: BASE_NOW,
            onSelectScope: () => undefined,
            onStageModeChange: () => undefined
        })
    )
    assert.equal(roadmapHtml.includes('role="toolbar"'), false)
    assert.equal(roadmapHtml.includes('aria-label="Planning overview toolbar"'), false)
    assert.equal(roadmapHtml.includes('aria-label="Planning stage mode"'), false)
    assert.equal(roadmapHtml.includes('class="planning-stage-tabs"'), false)
    assert.equal(roadmapHtml.includes('Milestone filter'), false)
    assert.equal(roadmapHtml.includes('>Today<'), false)
    assert.equal(roadmapHtml.includes('>Issue Bars<'), false)
    assert.equal(roadmapHtml.includes('>Actions<'), false)
    assert.equal(roadmapHtml.includes('app-toolbar-dropdown'), false)
    assert.equal(roadmapHtml.includes('app-toolbar-separator'), false)
    assert.ok(roadmapHtml.includes('roadmap-row is-backlog'))
    assert.ok(roadmapHtml.includes('Backlog (Unscheduled)'))
    assert.ok(roadmapHtml.includes('class="roadmap-selection-bar"'))
    assert.ok(roadmapHtml.includes('Selected: <strong>Sprint 1</strong>'))
    assert.ok(roadmapHtml.includes('>Open Burndown<'))

    // 2) Roadmap stage empty vs backlog-only banner
    const roadmapEmptyHtml = renderWithRouter(
        React.createElement(PlanningOverviewStage, {
            milestones: [],
            issues: [],
            members,
            scope: 'all',
            stageMode: 'roadmap',
            now: BASE_NOW,
            onSelectScope: () => undefined,
            onStageModeChange: () => undefined
        })
    )
    assert.ok(roadmapEmptyHtml.includes('No milestones yet'))

    const roadmapBacklogOnlyHtml = renderWithRouter(
        React.createElement(PlanningOverviewStage, {
            milestones: [],
            issues: [issues[2]],
            members,
            scope: 'all',
            stageMode: 'roadmap',
            now: BASE_NOW,
            onSelectScope: () => undefined,
            onStageModeChange: () => undefined
        })
    )
    assert.ok(roadmapBacklogOnlyHtml.includes('Create a milestone to organize issues on a timeline.'))
    assert.ok(roadmapBacklogOnlyHtml.includes('Backlog (Unscheduled)'))

    // 3) Burndown stage with single milestone + multi-milestone toolbar switching
    const burndownHtml = renderWithRouter(
        React.createElement(PlanningOverviewStage, {
            milestones: [msActive],
            issues,
            members,
            comments,
            scope: 'ms-1',
            stageMode: 'burndown',
            now: BASE_NOW,
            onSelectScope: () => undefined,
            onStageModeChange: () => undefined,
            onEditMilestone: () => undefined
        })
    )
    assert.ok(burndownHtml.includes('role="toolbar" aria-label="Burndown milestone toolbar"'))
    assert.ok(burndownHtml.includes('aria-label="Select burndown milestone"'))
    assert.ok(burndownHtml.includes('aria-label="Switch burndown milestone"'))
    assert.ok(burndownHtml.includes('aria-label="Previous milestone"'))
    assert.ok(burndownHtml.includes('aria-label="Next milestone"'))
    assert.ok(/<button[^>]*\bdisabled=""[^>]*aria-label="Previous milestone"/.test(burndownHtml))
    assert.ok(/<button[^>]*\bdisabled=""[^>]*aria-label="Next milestone"/.test(burndownHtml))
    assert.equal(burndownHtml.includes('app-toolbar-separator'), false)
    assert.equal(burndownHtml.includes('>Target<'), false)
    assert.equal(burndownHtml.includes('>Actual<'), false)
    assert.equal(burndownHtml.includes('>Guides<'), false)
    assert.equal(burndownHtml.includes('>Actions<'), false)
    assert.equal(burndownHtml.includes('app-toolbar-dropdown'), false)
    assert.ok(burndownHtml.includes('Milestone'))
    assert.ok(burndownHtml.includes('Remaining / Total'))
    assert.ok(burndownHtml.includes('>1 / 2<'))
    assert.ok(burndownHtml.includes('Progress'))
    assert.ok(burndownHtml.includes('>50%<'))
    assert.ok(burndownHtml.includes('Burndown: Sprint 1'))
    assert.ok(burndownHtml.includes('widget burndown_chart'))
    assert.ok(burndownHtml.includes('>Edit milestone<'))

    const msEarlier = makeMilestone({
        milestoneId: 'ms-0',
        label: 'Sprint 0',
        start: BASE_NOW - 20 * DAY_MS,
        end: BASE_NOW - 10 * DAY_MS
    })
    const msLater = makeMilestone({
        milestoneId: 'ms-2',
        label: 'Sprint 2',
        start: BASE_NOW + 10 * DAY_MS,
        end: BASE_NOW + 20 * DAY_MS
    })
    const msDeleted = makeMilestone({
        milestoneId: 'ms-del',
        label: 'Deleted Sprint',
        deleted: 1
    })
    const multiBurndownHtml = renderWithRouter(
        React.createElement(PlanningOverviewStage, {
            milestones: [msLater, msDeleted, msActive, msEarlier],
            issues: [
                ...issues,
                makeIssue({ issueId: 'i4', number: 4, milestoneId: 'ms-2', state: 'open' })
            ],
            members,
            comments,
            scope: 'all',
            stageMode: 'burndown',
            now: BASE_NOW,
            onSelectScope: () => undefined,
            onStageModeChange: () => undefined
        })
    )
    assert.ok(multiBurndownHtml.includes('<option value="ms-0">Sprint 0</option><option selected="" value="ms-1">Sprint 1</option><option value="ms-2">Sprint 2</option>'))
    assert.equal(multiBurndownHtml.includes('Deleted Sprint'), false)
    assert.ok(multiBurndownHtml.includes('title="Previous milestone: Sprint 0" aria-label="Previous milestone"'))
    assert.ok(multiBurndownHtml.includes('title="Next milestone: Sprint 2" aria-label="Next milestone"'))
    assert.equal(/<button[^>]*\bdisabled=""[^>]*aria-label="Previous milestone"/.test(multiBurndownHtml), false)
    assert.equal(/<button[^>]*\bdisabled=""[^>]*aria-label="Next milestone"/.test(multiBurndownHtml), false)

    const earliestBurndownHtml = renderWithRouter(
        React.createElement(PlanningOverviewStage, {
            milestones: [msLater, msActive, msEarlier],
            issues: [
                ...issues,
                makeIssue({ issueId: 'i4', number: 4, milestoneId: 'ms-2', state: 'open' })
            ],
            members,
            comments,
            scope: 'ms-0',
            stageMode: 'burndown',
            now: BASE_NOW,
            onSelectScope: () => undefined,
            onStageModeChange: () => undefined
        })
    )
    assert.ok(earliestBurndownHtml.includes('<option selected="" value="ms-0">Sprint 0</option>'))
    assert.ok(earliestBurndownHtml.includes('Burndown: Sprint 0'))
    assert.ok(/<button[^>]*\bdisabled=""[^>]*aria-label="Previous milestone"/.test(earliestBurndownHtml))
    assert.equal(/<button[^>]*\bdisabled=""[^>]*aria-label="Next milestone"/.test(earliestBurndownHtml), false)

    const switchedBurndownHtml = renderWithRouter(
        React.createElement(PlanningOverviewStage, {
            milestones: [msLater, msActive, msEarlier],
            issues: [
                ...issues,
                makeIssue({ issueId: 'i4', number: 4, milestoneId: 'ms-2', state: 'open' })
            ],
            members,
            comments,
            scope: 'ms-2',
            stageMode: 'burndown',
            now: BASE_NOW,
            onSelectScope: () => undefined,
            onStageModeChange: () => undefined
        })
    )
    assert.ok(switchedBurndownHtml.includes('<option selected="" value="ms-2">Sprint 2</option>'))
    assert.ok(switchedBurndownHtml.includes('Burndown: Sprint 2'))
    assert.equal(/<button[^>]*\bdisabled=""[^>]*aria-label="Previous milestone"/.test(switchedBurndownHtml), false)
    assert.ok(/<button[^>]*\bdisabled=""[^>]*aria-label="Next milestone"/.test(switchedBurndownHtml))

    const burndownEmptyHtml = renderWithRouter(
        React.createElement(PlanningOverviewStage, {
            milestones: [],
            issues,
            members,
            scope: 'all',
            stageMode: 'burndown',
            now: BASE_NOW,
            onSelectScope: () => undefined,
            onStageModeChange: () => undefined
        })
    )
    assert.ok(burndownEmptyHtml.includes('No milestone available'))
    assert.equal(burndownEmptyHtml.includes('role="toolbar"'), false)
    assert.equal(burndownEmptyHtml.includes('app-toolbar-separator'), false)

    // 4) Workload stage
    const workloadHtml = renderWithRouter(
        React.createElement(PlanningOverviewStage, {
            milestones: [msActive],
            issues,
            members,
            comments,
            scope: 'all',
            stageMode: 'workload',
            now: BASE_NOW,
            onSelectScope: () => undefined,
            onStageModeChange: () => undefined
        })
    )
    assert.ok(workloadHtml.includes('issues_overview_chart'))
    assert.equal(workloadHtml.includes('role="toolbar"'), false)
    assert.equal(workloadHtml.includes('aria-label="Planning overview toolbar"'), false)
    assert.equal(workloadHtml.includes('aria-label="Select issue overview scope"'), false)
    assert.equal(workloadHtml.includes('app-toolbar-separator'), false)
    assert.ok(workloadHtml.includes('Scope: All issues'))
    assert.equal(workloadHtml.includes('Backlog (Unscheduled)'), false)
    assert.equal(workloadHtml.includes('title="Hide assignee workload chart"'), false)
    assert.equal(workloadHtml.includes('>Late Issues<'), false)
    assert.equal(workloadHtml.includes('>Actions<'), false)
    assert.equal(workloadHtml.includes('app-toolbar-dropdown'), false)

    const workloadEmptyHtml = renderWithRouter(
        React.createElement(PlanningOverviewStage, {
            milestones: [msActive],
            issues: [],
            members,
            scope: 'all',
            stageMode: 'workload',
            now: BASE_NOW,
            onSelectScope: () => undefined,
            onStageModeChange: () => undefined
        })
    )
    assert.ok(workloadEmptyHtml.includes('No issues recorded'))
})

test('ProductIssue DnD helpers enforce Firestore update roles, resolve milestone/Backlog moves, and update optimistic groups cleanly', () => {
    const adminUser: UserRead = {
        userId: 'u-admin',
        email: 'admin@example.com',
        name: 'Admin',
        pictureId: '',
        consent: true,
        emailNotification: false,
        admin: true,
        created: BASE_NOW,
        updated: BASE_NOW,
        deleted: 0
    }
    const managerUser: UserRead = { ...adminUser, userId: 'u-mgr', admin: false, name: 'Manager' }
    const engineerUser: UserRead = { ...adminUser, userId: 'u-eng', admin: false, name: 'Engineer' }
    const customerUser: UserRead = { ...adminUser, userId: 'u-cust', admin: false, name: 'Customer' }
    const outsiderUser: UserRead = { ...adminUser, userId: 'u-out', admin: false, name: 'Outsider' }

    const members: MemberRead[] = [
        makeMember({ memberId: 'mem-mgr', userId: 'u-mgr', role: 'manager' }),
        makeMember({ memberId: 'mem-eng', userId: 'u-eng', role: 'engineer' }),
        makeMember({ memberId: 'mem-cust', userId: 'u-cust', role: 'customer' }),
        makeMember({ memberId: 'mem-del', userId: 'u-out', role: 'engineer', deleted: BASE_NOW - 1000 })
    ]

    assert.equal(canUserMoveIssues(adminUser, members), true)
    assert.equal(canUserMoveIssues(managerUser, members), true)
    assert.equal(canUserMoveIssues(engineerUser, members), true)
    assert.equal(canUserMoveIssues(customerUser, members), false)
    assert.equal(canUserMoveIssues(outsiderUser, members), false)
    assert.equal(canUserMoveIssues(null, members), false)
    assert.equal(canUserMoveIssues(engineerUser, undefined), false)

    const ms1 = makeMilestone({ milestoneId: 'ms-1', label: 'Sprint 1', start: BASE_NOW - 5 * DAY_MS, end: BASE_NOW + 5 * DAY_MS })
    const ms2 = makeMilestone({ milestoneId: 'ms-2', label: 'Sprint 2', start: BASE_NOW + 10 * DAY_MS, end: BASE_NOW + 20 * DAY_MS })
    const msDeleted = makeMilestone({ milestoneId: 'ms-del', label: 'Deleted Sprint', deleted: BASE_NOW })
    const milestones = [ms1, ms2, msDeleted]

    const issueInMs1 = makeIssue({
        issueId: 'i-1',
        number: 14,
        label: 'Align gearbox housing',
        assignedUserIds: ['u-eng'],
        milestoneId: 'ms-1',
        state: 'open'
    })
    const issueInBacklog = makeIssue({
        issueId: 'i-2',
        number: 15,
        label: 'Check seal tolerance',
        assignedUserIds: [],
        milestoneId: undefined,
        state: 'closed'
    })
    const orphanIssue = makeIssue({
        issueId: 'i-3',
        number: 16,
        label: 'Orphaned ticket',
        milestoneId: 'ms-del',
        state: 'open'
    })

    const activeIds = new Set(['ms-1', 'ms-2'])
    assert.equal(resolveIssueGroupId(issueInMs1, activeIds), 'ms-1')
    assert.equal(resolveIssueGroupId(issueInBacklog, activeIds), UNSCHEDULED_GROUP_ID)
    assert.equal(resolveIssueGroupId(orphanIssue, activeIds), UNSCHEDULED_GROUP_ID)

    // Milestone -> Milestone
    assert.deepEqual(resolveMilestoneMoveTarget(issueInMs1, 'ms-2', milestones), {
        targetGroupId: 'ms-2',
        targetMilestoneId: 'ms-2',
        targetLabel: 'Sprint 2'
    })
    // Milestone -> Backlog (removes milestone)
    assert.deepEqual(resolveMilestoneMoveTarget(issueInMs1, UNSCHEDULED_GROUP_ID, milestones), {
        targetGroupId: UNSCHEDULED_GROUP_ID,
        targetMilestoneId: null,
        targetLabel: 'Backlog (Unscheduled)'
    })
    // Backlog -> Milestone (assigns milestone)
    assert.deepEqual(resolveMilestoneMoveTarget(issueInBacklog, 'ms-1', milestones), {
        targetGroupId: 'ms-1',
        targetMilestoneId: 'ms-1',
        targetLabel: 'Sprint 1'
    })
    // Orphan -> Backlog is a no-op; Orphan -> active Milestone works
    assert.equal(resolveMilestoneMoveTarget(orphanIssue, UNSCHEDULED_GROUP_ID, milestones), null)
    assert.deepEqual(resolveMilestoneMoveTarget(orphanIssue, 'ms-2', milestones), {
        targetGroupId: 'ms-2',
        targetMilestoneId: 'ms-2',
        targetLabel: 'Sprint 2'
    })
    // Same-section and invalid/deleted targets are no-ops
    assert.equal(resolveMilestoneMoveTarget(issueInMs1, 'ms-1', milestones), null)
    assert.equal(resolveMilestoneMoveTarget(issueInBacklog, UNSCHEDULED_GROUP_ID, milestones), null)
    assert.equal(resolveMilestoneMoveTarget(issueInMs1, 'ms-del', milestones), null)
    assert.equal(resolveMilestoneMoveTarget(issueInMs1, 'ms-missing', milestones), null)

    // Payload preserves label and assignees while toggling milestoneId
    assert.deepEqual(buildIssueMilestoneUpdatePayload(issueInMs1, 'ms-2'), {
        label: 'Align gearbox housing',
        assignedUserIds: ['u-eng'],
        milestoneId: 'ms-2'
    })
    assert.deepEqual(buildIssueMilestoneUpdatePayload(issueInMs1, null), {
        label: 'Align gearbox housing',
        assignedUserIds: ['u-eng'],
        milestoneId: null
    })

    // Optimistic milestone override updates milestone & backlog sections immediately
    const allIssues = [issueInMs1, issueInBacklog]
    const optimisticToBacklog = applyOptimisticIssueMilestones(allIssues, { 'i-1': null })
    assert.ok(optimisticToBacklog)
    const sectionsAfterMoveToBacklog = buildMilestoneIssueGroups(milestones, optimisticToBacklog, BASE_NOW)
    assert.equal(sectionsAfterMoveToBacklog.find(s => s.id === 'ms-1')?.totalCount, 0)
    assert.equal(sectionsAfterMoveToBacklog.find(s => s.id === UNSCHEDULED_GROUP_ID)?.totalCount, 2)

    const optimisticToMs2 = applyOptimisticIssueMilestones(allIssues, { 'i-2': 'ms-2' })
    assert.ok(optimisticToMs2)
    const sectionsAfterAssign = buildMilestoneIssueGroups(milestones, optimisticToMs2, BASE_NOW)
    assert.equal(sectionsAfterAssign.find(s => s.id === 'ms-2')?.closedCount, 1)
    assert.equal(sectionsAfterAssign.find(s => s.id === 'ms-2')?.progressPct, 100)
    assert.equal(sectionsAfterAssign.find(s => s.id === UNSCHEDULED_GROUP_ID)?.totalCount, 0)

    // Clearing override restores original issues unchanged
    assert.equal(applyOptimisticIssueMilestones(allIssues, {}), allIssues)
    assert.equal(applyOptimisticIssueMilestones(undefined, { 'i-1': 'ms-2' }), undefined)
})

test('Table groupDrag renders draggable attributes when enabled and respects canDragItem / getRowClassName', () => {
    const columns: Column<IssueRead>[] = [
        { id: 'number', label: '#', field: 'number', dataType: 'number', content: issue => `#${issue.number}` },
        { id: 'label', label: 'Label', field: 'label', dataType: 'text', content: issue => issue.label }
    ]
    const issueA = makeIssue({ issueId: 'i-1', number: 1, label: 'Motor axle', milestoneId: 'ms-1' })
    const issueB = makeIssue({ issueId: 'i-2', number: 2, label: 'Backlog latch', milestoneId: undefined })
    const groups: TableGroup<IssueRead>[] = [
        { id: 'ms-1', label: 'Sprint 1', items: [issueA] },
        { id: 'unscheduled', label: 'Backlog (Unscheduled)', className: 'is-backlog-group', items: [issueB] }
    ]

    const enabledHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(Table<IssueRead>, {
            columns,
            items: [issueA, issueB],
            groups,
            rowKey: issue => issue.issueId,
            groupDrag: {
                enabled: true,
                canDragItem: issue => issue.issueId !== 'i-2',
                getRowClassName: issue => (issue.issueId === 'i-2' ? 'is-saving-row' : undefined)
            }
        })
    )
    assert.ok(enabledHtml.includes('data-group-id="ms-1"'))
    assert.ok(enabledHtml.includes('data-group-id="unscheduled"'))
    assert.ok(enabledHtml.includes('class="is-draggable-row" draggable="true" data-row-key="i-1"'))
    assert.ok(enabledHtml.includes('class="is-saving-row" data-row-key="i-2"'))
    assert.equal(enabledHtml.includes('data-row-key="i-2" draggable="true"'), false)
    assert.equal(enabledHtml.includes('table-group-drop-hint'), false)

    const disabledHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(Table<IssueRead>, {
            columns,
            items: [issueA, issueB],
            groups,
            rowKey: issue => issue.issueId,
            groupDrag: { enabled: false }
        })
    )
    assert.equal(disabledHtml.includes('draggable="true"'), false)
    assert.equal(disabledHtml.includes('is-draggable-row'), false)
    assert.equal(disabledHtml.includes('data-group-id='), false)
})

test('ProductIssueView SSR wires drag handles & draggable rows for engineers/managers and omits them for customers', () => {
    const product: ProductRead = {
        userId: 'u-mgr',
        productId: 'prod-1',
        created: BASE_NOW - 40 * DAY_MS,
        updated: BASE_NOW - 10 * DAY_MS,
        deleted: 0,
        name: 'Gearbox',
        description: 'Planetary gearbox',
        versionCount: 1,
        openIssueCount: 1,
        closedIssueCount: 0,
        openMilestoneCount: 1,
        closedMilestoneCount: 0,
        public: true
    }
    const members: MemberRead[] = [
        makeMember({ memberId: 'm-eng', userId: 'u-eng', role: 'engineer' }),
        makeMember({ memberId: 'm-cust', userId: 'u-cust', role: 'customer' })
    ]
    const milestones: MilestoneRead[] = [
        makeMilestone({ milestoneId: 'ms-1', label: 'Sprint 1', start: BASE_NOW - 5 * DAY_MS, end: BASE_NOW + 5 * DAY_MS })
    ]
    const issues: IssueRead[] = [
        makeIssue({ issueId: 'i-1', number: 11, label: 'Housing mount', milestoneId: 'ms-1', state: 'open' }),
        makeIssue({ issueId: 'i-2', number: 12, label: 'Unscheduled idea', milestoneId: undefined, state: 'open' })
    ]
    const engineerUser: UserRead = {
        userId: 'u-eng',
        email: 'eng@example.com',
        name: 'Evan Engineer',
        pictureId: '',
        consent: true,
        emailNotification: false,
        admin: false,
        created: BASE_NOW,
        updated: BASE_NOW,
        deleted: 0
    }
    const customerUser: UserRead = { ...engineerUser, userId: 'u-cust', name: 'Cara Customer' }

    const origGetProduct = CacheAPI.getProduct
    const origGetMembers = CacheAPI.getMembers
    const origGetIssues = CacheAPI.getIssues
    const origGetMilestones = CacheAPI.getMilestones
    const origGetUser = CacheAPI.getUser
    const origGetComments = CacheAPI.getComments

    try {
        CacheAPI.getProduct = () => product
        CacheAPI.getMembers = () => members
        CacheAPI.getIssues = () => issues
        CacheAPI.getMilestones = () => milestones
        CacheAPI.getUser = (id: string) => (id === 'u-cust' ? customerUser : engineerUser)
        CacheAPI.getComments = () => []

        const renderIssueView = (user: UserRead) => ReactDOMServer.renderToStaticMarkup(
            React.createElement(
                UserContext.Provider,
                { value: { contextUser: user, setContextUser: () => undefined } },
                React.createElement(
                    StaticRouter,
                    { location: '/products/prod-1/issues' },
                    React.createElement(Route, {
                        path: '/products/:productId/issues',
                        component: ProductIssueView
                    })
                )
            )
        )

        const engineerHtml = renderIssueView(engineerUser)
        assert.ok(engineerHtml.includes('data-group-id="ms-1"'))
        assert.ok(engineerHtml.includes('data-group-id="unscheduled"'))
        assert.ok(engineerHtml.includes('draggable="true"'))
        assert.ok(engineerHtml.includes('<th class="center nowrap planning-drag-col" aria-label="Reorder"></th>'))
        assert.ok(engineerHtml.includes('<td class="center nowrap planning-drag-col"><span class="planning-drag-handle"'))
        assert.ok(engineerHtml.includes('<th class="center nowrap planning-author-col" aria-sort="none">'))
        assert.ok(engineerHtml.includes('<td class="center nowrap planning-author-col"><span '))
        assert.equal(engineerHtml.includes('planning-issue-author-wrap'), false)
        const dragHeaderIdx = engineerHtml.indexOf('planning-drag-col" aria-label="Reorder"')
        const authorHeaderIdx = engineerHtml.indexOf('planning-author-col"')
        assert.ok(dragHeaderIdx >= 0 && authorHeaderIdx > dragHeaderIdx, 'Drag column header should precede author column header')
        const handleIdx = engineerHtml.indexOf('class="planning-drag-handle"')
        const avatarIdx = engineerHtml.indexOf('product_user_picture')
        assert.ok(handleIdx >= 0 && avatarIdx > handleIdx, 'Drag handle should appear before author avatar')
        assert.ok(engineerHtml.includes('Housing mount'))
        assert.ok(engineerHtml.includes('Unscheduled idea'))
        assert.equal(engineerHtml.includes('table-group-drop-hint'), false)

        const customerHtml = renderIssueView(customerUser)
        assert.equal(customerHtml.includes('draggable="true"'), false)
        assert.equal(customerHtml.includes('planning-drag-col'), false)
        assert.equal(customerHtml.includes('aria-label="Reorder"'), false)
        assert.equal(customerHtml.includes('planning-drag-handle'), false)
        assert.equal(customerHtml.includes('planning-issue-author-wrap'), false)
        assert.ok(customerHtml.includes('<th class="center nowrap planning-author-col" aria-sort="none">'))
        assert.ok(customerHtml.includes('<td class="center nowrap planning-author-col"><span '))
        assert.ok(customerHtml.includes('Housing mount'))
    } finally {
        CacheAPI.getProduct = origGetProduct
        CacheAPI.getMembers = origGetMembers
        CacheAPI.getIssues = origGetIssues
        CacheAPI.getMilestones = origGetMilestones
        CacheAPI.getUser = origGetUser
        CacheAPI.getComments = origGetComments
    }
})

test('ProductIssueView SSR renders BorderLayout, Planning Overview SignatureSidebar, Overview toggle, and PlanningOverviewStage stages', () => {
    assert.equal(isFullscreenWorkbenchPath('/products/prod-1/issues'), false)

    const product: ProductRead = {
        userId: 'u-eng',
        productId: 'prod-1',
        created: BASE_NOW - 40 * DAY_MS,
        updated: BASE_NOW - 10 * DAY_MS,
        deleted: 0,
        name: 'Gearbox',
        description: 'Planetary gearbox',
        versionCount: 1,
        openIssueCount: 1,
        closedIssueCount: 0,
        openMilestoneCount: 1,
        closedMilestoneCount: 0,
        public: true
    }
    const members: MemberRead[] = [
        makeMember({ memberId: 'm-eng', userId: 'u-eng', role: 'engineer' })
    ]
    const milestones: MilestoneRead[] = [
        makeMilestone({ milestoneId: 'ms-1', label: 'Sprint 1', start: BASE_NOW - 5 * DAY_MS, end: BASE_NOW + 5 * DAY_MS })
    ]
    const issues: IssueRead[] = [
        makeIssue({ issueId: 'i-1', number: 11, label: 'Housing mount', milestoneId: 'ms-1', state: 'open' })
    ]
    const engineerUser: UserRead = {
        userId: 'u-eng',
        email: 'eng@example.com',
        name: 'Evan Engineer',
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
    const origGetMilestones = CacheAPI.getMilestones
    const origGetUser = CacheAPI.getUser
    const origGetComments = CacheAPI.getComments

    try {
        CacheAPI.getProduct = () => product
        CacheAPI.getMembers = () => members
        CacheAPI.getIssues = () => issues
        CacheAPI.getMilestones = () => milestones
        CacheAPI.getUser = () => engineerUser
        CacheAPI.getComments = () => []

        const renderAt = (location: string) => ReactDOMServer.renderToStaticMarkup(
            React.createElement(
                UserContext.Provider,
                { value: { contextUser: engineerUser, setContextUser: () => undefined } },
                React.createElement(
                    StaticRouter,
                    { location },
                    React.createElement(Route, {
                        path: '/products/:productId/issues',
                        component: ProductIssueView
                    })
                )
            )
        )

        const roadmapHtml = renderAt('/products/prod-1/issues?stage=roadmap')
        assert.ok(roadmapHtml.includes('class="view border-layout desktop product-issue product-split-view"'))
        assert.ok(roadmapHtml.includes('class="product-split-center"'))
        assert.ok(roadmapHtml.includes('aria-label="Toggle Planning Overview sidebar"'))
        assert.ok(roadmapHtml.includes('aria-expanded="true"'))
        assert.ok(roadmapHtml.includes('>Overview<'))
        assert.ok(roadmapHtml.includes('class="border-layout-sidebar border-layout-right open" aria-label="Planning overview sidebar" aria-hidden="false"'))
        assert.ok(roadmapHtml.includes('sig-sidebar-header--tabs-only'))
        assert.ok(roadmapHtml.includes('sig-sidebar-header-tabs'))
        assert.equal(roadmapHtml.includes('<h3>Planning Overview</h3>'), false)
        assert.equal(roadmapHtml.includes('sig-sidebar-subtitle'), false)
        assert.ok(roadmapHtml.includes('aria-label="Planning stage mode"'))
        assert.ok(roadmapHtml.includes('id="planning-stage-tab-roadmap"'))
        assert.ok(/id="planning-stage-tab-roadmap"[^>]*aria-selected="true"/.test(roadmapHtml))
        assert.equal(roadmapHtml.includes('aria-label="Planning overview toolbar"'), false)
        assert.equal(roadmapHtml.includes('class="planning-stage-tabs"'), false)
        assert.ok(roadmapHtml.includes('product-sidebar-expand-btn'))
        assert.ok(roadmapHtml.includes('sig-sidebar-close-btn'))
        assert.ok(roadmapHtml.includes('overview_stage'))
        assert.ok(roadmapHtml.includes('>Roadmap<'))
        assert.ok(roadmapHtml.includes('>Burndown<'))
        assert.ok(roadmapHtml.includes('>Workload<'))
        assert.ok(roadmapHtml.includes('class="sig-tab-icon"'))
        assert.match(roadmapHtml, /id="planning-stage-tab-roadmap"[^>]*>(?:(?!<\/button>).)*?class="sig-tab-icon"(?:(?!<\/button>).)*?<svg(?:(?!<\/button>).)*?<span class="sig-tab-label">Roadmap<\/span>/)
        assert.match(roadmapHtml, /id="planning-stage-tab-burndown"[^>]*>(?:(?!<\/button>).)*?class="sig-tab-icon"(?:(?!<\/button>).)*?<svg(?:(?!<\/button>).)*?<span class="sig-tab-label">Burndown<\/span>/)
        assert.match(roadmapHtml, /id="planning-stage-tab-workload"[^>]*>(?:(?!<\/button>).)*?class="sig-tab-icon"(?:(?!<\/button>).)*?<svg(?:(?!<\/button>).)*?<span class="sig-tab-label">Workload<\/span>/)

        const burndownHtml = renderAt('/products/prod-1/issues?stage=burndown')
        assert.ok(burndownHtml.includes('id="planning-stage-tab-burndown"'))
        assert.ok(/id="planning-stage-tab-burndown"[^>]*aria-selected="true"/.test(burndownHtml))
        assert.ok(burndownHtml.includes('role="toolbar" aria-label="Burndown milestone toolbar"'))
        assert.ok(burndownHtml.includes('aria-label="Select burndown milestone"'))
        assert.ok(burndownHtml.includes('aria-label="Previous milestone"'))
        assert.ok(burndownHtml.includes('aria-label="Next milestone"'))
        assert.equal(burndownHtml.includes('app-toolbar-separator'), false)
        assert.ok(burndownHtml.includes('Burndown: Sprint 1'))
        assert.ok(burndownHtml.includes('widget burndown_chart'))

        const workloadHtml = renderAt('/products/prod-1/issues?stage=workload')
        assert.ok(workloadHtml.includes('id="planning-stage-tab-workload"'))
        assert.ok(/id="planning-stage-tab-workload"[^>]*aria-selected="true"/.test(workloadHtml))
        assert.equal(workloadHtml.includes('aria-label="Planning overview toolbar"'), false)
        assert.equal(workloadHtml.includes('aria-label="Select issue overview scope"'), false)
        assert.equal(workloadHtml.includes('app-toolbar-separator'), false)
        assert.ok(workloadHtml.includes('issues_overview_chart'))
    } finally {
        CacheAPI.getProduct = origGetProduct
        CacheAPI.getMembers = origGetMembers
        CacheAPI.getIssues = origGetIssues
        CacheAPI.getMilestones = origGetMilestones
        CacheAPI.getUser = origGetUser
        CacheAPI.getComments = origGetComments
    }
})
