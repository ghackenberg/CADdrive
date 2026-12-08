import * as React from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'

import { Group } from 'three'

import { VersionRead } from 'productboard-common'

import {
    ModelNodeTypeIcon,
    ModelTreeNodeShell,
    ModelTreeToggleButton,
    NODE_TYPE_META
} from './ModelTreePrimitives'
import { UnreachableChange } from '../../functions/compareVariants'
import { resolveSnapshotNodeKind } from '../../functions/modelNodeKind'
import {
    collapseOneSidedSubtrees,
    computeModelTreeDiff,
    filterModelTreeDiff,
    ModelTreeDiffNode,
    ModelTreeDiffResult,
    TreeDiffChangeKind,
    TreeDiffFilterMode,
    TreeDiffNodeSnapshot,
    Vec3Tuple
} from '../../functions/modelTreeDiff'
import { SignatureTabs } from '../tabs/SignatureTabs'
import { formatVersionTag } from '../views/ProductVersionContent'

const CHANGE_LABELS: Record<TreeDiffChangeKind, string> = {
    moved: 'Moved',
    rotated: 'Rotated',
    scaled: 'Scaled',
    color: 'Color',
    geometry: 'Geometry',
    renamed: 'Renamed',
    type: 'Type'
}

function formatNum(value: number): number {
    const rounded = Number(value.toFixed(2))
    return rounded === 0 ? 0 : rounded
}

function formatVec3(vec?: Vec3Tuple, suffix = ''): string {
    if (!vec) {
        return '—'
    }
    return `${formatNum(vec.x)}, ${formatNum(vec.y)}, ${formatNum(vec.z)}${suffix}`
}

function formatColorInfo(snapshot?: TreeDiffNodeSnapshot): { label: string; hex?: string } {
    if (!snapshot || (!snapshot.colorCode && !snapshot.colorHex)) {
        return { label: '—' }
    }
    if (snapshot.colorCode && snapshot.colorHex) {
        return {
            label: `#${snapshot.colorCode} (${snapshot.colorHex})`,
            hex: snapshot.colorHex
        }
    }
    if (snapshot.colorCode) {
        return { label: `LDraw #${snapshot.colorCode}` }
    }
    return {
        label: snapshot.colorHex as string,
        hex: snapshot.colorHex
    }
}

function findNodeByKey(node: ModelTreeDiffNode | null, key: string | undefined): ModelTreeDiffNode | undefined {
    if (!node || !key) {
        return undefined
    }
    if (node.key === key) {
        return node
    }
    for (const child of node.children) {
        const found = findNodeByKey(child, key)
        if (found) {
            return found
        }
    }
    return undefined
}

function collectUnchangedCollapsibleKeys(
    node: ModelTreeDiffNode,
    depth: number,
    out: Set<string>
): void {
    if (depth > 0 && node.children.length > 0 && node.status === 'unchanged') {
        out.add(node.key)
    }
    for (const child of node.children) {
        collectUnchangedCollapsibleKeys(child, depth + 1, out)
    }
}

function getStatusBadgeLabel(node: ModelTreeDiffNode, labels: { a: string; b: string }): string {
    if (node.status === 'only-a') {
        return `Only in ${labels.a}`
    }
    if (node.status === 'only-b') {
        return `Only in ${labels.b}`
    }
    if (node.status === 'modified') {
        return 'Changed'
    }
    return 'Unchanged'
}

function formatSnapshotTypeLabel(
    snapshot?: TreeDiffNodeSnapshot,
    otherSnapshot?: TreeDiffNodeSnapshot
): string {
    if (!snapshot) {
        return '—'
    }
    const kind = resolveSnapshotNodeKind(snapshot)
    const label = NODE_TYPE_META[kind].label
    if (
        otherSnapshot &&
        resolveSnapshotNodeKind(otherSnapshot) === kind &&
        snapshot.objectType !== otherSnapshot.objectType
    ) {
        return `${label} (${snapshot.objectType})`
    }
    return label
}

export interface ModelTreeDiffProps {
    modelA?: Group
    modelB?: Group
    versionA?: VersionRead
    versionB?: VersionRead
    labels?: { a: string; b: string }
    revision?: number
    initialFilter?: TreeDiffFilterMode
    initialSelectedKey?: string
    selectedKey?: string | null
    diffResult?: ModelTreeDiffResult
    treeOnly?: boolean
    collapseOneSidedSubtrees?: boolean
    unreachableChanges?: UnreachableChange[]
    onRevealOption?: (featureId: string) => void
    onSelectNode?: (node: ModelTreeDiffNode | undefined) => void
}

