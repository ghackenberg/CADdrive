import * as React from 'react'
import { useHistory } from 'react-router'

import { useDisplayLocation } from '../contexts/DisplayLocation'
import {
    buildIssueStateSearch,
    ColumnFilterOption,
    ColumnFilterValue,
    cycleSortState,
    FilterState,
    ProcessedTableGroup,
    processGroupedTableRows,
    processTableRows,
    ResolvedColumnMeta,
    resolveIssueStateFilterFromSearch,
    SortState,
    TableColumnSpec,
    TableGroupInput
} from '../functions/tableEngine'

export interface UseTableStateOptions<T = unknown> {
    sort?: SortState | null
    defaultSort?: SortState | null
    onSortChange?: (sort: SortState | null) => void
    filters?: FilterState
    defaultFilters?: FilterState
    onFiltersChange?: (filters: FilterState) => void
    groups?: readonly TableGroupInput<T>[]
}

export interface UseTableStateResult<T> {
    rows: T[]
    groupedRows?: ProcessedTableGroup<T>[]
    totalCount: number
    filteredCount: number
    resolvedColumns: ResolvedColumnMeta<T>[]
    sort: SortState | null
    filters: FilterState
    activeFilterCount: number
    facetOptionsByColumn: Record<string, ColumnFilterOption[]>
    toggleSort: (columnId: string) => void
    setSort: (sort: SortState | null) => void
    setColumnFilter: (columnId: string, value: ColumnFilterValue | undefined) => void
    clearFilters: () => void
}

function shouldDropFilterValue(value: ColumnFilterValue | undefined): boolean {
    if (!value) {
        return true
    }
    if (value.kind === 'text') {
        return value.query.length === 0
    }
    if (value.kind === 'select') {
        return value.values.length === 0
    }
    if (value.kind === 'number') {
        return (value.query === undefined || value.query.length === 0) &&
            value.min === undefined &&
            value.max === undefined
    }
    if (value.kind === 'date') {
        return !value.from && !value.to
    }
    return false
}

export function useTableState<T>(
    items: readonly T[] | undefined,
    columns: readonly TableColumnSpec<T>[],
    options: UseTableStateOptions<T> = {}
): UseTableStateResult<T> {
    const isSortControlled = options.sort !== undefined
    const isFiltersControlled = options.filters !== undefined

    const [internalSort, setInternalSort] = React.useState<SortState | null>(
        () => options.defaultSort ?? null
    )
    const [internalFilters, setInternalFilters] = React.useState<FilterState>(
        () => options.defaultFilters ?? {}
    )

    const activeSort = isSortControlled ? (options.sort ?? null) : internalSort
    const activeFilters = isFiltersControlled ? (options.filters || {}) : internalFilters

    const onSortChangeRef = React.useRef(options.onSortChange)
    onSortChangeRef.current = options.onSortChange

    const onFiltersChangeRef = React.useRef(options.onFiltersChange)
    onFiltersChangeRef.current = options.onFiltersChange

    const activeSortRef = React.useRef(activeSort)
    activeSortRef.current = activeSort

    const activeFiltersRef = React.useRef(activeFilters)
    activeFiltersRef.current = activeFilters

    const toggleSort = React.useCallback((columnId: string) => {
        const nextSort = cycleSortState(activeSortRef.current, columnId)
        if (!isSortControlled) {
            setInternalSort(nextSort)
        }
        onSortChangeRef.current?.(nextSort)
    }, [isSortControlled])

    const setSort = React.useCallback((nextSort: SortState | null) => {
        if (!isSortControlled) {
            setInternalSort(nextSort)
        }
        onSortChangeRef.current?.(nextSort)
    }, [isSortControlled])

    const setColumnFilter = React.useCallback((
        columnId: string,
        value: ColumnFilterValue | undefined
    ) => {
        const nextFilters: FilterState = { ...activeFiltersRef.current }
        if (shouldDropFilterValue(value)) {
            delete nextFilters[columnId]
        } else {
            nextFilters[columnId] = value
        }
        if (!isFiltersControlled) {
            setInternalFilters(nextFilters)
        }
        onFiltersChangeRef.current?.(nextFilters)
    }, [isFiltersControlled])

    const clearFilters = React.useCallback(() => {
        const nextFilters: FilterState = {}
        if (!isFiltersControlled) {
            setInternalFilters(nextFilters)
        }
        onFiltersChangeRef.current?.(nextFilters)
    }, [isFiltersControlled])

    const grouped = options.groups

    const processed = React.useMemo(() => {
        if (grouped) {
            const result = processGroupedTableRows(grouped, columns, { sort: activeSort, filters: activeFilters })
            return {
                rows: result.groups.flatMap(group => group.rows),
                groupedRows: result.groups,
                totalCount: result.totalCount,
                filteredCount: result.filteredCount,
                resolvedColumns: result.resolvedColumns,
                activeFilterCount: result.activeFilterCount,
                facetOptionsByColumn: result.facetOptionsByColumn
            }
        }
        const safeItems = items || []
        const result = processTableRows(safeItems, columns, { sort: activeSort, filters: activeFilters })
        return {
            rows: result.rows,
            groupedRows: undefined,
            totalCount: safeItems.length,
            filteredCount: result.rows.length,
            resolvedColumns: result.resolvedColumns,
            activeFilterCount: result.activeFilterCount,
            facetOptionsByColumn: result.facetOptionsByColumn
        }
    }, [grouped, items, columns, activeSort, activeFilters])

    return {
        rows: processed.rows,
        groupedRows: processed.groupedRows,
        totalCount: processed.totalCount,
        filteredCount: processed.filteredCount,
        resolvedColumns: processed.resolvedColumns,
        sort: activeSort,
        filters: activeFilters,
        activeFilterCount: processed.activeFilterCount,
        facetOptionsByColumn: processed.facetOptionsByColumn,
        toggleSort,
        setSort,
        setColumnFilter,
        clearFilters
    }
}

export interface UseIssueStateFilterResult {
    filters: FilterState
    onFiltersChange: (nextFilters: FilterState) => void
}

export function useIssueStateFilter(scopeKey: string): UseIssueStateFilterResult {
    const history = useHistory()
    const { pathname, search, hash, state } = useDisplayLocation()

    const [filters, setFilters] = React.useState<FilterState>(
        () => resolveIssueStateFilterFromSearch(search)
    )

    const prevScopeRef = React.useRef(scopeKey)
    const prevSearchRef = React.useRef(search)

    React.useEffect(() => {
        if (prevScopeRef.current !== scopeKey) {
            prevScopeRef.current = scopeKey
            prevSearchRef.current = search
            setFilters(resolveIssueStateFilterFromSearch(search))
            return
        }
        if (prevSearchRef.current !== search) {
            prevSearchRef.current = search
            const urlStatus = resolveIssueStateFilterFromSearch(search)['status']
            setFilters(prev => {
                const next: FilterState = { ...prev }
                if (urlStatus) {
                    next['status'] = urlStatus
                } else {
                    delete next['status']
                }
                return next
            })
        }
    }, [scopeKey, search])

    const onFiltersChange = React.useCallback((nextFilters: FilterState) => {
        setFilters(nextFilters)
        const nextSearch = buildIssueStateSearch(search, nextFilters['status'])
        if (nextSearch !== (search || '')) {
            prevSearchRef.current = nextSearch
            history.replace({
                pathname,
                search: nextSearch,
                hash,
                state
            })
        }
    }, [history, pathname, search, hash, state])

    return {
        filters,
        onFiltersChange
    }
}
