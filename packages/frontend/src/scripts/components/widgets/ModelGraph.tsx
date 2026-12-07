import * as React from 'react'

import { Group, Object3D } from 'three'

import {
    addUvrLocalConstraintTarget,
    canonicalizeUvrId,
    classifyUvrConstraintExpression,
    CustomLDrawDocument,
    CustomLDrawModel,
    ModelGraphInsertNodeKind,
    normalizeCustomLDrawModel,
    parseUvrSubmodelName,
    removeUvrLocalConstraintTarget,
    renameUvrSubmodel,
    stripLeafInstanceSuffix,
    toDocumentPartId,
    updateUvrFeatureConstraints,
    updateUvrFeatureMetadata,
    UvrConstraintViolation,
    UvrFeatureNature,
    UvrFeaturePresence,
    UvrGroupLogic,
    UvrLocalConstraint,
    UvrLocalConstraintType
} from 'productboard-ldraw'

import { ModelGraphFormulaBuilder } from './ModelGraphFormulaBuilder'
import { CADDRIVE_PART_MIME, formatPartMarkdown } from '../../functions/commentContent'
import { comparePath } from '../../functions/path'
import { formatModelGraphNodeName, humanizeUvrIdentifier } from '../../functions/plainLabels'
import {
    canonicalizeFormulaExpression,
    FormulaFeatureOption,
    toReadableFormula,
    validateFormulaBuilder
} from '../../functions/uvrFormulaBuilder'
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
    EditIcon,
    EditorIconProps,
    ExcludesIcon,
    LineNodeIcon,
    LockIcon,
    ObjectNodeIcon,
    PartGroupIcon,
    PartIcon,
    PlusIcon,
    RequiresIcon,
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
    | 'requires'
    | 'excludes'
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

export type ModelGraphDialogKind =
    | ModelGraphInsertNodeKind
    | 'constraint-requires'
    | 'constraint-excludes'
    | 'constraint-formula'

export interface ModelGraphConstraintRowModel {
    key: string
    scope: 'local' | 'global'
    type: UvrLocalConstraintType
    sourceFeatureId: string
    targetFeatureId: string
    constraintId?: string
}

export interface ModelGraphConstraintRequest {
    scope: 'local' | 'global'
    type: UvrLocalConstraintType
    sourceFeatureId: string
    targetFeatureId?: string
    name?: string
    expression?: string
}

export interface ModelGraphUpdateGlobalConstraintRequest {
    scope?: 'global'
    constraintId: string
    name: string
    expression: string
}

export interface ModelGraphUpdateLocalConstraintRequest {
    scope: 'local'
    previousType: UvrLocalConstraintType
    previousSourceFeatureId: string
    previousTargetFeatureId: string
    type: UvrLocalConstraintType
    sourceFeatureId: string
    targetFeatureId: string
}

export type ModelGraphUpdateConstraintRequest =
    | ModelGraphUpdateGlobalConstraintRequest
    | ModelGraphUpdateLocalConstraintRequest

const NODE_TYPE_META: Record<ModelGraphNodeKind, {
    label: string
    Icon: React.FC<EditorIconProps>
}> = {
    root: { label: 'Model', Icon: TreeIcon },
    design: { label: 'Design', Icon: DesignConfigIcon },
    rule: { label: 'Rule', Icon: RuleConstraintIcon },
    requires: { label: 'Requires', Icon: RequiresIcon },
    excludes: { label: 'Excludes', Icon: ExcludesIcon },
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

export interface ModelGraphUpdateNodeRequest {
    submodelName: string
    nodeKind: ModelGraphNodeKind
    name: string
    kind?: ModelGraphInsertNodeKind
    presence?: Extract<UvrFeaturePresence, 'mandatory' | 'optional'>
}

export interface ApplyModelGraphNodeUpdateResult {
    document: CustomLDrawDocument
    previousSubmodelName: string
    submodelName: string
    previousCanonicalId: string
    canonicalId: string
    changed: boolean
}

export function applyModelGraphNodeUpdate(
    input: CustomLDrawModel,
    request: ModelGraphUpdateNodeRequest
): ApplyModelGraphNodeUpdateResult {
    const doc = normalizeCustomLDrawModel(input)
    const requestCanonicalId = canonicalizeUvrId(request.submodelName)
    const subIdx = doc.submodels.findIndex(
        sub => sub.name === request.submodelName
            || (Boolean(requestCanonicalId) && canonicalizeUvrId(sub.name) === requestCanonicalId)
    )
    if (subIdx === -1) {
        return {
            document: doc,
            previousSubmodelName: request.submodelName,
            submodelName: request.submodelName,
            previousCanonicalId: requestCanonicalId,
            canonicalId: requestCanonicalId,
            changed: false
        }
    }

    const previousSubmodelName = doc.submodels[subIdx].name
    const parsed = parseUvrSubmodelName(previousSubmodelName)
    const previousCanonicalId = canonicalizeUvrId(previousSubmodelName)
    const trimmedName = request.name.trim()
    const currentDisplayLabel = parsed.tier === 'feature' || parsed.tier === 'part'
        ? parsed.label.trim()
        : (formatModelGraphNodeName(previousSubmodelName) || (parsed.tier === 'other' ? parsed.label.trim() : previousSubmodelName))

    let nextDoc: CustomLDrawDocument = doc
    if (parsed.tier === 'feature') {
        const nameChanged = Boolean(trimmedName) && trimmedName !== currentDisplayLabel
        const nextNature = parsed.nature
        let nextPresence = parsed.presence
        let nextGroupLogic = parsed.groupLogic

        if (parsed.nature === 'concrete') {
            if (parsed.presence !== 'derived') {
                if (request.kind === 'feature-mandatory') {
                    nextPresence = 'mandatory'
                } else if (request.kind === 'feature-optional') {
                    nextPresence = 'optional'
                } else if (request.presence === 'mandatory' || request.presence === 'optional') {
                    nextPresence = request.presence
                }
            }
            nextGroupLogic = 'none'
        } else {
            if (request.kind === 'group-xor') {
                nextGroupLogic = 'xor'
            } else if (request.kind === 'group-or') {
                nextGroupLogic = 'or'
            } else if (request.kind === 'group-feature') {
                nextGroupLogic = 'none'
            }
            if (parsed.presence !== 'derived' && (request.presence === 'mandatory' || request.presence === 'optional')) {
                nextPresence = request.presence
            }
        }

        const metadataChanged = nextPresence !== parsed.presence || nextGroupLogic !== parsed.groupLogic
        if (nameChanged || metadataChanged) {
            nextDoc = updateUvrFeatureMetadata(doc, previousSubmodelName, {
                ...(nameChanged ? { label: trimmedName } : {}),
                presence: nextPresence,
                nature: nextNature,
                groupLogic: nextGroupLogic
            })
        }
    } else if (parsed.tier === 'part' || parsed.tier === 'other') {
        if (trimmedName && trimmedName !== currentDisplayLabel) {
            nextDoc = renameUvrSubmodel(doc, previousSubmodelName, trimmedName)
        }
    }

    const updatedSubmodelName = nextDoc.submodels[subIdx]?.name || previousSubmodelName
    const updatedCanonicalId = canonicalizeUvrId(updatedSubmodelName)
    return {
        document: nextDoc,
        previousSubmodelName,
        submodelName: updatedSubmodelName,
        previousCanonicalId,
        canonicalId: updatedCanonicalId,
        changed: updatedSubmodelName !== previousSubmodelName
    }
}

export interface ApplyModelGraphLocalConstraintUpdateResult {
    document: CustomLDrawDocument
    sourceFeatureId: string
    targetFeatureId: string
    type: UvrLocalConstraintType
    changed: boolean
}

export function applyModelGraphLocalConstraintUpdate(
    input: CustomLDrawModel,
    request: ModelGraphUpdateLocalConstraintRequest
): ApplyModelGraphLocalConstraintUpdateResult {
    const doc = normalizeCustomLDrawModel(input)
    const prevSource = canonicalizeUvrId(request.previousSourceFeatureId)
    const prevTarget = canonicalizeUvrId(request.previousTargetFeatureId)
    const nextSource = canonicalizeUvrId(request.sourceFeatureId)
    const nextTarget = canonicalizeUvrId(request.targetFeatureId)
    const prevType = request.previousType
    const nextType = request.type

    if (!prevSource || !prevTarget || !nextSource || !nextTarget || nextSource === nextTarget) {
        return {
            document: doc,
            sourceFeatureId: nextSource || prevSource,
            targetFeatureId: nextTarget || prevTarget,
            type: nextType,
            changed: false
        }
    }

    const prevSub = doc.submodels.find(sub => canonicalizeUvrId(sub.name) === prevSource)
    const nextSub = doc.submodels.find(sub => canonicalizeUvrId(sub.name) === nextSource)
    const prevParsed = prevSub ? parseUvrSubmodelName(prevSub.name) : null
    const nextParsed = nextSub ? parseUvrSubmodelName(nextSub.name) : null
    if (!prevSub || !nextSub || prevParsed?.tier !== 'feature' || nextParsed?.tier !== 'feature') {
        return {
            document: doc,
            sourceFeatureId: nextSource,
            targetFeatureId: nextTarget,
            type: nextType,
            changed: false
        }
    }

    const hasExistingRule = prevParsed.localConstraints.some(
        cst => cst.type === prevType && cst.targets.some(t => canonicalizeUvrId(t) === prevTarget)
    )
    if (!hasExistingRule || (prevType === nextType && prevSource === nextSource && prevTarget === nextTarget)) {
        return {
            document: doc,
            sourceFeatureId: nextSource,
            targetFeatureId: nextTarget,
            type: nextType,
            changed: false
        }
    }

    let nextDoc: CustomLDrawDocument
    if (prevSource === nextSource) {
        let nextConstraints: UvrLocalConstraint[]
        if (prevType === nextType) {
            const merged = new Map<UvrLocalConstraintType, string[]>()
            for (const cst of prevParsed.localConstraints) {
                const list = merged.get(cst.type) ?? []
                for (const rawTarget of cst.targets) {
                    const canon = canonicalizeUvrId(rawTarget)
                    if (!canon) {
                        continue
                    }
                    const mapped = (cst.type === prevType && canon === prevTarget) ? nextTarget : canon
                    if (!list.includes(mapped)) {
                        list.push(mapped)
                    }
                }
                if (list.length > 0) {
                    merged.set(cst.type, list)
                }
            }
            nextConstraints = Array.from(merged.entries()).map(([entryType, targets]) => ({ type: entryType, targets }))
        } else {
            const afterRemove = removeUvrLocalConstraintTarget(prevParsed.localConstraints, prevType, prevTarget)
            nextConstraints = addUvrLocalConstraintTarget(afterRemove, nextType, nextTarget)
        }
        nextDoc = updateUvrFeatureConstraints(doc, nextSource, nextConstraints)
    } else {
        const afterRemove = removeUvrLocalConstraintTarget(prevParsed.localConstraints, prevType, prevTarget)
        nextDoc = updateUvrFeatureConstraints(doc, prevSource, afterRemove)
        const refreshedNextSub = nextDoc.submodels.find(sub => canonicalizeUvrId(sub.name) === nextSource)
        const refreshedParsed = refreshedNextSub ? parseUvrSubmodelName(refreshedNextSub.name) : null
        if (!refreshedParsed || refreshedParsed.tier !== 'feature') {
            return {
                document: doc,
                sourceFeatureId: prevSource,
                targetFeatureId: prevTarget,
                type: prevType,
                changed: false
            }
        }
        const afterAdd = addUvrLocalConstraintTarget(refreshedParsed.localConstraints, nextType, nextTarget)
        nextDoc = updateUvrFeatureConstraints(nextDoc, nextSource, afterAdd)
    }

    const changed = nextDoc.submodels.some((sub, idx) => sub.name !== doc.submodels[idx]?.name)
    return {
        document: nextDoc,
        sourceFeatureId: nextSource,
        targetFeatureId: nextTarget,
        type: nextType,
        changed
    }
}

export interface ModelGraphInsertNodeOption {
    kind: ModelGraphDialogKind
    section: 'features' | 'component' | 'groups' | 'rules'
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
    },
    {
        kind: 'constraint-requires',
        section: 'rules',
        sectionLabel: 'Rules',
        label: 'Requires Rule',
        description: 'Source feature requires target feature',
        placeholder: '',
        nodeKind: 'requires',
        Icon: RequiresIcon
    },
    {
        kind: 'constraint-excludes',
        section: 'rules',
        sectionLabel: 'Rules',
        label: 'Excludes Rule',
        description: 'Source feature cannot combine with target feature',
        placeholder: '',
        nodeKind: 'excludes',
        Icon: ExcludesIcon
    },
    {
        kind: 'constraint-formula',
        section: 'rules',
        sectionLabel: 'Rules',
        label: 'Custom Formula',
        description: 'Global boolean compatibility expression',
        placeholder: 'e.g. Lift Rule',
        nodeKind: 'rule',
        Icon: RuleConstraintIcon
    }
]

const MODEL_GRAPH_INSERT_SECTIONS: readonly { id: ModelGraphInsertNodeOption['section']; label: string }[] = [
    { id: 'features', label: 'Features' },
    { id: 'component', label: 'Component' },
    { id: 'groups', label: 'Groups' },
    { id: 'rules', label: 'Rules' }
]

