export const EMPTY_FILTER_OPTION_VALUE = '__empty__'

export type TableScalar = string | number | boolean | Date | null | undefined
export type TableCellValue = TableScalar | readonly string[]
export type TableDataType = 'text' | 'number' | 'date' | 'enum' | 'list' | 'none'
export type TableFilterKind = 'auto' | 'text' | 'select' | 'number' | 'date'
export type ResolvedTableFilterKind = Exclude<TableFilterKind, 'auto'> | 'none'
export type SortDirection = 'asc' | 'desc'

export interface SortState {
    columnId: string
    direction: SortDirection
}

export interface ColumnFilterOption {
    value: string
    label: string
    count?: number
}

export type ColumnFilterValue =
    | { kind: 'text'; query: string }
    | { kind: 'select'; values: string[] }
    | { kind: 'number'; query?: string; min?: number; max?: number }
    | { kind: 'date'; from?: string; to?: string }

export type FilterState = Record<string, ColumnFilterValue | undefined>

export interface TableColumnSpec<T> {
    id?: string
    label?: unknown
    field?: keyof T
    accessor?: (item: T) => TableCellValue
    dataType?: TableDataType
    sortable?: boolean
    filterable?: boolean
    filterKind?: TableFilterKind
    filterPlaceholder?: string
    filterEmptyLabel?: string
    filterAllLabel?: string
    filterShowCounts?: boolean
    sortValue?: (item: T) => TableScalar
    filterValue?: (item: T) => TableCellValue
    comparator?: (a: T, b: T) => number
    filterPredicate?: (item: T, filter: ColumnFilterValue) => boolean
    filterOptions?: (items: readonly T[]) => ColumnFilterOption[]
}

export interface ResolvedColumnMeta<T> {
    id: string
    index: number
    dataType: TableDataType
    sortable: boolean
    filterable: boolean
    filterKind: ResolvedTableFilterKind
    column: TableColumnSpec<T>
}

export interface ProcessTableOptions {
    sort?: SortState | null
    filters?: FilterState
}

export interface ProcessedTableResult<T> {
    rows: T[]
    resolvedColumns: ResolvedColumnMeta<T>[]
    activeFilterCount: number
    facetOptionsByColumn: Record<string, ColumnFilterOption[]>
}

export interface TableGroupInput<T> {
    id: string
    items: readonly T[]
}

export interface ProcessedTableGroup<T> {
    id: string
    rows: T[]
    totalCount: number
}

export interface ProcessedGroupedTableResult<T> {
    groups: ProcessedTableGroup<T>[]
    resolvedColumns: ResolvedColumnMeta<T>[]
    activeFilterCount: number
    facetOptionsByColumn: Record<string, ColumnFilterOption[]>
    totalCount: number
    filteredCount: number
}

export interface ParsedNumberFilter {
    min?: number
    max?: number
    inclusiveMin?: boolean
    inclusiveMax?: boolean
    incomplete?: boolean
    invalid?: boolean
}

const TABLE_COLLATOR = new Intl.Collator(undefined, {
    numeric: true,
    sensitivity: 'base'
})

function slugifyLabel(raw: string): string {
    const slug = raw
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
    return slug
}

export function resolveColumnIds<T>(columns: readonly TableColumnSpec<T>[]): string[] {
    const used = new Map<string, number>()
    return columns.map((column, index) => {
        let base = ''
        if (typeof column.id === 'string' && column.id.trim()) {
            base = column.id.trim()
        } else if (column.field !== undefined) {
            base = String(column.field)
        } else if (typeof column.label === 'string') {
            base = slugifyLabel(column.label)
        }
        if (!base) {
            base = `col-${index}`
        }
        const seen = used.get(base) || 0
        used.set(base, seen + 1)
        return seen === 0 ? base : `${base}-${seen + 1}`
    })
}

