import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as path from 'node:path'
import test from 'node:test'

import * as React from 'react'
import { StaticRouter } from 'react-router-dom'

import * as ReactDOMServer from 'react-dom/server'

import { IssueRead } from 'productboard-common'

import { MilestoneProgressWidget } from '../src/scripts/components/widgets/MilestoneProgress'
import { Column, computeColumnPopoverPosition, Table, TableProps } from '../src/scripts/components/widgets/Table'
import {
    buildIssuePartCounts,
    buildIssueStateSearch,
    buildIssueStatusFilterOptions,
    collectColumnOptions,
    compareColumnValues,
    computeMilestoneProgress,
    cycleSortState,
    EMPTY_FILTER_OPTION_VALUE,
    formatLocalDateKey,
    inferColumnMeta,
    matchesColumnFilter,
    parseNumberFilterExpression,
    processTableRows,
    resolveColumnIds,
    resolveIssueStateFilterFromSearch,
    TableColumnSpec
} from '../src/scripts/functions/tableEngine'

function resolveFrontendRoot(): string {
    const candidates = [
        path.resolve(__dirname, '..', '..', '..'),
        path.resolve(__dirname, '..'),
        process.cwd()
    ]
    for (const candidate of candidates) {
        if (fs.existsSync(path.join(candidate, 'src', 'scripts', 'functions', 'tableEngine.ts'))) {
            return candidate
        }
    }
    throw new Error(`Could not locate frontend root from ${__dirname}`)
}

function makeIssue(overrides: Partial<IssueRead> = {}): IssueRead {
    return {
        userId: 'user-1',
        productId: 'prod-1',
        issueId: 'iss-1',
        created: 1700000000000,
        updated: 1700000000000,
        deleted: 0,
        number: 1,
        label: 'Fix frame mount',
        state: 'open',
        milestoneId: '',
        assignedUserIds: [],
        commentCount: 0,
        attachmentCount: 0,
        partCount: 0,
        ...overrides
    }
}

test('resolveColumnIds handles explicit id, field, slugified label, index fallback, and duplicates', () => {
    interface Row {
        number: number
        label: string
    }
    const cols: TableColumnSpec<Row>[] = [
        { id: 'custom-id', field: 'number', label: '#' },
        { field: 'label', label: 'Label' },
        { label: 'Created At' },
        { label: React.createElement('span', null, 'Icon') },
        { label: 'Created At' },
        { id: 'label', label: 'Duplicate Label Id' }
    ]
    assert.deepEqual(resolveColumnIds(cols), [
        'custom-id',
        'label',
        'created-at',
        'col-3',
        'created-at-2',
        'label-2'
    ])
})

test('inferColumnMeta detects types, filterKinds, and explicit dataType none', () => {
    interface Row {
        title: string
        count: number
        active: boolean
        tags: string[]
        ts: number
        when: Date
    }
    const items: Row[] = [
        {
            title: 'Alpha',
            count: 5,
            active: true,
            tags: ['a', 'b'],
            ts: 1700000000000,
            when: new Date('2026-06-15T10:00:00Z')
        }
    ]
    const cols: TableColumnSpec<Row>[] = [
        { id: 'title', field: 'title' },
        { id: 'count', field: 'count' },
        { id: 'active', field: 'active' },
        { id: 'tags', field: 'tags' },
        { id: 'ts', field: 'ts', dataType: 'date' },
        { id: 'when', field: 'when' },
        { id: 'actions', dataType: 'none', sortable: false, filterable: false }
    ]
    const metas = cols.map((col, idx) => inferColumnMeta(col, col.id || `c${idx}`, idx, items))
    assert.equal(metas[0]?.dataType, 'text')
    assert.equal(metas[0]?.filterKind, 'text')
    assert.equal(metas[1]?.dataType, 'number')
    assert.equal(metas[1]?.filterKind, 'number')
    assert.equal(metas[2]?.dataType, 'enum')
    assert.equal(metas[2]?.filterKind, 'select')
    assert.equal(metas[3]?.dataType, 'list')
    assert.equal(metas[3]?.filterKind, 'select')
    assert.equal(metas[4]?.dataType, 'date')
    assert.equal(metas[4]?.filterKind, 'date')
    assert.equal(metas[5]?.dataType, 'date')
    assert.equal(metas[5]?.filterKind, 'date')
    assert.equal(metas[6]?.sortable, false)
    assert.equal(metas[6]?.filterable, false)
    assert.equal(metas[6]?.filterKind, 'none')
})