export function isConstraintDialogKind(
    kind: ModelGraphDialogKind
): kind is 'constraint-requires' | 'constraint-excludes' | 'constraint-formula' {
    return kind === 'constraint-requires' || kind === 'constraint-excludes' || kind === 'constraint-formula'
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

export interface ModelGraphRevealTarget {
    partId?: string | null
    submodelName?: string | null
    canonicalId?: string | null
    nonce: number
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
    onReparentParts?: (partIds: string[], targetSubmodelName: string | null) => void
    onInsertNode?: (request: ModelGraphInsertNodeRequest) => Promise<void> | void
    onUpdateNode?: (request: ModelGraphUpdateNodeRequest) => Promise<void> | void
    focusedPartModuleId?: string | null
    revealInsertedNode?: ModelGraphRevealTarget | null
    isDrawerVisible?: boolean
    onInspectUvrFeature?: (featureId: string) => void
    uvrVariantSelectionEnabled?: boolean
    selectedFeatureIds?: string[]
    activeFeatureIds?: string[]
    onToggleFeatureSelection?: (featureId: string) => void
    onActivateFeatureSelection?: (featureIds: readonly string[]) => void
    canSaveCurrentVariant?: boolean
    onSaveCurrentVariant?: (name: string) => Promise<void> | void
    uvrFeatureOptions?: FormulaFeatureOption[]
    constraintViolations?: UvrConstraintViolation[]
    onInsertConstraint?: (request: ModelGraphConstraintRequest) => Promise<void> | void
    onUpdateConstraint?: (request: ModelGraphUpdateConstraintRequest) => Promise<void> | void
    onRemoveConstraint?: (row: ModelGraphConstraintRowModel) => Promise<void> | void
    onFocusFeature?: (featureId: string) => void
}

type NodeUvrTier = 'configuration' | 'constraint' | 'feature' | 'part' | 'other'

interface NodeUvrTierInfo {
    tier: NodeUvrTier | null
    canonicalId: string
    rawName: string
    expression?: string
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
    brickByPath: Map<string, { partId: string; parentSubmodelName: string | null }>
    collapseKeysByPath: Map<string, string[]>
    collapseKeysBySubmodelName: Map<string, string[]>
    defaultCollapsedKeys: Set<string>
    defaultCollapsedPaths: Set<string>
    nodeMetaByPath: Map<string, { submodelName: string | null; nodeKind: ModelGraphNodeKind; parentPath: string | null }>
    nodeKindBySubmodelName: Map<string, ModelGraphNodeKind>
    pathsByCanonicalUvrId: Map<string, string[]>
    pathsByPartId: Map<string, string[]>
    pathsBySubmodelName: Map<string, string[]>
    featureOptions: FormulaFeatureOption[]
    localConstraintsByFeature: Map<string, UvrLocalConstraint[]>
    globalConstraints: { id: string; rawName: string; expression: string }[]
    globalSimpleConstraints: { id: string; type: UvrLocalConstraintType; sourceId: string; targetId: string }[]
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
    if (parsed.tier === 'configuration') {
        return {
            tier: parsed.tier,
            canonicalId,
            rawName,
            displayLabel: formatModelGraphNodeName(rawName)
        }
    }
    if (parsed.tier === 'constraint') {
        return {
            tier: parsed.tier,
            canonicalId,
            rawName,
            expression: parsed.expression,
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

export function isLeafModelGraphGroupNode(object: Object3D, isRoot: boolean): boolean {
    if (isRoot || !isGroupNode(object, false)) {
        return false
    }
    let hasVisibleChild = false
    for (const child of object.children) {
        if (!child.name) {
            continue
        }
        if (resolveUvrTierInfo(child, false).tier === 'configuration') {
            continue
        }
        hasVisibleChild = true
        if (isGroupNode(child, false)) {
            return false
        }
    }
    return hasVisibleChild
}

function getNodeCollapseKey(object: Object3D, path: string): string {
    const id = object.userData?.['id']
    return id ? String(id) : path
}

function analyzeModelTree(root: Group): TreeAnalysis {
    const brickByPath = new Map<string, { partId: string; parentSubmodelName: string | null }>()
    const collapseKeysByPath = new Map<string, string[]>()
    const collapseKeysBySubmodelName = new Map<string, string[]>()
    const defaultCollapsedKeys = new Set<string>()
    const defaultCollapsedPaths = new Set<string>()
    const nodeMetaByPath = new Map<string, { submodelName: string | null; nodeKind: ModelGraphNodeKind; parentPath: string | null }>()
    const nodeKindBySubmodelName = new Map<string, ModelGraphNodeKind>()
    const pathsByCanonicalUvrId = new Map<string, string[]>()
    const pathsByPartId = new Map<string, string[]>()
    const pathsBySubmodelName = new Map<string, string[]>()
    const featureOptionsById = new Map<string, FormulaFeatureOption>()
    const localConstraintsByFeature = new Map<string, UvrLocalConstraint[]>()
    const globalConstraints: { id: string; rawName: string; expression: string }[] = []
    const globalSimpleConstraints: { id: string; type: UvrLocalConstraintType; sourceId: string; targetId: string }[] = []

    const visit = (
        node: Object3D,
        path: string,
        isRoot: boolean,
        parentSubmodelName: string | null,
        parentPath: string | null,
        ancestorCollapseKeys: string[],
        parentFeatureLabel: string | null
    ) => {
        const tierInfo = resolveUvrTierInfo(node, isRoot)
        if (!isRoot && tierInfo.tier === 'configuration') {
            return
        }

        const currentKey = getNodeCollapseKey(node, path)
        collapseKeysByPath.set(path, ancestorCollapseKeys)
        if (isLeafModelGraphGroupNode(node, isRoot)) {
            defaultCollapsedKeys.add(currentKey)
            defaultCollapsedPaths.add(path)
        }

        const nodeKind = resolveModelGraphNodeKind(node, isRoot)
        const rawName = getRawNodeName(node)
        const ownSubmodelName = isRoot ? null : (isGroupNode(node, false) ? (rawName || null) : null)
        nodeMetaByPath.set(path, {
            submodelName: ownSubmodelName,
            nodeKind,
            parentPath
        })

        const nodePartId = !isRoot && node.userData?.['id'] ? String(node.userData['id']).trim() : ''
        if (nodePartId) {
            const partPaths = pathsByPartId.get(nodePartId) || []
            partPaths.push(path)
            pathsByPartId.set(nodePartId, partPaths)
        }

        if (ownSubmodelName) {
            const subKey = ownSubmodelName.toLowerCase()
            const subPaths = pathsBySubmodelName.get(subKey) || []
            subPaths.push(path)
            pathsBySubmodelName.set(subKey, subPaths)
            if (!nodeKindBySubmodelName.has(subKey)) {
                nodeKindBySubmodelName.set(subKey, nodeKind)
            }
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

        let featureLabelForChildren = parentFeatureLabel
        if (tierInfo.tier === 'feature' && tierInfo.canonicalId) {
            const resolvedFeatureLabel = tierInfo.displayLabel || humanizeUvrIdentifier(tierInfo.rawName) || tierInfo.canonicalId
            if (!featureOptionsById.has(tierInfo.canonicalId)) {
                featureOptionsById.set(tierInfo.canonicalId, {
                    id: tierInfo.canonicalId,
                    label: resolvedFeatureLabel,
                    ...(parentFeatureLabel ? { groupLabel: parentFeatureLabel } : {})
                })
            }
            featureLabelForChildren = resolvedFeatureLabel
            if (tierInfo.localConstraints && tierInfo.localConstraints.length > 0 && !localConstraintsByFeature.has(tierInfo.canonicalId)) {
                localConstraintsByFeature.set(tierInfo.canonicalId, tierInfo.localConstraints)
            }
        } else if (tierInfo.tier === 'constraint') {
            globalConstraints.push({
                id: tierInfo.canonicalId || tierInfo.rawName,
                rawName: tierInfo.rawName,
                expression: tierInfo.expression || ''
            })
            if (tierInfo.expression) {
                const simple = classifyUvrConstraintExpression(tierInfo.expression)
                if (simple) {
                    globalSimpleConstraints.push({
                        id: tierInfo.canonicalId,
                        type: simple.type,
                        sourceId: simple.sourceId,
                        targetId: simple.targetId
                    })
                }
            }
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
        const nextParentFeatureLabel = isRoot ? null : featureLabelForChildren

        node.children.forEach((child, idx) => {
            if (!child.name) {
                return
            }
            visit(child, `${path}-${idx}`, false, nextParentSubmodel, path, nextAncestors, nextParentFeatureLabel)
        })
    }

    visit(root, '0', true, null, null, [], null)

    return {
        brickByPath,
        collapseKeysByPath,
        collapseKeysBySubmodelName,
        defaultCollapsedKeys,
        defaultCollapsedPaths,
        nodeMetaByPath,
        nodeKindBySubmodelName,
        pathsByCanonicalUvrId,
        pathsByPartId,
        pathsBySubmodelName,
        featureOptions: Array.from(featureOptionsById.values()),
        localConstraintsByFeature,
        globalConstraints,
        globalSimpleConstraints
    }
}

function resolveExpandedOverrides(
    prev: Record<string, boolean>,
    keysToExpand: Iterable<string>
): Record<string, boolean> {
    let changed = false
    let next: Record<string, boolean> | null = null
    for (const key of keysToExpand) {
        if (prev[key] !== false) {
            if (!next) {
                next = { ...prev }
            }
            next[key] = false
            changed = true
        }
    }
    return changed && next ? next : prev
}

function resolveRevealMatchingPaths(
    analysis: TreeAnalysis,
    target: ModelGraphRevealTarget | null | undefined
): string[] {
    if (!target) {
        return []
    }
    const partId = target.partId?.trim()
    if (partId) {
        const direct = analysis.pathsByPartId.get(partId)
        if (direct && direct.length > 0) {
            return direct
        }
        const withoutLeafHash = stripLeafInstanceSuffix(partId)
        if (withoutLeafHash && withoutLeafHash !== partId) {
            const strippedPaths = analysis.pathsByPartId.get(withoutLeafHash)
            if (strippedPaths && strippedPaths.length > 0) {
                return strippedPaths
            }
        }
        const docPartId = toDocumentPartId(partId)
        if (docPartId) {
            const docMatchedPaths: string[] = []
            for (const [key, paths] of analysis.pathsByPartId.entries()) {
                if (toDocumentPartId(key) === docPartId) {
                    docMatchedPaths.push(...paths)
                }
            }
            if (docMatchedPaths.length > 0) {
                return docMatchedPaths
            }
        }
    }
    const subName = target.submodelName?.trim().toLowerCase()
    if (subName) {
        const subPaths = analysis.pathsBySubmodelName.get(subName)
        if (subPaths && subPaths.length > 0) {
            return subPaths
        }
    }
    const canon = target.canonicalId ? canonicalizeUvrId(target.canonicalId) : ''
    if (canon) {
        const canonPaths = analysis.pathsByCanonicalUvrId.get(canon)
        if (canonPaths && canonPaths.length > 0) {
            return canonPaths
        }
    }
    return []
}

function collectRevealExpandKeys(analysis: TreeAnalysis, matchingPaths: readonly string[]): Set<string> {
    const keysToExpand = new Set<string>()
    for (const mPath of matchingPaths) {
        for (const key of analysis.collapseKeysByPath.get(mPath) || []) {
            keysToExpand.add(key)
        }
    }
    return keysToExpand
}

function collectFocusedExpandKeys(analysis: TreeAnalysis, focusedCanonicalId: string | null): Set<string> {
    const keysToExpand = new Set<string>()
    if (!focusedCanonicalId) {
        return keysToExpand
    }
    const matchingPaths = analysis.pathsByCanonicalUvrId.get(focusedCanonicalId) || []
    for (const mPath of matchingPaths) {
        for (const key of analysis.collapseKeysByPath.get(mPath) || []) {
            keysToExpand.add(key)
        }
    }
    return keysToExpand
}

function collectSelectedExpandKeys(analysis: TreeAnalysis, selectedPrefixes: readonly string[] | undefined): Set<string> {
    const keysToExpand = new Set<string>()
    if (!selectedPrefixes || selectedPrefixes.length === 0) {
        return keysToExpand
    }
    for (const [nodePath, ancestorKeys] of analysis.collapseKeysByPath.entries()) {
        if (selectedPrefixes.some(prefix => prefix === nodePath)) {
            for (const key of ancestorKeys) {
                keysToExpand.add(key)
            }
        }
    }
    return keysToExpand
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
            case 'constraint': {
                const simple = tierInfo.expression
                    ? classifyUvrConstraintExpression(tierInfo.expression)
                    : null
                if (simple) {
                    return simple.type === 'REQ' ? 'requires' : 'excludes'
                }
                return 'rule'
            }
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
    insertKind: ModelGraphDialogKind
): boolean {
    if (insertKind === 'constraint-formula') {
        return parentKind === 'root'
    }
    if (insertKind === 'constraint-requires' || insertKind === 'constraint-excludes') {
        return (
            parentKind === 'root'
            || parentKind === 'choice'
            || parentKind === 'choice-xor'
            || parentKind === 'choice-or'
            || parentKind === 'choice-mandatory'
            || parentKind === 'choice-optional'
        )
    }
    if (parentKind === 'root') {
        return insertKind !== 'feature-choice'
    }
    if (parentKind === 'choice-xor' || parentKind === 'choice-or') {
        return insertKind === 'feature-choice'
    }
    if (
        parentKind === 'choice'
        || parentKind === 'choice-mandatory'
        || parentKind === 'choice-optional'
    ) {
        return insertKind !== 'feature-choice'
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
    insertKind: ModelGraphDialogKind
): ModelGraphInsertParentOption[] {
    const options: ModelGraphInsertParentOption[] = []
    const seenSubmodels = new Set<string>()

    const visit = (object: Object3D, path: string, isRoot: boolean, depth: number) => {
        if (!isRoot && resolveUvrTierInfo(object, false).tier === 'configuration') {
            return
        }
        const nodeKind = resolveModelGraphNodeKind(object, isRoot)
        if (isRoot) {
            if (canNodeHostInsertKind('root', insertKind)) {
                options.push({
                    submodelName: null,
                    label: 'Build Root (Top-level)',
                    nodeKind,
                    depth: 0,
                    path
                })
            }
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

function findLocalConstraintViolation(
    violations: readonly UvrConstraintViolation[] | undefined,
    row: ModelGraphConstraintRowModel
): string | undefined {
    if (!violations || violations.length === 0) {
        return undefined
    }
    const expectedKind = row.type === 'REQ' ? 'local_req' : 'local_excl'
    const sourceNorm = row.sourceFeatureId.toLowerCase()
    const targetNorm = row.targetFeatureId.toLowerCase()
    for (const violation of violations) {
        if (violation.kind !== expectedKind) {
            continue
        }
        const vSource = canonicalizeUvrId(violation.sourceFeatureId || '').toLowerCase()
        if (vSource !== sourceNorm) {
            continue
        }
        const targetsMatch = violation.targetFeatureIds.some(
            target => canonicalizeUvrId(target).toLowerCase() === targetNorm
        )
        const conflictsMatch = violation.conflictingFeatureIds.some(
            target => canonicalizeUvrId(target).toLowerCase() === targetNorm
        )
        if (targetsMatch || (row.type === 'EXCL' && conflictsMatch)) {
            return violation.message
        }
    }
    return undefined
}

function findGlobalConstraintViolation(
    violations: readonly UvrConstraintViolation[] | undefined,
    constraintId: string
): string | undefined {
    if (!violations || violations.length === 0 || !constraintId) {
        return undefined
    }
    const targetNorm = canonicalizeUvrId(constraintId).toLowerCase()
    for (const violation of violations) {
        if (violation.kind !== 'global_cst' && violation.kind !== 'syntax_error') {
            continue
        }
        const vSource = canonicalizeUvrId(violation.sourceFeatureId || '').toLowerCase()
        if (vSource === targetNorm) {
            return violation.message
        }
    }
    return undefined
}

interface EditableNodeConfig {
    submodelName: string
    nodeKind: ModelGraphNodeKind
    name: string
    dialogKind: ModelGraphInsertNodeKind
    presence?: Extract<UvrFeaturePresence, 'mandatory' | 'optional'>
    isDerivedFeature?: boolean
    canSwitchGroupLogic?: boolean
}

function resolveEditableNodeConfig(
    rawName: string,
    tierInfo: NodeUvrTierInfo,
    nodeKind: ModelGraphNodeKind,
    parentGroupLogic?: UvrGroupLogic
): EditableNodeConfig | null {
    if (!rawName || tierInfo.tier === 'configuration' || tierInfo.tier === 'constraint') {
        return null
    }
    const cleanName = tierInfo.displayLabel || formatModelGraphNodeName(rawName) || rawName
    if (nodeKind === 'group') {
        return {
            submodelName: rawName,
            nodeKind,
            name: cleanName,
            dialogKind: 'group-brick'
        }
    }
    if (nodeKind === 'submodel' && tierInfo.tier !== 'feature') {
        return {
            submodelName: rawName,
            nodeKind,
            name: cleanName,
            dialogKind: 'component'
        }
    }
    if (tierInfo.tier === 'feature') {
        const isChoiceParent = parentGroupLogic === 'xor' || parentGroupLogic === 'or'
        if (tierInfo.nature === 'concrete') {
            if (tierInfo.presence === 'derived' || isChoiceParent) {
                return {
                    submodelName: rawName,
                    nodeKind,
                    name: cleanName,
                    dialogKind: 'feature-choice',
                    isDerivedFeature: true
                }
            }
            const presence: Extract<UvrFeaturePresence, 'mandatory' | 'optional'> = tierInfo.presence === 'optional'
                ? 'optional'
                : 'mandatory'
            return {
                submodelName: rawName,
                nodeKind,
                name: cleanName,
                dialogKind: presence === 'optional' ? 'feature-optional' : 'feature-mandatory',
                presence
            }
        }
        const isDerived = tierInfo.presence === 'derived'
        const presence: Extract<UvrFeaturePresence, 'mandatory' | 'optional'> | undefined = isDerived
            ? undefined
            : (tierInfo.presence === 'optional' ? 'optional' : 'mandatory')
        if (tierInfo.groupLogic === 'xor' || tierInfo.groupLogic === 'or') {
            return {
                submodelName: rawName,
                nodeKind,
                name: cleanName,
                dialogKind: tierInfo.groupLogic === 'xor' ? 'group-xor' : 'group-or',
                presence,
                isDerivedFeature: isDerived,
                canSwitchGroupLogic: true
            }
        }
        return {
            submodelName: rawName,
            nodeKind,
            name: cleanName,
            dialogKind: 'group-feature',
            presence,
            isDerivedFeature: isDerived
        }
    }
    return null
}

interface ModelGraphAnchorEntry {
    path: string
    node: HTMLDivElement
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
    defaultCollapsedPaths: ReadonlySet<string>
    collapseOverrides: Record<string, boolean>
    onToggleCollapse: (collapseKey: string, defaultCollapsed: boolean) => void
    canReparent: boolean
    canInsertHierarchyNode: boolean
    canInsertConstraint: boolean
    onOpenInsertForNode: (parentSubmodelName: string | null, parentKind: ModelGraphNodeKind) => void
    onUpdateNode?: (request: ModelGraphUpdateNodeRequest) => Promise<void> | void
    onOpenEditNode?: (node: EditableNodeConfig) => void
    onMoveBricks: (partIds: string[], targetSubmodelName: string | null) => void
    activeDragRef: React.MutableRefObject<ModelGraphBrickDragState | null>
    activeDragState: ModelGraphBrickDragState | null
    onSetActiveDragState: React.Dispatch<React.SetStateAction<ModelGraphBrickDragState | null>>
    dragDepthByPathRef: React.MutableRefObject<Record<string, number>>
    suppressClickUntilRef: React.MutableRefObject<number>
    dropTargetPath: string | null
    onSetDropTargetPath: React.Dispatch<React.SetStateAction<string | null>>
    focusedCanonicalId: string | null
    focusedAnchorRef: React.MutableRefObject<ModelGraphAnchorEntry | null>
    revealAnchorPath: string | null
    revealAnchorRef: React.MutableRefObject<ModelGraphAnchorEntry | null>
    hasVariantSelection: boolean
    hasExplicitActiveFeatures: boolean
    selectedFeatureSet: Set<string>
    activeFeatureSet: Set<string>
    onToggleFeatureSelection?: (featureId: string) => void
    onActivateFeatureSelection?: (featureIds: readonly string[]) => void
    featureLabelById: ReadonlyMap<string, string>
    constraintViolations?: readonly UvrConstraintViolation[]
    onUpdateConstraint?: (request: ModelGraphUpdateConstraintRequest) => Promise<void> | void
    onOpenEditConstraint?: (constraint: { constraintId: string; name: string; expression: string }) => void
    onOpenEditLocalConstraint?: (row: ModelGraphConstraintRowModel) => void
    onRemoveConstraint?: (row: ModelGraphConstraintRowModel) => Promise<void> | void
    onFocusFeature?: (featureId: string) => void
}

export const ConstraintRow: React.FC<{
    row: ModelGraphConstraintRowModel
    targetLabel: string
    parentVariantInactive?: boolean
    violationMessage?: string
    readOnly?: boolean
    onEditConstraint?: (row: ModelGraphConstraintRowModel) => void
    onRemoveConstraint?: (row: ModelGraphConstraintRowModel) => Promise<void> | void
}> = ({
    row,
    targetLabel,
    parentVariantInactive = false,
    violationMessage,
    readOnly = false,
    onEditConstraint,
    onRemoveConstraint
}) => {
    const isViolated = Boolean(violationMessage)
    const kind: ModelGraphNodeKind = row.type === 'REQ' ? 'requires' : 'excludes'
    const meta = NODE_TYPE_META[kind]
    const RowIcon = meta.Icon
    const relationText = row.type === 'REQ' ? 'Requires' : 'Excludes'
    const canEdit = !readOnly && Boolean(onEditConstraint)
    const rowClasses = [
        'model-graph-row',
        'model-graph-constraint-row',
        parentVariantInactive ? 'is-variant-inactive' : '',
        isViolated ? 'is-violated' : ''
    ].filter(Boolean).join(' ')
    const editTitle = `Edit ${meta.label.toLowerCase()} rule for ${targetLabel}`
    const btnTitle = canEdit
        ? (violationMessage ? `${violationMessage} — Click to edit ${meta.label.toLowerCase()} rule for ${targetLabel}` : editTitle)
        : (violationMessage || `${relationText} ${targetLabel}`)

    return (
        <div className='model-graph-node'>
            <div className='model-graph-row-wrap'>
                <div className={rowClasses}>
                    <button
                        type='button'
                        className='model-graph-node-btn'
                        title={btnTitle}
                        onClick={event => {
                            event.stopPropagation()
                            if (readOnly || !onEditConstraint) {
                                return
                            }
                            onEditConstraint(row)
                        }}
                        onDoubleClick={event => {
                            if (readOnly || !onEditConstraint) {
                                return
                            }
                            event.stopPropagation()
                            onEditConstraint(row)
                        }}
                    >
                        <span
                            className={`model-graph-type-icon type-${kind}`}
                            title={meta.label}
                            aria-hidden='true'
                        >
                            <RowIcon/>
                        </span>
                        <span>{relationText} {targetLabel}</span>
                    </button>
                    {isViolated && (
                        <span
                            className='model-graph-constraint-conflict'
                            title={violationMessage}
                            aria-label={violationMessage}
                        >
                            <ConflictIcon/>
                        </span>
                    )}
                    {!readOnly && onEditConstraint && (
                        <button
                            type='button'
                            className='model-graph-constraint-edit-btn'
                            aria-label={`Edit ${meta.label.toLowerCase()} rule for ${targetLabel}`}
                            title={`Edit ${meta.label.toLowerCase()} rule for ${targetLabel}`}
                            onClick={event => {
                                event.stopPropagation()
                                onEditConstraint(row)
                            }}
                        >
                            <EditIcon/>
                        </button>
                    )}
                    {!readOnly && onRemoveConstraint && (
                        <button
                            type='button'
                            className='model-graph-constraint-remove-btn'
                            aria-label={`Remove ${meta.label.toLowerCase()} rule for ${targetLabel}`}
                            title={`Remove ${meta.label.toLowerCase()} rule for ${targetLabel}`}
                            onClick={event => {
                                event.stopPropagation()
                                void onRemoveConstraint(row)
                            }}
                        >
                            ×
                        </button>
                    )}
                </div>
            </div>
        </div>
    )
}

const NodeItem: React.FC<{
    path: string
    object: Object3D
    parentSubmodelName: string | null
    parentVariantInactive?: boolean
    ancestorChoiceIds?: readonly string[]
    shared: SharedNodeProps
}> = ({ path, object, parentSubmodelName, parentVariantInactive = false, ancestorChoiceIds = [], shared }) => {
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
    const isRevealTarget = Boolean(shared.revealAnchorPath && shared.revealAnchorPath === path)

    const nodeButtonClasses = [
        'model-graph-node-btn',
        highlighted && 'highlighted',
        marked && 'marked',
        selected && 'selected',
        isFocusedModule && 'focused'
    ].filter(Boolean).join(' ')

    const localConstraintRows = React.useMemo<ModelGraphConstraintRowModel[]>(() => {
        if (tierInfo.tier !== 'feature' || !tierInfo.canonicalId || !tierInfo.localConstraints) {
            return []
        }
        const rows: ModelGraphConstraintRowModel[] = []
        const seenKeys = new Set<string>()
        for (const constraint of tierInfo.localConstraints) {
            for (const rawTarget of constraint.targets) {
                const targetId = canonicalizeUvrId(rawTarget)
                if (!targetId) {
                    continue
                }
                const key = `${tierInfo.canonicalId}:${constraint.type}:${targetId}`
                if (seenKeys.has(key)) {
                    continue
                }
                seenKeys.add(key)
                rows.push({
                    key,
                    scope: 'local',
                    type: constraint.type,
                    sourceFeatureId: tierInfo.canonicalId,
                    targetFeatureId: targetId
                })
            }
        }
        return rows
    }, [tierInfo.canonicalId, tierInfo.localConstraints, tierInfo.tier])

    const visibleChildren = React.useMemo(() => {
        if (!isGroup) {
            return []
        }
        return object.children
            .map((child, originalIndex) => ({ child, originalIndex }))
            .filter(({ child }) => Boolean(child.name) && resolveUvrTierInfo(child, false).tier !== 'configuration')
    }, [isGroup, object.children])

    const collapseKey = getNodeCollapseKey(object, path)
    const hasChildren = visibleChildren.length > 0 || localConstraintRows.length > 0
    const isDefaultCollapsed = shared.defaultCollapsedPaths.has(path)
    const collapseOverride = shared.collapseOverrides[collapseKey]
    const isCollapsed = hasChildren && (collapseOverride !== undefined ? collapseOverride : isDefaultCollapsed)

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

    const simpleConstraint = React.useMemo(
        () => (tierInfo.tier === 'constraint' && tierInfo.expression
            ? classifyUvrConstraintExpression(tierInfo.expression)
            : null),
        [tierInfo.expression, tierInfo.tier]
    )

    const resolveFeatureDisplayLabel = (featureId: string): string => (
        shared.featureLabelById.get(featureId)
        || shared.featureLabelById.get(featureId.toLowerCase())
        || humanizeUvrIdentifier(featureId)
        || featureId
    )

    const rawDisplaySource = isGroup ? (rawName || object.name) : (object.name || rawName)
    const displayName = tierInfo.tier === 'constraint' && simpleConstraint
        ? `${resolveFeatureDisplayLabel(simpleConstraint.sourceId)} ${simpleConstraint.type === 'REQ' ? 'requires' : 'excludes'} ${resolveFeatureDisplayLabel(simpleConstraint.targetId)}`
        : (rawDisplaySource
            ? formatModelGraphNodeName(rawDisplaySource)
            : (object.parent && object.parent.type !== 'Scene' && !object.parent.userData?.['isModelAnchor']
                ? 'Anonymous'
                : 'Model'))
    const parentTierInfo = !isRoot && object.parent ? resolveUvrTierInfo(object.parent, false) : null
    const parentGroupLogic = parentTierInfo?.tier === 'feature' ? parentTierInfo.groupLogic : undefined
    const parentContextClass = dropTargetInfo.nodeKind === 'choice' && (parentGroupLogic === 'xor' || parentGroupLogic === 'or')
        ? `is-${parentGroupLogic}-option`
        : ''
    const nodeButtonTitle = React.useMemo(() => {
        if (tierInfo.tier !== 'constraint') {
            return buildFeatureTooltip(tierInfo, parentGroupLogic)
        }
        const ruleLabel = formatModelGraphNodeName(rawName)
        if (!simpleConstraint && tierInfo.expression) {
            const readable = toReadableFormula(tierInfo.expression, shared.featureLabelById)
            if (readable) {
                return ruleLabel ? `${ruleLabel}: ${readable}` : readable
            }
        }
        return ruleLabel || tierInfo.expression || undefined
    }, [parentGroupLogic, rawName, shared.featureLabelById, simpleConstraint, tierInfo])

    const globalConstraintViolationMessage = tierInfo.tier === 'constraint'
        ? findGlobalConstraintViolation(shared.constraintViolations, tierInfo.canonicalId)
        : undefined
    const isGlobalConstraintViolated = Boolean(globalConstraintViolationMessage)

    const canAddChildHere = !shared.readOnly && MODEL_GRAPH_INSERT_NODE_OPTIONS.some(option => {
        const allowed = isConstraintDialogKind(option.kind)
            ? shared.canInsertConstraint
            : shared.canInsertHierarchyNode
        return allowed && canNodeHostInsertKind(dropTargetInfo.nodeKind, option.kind)
    })

    const editableNodeConfig = React.useMemo(
        () => (isRoot || !isGroup
            ? null
            : resolveEditableNodeConfig(rawName, tierInfo, dropTargetInfo.nodeKind, parentGroupLogic)),
        [dropTargetInfo.nodeKind, isGroup, isRoot, parentGroupLogic, rawName, tierInfo]
    )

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
    const ownChoiceId = showVariantSelector && tierInfo.canonicalId ? tierInfo.canonicalId : null
    const choiceChainToActivate = React.useMemo(() => {
        const raw = ownChoiceId ? [...ancestorChoiceIds, ownChoiceId] : [...ancestorChoiceIds]
        const out: string[] = []
        const seen = new Set<string>()
        for (const id of raw) {
            const canon = canonicalizeUvrId(id)
            if (canon && !seen.has(canon)) {
                seen.add(canon)
                out.push(canon)
            }
        }
        return out
    }, [ancestorChoiceIds, ownChoiceId])
    const canActivateChoiceChain = Boolean(
        shared.hasVariantSelection
        && tierInfo.tier !== 'constraint'
        && choiceChainToActivate.length > 0
    )
    const activateChoiceChain = () => {
        if (!canActivateChoiceChain) {
            return
        }
        if (shared.onActivateFeatureSelection) {
            shared.onActivateFeatureSelection(choiceChainToActivate)
            return
        }
        if (shared.onToggleFeatureSelection) {
            for (const id of choiceChainToActivate) {
                if (!shared.selectedFeatureSet.has(id) && !shared.activeFeatureSet.has(id)) {
                    shared.onToggleFeatureSelection(id)
                }
            }
        }
    }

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
                    ref={isRevealTarget || isFocusedModule ? node => {
                        if (isRevealTarget) {
                            if (node) {
                                shared.revealAnchorRef.current = { path, node }
                            } else if (shared.revealAnchorRef.current?.path === path) {
                                shared.revealAnchorRef.current = null
                            }
                        }
                        if (isFocusedModule) {
                            if (node) {
                                shared.focusedAnchorRef.current = { path, node }
                            } else if (shared.focusedAnchorRef.current?.path === path) {
                                shared.focusedAnchorRef.current = null
                            }
                        }
                    } : undefined}
                    className={[
                        'model-graph-row',
                        isFocusedModule ? 'is-focused-module' : '',
                        isVariantInactive ? 'is-variant-inactive' : '',
                        isGlobalConstraintViolated ? 'is-violated' : '',
                        isDraggingThisNode ? 'is-dragging-node' : '',
                        isDropEligible ? 'is-drop-eligible' : '',
                        isDropActive ? 'is-drop-target' : '',
                        canActivateChoiceChain ? 'is-choice-clickable' : ''
                    ].filter(Boolean).join(' ')}
                    aria-current={isFocusedModule ? 'true' : undefined}
                    onClick={canActivateChoiceChain ? () => {
                        if (Date.now() < shared.suppressClickUntilRef.current) {
                            return
                        }
                        activateChoiceChain()
                    } : undefined}
                    onDragEnter={dropTargetInfo.isDropContainer ? handleRowDragEnter : undefined}
                    onDragOver={dropTargetInfo.isDropContainer ? handleRowDragOver : undefined}
                    onDragLeave={dropTargetInfo.isDropContainer ? handleRowDragLeave : undefined}
                    onDrop={dropTargetInfo.isDropContainer ? handleRowDrop : undefined}
                >
                    {hasChildren && (
                        <button
                            type='button'
                            className='model-graph-toggle-btn'
                            aria-expanded={!isCollapsed}
                            aria-label={isCollapsed ? `Expand ${displayName}` : `Collapse ${displayName}`}
                            title={isCollapsed ? `Expand ${displayName}` : `Collapse ${displayName}`}
                            onClick={event => {
                                event.stopPropagation()
                                shared.onToggleCollapse(collapseKey, isDefaultCollapsed)
                            }}
                        >
                            {isCollapsed ? <ChevronRightIcon/> : <ChevronDownIcon/>}
                        </button>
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
                                    if (Date.now() < shared.suppressClickUntilRef.current) {
                                        return
                                    }
                                    if (shared.onActivateFeatureSelection) {
                                        shared.onActivateFeatureSelection(choiceChainToActivate)
                                    } else {
                                        shared.onToggleFeatureSelection?.(tierInfo.canonicalId)
                                    }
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
                                    if (Date.now() < shared.suppressClickUntilRef.current) {
                                        return
                                    }
                                    if (!isOptionChecked && canActivateChoiceChain) {
                                        activateChoiceChain()
                                    } else {
                                        shared.onToggleFeatureSelection?.(tierInfo.canonicalId)
                                    }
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
                            if (tierInfo.tier === 'constraint' && simpleConstraint?.targetId) {
                                shared.onFocusFeature?.(simpleConstraint.targetId)
                            }
                        }}
                        onDoubleClick={event => {
                            if (shared.readOnly) {
                                return
                            }
                            if (tierInfo.tier === 'constraint' && shared.onUpdateConstraint) {
                                event.stopPropagation()
                                shared.onOpenEditConstraint?.({
                                    constraintId: tierInfo.canonicalId || rawName,
                                    name: formatModelGraphNodeName(rawName) || tierInfo.canonicalId || rawName,
                                    expression: tierInfo.expression || ''
                                })
                                return
                            }
                            if (editableNodeConfig && shared.onUpdateNode) {
                                event.stopPropagation()
                                shared.onOpenEditNode?.(editableNodeConfig)
                            }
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
                        {(rawDisplaySource || (tierInfo.tier === 'constraint' && simpleConstraint)) ? (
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

                    {isGlobalConstraintViolated && (
                        <span
                            className='model-graph-constraint-conflict'
                            title={globalConstraintViolationMessage}
                            aria-label={globalConstraintViolationMessage}
                        >
                            <ConflictIcon/>
                        </span>
                    )}

                    {tierInfo.tier === 'constraint' && !shared.readOnly && shared.onUpdateConstraint && (
                        <button
                            type='button'
                            className='model-graph-constraint-edit-btn'
                            aria-label={`Edit rule ${displayName}`}
                            title={`Edit rule ${formatModelGraphNodeName(rawName) || displayName}`}
                            onClick={event => {
                                event.stopPropagation()
                                shared.onOpenEditConstraint?.({
                                    constraintId: tierInfo.canonicalId || rawName,
                                    name: formatModelGraphNodeName(rawName) || tierInfo.canonicalId || rawName,
                                    expression: tierInfo.expression || ''
                                })
                            }}
                        >
                            <EditIcon/>
                        </button>
                    )}

                    {tierInfo.tier === 'constraint' && !shared.readOnly && shared.onRemoveConstraint && (
                        <button
                            type='button'
                            className='model-graph-constraint-remove-btn'
                            aria-label={`Remove rule ${displayName}`}
                            title={`Remove rule ${formatModelGraphNodeName(rawName) || displayName}`}
                            onClick={event => {
                                event.stopPropagation()
                                void shared.onRemoveConstraint?.({
                                    key: tierInfo.canonicalId || rawName,
                                    scope: 'global',
                                    type: simpleConstraint?.type ?? 'REQ',
                                    sourceFeatureId: simpleConstraint?.sourceId ?? '',
                                    targetFeatureId: simpleConstraint?.targetId ?? '',
                                    constraintId: tierInfo.canonicalId || rawName
                                })
                            }}
                        >
                            ×
                        </button>
                    )}

                    {canAddChildHere && (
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

                    {editableNodeConfig && !shared.readOnly && shared.onUpdateNode && (
                        <button
                            type='button'
                            className='model-graph-row-edit-btn'
                            aria-label={`Edit node ${displayName}`}
                            title={`Edit ${displayName}`}
                            onClick={event => {
                                event.stopPropagation()
                                shared.onOpenEditNode?.(editableNodeConfig)
                            }}
                        >
                            <EditIcon/>
                        </button>
                    )}
                </div>
            </div>

            {hasChildren && !isCollapsed && (
                <div>
                    <ul>
                        {localConstraintRows.map(row => (
                            <li key={row.key}>
                                <ConstraintRow
                                    row={row}
                                    targetLabel={resolveFeatureDisplayLabel(row.targetFeatureId)}
                                    parentVariantInactive={isVariantInactive}
                                    violationMessage={findLocalConstraintViolation(shared.constraintViolations, row)}
                                    readOnly={shared.readOnly}
                                    onEditConstraint={shared.onUpdateConstraint ? shared.onOpenEditLocalConstraint : undefined}
                                    onRemoveConstraint={shared.onRemoveConstraint}
                                />
                            </li>
                        ))}
                        {visibleChildren.map(({ child, originalIndex }) => (
                            <li key={originalIndex}>
                                <NodeItem
                                    path={`${path}-${originalIndex}`}
                                    object={child}
                                    parentSubmodelName={nextParentSubmodel}
                                    parentVariantInactive={isVariantInactive}
                                    ancestorChoiceIds={choiceChainToActivate}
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

function normalizeConstraintRuleId(name: string): string {
    const clean = name
        .trim()
        .replace(/\.(?:ldr|mpd)$/i, '')
        .replace(/\s*\(.*\)$/, '')
        .replace(/^ft_cst_/i, '')
        .replace(/\s+/g, '_')
    return clean ? `ft_cst_${clean}`.toLowerCase() : ''
}

export interface ModelGraphInsertDialogProps {
    open: boolean
    dialogMode?: 'create' | 'edit'
    editingConstraintId?: string | null
    existingConstraintIds?: readonly string[]
    parentNodeKind?: ModelGraphNodeKind
    editingNodeIsDerived?: boolean
    editingNodeCanSwitchGroupLogic?: boolean
    insertKind: ModelGraphDialogKind
    insertName: string
    insertParent: string | null
    insertPresence: Extract<UvrFeaturePresence, 'mandatory' | 'optional'>
    compatibleParents: readonly ModelGraphInsertParentOption[]
    featureOptions?: readonly FormulaFeatureOption[]
    insertSourceFeatureId?: string
    insertTargetFeatureId?: string
    insertFormula?: string
    duplicateRuleError?: string | null
    ruleConflictWarning?: string | null
    allowNodeInsert?: boolean
    allowConstraints?: boolean
    isInserting?: boolean
    error?: string | null
    portal?: boolean
    nameInputRef?: React.RefObject<HTMLInputElement>
    onSelectKind: (kind: ModelGraphDialogKind) => void
    onChangeName: (name: string) => void
    onChangeParent: (parentSubmodelName: string | null) => void
    onChangePresence: (presence: Extract<UvrFeaturePresence, 'mandatory' | 'optional'>) => void
    onChangeSourceFeature?: (featureId: string) => void
    onChangeTargetFeature?: (featureId: string) => void
    onChangeFormula?: (formula: string) => void
    onSubmit: React.FormEventHandler<HTMLFormElement>
    onClose: () => void
}

export const ModelGraphInsertDialog: React.FC<ModelGraphInsertDialogProps> = ({
    open,
    dialogMode = 'create',
    editingConstraintId = null,
    existingConstraintIds = [],
    parentNodeKind,
    editingNodeIsDerived = false,
    editingNodeCanSwitchGroupLogic = false,
    insertKind,
    insertName,
    insertParent,
    insertPresence,
    compatibleParents,
    featureOptions = [],
    insertSourceFeatureId,
    insertTargetFeatureId,
    insertFormula = '',
    duplicateRuleError,
    ruleConflictWarning,
    allowNodeInsert = true,
    allowConstraints = true,
    isInserting = false,
    error,
    portal = true,
    nameInputRef,
    onSelectKind,
    onChangeName,
    onChangeParent,
    onChangePresence,
    onChangeSourceFeature,
    onChangeTargetFeature,
    onChangeFormula,
    onSubmit,
    onClose
}) => {
    const internalNameInputRef = React.useRef<HTMLInputElement>(null)
    const resolvedNameInputRef = nameInputRef ?? internalNameInputRef
    const ruleTypeSelectRef = React.useRef<HTMLSelectElement>(null)
    const sourceSelectRef = React.useRef<HTMLSelectElement>(null)
    const tokenRowRef = React.useRef<HTMLDivElement>(null)

    const resolvedParentKind = React.useMemo<ModelGraphNodeKind | null>(() => {
        if (parentNodeKind) {
            return parentNodeKind
        }
        if (insertParent === null) {
            return compatibleParents.some(option => option.submodelName === null) ? 'root' : null
        }
        const match = compatibleParents.find(
            option => option.submodelName !== null && option.submodelName.toLowerCase() === insertParent.toLowerCase()
        )
        return match?.nodeKind ?? null
    }, [compatibleParents, insertParent, parentNodeKind])

    const allowedOptions = React.useMemo(() => {
        return MODEL_GRAPH_INSERT_NODE_OPTIONS.filter(option => {
            const permittedByHandler = isConstraintDialogKind(option.kind)
                ? allowConstraints
                : allowNodeInsert
            if (!permittedByHandler) {
                return false
            }
            if (!resolvedParentKind) {
                return true
            }
            return canNodeHostInsertKind(resolvedParentKind, option.kind)
        })
    }, [allowConstraints, allowNodeInsert, resolvedParentKind])

    const activeInsertOption = React.useMemo(
        () => allowedOptions.find(option => option.kind === insertKind)
            || MODEL_GRAPH_INSERT_NODE_OPTIONS.find(option => option.kind === insertKind)
            || allowedOptions[0]
            || MODEL_GRAPH_INSERT_NODE_OPTIONS[0],
        [allowedOptions, insertKind]
    )

    const isRuleSelectMode = insertKind === 'constraint-requires' || insertKind === 'constraint-excludes'
    const isFormulaMode = insertKind === 'constraint-formula'
    const isConstraintMode = isRuleSelectMode || isFormulaMode
    const isEditMode = dialogMode === 'edit'
    const isEditRuleMode = isEditMode && isConstraintMode
    const isEditNodeMode = isEditMode && !isConstraintMode
    const isConcreteFeatureEdit = isEditNodeMode && (insertKind === 'feature-mandatory' || insertKind === 'feature-optional')
    const showEditPresence = isEditNodeMode
        && !editingNodeIsDerived
        && (Boolean(activeInsertOption.supportsPresence) || isConcreteFeatureEdit)
    const ActiveTypeIcon = activeInsertOption.Icon

    const resolvedSourceId = React.useMemo(() => {
        if (insertSourceFeatureId && featureOptions.some(opt => opt.id === insertSourceFeatureId)) {
            return insertSourceFeatureId
        }
        const parentCanon = insertParent ? canonicalizeUvrId(insertParent) : ''
        if (parentCanon && featureOptions.some(opt => opt.id === parentCanon)) {
            return parentCanon
        }
        return featureOptions[0]?.id || ''
    }, [featureOptions, insertParent, insertSourceFeatureId])

    const targetFeatureOptions = React.useMemo(
        () => featureOptions.filter(opt => opt.id !== resolvedSourceId),
        [featureOptions, resolvedSourceId]
    )

    const resolvedTargetId = React.useMemo(() => {
        if (
            insertTargetFeatureId
            && insertTargetFeatureId !== resolvedSourceId
            && targetFeatureOptions.some(opt => opt.id === insertTargetFeatureId)
        ) {
            return insertTargetFeatureId
        }
        return targetFeatureOptions[0]?.id || ''
    }, [insertTargetFeatureId, resolvedSourceId, targetFeatureOptions])

    const featureLabelById = React.useMemo(() => {
        const map = new Map<string, string>()
        for (const option of featureOptions) {
            const canon = canonicalizeUvrId(option.id) || option.id.trim()
            if (canon) {
                map.set(canon, option.label)
                map.set(canon.toLowerCase(), option.label)
            }
        }
        return map
    }, [featureOptions])

    const knownFeatureIds = React.useMemo(
        () => featureOptions.map(opt => canonicalizeUvrId(opt.id) || opt.id.trim()).filter(Boolean),
        [featureOptions]
    )

    const hasDuplicateFromIds = React.useMemo(() => {
        if (!isFormulaMode || existingConstraintIds.length === 0) {
            return false
        }
        const targetIdLower = normalizeConstraintRuleId(insertName)
        if (!targetIdLower) {
            return false
        }
        const editingLower = isEditMode && editingConstraintId
            ? normalizeConstraintRuleId(editingConstraintId)
            : ''
        return existingConstraintIds.some(id => {
            const norm = normalizeConstraintRuleId(id)
            return Boolean(norm) && norm !== editingLower && norm === targetIdLower
        })
    }, [editingConstraintId, existingConstraintIds, insertName, isEditMode, isFormulaMode])

    const hasDuplicateFormulaName = Boolean(isFormulaMode && (duplicateRuleError || hasDuplicateFromIds))

    const formulaValidation = React.useMemo(() => {
        if (!isFormulaMode) {
            return null
        }
        return validateFormulaBuilder(insertFormula, {
            knownFeatureIds,
            labelOf: featureLabelById,
            ruleName: insertName,
            duplicateName: hasDuplicateFormulaName && !duplicateRuleError,
            checkSemantics: true
        })
    }, [duplicateRuleError, featureLabelById, hasDuplicateFormulaName, insertFormula, insertName, isFormulaMode, knownFeatureIds])

    const visibleSections = React.useMemo(() => {
        return MODEL_GRAPH_INSERT_SECTIONS.filter(
            section => allowedOptions.some(option => option.section === section.id)
        )
    }, [allowedOptions])

    const resolvedRuleError = isRuleSelectMode
        ? (duplicateRuleError || (resolvedSourceId && resolvedTargetId && resolvedSourceId === resolvedTargetId
            ? 'Source and target features must be different.'
            : null))
        : (isFormulaMode
            ? (duplicateRuleError || formulaValidation?.alertError?.message || null)
            : null)

    const displayedError = error || resolvedRuleError

    const submitDisabled = isInserting || (
        isRuleSelectMode
            ? (!resolvedSourceId || !resolvedTargetId || resolvedSourceId === resolvedTargetId || Boolean(duplicateRuleError))
            : isFormulaMode
                ? (!insertName.trim() || !insertFormula.trim() || hasDuplicateFormulaName || Boolean(formulaValidation && !formulaValidation.valid))
                : !insertName.trim()
    )

    return (
        <Modal
            open={open}
            onClose={onClose}
            variant='dialog'
            size={isFormulaMode ? 'lg' : 'md'}
            surface='form'
            tone='primary'
            as='form'
            onSubmit={onSubmit}
            busy={isInserting}
            portal={portal}
            className='model-graph-insert-modal'
            title={isEditRuleMode ? 'Edit Compatibility Rule' : (isEditNodeMode ? 'Edit Node' : (isConstraintMode ? 'Add Compatibility Rule' : 'Add Node'))}
            titleIcon={
                <span className='app-confirm-header-icon app-confirm-header-icon--primary' aria-hidden='true'>
                    {isEditMode ? <EditIcon size={16}/> : <PlusIcon size={16}/>}
                </span>
            }
            subtitle={isEditRuleMode
                ? 'Edit a compatibility constraint between features in the parts tree.'
                : (isEditNodeMode
                    ? 'Update the node name or properties.'
                    : (isConstraintMode
                        ? 'Add a compatibility constraint between features in the parts tree.'
                        : 'Insert a feature, component, group, or rule into the parts tree.'))}
            closeLabel={isEditRuleMode ? 'Cancel edit rule' : (isEditNodeMode ? 'Cancel edit node' : 'Cancel add node')}
            initialFocusRef={isEditRuleMode && isRuleSelectMode
                ? ruleTypeSelectRef
                : (isRuleSelectMode ? sourceSelectRef : (isFormulaMode && isEditMode ? tokenRowRef : resolvedNameInputRef))}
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
                        disabled={submitDisabled}
                        aria-describedby={submitDisabled && displayedError ? 'model-graph-insert-error' : undefined}
                    >
                        {isEditMode ? <CheckIcon/> : <PlusIcon/>}
                        <span>{isInserting ? (isEditMode ? 'Saving…' : 'Inserting…') : (isEditRuleMode ? 'Save Rule' : (isEditNodeMode ? 'Save Changes' : (isConstraintMode ? 'Add Rule' : 'Insert Node')))}</span>
                    </button>
                </>
            }
        >
            <div className='app-modal-fields'>
                {!isEditMode && (
                    <div className='app-modal-field'>
                        <span className='app-modal-label'>Node type</span>
                        <div className='model-graph-insert-groups' role='radiogroup' aria-label='Node type'>
                            {visibleSections.map(section => (
                                <div key={section.id} className='model-graph-insert-group'>
                                    <span className='model-graph-insert-group-label'>{section.label}</span>
                                    <div className='model-graph-insert-chips'>
                                        {allowedOptions.filter(option => option.section === section.id).map(option => {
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
                )}

                {isRuleSelectMode ? (
                    <>
                        {isEditRuleMode && (
                            <div className='app-modal-field'>
                                <label htmlFor='model-graph-edit-rule-type'>Rule type</label>
                                <select
                                    id='model-graph-edit-rule-type'
                                    ref={ruleTypeSelectRef}
                                    className='app-modal-select'
                                    aria-label='Rule type'
                                    value={insertKind}
                                    onChange={event => {
                                        onSelectKind(event.currentTarget.value === 'constraint-excludes' ? 'constraint-excludes' : 'constraint-requires')
                                    }}
                                    disabled={isInserting}
                                >
                                    <option value='constraint-requires'>Requires</option>
                                    <option value='constraint-excludes'>Excludes</option>
                                </select>
                            </div>
                        )}
                        {featureOptions.length < 2 ? (
                            <p className='app-modal-hint'>
                                Add at least two features to define a requires or excludes rule.
                            </p>
                        ) : (
                            <div className='app-modal-grid-2'>
                                <div className='app-modal-field'>
                                    <label htmlFor='model-graph-insert-source'>Source feature</label>
                                    <select
                                        id='model-graph-insert-source'
                                        ref={sourceSelectRef}
                                        className='app-modal-select'
                                        aria-label='Source feature'
                                        value={resolvedSourceId}
                                        onChange={event => onChangeSourceFeature?.(event.currentTarget.value)}
                                        disabled={isInserting}
                                    >
                                        {featureOptions.map(option => (
                                            <option key={option.id} value={option.id}>
                                                {option.label}
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                <div className='app-modal-field'>
                                    <label htmlFor='model-graph-insert-target'>
                                        {insertKind === 'constraint-requires' ? 'Required feature' : 'Excluded feature'}
                                    </label>
                                    <select
                                        id='model-graph-insert-target'
                                        className='app-modal-select'
                                        aria-label='Target feature'
                                        value={resolvedTargetId}
                                        onChange={event => onChangeTargetFeature?.(event.currentTarget.value)}
                                        disabled={isInserting}
                                    >
                                        {targetFeatureOptions.map(option => (
                                            <option key={option.id} value={option.id}>
                                                {option.label}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            </div>
                        )}
                        {ruleConflictWarning && !displayedError && (
                            <div className='app-modal-notice'>
                                <span>{ruleConflictWarning}</span>
                            </div>
                        )}
                    </>
                ) : isFormulaMode ? (
                    <>
                        <div className='app-modal-field'>
                            <label htmlFor='model-graph-insert-name'>Rule name</label>
                            <input
                                id='model-graph-insert-name'
                                ref={resolvedNameInputRef}
                                type='text'
                                className='app-modal-input'
                                aria-label='Rule name'
                                aria-invalid={hasDuplicateFormulaName || undefined}
                                placeholder={activeInsertOption.placeholder}
                                value={insertName}
                                onChange={event => onChangeName(event.currentTarget.value)}
                                disabled={isInserting}
                            />
                        </div>

                        <div className='app-modal-field'>
                            <ModelGraphFormulaBuilder
                                open={open}
                                value={insertFormula}
                                featureOptions={featureOptions}
                                validation={formulaValidation ?? undefined}
                                disabled={isInserting}
                                showInlineError={false}
                                tokenRowRef={tokenRowRef}
                                onChange={next => onChangeFormula?.(next)}
                            />
                        </div>
                    </>
                ) : (
                    <>
                        {isEditNodeMode && (
                            <div className='app-modal-field'>
                                <span className='app-modal-label'>Node type</span>
                                <div className='model-graph-edit-type-badge'>
                                    <span className={`model-graph-type-icon type-${activeInsertOption.nodeKind}`} aria-hidden='true'>
                                        <ActiveTypeIcon/>
                                    </span>
                                    <span>{activeInsertOption.label}</span>
                                </div>
                            </div>
                        )}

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

                        {isEditNodeMode ? (
                            (editingNodeCanSwitchGroupLogic || showEditPresence) && (
                                <div className={editingNodeCanSwitchGroupLogic && showEditPresence ? 'app-modal-grid-2' : undefined}>
                                    {editingNodeCanSwitchGroupLogic && (
                                        <div className='app-modal-field'>
                                            <label htmlFor='model-graph-edit-group-logic'>Selection mode</label>
                                            <select
                                                id='model-graph-edit-group-logic'
                                                className='app-modal-select'
                                                aria-label='Selection mode'
                                                value={insertKind === 'group-or' ? 'group-or' : 'group-xor'}
                                                onChange={event => {
                                                    onSelectKind(event.currentTarget.value === 'group-or' ? 'group-or' : 'group-xor')
                                                }}
                                                disabled={isInserting}
                                            >
                                                <option value='group-xor'>Pick 1 (exclusive)</option>
                                                <option value='group-or'>Pick 1+ (multi-select)</option>
                                            </select>
                                        </div>
                                    )}

                                    {showEditPresence && (
                                        <div className='app-modal-field'>
                                            <label htmlFor='model-graph-insert-presence'>Presence</label>
                                            <select
                                                id='model-graph-insert-presence'
                                                className='app-modal-select'
                                                aria-label={isConcreteFeatureEdit ? 'Feature presence' : 'Group presence'}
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
                            )
                        ) : (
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
                        )}
                    </>
                )}

                {displayedError && (
                    <div id='model-graph-insert-error' className='app-modal-error' role='alert'>
                        <ConflictIcon/>
                        <span>{displayedError}</span>
                    </div>
                )}
            </div>
        </Modal>
    )
}

export const ModelGraph: React.FC<ModelGraphProps> = (props) => {
    const analysis = React.useMemo(() => analyzeModelTree(props.model), [props.model])
    const isDrawerVisible = props.isDrawerVisible !== false
    const focusedCanonicalId = React.useMemo(() => {
        if (!props.focusedPartModuleId) {
            return null
        }
        const canon = canonicalizeUvrId(props.focusedPartModuleId)
        return canon || null
    }, [props.focusedPartModuleId])

    const revealMatchingPaths = React.useMemo(
        () => resolveRevealMatchingPaths(analysis, props.revealInsertedNode),
        [analysis, props.revealInsertedNode]
    )

    const revealAnchorPath = React.useMemo(() => {
        if (revealMatchingPaths.length === 0) {
            return null
        }
        const selected = props.selected
        if (selected && selected.length > 0) {
            const selectedMatch = revealMatchingPaths.find(p => selected.some(sel => comparePath(sel, p)))
            if (selectedMatch) {
                return selectedMatch
            }
        }
        return revealMatchingPaths[0]
    }, [props.selected, revealMatchingPaths])

    const [collapseOverrides, setCollapseOverrides] = React.useState<Record<string, boolean>>(() => {
        const initialKeys = collectFocusedExpandKeys(analysis, focusedCanonicalId)
        for (const key of collectSelectedExpandKeys(analysis, props.selected)) {
            initialKeys.add(key)
        }
        for (const key of collectRevealExpandKeys(analysis, revealAnchorPath ? [revealAnchorPath] : [])) {
            initialKeys.add(key)
        }
        return resolveExpandedOverrides({}, initialKeys)
    })
    const [activeDragState, setActiveDragState] = React.useState<ModelGraphBrickDragState | null>(null)
    const [dropTargetPath, setDropTargetPath] = React.useState<string | null>(null)
    const [isInsertOpen, setIsInsertOpen] = React.useState(false)
    const [dialogMode, setDialogMode] = React.useState<'create' | 'edit'>('create')
    const [editingConstraintId, setEditingConstraintId] = React.useState<string | null>(null)
    const [editingLocalConstraint, setEditingLocalConstraint] = React.useState<{
        type: UvrLocalConstraintType
        sourceFeatureId: string
        targetFeatureId: string
    } | null>(null)
    const [editingNodeSubmodelName, setEditingNodeSubmodelName] = React.useState<string | null>(null)
    const [editingNodeKind, setEditingNodeKind] = React.useState<ModelGraphNodeKind | null>(null)
    const [editingNodeIsDerived, setEditingNodeIsDerived] = React.useState(false)
    const [editingNodeCanSwitchGroupLogic, setEditingNodeCanSwitchGroupLogic] = React.useState(false)
    const [insertKind, setInsertKind] = React.useState<ModelGraphDialogKind>('feature-mandatory')
    const [insertPresence, setInsertPresence] = React.useState<'mandatory' | 'optional'>('mandatory')
    const [insertName, setInsertName] = React.useState('')
    const [insertParent, setInsertParent] = React.useState<string | null>(null)
    const [insertSourceFeatureId, setInsertSourceFeatureId] = React.useState('')
    const [insertTargetFeatureId, setInsertTargetFeatureId] = React.useState('')
    const [insertFormula, setInsertFormula] = React.useState('')
    const [isInserting, setIsInserting] = React.useState(false)
    const [insertError, setInsertError] = React.useState<string | null>(null)
    const [isSaveVariantOpen, setIsSaveVariantOpen] = React.useState(false)
    const [saveVariantName, setSaveVariantName] = React.useState('')
    const [isSavingVariant, setIsSavingVariant] = React.useState(false)
    const [saveVariantError, setSaveVariantError] = React.useState<string | null>(null)

    const activeDragRef = React.useRef<ModelGraphBrickDragState | null>(null)
    const dragDepthByPathRef = React.useRef<Record<string, number>>({})
    const suppressClickUntilRef = React.useRef<number>(0)
    const focusedAnchorRef = React.useRef<ModelGraphAnchorEntry | null>(null)
    const revealAnchorRef = React.useRef<ModelGraphAnchorEntry | null>(null)
    const lastScrolledRevealNonceRef = React.useRef<number | null>(null)
    const lastScrolledFocusedIdRef = React.useRef<string | null>(null)
    const insertNameInputRef = React.useRef<HTMLInputElement | null>(null)

    const featureOptions = React.useMemo(
        () => (props.uvrFeatureOptions !== undefined ? props.uvrFeatureOptions : analysis.featureOptions),
        [analysis.featureOptions, props.uvrFeatureOptions]
    )

    const featureLabelById = React.useMemo(() => {
        const map = new Map<string, string>()
        for (const option of featureOptions) {
            const canon = canonicalizeUvrId(option.id)
            if (canon) {
                map.set(canon, option.label)
                map.set(canon.toLowerCase(), option.label)
            }
        }
        return map
    }, [featureOptions])

    const knownFeatureIds = React.useMemo(
        () => featureOptions.map(opt => canonicalizeUvrId(opt.id) || opt.id.trim()).filter(Boolean),
        [featureOptions]
    )

    const selectedBrickIds = React.useMemo(() => {
        const ids: string[] = []
        const selectedPrefixes = props.selected || []
        if (selectedPrefixes.length > 0) {
            for (const [bPath, info] of analysis.brickByPath.entries()) {
                if (selectedPrefixes.some(prefix => comparePath(prefix, bPath))) {
                    ids.push(info.partId)
                }
            }
        }
        return Array.from(new Set(ids))
    }, [analysis.brickByPath, props.selected])

    const revealNonce = props.revealInsertedNode?.nonce ?? null
    const prevSelectedForExpandRef = React.useRef<{
        analysis: TreeAnalysis
        paths: Set<string>
    }>({
        analysis,
        paths: new Set(props.selected || [])
    })

    // Auto-expand ancestors when focusedPartModuleId, revealInsertedNode, or newly added 3D selection changes
    React.useEffect(() => {
        const keysToExpand = collectFocusedExpandKeys(analysis, focusedCanonicalId)
        if (keysToExpand.size > 0) {
            setCollapseOverrides(prev => resolveExpandedOverrides(prev, keysToExpand))
        }
    }, [analysis, focusedCanonicalId])

    React.useEffect(() => {
        if (!revealAnchorPath) {
            return
        }
        const keysToExpand = collectRevealExpandKeys(analysis, [revealAnchorPath])
        if (keysToExpand.size > 0) {
            setCollapseOverrides(prev => resolveExpandedOverrides(prev, keysToExpand))
        }
    }, [analysis, revealAnchorPath, revealNonce])

    React.useEffect(() => {
        const currentSelected = props.selected || []
        const prev = prevSelectedForExpandRef.current
        const addedPaths = prev.analysis === analysis
            ? currentSelected.filter(path => !prev.paths.has(path))
            : currentSelected
        prevSelectedForExpandRef.current = {
            analysis,
            paths: new Set(currentSelected)
        }
        if (addedPaths.length === 0) {
            return
        }
        const keysToExpand = collectSelectedExpandKeys(analysis, addedPaths)
        if (keysToExpand.size > 0) {
            setCollapseOverrides(prevOverrides => resolveExpandedOverrides(prevOverrides, keysToExpand))
        }
    }, [analysis, props.selected])

    React.useEffect(() => {
        if (!isDrawerVisible) {
            return
        }
        const revealNonce = props.revealInsertedNode?.nonce ?? null
        const hasPendingReveal = Boolean(
            revealNonce !== null
            && revealAnchorPath
            && lastScrolledRevealNonceRef.current !== revealNonce
        )
        if (hasPendingReveal) {
            const entry = revealAnchorRef.current
            if (entry && entry.path === revealAnchorPath) {
                lastScrolledRevealNonceRef.current = revealNonce
                lastScrolledFocusedIdRef.current = focusedCanonicalId
                entry.node.scrollIntoView?.({ block: 'nearest' })
            }
            return
        }
        if (focusedCanonicalId && lastScrolledFocusedIdRef.current !== focusedCanonicalId) {
            const entry = focusedAnchorRef.current
            if (entry) {
                lastScrolledFocusedIdRef.current = focusedCanonicalId
                entry.node.scrollIntoView?.({ block: 'nearest' })
            }
        }
        if (!focusedCanonicalId) {
            lastScrolledFocusedIdRef.current = null
        }
    }, [analysis, collapseOverrides, focusedCanonicalId, isDrawerVisible, props.revealInsertedNode, revealAnchorPath])

    const handleToggleCollapse = React.useCallback((collapseKey: string, defaultCollapsed: boolean) => {
        setCollapseOverrides(prev => {
            const currentOverride = prev[collapseKey]
            const isCurrentlyCollapsed = currentOverride !== undefined ? currentOverride : defaultCollapsed
            return {
                ...prev,
                [collapseKey]: !isCurrentlyCollapsed
            }
        })
    }, [])

    const canReparent = Boolean(!props.readOnly && props.onReparentParts)
    const canInsertHierarchyNode = Boolean(!props.readOnly && props.onInsertNode)
    const canUpdateNode = Boolean(!props.readOnly && props.onUpdateNode)
    const canInsertConstraint = Boolean(!props.readOnly && props.onInsertConstraint)
    const canUpdateConstraint = Boolean(!props.readOnly && props.onUpdateConstraint)
    const canOpenInsertModal = canInsertHierarchyNode || canUpdateNode || canInsertConstraint || canUpdateConstraint

    const existingConstraintIds = React.useMemo(
        () => analysis.globalConstraints.map(cst => cst.id),
        [analysis.globalConstraints]
    )

    React.useEffect(() => {
        if (!canReparent) {
            activeDragRef.current = null
            dragDepthByPathRef.current = {}
            setActiveDragState(null)
            setDropTargetPath(null)
        }
    }, [canReparent])

    React.useEffect(() => {
        if (!canOpenInsertModal && isInsertOpen) {
            setIsInsertOpen(false)
        }
    }, [canOpenInsertModal, isInsertOpen])

    const compatibleInsertParents = React.useMemo(
        () => getCompatibleInsertParents(props.model, insertKind),
        [insertKind, props.model]
    )

    const effectiveInsertParent = React.useMemo(() => {
        const supportsRoot = compatibleInsertParents.some(option => option.submodelName === null)
        if (insertParent !== null) {
            const match = compatibleInsertParents.find(
                option => option.submodelName !== null && option.submodelName.toLowerCase() === insertParent.toLowerCase()
            )
            if (match) {
                return match.submodelName
            }
        }
        return supportsRoot ? null : (compatibleInsertParents[0]?.submodelName ?? null)
    }, [compatibleInsertParents, insertParent])

    const effectiveInsertParentKind = React.useMemo<ModelGraphNodeKind>(() => {
        if (!effectiveInsertParent) {
            return 'root'
        }
        return analysis.nodeKindBySubmodelName.get(effectiveInsertParent.toLowerCase()) ?? 'root'
    }, [analysis.nodeKindBySubmodelName, effectiveInsertParent])

    const activeInsertOption = React.useMemo(
        () => MODEL_GRAPH_INSERT_NODE_OPTIONS.find(option => option.kind === insertKind) || MODEL_GRAPH_INSERT_NODE_OPTIONS[0],
        [insertKind]
    )

    const effectiveConstraintSourceId = React.useMemo(() => {
        if (insertSourceFeatureId && featureOptions.some(opt => opt.id === insertSourceFeatureId)) {
            return insertSourceFeatureId
        }
        const parentCanon = effectiveInsertParent ? canonicalizeUvrId(effectiveInsertParent) : ''
        if (parentCanon && featureOptions.some(opt => opt.id === parentCanon)) {
            return parentCanon
        }
        return featureOptions[0]?.id || ''
    }, [effectiveInsertParent, featureOptions, insertSourceFeatureId])

    const effectiveConstraintTargetId = React.useMemo(() => {
        if (
            insertTargetFeatureId
            && insertTargetFeatureId !== effectiveConstraintSourceId
            && featureOptions.some(opt => opt.id === insertTargetFeatureId)
        ) {
            return insertTargetFeatureId
        }
        return featureOptions.find(opt => opt.id !== effectiveConstraintSourceId)?.id || ''
    }, [effectiveConstraintSourceId, featureOptions, insertTargetFeatureId])

    const constraintRuleStatus = React.useMemo(() => {
        if (insertKind !== 'constraint-requires' && insertKind !== 'constraint-excludes') {
            return { duplicateError: null as string | null, conflictWarning: null as string | null }
        }
        const sourceId = canonicalizeUvrId(effectiveConstraintSourceId)
        const targetId = canonicalizeUvrId(effectiveConstraintTargetId)
        if (!sourceId || !targetId || sourceId === targetId) {
            return { duplicateError: null, conflictWarning: null }
        }
        const type: UvrLocalConstraintType = insertKind === 'constraint-requires' ? 'REQ' : 'EXCL'
        const oppositeType: UvrLocalConstraintType = type === 'REQ' ? 'EXCL' : 'REQ'
        const isEditingLocal = dialogMode === 'edit' && Boolean(editingLocalConstraint)
        const scope: 'local' | 'global' = isEditingLocal
            ? 'local'
            : (effectiveInsertParent !== null ? 'local' : 'global')
        const editingSameSource = Boolean(
            isEditingLocal
            && editingLocalConstraint
            && canonicalizeUvrId(editingLocalConstraint.sourceFeatureId) === sourceId
        )
        const editingTarget = editingLocalConstraint
            ? canonicalizeUvrId(editingLocalConstraint.targetFeatureId)
            : ''

        const localList = analysis.localConstraintsByFeature.get(sourceId) || []
        const hasLocalSame = localList.some(c =>
            c.type === type
            && c.targets.some(t => {
                const ct = canonicalizeUvrId(t)
                if (!ct || ct !== targetId) {
                    return false
                }
                if (editingSameSource && editingLocalConstraint?.type === type && ct === editingTarget) {
                    return false
                }
                return true
            })
        )
        const hasLocalOpposite = localList.some(c =>
            c.type === oppositeType
            && c.targets.some(t => {
                const ct = canonicalizeUvrId(t)
                if (!ct || ct !== targetId) {
                    return false
                }
                if (editingSameSource && editingLocalConstraint?.type === oppositeType && ct === editingTarget) {
                    return false
                }
                return true
            })
        )

        const hasGlobalSame = analysis.globalSimpleConstraints.some(
            c => c.type === type && (
                (c.sourceId === sourceId && c.targetId === targetId)
                || (type === 'EXCL' && c.sourceId === targetId && c.targetId === sourceId)
            )
        )
        const hasGlobalOpposite = analysis.globalSimpleConstraints.some(
            c => c.type === oppositeType && c.sourceId === sourceId && c.targetId === targetId
        )

        const duplicateExists = scope === 'local' ? hasLocalSame : hasGlobalSame
        const oppositeExists = hasLocalOpposite || hasGlobalOpposite

        return {
            duplicateError: duplicateExists ? 'Rule already exists' : null,
            conflictWarning: !duplicateExists && oppositeExists
                ? 'Note: This feature already has an opposite rule for the selected target.'
                : null
        }
    }, [
        analysis.globalSimpleConstraints,
        analysis.localConstraintsByFeature,
        dialogMode,
        editingLocalConstraint,
        effectiveConstraintSourceId,
        effectiveConstraintTargetId,
        effectiveInsertParent,
        insertKind
    ])

    const resolveDefaultParentForKind = React.useCallback((targetKind: ModelGraphDialogKind): string | null => {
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

    const syncConstraintDefaults = React.useCallback((parentSubmodelName: string | null) => {
        const parentCanon = parentSubmodelName ? canonicalizeUvrId(parentSubmodelName) : ''
        const nextSource = parentCanon && featureOptions.some(opt => opt.id === parentCanon)
            ? parentCanon
            : (featureOptions[0]?.id || '')
        const nextTarget = featureOptions.find(opt => opt.id !== nextSource)?.id || ''
        setInsertSourceFeatureId(nextSource)
        setInsertTargetFeatureId(nextTarget)
    }, [featureOptions])

    const handleOpenInsertForNode = React.useCallback((parentSubmodelName: string | null, parentKind: ModelGraphNodeKind) => {
        if (!canOpenInsertModal) {
            return
        }
        const isOptionAllowed = (opt: ModelGraphInsertNodeOption) => (
            isConstraintDialogKind(opt.kind) ? canInsertConstraint : canInsertHierarchyNode
        )
        let nextKind = insertKind
        const currentOption = MODEL_GRAPH_INSERT_NODE_OPTIONS.find(opt => opt.kind === nextKind)
        if (!currentOption || !isOptionAllowed(currentOption) || !canNodeHostInsertKind(parentKind, nextKind)) {
            const fallbackOption = MODEL_GRAPH_INSERT_NODE_OPTIONS.find(
                option => isOptionAllowed(option) && canNodeHostInsertKind(parentKind, option.kind)
            )
            if (!fallbackOption) {
                return
            }
            nextKind = fallbackOption.kind
            setInsertKind(nextKind)
        }
        setDialogMode('create')
        setEditingConstraintId(null)
        setEditingLocalConstraint(null)
        setEditingNodeSubmodelName(null)
        setEditingNodeKind(null)
        setEditingNodeIsDerived(false)
        setEditingNodeCanSwitchGroupLogic(false)
        setInsertPresence('mandatory')
        setInsertName('')
        setInsertParent(parentSubmodelName)
        syncConstraintDefaults(parentSubmodelName)
        setInsertFormula('')
        setInsertError(null)
        setIsInsertOpen(true)
    }, [canInsertConstraint, canInsertHierarchyNode, canOpenInsertModal, insertKind, syncConstraintDefaults])

    const handleOpenEditConstraint = React.useCallback((constraint: { constraintId: string; name: string; expression: string }) => {
        if (!canUpdateConstraint) {
            return
        }
        setDialogMode('edit')
        setEditingConstraintId(constraint.constraintId)
        setEditingLocalConstraint(null)
        setEditingNodeSubmodelName(null)
        setEditingNodeKind(null)
        setEditingNodeIsDerived(false)
        setEditingNodeCanSwitchGroupLogic(false)
        setInsertKind('constraint-formula')
        setInsertName(constraint.name)
        setInsertFormula(constraint.expression)
        setInsertParent(null)
        setInsertError(null)
        setIsInsertOpen(true)
    }, [canUpdateConstraint])

    const handleOpenEditLocalConstraint = React.useCallback((row: ModelGraphConstraintRowModel) => {
        if (!canUpdateConstraint) {
            return
        }
        const sourceId = canonicalizeUvrId(row.sourceFeatureId)
        const targetId = canonicalizeUvrId(row.targetFeatureId)
        setDialogMode('edit')
        setEditingConstraintId(null)
        setEditingLocalConstraint({
            type: row.type,
            sourceFeatureId: sourceId,
            targetFeatureId: targetId
        })
        setEditingNodeSubmodelName(null)
        setEditingNodeKind(null)
        setEditingNodeIsDerived(false)
        setEditingNodeCanSwitchGroupLogic(false)
        setInsertKind(row.type === 'EXCL' ? 'constraint-excludes' : 'constraint-requires')
        setInsertName('')
        setInsertFormula('')
        setInsertParent(null)
        setInsertSourceFeatureId(sourceId)
        setInsertTargetFeatureId(targetId)
        setInsertError(null)
        setIsInsertOpen(true)
    }, [canUpdateConstraint])

    const handleOpenEditNode = React.useCallback((node: EditableNodeConfig) => {
        if (!canUpdateNode) {
            return
        }
        setDialogMode('edit')
        setEditingConstraintId(null)
        setEditingLocalConstraint(null)
        setEditingNodeSubmodelName(node.submodelName)
        setEditingNodeKind(node.nodeKind)
        setEditingNodeIsDerived(Boolean(node.isDerivedFeature))
        setEditingNodeCanSwitchGroupLogic(Boolean(node.canSwitchGroupLogic))
        setInsertKind(node.dialogKind)
        setInsertPresence(node.presence ?? 'mandatory')
        setInsertName(node.name)
        setInsertFormula('')
        setInsertParent(null)
        setInsertError(null)
        setIsInsertOpen(true)
    }, [canUpdateNode])

    const handleSelectInsertKind = React.useCallback((nextKind: ModelGraphDialogKind) => {
        setInsertKind(nextKind)
        setInsertError(null)
        if (dialogMode === 'edit') {
            return
        }
        const nextParents = getCompatibleInsertParents(props.model, nextKind)
        const keepsCurrentParent = insertParent === null
            ? nextParents.some(option => option.submodelName === null)
            : nextParents.some(
                option => option.submodelName !== null && option.submodelName.toLowerCase() === insertParent.toLowerCase()
            )
        const resolvedParent = keepsCurrentParent ? insertParent : resolveDefaultParentForKind(nextKind)
        if (!keepsCurrentParent) {
            setInsertParent(resolvedParent)
        }
        if (nextKind === 'constraint-requires' || nextKind === 'constraint-excludes') {
            if (!insertSourceFeatureId || !featureOptions.some(opt => opt.id === insertSourceFeatureId)) {
                syncConstraintDefaults(resolvedParent)
            }
        }
    }, [
        dialogMode,
        featureOptions,
        insertParent,
        insertSourceFeatureId,
        props.model,
        resolveDefaultParentForKind,
        syncConstraintDefaults
    ])

    const handleCloseComposer = React.useCallback(() => {
        if (isInserting) {
            return
        }
        setIsInsertOpen(false)
        setDialogMode('create')
        setEditingConstraintId(null)
        setEditingLocalConstraint(null)
        setEditingNodeSubmodelName(null)
        setEditingNodeKind(null)
        setEditingNodeIsDerived(false)
        setEditingNodeCanSwitchGroupLogic(false)
        setInsertPresence('mandatory')
        setInsertName('')
        setInsertFormula('')
        setInsertError(null)
    }, [isInserting])

    const handleInsertSubmit = React.useCallback(async (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault()
        if (!canOpenInsertModal || isInserting) {
            return
        }

        if (insertKind === 'constraint-requires' || insertKind === 'constraint-excludes') {
            const isLocalEditSubmit = dialogMode === 'edit' && Boolean(editingLocalConstraint)
            if (isLocalEditSubmit) {
                if (!props.onUpdateConstraint || !canUpdateConstraint || !editingLocalConstraint) {
                    return
                }
            } else if (!props.onInsertConstraint || !canInsertConstraint) {
                return
            }
            const sourceId = canonicalizeUvrId(effectiveConstraintSourceId)
            const targetId = canonicalizeUvrId(effectiveConstraintTargetId)
            if (!sourceId || !targetId) {
                setInsertError('Select both source and target features.')
                return
            }
            if (sourceId === targetId) {
                setInsertError('Source and target features must be different.')
                return
            }
            if (constraintRuleStatus.duplicateError) {
                setInsertError(constraintRuleStatus.duplicateError)
                return
            }
            const type: UvrLocalConstraintType = insertKind === 'constraint-requires' ? 'REQ' : 'EXCL'

            const keysToExpand = new Set<string>([getNodeCollapseKey(props.model, '0')])
            if (isLocalEditSubmit) {
                for (const mPath of analysis.pathsByCanonicalUvrId.get(sourceId) || []) {
                    for (const key of analysis.collapseKeysByPath.get(mPath) || []) {
                        keysToExpand.add(key)
                    }
                    const subName = analysis.nodeMetaByPath.get(mPath)?.submodelName
                    if (subName) {
                        for (const key of analysis.collapseKeysBySubmodelName.get(subName.toLowerCase()) || []) {
                            keysToExpand.add(key)
                        }
                    }
                }
            } else if (effectiveInsertParent) {
                for (const key of analysis.collapseKeysBySubmodelName.get(effectiveInsertParent.toLowerCase()) || []) {
                    keysToExpand.add(key)
                }
            }
            setCollapseOverrides(prev => resolveExpandedOverrides(prev, keysToExpand))

            setIsInserting(true)
            setInsertError(null)
            try {
                if (isLocalEditSubmit && editingLocalConstraint && props.onUpdateConstraint) {
                    await props.onUpdateConstraint({
                        scope: 'local',
                        previousType: editingLocalConstraint.type,
                        previousSourceFeatureId: editingLocalConstraint.sourceFeatureId,
                        previousTargetFeatureId: editingLocalConstraint.targetFeatureId,
                        type,
                        sourceFeatureId: sourceId,
                        targetFeatureId: targetId
                    })
                } else if (props.onInsertConstraint) {
                    const scope: 'local' | 'global' = effectiveInsertParent !== null ? 'local' : 'global'
                    await props.onInsertConstraint({
                        scope,
                        type,
                        sourceFeatureId: sourceId,
                        targetFeatureId: targetId,
                        ...(scope === 'global' ? { name: `${sourceId}_${type.toLowerCase()}_${targetId}` } : {})
                    })
                }
                setDialogMode('create')
                setEditingConstraintId(null)
                setEditingLocalConstraint(null)
                setInsertName('')
                setInsertFormula('')
                setIsInsertOpen(false)
            } catch (err) {
                setInsertError(err instanceof Error ? err.message : (isLocalEditSubmit ? 'Could not update rule.' : 'Could not add rule.'))
            } finally {
                setIsInserting(false)
            }
            return
        }

        if (insertKind === 'constraint-formula') {
            const isEditSubmit = dialogMode === 'edit' && Boolean(editingConstraintId)
            if (isEditSubmit) {
                if (!props.onUpdateConstraint || !canUpdateConstraint || !editingConstraintId) {
                    return
                }
            } else if (!props.onInsertConstraint || !canInsertConstraint) {
                return
            }
            const trimmedName = insertName.trim()
            if (!trimmedName) {
                setInsertError('Enter a rule name.')
                insertNameInputRef.current?.focus()
                return
            }
            const targetIdLower = normalizeConstraintRuleId(trimmedName)
            const editingLower = isEditSubmit && editingConstraintId
                ? normalizeConstraintRuleId(editingConstraintId)
                : ''
            const hasDuplicateName = Boolean(
                targetIdLower && existingConstraintIds.some(id => {
                    const norm = normalizeConstraintRuleId(id)
                    return Boolean(norm) && norm !== editingLower && norm === targetIdLower
                })
            )
            if (hasDuplicateName) {
                setInsertError(`A rule named "${trimmedName}" already exists.`)
                insertNameInputRef.current?.focus()
                return
            }
            const trimmedFormula = insertFormula.trim()
            if (!trimmedFormula) {
                setInsertError('Enter a boolean formula.')
                return
            }
            const check = validateFormulaBuilder(trimmedFormula, {
                knownFeatureIds,
                labelOf: featureLabelById,
                ruleName: trimmedName,
                checkSemantics: true
            })
            if (!check.valid) {
                setInsertError(check.alertError?.message || check.firstError?.message || 'Invalid boolean expression.')
                return
            }
            const canonicalExpression = canonicalizeFormulaExpression(trimmedFormula)

            const keysToExpand = new Set<string>([getNodeCollapseKey(props.model, '0')])
            setCollapseOverrides(prev => resolveExpandedOverrides(prev, keysToExpand))

            setIsInserting(true)
            setInsertError(null)
            try {
                if (isEditSubmit && editingConstraintId && props.onUpdateConstraint) {
                    await props.onUpdateConstraint({
                        constraintId: editingConstraintId,
                        name: trimmedName,
                        expression: canonicalExpression || trimmedFormula
                    })
                } else if (props.onInsertConstraint) {
                    await props.onInsertConstraint({
                        scope: 'global',
                        type: 'REQ',
                        sourceFeatureId: '',
                        name: trimmedName,
                        expression: canonicalExpression || trimmedFormula
                    })
                }
                setDialogMode('create')
                setEditingConstraintId(null)
                setEditingLocalConstraint(null)
                setInsertName('')
                setInsertFormula('')
                setIsInsertOpen(false)
            } catch (err) {
                setInsertError(err instanceof Error ? err.message : (isEditSubmit ? 'Could not update rule.' : 'Could not add rule.'))
            } finally {
                setIsInserting(false)
            }
            return
        }

        if (dialogMode === 'edit' && editingNodeSubmodelName && editingNodeKind) {
            if (!props.onUpdateNode || !canUpdateNode) {
                return
            }
            const trimmedName = insertName.trim()
            if (!trimmedName) {
                setInsertError('Enter a node name.')
                insertNameInputRef.current?.focus()
                return
            }
            const isHierarchyKind = !isConstraintDialogKind(insertKind)
            const requestedKind = isHierarchyKind ? insertKind : undefined
            const includePresence = !editingNodeIsDerived && (
                requestedKind === 'feature-mandatory'
                || requestedKind === 'feature-optional'
                || requestedKind === 'group-xor'
                || requestedKind === 'group-or'
                || requestedKind === 'group-feature'
            )
            const resolvedPresence: Extract<UvrFeaturePresence, 'mandatory' | 'optional'> | undefined = includePresence
                ? (requestedKind === 'feature-optional'
                    ? 'optional'
                    : (requestedKind === 'feature-mandatory' ? 'mandatory' : insertPresence))
                : undefined

            setIsInserting(true)
            setInsertError(null)
            try {
                await props.onUpdateNode({
                    submodelName: editingNodeSubmodelName,
                    nodeKind: editingNodeKind,
                    name: trimmedName,
                    ...(requestedKind ? { kind: requestedKind } : {}),
                    ...(resolvedPresence ? { presence: resolvedPresence } : {})
                })
                setDialogMode('create')
                setEditingConstraintId(null)
                setEditingNodeSubmodelName(null)
                setEditingNodeKind(null)
                setEditingNodeIsDerived(false)
                setEditingNodeCanSwitchGroupLogic(false)
                setInsertPresence('mandatory')
                setInsertName('')
                setIsInsertOpen(false)
            } catch (err) {
                setInsertError(err instanceof Error ? err.message : 'Could not update node.')
            } finally {
                setIsInserting(false)
            }
            return
        }

        if (!props.onInsertNode || !canInsertHierarchyNode || isConstraintDialogKind(insertKind)) {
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
        setCollapseOverrides(prev => resolveExpandedOverrides(prev, keysToExpand))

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
        analysis.collapseKeysByPath,
        analysis.collapseKeysBySubmodelName,
        analysis.defaultCollapsedKeys,
        analysis.nodeMetaByPath,
        analysis.pathsByCanonicalUvrId,
        canInsertConstraint,
        canInsertHierarchyNode,
        canOpenInsertModal,
        canUpdateConstraint,
        canUpdateNode,
        constraintRuleStatus.duplicateError,
        dialogMode,
        editingConstraintId,
        editingLocalConstraint,
        editingNodeIsDerived,
        editingNodeKind,
        editingNodeSubmodelName,
        effectiveConstraintSourceId,
        effectiveConstraintTargetId,
        effectiveInsertParent,
        existingConstraintIds,
        featureLabelById,
        insertFormula,
        insertKind,
        insertName,
        insertPresence,
        isInserting,
        knownFeatureIds,
        props
    ])

    const handleMoveBricks = React.useCallback((partIds: string[], targetSubmodelName: string | null) => {
        props.onReparentParts?.(partIds, targetSubmodelName)
    }, [props.onReparentParts])

    const hasVariantSelection = Boolean(
        props.uvrVariantSelectionEnabled
        || props.onActivateFeatureSelection
        || props.onToggleFeatureSelection
    )
    const hasExplicitActiveFeatures = props.activeFeatureIds !== undefined
    const selectedFeatureSet = React.useMemo(
        () => new Set((props.selectedFeatureIds || []).map(id => canonicalizeUvrId(id)).filter(Boolean)),
        [props.selectedFeatureIds]
    )
    const activeFeatureSet = React.useMemo(
        () => new Set((props.activeFeatureIds || []).map(id => canonicalizeUvrId(id)).filter(Boolean)),
        [props.activeFeatureIds]
    )
    const showSaveCurrentVariant = Boolean(!props.readOnly && props.canSaveCurrentVariant && props.onSaveCurrentVariant)

    React.useEffect(() => {
        if (!showSaveCurrentVariant) {
            setIsSaveVariantOpen(false)
            setSaveVariantName('')
            setSaveVariantError(null)
            setIsSavingVariant(false)
        }
    }, [showSaveCurrentVariant])

    const handleSaveVariantSubmit = React.useCallback(async (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault()
        if (!props.onSaveCurrentVariant || isSavingVariant) {
            return
        }
        const trimmed = saveVariantName.trim()
        if (!trimmed) {
            setSaveVariantError('Enter a variant name.')
            return
        }
        setIsSavingVariant(true)
        setSaveVariantError(null)
        try {
            await props.onSaveCurrentVariant(trimmed)
            setSaveVariantName('')
            setIsSaveVariantOpen(false)
        } catch (err) {
            setSaveVariantError(err instanceof Error ? err.message : 'Could not save variant.')
        } finally {
            setIsSavingVariant(false)
        }
    }, [isSavingVariant, props, saveVariantName])

    const hasChildrenOnRoot = props.model.children.some(
        child => Boolean(child.name) && resolveUvrTierInfo(child, false).tier !== 'configuration'
    )

    const shared: SharedNodeProps = {
        highlighted: props.highlighted,
        marked: props.marked,
        selected: props.selected,
        selectedBrickIds,
        brickByPath: analysis.brickByPath,
        partDragMeta: props.partDragMeta,
        onPartDragStart: props.onPartDragStart,
        over: props.over,
        out: props.out,
        click: props.click,
        readOnly: Boolean(props.readOnly),
        defaultCollapsedPaths: analysis.defaultCollapsedPaths,
        collapseOverrides,
        onToggleCollapse: handleToggleCollapse,
        canReparent,
        canInsertHierarchyNode,
        canInsertConstraint,
        onOpenInsertForNode: handleOpenInsertForNode,
        onUpdateNode: props.onUpdateNode,
        onOpenEditNode: handleOpenEditNode,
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
        revealAnchorPath,
        revealAnchorRef,
        hasVariantSelection,
        hasExplicitActiveFeatures,
        selectedFeatureSet,
        activeFeatureSet,
        onToggleFeatureSelection: props.onToggleFeatureSelection,
        onActivateFeatureSelection: props.onActivateFeatureSelection,
        featureLabelById,
        constraintViolations: props.constraintViolations,
        onUpdateConstraint: props.onUpdateConstraint,
        onOpenEditConstraint: handleOpenEditConstraint,
        onOpenEditLocalConstraint: handleOpenEditLocalConstraint,
        onRemoveConstraint: props.onRemoveConstraint,
        onFocusFeature: props.onFocusFeature
    }

    return (
        <div className='widget model_graph'>
            {showSaveCurrentVariant && (
                <div className='model-graph-toolbar'>
                    {!isSaveVariantOpen ? (
                        <div className='model-graph-toolbar-actions'>
                            <button
                                type='button'
                                className='button fill green model-graph-save-variant-btn'
                                onClick={() => {
                                    setSaveVariantError(null)
                                    setIsSaveVariantOpen(true)
                                }}
                            >
                                <PlusIcon/>
                                <span>Save as Named Variant</span>
                            </button>
                        </div>
                    ) : (
                        <form className='model-graph-save-variant-form' onSubmit={handleSaveVariantSubmit}>
                            <input
                                type='text'
                                className='model-graph-save-variant-input'
                                aria-label='New named variant name'
                                placeholder='Variant name (e.g. Racing)'
                                value={saveVariantName}
                                disabled={isSavingVariant}
                                onChange={event => {
                                    setSaveVariantName(event.currentTarget.value)
                                    if (saveVariantError) {
                                        setSaveVariantError(null)
                                    }
                                }}
                            />
                            {saveVariantError && (
                                <div className='model-graph-save-variant-error' role='alert'>
                                    <ConflictIcon/>
                                    <span>{saveVariantError}</span>
                                </div>
                            )}
                            <div className='model-graph-save-variant-actions'>
                                <button
                                    type='submit'
                                    className='button fill green'
                                    disabled={isSavingVariant}
                                >
                                    {isSavingVariant ? 'Saving…' : 'Save Variant'}
                                </button>
                                <button
                                    type='button'
                                    className='button stroke gray'
                                    disabled={isSavingVariant}
                                    onClick={() => {
                                        setIsSaveVariantOpen(false)
                                        setSaveVariantName('')
                                        setSaveVariantError(null)
                                    }}
                                >
                                    Cancel
                                </button>
                            </div>
                        </form>
                    )}
                </div>
            )}

            {canInsertHierarchyNode && !hasChildrenOnRoot && (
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
                open={canOpenInsertModal && isInsertOpen}
                dialogMode={dialogMode}
                editingConstraintId={editingConstraintId}
                existingConstraintIds={existingConstraintIds}
                parentNodeKind={dialogMode === 'create' ? effectiveInsertParentKind : undefined}
                editingNodeIsDerived={editingNodeIsDerived}
                editingNodeCanSwitchGroupLogic={editingNodeCanSwitchGroupLogic}
                insertKind={insertKind}
                insertName={insertName}
                insertParent={effectiveInsertParent}
                insertPresence={insertPresence}
                compatibleParents={compatibleInsertParents}
                featureOptions={featureOptions}
                insertSourceFeatureId={effectiveConstraintSourceId}
                insertTargetFeatureId={effectiveConstraintTargetId}
                insertFormula={insertFormula}
                duplicateRuleError={constraintRuleStatus.duplicateError}
                ruleConflictWarning={constraintRuleStatus.conflictWarning}
                allowNodeInsert={canInsertHierarchyNode}
                allowConstraints={canInsertConstraint}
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
                onChangeParent={newParent => {
                    setInsertParent(newParent)
                    const nextParentKind: ModelGraphNodeKind = newParent
                        ? (analysis.nodeKindBySubmodelName.get(newParent.toLowerCase()) ?? 'root')
                        : 'root'
                    if (!canNodeHostInsertKind(nextParentKind, insertKind)) {
                        const fallbackOption = MODEL_GRAPH_INSERT_NODE_OPTIONS.find(option => {
                            const permitted = isConstraintDialogKind(option.kind)
                                ? canInsertConstraint
                                : canInsertHierarchyNode
                            return permitted && canNodeHostInsertKind(nextParentKind, option.kind)
                        })
                        if (fallbackOption) {
                            setInsertKind(fallbackOption.kind)
                        }
                    }
                    if (newParent) {
                        const canon = canonicalizeUvrId(newParent)
                        if (canon && featureOptions.some(opt => opt.id === canon)) {
                            setInsertSourceFeatureId(canon)
                            if (insertTargetFeatureId === canon) {
                                setInsertTargetFeatureId(featureOptions.find(opt => opt.id !== canon)?.id || '')
                            }
                        }
                    }
                    if (insertError) {
                        setInsertError(null)
                    }
                }}
                onChangePresence={nextPresence => {
                    setInsertPresence(nextPresence)
                    if (dialogMode === 'edit' && (insertKind === 'feature-mandatory' || insertKind === 'feature-optional')) {
                        setInsertKind(nextPresence === 'optional' ? 'feature-optional' : 'feature-mandatory')
                    }
                    if (insertError) {
                        setInsertError(null)
                    }
                }}
                onChangeSourceFeature={sourceId => {
                    setInsertSourceFeatureId(sourceId)
                    if (insertTargetFeatureId === sourceId) {
                        setInsertTargetFeatureId(featureOptions.find(opt => opt.id !== sourceId)?.id || '')
                    }
                    if (insertError) {
                        setInsertError(null)
                    }
                }}
                onChangeTargetFeature={targetId => {
                    setInsertTargetFeatureId(targetId)
                    if (insertError) {
                        setInsertError(null)
                    }
                }}
                onChangeFormula={formula => {
                    setInsertFormula(formula)
                    if (insertError) {
                        setInsertError(null)
                    }
                }}
                onSubmit={event => {
                    void handleInsertSubmit(event)
                }}
                onClose={handleCloseComposer}
            />
        </div>
    )
}
