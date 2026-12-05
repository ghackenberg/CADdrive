import * as React from 'react'

import { Group, Object3D } from 'three'

import { canonicalizeUvrId, parseUvrSubmodelName } from 'productboard-ldraw'

import { CADDRIVE_PART_MIME, formatPartMarkdown } from '../../functions/commentContent'
import { comparePath } from '../../functions/path'
import { formatModelGraphNodeName, humanizeUvrIdentifier } from '../../functions/plainLabels'
import { ChevronDownIcon, ChevronRightIcon, VariantsIcon } from '../icons/EditorIcons'
import { UVR_PART_MODULE_DRAG_MIME } from '../uvr/UvrFeatureTreeGraph'

import ObjectIcon from '/src/images/types/Object.png'
import GroupIcon from '/src/images/types/Group.png'
import LineIcon from '/src/images/types/Line.png'
import MeshIcon from '/src/images/types/Mesh.png'
import BoneIcon from '/src/images/types/Bone.png'
import CameraIcon from '/src/images/types/Camera.png'

export { isWideModelGraphViewport } from './LiveModelStage'

export const MODEL_GRAPH_BRICK_DRAG_MIME = 'application/x-caddrive-model-graph-bricks'

const icons: {[key: string]: string} = {
    Object3D: ObjectIcon,
    Group: GroupIcon,
    LineSegments: LineIcon,
    Mesh: MeshIcon,
    SkinnedMesh: MeshIcon,
    Bone: BoneIcon,
    PerspectiveCamera: CameraIcon
}

export interface ModelGraphPartDragMeta {
    productId: string
    versionId: string
    versionLabel?: string
}

export interface ModelGraphGroupTarget {
    id: string
    label: string
    submodelName: string
}

export interface ModelGraphProps {
    model: Group
    highlighted?: string[]
    marked?: string[]
    selected?: string[]
    partDragMeta?: ModelGraphPartDragMeta
    onPartDragStart?: (object: Object3D, path: string, event: React.DragEvent<HTMLAnchorElement>) => void
    over?: (object: Object3D) => void
    out?: (object: Object3D) => void
    click?: (object: Object3D) => void
    readOnly?: boolean
    showDesignRules?: boolean
    onShowDesignRulesChange?: (show: boolean) => void
    onReparentParts?: (partIds: string[], targetSubmodelName: string | null) => void
    onMoveSelectionToGroup?: (targetSubmodelName: string | null) => void
    partGroupTargets?: ModelGraphGroupTarget[]
    focusedPartModuleId?: string | null
    onRevealInVariants?: (targetId: string, tier?: 'feature' | 'part' | 'configuration') => void
    onInspectUvrFeature?: (featureId: string) => void
}

type NodeUvrTier = 'configuration' | 'constraint' | 'feature' | 'part' | 'other'

interface BrickDragState {
    partIds: string[]
    sourceContainers: Set<string | null>
}

interface TreeAnalysis {
    hasDesignRules: boolean
    hasUvrStructure: boolean
    brickByPath: Map<string, { partId: string; parentSubmodelName: string | null }>
    derivedTargets: ModelGraphGroupTarget[]
    collapseKeysByPath: Map<string, string[]>
    pathsByCanonicalUvrId: Map<string, string[]>
}

function getRawNodeName(object: Object3D): string {
    const sub = object.userData?.['submodel']
    if (typeof sub === 'string' && sub.trim().length > 0) {
        return sub.trim()
    }
    return (object.name || '').trim()
}

function isGroupNode(object: Object3D, isRoot: boolean): boolean {
    if (isRoot) {
        return true
    }
    if (object.userData?.['isSubmodel']) {
        return true
    }
    const rawName = getRawNodeName(object)
    if (!rawName) {
        return false
    }
    if (/^(?:ct|ft|pt)_/i.test(rawName) || /\.(?:ldr|mpd)$/i.test(rawName)) {
        return true
    }
    if (object instanceof Group && !rawName.toLowerCase().endsWith('.dat')) {
        return object.children.some(child => Boolean(child.name))
    }
    return false
}

function isLeafBrickNode(object: Object3D, isRoot: boolean): boolean {
    return !isRoot && !isGroupNode(object, false) && Boolean(object.name)
}

