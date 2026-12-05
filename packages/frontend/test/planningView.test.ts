import assert from 'node:assert/strict'
import test from 'node:test'

import * as React from 'react'
import { StaticRouter } from 'react-router-dom'

import * as ReactDOMServer from 'react-dom/server'

import { CommentRead, IssueRead, MemberRead, MilestoneRead } from 'productboard-common'

import { PlanningOverviewStage } from '../src/scripts/components/widgets/PlanningOverviewStage'
import { Column, Table, TableGroup } from '../src/scripts/components/widgets/Table'
import { DAY_MS } from '../src/scripts/functions/overviewCharts'
import {
    buildMilestoneIssueGroups,
    buildPlanningSearch,
    getDefaultStageForScope,
    isMilestoneScope,
    isUnscheduledIssue,
    resolveBacklogSummary,
    resolveBurndownMilestone,
    resolvePlanningQueryFromSearch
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
    assert.ok(roadmapHtml.includes('role="toolbar" aria-label="Planning overview toolbar"'))
    assert.ok(roadmapHtml.includes('aria-label="Planning stage mode"'))
    assert.ok(roadmapHtml.includes('>Roadmap<'))
    assert.ok(roadmapHtml.includes('>Burndown<'))
    assert.ok(roadmapHtml.includes('>Workload<'))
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

    // 3) Burndown stage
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
    assert.ok(burndownHtml.includes('Milestone'))
    assert.ok(burndownHtml.includes('Remaining / Total'))
    assert.ok(burndownHtml.includes('>1 / 2<'))
    assert.ok(burndownHtml.includes('Progress'))
    assert.ok(burndownHtml.includes('>50%<'))
    assert.ok(burndownHtml.includes('Burndown: Sprint 1'))
    assert.ok(burndownHtml.includes('widget burndown_chart'))
    assert.ok(burndownHtml.includes('>Edit milestone<'))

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
    assert.ok(workloadHtml.includes('aria-label="Select issue overview scope"'))
    assert.ok(workloadHtml.includes('All issues'))
    assert.ok(workloadHtml.includes('Backlog (Unscheduled)'))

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
