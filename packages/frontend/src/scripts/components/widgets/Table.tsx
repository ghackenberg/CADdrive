import * as React from 'react'

import {
    ColumnFilterOption,
    ColumnFilterValue,
    FilterState,
    ResolvedColumnMeta,
    SortDirection,
    SortState,
    TableColumnSpec
} from '../../functions/tableEngine'
import { useTableState } from '../../hooks/useTableState'
import {
    CheckIcon,
    ChevronDownIcon,
    ChevronRightIcon,
    CloseIcon,
    FilterIcon,
    SortAscIcon,
    SortDescIcon
} from '../icons/EditorIcons'

export type { ColumnFilterOption, ColumnFilterValue, FilterState, SortState }

export interface Column<T> extends TableColumnSpec<T> {
    class?: string
    hideClass?: string
    ariaLabel?: string
    label: React.ReactNode
    content: (item: T, index: number) => React.ReactNode
}

export interface TableGroup<T> {
    id: string
    label: React.ReactNode
    items: readonly T[]
    badge?: React.ReactNode
    meta?: React.ReactNode
    progress?: React.ReactNode
    actions?: React.ReactNode
    emptyMessage?: React.ReactNode
    emptyFilteredMessage?: React.ReactNode
    className?: string
    ariaLabel?: string
}

export interface TableGroupDragOptions<T> {
    enabled?: boolean
    canDragItem?: (item: T, sourceGroupId: string) => boolean
    canDropOnGroup?: (item: T, sourceGroupId: string, targetGroupId: string) => boolean
    getDropFeedbackLabel?: (item: T, sourceGroupId: string, targetGroupId: string) => string
    getRowClassName?: (item: T, groupId: string) => string | undefined
    onDropItem?: (item: T, sourceGroupId: string, targetGroupId: string) => void
}

export const TABLE_GROUP_DRAG_MIME = 'application/x-caddrive-table-group-item'

export interface TableProps<T> {
    columns: Column<T>[]
    items: T[] | undefined
    groups?: TableGroup<T>[]
    collapsedGroupIds?: readonly string[]
    onToggleGroup?: (id: string) => void
    hideEmptyGroupsOnFilter?: boolean
    groupDrag?: TableGroupDragOptions<T>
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
    defaultOpenColumnId?: string
    emptyMessage?: React.ReactNode
    emptyFilteredMessage?: React.ReactNode
}

export interface PopoverRect {
    left: number
    top: number
    right: number
    bottom: number
    width: number
    height: number
}

export interface PopoverSize {
    width: number
    height: number
}

export interface ColumnPopoverPosition {
    left: number
    top: number
}

const DEFAULT_POPOVER_ESTIMATE: PopoverSize = { width: 232, height: 240 }
const POPOVER_VIEWPORT_MARGIN = 8
const POPOVER_ANCHOR_GAP = 4

export function computeColumnPopoverPosition(
    anchorRect: PopoverRect,
    popoverSize: PopoverSize,
    viewport: PopoverSize,
    margin: number = POPOVER_VIEWPORT_MARGIN,
    gap: number = POPOVER_ANCHOR_GAP
): ColumnPopoverPosition {
    const popW = popoverSize.width > 0 ? popoverSize.width : DEFAULT_POPOVER_ESTIMATE.width
    const popH = popoverSize.height > 0 ? popoverSize.height : DEFAULT_POPOVER_ESTIMATE.height
    const maxLeft = Math.max(margin, viewport.width - popW - margin)
    const maxTop = Math.max(margin, viewport.height - popH - margin)

    let left = anchorRect.left
    if (left + popW > viewport.width - margin) {
        left = anchorRect.right - popW
    }
    left = Math.min(Math.max(margin, left), maxLeft)

    let top = anchorRect.bottom + gap
    if (top + popH > viewport.height - margin) {
        const aboveTop = anchorRect.top - gap - popH
        if (aboveTop >= margin) {
            top = aboveTop
        } else {
            top = Math.min(Math.max(margin, top), maxTop)
        }
    } else {
        top = Math.max(margin, top)
    }

    return {
        left: Math.round(left),
        top: Math.round(top)
    }
}

function joinClasses(...parts: Array<string | undefined | false>): string | undefined {
    const tokens = parts.map(part => (part ? part.trim() : '')).filter(Boolean)
    return tokens.length > 0 ? tokens.join(' ') : undefined
}

function getColumnAriaLabel<T>(column: Column<T>, fallbackId: string): string {
    if (column.ariaLabel && column.ariaLabel.trim()) {
        return column.ariaLabel.trim()
    }
    return typeof column.label === 'string' && column.label.trim()
        ? column.label.trim()
        : fallbackId
}

