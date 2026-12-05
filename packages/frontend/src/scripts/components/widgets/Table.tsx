import * as React from 'react'

import {
    ColumnFilterOption,
    ColumnFilterValue,
    FilterState,
    SortState,
    TableColumnSpec
} from '../../functions/tableEngine'
import { useTableState } from '../../hooks/useTableState'
import {
    CloseIcon,
    FilterIcon,
    SortAscIcon,
    SortDescIcon,
    SortNeutralIcon
} from '../icons/EditorIcons'

export type { ColumnFilterOption, ColumnFilterValue, FilterState, SortState }

export interface Column<T> extends TableColumnSpec<T> {
    class?: string
    hideClass?: string
    label: React.ReactNode
    content: (item: T, index: number) => React.ReactNode
}

export interface TableProps<T> {
    columns: Column<T>[]
    items: T[] | undefined
    rowKey?: (item: T, index: number) => string | number
    onMouseOver?: (item: T) => void
    onMouseOut?: (item: T) => void
    onClick?: (item: T) => void
    enableSorting?: boolean
    enableFiltering?: boolean
    defaultSort?: SortState | null
    sort?: SortState | null
    onSortChange?: (sort: SortState | null) => void
    defaultFilters?: FilterState
    filters?: FilterState
    onFiltersChange?: (filters: FilterState) => void
    filterRowMode?: 'always' | 'collapsible'
    emptyMessage?: React.ReactNode
    emptyFilteredMessage?: React.ReactNode
}

function joinClasses(...parts: Array<string | undefined | false>): string | undefined {
    const tokens = parts.map(part => (part ? part.trim() : '')).filter(Boolean)
    return tokens.length > 0 ? tokens.join(' ') : undefined
}

function getColumnAriaLabel<T>(column: Column<T>, fallbackId: string): string {
    return typeof column.label === 'string' && column.label.trim()
        ? column.label.trim()
        : fallbackId
}

function formatNumberFilterInput(filter: ColumnFilterValue | undefined): string {
    if (!filter || filter.kind !== 'number') {
        return ''
    }
    if (filter.query !== undefined) {
        return filter.query
    }
    if (filter.min !== undefined && filter.max !== undefined) {
        return filter.min === filter.max ? String(filter.min) : `${filter.min}..${filter.max}`
    }
    if (filter.min !== undefined) {
        return `>=${filter.min}`
    }
    if (filter.max !== undefined) {
        return `<=${filter.max}`
    }
    return ''
}