test('parseNumberFilterExpression and numeric filtering support operators, ranges, exact, and incomplete queries', () => {
    assert.deepEqual(parseNumberFilterExpression(''), { incomplete: true })
    assert.deepEqual(parseNumberFilterExpression('>'), { incomplete: true })
    assert.deepEqual(parseNumberFilterExpression('2..'), { incomplete: true })
    assert.deepEqual(parseNumberFilterExpression('abc'), { invalid: true })
    assert.deepEqual(parseNumberFilterExpression('>= 5'), { min: 5, inclusiveMin: true })
    assert.deepEqual(parseNumberFilterExpression('2..8'), { min: 2, max: 8, inclusiveMin: true, inclusiveMax: true })

    const col: TableColumnSpec<{ n: number }> = { id: 'n', field: 'n' }
    assert.equal(matchesColumnFilter({ n: 5 }, col, { kind: 'number', query: '5' }), true)
    assert.equal(matchesColumnFilter({ n: 4 }, col, { kind: 'number', query: '5' }), false)
    assert.equal(matchesColumnFilter({ n: 3 }, col, { kind: 'number', query: '>2' }), true)
    assert.equal(matchesColumnFilter({ n: 2 }, col, { kind: 'number', query: '>2' }), false)
    assert.equal(matchesColumnFilter({ n: 2 }, col, { kind: 'number', query: '>=2' }), true)
    assert.equal(matchesColumnFilter({ n: 8 }, col, { kind: 'number', query: '2..8' }), true)
    assert.equal(matchesColumnFilter({ n: 9 }, col, { kind: 'number', query: '2..8' }), false)
    assert.equal(matchesColumnFilter({ n: 99 }, col, { kind: 'number', query: '>' }), true)
    assert.equal(matchesColumnFilter({ n: 99 }, col, { kind: 'number', query: 'bad' }), false)
})

test('formatLocalDateKey and date filtering match inclusive local YYYY-MM-DD ranges', () => {
    const sample = new Date(2026, 5, 15, 14, 30, 0)
    assert.equal(formatLocalDateKey(sample), '2026-06-15')
    assert.equal(formatLocalDateKey(sample.getTime()), '2026-06-15')
    assert.equal(formatLocalDateKey('2026-06-15'), '2026-06-15')
    assert.equal(formatLocalDateKey(undefined), undefined)

    const col: TableColumnSpec<{ start?: number }> = { id: 'start', field: 'start', dataType: 'date' }
    const ts = new Date(2026, 5, 15, 12, 0, 0).getTime()
    assert.equal(matchesColumnFilter({ start: ts }, col, { kind: 'date', from: '2026-06-15', to: '2026-06-15' }), true)
    assert.equal(matchesColumnFilter({ start: ts }, col, { kind: 'date', from: '2026-06-16' }), false)
    assert.equal(matchesColumnFilter({ start: ts }, col, { kind: 'date', to: '2026-06-14' }), false)
    assert.equal(matchesColumnFilter({ start: undefined }, col, { kind: 'date', from: '2026-06-01' }), false)
})

test('text and select filtering support multi-token matching, list values, and __empty__', () => {
    interface Row {
        label: string
        milestone?: string
        assignees: string[]
    }
    const labelCol: TableColumnSpec<Row> = { id: 'label', field: 'label' }
    const msCol: TableColumnSpec<Row> = { id: 'milestone', field: 'milestone', filterEmptyLabel: 'not scheduled' }
    const assigneesCol: TableColumnSpec<Row> = { id: 'assignees', field: 'assignees', filterEmptyLabel: 'not assigned' }

    const rows: Row[] = [
        { label: 'Frame rigidness bug', milestone: 'Sprint 1', assignees: ['Ada', 'Linus'] },
        { label: 'Motor mount update', milestone: undefined, assignees: [] }
    ]

    assert.equal(matchesColumnFilter(rows[0] as Row, labelCol, { kind: 'text', query: 'bug frame' }), true)
    assert.equal(matchesColumnFilter(rows[1] as Row, labelCol, { kind: 'text', query: 'bug frame' }), false)

    assert.equal(matchesColumnFilter(rows[1] as Row, msCol, { kind: 'select', values: [EMPTY_FILTER_OPTION_VALUE] }), true)
    assert.equal(matchesColumnFilter(rows[0] as Row, msCol, { kind: 'select', values: [EMPTY_FILTER_OPTION_VALUE] }), false)
    assert.equal(matchesColumnFilter(rows[0] as Row, assigneesCol, { kind: 'select', values: ['Linus'] }), true)
    assert.equal(matchesColumnFilter(rows[1] as Row, assigneesCol, { kind: 'select', values: ['Linus'] }), false)

    const msOpts = collectColumnOptions(rows, msCol)
    assert.deepEqual(msOpts, [
        { value: 'Sprint 1', label: 'Sprint 1', count: 1 },
        { value: EMPTY_FILTER_OPTION_VALUE, label: 'not scheduled', count: 1 }
    ])
})