function isDatBrickNode(object: Object3D, isRoot: boolean): boolean {
    if (!isLeafBrickNode(object, isRoot)) {
        return false
    }
    return getRawNodeName(object).toLowerCase().endsWith('.dat')
}

function resolveUvrTierInfo(object: Object3D, isRoot: boolean): {
    tier: NodeUvrTier | null
    canonicalId: string
    rawName: string
} {
    const rawName = getRawNodeName(object)
    if (isRoot || !rawName || !isGroupNode(object, false)) {
        return { tier: null, canonicalId: '', rawName }
    }
    const parsed = parseUvrSubmodelName(rawName)
    if (parsed.tier === 'other') {
        return { tier: null, canonicalId: '', rawName }
    }
    return {
        tier: parsed.tier,
        canonicalId: canonicalizeUvrId(parsed.id || rawName),
        rawName
    }
}

function isDesignRuleNode(object: Object3D, isRoot: boolean): boolean {
    const { tier } = resolveUvrTierInfo(object, isRoot)
    return tier === 'configuration' || tier === 'constraint'
}

function countBricksInSubtree(object: Object3D, isRoot: boolean): number {
    if (!isRoot && isLeafBrickNode(object, false)) {
        return 1
    }
    if (!isRoot && isDesignRuleNode(object, false)) {
        return 0
    }
    let count = 0
    for (const child of object.children) {
        if (!child.name) {
            continue
        }
        count += countBricksInSubtree(child, false)
    }
    return count
}

function getNodeCollapseKey(object: Object3D, path: string): string {
    const id = object.userData?.['id']
    return id ? String(id) : path
}

function analyzeModelTree(root: Group): TreeAnalysis {
    let hasDesignRules = false
    let hasUvrStructure = false
    const brickByPath = new Map<string, { partId: string; parentSubmodelName: string | null }>()
    const targetByCanonId = new Map<string, ModelGraphGroupTarget>()
    const collapseKeysByPath = new Map<string, string[]>()
    const pathsByCanonicalUvrId = new Map<string, string[]>()

    const visit = (
        node: Object3D,
        path: string,
        isRoot: boolean,
        parentSubmodelName: string | null,
        ancestorCollapseKeys: string[]
    ) => {
        const currentKey = getNodeCollapseKey(node, path)
        collapseKeysByPath.set(path, ancestorCollapseKeys)

        const tierInfo = resolveUvrTierInfo(node, isRoot)
        if (tierInfo.tier === 'configuration' || tierInfo.tier === 'constraint') {
            hasDesignRules = true
            hasUvrStructure = true
        } else if (tierInfo.tier === 'feature' || tierInfo.tier === 'part') {
            hasUvrStructure = true
        }

        if (tierInfo.canonicalId) {
            const list = pathsByCanonicalUvrId.get(tierInfo.canonicalId) || []
            list.push(path)
            pathsByCanonicalUvrId.set(tierInfo.canonicalId, list)
        }

        if (tierInfo.tier === 'part' && tierInfo.canonicalId && !targetByCanonId.has(tierInfo.canonicalId)) {
            targetByCanonId.set(tierInfo.canonicalId, {
                id: tierInfo.canonicalId,
                label: humanizeUvrIdentifier(tierInfo.canonicalId) || tierInfo.rawName,
                submodelName: tierInfo.rawName
            })
        }

        if (isLeafBrickNode(node, isRoot)) {
            const partId = String(node.userData?.['id'] || '')
            if (partId) {
                brickByPath.set(path, { partId, parentSubmodelName })
            }
            return
        }

        const nextParentSubmodel = isRoot
            ? null
            : (isGroupNode(node, false) ? (tierInfo.rawName || parentSubmodelName) : parentSubmodelName)
        const nextAncestors = [...ancestorCollapseKeys, currentKey]

        node.children.forEach((child, idx) => {
            if (!child.name) {
                return
            }
            visit(child, `${path}-${idx}`, false, nextParentSubmodel, nextAncestors)
        })
    }

    visit(root, '0', true, null, [])

    return {
        hasDesignRules,
        hasUvrStructure,
        brickByPath,
        derivedTargets: Array.from(targetByCanonId.values()).sort((a, b) => a.label.localeCompare(b.label)),
        collapseKeysByPath,
        pathsByCanonicalUvrId
    }
}

