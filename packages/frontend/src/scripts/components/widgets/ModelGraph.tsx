import * as React from 'react'

import { Group, Object3D } from 'three'

import {
    canonicalizeUvrId,
    parseUvrSubmodelName,
    UvrFeatureNature,
    UvrFeaturePresence,
    UvrGroupLogic,
    UvrLocalConstraint
} from 'productboard-ldraw'

import { CADDRIVE_PART_MIME, formatPartMarkdown } from '../../functions/commentContent'
import { comparePath } from '../../functions/path'
import { formatModelGraphNodeName, humanizeUvrIdentifier } from '../../functions/plainLabels'
import {
    BoneNodeIcon,
    CameraNodeIcon,
    ChevronDownIcon,
    ChevronRightIcon,
    ChoiceNodeIcon,
    DesignConfigIcon,
    EditorIconProps,
    LineNodeIcon,
    LockIcon,
    ObjectNodeIcon,
    PartGroupIcon,
    PartIcon,
    RuleConstraintIcon,
    SubmodelRefIcon,
    TreeIcon,
    VariantOptionalIcon,
    VariantOrIcon,
    VariantXorIcon
} from '../icons/EditorIcons'
import { UVR_PART_MODULE_DRAG_MIME } from '../uvr/UvrFeatureTreeGraph'

export { isWideModelGraphViewport } from './LiveModelStage'

export const MODEL_GRAPH_BRICK_DRAG_MIME = 'application/x-caddrive-model-graph-bricks'

export type ModelGraphNodeKind =
    | 'root'
    | 'design'
    | 'rule'
    | 'choice'
    | 'choice-xor'
    | 'choice-or'
    | 'choice-mandatory'
    | 'choice-optional'
    | 'group'
    | 'submodel'
    | 'part'
    | 'line'
    | 'bone'
    | 'camera'
    | 'object'

