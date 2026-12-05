import * as React from 'react'
import { useEffect, useMemo, useState } from 'react'

import { Group } from 'three'

import { VersionRead } from 'productboard-common'

import {
    computeModelTreeDiff,
    filterModelTreeDiff,
    ModelTreeDiffNode,
    TreeDiffChangeKind,
    TreeDiffFilterMode,
    TreeDiffNodeSnapshot,
    Vec3Tuple
} from '../../functions/modelTreeDiff'
import { ChevronDownIcon, ChevronRightIcon } from '../icons/EditorIcons'
import { formatVersionTag } from '../views/ProductVersionContent'

import BoneIcon from '/src/images/types/Bone.png'
import CameraIcon from '/src/images/types/Camera.png'
import GroupIcon from '/src/images/types/Group.png'
import LineIcon from '/src/images/types/Line.png'
import MeshIcon from '/src/images/types/Mesh.png'
import ObjectIcon from '/src/images/types/Object.png'

const NODE_ICONS: Record<string, string> = {
    Object3D: ObjectIcon,
    Group: GroupIcon,
    LineSegments: LineIcon,
    Mesh: MeshIcon,
    SkinnedMesh: MeshIcon,
    Bone: BoneIcon,
    PerspectiveCamera: CameraIcon
}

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
        return `${labels.a} only`
    }
    if (node.status === 'only-b') {
        return `${labels.b} only`
    }
    if (node.status === 'modified') {
        return 'Changed'
    }
    return 'Same'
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
    onSelectNode?: (node: ModelTreeDiffNode | undefined) => void
}

