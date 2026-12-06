import * as React from 'react'

import { Group, Object3D } from 'three'

import {
    canonicalizeUvrId,
    ModelGraphInsertNodeKind,
    parseUvrSubmodelName,
    UvrFeatureNature,
    UvrFeaturePresence,
    UvrGroupLogic,
    UvrLocalConstraint
} from 'productboard-ldraw'

import { CADDRIVE_PART_MIME, formatPartMarkdown } from '../../functions/commentContent'
import { comparePath } from '../../functions/path'
import { formatModelGraphNodeName, humanizeUvrIdentifier } from '../../functions/plainLabels'
import { ViewportDisplayMode } from '../../functions/uvrStudioHelpers'
import {
    AbortIcon,
    BoneNodeIcon,
    CameraNodeIcon,
    CheckIcon,
    ChevronDownIcon,
    ChevronRightIcon,
    ChoiceNodeIcon,
    ConflictIcon,
    DesignConfigIcon,
    EditorIconProps,
    LineNodeIcon,
    LockIcon,
    ObjectNodeIcon,
    PartGroupIcon,
    PartIcon,
    PlusIcon,
    RuleConstraintIcon,
    SubmodelRefIcon,
    TreeIcon,
    VariantOptionalIcon,
    VariantOrIcon,
    VariantXorIcon
} from '../icons/EditorIcons'
import { Modal } from '../modal/Modal'
import { UVR_PART_MODULE_DRAG_MIME } from '../uvr/UvrFeatureTreeGraph'

export { isWideModelGraphViewport } from './LiveModelStage'
export type { ModelGraphInsertNodeKind }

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

export interface ModelGraphInsertNodeRequest {
    kind: ModelGraphInsertNodeKind
    name: string
    parentSubmodelName: string | null
    presence?: Extract<UvrFeaturePresence, 'mandatory' | 'optional'>
}

export interface ModelGraphInsertNodeOption {
    kind: ModelGraphInsertNodeKind
    section: 'features' | 'component' | 'groups'
    sectionLabel: string
    label: string
    description: string
    placeholder: string
    nodeKind: ModelGraphNodeKind
    Icon: React.FC<EditorIconProps>
    supportsPresence?: boolean
}

export interface ModelGraphInsertParentOption {
    submodelName: string | null
    label: string
    nodeKind: ModelGraphNodeKind
    depth: number
    path: string
}

export const MODEL_GRAPH_INSERT_NODE_OPTIONS: readonly ModelGraphInsertNodeOption[] = [
    {
        kind: 'feature-mandatory',
        section: 'features',
        sectionLabel: 'Features',
        label: 'Required Feature',
        description: 'Always included concrete feature',
        placeholder: 'e.g. Controller',
        nodeKind: 'choice-mandatory',
        Icon: LockIcon
    },
    {
        kind: 'feature-optional',
        section: 'features',
        sectionLabel: 'Features',
        label: 'Optional Feature',
        description: 'Toggleable concrete feature',
        placeholder: 'e.g. Enclosure',
        nodeKind: 'choice-optional',
        Icon: VariantOptionalIcon
    },
    {
        kind: 'feature-choice',
        section: 'features',
        sectionLabel: 'Features',
        label: 'Choice Option',
        description: 'Option inside a variant group',
        placeholder: 'e.g. Carbon Frame',
        nodeKind: 'choice',
        Icon: ChoiceNodeIcon
    },
    {
        kind: 'component',
        section: 'component',
        sectionLabel: 'Component',
        label: 'Component',
        description: 'Reusable subassembly (.ldr)',
        placeholder: 'e.g. Wing Assembly',
        nodeKind: 'submodel',
        Icon: SubmodelRefIcon
    },
    {
        kind: 'group-brick',
        section: 'groups',
        sectionLabel: 'Groups',
        label: 'Brick Group',
        description: 'Container for organizing bricks',
        placeholder: 'e.g. Battery Tray',
        nodeKind: 'group',
        Icon: PartGroupIcon
    },
    {
        kind: 'group-xor',
        section: 'groups',
        sectionLabel: 'Groups',
        label: 'Pick 1 Group',
        description: 'Exclusive variant group (XOR)',
        placeholder: 'e.g. Frame Size',
        nodeKind: 'choice-xor',
        Icon: VariantXorIcon,
        supportsPresence: true
    },
    {
        kind: 'group-or',
        section: 'groups',
        sectionLabel: 'Groups',
        label: 'Pick 1+ Group',
        description: 'Multi-select variant group (OR)',
        placeholder: 'e.g. Sensor Suite',
        nodeKind: 'choice-or',
        Icon: VariantOrIcon,
        supportsPresence: true
    },
    {
        kind: 'group-feature',
        section: 'groups',
        sectionLabel: 'Groups',
        label: 'Feature Group',
        description: 'Abstract feature grouping',
        placeholder: 'e.g. Drivetrain',
        nodeKind: 'choice',
        Icon: ChoiceNodeIcon,
        supportsPresence: true
    }
]