export function getColumnSortValue<T>(column: TableColumnSpec<T>, item: T): TableScalar {
    if (column.sortValue) {
        return column.sortValue(item)
    }
    if (column.accessor) {
        const val = column.accessor(item)
        if (Array.isArray(val)) {
            return val.length > 0 ? [...val].sort(TABLE_COLLATOR.compare).join(', ') : ''
        }
        return val as TableScalar
    }
    if (column.field !== undefined) {
        const raw = item[column.field]
        if (Array.isArray(raw)) {
            return raw.length > 0 ? [...raw].map(String).sort(TABLE_COLLATOR.compare).join(', ') : ''
        }
        return raw as unknown as TableScalar
    }
    return undefined
}

export function getColumnFilterValue<T>(column: TableColumnSpec<T>, item: T): TableCellValue {
    if (column.filterValue) {
        return column.filterValue(item)
    }
    if (column.accessor) {
        return column.accessor(item)
    }
    if (column.field !== undefined) {
        return item[column.field] as unknown as TableCellValue
    }
    return undefined
}

export function isEmptyCellValue(value: unknown): boolean {
    if (value === null || value === undefined || value === '') {
        return true
    }
    if (typeof value === 'number') {
        return !Number.isFinite(value)
    }
    if (Array.isArray(value)) {
        return value.length === 0
    }
    return false
}

export function inferColumnMeta<T>(
    column: TableColumnSpec<T>,
    id: string,
    index: number,
    items: readonly T[]
): ResolvedColumnMeta<T> {
    const explicitNone = column.dataType === 'none'
    const hasSortSource = Boolean(
        column.comparator || column.sortValue || column.accessor || column.field !== undefined
    )
    const hasFilterSource = Boolean(
        column.filterPredicate ||
        column.filterValue ||
        column.filterOptions ||
        column.accessor ||
        column.field !== undefined
    )

    const sortable = column.sortable !== undefined
        ? column.sortable
        : (!explicitNone && hasSortSource)
    const filterable = column.filterable !== undefined
        ? column.filterable
        : (!explicitNone && hasFilterSource)

    let dataType: TableDataType = column.dataType || 'text'
    if (!column.dataType) {
        if (!sortable && !filterable) {
            dataType = 'none'
        } else {
            let inferred: TableDataType | undefined
            const sampleLimit = Math.min(items.length, 25)
            for (let i = 0; i < sampleLimit; i++) {
                const item = items[i]
                if (!item) {
                    continue
                }
                const sample = getColumnFilterValue(column, item)
                if (isEmptyCellValue(sample)) {
                    continue
                }
                if (Array.isArray(sample)) {
                    inferred = 'list'
                    break
                }
                if (sample instanceof Date) {
                    inferred = 'date'
                    break
                }
                if (typeof sample === 'number') {
                    inferred = 'number'
                    break
                }
                if (typeof sample === 'boolean') {
                    inferred = 'enum'
                    break
                }
                if (typeof sample === 'string') {
                    inferred = 'text'
                    break
                }
            }
            dataType = inferred || 'text'
        }
    }

    let filterKind: ResolvedTableFilterKind = 'none'
    if (filterable) {
        if (column.filterKind && column.filterKind !== 'auto') {
            filterKind = column.filterKind
        } else if (dataType === 'number') {
            filterKind = 'number'
        } else if (dataType === 'date') {
            filterKind = 'date'
        } else if (dataType === 'enum' || dataType === 'list') {
            filterKind = 'select'
        } else {
            filterKind = 'text'
        }
    }

    return {
        id,
        index,
        dataType,
        sortable,
        filterable,
        filterKind,
        column
    }
}