test('compareColumnValues, cycleSortState, and processTableRows enforce Collator order, Nullish-Always-Last, and tie stability', () => {
    assert.ok(compareColumnValues('#2', '#10', 'asc') < 0)
    assert.ok(compareColumnValues(undefined, 'Alpha', 'asc') > 0)
    assert.ok(compareColumnValues(undefined, 'Alpha', 'desc') > 0)
    assert.ok(compareColumnValues('', 'Alpha', 'desc') > 0)
    assert.ok(compareColumnValues([], 'Alpha', 'desc') > 0)

    let sort = cycleSortState(null, 'label')
    assert.deepEqual(sort, { columnId: 'label', direction: 'asc' })
    sort = cycleSortState(sort, 'label')
    assert.deepEqual(sort, { columnId: 'label', direction: 'desc' })
    sort = cycleSortState(sort, 'label')
    assert.equal(sort, null)
    assert.deepEqual(cycleSortState({ columnId: 'label', direction: 'desc' }, 'number'), {
        columnId: 'number',
        direction: 'asc'
    })

    interface Item {
        id: string
        score: number | undefined
        group: string
    }
    const items: Item[] = [
        { id: 'first', score: 10, group: 'A' },
        { id: 'empty', score: undefined, group: 'A' },
        { id: 'second', score: 10, group: 'B' },
        { id: 'high', score: 25, group: 'C' }
    ]
    const cols: TableColumnSpec<Item>[] = [
        { id: 'score', field: 'score', dataType: 'number' },
        { id: 'group', field: 'group', dataType: 'text' }
    ]

    const ascResult = processTableRows(items, cols, { sort: { columnId: 'score', direction: 'asc' } })
    assert.deepEqual(ascResult.rows.map(r => r.id), ['first', 'second', 'high', 'empty'])

    const descResult = processTableRows(items, cols, { sort: { columnId: 'score', direction: 'desc' } })
    assert.deepEqual(descResult.rows.map(r => r.id), ['high', 'first', 'second', 'empty'])
})

test('issue status filter helpers, URL state roundtrip, part counts, and milestone progress behave deterministically', () => {
    const issues = [
        makeIssue({ issueId: 'i1', state: 'open', partCount: 2 }),
        makeIssue({ issueId: 'i2', state: 'closed', partCount: 4 }),
        makeIssue({ issueId: 'i3', state: 'open', partCount: 1 })
    ]

    assert.deepEqual(buildIssueStatusFilterOptions(issues), [
        { value: 'open', label: 'Open', count: 2 },
        { value: 'closed', label: 'Closed', count: 1 }
    ])

    assert.deepEqual(resolveIssueStateFilterFromSearch(''), {
        status: { kind: 'select', values: ['open'] }
    })
    assert.deepEqual(resolveIssueStateFilterFromSearch('?state=closed&useEmulators=true'), {
        status: { kind: 'select', values: ['closed'] }
    })
    assert.deepEqual(resolveIssueStateFilterFromSearch('?state=all'), {})

    assert.equal(
        buildIssueStateSearch('?useEmulators=true&state=closed', { kind: 'select', values: ['open'] }),
        '?useEmulators=true'
    )
    assert.equal(
        buildIssueStateSearch('?useEmulators=true', { kind: 'select', values: ['closed'] }),
        '?useEmulators=true&state=closed'
    )
    assert.equal(
        buildIssueStateSearch('?useEmulators=true', undefined),
        '?useEmulators=true&state=all'
    )

    const partCounts = buildIssuePartCounts(
        issues,
        {
            i1: [{ text: 'one part' }, { text: 'two parts' }],
            i2: []
        },
        text => (text.includes('two') ? 2 : 1)
    )
    assert.deepEqual(partCounts, { i1: 3, i2: 4, i3: 1 })

    assert.equal(computeMilestoneProgress({ openIssueCount: 0, closedIssueCount: 0 }), 0)
    assert.equal(computeMilestoneProgress({ openIssueCount: 3, closedIssueCount: 1 }), 25)
    assert.equal(computeMilestoneProgress({ openIssueCount: 1, closedIssueCount: 2 }), 66)
    assert.equal(computeMilestoneProgress({ openIssueCount: 0, closedIssueCount: 5 }), 100)
})