export const ModelTreeDiff: React.FC<ModelTreeDiffProps> = ({
    modelA,
    modelB,
    versionA,
    versionB,
    labels,
    revision,
    initialFilter = 'all',
    initialSelectedKey,
    selectedKey: selectedKeyProp,
    diffResult: diffResultProp,
    treeOnly = false,
    collapseOneSidedSubtrees: collapseOneSidedSubtreesProp,
    unreachableChanges,
    onRevealOption,
    onSelectNode
}) => {
    const resolvedLabelA = labels?.a ?? (versionA ? formatVersionTag(versionA) : 'First model')
    const resolvedLabelB = labels?.b ?? (versionB ? formatVersionTag(versionB) : 'Second model')
    const resolvedLabels = { a: resolvedLabelA, b: resolvedLabelB }
    const [filterMode, setFilterMode] = useState<TreeDiffFilterMode>(initialFilter)
    const [collapsedKeys, setCollapsedKeys] = useState<Set<string>>(() => new Set())
    const [internalSelectedKey, setInternalSelectedKey] = useState<string | undefined>(initialSelectedKey)
    const isControlledSelection = selectedKeyProp !== undefined
    const effectiveSelectedKey = isControlledSelection ? (selectedKeyProp ?? undefined) : internalSelectedKey

    const diffResult = useMemo(() => {
        if (diffResultProp !== undefined) {
            return diffResultProp
        }
        void revision
        return modelA && modelB ? computeModelTreeDiff(modelA, modelB) : undefined
    }, [diffResultProp, modelA, modelB, revision])

    useEffect(() => {
        setCollapsedKeys(new Set())
        setInternalSelectedKey(initialSelectedKey)
    }, [modelA, modelB, initialSelectedKey])

    const effectiveFilterMode: TreeDiffFilterMode = treeOnly ? 'diff' : filterMode
    const effectiveCollapseOneSidedSubtrees = collapseOneSidedSubtreesProp ?? treeOnly
    const visibleRoot = useMemo(() => {
        if (!diffResult) {
            return null
        }
        const filtered = filterModelTreeDiff(diffResult.root, effectiveFilterMode)
        if (!filtered) {
            return null
        }
        return effectiveCollapseOneSidedSubtrees
            ? collapseOneSidedSubtrees(filtered)
            : filtered
    }, [diffResult, effectiveCollapseOneSidedSubtrees, effectiveFilterMode])

    const selectedNode = useMemo(
        () => (diffResult ? findNodeByKey(diffResult.root, effectiveSelectedKey) : undefined),
        [diffResult, effectiveSelectedKey]
    )

    const prevDiffResultRef = useRef<ModelTreeDiffResult | undefined>(undefined)
    const effectiveSelectedKeyRef = useRef<string | undefined>(effectiveSelectedKey)
    effectiveSelectedKeyRef.current = effectiveSelectedKey
    const onSelectNodeRef = useRef(onSelectNode)
    onSelectNodeRef.current = onSelectNode

    useEffect(() => {
        if (prevDiffResultRef.current === undefined) {
            prevDiffResultRef.current = diffResult
            return
        }
        if (prevDiffResultRef.current === diffResult) {
            return
        }
        prevDiffResultRef.current = diffResult

        const prevKey = effectiveSelectedKeyRef.current
        if (!prevKey) {
            return
        }

        const targetKey = isControlledSelection ? prevKey : initialSelectedKey
        if (!targetKey) {
            onSelectNodeRef.current?.(undefined)
            return
        }
        const searchRoot = treeOnly ? visibleRoot : (diffResult?.root ?? null)
        const matched = findNodeByKey(searchRoot, targetKey)
        onSelectNodeRef.current?.(matched)
    }, [diffResult, visibleRoot, treeOnly, isControlledSelection, initialSelectedKey])

    if (!modelA || !modelB || !diffResult) {
        return (
            <div className={`widget model-tree model-tree-diff model-tree-diff-waiting${treeOnly ? ' is-tree-only' : ''}`}>
                <p className='compare-details-placeholder'>
                    Waiting for both 3D models...
                </p>
            </div>
        )
    }

    const handleToggleExpand = (key: string) => {
        setCollapsedKeys(prev => {
            const next = new Set(prev)
            if (next.has(key)) {
                next.delete(key)
            } else {
                next.add(key)
            }
            return next
        })
    }

    const handleExpandAll = () => {
        setCollapsedKeys(new Set())
    }

    const handleCollapseUnchanged = () => {
        const next = new Set<string>()
        collectUnchangedCollapsibleKeys(diffResult.root, 0, next)
        setCollapsedKeys(next)
    }

    const handleSelectNode = (node: ModelTreeDiffNode) => {
        const nextNode = selectedNode?.key === node.key ? undefined : node
        if (!isControlledSelection) {
            setInternalSelectedKey(nextNode?.key)
        }
        onSelectNode?.(nextNode)
    }

    const isSelectable = true

    const renderTreeNode = (node: ModelTreeDiffNode, isRoot = false): React.ReactNode => {
        const primarySnapshot = node.snapshotA ?? node.snapshotB
        const displayName = primarySnapshot?.displayName || 'Model'
        const isUnnamedNonRoot = !isRoot && !primarySnapshot?.name
        const nodeKind = resolveSnapshotNodeKind(primarySnapshot)
        const hasChildren = node.children.length > 0
        const isExpanded = !collapsedKeys.has(node.key)
        const isSelected = isSelectable && selectedNode?.key === node.key
        const isRenamed = node.changes.includes('renamed') && Boolean(node.snapshotA && node.snapshotB)
        const hasBadges = node.status !== 'unchanged' || node.changes.length > 0
        const nodeContent = (
            <>
                <ModelNodeTypeIcon kind={nodeKind} className='model-tree-diff-type-icon'/>
                <span className='model-tree-diff-node-label'>
                    {isUnnamedNonRoot ? (
                        <em className='model-tree-diff-name'>Unnamed part</em>
                    ) : (
                        <span className='model-tree-diff-name'>{displayName}</span>
                    )}
                    {isRenamed && node.snapshotB && (
                        <span className='model-tree-diff-rename-note'>
                            vs {node.snapshotB.displayName}
                        </span>
                    )}
                </span>
            </>
        )

        return (
            <li
                key={node.key}
                role='treeitem'
                aria-expanded={hasChildren ? isExpanded : undefined}
                aria-selected={isSelectable ? isSelected : undefined}
            >
                <ModelTreeNodeShell
                    nodeClassName='model-tree-diff-node'
                    rowWrapClassName='model-tree-diff-row-wrap'
                    rowClassName={`model-tree-diff-row status-${node.status}${node.hasOwnChanges ? ' has-own-changes' : ''}${isSelected ? ' is-selected' : ''}`}
                    onRowClick={isSelectable ? () => handleSelectNode(node) : undefined}
                    rowContent={(
                        <>
                            {hasChildren && (
                                <ModelTreeToggleButton
                                    expanded={isExpanded}
                                    label={displayName}
                                    className='model-tree-diff-toggle'
                                    onClick={event => {
                                        event.stopPropagation()
                                        handleToggleExpand(node.key)
                                    }}
                                />
                            )}

                            <button
                                type='button'
                                className='model-tree-node-btn model-tree-diff-node-btn'
                                onClick={event => {
                                    event.stopPropagation()
                                    handleSelectNode(node)
                                }}
                                aria-pressed={isSelected}
                            >
                                {nodeContent}
                            </button>

                            {hasBadges && (
                                <span className='model-tree-diff-badges'>
                                    {node.status === 'only-a' && (
                                        <span className='model-tree-diff-badge status-only-a'>Only in {resolvedLabelA}</span>
                                    )}
                                    {node.status === 'only-b' && (
                                        <span className='model-tree-diff-badge status-only-b'>Only in {resolvedLabelB}</span>
                                    )}
                                    {node.status === 'modified' && node.hasOwnChanges && (
                                        <span className='model-tree-diff-badge status-modified'>Changed</span>
                                    )}
                                    {node.status === 'modified' && node.hasChildChanges && (
                                        <span className='model-tree-diff-badge status-subtree'>
                                            {node.diffCounts.totalDiffs} change{node.diffCounts.totalDiffs === 1 ? '' : 's'}
                                        </span>
                                    )}
                                    {node.changes.map(kind => (
                                        <span key={kind} className={`model-tree-diff-chip chip-${kind}`}>
                                            {CHANGE_LABELS[kind]}
                                        </span>
                                    ))}
                                </span>
                            )}
                        </>
                    )}
                >
                    {hasChildren && isExpanded && (
                        <ul className='model-tree-list model-tree-diff-list' role='group'>
                            {node.children.map(child => renderTreeNode(child))}
                        </ul>
                    )}
                </ModelTreeNodeShell>
            </li>
        )
    }

    const { counts, hasDifferences } = diffResult
    const hiddenChanges = unreachableChanges ?? []
    const hiddenCount = hiddenChanges.length
    const visibleDiffCount = counts.totalDiffs
    const totalDiffCount = visibleDiffCount + hiddenCount
    const colorA = formatColorInfo(selectedNode?.snapshotA)
    const colorB = formatColorInfo(selectedNode?.snapshotB)
    const showColorRow = Boolean(colorA.label !== '—' || colorB.label !== '—')

    return (
        <div className={`widget model-tree model-tree-diff${treeOnly ? ' is-tree-only' : ''}`}>
            {!treeOnly && (
                <>
                    <div className='model-tree-diff-summary' aria-label='Changes summary'>
                        <span className='model-tree-diff-pill status-only-a'>Only in {resolvedLabelA}: {counts.onlyA}</span>
                        <span className='model-tree-diff-pill status-only-b'>Only in {resolvedLabelB}: {counts.onlyB}</span>
                        <span className='model-tree-diff-pill status-modified'>Changed: {counts.modified}</span>
                        <span className='model-tree-diff-pill status-unchanged'>Unchanged: {counts.unchanged}</span>
                    </div>

                    <div className='model-tree-diff-toolbar'>
                        <SignatureTabs
                            mode='filter'
                            variant='segmented'
                            size='sm'
                            overflow='stretch'
                            ariaLabel='Filter changes'
                            idPrefix='model-tree-diff-filter'
                            className='model-tree-diff-filter-group'
                            items={[
                                { id: 'all', label: 'All' },
                                { id: 'diff', label: 'Changes only' }
                            ]}
                            activeId={filterMode}
                            onChange={id => setFilterMode(id as TreeDiffFilterMode)}
                        />

                        <div className='model-tree-diff-expand-group'>
                            <button
                                type='button'
                                className='model-tree-diff-tool-btn'
                                onClick={handleExpandAll}
                            >
                                Expand all
                            </button>
                            <button
                                type='button'
                                className='model-tree-diff-tool-btn'
                                onClick={handleCollapseUnchanged}
                            >
                                Collapse unchanged
                            </button>
                        </div>
                    </div>

                    {hiddenCount > 0 && (
                        <div className='model-tree-diff-hidden-banner' role='status' aria-live='polite'>
                            <div className='model-tree-diff-hidden-text'>
                                {visibleDiffCount === 0
                                    ? `0 differences shown (${hiddenCount} in other options; ${totalDiffCount} total).`
                                    : `Showing ${visibleDiffCount} of ${totalDiffCount} differences (${hiddenCount} in other options):`}
                            </div>
                            <div className='model-tree-diff-hidden-actions'>
                                {hiddenChanges.map(item => (
                                    <button
                                        key={item.featureId}
                                        type='button'
                                        className='model-tree-diff-hidden-btn'
                                        onClick={() => onRevealOption?.(item.featureId)}
                                    >
                                        <span>{item.label} → Show</span>
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}

                    {!hasDifferences && (
                        <div className='model-tree-diff-identical' role='status'>
                            {hiddenCount > 0
                                ? `No differences in currently shown options (${hiddenCount} ${hiddenCount === 1 ? 'change' : 'changes'} in other options above).`
                                : 'Identical model structure and parts'}
                        </div>
                    )}
                </>
            )}

            {visibleRoot ? (
                <div className='model-tree-diff-tree-scroll'>
                    <ul className='model-tree-list model-tree-diff-list root' role='tree' aria-label='Model changes tree'>
                        {renderTreeNode(visibleRoot, true)}
                    </ul>
                </div>
            ) : (
                <p className='compare-details-placeholder'>
                    {treeOnly ? 'No changes to display.' : 'No changes to display in Changes only view.'}
                </p>
            )}

            {!treeOnly && (selectedNode ? (
                <div className='model-tree-diff-inspector' aria-label='Selected item details'>
                    <div className='model-tree-diff-inspector-head'>
                        <span className='model-tree-diff-inspector-title'>
                            {(selectedNode.snapshotA ?? selectedNode.snapshotB)?.displayName || 'Item'}
                        </span>
                        <span className={`model-tree-diff-badge status-${selectedNode.status}`}>
                            {getStatusBadgeLabel(selectedNode, resolvedLabels)}
                        </span>
                    </div>

                    {selectedNode.changes.length > 0 && (
                        <div className='model-tree-diff-inspector-chips'>
                            {selectedNode.changes.map(kind => (
                                <span key={kind} className={`model-tree-diff-chip chip-${kind}`}>
                                    {CHANGE_LABELS[kind]}
                                </span>
                            ))}
                        </div>
                    )}

                    <div className='model-tree-diff-inspector-grid'>
                        <span className='model-tree-diff-inspector-col-head'>Property</span>
                        <span className='model-tree-diff-inspector-col-head is-a'>
                            {resolvedLabelA}
                        </span>
                        <span className='model-tree-diff-inspector-col-head is-b'>
                            {resolvedLabelB}
                        </span>

                        <span className='model-tree-diff-inspector-prop'>Name</span>
                        <span className='model-tree-diff-inspector-val'>{selectedNode.snapshotA?.name || '—'}</span>
                        <span className='model-tree-diff-inspector-val'>{selectedNode.snapshotB?.name || '—'}</span>

                        <span className='model-tree-diff-inspector-prop'>Type</span>
                        <span className='model-tree-diff-inspector-val'>
                            {formatSnapshotTypeLabel(selectedNode.snapshotA, selectedNode.snapshotB)}
                        </span>
                        <span className='model-tree-diff-inspector-val'>
                            {formatSnapshotTypeLabel(selectedNode.snapshotB, selectedNode.snapshotA)}
                        </span>

                        <span className='model-tree-diff-inspector-prop'>Position</span>
                        <span className='model-tree-diff-inspector-val'>{formatVec3(selectedNode.snapshotA?.position)}</span>
                        <span className='model-tree-diff-inspector-val'>{formatVec3(selectedNode.snapshotB?.position)}</span>

                        <span className='model-tree-diff-inspector-prop'>Rotation</span>
                        <span className='model-tree-diff-inspector-val'>{formatVec3(selectedNode.snapshotA?.rotationDeg, '°')}</span>
                        <span className='model-tree-diff-inspector-val'>{formatVec3(selectedNode.snapshotB?.rotationDeg, '°')}</span>

                        <span className='model-tree-diff-inspector-prop'>Scale</span>
                        <span className='model-tree-diff-inspector-val'>{formatVec3(selectedNode.snapshotA?.scale)}</span>
                        <span className='model-tree-diff-inspector-val'>{formatVec3(selectedNode.snapshotB?.scale)}</span>

                        {showColorRow && (
                            <>
                                <span className='model-tree-diff-inspector-prop'>Color</span>
                                <span className='model-tree-diff-inspector-val'>
                                    {colorA.hex && (
                                        <span
                                            className='model-tree-diff-color-swatch'
                                            style={{ backgroundColor: colorA.hex }}
                                            aria-hidden='true'
                                        />
                                    )}
                                    <span>{colorA.label}</span>
                                </span>
                                <span className='model-tree-diff-inspector-val'>
                                    {colorB.hex && (
                                        <span
                                            className='model-tree-diff-color-swatch'
                                            style={{ backgroundColor: colorB.hex }}
                                            aria-hidden='true'
                                        />
                                    )}
                                    <span>{colorB.label}</span>
                                </span>
                            </>
                        )}

                        <span className='model-tree-diff-inspector-prop' title='3D shapes and points'>Shape detail</span>
                        <span
                            className='model-tree-diff-inspector-val'
                            title={selectedNode.snapshotA
                                ? `${selectedNode.snapshotA.meshCount} shapes, ${selectedNode.snapshotA.vertexCount} points`
                                : undefined}
                        >
                            {selectedNode.snapshotA
                                ? `${selectedNode.snapshotA.meshCount} / ${selectedNode.snapshotA.vertexCount}`
                                : '—'}
                        </span>
                        <span
                            className='model-tree-diff-inspector-val'
                            title={selectedNode.snapshotB
                                ? `${selectedNode.snapshotB.meshCount} shapes, ${selectedNode.snapshotB.vertexCount} points`
                                : undefined}
                        >
                            {selectedNode.snapshotB
                                ? `${selectedNode.snapshotB.meshCount} / ${selectedNode.snapshotB.vertexCount}`
                                : '—'}
                        </span>
                    </div>
                </div>
            ) : (
                <p className='model-tree-diff-inspector-hint'>
                    Select any item above to compare {resolvedLabelA} and {resolvedLabelB}.
                </p>
            ))}
        </div>
    )
}