export function parseNumberFilterExpression(rawQuery: string): ParsedNumberFilter {
    const trimmed = rawQuery.trim()
    if (!trimmed) {
        return { incomplete: true }
    }

    if (/^(>=|<=|>|<|=)$/.test(trimmed)) {
        return { incomplete: true }
    }

    const rangeMatch = /^(-?\d+(?:\.\d+)?)\s*\.\.\s*(-?\d+(?:\.\d+)?)$/.exec(trimmed)
    if (rangeMatch) {
        const min = Number(rangeMatch[1])
        const max = Number(rangeMatch[2])
        if (Number.isFinite(min) && Number.isFinite(max)) {
            return { min, max, inclusiveMin: true, inclusiveMax: true }
        }
        return { invalid: true }
    }

    if (/^(-?\d+(?:\.\d+)?)\s*\.\.?\s*$/.test(trimmed)) {
        return { incomplete: true }
    }

    const opMatch = /^(>=|<=|>|<|=)\s*(-?\d+(?:\.\d+)?)$/.exec(trimmed)
    if (opMatch) {
        const op = opMatch[1]
        const num = Number(opMatch[2])
        if (!Number.isFinite(num)) {
            return { invalid: true }
        }
        if (op === '>=') {
            return { min: num, inclusiveMin: true }
        }
        if (op === '>') {
            return { min: num, inclusiveMin: false }
        }
        if (op === '<=') {
            return { max: num, inclusiveMax: true }
        }
        if (op === '<') {
            return { max: num, inclusiveMax: false }
        }
        return { min: num, max: num, inclusiveMin: true, inclusiveMax: true }
    }

    if (/^(?:>=|<=|>|<|=)\s*-?$/.test(trimmed)) {
        return { incomplete: true }
    }

    const exact = Number(trimmed)
    if (/^-?\d+(?:\.\d+)?$/.test(trimmed) && Number.isFinite(exact)) {
        return { min: exact, max: exact, inclusiveMin: true, inclusiveMax: true }
    }

    return { invalid: true }
}

export function formatLocalDateKey(value: unknown): string | undefined {
    if (value === null || value === undefined || value === '') {
        return undefined
    }
    if (typeof value === 'string') {
        const trimmed = value.trim()
        if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
            return trimmed
        }
        const parsed = Date.parse(trimmed)
        if (!Number.isFinite(parsed)) {
            return undefined
        }
        value = new Date(parsed)
    } else if (typeof value === 'number') {
        if (!Number.isFinite(value)) {
            return undefined
        }
        value = new Date(value)
    }

    if (value instanceof Date) {
        if (Number.isNaN(value.getTime())) {
            return undefined
        }
        const year = value.getFullYear()
        const month = String(value.getMonth() + 1).padStart(2, '0')
        const day = String(value.getDate()).padStart(2, '0')
        return `${year}-${month}-${day}`
    }

    return undefined
}

function compareNonEmptyValues(a: unknown, b: unknown): number {
    if (a instanceof Date && b instanceof Date) {
        return a.getTime() - b.getTime()
    }
    if (typeof a === 'number' && typeof b === 'number') {
        return a - b
    }
    if (typeof a === 'boolean' && typeof b === 'boolean') {
        return Number(a) - Number(b)
    }
    return TABLE_COLLATOR.compare(String(a), String(b))
}

export function compareColumnValues(
    a: unknown,
    b: unknown,
    direction: SortDirection = 'asc'
): number {
    const aEmpty = isEmptyCellValue(a)
    const bEmpty = isEmptyCellValue(b)
    if (aEmpty && bEmpty) {
        return 0
    }
    if (aEmpty) {
        return 1
    }
    if (bEmpty) {
        return -1
    }
    const cmp = compareNonEmptyValues(a, b)
    return direction === 'asc' ? cmp : -cmp
}

export function isFilterActive(filter: ColumnFilterValue | undefined): boolean {
    if (!filter) {
        return false
    }
    if (filter.kind === 'text') {
        return filter.query.trim().length > 0
    }
    if (filter.kind === 'select') {
        return filter.values.length > 0
    }
    if (filter.kind === 'number') {
        if (filter.min !== undefined || filter.max !== undefined) {
            return true
        }
        if (filter.query !== undefined) {
            const parsed = parseNumberFilterExpression(filter.query)
            return !parsed.incomplete
        }
        return false
    }
    if (filter.kind === 'date') {
        return Boolean((filter.from && filter.from.trim()) || (filter.to && filter.to.trim()))
    }
    return false
}