function isColumnFilterActive(filter: ColumnFilterValue | undefined): boolean {
    if (!filter) {
        return false
    }
    if (filter.kind === 'text') {
        return filter.query.length > 0
    }
    if (filter.kind === 'select') {
        return filter.values.length > 0
    }
    if (filter.kind === 'number') {
        return (filter.query !== undefined && filter.query.length > 0) ||
            filter.min !== undefined ||
            filter.max !== undefined
    }
    if (filter.kind === 'date') {
        return Boolean(filter.from || filter.to)
    }
    return false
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

function buildColumnTriggerAriaLabel(
    labelText: string,
    isSortable: boolean,
    isFilterable: boolean,
    isFiltered: boolean,
    sortDirection: SortDirection | undefined
): string {
    const parts: string[] = []
    if (isFilterable && isSortable) {
        parts.push(`Sort and filter ${labelText}`)
    } else if (isFilterable) {
        parts.push(`Filter ${labelText}`)
    } else {
        parts.push(`Sort by ${labelText}`)
    }
    if (sortDirection) {
        parts.push(`sorted ${sortDirection === 'asc' ? 'ascending' : 'descending'}`)
    }
    if (isFiltered) {
        parts.push('filter active')
    }
    return parts.join(', ')
}

export const Table = <T,>(props: TableProps<T>) => {
    const enableSorting = props.enableSorting !== false
    const enableFiltering = props.enableFiltering !== false

    const [internalCollapsedGroupIds, setInternalCollapsedGroupIds] = React.useState<string[]>([])
    const isCollapseControlled = props.collapsedGroupIds !== undefined
    const activeCollapsedIds = isCollapseControlled ? props.collapsedGroupIds || [] : internalCollapsedGroupIds

    const handleToggleGroup = React.useCallback((groupId: string) => {
        if (!isCollapseControlled) {
            setInternalCollapsedGroupIds(prev => (
                prev.includes(groupId)
                    ? prev.filter(id => id !== groupId)
                    : [...prev, groupId]
            ))
        }
        props.onToggleGroup?.(groupId)
    }, [isCollapseControlled, props.onToggleGroup])

    const {
        rows,
        groupedRows,
        totalCount: stateTotalCount,
        filteredCount: stateFilteredCount,
        resolvedColumns,
        sort,
        filters,
        activeFilterCount,
        facetOptionsByColumn,
        toggleSort,
        setSort,
        setColumnFilter,
        clearFilters
    } = useTableState(props.items, props.columns, {
        sort: props.sort,
        defaultSort: props.defaultSort,
        onSortChange: props.onSortChange,
        filters: props.filters,
        defaultFilters: props.defaultFilters,
        onFiltersChange: props.onFiltersChange,
        groups: props.groups
    })

    const [openColumnId, setOpenColumnId] = React.useState<string | null>(
        () => props.defaultOpenColumnId ?? null
    )
    const [popoverPosition, setPopoverPosition] = React.useState<ColumnPopoverPosition | null>(null)

    const popoverRef = React.useRef<HTMLDivElement | null>(null)
    const triggerRefs = React.useRef<Record<string, HTMLButtonElement | null>>({})
    const shouldAutoFocusRef = React.useRef(false)

    const openColumnIndex = openColumnId
        ? resolvedColumns.findIndex(meta => meta.id === openColumnId)
        : -1
    const openMeta: ResolvedColumnMeta<T> | undefined =
        openColumnIndex >= 0 ? resolvedColumns[openColumnIndex] : undefined
    const openColumn: Column<T> | undefined =
        openColumnIndex >= 0 ? props.columns[openColumnIndex] : undefined
    const openIsFilterable = Boolean(
        enableFiltering && openMeta && openMeta.filterable && openMeta.filterKind !== 'none'
    )
    const activePopoverColumnId = openColumn && openMeta && openIsFilterable ? openMeta.id : null

    const closePopover = React.useCallback((restoreFocus: boolean) => {
        const closingId = activePopoverColumnId
        shouldAutoFocusRef.current = false
        setOpenColumnId(null)
        setPopoverPosition(null)
        if (restoreFocus && closingId) {
            const trigger = triggerRefs.current[closingId]
            if (trigger && typeof trigger.focus === 'function') {
                trigger.focus({ preventScroll: true })
            }
        }
    }, [activePopoverColumnId])

    const updatePopoverPosition = React.useCallback((colId: string) => {
        if (typeof window === 'undefined') {
            return
        }
        const triggerEl = triggerRefs.current[colId]
        if (!triggerEl) {
            return
        }
        const anchorTarget = triggerEl.closest('th') || triggerEl
        const anchorRect = anchorTarget.getBoundingClientRect()
        if (anchorRect.bottom < 0 || anchorRect.top > window.innerHeight) {
            closePopover(false)
            return
        }
        const popEl = popoverRef.current
        const measured = popEl ? popEl.getBoundingClientRect() : DEFAULT_POPOVER_ESTIMATE
        const pos = computeColumnPopoverPosition(
            anchorRect,
            {
                width: measured.width || DEFAULT_POPOVER_ESTIMATE.width,
                height: measured.height || DEFAULT_POPOVER_ESTIMATE.height
            },
            { width: window.innerWidth, height: window.innerHeight }
        )
        setPopoverPosition(prev =>
            prev && prev.left === pos.left && prev.top === pos.top ? prev : pos
        )
    }, [closePopover])

    React.useEffect(() => {
        if (!openColumnId || activePopoverColumnId) {
            return
        }
        setOpenColumnId(null)
        setPopoverPosition(null)
    }, [openColumnId, activePopoverColumnId])

    React.useEffect(() => {
        if (!activePopoverColumnId || typeof window === 'undefined' || typeof document === 'undefined') {
            return undefined
        }

        updatePopoverPosition(activePopoverColumnId)

        if (shouldAutoFocusRef.current && popoverRef.current) {
            shouldAutoFocusRef.current = false
            const focusTarget = popoverRef.current.querySelector<HTMLElement>(
                'input[type="search"], input[type="text"], input[type="date"], .table-popover-option.is-active, .table-popover-option, .table-popover-sort-btn, .table-column-popover-close'
            )
            if (focusTarget && typeof focusTarget.focus === 'function') {
                focusTarget.focus({ preventScroll: true })
            }
        }

        const handlePointerDown = (event: PointerEvent | MouseEvent) => {
            const target = event.target
            if (!(target instanceof Node)) {
                return
            }
            if (popoverRef.current && popoverRef.current.contains(target)) {
                return
            }
            const trigger = triggerRefs.current[activePopoverColumnId]
            if (trigger && trigger.contains(target)) {
                return
            }
            closePopover(false)
        }

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault()
                event.stopPropagation()
                closePopover(true)
            }
        }

        const handleScrollOrResize = (event: Event) => {
            if (
                event.type === 'scroll' &&
                popoverRef.current &&
                event.target instanceof Node &&
                popoverRef.current.contains(event.target)
            ) {
                return
            }
            updatePopoverPosition(activePopoverColumnId)
        }

        document.addEventListener('pointerdown', handlePointerDown)
        document.addEventListener('keydown', handleKeyDown, true)
        window.addEventListener('resize', handleScrollOrResize)
        window.addEventListener('scroll', handleScrollOrResize, true)

        return () => {
            document.removeEventListener('pointerdown', handlePointerDown)
            document.removeEventListener('keydown', handleKeyDown, true)
            window.removeEventListener('resize', handleScrollOrResize)
            window.removeEventListener('scroll', handleScrollOrResize, true)
        }
    }, [activePopoverColumnId, closePopover, updatePopoverPosition])

    const handleHeaderTriggerClick = (columnId: string, triggerEl: HTMLButtonElement) => {
        if (activePopoverColumnId === columnId) {
            closePopover(false)
            return
        }
        triggerRefs.current[columnId] = triggerEl
        shouldAutoFocusRef.current = true
        if (typeof window !== 'undefined') {
            const anchorTarget = triggerEl.closest('th') || triggerEl
            const anchorRect = anchorTarget.getBoundingClientRect()
            setPopoverPosition(
                computeColumnPopoverPosition(
                    anchorRect,
                    DEFAULT_POPOVER_ESTIMATE,
                    { width: window.innerWidth, height: window.innerHeight }
                )
            )
        }
        setOpenColumnId(columnId)
    }

    const renderPopoverFilterControl = (
        column: Column<T>,
        meta: ResolvedColumnMeta<T>,
        columnId: string,
        labelText: string
    ) => {
        const currentFilter = filters[columnId]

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
                <div
                    className='table-popover-options'
                    role='listbox'
                    aria-label={`Filter ${labelText}`}
                >
                    <button
                        type='button'
                        role='option'
                        aria-selected={selectedValue === ''}
                        className={joinClasses('table-popover-option', selectedValue === '' && 'is-active')}
                        onClick={() => {
                            setColumnFilter(columnId, undefined)
                            closePopover(true)
                        }}
                    >
                        <span className='table-popover-option-label'>
                            {column.filterAllLabel || 'All'}
                        </span>
                        {selectedValue === '' && (
                            <CheckIcon size={13} className='table-popover-option-check'/>
                        )}
                    </button>
                    {options.map(option => {
                        const isSelected = selectedValue === option.value
                        return (
                            <button
                                key={option.value}
                                type='button'
                                role='option'
                                aria-selected={isSelected}
                                className={joinClasses('table-popover-option', isSelected && 'is-active')}
                                onClick={() => {
                                    setColumnFilter(columnId, { kind: 'select', values: [option.value] })
                                    closePopover(true)
                                }}
                            >
                                <span className='table-popover-option-label'>{option.label}</span>
                                <span className='table-popover-option-meta'>
                                    {column.filterShowCounts && option.count !== undefined && (
                                        <span className='table-popover-option-count'>{option.count}</span>
                                    )}
                                    {isSelected && (
                                        <CheckIcon size={13} className='table-popover-option-check'/>
                                    )}
                                </span>
                            </button>
                        )
                    })}
                    {!hasSelectedInOptions && (
                        <button
                            type='button'
                            role='option'
                            aria-selected={true}
                            className='table-popover-option is-active'
                            onClick={() => {
                                setColumnFilter(columnId, { kind: 'select', values: [selectedValue] })
                                closePopover(true)
                            }}
                        >
                            <span className='table-popover-option-label'>{selectedValue}</span>
                            <CheckIcon size={13} className='table-popover-option-check'/>
                        </button>
                    )}
                </div>
            )
        }

        if (meta.filterKind === 'number') {
            const numberValue = formatNumberFilterInput(currentFilter)
            return (
                <div className='table-popover-field'>
                    <input
                        type='text'
                        inputMode='decimal'
                        className='table-filter-input table-filter-input--number'
                        value={numberValue}
                        placeholder={column.filterPlaceholder || 'e.g. >2, 1..5'}
                        aria-label={`Filter ${labelText}`}
                        onChange={event => {
                            const nextQuery = event.target.value
                            setColumnFilter(
                                columnId,
                                nextQuery ? { kind: 'number', query: nextQuery } : undefined
                            )
                        }}
                        onKeyDown={event => {
                            if (event.key === 'Enter') {
                                event.preventDefault()
                                closePopover(true)
                            }
                        }}
                    />
                    <div className='table-popover-hint'>
                        Exact, &gt;2, &lt;=5, or 1..10
                    </div>
                </div>
            )
        }

        if (meta.filterKind === 'date') {
            const dateFilter = currentFilter && currentFilter.kind === 'date'
                ? currentFilter
                : undefined
            const fromVal = dateFilter?.from || ''
            const toVal = dateFilter?.to || ''
            return (
                <div className='table-filter-date-group'>
                    <label className='table-popover-date-field'>
                        <span className='table-popover-date-label'>From</span>
                        <input
                            type='date'
                            className='table-filter-input table-filter-date-input'
                            value={fromVal}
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
                    </label>
                    <label className='table-popover-date-field'>
                        <span className='table-popover-date-label'>To</span>
                        <input
                            type='date'
                            className='table-filter-input table-filter-date-input'
                            value={toVal}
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
                    </label>
                </div>
            )
        }

        const textValue = currentFilter && currentFilter.kind === 'text'
            ? currentFilter.query
            : ''
        return (
            <div className='table-popover-field'>
                <input
                    type='search'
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
                    onKeyDown={event => {
                        if (event.key === 'Enter') {
                            event.preventDefault()
                            closePopover(true)
                        }
                    }}
                />
            </div>
        )
    }

    const onMouseOver = props.onMouseOver
    const onMouseOut = props.onMouseOut
    const onClick = props.onClick
    const groupDrag = props.groupDrag

    const hasItems = Array.isArray(props.items)
    const hasGroups = Boolean(props.groups && groupedRows && hasItems)
    const totalCount = hasGroups ? stateTotalCount : (hasItems && props.items ? props.items.length : 0)
    const hideEmptyGroups = props.hideEmptyGroupsOnFilter !== false
    const groupDragEnabled = Boolean(groupDrag?.enabled && hasGroups)

    const draggingItemRef = React.useRef<{ item: T; key: string; sourceGroupId: string } | null>(null)
    const dragDepthByGroupRef = React.useRef<Record<string, number>>({})
    const suppressRowClickUntilRef = React.useRef<number>(0)
    const [draggingRowInfo, setDraggingRowInfo] = React.useState<{ key: string; sourceGroupId: string } | null>(null)
    const [dragOverGroupId, setDragOverGroupId] = React.useState<string | null>(null)

    const resetGroupDragState = React.useCallback(() => {
        draggingItemRef.current = null
        dragDepthByGroupRef.current = {}
        setDraggingRowInfo(null)
        setDragOverGroupId(null)
    }, [])

    React.useEffect(() => {
        if (!groupDragEnabled) {
            resetGroupDragState()
        }
    }, [groupDragEnabled, resetGroupDragState])

    const canDropOnTargetGroup = React.useCallback((
        item: T,
        sourceGroupId: string,
        targetGroupId: string
    ): boolean => {
        if (groupDrag?.canDropOnGroup) {
            return groupDrag.canDropOnGroup(item, sourceGroupId, targetGroupId)
        }
        return sourceGroupId !== targetGroupId
    }, [groupDrag])

    const renderDataRow = (item: T, itemIndex: number, groupId?: string) => {
        const rawKey = props.rowKey ? props.rowKey(item, itemIndex) : `body-row-${itemIndex}`
        const key = groupId ? `${groupId}-${rawKey}` : rawKey
        const rowId = String(rawKey)
        const isDraggable = Boolean(
            groupDragEnabled &&
            groupId !== undefined &&
            (!groupDrag?.canDragItem || groupDrag.canDragItem(item, groupId))
        )
        const isDraggingThisRow = Boolean(
            draggingRowInfo &&
            groupId !== undefined &&
            draggingRowInfo.key === rowId &&
            draggingRowInfo.sourceGroupId === groupId
        )
        const customRowClass = groupId !== undefined ? groupDrag?.getRowClassName?.(item, groupId) : undefined
        const rowClass = joinClasses(
            isDraggable && 'is-draggable-row',
            isDraggingThisRow && 'is-dragging-row',
            customRowClass
        )

        return (
            <tr
                key={key}
                className={rowClass}
                draggable={isDraggable || undefined}
                data-row-key={groupDragEnabled ? rowId : undefined}
                onMouseOver={onMouseOver ? () => onMouseOver(item) : undefined}
                onMouseOut={onMouseOut ? () => onMouseOut(item) : undefined}
                onClick={onClick ? () => {
                    if (Date.now() < suppressRowClickUntilRef.current) {
                        return
                    }
                    onClick(item)
                } : undefined}
                onDragStart={isDraggable && groupId !== undefined ? event => {
                    draggingItemRef.current = { item, key: rowId, sourceGroupId: groupId }
                    dragDepthByGroupRef.current = {}
                    setDraggingRowInfo({ key: rowId, sourceGroupId: groupId })
                    setDragOverGroupId(null)
                    if (event.dataTransfer) {
                        event.dataTransfer.effectAllowed = 'move'
                        try {
                            event.dataTransfer.setData(
                                TABLE_GROUP_DRAG_MIME,
                                JSON.stringify({ key: rowId, sourceGroupId: groupId })
                            )
                            event.dataTransfer.setData('text/plain', rowId)
                        } catch {
                            // Ignore restricted synthetic DataTransfer implementations
                        }
                    }
                } : undefined}
                onDragEnd={groupDragEnabled ? () => {
                    suppressRowClickUntilRef.current = Date.now() + 150
                    resetGroupDragState()
                } : undefined}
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
    }

    const renderEmptyFilteredRow = () => (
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
    )

    const popoverElementId = activePopoverColumnId
        ? `table-col-popover-${activePopoverColumnId}`
        : undefined
    const openLabelText = openColumn && activePopoverColumnId
        ? getColumnAriaLabel(openColumn, activePopoverColumnId)
        : ''
    const openIsSortable = Boolean(enableSorting && openMeta && openMeta.sortable)
    const openSortDir: SortDirection | undefined =
        openIsSortable && activePopoverColumnId && sort?.columnId === activePopoverColumnId
            ? sort.direction
            : undefined
    const openHasFilter = activePopoverColumnId
        ? isColumnFilterActive(filters[activePopoverColumnId])
        : false

    return (
        <div className='table-container'>
            <div className='table-scroll-wrap'>
                <table>
                    <thead>
                        <tr className='table-header-row'>
                            {props.columns.map((column, index) => {
                                const meta = resolvedColumns[index]
                                const columnId = meta ? meta.id : `col-${index}`
                                const isSortable = enableSorting && Boolean(meta && meta.sortable)
                                const isFilterable = enableFiltering && Boolean(
                                    meta && meta.filterable && meta.filterKind !== 'none'
                                )
                                const isInteractive = isSortable || isFilterable
                                const isSorted = isSortable && sort?.columnId === columnId
                                const sortDirection = isSorted ? sort?.direction : undefined
                                const isFiltered = isFilterable && isColumnFilterActive(filters[columnId])
                                const isPopoverOpen = isFilterable && activePopoverColumnId === columnId
                                const ariaSort: React.AriaAttributes['aria-sort'] = isSortable
                                    ? (isSorted ? (sort?.direction === 'asc' ? 'ascending' : 'descending') : 'none')
                                    : undefined
                                const cellClass = joinClasses(
                                    column.class,
                                    column.hideClass,
                                    isSorted && 'is-sorted',
                                    isFiltered && 'is-filtered',
                                    isPopoverOpen && 'is-popover-open'
                                )
                                const labelText = getColumnAriaLabel(column, columnId)
                                const hasHeaderLabel = column.label !== undefined && column.label !== null && column.label !== ''

                                return (
                                    <th
                                        key={`head-cell-${columnId}`}
                                        className={cellClass}
                                        aria-sort={ariaSort}
                                        aria-label={!isInteractive && !hasHeaderLabel && column.ariaLabel ? column.ariaLabel : undefined}
                                    >
                                        {isInteractive ? (
                                            isFilterable ? (
                                                <button
                                                    ref={el => { triggerRefs.current[columnId] = el }}
                                                    type='button'
                                                    className={joinClasses(
                                                        'table-header-trigger',
                                                        isSorted && 'is-sorted',
                                                        isFiltered && 'is-filtered',
                                                        isPopoverOpen && 'is-open'
                                                    )}
                                                    aria-haspopup='dialog'
                                                    aria-expanded={isPopoverOpen}
                                                    aria-controls={isPopoverOpen ? popoverElementId : undefined}
                                                    aria-label={buildColumnTriggerAriaLabel(
                                                        labelText,
                                                        isSortable,
                                                        isFilterable,
                                                        isFiltered,
                                                        sortDirection
                                                    )}
                                                    title={isSortable ? `Sort & filter ${labelText}` : `Filter ${labelText}`}
                                                    onClick={event => handleHeaderTriggerClick(columnId, event.currentTarget)}
                                                >
                                                    <span className='table-header-label'>{column.label}</span>
                                                    {(isSorted || isFiltered) && (
                                                        <span className='table-header-indicators' aria-hidden='true'>
                                                            {isSorted && (
                                                                <span className='table-sort-icon'>
                                                                    {sortDirection === 'asc' ? (
                                                                        <SortAscIcon size={12}/>
                                                                    ) : (
                                                                        <SortDescIcon size={12}/>
                                                                    )}
                                                                </span>
                                                            )}
                                                            {isFiltered && (
                                                                <span className='table-filter-active-icon'>
                                                                    <FilterIcon size={11}/>
                                                                </span>
                                                            )}
                                                        </span>
                                                    )}
                                                </button>
                                            ) : (
                                                <button
                                                    type='button'
                                                    className={joinClasses('table-header-trigger', isSorted && 'is-sorted')}
                                                    aria-label={buildColumnTriggerAriaLabel(
                                                        labelText,
                                                        isSortable,
                                                        false,
                                                        false,
                                                        sortDirection
                                                    )}
                                                    title={`Sort by ${labelText}`}
                                                    onClick={() => toggleSort(columnId)}
                                                >
                                                    <span className='table-header-label'>{column.label}</span>
                                                    {isSorted && (
                                                        <span className='table-header-indicators' aria-hidden='true'>
                                                            <span className='table-sort-icon'>
                                                                {sortDirection === 'asc' ? (
                                                                    <SortAscIcon size={12}/>
                                                                ) : (
                                                                    <SortDescIcon size={12}/>
                                                                )}
                                                            </span>
                                                        </span>
                                                    )}
                                                </button>
                                            )
                                        ) : (
                                            hasHeaderLabel ? <span className='table-header-label'>{column.label}</span> : null
                                        )}
                                    </th>
                                )
                            })}
                        </tr>
                    </thead>
                    {hasGroups && props.groups && groupedRows ? (() => {
                        if (totalCount === 0 && props.groups.length === 0) {
                            return (
                                <tbody>
                                    <tr>
                                        <td colSpan={props.columns.length} className='center'>
                                            {props.emptyMessage !== undefined ? props.emptyMessage : <em>Empty</em>}
                                        </td>
                                    </tr>
                                </tbody>
                            )
                        }
                        if (activeFilterCount > 0 && hideEmptyGroups && totalCount > 0 && stateFilteredCount === 0) {
                            return (
                                <tbody>
                                    {renderEmptyFilteredRow()}
                                </tbody>
                            )
                        }

                        const showZeroMatchBanner = !hideEmptyGroups && activeFilterCount > 0 && totalCount > 0 && stateFilteredCount === 0
                        let hiddenGroupCount = 0
                        const renderedBodies = props.groups.map((group, groupIndex) => {
                            const groupState = groupedRows[groupIndex]
                            const groupRows = groupState ? groupState.rows : []
                            if (activeFilterCount > 0 && hideEmptyGroups && groupRows.length === 0) {
                                hiddenGroupCount += 1
                                return null
                            }
                            const isCollapsed = activeCollapsedIds.includes(group.id)
                            const activeDragItem = groupDragEnabled && draggingRowInfo ? draggingItemRef.current : null
                            const isDragSourceGroup = Boolean(activeDragItem && activeDragItem.sourceGroupId === group.id)
                            const isEligibleDropGroup = Boolean(
                                activeDragItem &&
                                canDropOnTargetGroup(activeDragItem.item, activeDragItem.sourceGroupId, group.id)
                            )
                            const isDropTargetGroup = Boolean(isEligibleDropGroup && dragOverGroupId === group.id)
                            const dropHintText = isDropTargetGroup && activeDragItem
                                ? (groupDrag?.getDropFeedbackLabel?.(activeDragItem.item, activeDragItem.sourceGroupId, group.id) || 'Drop here to move')
                                : undefined
                            return (
                                <tbody
                                    key={group.id}
                                    className={joinClasses(
                                        'table-group-tbody',
                                        isCollapsed && 'is-collapsed',
                                        group.className,
                                        isDragSourceGroup && 'is-drag-source',
                                        isEligibleDropGroup && 'is-drop-eligible',
                                        isDropTargetGroup && 'is-drop-target'
                                    )}
                                    data-group-id={groupDragEnabled ? group.id : undefined}
                                    onDragEnter={groupDragEnabled ? event => {
                                        const active = draggingItemRef.current
                                        if (!active) {
                                            return
                                        }
                                        const depths = dragDepthByGroupRef.current
                                        depths[group.id] = (depths[group.id] || 0) + 1
                                        if (canDropOnTargetGroup(active.item, active.sourceGroupId, group.id)) {
                                            event.preventDefault()
                                            setDragOverGroupId(prev => (prev === group.id ? prev : group.id))
                                        }
                                    } : undefined}
                                    onDragOver={groupDragEnabled ? event => {
                                        const active = draggingItemRef.current
                                        if (!active) {
                                            return
                                        }
                                        if (!canDropOnTargetGroup(active.item, active.sourceGroupId, group.id)) {
                                            if (event.dataTransfer) {
                                                event.dataTransfer.dropEffect = 'none'
                                            }
                                            return
                                        }
                                        event.preventDefault()
                                        if (event.dataTransfer) {
                                            event.dataTransfer.dropEffect = 'move'
                                        }
                                        setDragOverGroupId(prev => (prev === group.id ? prev : group.id))
                                    } : undefined}
                                    onDragLeave={groupDragEnabled ? () => {
                                        const active = draggingItemRef.current
                                        if (!active) {
                                            return
                                        }
                                        const depths = dragDepthByGroupRef.current
                                        const nextDepth = Math.max(0, (depths[group.id] || 0) - 1)
                                        depths[group.id] = nextDepth
                                        if (nextDepth === 0) {
                                            setDragOverGroupId(prev => (prev === group.id ? null : prev))
                                        }
                                    } : undefined}
                                    onDrop={groupDragEnabled ? event => {
                                        const active = draggingItemRef.current
                                        if (!active) {
                                            return
                                        }
                                        const canDrop = canDropOnTargetGroup(active.item, active.sourceGroupId, group.id)
                                        if (canDrop) {
                                            event.preventDefault()
                                        }
                                        suppressRowClickUntilRef.current = Date.now() + 150
                                        resetGroupDragState()
                                        if (canDrop) {
                                            groupDrag?.onDropItem?.(active.item, active.sourceGroupId, group.id)
                                        }
                                    } : undefined}
                                >
                                    <tr className='table-group-row'>
                                        <th colSpan={props.columns.length} scope='colgroup' className='table-group-cell'>
                                            <div className='table-group-header'>
                                                <button
                                                    type='button'
                                                    className='table-group-toggle'
                                                    aria-expanded={!isCollapsed}
                                                    aria-label={group.ariaLabel}
                                                    onClick={() => handleToggleGroup(group.id)}
                                                >
                                                    <span className='table-group-chevron' aria-hidden='true'>
                                                        {isCollapsed ? <ChevronRightIcon size={14}/> : <ChevronDownIcon size={14}/>}
                                                    </span>
                                                    <span className='table-group-label'>{group.label}</span>
                                                    {group.badge !== undefined && group.badge !== null && (
                                                        <span className='table-group-badge'>{group.badge}</span>
                                                    )}
                                                </button>
                                                {group.meta ? <div className='table-group-meta'>{group.meta}</div> : null}
                                                {group.progress ? <div className='table-group-progress'>{group.progress}</div> : null}
                                                {isDropTargetGroup && dropHintText ? (
                                                    <span className='table-group-drop-hint' role='status'>
                                                        {dropHintText}
                                                    </span>
                                                ) : null}
                                                {group.actions ? <div className='table-group-actions'>{group.actions}</div> : null}
                                            </div>
                                        </th>
                                    </tr>
                                    {!isCollapsed && groupRows.map((item, itemIndex) => renderDataRow(item, itemIndex, group.id))}
                                    {!isCollapsed && groupRows.length === 0 && (
                                        <tr className='table-group-empty-row'>
                                            <td colSpan={props.columns.length} className='center table-group-empty-cell'>
                                                {activeFilterCount > 0 && group.items.length > 0
                                                    ? (group.emptyFilteredMessage !== undefined
                                                        ? group.emptyFilteredMessage
                                                        : (props.emptyFilteredMessage !== undefined
                                                            ? (typeof props.emptyFilteredMessage === 'string'
                                                                ? <em>{props.emptyFilteredMessage}</em>
                                                                : props.emptyFilteredMessage)
                                                            : <em>No matching entries in this group.</em>))
                                                    : (group.emptyMessage !== undefined
                                                        ? group.emptyMessage
                                                        : <em>No issues in this group.</em>)}
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            )
                        })

                        return (
                            <>
                                {showZeroMatchBanner && (
                                    <tbody className='table-empty-filtered-tbody'>
                                        {renderEmptyFilteredRow()}
                                    </tbody>
                                )}
                                {renderedBodies}
                                {hiddenGroupCount > 0 && (
                                    <tbody className='table-groups-hidden-tbody'>
                                        <tr className='table-groups-hidden-row'>
                                            <td colSpan={props.columns.length} className='center table-groups-hidden-cell'>
                                                {hiddenGroupCount === 1
                                                    ? '1 empty group hidden by active filters.'
                                                    : `${hiddenGroupCount} empty groups hidden by active filters.`}
                                            </td>
                                        </tr>
                                    </tbody>
                                )}
                            </>
                        )
                    })() : (
                        <tbody>
                            {hasItems && rows.map((item, itemIndex) => renderDataRow(item, itemIndex))}
                            {hasItems && totalCount === 0 && (
                                <tr>
                                    <td colSpan={props.columns.length} className='center'>
                                        {props.emptyMessage !== undefined ? props.emptyMessage : <em>Empty</em>}
                                    </td>
                                </tr>
                            )}
                            {hasItems && totalCount > 0 && rows.length === 0 && renderEmptyFilteredRow()}
                            {props.items === undefined && (
                                <tr>
                                    <td colSpan={props.columns.length} className='center'>
                                        <em>Loading...</em>
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    )}
                </table>
            </div>
            {openColumn && openMeta && activePopoverColumnId && (
                <div
                    ref={popoverRef}
                    id={popoverElementId}
                    role='dialog'
                    aria-label={`${openLabelText} column options`}
                    className='table-column-popover'
                    style={popoverPosition ? { left: popoverPosition.left, top: popoverPosition.top } : undefined}
                >
                    <div className='table-column-popover-header'>
                        <span className='table-column-popover-title'>{openLabelText}</span>
                        <button
                            type='button'
                            className='table-column-popover-close'
                            aria-label={`Close ${openLabelText} menu`}
                            title='Close'
                            onClick={() => closePopover(true)}
                        >
                            <CloseIcon size={14}/>
                        </button>
                    </div>
                    {openIsSortable && (
                        <div className='table-popover-section'>
                            <div
                                className='table-popover-sort-group'
                                role='group'
                                aria-label={`Sort ${openLabelText}`}
                            >
                                <button
                                    type='button'
                                    className={joinClasses('table-popover-sort-btn', openSortDir === 'asc' && 'is-active')}
                                    aria-pressed={openSortDir === 'asc'}
                                    onClick={() => setSort(
                                        openSortDir === 'asc'
                                            ? null
                                            : { columnId: activePopoverColumnId, direction: 'asc' }
                                    )}
                                >
                                    <SortAscIcon size={13}/>
                                    <span>Asc</span>
                                </button>
                                <button
                                    type='button'
                                    className={joinClasses('table-popover-sort-btn', openSortDir === 'desc' && 'is-active')}
                                    aria-pressed={openSortDir === 'desc'}
                                    onClick={() => setSort(
                                        openSortDir === 'desc'
                                            ? null
                                            : { columnId: activePopoverColumnId, direction: 'desc' }
                                    )}
                                >
                                    <SortDescIcon size={13}/>
                                    <span>Desc</span>
                                </button>
                            </div>
                        </div>
                    )}
                    <div className='table-popover-section'>
                        {renderPopoverFilterControl(openColumn, openMeta, activePopoverColumnId, openLabelText)}
                    </div>
                    {(openHasFilter || activeFilterCount > 0) && (
                        <div className='table-column-popover-footer'>
                            {openHasFilter && (
                                <button
                                    type='button'
                                    className='table-popover-action-btn'
                                    onClick={() => setColumnFilter(activePopoverColumnId, undefined)}
                                >
                                    Clear filter
                                </button>
                            )}
                            {activeFilterCount > (openHasFilter ? 1 : 0) && (
                                <button
                                    type='button'
                                    className='table-popover-action-btn is-reset'
                                    aria-label='Reset all filters'
                                    onClick={() => {
                                        clearFilters()
                                        closePopover(true)
                                    }}
                                >
                                    Reset all ({activeFilterCount})
                                </button>
                            )}
                        </div>
                    )}
                </div>
            )}
        </div>
    )
}