const NODE_TYPE_META: Record<ModelGraphNodeKind, {
    label: string
    Icon: React.FC<EditorIconProps>
}> = {
    root: { label: 'Model', Icon: TreeIcon },
    design: { label: 'Design', Icon: DesignConfigIcon },
    rule: { label: 'Rule', Icon: RuleConstraintIcon },
    choice: { label: 'Choice', Icon: ChoiceNodeIcon },
    'choice-xor': { label: 'Pick 1 Variant Group', Icon: VariantXorIcon },
    'choice-or': { label: 'Pick 1+ Variant Group', Icon: VariantOrIcon },
    'choice-mandatory': { label: 'Always Included', Icon: LockIcon },
    'choice-optional': { label: 'Optional Variant', Icon: VariantOptionalIcon },
    group: { label: 'Brick Group', Icon: PartGroupIcon },
    submodel: { label: 'Submodel / Reference', Icon: SubmodelRefIcon },
    part: { label: 'Part', Icon: PartIcon },
    line: { label: 'Line', Icon: LineNodeIcon },
    bone: { label: 'Bone', Icon: BoneNodeIcon },
    camera: { label: 'Camera', Icon: CameraNodeIcon },
    object: { label: 'Object', Icon: ObjectNodeIcon }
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
    onPartDragStart?: (object: Object3D, path: string, event: React.DragEvent<HTMLElement>) => void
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

interface NodeUvrTierInfo {
    tier: NodeUvrTier | null
    canonicalId: string
    rawName: string
    presence?: UvrFeaturePresence
    nature?: UvrFeatureNature
    groupLogic?: UvrGroupLogic
    localConstraints?: UvrLocalConstraint[]
    displayLabel?: string
}

export interface ModelGraphBrickDragState {
    partIds: string[]
    sourceContainers: Set<string | null>
}

export interface ModelGraphDropTargetInfo {
    isDropContainer: boolean
    targetSubmodelName: string | null
    nodeKind: ModelGraphNodeKind
}

interface TreeAnalysis {
    hasDesignRules: boolean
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

function resolveUvrTierInfo(object: Object3D, isRoot: boolean): NodeUvrTierInfo {
    const rawName = getRawNodeName(object)
    if (isRoot || !rawName || !isGroupNode(object, false)) {
        return { tier: null, canonicalId: '', rawName }
    }
    const parsed = parseUvrSubmodelName(rawName)
    if (parsed.tier === 'other') {
        return { tier: null, canonicalId: '', rawName }
    }
    const canonicalId = canonicalizeUvrId(parsed.id || rawName)
    if (parsed.tier === 'configuration' || parsed.tier === 'constraint') {
        return {
            tier: parsed.tier,
            canonicalId,
            rawName,
            displayLabel: formatModelGraphNodeName(rawName)
        }
    }
    if (parsed.tier === 'feature') {
        return {
            tier: parsed.tier,
            canonicalId,
            rawName,
            presence: parsed.presence,
            nature: parsed.nature,
            groupLogic: parsed.groupLogic,
            localConstraints: parsed.localConstraints,
            displayLabel: parsed.label
        }
    }
    return {
        tier: parsed.tier,
        canonicalId,
        rawName,
        displayLabel: parsed.label
    }
}

function buildFeatureTooltip(
    tierInfo: NodeUvrTierInfo,
    parentGroupLogic?: UvrGroupLogic
): string | undefined {
    if (tierInfo.tier !== 'feature') {
        return undefined
    }
    const parts: string[] = []
    if (parentGroupLogic === 'xor') {
        parts.push('Pick 1 option')
    } else if (parentGroupLogic === 'or') {
        parts.push('Pick 1+ option')
    }
    for (const constraint of tierInfo.localConstraints || []) {
        const targets = constraint.targets.map(target => humanizeUvrIdentifier(target) || target).join(', ')
        if (targets) {
            parts.push(`${constraint.type === 'REQ' ? 'Requires' : 'Excludes'}: ${targets}`)
        }
    }
    return parts.length > 0 ? parts.join(' · ') : undefined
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
        }

        if (tierInfo.canonicalId) {
            const list = pathsByCanonicalUvrId.get(tierInfo.canonicalId) || []
            list.push(path)
            pathsByCanonicalUvrId.set(tierInfo.canonicalId, list)
        }

        if (tierInfo.tier === 'part' && tierInfo.canonicalId && !targetByCanonId.has(tierInfo.canonicalId)) {
            targetByCanonId.set(tierInfo.canonicalId, {
                id: tierInfo.canonicalId,
                label: tierInfo.displayLabel || formatModelGraphNodeName(tierInfo.rawName) || tierInfo.rawName,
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
        brickByPath,
        derivedTargets: Array.from(targetByCanonId.values()).sort((a, b) => a.label.localeCompare(b.label)),
        collapseKeysByPath,
        pathsByCanonicalUvrId
    }
}

function normalizeDropContainerKey(value: string | null): string | null {
    return value === null ? null : value.trim().toLowerCase()
}

export function resolveModelGraphNodeKind(object: Object3D, isRoot: boolean): ModelGraphNodeKind {
    if (isRoot) {
        return 'root'
    }
    if (isGroupNode(object, false)) {
        const tierInfo = resolveUvrTierInfo(object, false)
        switch (tierInfo.tier) {
            case 'configuration':
                return 'design'
            case 'constraint':
                return 'rule'
            case 'feature':
                if (tierInfo.groupLogic === 'xor') {
                    return 'choice-xor'
                }
                if (tierInfo.groupLogic === 'or') {
                    return 'choice-or'
                }
                if (tierInfo.presence === 'mandatory') {
                    return 'choice-mandatory'
                }
                if (tierInfo.presence === 'optional') {
                    return 'choice-optional'
                }
                return 'choice'
            case 'part':
                return 'group'
            default:
                return 'submodel'
        }
    }
    if (isDatBrickNode(object, false)) {
        return 'part'
    }
    switch (object.type) {
        case 'LineSegments':
        case 'Line':
        case 'LineLoop':
            return 'line'
        case 'Bone':
            return 'bone'
        case 'PerspectiveCamera':
        case 'OrthographicCamera':
        case 'Camera':
            return 'camera'
        case 'Mesh':
        case 'SkinnedMesh':
        case 'InstancedMesh':
        case 'Group':
            return 'part'
        case 'Object3D':
            return object.userData?.['id'] ? 'part' : 'object'
        default:
            return 'part'
    }
}

export function resolveModelGraphBrickDropTarget(
    object: Object3D,
    isRoot: boolean,
    options: { readOnly?: boolean; canReparent?: boolean } = {}
): ModelGraphDropTargetInfo {
    const nodeKind = resolveModelGraphNodeKind(object, isRoot)
    if (options.readOnly || options.canReparent === false) {
        return { isDropContainer: false, targetSubmodelName: null, nodeKind }
    }
    if (nodeKind === 'root') {
        return { isDropContainer: true, targetSubmodelName: null, nodeKind }
    }
    if (nodeKind === 'group' || nodeKind === 'submodel') {
        const rawName = getRawNodeName(object)
        if (rawName) {
            return { isDropContainer: true, targetSubmodelName: rawName, nodeKind }
        }
    }
    return { isDropContainer: false, targetSubmodelName: null, nodeKind }
}

export function canAcceptModelGraphBrickDrop(
    target: ModelGraphDropTargetInfo,
    dragState: ModelGraphBrickDragState | null,
    dataTransferTypes: readonly string[] = []
): boolean {
    if (!target.isDropContainer) {
        return false
    }
    if (!dragState) {
        return dataTransferTypes.includes(MODEL_GRAPH_BRICK_DRAG_MIME)
    }
    if (dragState.partIds.length === 0) {
        return false
    }
    if (dragState.sourceContainers.size === 1) {
        const [onlySource] = Array.from(dragState.sourceContainers)
        if (
            onlySource !== undefined
            && normalizeDropContainerKey(onlySource) === normalizeDropContainerKey(target.targetSubmodelName)
        ) {
            return false
        }
    }
    return true
}

function parseBrickDragPayload(rawPayload: string): {
    partIds: string[]
    sourceContainers: Set<string | null> | null
} | null {
    if (!rawPayload) {
        return null
    }
    try {
        const parsed = JSON.parse(rawPayload) as { partIds?: unknown; sourceContainers?: unknown }
        const partIds = Array.isArray(parsed.partIds)
            ? parsed.partIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
            : []
        if (partIds.length === 0) {
            return null
        }
        let sourceContainers: Set<string | null> | null = null
        if (Array.isArray(parsed.sourceContainers)) {
            const validContainers = parsed.sourceContainers.filter(
                (entry): entry is string | null => entry === null || typeof entry === 'string'
            )
            if (validContainers.length > 0) {
                sourceContainers = new Set(validContainers)
            }
        }
        return { partIds, sourceContainers }
    } catch {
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
    onPartDragStart?: (object: Object3D, path: string, event: React.DragEvent<HTMLElement>) => void
    over?: (object: Object3D) => void
    out?: (object: Object3D) => void
    click?: (object: Object3D) => void
    readOnly: boolean
    showDesignRules: boolean
    collapsedKeys: Record<string, boolean>
    onToggleCollapse: (collapseKey: string) => void
    canReparent: boolean
    onMoveBricks: (partIds: string[], targetSubmodelName: string | null) => void
    activeDragRef: React.MutableRefObject<ModelGraphBrickDragState | null>
    activeDragState: ModelGraphBrickDragState | null
    onSetActiveDragState: React.Dispatch<React.SetStateAction<ModelGraphBrickDragState | null>>
    dragDepthByPathRef: React.MutableRefObject<Record<string, number>>
    suppressClickUntilRef: React.MutableRefObject<number>
    dropTargetPath: string | null
    onSetDropTargetPath: React.Dispatch<React.SetStateAction<string | null>>
    focusedCanonicalId: string | null
    focusedAnchorRef: React.MutableRefObject<HTMLDivElement | null>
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

    const nodeButtonClasses = [
        'model-graph-node-btn',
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

    const dropTargetInfo = resolveModelGraphBrickDropTarget(object, isRoot, {
        readOnly: shared.readOnly,
        canReparent: shared.canReparent
    })
    const nodeMeta = NODE_TYPE_META[dropTargetInfo.nodeKind]
    const NodeTypeIcon = nodeMeta.Icon

    const isPartModuleDrag = !shared.readOnly && tierInfo.tier === 'part' && Boolean(rawName)
    const isBrickReparentDrag = !shared.readOnly && shared.canReparent && isLeafBrick && Boolean(partId)
    const canDragNode = Boolean(shared.partDragMeta || shared.onPartDragStart || isPartModuleDrag || isBrickReparentDrag)

    const isDraggingThisNode = Boolean(
        shared.activeDragState
        && isLeafBrick
        && partId
        && shared.activeDragState.partIds.includes(partId)
    )
    const isDropEligible = Boolean(
        shared.activeDragState
        && canAcceptModelGraphBrickDrop(dropTargetInfo, shared.activeDragState)
    )
    const isDropActive = Boolean(
        dropTargetInfo.isDropContainer
        && shared.dropTargetPath === path
        && (!shared.activeDragState || isDropEligible)
    )

    const rawDisplaySource = isGroup ? (rawName || object.name) : (object.name || rawName)
    const displayName = rawDisplaySource
        ? formatModelGraphNodeName(rawDisplaySource)
        : (object.parent && object.parent.type !== 'Scene' && !object.parent.userData?.['isModelAnchor']
            ? 'Anonymous'
            : 'Model')
    const parentTierInfo = !isRoot && object.parent ? resolveUvrTierInfo(object.parent, false) : null
    const parentGroupLogic = parentTierInfo?.tier === 'feature' ? parentTierInfo.groupLogic : undefined
    const parentContextClass = dropTargetInfo.nodeKind === 'choice' && (parentGroupLogic === 'xor' || parentGroupLogic === 'or')
        ? `is-${parentGroupLogic}-option`
        : ''
    const nodeButtonTitle = buildFeatureTooltip(tierInfo, parentGroupLogic)

    const handleDragStart = (event: React.DragEvent<HTMLButtonElement>) => {
        if (!canDragNode) {
            return
        }
        event.stopPropagation()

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
            const nextDragState: ModelGraphBrickDragState = {
                partIds: Array.from(new Set(draggedIds)),
                sourceContainers
            }
            shared.activeDragRef.current = nextDragState
            shared.dragDepthByPathRef.current = {}
            shared.onSetActiveDragState(nextDragState)
            shared.onSetDropTargetPath(null)

            if (event.dataTransfer) {
                event.dataTransfer.setData(
                    MODEL_GRAPH_BRICK_DRAG_MIME,
                    JSON.stringify({
                        partIds: nextDragState.partIds,
                        sourceContainers: Array.from(nextDragState.sourceContainers)
                    })
                )
            }
        }

        if (event.dataTransfer) {
            event.dataTransfer.effectAllowed = 'all'
            if (isPartModuleDrag) {
                event.dataTransfer.setData(UVR_PART_MODULE_DRAG_MIME, rawName)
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
        shared.suppressClickUntilRef.current = Date.now() + 150
        shared.activeDragRef.current = null
        shared.dragDepthByPathRef.current = {}
        shared.onSetActiveDragState(null)
        shared.onSetDropTargetPath(null)
    }

    const canAcceptHere = (event: React.DragEvent<HTMLElement>): boolean => {
        const types = Array.from(event.dataTransfer?.types || [])
        return canAcceptModelGraphBrickDrop(dropTargetInfo, shared.activeDragRef.current, types)
    }

    const handleRowDragEnter = (event: React.DragEvent<HTMLDivElement>) => {
        if (!dropTargetInfo.isDropContainer) {
            return
        }
        const depths = shared.dragDepthByPathRef.current
        depths[path] = (depths[path] || 0) + 1
        if (!canAcceptHere(event)) {
            return
        }
        event.preventDefault()
        event.stopPropagation()
        if (event.dataTransfer) {
            event.dataTransfer.dropEffect = 'move'
        }
        shared.onSetDropTargetPath(prev => (prev === path ? prev : path))
    }

    const handleRowDragOver = (event: React.DragEvent<HTMLDivElement>) => {
        if (!dropTargetInfo.isDropContainer) {
            return
        }
        if (!canAcceptHere(event)) {
            if (event.dataTransfer && shared.activeDragRef.current) {
                event.dataTransfer.dropEffect = 'none'
            }
            return
        }
        event.preventDefault()
        event.stopPropagation()
        if (event.dataTransfer) {
            event.dataTransfer.dropEffect = 'move'
        }
        shared.onSetDropTargetPath(prev => (prev === path ? prev : path))
    }

    const handleRowDragLeave = () => {
        if (!dropTargetInfo.isDropContainer) {
            return
        }
        const depths = shared.dragDepthByPathRef.current
        const nextDepth = Math.max(0, (depths[path] || 0) - 1)
        depths[path] = nextDepth
        if (nextDepth === 0) {
            shared.onSetDropTargetPath(prev => (prev === path ? null : prev))
        }
    }

    const handleRowDrop = (event: React.DragEvent<HTMLDivElement>) => {
        if (!dropTargetInfo.isDropContainer) {
            return
        }
        const activeDrag = shared.activeDragRef.current
        const rawPayload = event.dataTransfer?.getData(MODEL_GRAPH_BRICK_DRAG_MIME) || ''
        const parsedPayload = parseBrickDragPayload(rawPayload)
        const droppedPartIds = parsedPayload?.partIds || activeDrag?.partIds || []
        if (droppedPartIds.length === 0 && !activeDrag) {
            return
        }
        const types = Array.from(event.dataTransfer?.types || [])
        const effectiveDragState: ModelGraphBrickDragState | null = activeDrag || (
            parsedPayload?.sourceContainers
                ? { partIds: droppedPartIds, sourceContainers: parsedPayload.sourceContainers }
                : (droppedPartIds.length > 0 ? { partIds: droppedPartIds, sourceContainers: new Set<string | null>() } : null)
        )
        const accepted = droppedPartIds.length > 0
            && canAcceptModelGraphBrickDrop(dropTargetInfo, effectiveDragState, types)

        shared.suppressClickUntilRef.current = Date.now() + 150
        shared.activeDragRef.current = null
        shared.dragDepthByPathRef.current = {}
        shared.onSetActiveDragState(null)
        shared.onSetDropTargetPath(null)

        if (!accepted) {
            return
        }
        event.preventDefault()
        event.stopPropagation()
        shared.onMoveBricks(droppedPartIds, dropTargetInfo.targetSubmodelName)
    }

    const nextParentSubmodel = isRoot
        ? null
        : (isGroup ? (rawName || parentSubmodelName) : parentSubmodelName)

    return (
        <div className='model-graph-node'>
            <div className='model-graph-row-wrap'>
                <div
                    ref={isFocusedModule ? node => {
                        if (node) {
                            shared.focusedAnchorRef.current = node
                        }
                    } : undefined}
                    className={[
                        'model-graph-row',
                        isFocusedModule ? 'is-focused-module' : '',
                        isDraggingThisNode ? 'is-dragging-node' : '',
                        isDropEligible ? 'is-drop-eligible' : '',
                        isDropActive ? 'is-drop-target' : ''
                    ].filter(Boolean).join(' ')}
                    aria-current={isFocusedModule ? 'true' : undefined}
                    onDragEnter={dropTargetInfo.isDropContainer ? handleRowDragEnter : undefined}
                    onDragOver={dropTargetInfo.isDropContainer ? handleRowDragOver : undefined}
                    onDragLeave={dropTargetInfo.isDropContainer ? handleRowDragLeave : undefined}
                    onDrop={dropTargetInfo.isDropContainer ? handleRowDrop : undefined}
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

                    <button
                        type='button'
                        onMouseOver={() => over(object)}
                        onMouseOut={() => out(object)}
                        onClick={() => {
                            if (Date.now() < shared.suppressClickUntilRef.current) {
                                return
                            }
                            click(object)
                        }}
                        draggable={canDragNode || undefined}
                        onDragStart={canDragNode ? handleDragStart : undefined}
                        onDragEnd={canDragNode ? handleDragEnd : undefined}
                        title={nodeButtonTitle}
                        className={nodeButtonClasses}
                    >
                        <span
                            className={[
                                'model-graph-type-icon',
                                `type-${dropTargetInfo.nodeKind}`,
                                parentContextClass
                            ].filter(Boolean).join(' ')}
                            title={nodeMeta.label}
                            aria-hidden='true'
                        >
                            <NodeTypeIcon/>
                        </span>
                        {rawDisplaySource ? (
                            <span>{displayName}</span>
                        ) : (
                            object.parent && object.parent.type !== 'Scene' && !object.parent.userData?.['isModelAnchor'] ? (
                                <em>Anonymous</em>
                            ) : (
                                <span>Model</span>
                            )
                        )}
                    </button>

                    {isGroup && tierInfo.tier !== 'configuration' && tierInfo.tier !== 'constraint' && (
                        <span className='model-graph-count'>
                            {brickCount} {brickCount === 1 ? 'brick' : 'bricks'}
                        </span>
                    )}
                </div>
            </div>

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
    const [activeDragState, setActiveDragState] = React.useState<ModelGraphBrickDragState | null>(null)
    const [dropTargetPath, setDropTargetPath] = React.useState<string | null>(null)

    const activeDragRef = React.useRef<ModelGraphBrickDragState | null>(null)
    const dragDepthByPathRef = React.useRef<Record<string, number>>({})
    const suppressClickUntilRef = React.useRef<number>(0)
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

    React.useEffect(() => {
        if (!canReparent) {
            activeDragRef.current = null
            dragDepthByPathRef.current = {}
            setActiveDragState(null)
            setDropTargetPath(null)
        }
    }, [canReparent])

    const handleMoveBricks = React.useCallback((partIds: string[], targetSubmodelName: string | null) => {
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
        collapsedKeys,
        onToggleCollapse: handleToggleCollapse,
        canReparent,
        onMoveBricks: handleMoveBricks,
        activeDragRef,
        activeDragState,
        onSetActiveDragState: setActiveDragState,
        dragDepthByPathRef,
        suppressClickUntilRef,
        dropTargetPath,
        onSetDropTargetPath: setDropTargetPath,
        focusedCanonicalId,
        focusedAnchorRef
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