function matchesNumberConstraints(rawVal: unknown, parsed: ParsedNumberFilter): boolean {
    if (parsed.incomplete) {
        return true
    }
    if (parsed.invalid) {
        return false
    }
    if (typeof rawVal !== 'number' || !Number.isFinite(rawVal)) {
        return false
    }
    if (parsed.min !== undefined) {
        if (parsed.inclusiveMin === false) {
            if (!(rawVal > parsed.min)) {
                return false
            }
        } else if (!(rawVal >= parsed.min)) {
            return false
        }
    }
    if (parsed.max !== undefined) {
        if (parsed.inclusiveMax === false) {
            if (!(rawVal < parsed.max)) {
                return false
            }
        } else if (!(rawVal <= parsed.max)) {
            return false
        }
    }
    return true
}

export function matchesColumnFilter<T>(
    item: T,
    column: TableColumnSpec<T>,
    filter: ColumnFilterValue | undefined
): boolean {
    if (!filter || !isFilterActive(filter)) {
        return true
    }
    if (column.filterPredicate) {
        return column.filterPredicate(item, filter)
    }

    const rawVal = getColumnFilterValue(column, item)

    if (filter.kind === 'text') {
        const query = filter.query.trim().toLowerCase()
        if (!query) {
            return true
        }
        const tokens = query.split(/\s+/).filter(Boolean)
        const haystack = Array.isArray(rawVal)
            ? rawVal.map(String).join(' ').toLowerCase()
            : (isEmptyCellValue(rawVal) ? '' : String(rawVal).toLowerCase())
        return tokens.every(token => haystack.includes(token))
    }

    if (filter.kind === 'select') {
        if (filter.values.length === 0) {
            return true
        }
        if (isEmptyCellValue(rawVal)) {
            return filter.values.includes(EMPTY_FILTER_OPTION_VALUE)
        }
        if (Array.isArray(rawVal)) {
            return rawVal.some(entry => filter.values.includes(String(entry)))
        }
        return filter.values.includes(String(rawVal))
    }

    if (filter.kind === 'number') {
        if (filter.query !== undefined) {
            const parsed = parseNumberFilterExpression(filter.query)
            if (!matchesNumberConstraints(rawVal, parsed)) {
                return false
            }
        }
        if (filter.min !== undefined || filter.max !== undefined) {
            return matchesNumberConstraints(rawVal, {
                min: filter.min,
                max: filter.max,
                inclusiveMin: true,
                inclusiveMax: true
            })
        }
        return true
    }

    if (filter.kind === 'date') {
        const from = filter.from ? filter.from.trim() : ''
        const to = filter.to ? filter.to.trim() : ''
        if (!from && !to) {
            return true
        }
        const dateKey = formatLocalDateKey(rawVal)
        if (!dateKey) {
            return false
        }
        if (from && dateKey < from) {
            return false
        }
        if (to && dateKey > to) {
            return false
        }
        return true
    }

    return true
}

export function collectColumnOptions<T>(
    items: readonly T[],
    column: TableColumnSpec<T>
): ColumnFilterOption[] {
    if (column.filterOptions) {
        return column.filterOptions(items)
    }

    const counts = new Map<string, number>()
    let emptyCount = 0

    for (const item of items) {
        const raw = getColumnFilterValue(column, item)
        if (isEmptyCellValue(raw)) {
            emptyCount++
            continue
        }
        if (Array.isArray(raw)) {
            const seenInRow = new Set<string>()
            for (const entry of raw) {
                const key = String(entry)
                if (!key || seenInRow.has(key)) {
                    continue
                }
                seenInRow.add(key)
                counts.set(key, (counts.get(key) || 0) + 1)
            }
        } else {
            const key = String(raw)
            counts.set(key, (counts.get(key) || 0) + 1)
        }
    }

    const options: ColumnFilterOption[] = Array.from(counts.keys())
        .sort(TABLE_COLLATOR.compare)
        .map(value => ({
            value,
            label: value,
            count: counts.get(value)
        }))

    if (emptyCount > 0) {
        options.push({
            value: EMPTY_FILTER_OPTION_VALUE,
            label: column.filterEmptyLabel || 'None',
            count: emptyCount
        })
    }

    return options
}

