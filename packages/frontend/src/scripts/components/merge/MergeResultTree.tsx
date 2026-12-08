import * as React from 'react'
import { useMemo } from 'react'

import { Group, Object3D } from 'three'

import { toDocumentPartId } from 'productboard-ldraw'

import { MergeChangeEntry, MergeSideInfo } from '../../functions/mergeHelpers'
import { getRawNodeName, isGroupNode } from '../../functions/modelNodeKind'
import { formatModelGraphNodeName, getPlainPartLabel, getPlainPartSearchText } from '../../functions/plainLabels'
import { SignatureSidebarEmpty } from '../layout/SignatureSidebar'

export interface MergeTreeUnchangedItem {
    label: string
    count: number
}

export interface MergeTreeGrouping {
    partGroup: Map<string, string>
    unchangedItems: MergeTreeUnchangedItem[]
    unchangedCount: number
}

export function collectMergeTreeGrouping(
    resultModel: Group | undefined,
    entries: readonly MergeChangeEntry[],
    partNameIndex: ReadonlyMap<string, string>
): MergeTreeGrouping {
    const partGroup = new Map<string, string>()
    const allDocIds = new Set<string>()
    const docPartName = new Map<string, string>()

    if (resultModel) {
        const registerObject = (obj: Object3D, groupLabel: string) => {
            if (obj.name === 'manipulator' || obj.name === 'box') {
                return
            }
            const rawId = obj.userData?.['id']
            if (typeof rawId === 'string' && rawId.length > 0) {
                const docId = toDocumentPartId(rawId)
                if (docId) {
                    if (!partGroup.has(docId)) {
                        partGroup.set(docId, groupLabel)
                    }
                    allDocIds.add(docId)
                    if (!docPartName.has(docId)) {
                        const rawName = getRawNodeName(obj) || partNameIndex.get(rawId) || partNameIndex.get(docId)
                        if (rawName) {
                            docPartName.set(docId, rawName)
                        }
                    }
                }
            }
            for (const sub of obj.children) {
                registerObject(sub, groupLabel)
            }
        }

        for (const child of resultModel.children) {
            if (child.name === 'manipulator' || child.name === 'box') {
                continue
            }
            const groupLabel = isGroupNode(child, false)
                ? (formatModelGraphNodeName(getRawNodeName(child)) || 'Model parts')
                : 'Model parts'
            registerObject(child, groupLabel)
        }
    }

    const touchedDocIds = new Set<string>()
    for (const entry of entries) {
        for (const partId of entry.partIds) {
            const docId = toDocumentPartId(partId)
            if (docId) {
                touchedDocIds.add(docId)
            }
        }
    }

    const unchangedCounts = new Map<string, number>()
    let unchangedCount = 0
    for (const docId of Array.from(allDocIds)) {
        if (touchedDocIds.has(docId)) {
            continue
        }
        unchangedCount += 1
        const rawName = docPartName.get(docId) ?? partNameIndex.get(docId)
        const label = getPlainPartLabel(rawName)
        unchangedCounts.set(label, (unchangedCounts.get(label) ?? 0) + 1)
    }

    const unchangedItems: MergeTreeUnchangedItem[] = Array.from(unchangedCounts.entries())
        .map(([label, count]) => ({ label, count }))
        .sort((a, b) => a.label.localeCompare(b.label))

    return {
        partGroup,
        unchangedItems,
        unchangedCount
    }
}

export function resolveEntryGroupLabel(
    entry: MergeChangeEntry,
    partGroup: ReadonlyMap<string, string>,
    hasResultModel: boolean
): string {
    for (const partId of entry.partIds) {
        const docId = toDocumentPartId(partId)
        const groupLabel = partGroup.get(docId) ?? partGroup.get(partId)
        if (groupLabel) {
            return groupLabel
        }
    }
    if (entry.isDelete) {
        return 'Removed parts'
    }
    if (entry.nonGeometric) {
        return 'Model parts'
    }
    return hasResultModel ? 'Removed parts' : 'Model parts'
}

export interface MergeResultTreeProps {
    entries: readonly MergeChangeEntry[]
    sides: readonly MergeSideInfo[]
    resultModel?: Group
    partNameIndex: ReadonlyMap<string, string>
    filter: 'all' | 'changed' | 'choose'
    search: string
    selectedKey?: string
    unchangedOpen: boolean
    onToggleUnchanged: () => void
    onSelect: (entry: MergeChangeEntry) => void
    onResetFilter: () => void
    renderEmpty?: () => React.ReactNode
}

function resolveChipAndDetail(
    entry: MergeChangeEntry,
    sides: readonly MergeSideInfo[],
    sideById: ReadonlyMap<string, MergeSideInfo>
): { chipText: string; tone: string; detailText: string } {
    const joinedSides = sides.length > 0 ? sides.map(s => s.letter).join(' and ') : 'A and B'
    const matchedSide = entry.originVersionId ? sideById.get(entry.originVersionId) : undefined

    switch (entry.state) {
        case 'to-choose':
            return {
                chipText: '?',
                tone: 'decide',
                detailText: `To choose · ${entry.detail}`
            }
        case 'from-side':
            return {
                chipText: matchedSide?.letter ?? sides[0]?.letter ?? 'A',
                tone: matchedSide?.tone ?? sides[0]?.tone ?? 'a',
                detailText: entry.detail
            }
        case 'kept-start':
            return {
                chipText: 'Start',
                tone: 'start',
                detailText: 'Same as starting point'
            }
        case 'left-out':
            return {
                chipText: 'Start',
                tone: 'start',
                detailText: `Left out · ${entry.detail}`
            }
        case 'both':
            return {
                chipText: sides.length >= 2 ? `${sides[0].letter} + ${sides[1].letter}` : 'A + B',
                tone: 'new',
                detailText: `From ${joinedSides}`
            }
        case 'mixed':
        default:
            return {
                chipText: 'Mix',
                tone: 'new',
                detailText: entry.detail
            }
    }
}