const MODEL_GRAPH_INSERT_SECTIONS: readonly { id: ModelGraphInsertNodeOption['section']; label: string }[] = [
    { id: 'features', label: 'Features' },
    { id: 'component', label: 'Component' },
    { id: 'groups', label: 'Groups' }
]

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
    onInsertNode?: (request: ModelGraphInsertNodeRequest) => Promise<void> | void
    partGroupTargets?: ModelGraphGroupTarget[]
    focusedPartModuleId?: string | null
    onRevealInVariants?: (targetId: string, tier?: 'feature' | 'part' | 'configuration') => void
    onInspectUvrFeature?: (featureId: string) => void
    uvrVariantSelectionEnabled?: boolean
    selectedFeatureIds?: string[]
    activeFeatureIds?: string[]
    onToggleFeatureSelection?: (featureId: string) => void
    variantDisplayMode?: ViewportDisplayMode
    onVariantDisplayModeChange?: (mode: ViewportDisplayMode) => void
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
    collapseKeysBySubmodelName: Map<string, string[]>
    nodeMetaByPath: Map<string, { submodelName: string | null; nodeKind: ModelGraphNodeKind; parentPath: string | null }>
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
    const collapseKeysBySubmodelName = new Map<string, string[]>()
    const nodeMetaByPath = new Map<string, { submodelName: string | null; nodeKind: ModelGraphNodeKind; parentPath: string | null }>()
    const pathsByCanonicalUvrId = new Map<string, string[]>()

    const visit = (
        node: Object3D,
        path: string,
        isRoot: boolean,
        parentSubmodelName: string | null,
        parentPath: string | null,
        ancestorCollapseKeys: string[]
    ) => {
        const currentKey = getNodeCollapseKey(node, path)
        collapseKeysByPath.set(path, ancestorCollapseKeys)

        const nodeKind = resolveModelGraphNodeKind(node, isRoot)
        const rawName = getRawNodeName(node)
        const ownSubmodelName = isRoot ? null : (isGroupNode(node, false) ? (rawName || null) : null)
        nodeMetaByPath.set(path, {
            submodelName: ownSubmodelName,
            nodeKind,
            parentPath
        })

        const tierInfo = resolveUvrTierInfo(node, isRoot)
        if (tierInfo.tier === 'configuration' || tierInfo.tier === 'constraint') {
            hasDesignRules = true
        }

        if (ownSubmodelName) {
            const subKey = ownSubmodelName.toLowerCase()
            const existing = collapseKeysBySubmodelName.get(subKey) || []
            for (const key of [...ancestorCollapseKeys, currentKey]) {
                if (!existing.includes(key)) {
                    existing.push(key)
                }
            }
            collapseKeysBySubmodelName.set(subKey, existing)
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
            visit(child, `${path}-${idx}`, false, nextParentSubmodel, path, nextAncestors)
        })
    }

    visit(root, '0', true, null, null, [])

    return {
        hasDesignRules,
        brickByPath,
        derivedTargets: Array.from(targetByCanonId.values()).sort((a, b) => a.label.localeCompare(b.label)),
        collapseKeysByPath,
        collapseKeysBySubmodelName,
        nodeMetaByPath,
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

export function canNodeHostInsertKind(
    parentKind: ModelGraphNodeKind,
    insertKind: ModelGraphInsertNodeKind
): boolean {
    if (parentKind === 'root') {
        return true
    }
    if (
        parentKind === 'choice'
        || parentKind === 'choice-xor'
        || parentKind === 'choice-or'
        || parentKind === 'choice-mandatory'
        || parentKind === 'choice-optional'
    ) {
        return true
    }
    if (parentKind === 'group' || parentKind === 'submodel') {
        return insertKind === 'group-brick' || insertKind === 'component'
    }
    return false
}

export function canNodeHostAnyInsert(parentKind: ModelGraphNodeKind): boolean {
    return MODEL_GRAPH_INSERT_NODE_OPTIONS.some(option => canNodeHostInsertKind(parentKind, option.kind))
}

export function getCompatibleInsertParents(
    model: Group,
    insertKind: ModelGraphInsertNodeKind
): ModelGraphInsertParentOption[] {
    const options: ModelGraphInsertParentOption[] = []
    const seenSubmodels = new Set<string>()

    const visit = (object: Object3D, path: string, isRoot: boolean, depth: number) => {
        const nodeKind = resolveModelGraphNodeKind(object, isRoot)
        if (isRoot) {
            options.push({
                submodelName: null,
                label: 'Build Root (Top-level)',
                nodeKind,
                depth: 0,
                path
            })
        } else if (isGroupNode(object, false) && canNodeHostInsertKind(nodeKind, insertKind)) {
            const rawName = getRawNodeName(object)
            const dedupeKey = rawName.toLowerCase()
            if (rawName && !seenSubmodels.has(dedupeKey)) {
                seenSubmodels.add(dedupeKey)
                options.push({
                    submodelName: rawName,
                    label: formatModelGraphNodeName(rawName) || rawName,
                    nodeKind,
                    depth,
                    path
                })
            }
        }

        if (!isGroupNode(object, isRoot)) {
            return
        }
        object.children.forEach((child, idx) => {
            if (!child.name) {
                return
            }
            visit(child, `${path}-${idx}`, false, depth + 1)
        })
    }

    visit(model, '0', true, 0)
    return options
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
    canInsertNode: boolean
    onOpenInsertForNode: (parentSubmodelName: string | null, parentKind: ModelGraphNodeKind) => void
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
    hasVariantSelection: boolean
    hasExplicitActiveFeatures: boolean
    selectedFeatureSet: Set<string>
    activeFeatureSet: Set<string>
    onToggleFeatureSelection?: (featureId: string) => void
}

const NodeItem: React.FC<{
    path: string
    object: Object3D
    parentSubmodelName: string | null
    parentVariantInactive?: boolean
    shared: SharedNodeProps
}> = ({ path, object, parentSubmodelName, parentVariantInactive = false, shared }) => {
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

    const isXorChoice = parentGroupLogic === 'xor'
    const isOrChoice = parentGroupLogic === 'or'
    const isOptionalStandalone = !isXorChoice && !isOrChoice && tierInfo.presence === 'optional'
    const showVariantSelector = Boolean(
        shared.hasVariantSelection
        && tierInfo.tier === 'feature'
        && tierInfo.canonicalId
        && (isXorChoice || isOrChoice || isOptionalStandalone)
    )
    const isFeatureSelected = Boolean(tierInfo.canonicalId && shared.selectedFeatureSet.has(tierInfo.canonicalId))
    const isFeatureActive = Boolean(tierInfo.canonicalId && shared.activeFeatureSet.has(tierInfo.canonicalId))
    const isOptionChecked = isFeatureActive || isFeatureSelected
    const isFeatureVariantInactive = Boolean(
        shared.hasVariantSelection
        && tierInfo.tier === 'feature'
        && tierInfo.canonicalId
        && !isOptionChecked
        && (shared.hasExplicitActiveFeatures || (showVariantSelector && shared.selectedFeatureSet.size > 0))
    )
    const isVariantInactive = Boolean(
        isFeatureVariantInactive
        || (parentVariantInactive && !isOptionChecked)
    )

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
                        isVariantInactive ? 'is-variant-inactive' : '',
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

                    {showVariantSelector && (
                        isXorChoice ? (
                            <button
                                type='button'
                                role='radio'
                                aria-checked={isOptionChecked}
                                aria-label={`Choose ${displayName}`}
                                title={`Choose ${displayName}`}
                                className={`model-graph-variant-selector is-radio${isOptionChecked ? ' is-checked' : ''}`}
                                onClick={event => {
                                    event.stopPropagation()
                                    shared.onToggleFeatureSelection?.(tierInfo.canonicalId)
                                }}
                            >
                                <span className='model-graph-variant-radio-dot'/>
                            </button>
                        ) : (
                            <button
                                type='button'
                                role='checkbox'
                                aria-checked={isOptionChecked}
                                aria-label={`${isOptionChecked ? 'Hide' : 'Show'} ${displayName}`}
                                title={`${isOptionChecked ? 'Hide' : 'Show'} ${displayName}`}
                                className={`model-graph-variant-selector is-checkbox${isOptionChecked ? ' is-checked' : ''}`}
                                onClick={event => {
                                    event.stopPropagation()
                                    shared.onToggleFeatureSelection?.(tierInfo.canonicalId)
                                }}
                            >
                                {isOptionChecked && <CheckIcon/>}
                            </button>
                        )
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

                    {!shared.readOnly && shared.canInsertNode && canNodeHostAnyInsert(dropTargetInfo.nodeKind) && (
                        <button
                            type='button'
                            className='model-graph-row-add-btn'
                            aria-label={`Add child node under ${displayName}`}
                            title={`Add node under ${displayName}`}
                            onClick={event => {
                                event.stopPropagation()
                                shared.onOpenInsertForNode(isRoot ? null : (rawName || null), dropTargetInfo.nodeKind)
                            }}
                        >
                            <PlusIcon/>
                        </button>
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
                                    parentVariantInactive={isVariantInactive}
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

export interface ModelGraphInsertDialogProps {
    open: boolean
    insertKind: ModelGraphInsertNodeKind
    insertName: string
    insertParent: string | null
    insertPresence: Extract<UvrFeaturePresence, 'mandatory' | 'optional'>
    compatibleParents: readonly ModelGraphInsertParentOption[]
    isInserting?: boolean
    error?: string | null
    portal?: boolean
    nameInputRef?: React.RefObject<HTMLInputElement>
    onSelectKind: (kind: ModelGraphInsertNodeKind) => void
    onChangeName: (name: string) => void
    onChangeParent: (parentSubmodelName: string | null) => void
    onChangePresence: (presence: Extract<UvrFeaturePresence, 'mandatory' | 'optional'>) => void
    onSubmit: React.FormEventHandler<HTMLFormElement>
    onClose: () => void
}

export const ModelGraphInsertDialog: React.FC<ModelGraphInsertDialogProps> = ({
    open,
    insertKind,
    insertName,
    insertParent,
    insertPresence,
    compatibleParents,
    isInserting = false,
    error,
    portal = true,
    nameInputRef,
    onSelectKind,
    onChangeName,
    onChangeParent,
    onChangePresence,
    onSubmit,
    onClose
}) => {
    const internalNameInputRef = React.useRef<HTMLInputElement>(null)
    const resolvedNameInputRef = nameInputRef ?? internalNameInputRef
    const activeInsertOption = React.useMemo(
        () => MODEL_GRAPH_INSERT_NODE_OPTIONS.find(option => option.kind === insertKind) || MODEL_GRAPH_INSERT_NODE_OPTIONS[0],
        [insertKind]
    )

    return (
        <Modal
            open={open}
            onClose={onClose}
            variant='dialog'
            size='md'
            surface='form'
            tone='primary'
            as='form'
            onSubmit={onSubmit}
            busy={isInserting}
            portal={portal}
            className='model-graph-insert-modal'
            title='Add Node'
            titleIcon={
                <span className='app-confirm-header-icon app-confirm-header-icon--primary' aria-hidden='true'>
                    <PlusIcon size={16}/>
                </span>
            }
            subtitle='Insert a feature, component, or group into the parts tree.'
            closeLabel='Cancel add node'
            initialFocusRef={resolvedNameInputRef}
            footer={
                <>
                    <button
                        type='button'
                        className='button stroke gray editor-icon-btn'
                        onClick={onClose}
                        disabled={isInserting}
                    >
                        <AbortIcon/>
                        <span>Cancel</span>
                    </button>
                    <button
                        type='submit'
                        className='button fill green editor-icon-btn'
                        disabled={isInserting || !insertName.trim()}
                    >
                        <PlusIcon/>
                        <span>{isInserting ? 'Inserting…' : 'Insert Node'}</span>
                    </button>
                </>
            }
        >
            <div className='app-modal-fields'>
                <div className='app-modal-field'>
                    <span className='app-modal-label'>Node type</span>
                    <div className='model-graph-insert-groups' role='radiogroup' aria-label='Node type'>
                        {MODEL_GRAPH_INSERT_SECTIONS.map(section => (
                            <div key={section.id} className='model-graph-insert-group'>
                                <span className='model-graph-insert-group-label'>{section.label}</span>
                                <div className='model-graph-insert-chips'>
                                    {MODEL_GRAPH_INSERT_NODE_OPTIONS.filter(option => option.section === section.id).map(option => {
                                        const OptionIcon = option.Icon
                                        const isSelected = insertKind === option.kind
                                        return (
                                            <button
                                                key={option.kind}
                                                type='button'
                                                role='radio'
                                                aria-checked={isSelected}
                                                title={option.description}
                                                disabled={isInserting}
                                                className={`model-graph-insert-chip${isSelected ? ' is-selected' : ''}`}
                                                onClick={() => onSelectKind(option.kind)}
                                            >
                                                <span
                                                    className={`model-graph-type-icon type-${option.nodeKind}`}
                                                    aria-hidden='true'
                                                >
                                                    <OptionIcon/>
                                                </span>
                                                <span>{option.label}</span>
                                            </button>
                                        )
                                    })}
                                </div>
                            </div>
                        ))}
                    </div>
                    <p className='app-modal-hint'>{activeInsertOption.description}</p>
                </div>

                <div className='app-modal-field'>
                    <label htmlFor='model-graph-insert-name'>Name</label>
                    <input
                        id='model-graph-insert-name'
                        ref={resolvedNameInputRef}
                        type='text'
                        className='app-modal-input'
                        aria-label='Node name'
                        placeholder={activeInsertOption.placeholder}
                        value={insertName}
                        onChange={event => onChangeName(event.currentTarget.value)}
                        disabled={isInserting}
                    />
                </div>

                <div className={activeInsertOption.supportsPresence ? 'app-modal-grid-2' : undefined}>
                    <div className='app-modal-field'>
                        <label htmlFor='model-graph-insert-parent'>Parent</label>
                        <select
                            id='model-graph-insert-parent'
                            className='app-modal-select'
                            aria-label='Parent node'
                            value={insertParent ?? '__ROOT__'}
                            onChange={event => {
                                const val = event.currentTarget.value
                                onChangeParent(val === '__ROOT__' ? null : val)
                            }}
                            disabled={isInserting}
                        >
                            {compatibleParents.map(parentOption => (
                                <option
                                    key={parentOption.submodelName ?? '__ROOT__'}
                                    value={parentOption.submodelName ?? '__ROOT__'}
                                >
                                    {parentOption.depth > 0
                                        ? `${'\u00A0\u00A0'.repeat(Math.min(parentOption.depth, 4))}${parentOption.label}`
                                        : parentOption.label}
                                </option>
                            ))}
                        </select>
                    </div>

                    {activeInsertOption.supportsPresence && (
                        <div className='app-modal-field'>
                            <label htmlFor='model-graph-insert-presence'>Presence</label>
                            <select
                                id='model-graph-insert-presence'
                                className='app-modal-select'
                                aria-label='Group presence'
                                value={insertPresence}
                                onChange={event => {
                                    onChangePresence(event.currentTarget.value === 'optional' ? 'optional' : 'mandatory')
                                }}
                                disabled={isInserting}
                            >
                                <option value='mandatory'>Always included</option>
                                <option value='optional'>Optional</option>
                            </select>
                        </div>
                    )}
                </div>

                {error && (
                    <div className='app-modal-error' role='alert'>
                        <ConflictIcon/>
                        <span>{error}</span>
                    </div>
                )}
            </div>
        </Modal>
    )
}

export const ModelGraph: React.FC<ModelGraphProps> = (props) => {
    const [internalShowDesignRules, setInternalShowDesignRules] = React.useState(false)
    const [collapsedKeys, setCollapsedKeys] = React.useState<Record<string, boolean>>({})
    const [activeDragState, setActiveDragState] = React.useState<ModelGraphBrickDragState | null>(null)
    const [dropTargetPath, setDropTargetPath] = React.useState<string | null>(null)
    const [isInsertOpen, setIsInsertOpen] = React.useState(false)
    const [insertKind, setInsertKind] = React.useState<ModelGraphInsertNodeKind>('feature-mandatory')
    const [insertPresence, setInsertPresence] = React.useState<'mandatory' | 'optional'>('mandatory')
    const [insertName, setInsertName] = React.useState('')
    const [insertParent, setInsertParent] = React.useState<string | null>(null)
    const [isInserting, setIsInserting] = React.useState(false)
    const [insertError, setInsertError] = React.useState<string | null>(null)

    const activeDragRef = React.useRef<ModelGraphBrickDragState | null>(null)
    const dragDepthByPathRef = React.useRef<Record<string, number>>({})
    const suppressClickUntilRef = React.useRef<number>(0)
    const focusedAnchorRef = React.useRef<HTMLDivElement | null>(null)
    const insertNameInputRef = React.useRef<HTMLInputElement | null>(null)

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
    const canInsertNode = Boolean(!props.readOnly && props.onInsertNode)

    React.useEffect(() => {
        if (!canReparent) {
            activeDragRef.current = null
            dragDepthByPathRef.current = {}
            setActiveDragState(null)
            setDropTargetPath(null)
        }
    }, [canReparent])

    React.useEffect(() => {
        if (!canInsertNode && isInsertOpen) {
            setIsInsertOpen(false)
        }
    }, [canInsertNode, isInsertOpen])

    const compatibleInsertParents = React.useMemo(
        () => getCompatibleInsertParents(props.model, insertKind),
        [insertKind, props.model]
    )

    const effectiveInsertParent = React.useMemo(() => {
        if (insertParent === null) {
            return null
        }
        const match = compatibleInsertParents.find(
            option => option.submodelName !== null && option.submodelName.toLowerCase() === insertParent.toLowerCase()
        )
        return match ? match.submodelName : null
    }, [compatibleInsertParents, insertParent])

    const activeInsertOption = React.useMemo(
        () => MODEL_GRAPH_INSERT_NODE_OPTIONS.find(option => option.kind === insertKind) || MODEL_GRAPH_INSERT_NODE_OPTIONS[0],
        [insertKind]
    )

    const resolveDefaultParentForKind = React.useCallback((targetKind: ModelGraphInsertNodeKind): string | null => {
        const selectedPaths = props.selected || []
        for (const selectedPath of selectedPaths) {
            let cursor: string | null = selectedPath
            while (cursor) {
                const meta = analysis.nodeMetaByPath.get(cursor)
                if (!meta) {
                    break
                }
                if (canNodeHostInsertKind(meta.nodeKind, targetKind)) {
                    return meta.submodelName
                }
                cursor = meta.parentPath
            }
        }
        return null
    }, [analysis.nodeMetaByPath, props.selected])

    const handleToggleInsertFromToolbar = React.useCallback(() => {
        if (!canInsertNode) {
            return
        }
        setIsInsertOpen(prev => {
            if (prev) {
                return false
            }
            setInsertParent(resolveDefaultParentForKind(insertKind))
            setInsertError(null)
            return true
        })
    }, [canInsertNode, insertKind, resolveDefaultParentForKind])

    const handleOpenInsertForNode = React.useCallback((parentSubmodelName: string | null, parentKind: ModelGraphNodeKind) => {
        if (!canInsertNode) {
            return
        }
        let nextKind = insertKind
        if (!canNodeHostInsertKind(parentKind, nextKind)) {
            const fallbackOption = MODEL_GRAPH_INSERT_NODE_OPTIONS.find(option => canNodeHostInsertKind(parentKind, option.kind))
            if (!fallbackOption) {
                return
            }
            nextKind = fallbackOption.kind
            setInsertKind(nextKind)
        }
        setInsertParent(parentSubmodelName)
        setInsertError(null)
        setIsInsertOpen(true)
    }, [canInsertNode, insertKind])

    const handleSelectInsertKind = React.useCallback((nextKind: ModelGraphInsertNodeKind) => {
        setInsertKind(nextKind)
        setInsertError(null)
        const nextParents = getCompatibleInsertParents(props.model, nextKind)
        const keepsCurrentParent = insertParent === null || nextParents.some(
            option => option.submodelName !== null && option.submodelName.toLowerCase() === insertParent.toLowerCase()
        )
        if (!keepsCurrentParent) {
            setInsertParent(resolveDefaultParentForKind(nextKind))
        }
    }, [insertParent, props.model, resolveDefaultParentForKind])

    const handleCloseComposer = React.useCallback(() => {
        if (isInserting) {
            return
        }
        setIsInsertOpen(false)
        setInsertError(null)
    }, [isInserting])

    const handleInsertSubmit = React.useCallback(async (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault()
        if (!props.onInsertNode || !canInsertNode || isInserting) {
            return
        }
        const trimmedName = insertName.trim()
        if (!trimmedName) {
            setInsertError('Enter a node name.')
            insertNameInputRef.current?.focus()
            return
        }

        const keysToExpand = new Set<string>([getNodeCollapseKey(props.model, '0')])
        if (effectiveInsertParent) {
            for (const key of analysis.collapseKeysBySubmodelName.get(effectiveInsertParent.toLowerCase()) || []) {
                keysToExpand.add(key)
            }
        }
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

        setIsInserting(true)
        setInsertError(null)
        try {
            await props.onInsertNode({
                kind: insertKind,
                name: trimmedName,
                parentSubmodelName: effectiveInsertParent,
                ...(activeInsertOption.supportsPresence ? { presence: insertPresence } : {})
            })
            setInsertName('')
            setIsInsertOpen(false)
        } catch (err) {
            setInsertError(err instanceof Error ? err.message : 'Could not insert node.')
        } finally {
            setIsInserting(false)
        }
    }, [
        activeInsertOption.supportsPresence,
        analysis.collapseKeysBySubmodelName,
        canInsertNode,
        effectiveInsertParent,
        insertKind,
        insertName,
        insertPresence,
        isInserting,
        props
    ])

    const handleMoveBricks = React.useCallback((partIds: string[], targetSubmodelName: string | null) => {
        if (props.onReparentParts) {
            props.onReparentParts(partIds, targetSubmodelName)
        } else if (props.onMoveSelectionToGroup) {
            props.onMoveSelectionToGroup(targetSubmodelName)
        }
    }, [props.onMoveSelectionToGroup, props.onReparentParts])

    const hasVariantSelection = Boolean(props.uvrVariantSelectionEnabled || props.onToggleFeatureSelection)
    const hasExplicitActiveFeatures = props.activeFeatureIds !== undefined
    const selectedFeatureSet = React.useMemo(
        () => new Set((props.selectedFeatureIds || []).map(id => canonicalizeUvrId(id)).filter(Boolean)),
        [props.selectedFeatureIds]
    )
    const activeFeatureSet = React.useMemo(
        () => new Set((props.activeFeatureIds || []).map(id => canonicalizeUvrId(id)).filter(Boolean)),
        [props.activeFeatureIds]
    )
    const showVariantDisplayModeSelect = Boolean(
        hasVariantSelection
        && props.variantDisplayMode
        && props.onVariantDisplayModeChange
    )

    const showRulesToggle = analysis.hasDesignRules
        || props.showDesignRules !== undefined
        || props.onShowDesignRulesChange !== undefined

    const showSelectionMoveSelect = Boolean(
        canReparent
        && selectedBrickInfo.selectedBrickIds.length > 0
        && (effectiveTargets.length > 0 || selectedBrickInfo.hasSelectedNonRootBrick)
    )

    const hasChildrenOnRoot = props.model.children.some(child => Boolean(child.name))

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
        canInsertNode,
        onOpenInsertForNode: handleOpenInsertForNode,
        onMoveBricks: handleMoveBricks,
        activeDragRef,
        activeDragState,
        onSetActiveDragState: setActiveDragState,
        dragDepthByPathRef,
        suppressClickUntilRef,
        dropTargetPath,
        onSetDropTargetPath: setDropTargetPath,
        focusedCanonicalId,
        focusedAnchorRef,
        hasVariantSelection,
        hasExplicitActiveFeatures,
        selectedFeatureSet,
        activeFeatureSet,
        onToggleFeatureSelection: props.onToggleFeatureSelection
    }

    return (
        <div className='widget model_graph'>
            {(showRulesToggle || canInsertNode || showVariantDisplayModeSelect || showSelectionMoveSelect) && (
                <div className='model-graph-toolbar'>
                    <div className='model-graph-toolbar-actions'>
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

                        {canInsertNode && (
                            <button
                                type='button'
                                className={`model-graph-add-trigger${isInsertOpen ? ' is-active' : ''}`}
                                aria-haspopup='dialog'
                                aria-expanded={isInsertOpen}
                                onClick={handleToggleInsertFromToolbar}
                            >
                                <PlusIcon/>
                                <span>Add Node</span>
                            </button>
                        )}

                        {showVariantDisplayModeSelect && (
                            <select
                                className='model-graph-variant-mode-select'
                                aria-label='3D variant display mode'
                                title='3D variant display mode'
                                value={props.variantDisplayMode}
                                onChange={event => {
                                    props.onVariantDisplayModeChange?.(event.currentTarget.value as ViewportDisplayMode)
                                }}
                            >
                                <option value='100'>Design Only</option>
                                <option value='150-ghost'>Ghost Kit</option>
                                <option value='150-all'>Full Kit</option>
                            </select>
                        )}
                    </div>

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

            {canInsertNode && !hasChildrenOnRoot && (
                <p className='model-graph-empty-hint'>
                    No nodes yet. Add a feature, component, or group to structure this model.
                </p>
            )}

            <NodeItem
                path='0'
                object={props.model}
                parentSubmodelName={null}
                shared={shared}
            />

            <ModelGraphInsertDialog
                open={canInsertNode && isInsertOpen}
                insertKind={insertKind}
                insertName={insertName}
                insertParent={effectiveInsertParent}
                insertPresence={insertPresence}
                compatibleParents={compatibleInsertParents}
                isInserting={isInserting}
                error={insertError}
                nameInputRef={insertNameInputRef}
                onSelectKind={handleSelectInsertKind}
                onChangeName={value => {
                    setInsertName(value)
                    if (insertError) {
                        setInsertError(null)
                    }
                }}
                onChangeParent={setInsertParent}
                onChangePresence={setInsertPresence}
                onSubmit={event => {
                    void handleInsertSubmit(event)
                }}
                onClose={handleCloseComposer}
            />
        </div>
    )
}