export function cycleSortState(
    current: SortState | null | undefined,
    columnId: string
): SortState | null {
    if (!current || current.columnId !== columnId) {
        return { columnId, direction: 'asc' }
    }
    if (current.direction === 'asc') {
        return { columnId, direction: 'desc' }
    }
    return null
}

interface PreparedTableProcessing<T> {
    resolvedColumns: ResolvedColumnMeta<T>[]
    activeFilterCount: number
    activeFilters: Array<{ meta: ResolvedColumnMeta<T>; filter: ColumnFilterValue }>
    facetOptionsByColumn: Record<string, ColumnFilterOption[]>
    sortMeta?: ResolvedColumnMeta<T>
    sort?: SortState | null
}

function prepareTableProcessing<T>(
    allItems: readonly T[],
    columns: readonly TableColumnSpec<T>[],
    options: ProcessTableOptions
): PreparedTableProcessing<T> {
    const columnIds = resolveColumnIds(columns)
    const resolvedColumns = columns.map((column, index) =>
        inferColumnMeta(column, columnIds[index] || `col-${index}`, index, allItems)
    )

    const filters = options.filters || {}
    let activeFilterCount = 0
    const activeFilters: Array<{ meta: ResolvedColumnMeta<T>; filter: ColumnFilterValue }> = []

    for (const meta of resolvedColumns) {
        if (!meta.filterable) {
            continue
        }
        const filter = filters[meta.id]
        if (filter && isFilterActive(filter)) {
            activeFilterCount++
            activeFilters.push({ meta, filter })
        }
    }

    const facetOptionsByColumn: Record<string, ColumnFilterOption[]> = {}
    for (const meta of resolvedColumns) {
        if (meta.filterable && meta.filterKind === 'select') {
            facetOptionsByColumn[meta.id] = collectColumnOptions(allItems, meta.column)
        }
    }

    const sort = options.sort
    const sortMeta = sort
        ? resolvedColumns.find(meta => meta.id === sort.columnId && meta.sortable)
        : undefined

    return {
        resolvedColumns,
        activeFilterCount,
        activeFilters,
        facetOptionsByColumn,
        sortMeta,
        sort
    }
}

function applyFiltersAndSort<T>(
    items: readonly T[],
    prepared: PreparedTableProcessing<T>
): T[] {
    const { activeFilters, sortMeta, sort } = prepared

    const filtered = activeFilters.length === 0
        ? [...items]
        : items.filter(item =>
            activeFilters.every(({ meta, filter }) =>
                matchesColumnFilter(item, meta.column, filter)
            )
        )

    if (!sort || !sortMeta) {
        return filtered
    }

    const indexed = filtered.map((item, originalIndex) => ({ item, originalIndex }))
    indexed.sort((left, right) => {
        if (sortMeta.column.comparator) {
            const cmp = sortMeta.column.comparator(left.item, right.item)
            if (cmp !== 0) {
                return sort.direction === 'asc' ? cmp : -cmp
            }
            return left.originalIndex - right.originalIndex
        }
        const leftVal = getColumnSortValue(sortMeta.column, left.item)
        const rightVal = getColumnSortValue(sortMeta.column, right.item)
        const cmp = compareColumnValues(leftVal, rightVal, sort.direction)
        if (cmp !== 0) {
            return cmp
        }
        return left.originalIndex - right.originalIndex
    })

    return indexed.map(entry => entry.item)
}

export function processTableRows<T>(
    items: readonly T[],
    columns: readonly TableColumnSpec<T>[],
    options: ProcessTableOptions = {}
): ProcessedTableResult<T> {
    const prepared = prepareTableProcessing(items, columns, options)
    return {
        rows: applyFiltersAndSort(items, prepared),
        resolvedColumns: prepared.resolvedColumns,
        activeFilterCount: prepared.activeFilterCount,
        facetOptionsByColumn: prepared.facetOptionsByColumn
    }
}