test('Table SSR hides inline filter inputs by default, renders compact status/sort cues, and opens per-column filter popovers on demand', () => {
    const issues: IssueRead[] = [
        makeIssue({ issueId: 'i-open-2', number: 2, label: 'Second issue', state: 'open' }),
        makeIssue({ issueId: 'i-closed-1', number: 5, label: 'Closed issue', state: 'closed' }),
        makeIssue({ issueId: 'i-open-10', number: 10, label: 'Tenth issue', state: 'open' })
    ]

    const columns: Column<IssueRead>[] = [
        {
            id: 'drag',
            label: '',
            ariaLabel: 'Reorder',
            class: 'center nowrap',
            dataType: 'none',
            sortable: false,
            filterable: false,
            content: () => null
        },
        {
            id: 'number',
            label: '#',
            ariaLabel: 'Number',
            class: 'center nowrap',
            field: 'number',
            dataType: 'number',
            content: issue => React.createElement('span', { className: 'badge' }, issue.number)
        },
        {
            id: 'label',
            label: 'Label',
            class: 'left fill table-truncate-sm',
            field: 'label',
            dataType: 'text',
            content: issue => issue.label
        },
        {
            id: 'status',
            label: 'Status',
            class: 'center nowrap',
            field: 'state',
            dataType: 'enum',
            filterKind: 'select',
            filterShowCounts: true,
            filterAllLabel: `All (${issues.length})`,
            filterOptions: buildIssueStatusFilterOptions,
            content: issue => React.createElement(
                'span',
                { className: `state badge ${issue.state == 'open' ? 'red' : 'green'}` },
                issue.state
            )
        },
        {
            id: 'due',
            label: 'Due',
            class: 'center nowrap',
            field: 'created',
            dataType: 'date',
            content: () => '2026-12-05'
        },
        {
            id: 'actions',
            label: '🛠️',
            class: 'center',
            dataType: 'none',
            sortable: false,
            filterable: false,
            content: () => null
        }
    ]

    const IssueTable = Table as React.ComponentType<TableProps<IssueRead>>
    const openHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(
            StaticRouter,
            { location: '/products/prod-1/issues' },
            React.createElement(IssueTable, {
                columns,
                items: issues,
                rowKey: (issue: IssueRead) => issue.issueId,
                defaultSort: { columnId: 'number', direction: 'desc' },
                defaultFilters: { status: { kind: 'select', values: ['open'] } },
                emptyFilteredMessage: 'No matching issues.'
            })
        )
    )

    assert.ok(openHtml.includes('class="table-container"'))
    assert.ok(openHtml.includes('class="table-scroll-wrap"'))
    assert.ok(openHtml.includes('<th class="center nowrap" aria-label="Reorder"></th>'))
    assert.ok(openHtml.includes('<th class="center"><span class="table-header-label">🛠️</span></th>'))
    assert.ok(openHtml.includes('aria-sort="descending"'))
    assert.ok(openHtml.includes('aria-sort="none"'))
    assert.ok(openHtml.includes('>Status<'))
    assert.equal(openHtml.includes('table-filter-row'), false)
    assert.equal(openHtml.includes('table-filter-toolbar'), false)
    assert.equal(openHtml.includes('<select'), false)
    assert.equal(openHtml.includes('<input'), false)
    assert.equal(openHtml.includes('table-column-popover'), false)
    assert.ok(openHtml.includes('class="table-header-trigger is-sorted"'))
    assert.ok(openHtml.includes('class="table-header-trigger is-filtered"'))
    assert.ok(openHtml.includes('class="table-filter-active-icon"'))
    assert.ok(openHtml.includes('aria-haspopup="dialog"'))
    assert.ok(openHtml.includes('aria-expanded="false"'))
    assert.ok(openHtml.includes('<span class="state badge red">open</span>'))
    assert.equal(openHtml.includes('Closed issue'), false)
    assert.ok(openHtml.indexOf('Tenth issue') < openHtml.indexOf('Second issue'))

    const statusPopoverHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(
            StaticRouter,
            { location: '/products/prod-1/issues' },
            React.createElement(IssueTable, {
                columns,
                items: issues,
                rowKey: (issue: IssueRead) => issue.issueId,
                defaultSort: { columnId: 'number', direction: 'desc' },
                defaultFilters: { status: { kind: 'select', values: ['open'] } },
                defaultOpenColumnId: 'status'
            })
        )
    )

    assert.ok(statusPopoverHtml.includes('class="table-column-popover"'))
    assert.ok(statusPopoverHtml.includes('role="dialog"'))
    assert.ok(statusPopoverHtml.includes('aria-label="Status column options"'))
    assert.ok(statusPopoverHtml.includes('aria-expanded="true"'))
    assert.ok(statusPopoverHtml.includes('class="table-popover-sort-group"'))
    assert.ok(statusPopoverHtml.includes('All (3)'))
    assert.ok(statusPopoverHtml.includes('Open'))
    assert.ok(statusPopoverHtml.includes('>2<'))
    assert.ok(statusPopoverHtml.includes('Closed'))
    assert.ok(statusPopoverHtml.includes('>1<'))
    assert.ok(statusPopoverHtml.includes('>Clear filter<'))

    const textPopoverHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(
            StaticRouter,
            { location: '/products/prod-1/issues' },
            React.createElement(IssueTable, {
                columns,
                items: issues,
                rowKey: (issue: IssueRead) => issue.issueId,
                filters: { status: { kind: 'select', values: ['open'] } },
                defaultOpenColumnId: 'label'
            })
        )
    )
    assert.ok(textPopoverHtml.includes('type="search"'))
    assert.ok(textPopoverHtml.includes('class="table-filter-input"'))
    assert.ok(textPopoverHtml.includes('aria-label="Reset all filters"'))
    assert.ok(textPopoverHtml.includes('Reset all (1)'))

    const numberPopoverHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(
            StaticRouter,
            { location: '/products/prod-1/issues' },
            React.createElement(IssueTable, {
                columns,
                items: issues,
                rowKey: (issue: IssueRead) => issue.issueId,
                defaultOpenColumnId: 'number'
            })
        )
    )
    assert.ok(numberPopoverHtml.includes('inputMode="decimal"'))
    assert.ok(numberPopoverHtml.includes('table-filter-input--number'))

    const datePopoverHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(
            StaticRouter,
            { location: '/products/prod-1/issues' },
            React.createElement(IssueTable, {
                columns,
                items: issues,
                rowKey: (issue: IssueRead) => issue.issueId,
                defaultOpenColumnId: 'due'
            })
        )
    )
    assert.ok(datePopoverHtml.includes('class="table-filter-date-group"'))
    assert.ok(datePopoverHtml.includes('type="date"'))

    const emptyFilteredHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(
            StaticRouter,
            { location: '/products/prod-1/issues' },
            React.createElement(IssueTable, {
                columns,
                items: issues,
                rowKey: (issue: IssueRead) => issue.issueId,
                filters: { label: { kind: 'text', query: 'no-such-issue' } },
                emptyFilteredMessage: 'No matching issues.'
            })
        )
    )

    assert.ok(emptyFilteredHtml.includes('No matching issues.'))
    assert.ok(emptyFilteredHtml.includes('class="table-filter-reset-btn"'))
    assert.ok(emptyFilteredHtml.includes('>Reset filters<'))
    assert.equal(emptyFilteredHtml.includes('<select'), false)
    assert.equal(emptyFilteredHtml.includes('<input'), false)

    const progressHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(MilestoneProgressWidget, {
            milestone: {
                userId: 'u1',
                productId: 'p1',
                milestoneId: 'm1',
                created: 1,
                updated: 1,
                deleted: 0,
                label: 'M1',
                start: 1,
                end: 2,
                openIssueCount: 2,
                closedIssueCount: 2
            }
        })
    )
    assert.ok(progressHtml.includes('width:50%'))
})