function getTierBadgeMeta(tier: NodeUvrTier | null): { label: string; className: string } | null {
    switch (tier) {
        case 'feature':
            return { label: 'Choice', className: 'model-graph-badge tier-choice' }
        case 'part':
            return { label: 'Group', className: 'model-graph-badge tier-group' }
        case 'configuration':
            return { label: 'Design', className: 'model-graph-badge tier-design' }
        case 'constraint':
            return { label: 'Rule', className: 'model-graph-badge tier-rule' }
        default:
            return null
    }
}

interface SharedNodeProps {
    highlighted?: string[]
    marked?: string[]
    selected?: string[]
    selectedBrickIds: string[]
    brickByPath: Map<string, { partId: string; parentSubmodelName: string | null }>
    partDragMeta?: ModelGraphPartDragMeta
    onPartDragStart?: (object: Object3D, path: string, event: React.DragEvent<HTMLAnchorElement>) => void
    over?: (object: Object3D) => void
    out?: (object: Object3D) => void
    click?: (object: Object3D) => void
    readOnly: boolean
    showDesignRules: boolean
    showUnassignedBadges: boolean
    collapsedKeys: Record<string, boolean>
    onToggleCollapse: (collapseKey: string) => void
    canReparent: boolean
    groupTargets: ModelGraphGroupTarget[]
    moveMenuPath: string | null
    onToggleMoveMenu: (path: string | null) => void
    onMoveBricks: (partIds: string[], targetSubmodelName: string | null) => void
    activeDragRef: React.MutableRefObject<BrickDragState | null>
    dropTargetPath: string | null
    onSetDropTargetPath: (path: string | null) => void
    focusedCanonicalId: string | null
    focusedAnchorRef: React.MutableRefObject<HTMLDivElement | null>
    onRevealInVariants?: (targetId: string, tier?: 'feature' | 'part' | 'configuration') => void
    onInspectUvrFeature?: (featureId: string) => void
}