export function processGroupedTableRows<T>(
    groups: readonly TableGroupInput<T>[],
    columns: readonly TableColumnSpec<T>[],
    options: ProcessTableOptions = {}
): ProcessedGroupedTableResult<T> {
    const allItems: T[] = []
    for (const group of groups) {
        for (const item of group.items) {
            allItems.push(item)
        }
    }

    const prepared = prepareTableProcessing(allItems, columns, options)
    let totalCount = 0
    let filteredCount = 0

    const processedGroups: ProcessedTableGroup<T>[] = groups.map(group => {
        const rows = applyFiltersAndSort(group.items, prepared)
        totalCount += group.items.length
        filteredCount += rows.length
        return {
            id: group.id,
            rows,
            totalCount: group.items.length
        }
    })

    return {
        groups: processedGroups,
        resolvedColumns: prepared.resolvedColumns,
        activeFilterCount: prepared.activeFilterCount,
        facetOptionsByColumn: prepared.facetOptionsByColumn,
        totalCount,
        filteredCount
    }
}

export function computeMilestoneProgress(milestone: {
    openIssueCount?: number
    closedIssueCount?: number
}): number {
    const open = Math.max(0, milestone.openIssueCount ?? 0)
    const closed = Math.max(0, milestone.closedIssueCount ?? 0)
    const total = open + closed
    if (total <= 0) {
        return 0
    }
    return Math.floor((closed / total) * 100)
}

export function buildIssuePartCounts<
    TIssue extends { issueId: string; partCount?: number },
    TComment extends { text: string }
>(
    issues: readonly TIssue[],
    commentsByIssueId: Record<string, readonly TComment[] | undefined> | undefined,
    countPartsInText: (text: string) => number
): Record<string, number> {
    const counts: Record<string, number> = {}
    for (const issue of issues) {
        const issueComments = commentsByIssueId ? commentsByIssueId[issue.issueId] : undefined
        if (issueComments && issueComments.length > 0) {
            let sum = 0
            for (const comment of issueComments) {
                sum += countPartsInText(comment.text)
            }
            counts[issue.issueId] = sum
        } else {
            counts[issue.issueId] = issue.partCount ?? 0
        }
    }
    return counts
}

export function buildIssueStatusFilterOptions(
    issues: readonly { state: string }[]
): ColumnFilterOption[] {
    let openCount = 0
    let closedCount = 0
    for (const issue of issues) {
        if (issue.state === 'open') {
            openCount++
        } else if (issue.state === 'closed') {
            closedCount++
        }
    }
    return [
        { value: 'open', label: 'Open', count: openCount },
        { value: 'closed', label: 'Closed', count: closedCount }
    ]
}

export function resolveIssueStateFilterFromSearch(search: string | undefined | null): FilterState {
    const stateParam = new URLSearchParams(search || '').get('state')
    if (stateParam === 'all') {
        return {}
    }
    if (stateParam === 'closed') {
        return {
            status: { kind: 'select', values: ['closed'] }
        }
    }
    return {
        status: { kind: 'select', values: ['open'] }
    }
}

export function buildIssueStateSearch(
    currentSearch: string | undefined | null,
    statusFilter: ColumnFilterValue | undefined
): string {
    const params = new URLSearchParams(currentSearch || '')
    if (
        statusFilter &&
        statusFilter.kind === 'select' &&
        statusFilter.values.length === 1
    ) {
        const single = statusFilter.values[0]
        if (single === 'closed') {
            params.set('state', 'closed')
        } else if (single === 'open') {
            params.delete('state')
        } else {
            params.set('state', 'all')
        }
    } else {
        params.set('state', 'all')
    }
    const serialized = params.toString()
    return serialized ? `?${serialized}` : ''
}