test('computeColumnPopoverPosition clamps to viewport edges and flips above anchor near bottom', () => {
    const below = computeColumnPopoverPosition(
        { left: 100, top: 80, right: 180, bottom: 112, width: 80, height: 32 },
        { width: 232, height: 200 },
        { width: 1280, height: 720 }
    )
    assert.deepEqual(below, { left: 100, top: 116 })

    const rightEdge = computeColumnPopoverPosition(
        { left: 1180, top: 80, right: 1260, bottom: 112, width: 80, height: 32 },
        { width: 232, height: 200 },
        { width: 1280, height: 720 }
    )
    assert.deepEqual(rightEdge, { left: 1028, top: 116 })

    const leftEdge = computeColumnPopoverPosition(
        { left: -20, top: 80, right: 60, bottom: 112, width: 80, height: 32 },
        { width: 232, height: 200 },
        { width: 1280, height: 720 }
    )
    assert.deepEqual(leftEdge, { left: 8, top: 116 })

    const flipAbove = computeColumnPopoverPosition(
        { left: 200, top: 620, right: 280, bottom: 652, width: 80, height: 32 },
        { width: 232, height: 200 },
        { width: 1280, height: 720 }
    )
    assert.deepEqual(flipAbove, { left: 200, top: 416 })

    const shortViewport = computeColumnPopoverPosition(
        { left: 200, top: 80, right: 280, bottom: 112, width: 80, height: 32 },
        { width: 232, height: 220 },
        { width: 360, height: 260 }
    )
    assert.deepEqual(shortViewport, { left: 48, top: 32 })
})