const NodeItem: React.FC<{
    path: string
    object: Object3D
    parentSubmodelName: string | null
    shared: SharedNodeProps
}> = ({ path, object, parentSubmodelName, shared }) => {
    const isRoot = path === '0'
    const rawName = getRawNodeName(object)
    const isGroup = isGroupNode(object, isRoot)
    const isLeafBrick = isLeafBrickNode(object, isRoot)
    const isDatBrick = isDatBrickNode(object, isRoot)
    const tierInfo = resolveUvrTierInfo(object, isRoot)
    const partId = String(object.userData?.['id'] || '')

    const over = shared.over || function() {/*empty*/}
    const out = shared.out || function() {/*empty*/}
    const click = shared.click || function() {/*empty*/}

    const highlighted = (shared.highlighted || []).filter(prefix => comparePath(prefix, path)).length !== 0
    const marked = (shared.marked || []).filter(prefix => comparePath(prefix, path)).length !== 0
    const selected = (shared.selected || []).filter(prefix => comparePath(prefix, path)).length !== 0
    const isFocusedModule = Boolean(
        shared.focusedCanonicalId && tierInfo.canonicalId && shared.focusedCanonicalId === tierInfo.canonicalId
    )

    const classes = [
        highlighted && 'highlighted',
        marked && 'marked',
        selected && 'selected',
        isFocusedModule && 'focused'
    ].filter(Boolean).join(' ')

    const visibleChildren = React.useMemo(() => {
        if (!isGroup) {
            return []
        }
        return object.children
            .map((child, originalIndex) => ({ child, originalIndex }))
            .filter(({ child }) => {
                if (!child.name) {
                    return false
                }
                if (!shared.showDesignRules && isDesignRuleNode(child, false)) {
                    return false
                }
                return true
            })
    }, [isGroup, object.children, shared.showDesignRules])

    const collapseKey = getNodeCollapseKey(object, path)
    const hasChildren = visibleChildren.length > 0
    const isCollapsed = hasChildren && Boolean(shared.collapsedKeys[collapseKey])

    const brickCount = React.useMemo(
        () => (isGroup && tierInfo.tier !== 'configuration' && tierInfo.tier !== 'constraint'
            ? countBricksInSubtree(object, isRoot)
            : 0),
        [isGroup, isRoot, object, tierInfo.tier]
    )

    const tierBadge = getTierBadgeMeta(tierInfo.tier)
    const showUnassignedBadge = Boolean(
        shared.showUnassignedBadges
        && parentSubmodelName === null
        && isDatBrick
    )

    const isPartModuleDrag = !shared.readOnly && tierInfo.tier === 'part' && Boolean(rawName)
    const isBrickReparentDrag = !shared.readOnly && shared.canReparent && isLeafBrick && Boolean(partId)
    const canDragNode = Boolean(shared.partDragMeta || shared.onPartDragStart || isPartModuleDrag || isBrickReparentDrag)

    const isDropTargetContainer = !shared.readOnly && shared.canReparent && (
        isRoot || (isGroup && (tierInfo.tier === 'part' || tierInfo.tier === null))
    )
    const dropContainerSubmodelName = isRoot ? null : rawName
    const isDropActive = shared.dropTargetPath === path

    const displayName = object.name
        ? formatModelGraphNodeName(object.name)
        : (object.parent && object.parent.type !== 'Scene' && !object.parent.userData?.['isModelAnchor']
            ? 'Anonymous'
            : 'Model')

    const handleDragStart = (event: React.DragEvent<HTMLAnchorElement>) => {
        if (!canDragNode) {
            return
        }
        event.stopPropagation()

        if (event.dataTransfer) {
            event.dataTransfer.effectAllowed = 'all'
            if (isPartModuleDrag) {
                event.dataTransfer.setData(UVR_PART_MODULE_DRAG_MIME, rawName)
            }
            if (isBrickReparentDrag) {
                const draggedIds = selected && shared.selectedBrickIds.length > 0
                    ? (shared.selectedBrickIds.includes(partId) ? shared.selectedBrickIds : [partId, ...shared.selectedBrickIds])
                    : [partId]
                const sourceContainers = new Set<string | null>()
                if (selected && shared.selectedBrickIds.length > 0) {
                    for (const [bPath, info] of shared.brickByPath.entries()) {
                        if (draggedIds.includes(info.partId) && (shared.selected || []).some(p => comparePath(p, bPath))) {
                            sourceContainers.add(info.parentSubmodelName)
                        }
                    }
                }
                if (sourceContainers.size === 0) {
                    sourceContainers.add(parentSubmodelName)
                }
                shared.activeDragRef.current = {
                    partIds: Array.from(new Set(draggedIds)),
                    sourceContainers
                }
                event.dataTransfer.setData(
                    MODEL_GRAPH_BRICK_DRAG_MIME,
                    JSON.stringify({ partIds: Array.from(new Set(draggedIds)) })
                )
            }
            if (shared.partDragMeta) {
                const payload = {
                    productId: shared.partDragMeta.productId,
                    versionId: shared.partDragMeta.versionId,
                    objectPath: path,
                    objectName: displayName || 'Model',
                    display: 'inline' as const,
                    ...(shared.partDragMeta.versionLabel ? { versionLabel: shared.partDragMeta.versionLabel } : {})
                }
                event.dataTransfer.setData(CADDRIVE_PART_MIME, JSON.stringify(payload))
                event.dataTransfer.setData('text/plain', formatPartMarkdown(payload))
            } else if (isPartModuleDrag || isBrickReparentDrag) {
                event.dataTransfer.setData('text/plain', rawName || displayName)
            }
        }
        shared.onPartDragStart?.(object, path, event)
    }

    const handleDragEnd = () => {
        shared.activeDragRef.current = null
        shared.onSetDropTargetPath(null)
    }

    const canAcceptBrickDrop = (event: React.DragEvent<HTMLElement>): string[] | null => {
        if (!isDropTargetContainer) {
            return null
        }
        const types = Array.from(event.dataTransfer?.types || [])
        const activeDrag = shared.activeDragRef.current
        if (!activeDrag && !types.includes(MODEL_GRAPH_BRICK_DRAG_MIME)) {
            return null
        }
        if (
            activeDrag
            && activeDrag.sourceContainers.size === 1
            && activeDrag.sourceContainers.has(dropContainerSubmodelName)
        ) {
            return null
        }
        return activeDrag?.partIds || []
    }

    const handleRowDragOver = (event: React.DragEvent<HTMLDivElement>) => {
        if (!canAcceptBrickDrop(event)) {
            return
        }
        event.preventDefault()
        event.stopPropagation()
        if (event.dataTransfer) {
            event.dataTransfer.dropEffect = 'move'
        }
        if (shared.dropTargetPath !== path) {
            shared.onSetDropTargetPath(path)
        }
    }

    const handleRowDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
        if (shared.dropTargetPath !== path) {
            return
        }
        const related = event.relatedTarget as Node | null
        if (related && event.currentTarget.contains(related)) {
            return
        }
        shared.onSetDropTargetPath(null)
    }

    const handleRowDrop = (event: React.DragEvent<HTMLDivElement>) => {
        if (!isDropTargetContainer) {
            return
        }
        let droppedPartIds: string[] = []
        const rawPayload = event.dataTransfer?.getData(MODEL_GRAPH_BRICK_DRAG_MIME)
        if (rawPayload) {
            try {
                const parsed = JSON.parse(rawPayload) as { partIds?: unknown }
                if (Array.isArray(parsed.partIds)) {
                    droppedPartIds = parsed.partIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
                }
            } catch {
                // fall back to activeDragRef
            }
        }
        if (droppedPartIds.length === 0 && shared.activeDragRef.current) {
            droppedPartIds = shared.activeDragRef.current.partIds
        }
        if (droppedPartIds.length === 0) {
            return
        }
        if (
            shared.activeDragRef.current
            && shared.activeDragRef.current.sourceContainers.size === 1
            && shared.activeDragRef.current.sourceContainers.has(dropContainerSubmodelName)
        ) {
            return
        }
        event.preventDefault()
        event.stopPropagation()
        shared.activeDragRef.current = null
        shared.onSetDropTargetPath(null)
        shared.onMoveBricks(droppedPartIds, dropContainerSubmodelName)
    }

    const availableMoveTargets = React.useMemo(() => {
        if (shared.readOnly || !shared.canReparent || !isLeafBrick || !partId) {
            return []
        }
        const currentCanon = parentSubmodelName ? canonicalizeUvrId(parentSubmodelName) : ''
        return shared.groupTargets.filter(target => canonicalizeUvrId(target.submodelName) !== currentCanon)
    }, [isLeafBrick, parentSubmodelName, partId, shared.canReparent, shared.groupTargets, shared.readOnly])

    const canShowMoveAction = Boolean(
        !shared.readOnly
        && shared.canReparent
        && isLeafBrick
        && partId
        && (availableMoveTargets.length > 0 || parentSubmodelName !== null)
    )
    const isMoveMenuOpen = shared.moveMenuPath === path

    const canRevealInVariants = Boolean(
        !isRoot
        && (tierInfo.tier === 'feature' || tierInfo.tier === 'part' || tierInfo.tier === 'configuration')
        && tierInfo.canonicalId
        && (shared.onRevealInVariants || shared.onInspectUvrFeature)
    )

    const nextParentSubmodel = isRoot
        ? null
        : (isGroup ? (rawName || parentSubmodelName) : parentSubmodelName)

    return (
        <div className='model-graph-node'>
            <div
                ref={isFocusedModule ? node => {
                    if (node) {
                        shared.focusedAnchorRef.current = node
                    }
                } : undefined}
                className={[
                    'model-graph-row',
                    isFocusedModule ? 'is-focused-module' : '',
                    isDropActive ? 'is-drop-target' : ''
                ].filter(Boolean).join(' ')}
                aria-current={isFocusedModule ? 'true' : undefined}
                onDragOver={isDropTargetContainer ? handleRowDragOver : undefined}
                onDragLeave={isDropTargetContainer ? handleRowDragLeave : undefined}
                onDrop={isDropTargetContainer ? handleRowDrop : undefined}
            >
                {hasChildren ? (
                    <button
                        type='button'
                        className='model-graph-toggle-btn'
                        aria-expanded={!isCollapsed}
                        aria-label={isCollapsed ? `Expand ${displayName}` : `Collapse ${displayName}`}
                        title={isCollapsed ? `Expand ${displayName}` : `Collapse ${displayName}`}
                        onClick={event => {
                            event.stopPropagation()
                            shared.onToggleCollapse(collapseKey)
                        }}
                    >
                        {isCollapsed ? <ChevronRightIcon/> : <ChevronDownIcon/>}
                    </button>
                ) : (
                    isGroup ? <span className='model-graph-toggle-spacer' aria-hidden='true'/> : null
                )}

                <a
                    onMouseOver={() => over(object)}
                    onMouseOut={() => out(object)}
                    onClick={() => click(object)}
                    draggable={canDragNode || undefined}
                    onDragStart={canDragNode ? handleDragStart : undefined}
                    onDragEnd={canDragNode ? handleDragEnd : undefined}
                    className={classes}
                >
                    <img src={icons[object.type]} className='icon small' alt=''/>
                    {object.name ? (
                        <span>{displayName}</span>
                    ) : (
                        object.parent && object.parent.type !== 'Scene' && !object.parent.userData?.['isModelAnchor'] ? (
                            <em>Anonymous</em>
                        ) : (
                            <span>Model</span>
                        )
                    )}
                </a>

                {tierBadge && (
                    <span className={tierBadge.className}>{tierBadge.label}</span>
                )}

                {showUnassignedBadge && (
                    <span className='model-graph-badge tier-unassigned'>Unassigned</span>
                )}

                {isGroup && tierInfo.tier !== 'configuration' && tierInfo.tier !== 'constraint' && (
                    <span className='model-graph-count'>
                        {brickCount} {brickCount === 1 ? 'brick' : 'bricks'}
                    </span>
                )}

                {canRevealInVariants && (
                    <button
                        type='button'
                        className='model-graph-inline-btn model-graph-variants-btn'
                        title={`Show ${displayName} in Variants`}
                        aria-label={`Show ${displayName} in Variants`}
                        onClick={event => {
                            event.stopPropagation()
                            const revealTier = tierInfo.tier === 'part'
                                ? 'part'
                                : tierInfo.tier === 'configuration'
                                    ? 'configuration'
                                    : 'feature'
                            if (revealTier === 'feature' && shared.onInspectUvrFeature) {
                                shared.onInspectUvrFeature(tierInfo.canonicalId)
                            } else if (shared.onRevealInVariants) {
                                shared.onRevealInVariants(tierInfo.canonicalId, revealTier)
                            } else if (shared.onInspectUvrFeature) {
                                shared.onInspectUvrFeature(tierInfo.canonicalId)
                            }
                        }}
                    >
                        <VariantsIcon/>
                        <span>Variants</span>
                    </button>
                )}

                {canShowMoveAction && (
                    <button
                        type='button'
                        className={`model-graph-inline-btn model-graph-move-btn ${isMoveMenuOpen ? 'active' : ''}`}
                        aria-expanded={isMoveMenuOpen}
                        aria-label={`Move ${displayName} to group`}
                        title='Move to Group'
                        onClick={event => {
                            event.stopPropagation()
                            shared.onToggleMoveMenu(isMoveMenuOpen ? null : path)
                        }}
                    >
                        <span>Move to Group</span>
                    </button>
                )}
            </div>

            {canShowMoveAction && isMoveMenuOpen && (
                <div
                    className='model-graph-move-menu'
                    role='group'
                    aria-label={`Choose group for ${displayName}`}
                    onClick={event => event.stopPropagation()}
                >
                    {parentSubmodelName !== null && (
                        <button
                            type='button'
                            className='model-graph-move-option'
                            onClick={() => shared.onMoveBricks([partId], null)}
                        >
                            Root (Unassigned)
                        </button>
                    )}
                    {availableMoveTargets.map(target => (
                        <button
                            key={target.id || target.submodelName}
                            type='button'
                            className='model-graph-move-option'
                            onClick={() => shared.onMoveBricks([partId], target.submodelName)}
                        >
                            {target.label}
                        </button>
                    ))}
                    <button
                        type='button'
                        className='model-graph-move-cancel'
                        onClick={() => shared.onToggleMoveMenu(null)}
                    >
                        Cancel
                    </button>
                </div>
            )}

            {hasChildren && !isCollapsed && (
                <div>
                    <ul>
                        {visibleChildren.map(({ child, originalIndex }) => (
                            <li key={originalIndex}>
                                <NodeItem
                                    path={`${path}-${originalIndex}`}
                                    object={child}
                                    parentSubmodelName={nextParentSubmodel}
                                    shared={shared}
                                />
                            </li>
                        ))}
                    </ul>
                </div>
            )}
        </div>
    )
}