export const MergeResultTree: React.FC<MergeResultTreeProps> = ({
    entries,
    sides,
    resultModel,
    partNameIndex,
    filter,
    search,
    selectedKey,
    unchangedOpen,
    onToggleUnchanged,
    onSelect,
    onResetFilter,
    renderEmpty
}) => {
    const sideById = useMemo(
        () => new Map(sides.map(side => [side.versionId, side])),
        [sides]
    )

    const grouping = useMemo(
        () => collectMergeTreeGrouping(resultModel, entries, partNameIndex),
        [resultModel, entries, partNameIndex]
    )

    const normalizedSearch = search.trim().toLowerCase()

    const filteredEntries = useMemo(() => entries.filter(entry => {
        if (filter === 'changed' && entry.state === 'kept-start') {
            return false
        }
        if (filter === 'choose' && entry.state !== 'to-choose') {
            return false
        }
        if (!normalizedSearch) {
            return true
        }
        const partTexts = entry.partIds
            .map(pid => partNameIndex.get(pid) ?? partNameIndex.get(toDocumentPartId(pid)))
            .filter((name): name is string => Boolean(name))
            .map(name => getPlainPartSearchText(name))
            .join(' ')
        const haystack = `${entry.headline} ${entry.detail} ${partTexts}`.toLowerCase()
        return haystack.includes(normalizedSearch)
    }), [entries, filter, normalizedSearch, partNameIndex])

    const groupedEntries = useMemo(() => {
        const order: string[] = []
        const map = new Map<string, MergeChangeEntry[]>()
        const hasModel = Boolean(resultModel)
        for (const entry of filteredEntries) {
            const label = resolveEntryGroupLabel(entry, grouping.partGroup, hasModel)
            const list = map.get(label)
            if (list) {
                list.push(entry)
            } else {
                order.push(label)
                map.set(label, [entry])
            }
        }
        return order.map(label => ({ label, items: map.get(label) ?? [] }))
    }, [filteredEntries, grouping.partGroup, resultModel])

    const visibleUnchangedItems = useMemo(() => {
        if (filter !== 'all' || grouping.unchangedCount === 0) {
            return []
        }
        if (!normalizedSearch) {
            return grouping.unchangedItems
        }
        return grouping.unchangedItems.filter(item => item.label.toLowerCase().includes(normalizedSearch))
    }, [filter, grouping.unchangedCount, grouping.unchangedItems, normalizedSearch])

    const showUnchangedSection = filter === 'all' && grouping.unchangedCount > 0 && (!normalizedSearch || visibleUnchangedItems.length > 0)

    if (groupedEntries.length === 0 && !showUnchangedSection) {
        if (renderEmpty) {
            return <>{renderEmpty()}</>
        }
        return (
            <SignatureSidebarEmpty
                title='No matching parts'
                description='Try clearing or adjusting the search filter.'
                action={(
                    <button
                        type='button'
                        className='compare-toolbar-btn'
                        onClick={onResetFilter}
                    >
                        Reset filter
                    </button>
                )}
            />
        )
    }

    return (
        <div className='merge-tree' role='tree' aria-label='Parts of the new version'>
            {groupedEntries.map(group => (
                <div key={group.label} role='group' className='merge-tree-group'>
                    <div className='merge-tree-group-head'>
                        <span>{group.label}</span>
                        <span className='merge-tree-group-count'>{group.items.length}</span>
                    </div>
                    {group.items.map(entry => {
                        const entryKey = entry.conflictId || entry.operationIds[0] || entry.key
                        const isSelected = Boolean(selectedKey && (
                            selectedKey === entry.key
                            || (entry.conflictId && selectedKey === entry.conflictId)
                            || entry.operationIds.includes(selectedKey)
                        ))
                        const { chipText, tone, detailText } = resolveChipAndDetail(entry, sides, sideById)
                        return (
                            <button
                                key={entryKey}
                                type='button'
                                role='treeitem'
                                aria-selected={isSelected}
                                aria-pressed={isSelected}
                                className={`merge-tree-row is-${entry.state}${isSelected ? ' is-selected' : ''}`}
                                onClick={() => onSelect(entry)}
                            >
                                <span className={`merge-role-chip is-${tone}`}>{chipText}</span>
                                <span className='merge-tree-text'>
                                    <span className='merge-tree-label'>{entry.headline}</span>
                                    <span className='merge-tree-detail'>{detailText}</span>
                                </span>
                                {entry.nonGeometric && (
                                    <span className='merge-flag-chip'>Not visible in 3D</span>
                                )}
                            </button>
                        )
                    })}
                </div>
            ))}

            {showUnchangedSection && (
                <div className='merge-tree-unchanged-section'>
                    <button
                        type='button'
                        className='merge-tree-unchanged-toggle'
                        aria-expanded={unchangedOpen}
                        onClick={onToggleUnchanged}
                    >
                        <span>
                            {grouping.unchangedCount} unchanged part{grouping.unchangedCount === 1 ? '' : 's'} from Starting point
                        </span>
                        <span className='merge-role-chip is-start'>=</span>
                    </button>
                    {unchangedOpen && (
                        <ul className='merge-tree-unchanged-list'>
                            {visibleUnchangedItems.map(item => (
                                <li key={item.label} className='merge-tree-unchanged-item'>
                                    <span>{item.label}</span>
                                    {item.count > 1 && <span>×{item.count}</span>}
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            )}
        </div>
    )
}