test('Issue view removes Open/Closed header buttons, wires Status column, grouped planning & laptop-fit table contracts', () => {
    const root = resolveFrontendRoot()
    const productIssueSrc = fs.readFileSync(
        path.join(root, 'src', 'scripts', 'components', 'views', 'ProductIssue.tsx'),
        'utf8'
    )

    assert.equal(productIssueSrc.includes('?state=open'), false, 'ProductIssue.tsx should not contain ?state=open NavLink')
    assert.equal(productIssueSrc.includes('?state=closed'), false, 'ProductIssue.tsx should not contain ?state=closed NavLink')
    assert.equal(productIssueSrc.includes('issues.filter(issue => issue.state == state)'), false, 'ProductIssue.tsx should pass scoped issues to Table')
    assert.ok(productIssueSrc.includes("id: 'status'"), 'ProductIssue.tsx should define Status column')
    assert.ok(productIssueSrc.includes('filterOptions: buildIssueStatusFilterOptions'), 'ProductIssue.tsx should wire buildIssueStatusFilterOptions')
    assert.ok(productIssueSrc.includes('useIssueStateFilter('), 'ProductIssue.tsx should wire useIssueStateFilter')
    assert.ok(productIssueSrc.includes('items={activeIssues}'), 'ProductIssue.tsx should pass activeIssues to Table')
    assert.ok(productIssueSrc.includes('groups={tableGroups}'), 'ProductIssue.tsx should pass groups to Table')
    assert.ok(productIssueSrc.includes('hideEmptyGroupsOnFilter={false}'), 'ProductIssue.tsx should keep all milestone sections visible when filters are active')
    assert.ok(productIssueSrc.includes('emptyFilteredMessage: <em>No matching issues in this milestone.</em>'), 'ProductIssue.tsx should distinguish filtered-out milestone sections')
    assert.ok(productIssueSrc.includes('emptyFilteredMessage: <em>No matching backlog issues.</em>'), 'ProductIssue.tsx should distinguish filtered-out backlog section')
    assert.ok(productIssueSrc.includes('buildMilestoneIssueGroups('), 'ProductIssue.tsx should build milestone & backlog table groups')
    assert.ok(productIssueSrc.includes("className: 'is-backlog-group'"), 'ProductIssue.tsx should keep Backlog table group')
    assert.equal(productIssueSrc.includes('planning-scope-bar'), false, 'ProductIssue.tsx should not render filter chips bar above the table')
    assert.equal(productIssueSrc.includes('planning-scope-strip'), false, 'ProductIssue.tsx should not render filter chip strip above the table')
    assert.equal(productIssueSrc.includes('scopeTabItems'), false, 'ProductIssue.tsx should not define scope filter chip items')
    assert.equal(productIssueSrc.includes('<SignatureTabs'), false, 'ProductIssue.tsx should not render SignatureTabs filter chips above the table')
    assert.equal(productIssueSrc.includes('Issue grouping'), false, 'ProductIssue.tsx should not render Issue grouping toolbar group')
    assert.equal(productIssueSrc.includes("label='Grouped'"), false, 'ProductIssue.tsx should not render Grouped toggle button')
    assert.equal(productIssueSrc.includes("label='Flat'"), false, 'ProductIssue.tsx should not render Flat toggle button')
    assert.equal(productIssueSrc.includes('effectiveGroupMode'), false, 'ProductIssue.tsx should not switch between grouped and flat modes')
    assert.equal(productIssueSrc.includes('planningQuery.group'), false, 'ProductIssue.tsx should not read planningQuery.group')
    assert.equal(productIssueSrc.includes('showMilestoneColumn'), false, 'ProductIssue.tsx should not restore flat-only milestone column toggle')
    assert.equal(productIssueSrc.includes('<ToolbarGroup'), false, 'ProductIssue.tsx should not render ToolbarGroup after removing grouping toggles')
    assert.ok(productIssueSrc.includes('<ToolbarSpacer/>'), 'ProductIssue.tsx should use ToolbarSpacer to right-align the Overview sidebar toggle')
    assert.equal(productIssueSrc.includes("group: 'flat'"), false, 'ProductIssue.tsx should not set flat group mode')
    assert.ok(productIssueSrc.includes('const tableGroups: TableGroup<IssueRead>[] = planningSections.map('), 'ProductIssue.tsx should permanently keep grouped tableGroups')
    assert.equal(productIssueSrc.includes('selectedMilestone'), false, 'ProductIssue.tsx should not track selectedMilestone')
    assert.equal(productIssueSrc.includes('effectiveScope'), false, 'ProductIssue.tsx should not derive effectiveScope')
    assert.equal(productIssueSrc.includes('planning-milestone-banner'), false, 'ProductIssue.tsx should not render planning-milestone-banner')
    assert.equal(productIssueSrc.includes('Focus on '), false, 'ProductIssue.tsx should not render Focus group buttons')
    assert.equal(productIssueSrc.includes('>Focus<'), false, 'ProductIssue.tsx should not render Focus button text')
    assert.ok(productIssueSrc.includes('aria-label={`Delete milestone'), 'ProductIssue.tsx should keep Delete milestone action on milestone group')
    assert.ok(productIssueSrc.includes("const [stageScope, setStageScope] = useState<PlanningScope>('all')"), 'ProductIssue.tsx should keep stageScope local to PlanningOverviewStage')
    assert.ok(productIssueSrc.includes("className='table-assignees-list'"), 'ProductIssue.tsx should wrap assignees cleanly')
    assert.equal(productIssueSrc.includes("class: 'left nowrap assignees'"), false, 'ProductIssue.tsx should allow assignees to wrap')
    assert.equal(productIssueSrc.includes("id: 'actions'"), false, 'ProductIssue.tsx should not define an issue actions table column')
    assert.equal(productIssueSrc.includes('table-row-actions'), false, 'ProductIssue.tsx should not render table-row-actions buttons')
    assert.equal(productIssueSrc.includes('Close issue'), false, 'ProductIssue.tsx should not include Close issue row action')
    assert.equal(productIssueSrc.includes('Re-open issue'), false, 'ProductIssue.tsx should not include Re-open issue row action')
    assert.equal(productIssueSrc.includes('Delete issue'), false, 'ProductIssue.tsx should not include Delete issue row action')
    assert.equal(productIssueSrc.includes('Delete issue?'), false, 'ProductIssue.tsx should not render Delete issue confirm dialog')
    assert.equal(productIssueSrc.includes('IssueClient.deleteIssue'), false, 'ProductIssue.tsx should not delete issues directly')
    assert.equal(productIssueSrc.includes('CommentClient.addComment'), false, 'ProductIssue.tsx should not toggle issue state from table')

    assert.ok(productIssueSrc.includes('<PlanningOverviewStage'))
    assert.ok(productIssueSrc.includes("text: 'Chart view'"))
    assert.ok(productIssueSrc.includes('formatDate(new Date(milestone.start))'))
    assert.ok(productIssueSrc.includes('formatDate(new Date(milestone.end))'))

    const cssPaths: string[][] = [
        ['styles', 'elements', 'table.css'],
        ['styles', 'views', 'ProductIssue.css'],
        ['styles', 'views', 'ProductMember.css'],
        ['styles', 'views', 'User.css']
    ]
    for (const segments of cssPaths) {
        const css = fs.readFileSync(path.join(root, 'src', ...segments), 'utf8')
        assert.equal(css.includes(':nth-child('), false, `${segments.join('/')} must not use :nth-child`)
    }

    const tableCss = fs.readFileSync(path.join(root, 'src', 'styles', 'elements', 'table.css'), 'utf8')
    assert.equal(tableCss.includes('.table-filter-row'), false, 'table.css must remove inline .table-filter-row')
    assert.equal(tableCss.includes('.table-filter-toolbar'), false, 'table.css must remove inline .table-filter-toolbar')
    assert.equal(tableCss.includes('min-width: 100%;'), false, 'table.css should constrain table to width/max-width 100%')
    for (const token of [
        'width: 100%;',
        'max-width: 100%;',
        'container-type: inline-size;',
        '@container',
        '.table-column-popover',
        '.table-assignees-list',
        '.table-scroll-wrap',
        '.table-hide-lg',
        '.table-hide-md',
        '.table-hide-sm',
        '.table-hide-xs',
        '.table-hide-xxs',
        '.table-truncate-sm',
        'thead > tr:first-child > th:first-child'
    ]) {
        assert.ok(tableCss.includes(token), `table.css should include ${token}`)
    }

    const badgeCss = fs.readFileSync(path.join(root, 'src', 'styles', 'classes', 'badge.css'), 'utf8')
    assert.ok(badgeCss.includes('text-overflow: ellipsis;'))

    const productIssueCss = fs.readFileSync(path.join(root, 'src', 'styles', 'views', 'ProductIssue.css'), 'utf8')
    assert.ok(productIssueCss.includes('td.assignees .user-avatar'))
    assert.ok(productIssueCss.includes('main.view.product-issue th.planning-drag-col'))
    assert.ok(productIssueCss.includes('main.view.product-issue td.planning-drag-col'))
    assert.ok(productIssueCss.includes('main.view.product-issue th.planning-author-col'))
    assert.ok(productIssueCss.includes('main.view.product-issue td.planning-author-col'))
    assert.ok(productIssueCss.includes('.planning-drag-handle'))
    assert.ok(productIssueCss.includes('.planning-drag-handle > svg.editor-icon'))
    assert.equal(productIssueCss.includes('.planning-issue-author-wrap'), false, 'ProductIssue.css should remove .planning-issue-author-wrap')
    assert.ok(productIssueCss.includes('.planning-move-feedback'))
    assert.equal(productIssueCss.includes('.planning-move-feedback.is-success'), false, 'ProductIssue.css should not define a DnD success toast style')
    assert.equal(productIssueCss.includes('.planning-scope-bar'), false, 'ProductIssue.css should remove .planning-scope-bar')
    assert.equal(productIssueCss.includes('.planning-scope-strip'), false, 'ProductIssue.css should remove .planning-scope-strip')
    assert.equal(productIssueCss.includes('.planning-milestone-banner'), false, 'ProductIssue.css should remove .planning-milestone-banner')

    assert.ok(productIssueSrc.includes("id: 'drag'"), 'ProductIssue.tsx should define dedicated drag column')
    assert.ok(productIssueSrc.includes("ariaLabel: 'Reorder'"), 'ProductIssue.tsx should set ariaLabel Reorder on drag column')
    assert.ok(productIssueSrc.includes("class: 'center nowrap planning-drag-col'"), 'ProductIssue.tsx should style drag column with planning-drag-col')
    assert.ok(productIssueSrc.includes("class: 'center nowrap planning-author-col'"), 'ProductIssue.tsx should style author column with planning-author-col')
    assert.equal(productIssueSrc.includes('planning-issue-author-wrap'), false, 'ProductIssue.tsx should remove planning-issue-author-wrap')
    assert.ok(productIssueSrc.includes('canUserMoveIssues('), 'ProductIssue.tsx should gate drag-and-drop with canUserMoveIssues')
    assert.ok(productIssueSrc.includes('groupDrag={{'), 'ProductIssue.tsx should wire Table groupDrag options')
    assert.ok(productIssueSrc.includes('IssueClient.updateIssue('), 'ProductIssue.tsx should persist milestone changes via IssueClient.updateIssue')
    assert.ok(productIssueSrc.includes('<DragHandleIcon'), 'ProductIssue.tsx should render DragHandleIcon for movable rows')
    assert.ok(productIssueSrc.includes('planning-move-feedback is-error'), 'ProductIssue.tsx should render move error banner on failure')
    assert.equal(productIssueSrc.includes('buildIssueMovedStatusMessage'), false, 'ProductIssue.tsx should not show a success toast after drag-and-drop')
    assert.equal(productIssueSrc.includes("tone: 'success'"), false, 'ProductIssue.tsx should not trigger a success feedback banner after drag-and-drop')
    assert.equal(productIssueSrc.includes('buildIssueDropFeedbackLabel'), false, 'ProductIssue.tsx should not wire buildIssueDropFeedbackLabel')
    assert.equal(productIssueSrc.includes('getDropFeedbackLabel'), false, 'ProductIssue.tsx should not pass getDropFeedbackLabel to Table')

    const planningViewSrc = fs.readFileSync(path.join(root, 'src', 'scripts', 'functions', 'planningView.ts'), 'utf8')
    assert.equal(planningViewSrc.includes('buildIssueDropFeedbackLabel'), false, 'planningView.ts should remove buildIssueDropFeedbackLabel')

    const tableSrc = fs.readFileSync(path.join(root, 'src', 'scripts', 'components', 'widgets', 'Table.tsx'), 'utf8')
    for (const token of [
        'TableGroupDragOptions',
        'onDragStart',
        'onDragEnter',
        'onDragOver',
        'onDragLeave',
        'onDrop',
        'onDragEnd'
    ]) {
        assert.ok(tableSrc.includes(token), `Table.tsx should include ${token}`)
    }
    assert.equal(tableSrc.includes('table-group-drop-hint'), false, 'Table.tsx should not render a drop-hint badge in group target rows')
    assert.equal(tableSrc.includes('getDropFeedbackLabel'), false, 'Table.tsx should remove getDropFeedbackLabel from TableGroupDragOptions')
    assert.equal(tableSrc.includes('Drop here to move'), false, 'Table.tsx should not render fallback drop-hint text')
    for (const token of [
        '.is-draggable-row',
        '.is-dragging-row',
        '.is-drop-eligible',
        '.is-drop-target'
    ]) {
        assert.ok(tableCss.includes(token), `table.css should include ${token}`)
    }
    assert.equal(tableCss.includes('.table-group-drop-hint'), false, 'table.css should remove .table-group-drop-hint')
})