export const ModelTreeDiff: React.FC<ModelTreeDiffProps> = ({
    modelA,
    modelB,
    versionA,
    versionB,
    labels = { a: 'A', b: 'B' },
    revision,
    initialFilter = 'all',
    initialSelectedKey,
    onSelectNode
}) => {
    const [filterMode, setFilterMode] = useState<TreeDiffFilterMode>(initialFilter)
    const [collapsedKeys, setCollapsedKeys] = useState<Set<string>>(() => new Set())
    const [selectedKey, setSelectedKey] = useState<string | undefined>(initialSelectedKey)

    const diffResult = useMemo(() => {
        void revision
        return modelA && modelB ? computeModelTreeDiff(modelA, modelB) : undefined
    }, [modelA, modelB, revision])

    useEffect(() => {
        setCollapsedKeys(new Set())
        setSelectedKey(initialSelectedKey)
    }, [modelA, modelB, initialSelectedKey])

    const visibleRoot = useMemo(
        () => (diffResult ? filterModelTreeDiff(diffResult.root, filterMode) : null),
        [diffResult, filterMode]
    )

    const selectedNode = useMemo(
        () => (diffResult ? findNodeByKey(diffResult.root, selectedKey) : undefined),
        [diffResult, selectedKey]
    )

    if (!modelA || !modelB || !diffResult) {
        return (
            <div className='widget model-tree-diff model-tree-diff-waiting'>
                <p className='compare-details-placeholder'>
                    Waiting for 3D geometry of both models...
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
        setSelectedKey(node.key)
        onSelectNode?.(node)
    }

    const renderTreeNode = (node: ModelTreeDiffNode): React.ReactNode => {
        const primarySnapshot = node.snapshotA ?? node.snapshotB
        const displayName = primarySnapshot?.displayName || 'Model'
        const iconSrc = NODE_ICONS[primarySnapshot?.objectType || 'Object3D'] || ObjectIcon
        const hasChildren = node.children.length > 0
        const isExpanded = !collapsedKeys.has(node.key)
        const isSelected = selectedNode?.key === node.key
        const isRenamed = node.changes.includes('renamed') && Boolean(node.snapshotA && node.snapshotB)

        return (
            <li key={node.key} className='model-tree-diff-item' role='treeitem' aria-expanded={hasChildren ? isExpanded : undefined} aria-selected={isSelected}>
                <div className={`model-tree-diff-row status-${node.status}${isSelected ? ' is-selected' : ''}`}>
                    {hasChildren ? (
                        <button
                            type='button'
                            className='model-tree-diff-toggle'
                            aria-label={isExpanded ? `Collapse ${displayName}` : `Expand ${displayName}`}
                            aria-expanded={isExpanded}
                            onClick={() => handleToggleExpand(node.key)}
                        >
                            {isExpanded ? <ChevronDownIcon/> : <ChevronRightIcon/>}
                        </button>
                    ) : (
                        <span className='model-tree-diff-toggle-spacer' aria-hidden='true'/>
                    )}

                    <button
                        type='button'
                        className='model-tree-diff-node-btn'
                        onClick={() => handleSelectNode(node)}
                        aria-pressed={isSelected}
                    >
                        <img src={iconSrc} alt='' className='icon small model-tree-diff-type-icon'/>
                        <span className='model-tree-diff-node-label'>
                            <span className='model-tree-diff-name'>{displayName}</span>
                            {isRenamed && node.snapshotB && (
                                <span className='model-tree-diff-rename-note'>
                                    vs {node.snapshotB.displayName}
                                </span>
                            )}
                        </span>

                        <span className='model-tree-diff-badges'>
                            {node.status === 'only-a' && (
                                <span className='model-tree-diff-badge status-only-a'>{labels.a} only</span>
                            )}
                            {node.status === 'only-b' && (
                                <span className='model-tree-diff-badge status-only-b'>{labels.b} only</span>
                            )}
                            {node.status === 'modified' && node.hasOwnChanges && (
                                <span className='model-tree-diff-badge status-modified'>Changed</span>
                            )}
                            {node.status === 'modified' && node.hasChildChanges && (
                                <span className='model-tree-diff-badge status-subtree'>
                                    {node.diffCounts.totalDiffs} diff{node.diffCounts.totalDiffs === 1 ? '' : 's'}
                                </span>
                            )}
                            {node.changes.map(kind => (
                                <span key={kind} className={`model-tree-diff-chip chip-${kind}`}>
                                    {CHANGE_LABELS[kind]}
                                </span>
                            ))}
                        </span>
                    </button>
                </div>

                {hasChildren && isExpanded && (
                    <ul className='model-tree-diff-list' role='group'>
                        {node.children.map(child => renderTreeNode(child))}
                    </ul>
                )}
            </li>
        )
    }

    const { counts, hasDifferences } = diffResult
    const colorA = formatColorInfo(selectedNode?.snapshotA)
    const colorB = formatColorInfo(selectedNode?.snapshotB)
    const showColorRow = Boolean(colorA.label !== '—' || colorB.label !== '—')

    return (
        <div className='widget model-tree-diff'>
            <div className='model-tree-diff-summary' aria-label='Model tree diff summary'>
                <span className='model-tree-diff-pill status-only-a'>{labels.a} only: {counts.onlyA}</span>
                <span className='model-tree-diff-pill status-only-b'>{labels.b} only: {counts.onlyB}</span>
                <span className='model-tree-diff-pill status-modified'>Changed: {counts.modified}</span>
                <span className='model-tree-diff-pill status-unchanged'>Same: {counts.unchanged}</span>
            </div>

            <div className='model-tree-diff-toolbar'>
                <div className='model-tree-diff-filter-group' role='group' aria-label='Filter model tree diff nodes'>
                    <button
                        type='button'
                        className={`model-tree-diff-tool-btn${filterMode === 'all' ? ' active' : ''}`}
                        aria-pressed={filterMode === 'all'}
                        onClick={() => setFilterMode('all')}
                    >
                        All
                    </button>
                    <button
                        type='button'
                        className={`model-tree-diff-tool-btn${filterMode === 'diff' ? ' active' : ''}`}
                        aria-pressed={filterMode === 'diff'}
                        onClick={() => setFilterMode('diff')}
                    >
                        Changes only
                    </button>
                </div>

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

            {!hasDifferences && (
                <div className='model-tree-diff-identical' role='status'>
                    Identical model structure and parts
                </div>
            )}

            {visibleRoot ? (
                <div className='model-tree-diff-tree-scroll'>
                    <ul className='model-tree-diff-list root' role='tree' aria-label='Model tree diff hierarchy'>
                        {renderTreeNode(visibleRoot)}
                    </ul>
                </div>
            ) : (
                <p className='compare-details-placeholder'>
                    No differences to display in Changes only view.
                </p>
            )}

            {selectedNode ? (
                <div className='model-tree-diff-inspector' aria-label='Selected node diff inspector'>
                    <div className='model-tree-diff-inspector-head'>
                        <span className='model-tree-diff-inspector-title'>
                            {(selectedNode.snapshotA ?? selectedNode.snapshotB)?.displayName || 'Node'}
                        </span>
                        <span className={`model-tree-diff-badge status-${selectedNode.status}`}>
                            {getStatusBadgeLabel(selectedNode, labels)}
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
                            {versionA ? `${labels.a} (${formatVersionTag(versionA)})` : (labels.a === 'A' ? 'Model A' : labels.a)}
                        </span>
                        <span className='model-tree-diff-inspector-col-head is-b'>
                            {versionB ? `${labels.b} (${formatVersionTag(versionB)})` : (labels.b === 'B' ? 'Model B' : labels.b)}
                        </span>

                        <span className='model-tree-diff-inspector-prop'>Name</span>
                        <span className='model-tree-diff-inspector-val'>{selectedNode.snapshotA?.name || '—'}</span>
                        <span className='model-tree-diff-inspector-val'>{selectedNode.snapshotB?.name || '—'}</span>

                        <span className='model-tree-diff-inspector-prop'>Type</span>
                        <span className='model-tree-diff-inspector-val'>{selectedNode.snapshotA?.objectType || '—'}</span>
                        <span className='model-tree-diff-inspector-val'>{selectedNode.snapshotB?.objectType || '—'}</span>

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

                        <span className='model-tree-diff-inspector-prop'>Meshes / Verts</span>
                        <span className='model-tree-diff-inspector-val'>
                            {selectedNode.snapshotA
                                ? `${selectedNode.snapshotA.meshCount} / ${selectedNode.snapshotA.vertexCount}`
                                : '—'}
                        </span>
                        <span className='model-tree-diff-inspector-val'>
                            {selectedNode.snapshotB
                                ? `${selectedNode.snapshotB.meshCount} / ${selectedNode.snapshotB.vertexCount}`
                                : '—'}
                        </span>
                    </div>
                </div>
            ) : (
                <p className='model-tree-diff-inspector-hint'>
                    Select any node above to inspect {labels.a} vs. {labels.b} transform, color, and geometry details.
                </p>
            )}
        </div>
    )
}