export const ModelGraph: React.FC<ModelGraphProps> = (props) => {
    const [internalShowDesignRules, setInternalShowDesignRules] = React.useState(false)
    const [collapsedKeys, setCollapsedKeys] = React.useState<Record<string, boolean>>({})
    const [moveMenuPath, setMoveMenuPath] = React.useState<string | null>(null)
    const [dropTargetPath, setDropTargetPath] = React.useState<string | null>(null)

    const activeDragRef = React.useRef<BrickDragState | null>(null)
    const focusedAnchorRef = React.useRef<HTMLDivElement | null>(null)

    const isShowRulesControlled = props.showDesignRules !== undefined
    const effectiveShowDesignRules = isShowRulesControlled ? Boolean(props.showDesignRules) : internalShowDesignRules

    const handleToggleDesignRules = React.useCallback((next: boolean) => {
        if (!isShowRulesControlled) {
            setInternalShowDesignRules(next)
        }
        props.onShowDesignRulesChange?.(next)
    }, [isShowRulesControlled, props.onShowDesignRulesChange])

    const analysis = React.useMemo(() => analyzeModelTree(props.model), [props.model])

    const effectiveTargets = React.useMemo<ModelGraphGroupTarget[]>(() => {
        const merged = new Map<string, ModelGraphGroupTarget>()
        for (const target of props.partGroupTargets || []) {
            const canon = canonicalizeUvrId(target.submodelName || target.id)
            if (canon) {
                merged.set(canon, target)
            }
        }
        for (const target of analysis.derivedTargets) {
            const canon = canonicalizeUvrId(target.submodelName || target.id)
            if (canon && !merged.has(canon)) {
                merged.set(canon, target)
            }
        }
        return Array.from(merged.values()).sort((a, b) => a.label.localeCompare(b.label))
    }, [analysis.derivedTargets, props.partGroupTargets])

    const selectedBrickInfo = React.useMemo(() => {
        const ids: string[] = []
        let hasNonRootBrick = false
        const selectedPrefixes = props.selected || []
        if (selectedPrefixes.length > 0) {
            for (const [bPath, info] of analysis.brickByPath.entries()) {
                if (selectedPrefixes.some(prefix => comparePath(prefix, bPath))) {
                    ids.push(info.partId)
                    if (info.parentSubmodelName !== null) {
                        hasNonRootBrick = true
                    }
                }
            }
        }
        return {
            selectedBrickIds: Array.from(new Set(ids)),
            hasSelectedNonRootBrick: hasNonRootBrick
        }
    }, [analysis.brickByPath, props.selected])

    const focusedCanonicalId = React.useMemo(() => {
        if (!props.focusedPartModuleId) {
            return null
        }
        const canon = canonicalizeUvrId(props.focusedPartModuleId)
        return canon || null
    }, [props.focusedPartModuleId])

    // Auto-expand ancestors when focusedPartModuleId or 3D selection changes
    React.useEffect(() => {
        if (!focusedCanonicalId) {
            return
        }
        const matchingPaths = analysis.pathsByCanonicalUvrId.get(focusedCanonicalId) || []
        if (matchingPaths.length === 0) {
            return
        }
        const keysToExpand = new Set<string>()
        for (const mPath of matchingPaths) {
            for (const key of analysis.collapseKeysByPath.get(mPath) || []) {
                keysToExpand.add(key)
            }
        }
        if (keysToExpand.size > 0) {
            setCollapsedKeys(prev => {
                let changed = false
                const next = { ...prev }
                for (const key of keysToExpand) {
                    if (next[key]) {
                        delete next[key]
                        changed = true
                    }
                }
                return changed ? next : prev
            })
        }
    }, [analysis.collapseKeysByPath, analysis.pathsByCanonicalUvrId, focusedCanonicalId])

    React.useEffect(() => {
        if (focusedCanonicalId && focusedAnchorRef.current) {
            focusedAnchorRef.current.scrollIntoView?.({ block: 'nearest' })
        }
    }, [focusedCanonicalId])

    React.useEffect(() => {
        const selectedPrefixes = props.selected || []
        if (selectedPrefixes.length === 0) {
            return
        }
        const keysToExpand = new Set<string>()
        for (const [nodePath, ancestorKeys] of analysis.collapseKeysByPath.entries()) {
            if (selectedPrefixes.some(prefix => prefix === nodePath)) {
                for (const key of ancestorKeys) {
                    keysToExpand.add(key)
                }
            }
        }
        if (keysToExpand.size > 0) {
            setCollapsedKeys(prev => {
                let changed = false
                const next = { ...prev }
                for (const key of keysToExpand) {
                    if (next[key]) {
                        delete next[key]
                        changed = true
                    }
                }
                return changed ? next : prev
            })
        }
    }, [analysis.collapseKeysByPath, props.selected])

    const handleToggleCollapse = React.useCallback((collapseKey: string) => {
        setCollapsedKeys(prev => ({
            ...prev,
            [collapseKey]: !prev[collapseKey]
        }))
    }, [])

    const canReparent = Boolean(!props.readOnly && (props.onReparentParts || props.onMoveSelectionToGroup))

    const handleMoveBricks = React.useCallback((partIds: string[], targetSubmodelName: string | null) => {
        setMoveMenuPath(null)
        if (props.onReparentParts) {
            props.onReparentParts(partIds, targetSubmodelName)
        } else if (props.onMoveSelectionToGroup) {
            props.onMoveSelectionToGroup(targetSubmodelName)
        }
    }, [props.onMoveSelectionToGroup, props.onReparentParts])

    const showRulesToggle = analysis.hasDesignRules
        || props.showDesignRules !== undefined
        || props.onShowDesignRulesChange !== undefined

    const showSelectionMoveSelect = Boolean(
        canReparent
        && selectedBrickInfo.selectedBrickIds.length > 0
        && (effectiveTargets.length > 0 || selectedBrickInfo.hasSelectedNonRootBrick)
    )

    const shared: SharedNodeProps = {
        highlighted: props.highlighted,
        marked: props.marked,
        selected: props.selected,
        selectedBrickIds: selectedBrickInfo.selectedBrickIds,
        brickByPath: analysis.brickByPath,
        partDragMeta: props.partDragMeta,
        onPartDragStart: props.onPartDragStart,
        over: props.over,
        out: props.out,
        click: props.click,
        readOnly: Boolean(props.readOnly),
        showDesignRules: effectiveShowDesignRules,
        showUnassignedBadges: analysis.hasUvrStructure || effectiveTargets.length > 0 || Boolean(props.onReparentParts),
        collapsedKeys,
        onToggleCollapse: handleToggleCollapse,
        canReparent,
        groupTargets: effectiveTargets,
        moveMenuPath,
        onToggleMoveMenu: setMoveMenuPath,
        onMoveBricks: handleMoveBricks,
        activeDragRef,
        dropTargetPath,
        onSetDropTargetPath: setDropTargetPath,
        focusedCanonicalId,
        focusedAnchorRef,
        onRevealInVariants: props.onRevealInVariants,
        onInspectUvrFeature: props.onInspectUvrFeature
    }

    return (
        <div className='widget model_graph'>
            {(showRulesToggle || showSelectionMoveSelect) && (
                <div className='model-graph-toolbar'>
                    {showRulesToggle && (
                        <label className='model-graph-rules-toggle'>
                            <input
                                type='checkbox'
                                checked={effectiveShowDesignRules}
                                onChange={event => handleToggleDesignRules(event.currentTarget.checked)}
                            />
                            <span>Show Design Rules</span>
                        </label>
                    )}

                    {showSelectionMoveSelect && (
                        <select
                            className='model-graph-selection-move-select'
                            aria-label='Move selected bricks to group'
                            value=''
                            onChange={event => {
                                const val = event.currentTarget.value
                                if (!val) {
                                    return
                                }
                                const dest = val === '__ROOT__' ? null : val
                                if (props.onMoveSelectionToGroup) {
                                    props.onMoveSelectionToGroup(dest)
                                } else if (props.onReparentParts) {
                                    props.onReparentParts(selectedBrickInfo.selectedBrickIds, dest)
                                }
                            }}
                        >
                            <option value='' disabled>
                                Move {selectedBrickInfo.selectedBrickIds.length} to Group…
                            </option>
                            {selectedBrickInfo.hasSelectedNonRootBrick && (
                                <option value='__ROOT__'>Root (Unassigned)</option>
                            )}
                            {effectiveTargets.map(target => (
                                <option key={target.id || target.submodelName} value={target.submodelName}>
                                    {target.label}
                                </option>
                            ))}
                        </select>
                    )}
                </div>
            )}

            <NodeItem
                path='0'
                object={props.model}
                parentSubmodelName={null}
                shared={shared}
            />
        </div>
    )
}
