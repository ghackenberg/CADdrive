import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as path from 'node:path'
import test from 'node:test'

import * as React from 'react'
import { StaticRouter } from 'react-router-dom'

import * as ReactDOMServer from 'react-dom/server'

import { IssueRead } from 'productboard-common'

import { MilestoneProgressWidget } from '../src/scripts/components/widgets/MilestoneProgress'
import { Column, Table, TableProps } from '../src/scripts/components/widgets/Table'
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

test('Table SSR renders Status column with counts, badge styles, aria-sort, and empty-filtered Reset button', () => {
    const issues: IssueRead[] = [
        makeIssue({ issueId: 'i-open-2', number: 2, label: 'Second issue', state: 'open' }),
        makeIssue({ issueId: 'i-closed-1', number: 5, label: 'Closed issue', state: 'closed' }),
        makeIssue({ issueId: 'i-open-10', number: 10, label: 'Tenth issue', state: 'open' })
    ]

    const columns: Column<IssueRead>[] = [
        {
            id: 'number',
            label: '#',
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

    assert.ok(openHtml.includes('class="table-scroll-wrap"'))
    assert.ok(openHtml.includes('aria-sort="descending"'))
    assert.ok(openHtml.includes('aria-sort="none"'))
    assert.ok(openHtml.includes('>Status<'))
    assert.ok(openHtml.includes('<option value="">All (3)</option>'))
    assert.ok(
        /<option[^>]*value="open"[^>]*selected=""[^>]*>Open \(2\)<\/option>/.test(openHtml) ||
        /<option[^>]*selected=""[^>]*value="open"[^>]*>Open \(2\)<\/option>/.test(openHtml)
    )
    assert.ok(openHtml.includes('<option value="closed">Closed (1)</option>'))
    assert.ok(openHtml.includes('<span class="state badge red">open</span>'))
    assert.equal(openHtml.includes('Closed issue'), false)
    assert.ok(openHtml.includes('aria-label="Reset all filters"'))
    assert.ok(openHtml.indexOf('Tenth issue') < openHtml.indexOf('Second issue'))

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
    assert.ok(emptyFilteredHtml.includes('<select class="table-filter-select"'))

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

test('Issue views remove Open/Closed header buttons, wire Status column, and remove :nth-child column-hiding CSS', () => {
    const root = resolveFrontendRoot()
    const productIssueSrc = fs.readFileSync(
        path.join(root, 'src', 'scripts', 'components', 'views', 'ProductIssue.tsx'),
        'utf8'
    )
    const milestoneIssueSrc = fs.readFileSync(
        path.join(root, 'src', 'scripts', 'components', 'views', 'ProductMilestoneIssue.tsx'),
        'utf8'
    )

    for (const [name, src] of [
        ['ProductIssue.tsx', productIssueSrc],
        ['ProductMilestoneIssue.tsx', milestoneIssueSrc]
    ] as const) {
        assert.equal(src.includes('?state=open'), false, `${name} should not contain ?state=open NavLink`)
        assert.equal(src.includes('?state=closed'), false, `${name} should not contain ?state=closed NavLink`)
        assert.equal(src.includes('issues.filter(issue => issue.state == state)'), false, `${name} should pass all issues to Table`)
        assert.ok(src.includes("id: 'status'"), `${name} should define Status column`)
        assert.ok(src.includes('filterOptions: buildIssueStatusFilterOptions'), `${name} should wire buildIssueStatusFilterOptions`)
        assert.ok(src.includes('useIssueStateFilter('), `${name} should wire useIssueStateFilter`)
        assert.ok(src.includes('items={issues}'), `${name} should pass unfiltered issues to Table`)
    }

    assert.ok(productIssueSrc.includes('<IssuesOverviewChart'))
    assert.ok(productIssueSrc.includes("text: 'Chart view'"))

    const cssPaths: string[][] = [
        ['styles', 'elements', 'table.css'],
        ['styles', 'views', 'ProductIssue.css'],
        ['styles', 'views', 'ProductMilestoneIssue.css'],
        ['styles', 'views', 'ProductMember.css'],
        ['styles', 'views', 'ProductMilestone.css'],
        ['styles', 'views', 'User.css']
    ]
    for (const segments of cssPaths) {
        const css = fs.readFileSync(path.join(root, 'src', ...segments), 'utf8')
        assert.equal(css.includes(':nth-child('), false, `${segments.join('/')} must not use :nth-child`)
    }

    const tableCss = fs.readFileSync(path.join(root, 'src', 'styles', 'elements', 'table.css'), 'utf8')
    for (const token of [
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

    const productIssueCss = fs.readFileSync(path.join(root, 'src', 'styles', 'views', 'ProductIssue.css'), 'utf8')
    const milestoneIssueCss = fs.readFileSync(path.join(root, 'src', 'styles', 'views', 'ProductMilestoneIssue.css'), 'utf8')
    assert.ok(productIssueCss.includes('td.assignees .user-avatar'))
    assert.ok(milestoneIssueCss.includes('td.assignees .user-avatar'))
})