export const Table = <T,>(props: TableProps<T>) => {
    const enableSorting = props.enableSorting !== false
    const enableFiltering = props.enableFiltering !== false
    const filterRowMode = props.filterRowMode || 'always'

    const {
        rows,
        resolvedColumns,
        sort,
        filters,
        activeFilterCount,
        facetOptionsByColumn,
        toggleSort,
        setColumnFilter,
        clearFilters
    } = useTableState(props.items, props.columns, {
        sort: props.sort,
        defaultSort: props.defaultSort,
        onSortChange: props.onSortChange,
        filters: props.filters,
        defaultFilters: props.defaultFilters,
        onFiltersChange: props.onFiltersChange
    })

    const [filtersExpanded, setFiltersExpanded] = React.useState(false)

    const hasFilterableColumn = enableFiltering && resolvedColumns.some(meta => meta.filterable)
    const showFilterRow = hasFilterableColumn && (filterRowMode !== 'collapsible' || filtersExpanded)
    const clearButtonColumnIndex = resolvedColumns.reduce(
        (acc, meta, idx) => (!meta.filterable ? idx : acc),
        -1
    )

    const onMouseOver = props.onMouseOver
    const onMouseOut = props.onMouseOut
    const onClick = props.onClick

    const hasItems = Array.isArray(props.items)
    const totalCount = hasItems && props.items ? props.items.length : 0

    return (
        <div className='table-container'>
            {hasFilterableColumn && filterRowMode === 'collapsible' && (
                <div className='table-filter-toolbar'>
                    <button
                        type='button'
                        className={`table-filter-toggle-btn${filtersExpanded ? ' is-open' : ''}`}
                        aria-expanded={filtersExpanded}
                        onClick={() => setFiltersExpanded(prev => !prev)}
                    >
                        <FilterIcon size={14}/>
                        <span>Filter{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}</span>
                    </button>
                    {activeFilterCount > 0 && (
                        <button
                            type='button'
                            className='table-filter-reset-btn'
                            onClick={clearFilters}
                        >
                            Reset filters
                        </button>
                    )}
                </div>
            )}
            <div className='table-scroll-wrap'>
                <table>
                    <thead>
                        <tr className='table-header-row'>
                            {props.columns.map((column, index) => {
                                const meta = resolvedColumns[index]
                                const columnId = meta ? meta.id : `col-${index}`
                                const isSortable = enableSorting && Boolean(meta && meta.sortable)
                                const isSorted = isSortable && sort?.columnId === columnId
                                const ariaSort: React.AriaAttributes['aria-sort'] = isSortable
                                    ? (isSorted ? (sort?.direction === 'asc' ? 'ascending' : 'descending') : 'none')
                                    : undefined
                                const cellClass = joinClasses(column.class, column.hideClass)
                                const labelText = getColumnAriaLabel(column, columnId)

                                return (
                                    <th
                                        key={`head-cell-${columnId}`}
                                        className={cellClass}
                                        aria-sort={ariaSort}
                                    >
                                        {isSortable ? (
                                            <button
                                                type='button'
                                                className={`table-sort-trigger${isSorted ? ' is-sorted' : ''}`}
                                                aria-label={`Sort by ${labelText}`}
                                                onClick={() => toggleSort(columnId)}
                                            >
                                                <span className='table-header-label'>{column.label}</span>
                                                <span className='table-sort-icon' aria-hidden='true'>
                                                    {isSorted ? (
                                                        sort?.direction === 'asc' ? (
                                                            <SortAscIcon size={14}/>
                                                        ) : (
                                                            <SortDescIcon size={14}/>
                                                        )
                                                    ) : (
                                                        <SortNeutralIcon size={14}/>
                                                    )}
                                                </span>
                                            </button>
                                        ) : (
                                            column.label
                                        )}
                                    </th>
                                )
                            })}
                        </tr>
                        {showFilterRow && (
                            <tr className='table-filter-row'>
                                {props.columns.map((column, index) => {
                                    const meta = resolvedColumns[index]
                                    const columnId = meta ? meta.id : `col-${index}`
                                    const cellClass = joinClasses(column.class, column.hideClass)
                                    const labelText = getColumnAriaLabel(column, columnId)
                                    const currentFilter = filters[columnId]

                                    if (!meta || !meta.filterable || meta.filterKind === 'none') {
                                        return (
                                            <th key={`filter-cell-${columnId}`} className={cellClass}>
                                                {activeFilterCount > 0 && index === clearButtonColumnIndex ? (
                                                    <button
                                                        type='button'
                                                        className='table-filter-clear-btn'
                                                        title='Reset all filters'
                                                        aria-label='Reset all filters'
                                                        onClick={clearFilters}
                                                    >
                                                        <CloseIcon size={14}/>
                                                    </button>
                                                ) : null}
                                            </th>
                                        )
                                    }

                                    if (meta.filterKind === 'select') {
                                        const selectFilter = currentFilter && currentFilter.kind === 'select'
                                            ? currentFilter
                                            : undefined
                                        const selectedValue = selectFilter && selectFilter.values.length > 0
                                            ? (selectFilter.values[0] || '')
                                            : ''
                                        const options = facetOptionsByColumn[columnId] || []
                                        const hasSelectedInOptions = !selectedValue ||
                                            options.some(option => option.value === selectedValue)

                                        return (
                                            <th key={`filter-cell-${columnId}`} className={cellClass}>
                                                <select
                                                    className='table-filter-select'
                                                    value={selectedValue}
                                                    aria-label={`Filter ${labelText}`}
                                                    onChange={event => {
                                                        const nextVal = event.target.value
                                                        setColumnFilter(
                                                            columnId,
                                                            nextVal ? { kind: 'select', values: [nextVal] } : undefined
                                                        )
                                                    }}
                                                >
                                                    <option value=''>{column.filterAllLabel || 'All'}</option>
                                                    {options.map(option => (
                                                        <option key={option.value} value={option.value}>
                                                            {column.filterShowCounts && option.count !== undefined
                                                                ? `${option.label} (${option.count})`
                                                                : option.label}
                                                        </option>
                                                    ))}
                                                    {!hasSelectedInOptions && (
                                                        <option value={selectedValue}>{selectedValue}</option>
                                                    )}
                                                </select>
                                            </th>
                                        )
                                    }

                                    if (meta.filterKind === 'number') {
                                        const numberValue = formatNumberFilterInput(currentFilter)
                                        return (
                                            <th key={`filter-cell-${columnId}`} className={cellClass}>
                                                <input
                                                    type='text'
                                                    inputMode='decimal'
                                                    size={6}
                                                    className='table-filter-input table-filter-input--number'
                                                    value={numberValue}
                                                    placeholder={column.filterPlaceholder || 'e.g. >2'}
                                                    aria-label={`Filter ${labelText}`}
                                                    onChange={event => {
                                                        const nextQuery = event.target.value
                                                        setColumnFilter(
                                                            columnId,
                                                            nextQuery ? { kind: 'number', query: nextQuery } : undefined
                                                        )
                                                    }}
                                                />
                                            </th>
                                        )
                                    }

                                    if (meta.filterKind === 'date') {
                                        const dateFilter = currentFilter && currentFilter.kind === 'date'
                                            ? currentFilter
                                            : undefined
                                        const fromVal = dateFilter?.from || ''
                                        const toVal = dateFilter?.to || ''
                                        return (
                                            <th key={`filter-cell-${columnId}`} className={cellClass}>
                                                <div className='table-filter-date-group'>
                                                    <input
                                                        type='date'
                                                        className='table-filter-input table-filter-date-input'
                                                        value={fromVal}
                                                        title='From date'
                                                        aria-label={`Filter ${labelText} from`}
                                                        onChange={event => {
                                                            const nextFrom = event.target.value
                                                            setColumnFilter(
                                                                columnId,
                                                                (nextFrom || toVal)
                                                                    ? { kind: 'date', from: nextFrom || undefined, to: toVal || undefined }
                                                                    : undefined
                                                            )
                                                        }}
                                                    />
                                                    <input
                                                        type='date'
                                                        className='table-filter-input table-filter-date-input'
                                                        value={toVal}
                                                        title='To date'
                                                        aria-label={`Filter ${labelText} to`}
                                                        onChange={event => {
                                                            const nextTo = event.target.value
                                                            setColumnFilter(
                                                                columnId,
                                                                (fromVal || nextTo)
                                                                    ? { kind: 'date', from: fromVal || undefined, to: nextTo || undefined }
                                                                    : undefined
                                                            )
                                                        }}
                                                    />
                                                </div>
                                            </th>
                                        )
                                    }

                                    const textValue = currentFilter && currentFilter.kind === 'text'
                                        ? currentFilter.query
                                        : ''
                                    return (
                                        <th key={`filter-cell-${columnId}`} className={cellClass}>
                                            <input
                                                type='search'
                                                size={10}
                                                className='table-filter-input'
                                                value={textValue}
                                                placeholder={column.filterPlaceholder || 'Filter...'}
                                                aria-label={`Filter ${labelText}`}
                                                onChange={event => {
                                                    const nextQuery = event.target.value
                                                    setColumnFilter(
                                                        columnId,
                                                        nextQuery ? { kind: 'text', query: nextQuery } : undefined
                                                    )
                                                }}
                                            />
                                        </th>
                                    )
                                })}
                            </tr>
                        )}
                    </thead>
                    <tbody>
                        {hasItems && rows.map((item, itemIndex) => {
                            const key = props.rowKey ? props.rowKey(item, itemIndex) : `body-row-${itemIndex}`
                            return (
                                <tr
                                    key={key}
                                    onMouseOver={onMouseOver ? () => onMouseOver(item) : undefined}
                                    onMouseOut={onMouseOut ? () => onMouseOut(item) : undefined}
                                    onClick={onClick ? () => onClick(item) : undefined}
                                    style={{ cursor: onClick ? 'pointer' : 'default' }}
                                >
                                    {props.columns.map((column, columnIndex) => {
                                        const meta = resolvedColumns[columnIndex]
                                        const columnId = meta ? meta.id : `col-${columnIndex}`
                                        const cellClass = joinClasses(column.class, column.hideClass)
                                        return (
                                            <td key={`body-cell-${columnId}`} className={cellClass}>
                                                {column.content(item, itemIndex)}
                                            </td>
                                        )
                                    })}
                                </tr>
                            )
                        })}
                        {hasItems && totalCount === 0 && (
                            <tr>
                                <td colSpan={props.columns.length} className='center'>
                                    {props.emptyMessage !== undefined ? props.emptyMessage : <em>Empty</em>}
                                </td>
                            </tr>
                        )}
                        {hasItems && totalCount > 0 && rows.length === 0 && (
                            <tr className='table-empty-filtered-row'>
                                <td colSpan={props.columns.length} className='center table-empty-filtered'>
                                    <div className='table-empty-filtered-content'>
                                        <span>
                                            {props.emptyFilteredMessage !== undefined
                                                ? props.emptyFilteredMessage
                                                : 'No matching entries.'}
                                        </span>
                                        <button
                                            type='button'
                                            className='table-filter-reset-btn'
                                            onClick={clearFilters}
                                        >
                                            Reset filters
                                        </button>
                                    </div>
                                </td>
                            </tr>
                        )}
                        {props.items === undefined && (
                            <tr>
                                <td colSpan={props.columns.length} className='center'>
                                    <em>Loading...</em>
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>
        </div>
    )
}
