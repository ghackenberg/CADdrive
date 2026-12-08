import { Matrix4 } from 'three'

import {
    canonicalizeUvrId,
    createLDrawMatrix4,
    CustomLDrawDocument,
    CustomLDrawModelPart,
    CustomLDrawSubmodel,
    matrix4ToLDrawOrientation,
    orientationToRowMajorMatrix3,
    parseUvrModel,
    parseUvrSubmodelName,
    UvrConstraintViolation,
    UvrFeatureNature,
    UvrFeatureNode,
    UvrFeaturePresence,
    UvrGroupLogic,
    UvrModel,
    UvrValidationResult,
    validateUvrSelection
} from 'productboard-ldraw'

import { humanizeUvrIdentifier } from './plainLabels'
import { activateUvrFeatureSelection, defaultFeatureSelection } from './uvrStudioHelpers'

export const BASIC_PARTS_OPTION_ID = '__basic_parts__'
export const BASIC_PARTS_OPTION_LABEL = 'Basic parts'

export type VariantSelectionMode = 'all' | 'collage' | 'features'

export interface VariantSelection {
    mode: VariantSelectionMode
    featureIds?: string[]
}

export type CompareSidePresence = 'both' | 'only-a' | 'only-b'
export type CompareOptionGroupKind = 'xor' | 'or' | 'optional' | 'mandatory'
export type OptionChangeStatus = 'changed' | 'only-a' | 'only-b' | 'same'
export type OptionChangeMap = Record<string, OptionChangeStatus>
export type UnreachableChangeReason = 'xor_conflict' | 'constraint_conflict' | 'unselected'

export interface CompareOptionNode {
    id: string
    label: string
    presence: CompareSidePresence
    featurePresence: UvrFeaturePresence
    nature: UvrFeatureNature
    groupLogic: UvrGroupLogic
    selectable: boolean
    parentIds: string[]
    children: CompareOptionNode[]
    subGroups: CompareOptionGroup[]
    isBasicParts?: boolean
}

export interface CompareOptionGroup {
    id: string
    label: string
    kind: CompareOptionGroupKind
    presence: CompareSidePresence
    featurePresence: UvrFeaturePresence
    options: CompareOptionNode[]
    isBasicParts?: boolean
}

export interface CompareOptionTree {
    groups: CompareOptionGroup[]
    featurePresenceById: Record<string, CompareSidePresence>
    allOptionIds: string[]
}

export interface UnreachableChange {
    featureId: string
    label: string
    status: Exclude<OptionChangeStatus, 'same'>
    presence: CompareSidePresence
    reason: UnreachableChangeReason
    conflictingFeatureIds: string[]
}

export type CompareUvrInput = UvrModel | CustomLDrawDocument | null | undefined

export function toCompareUvrModel(input: CompareUvrInput): UvrModel | null {
    if (!input) {
        return null
    }
    if ('isUvrModel' in input && 'features' in input && 'document' in input) {
        return input
    }
    return parseUvrModel(input)
}

export function normalizeCanonicalFeatureIds(ids: readonly string[] | undefined): string[] {
    if (!ids || ids.length === 0) {
        return []
    }
    const result: string[] = []
    const seen = new Set<string>()
    for (const rawId of ids) {
        const canonical = canonicalizeUvrId(rawId)
        if (canonical && !seen.has(canonical)) {
            seen.add(canonical)
            result.push(canonical)
        }
    }
    return result
}

export function makeVariantModelCacheKey(path: string, selection?: VariantSelection): string {
    if (!path) {
        return ''
    }
    if (!selection) {
        return path
    }
    if (selection.mode === 'all') {
        return `${path}#__all__`
    }
    if (selection.mode === 'collage') {
        return `${path}#__collage__`
    }
    const sortedFeatureIds = normalizeCanonicalFeatureIds(selection.featureIds).sort()
    return `${path}#${sortedFeatureIds.join(',')}`
}

export function resolveEffectiveVariantSelection(
    variantSelection?: VariantSelection,
    variantCollage?: boolean
): VariantSelection | undefined {
    if (variantSelection) {
        return variantSelection
    }
    if (variantCollage) {
        return { mode: 'collage' }
    }
    return undefined
}

function cleanScalar(value: number): number {
    if (!Number.isFinite(value) || Math.abs(value) < 1e-6) {
        return 0
    }
    return Number(value.toFixed(5))
}

function formatPartSignatureEntry(
    kind: 'leaf' | 'empty-sub' | 'feature-ref',
    name: string,
    color: string,
    matrix: Matrix4
): string {
    const pos = matrix.elements
    const ori = matrix4ToLDrawOrientation(matrix)
    const row3 = orientationToRowMajorMatrix3(ori).map(cleanScalar).join(',')
    const x = cleanScalar(pos[12] ?? 0)
    const y = cleanScalar(pos[13] ?? 0)
    const z = cleanScalar(pos[14] ?? 0)
    return `${kind}|${name.trim().toLowerCase()}|${color.trim().toLowerCase()}|${x},${y},${z}|${row3}`
}

function getSubmodelLookup(doc: CustomLDrawDocument): {
    submodelMap: Map<string, CustomLDrawSubmodel>
    featureSubmodelById: Map<string, CustomLDrawSubmodel>
} {
    const submodelMap = new Map<string, CustomLDrawSubmodel>()
    const featureSubmodelById = new Map<string, CustomLDrawSubmodel>()
    for (const sub of doc.submodels) {
        submodelMap.set(sub.name, sub)
        const parsed = parseUvrSubmodelName(sub.name)
        if (parsed.tier === 'feature' && !featureSubmodelById.has(parsed.id)) {
            featureSubmodelById.set(parsed.id, sub)
        }
    }
    return { submodelMap, featureSubmodelById }
}

function resolveTargetSubmodelName(
    part: CustomLDrawModelPart,
    submodelMap: Map<string, CustomLDrawSubmodel>
): string | undefined {
    if (part.submodel && submodelMap.has(part.submodel)) {
        return part.submodel
    }
    if (!part.name.toLowerCase().endsWith('.dat') && submodelMap.has(part.name)) {
        return part.name
    }
    return undefined
}

function collectFeatureOwnSignatures(
    featureId: string,
    uvr: UvrModel,
    submodelMap: Map<string, CustomLDrawSubmodel>,
    featureSubmodelById: Map<string, CustomLDrawSubmodel>
): string[] {
    const node = uvr.features[featureId]
    const featureSubmodel = (node ? submodelMap.get(node.submodelName) : undefined) ?? featureSubmodelById.get(featureId)
    if (!featureSubmodel) {
        return []
    }

    const entries: string[] = []

    const visitParts = (
        parts: readonly CustomLDrawModelPart[],
        parentMatrix: Matrix4,
        inheritedColor: string,
        stack: Set<string>,
        atFeatureRoot: boolean
    ) => {
        for (const part of parts) {
            const localMatrix = createLDrawMatrix4(part)
            const combinedMatrix = new Matrix4().multiplyMatrices(parentMatrix, localMatrix)
            const effectiveColor = part.color === '16' && inheritedColor !== '16' ? inheritedColor : part.color
            const targetSubName = resolveTargetSubmodelName(part, submodelMap)

            if (!targetSubName) {
                entries.push(formatPartSignatureEntry('leaf', part.name, effectiveColor, combinedMatrix))
                continue
            }

            const parsed = parseUvrSubmodelName(targetSubName)
            if (parsed.tier === 'configuration' || parsed.tier === 'constraint') {
                continue
            }
            if (parsed.tier === 'feature') {
                if (atFeatureRoot) {
                    entries.push(formatPartSignatureEntry('feature-ref', parsed.id, effectiveColor, combinedMatrix))
                }
                continue
            }

            const childSub = submodelMap.get(targetSubName)
            if (!childSub || stack.has(targetSubName)) {
                continue
            }
            if (childSub.parts.length === 0) {
                entries.push(formatPartSignatureEntry('empty-sub', parsed.id, effectiveColor, combinedMatrix))
                continue
            }
            stack.add(targetSubName)
            visitParts(childSub.parts, combinedMatrix, effectiveColor, stack, false)
            stack.delete(targetSubName)
        }
    }

    visitParts(featureSubmodel.parts, new Matrix4(), '16', new Set([featureSubmodel.name]), true)
    entries.sort()
    return entries
}

function computeRootPartsSignature(parts: readonly CustomLDrawModelPart[]): string[] {
    const identity = new Matrix4()
    const entries = parts.map(part => {
        const mat = new Matrix4().multiplyMatrices(identity, createLDrawMatrix4(part))
        return formatPartSignatureEntry('leaf', part.name, part.color, mat)
    })
    entries.sort()
    return entries
}

function arraysEqual(a: readonly string[], b: readonly string[]): boolean {
    if (a.length !== b.length) {
        return false
    }
    for (let i = 0; i < a.length; i++) {
        if (a[i] !== b[i]) {
            return false
        }
    }
    return true
}

function resolveFeaturePresence(
    inA: boolean,
    inB: boolean
): CompareSidePresence {
    if (inA && inB) {
        return 'both'
    }
    return inA ? 'only-a' : 'only-b'
}

function getMergedFeatureGraph(uvrA: UvrModel | null, uvrB: UvrModel | null): {
    orderedIds: string[]
    parentIdsById: Map<string, string[]>
    childIdsById: Map<string, string[]>
    nodeById: Map<string, { a?: UvrFeatureNode; b?: UvrFeatureNode }>
} {
    const orderedIds: string[] = []
    const seen = new Set<string>()
    const nodeById = new Map<string, { a?: UvrFeatureNode; b?: UvrFeatureNode }>()

    const registerModel = (uvr: UvrModel | null, side: 'a' | 'b') => {
        if (!uvr) {
            return
        }
        for (const [rawId, node] of Object.entries(uvr.features)) {
            const id = canonicalizeUvrId(rawId) || rawId
            if (!seen.has(id)) {
                seen.add(id)
                orderedIds.push(id)
            }
            const existing = nodeById.get(id) ?? {}
            existing[side] = node
            nodeById.set(id, existing)
        }
    }

    registerModel(uvrA, 'a')
    registerModel(uvrB, 'b')

    const parentIdsById = new Map<string, string[]>()
    const childIdsById = new Map<string, string[]>()

    for (const id of orderedIds) {
        const entry = nodeById.get(id)!
        const childSet: string[] = []
        const seenChild = new Set<string>()
        for (const src of [entry.a, entry.b]) {
            if (!src) {
                continue
            }
            for (const rawChild of src.childFeatureIds) {
                const childId = canonicalizeUvrId(rawChild)
                if (childId && childId !== id && nodeById.has(childId) && !seenChild.has(childId)) {
                    seenChild.add(childId)
                    childSet.push(childId)
                }
            }
        }
        childIdsById.set(id, childSet)

        const parentSet: string[] = []
        const seenParent = new Set<string>()
        for (const src of [entry.a, entry.b]) {
            if (!src) {
                continue
            }
            for (const rawParent of src.parentIds) {
                const parentId = canonicalizeUvrId(rawParent)
                if (parentId && parentId !== id && nodeById.has(parentId) && !seenParent.has(parentId)) {
                    seenParent.add(parentId)
                    parentSet.push(parentId)
                }
            }
        }
        parentIdsById.set(id, parentSet)
    }

    // Ensure symmetric parent <-> child links in the union graph
    for (const [parentId, childIds] of childIdsById.entries()) {
        for (const childId of childIds) {
            const parents = parentIdsById.get(childId)
            if (parents && !parents.includes(parentId)) {
                parents.push(parentId)
            }
        }
    }
    for (const [childId, parentIds] of parentIdsById.entries()) {
        for (const parentId of parentIds) {
            const children = childIdsById.get(parentId)
            if (children && !children.includes(childId)) {
                children.push(childId)
            }
        }
    }

    return { orderedIds, parentIdsById, childIdsById, nodeById }
}

function resolveGroupKind(node: UvrFeatureNode): CompareOptionGroupKind {
    if (node.groupLogic === 'xor') {
        return 'xor'
    }
    if (node.groupLogic === 'or') {
        return 'or'
    }
    if (node.presence === 'optional') {
        return 'optional'
    }
    return 'mandatory'
}

export function buildCompareOptionTree(
    inputA: CompareUvrInput,
    inputB?: CompareUvrInput
): CompareOptionTree {
    const uvrA = toCompareUvrModel(inputA)
    const uvrB = toCompareUvrModel(inputB)
    const { orderedIds, parentIdsById, childIdsById, nodeById } = getMergedFeatureGraph(uvrA, uvrB)

    const featurePresenceById: Record<string, CompareSidePresence> = {}
    for (const id of orderedIds) {
        const entry = nodeById.get(id)!
        featurePresenceById[id] = resolveFeaturePresence(Boolean(entry.a), Boolean(entry.b))
    }

    const getPrimaryNode = (id: string): UvrFeatureNode => {
        const entry = nodeById.get(id)!
        return entry.a ?? entry.b!
    }

    const resolveMergedNodeMeta = (id: string): {
        label: string
        presence: CompareSidePresence
        featurePresence: UvrFeaturePresence
        nature: UvrFeatureNature
        groupLogic: UvrGroupLogic
    } => {
        const entry = nodeById.get(id)!
        const primary = entry.a ?? entry.b!
        const secondary = entry.a && entry.b ? entry.b : undefined
        const groupLogic: UvrGroupLogic =
            primary.groupLogic !== 'none'
                ? primary.groupLogic
                : secondary?.groupLogic ?? 'none'
        const nature: UvrFeatureNature =
            primary.nature === 'abstract' || secondary?.nature === 'abstract'
                ? 'abstract'
                : 'concrete'
        const featurePresence: UvrFeaturePresence =
            primary.presence === 'optional' || secondary?.presence === 'optional'
                ? 'optional'
                : primary.presence
        const label = humanizeUvrIdentifier(primary.label || primary.submodelName || id) || primary.label || id
        return {
            label,
            presence: featurePresenceById[id],
            featurePresence,
            nature,
            groupLogic
        }
    }

    const allOptionIds: string[] = []
    const recordedOptionIds = new Set<string>()
    const recordOptionId = (id: string) => {
        if (!recordedOptionIds.has(id)) {
            recordedOptionIds.add(id)
            allOptionIds.push(id)
        }
    }

    const hasChoiceGroupParent = (id: string): boolean => {
        const parents = parentIdsById.get(id) ?? []
        return parents.some(pid => {
            const pMeta = resolveMergedNodeMeta(pid)
            return pMeta.nature === 'abstract' && (pMeta.groupLogic === 'xor' || pMeta.groupLogic === 'or')
        })
    }

    const isSelectableNode = (id: string): boolean => {
        const meta = resolveMergedNodeMeta(id)
        if (meta.nature === 'abstract') {
            if (meta.groupLogic === 'xor' || meta.groupLogic === 'or') {
                return hasChoiceGroupParent(id)
            }
            return meta.featurePresence === 'optional' || hasChoiceGroupParent(id)
        }
        if (meta.featurePresence === 'optional') {
            return true
        }
        return hasChoiceGroupParent(id)
    }

    const buildOptionNode = (id: string, branchStack: Set<string>): CompareOptionNode => {
        recordOptionId(id)
        const meta = resolveMergedNodeMeta(id)
        const nextStack = new Set(branchStack)
        nextStack.add(id)

        const childIds = (childIdsById.get(id) ?? []).filter(cid => !nextStack.has(cid))
        const children = childIds.map(cid => buildOptionNode(cid, nextStack))

        const subGroups: CompareOptionGroup[] = []
        if (children.length > 0) {
            const directChildren: CompareOptionNode[] = []
            for (const childNode of children) {
                if (childNode.nature === 'abstract' && !childNode.selectable && childNode.children.length > 0) {
                    subGroups.push({
                        id: childNode.id,
                        label: childNode.label,
                        kind: resolveGroupKind({
                            ...getPrimaryNode(childNode.id),
                            groupLogic: childNode.groupLogic,
                            presence: childNode.featurePresence
                        }),
                        presence: childNode.presence,
                        featurePresence: childNode.featurePresence,
                        options: childNode.children
                    })
                } else {
                    directChildren.push(childNode)
                }
            }
            if (directChildren.length > 0) {
                const hasOptional = directChildren.some(c => c.featurePresence === 'optional')
                subGroups.push({
                    id: `${id}__children`,
                    label: meta.label,
                    kind: meta.groupLogic === 'xor'
                        ? 'xor'
                        : meta.groupLogic === 'or'
                            ? 'or'
                            : hasOptional
                                ? 'optional'
                                : 'mandatory',
                    presence: meta.presence,
                    featurePresence: meta.featurePresence,
                    options: directChildren
                })
            }
        }

        return {
            id,
            label: meta.label,
            presence: meta.presence,
            featurePresence: meta.featurePresence,
            nature: meta.nature,
            groupLogic: meta.groupLogic,
            selectable: isSelectableNode(id),
            parentIds: [...(parentIdsById.get(id) ?? [])],
            children,
            subGroups
        }
    }

    const groups: CompareOptionGroup[] = []
    const placedAsRoot = new Set<string>()

    const addRootGroup = (rootId: string) => {
        if (placedAsRoot.has(rootId)) {
            return
        }
        placedAsRoot.add(rootId)
        const meta = resolveMergedNodeMeta(rootId)
        const rootNode = buildOptionNode(rootId, new Set<string>())
        const unwrapAbstractRoot = !rootNode.selectable && meta.nature === 'abstract' && rootNode.children.length > 0
        const groupKind: CompareOptionGroupKind =
            meta.groupLogic === 'xor'
                ? 'xor'
                : meta.groupLogic === 'or'
                    ? 'or'
                    : meta.featurePresence === 'optional'
                        ? 'optional'
                        : 'mandatory'
        groups.push({
            id: rootId,
            label: meta.label,
            kind: groupKind,
            presence: meta.presence,
            featurePresence: meta.featurePresence,
            options: unwrapAbstractRoot ? rootNode.children : [rootNode]
        })
    }

    const rootIds = orderedIds.filter(id => (parentIdsById.get(id)?.length ?? 0) === 0)
    for (const rootId of rootIds) {
        addRootGroup(rootId)
    }

    // Cycle fallback so disconnected cyclic nodes never vanish
    for (const id of orderedIds) {
        if (!recordedOptionIds.has(id)) {
            addRootGroup(id)
        }
    }

    const hasBasicA = (uvrA?.unassignedRootParts.length ?? 0) > 0
    const hasBasicB = (uvrB?.unassignedRootParts.length ?? 0) > 0
    if (hasBasicA || hasBasicB) {
        const basicPresence = resolveFeaturePresence(hasBasicA, hasBasicB)
        featurePresenceById[BASIC_PARTS_OPTION_ID] = basicPresence
        recordOptionId(BASIC_PARTS_OPTION_ID)
        const basicNode: CompareOptionNode = {
            id: BASIC_PARTS_OPTION_ID,
            label: BASIC_PARTS_OPTION_LABEL,
            presence: basicPresence,
            featurePresence: 'mandatory',
            nature: 'concrete',
            groupLogic: 'none',
            selectable: false,
            parentIds: [],
            children: [],
            subGroups: [],
            isBasicParts: true
        }
        groups.push({
            id: BASIC_PARTS_OPTION_ID,
            label: BASIC_PARTS_OPTION_LABEL,
            kind: 'mandatory',
            presence: basicPresence,
            featurePresence: 'mandatory',
            options: [basicNode],
            isBasicParts: true
        })
    }

    return {
        groups,
        featurePresenceById,
        allOptionIds
    }
}

export function computeOptionChangeMap(
    inputA: CompareUvrInput,
    inputB?: CompareUvrInput
): OptionChangeMap {
    const uvrA = toCompareUvrModel(inputA)
    const uvrB = toCompareUvrModel(inputB)

    const lookupA = uvrA ? getSubmodelLookup(uvrA.document) : null
    const lookupB = uvrB ? getSubmodelLookup(uvrB.document) : null

    const { orderedIds, childIdsById, nodeById } = getMergedFeatureGraph(uvrA, uvrB)
    const changeMap: OptionChangeMap = {}

    for (const id of orderedIds) {
        const entry = nodeById.get(id)!
        if (entry.a && !entry.b) {
            changeMap[id] = 'only-a'
            continue
        }
        if (!entry.a && entry.b) {
            changeMap[id] = 'only-b'
            continue
        }
        if (!uvrA || !uvrB || !lookupA || !lookupB) {
            changeMap[id] = 'same'
            continue
        }
        const sigA = collectFeatureOwnSignatures(id, uvrA, lookupA.submodelMap, lookupA.featureSubmodelById)
        const sigB = collectFeatureOwnSignatures(id, uvrB, lookupB.submodelMap, lookupB.featureSubmodelById)
        changeMap[id] = arraysEqual(sigA, sigB) ? 'same' : 'changed'
    }

    // Propagate descendant changes upward to abstract group nodes (e.g. Battery ● when Large changed)
    const hasChangedDescendant = (id: string, visited: Set<string>): boolean => {
        const children = childIdsById.get(id) ?? []
        for (const childId of children) {
            if (visited.has(childId)) {
                continue
            }
            if (changeMap[childId] && changeMap[childId] !== 'same') {
                return true
            }
            visited.add(childId)
            if (hasChangedDescendant(childId, visited)) {
                return true
            }
        }
        return false
    }

    for (const id of orderedIds) {
        const entry = nodeById.get(id)!
        const isAbstract = entry.a?.nature === 'abstract' || entry.b?.nature === 'abstract'
        if (isAbstract && changeMap[id] === 'same') {
            if (hasChangedDescendant(id, new Set([id]))) {
                changeMap[id] = 'changed'
            }
        }
    }

    const rootPartsA = uvrA?.unassignedRootParts ?? []
    const rootPartsB = uvrB?.unassignedRootParts ?? []
    if (rootPartsA.length > 0 || rootPartsB.length > 0) {
        if (rootPartsA.length > 0 && rootPartsB.length === 0) {
            changeMap[BASIC_PARTS_OPTION_ID] = 'only-a'
        } else if (rootPartsA.length === 0 && rootPartsB.length > 0) {
            changeMap[BASIC_PARTS_OPTION_ID] = 'only-b'
        } else {
            const sigA = computeRootPartsSignature(rootPartsA)
            const sigB = computeRootPartsSignature(rootPartsB)
            changeMap[BASIC_PARTS_OPTION_ID] = arraysEqual(sigA, sigB) ? 'same' : 'changed'
        }
    }

    return changeMap
}

export function buildUnionUvrModel(
    inputA: CompareUvrInput,
    inputB?: CompareUvrInput
): UvrModel {
    const uvrA = toCompareUvrModel(inputA)
    const uvrB = toCompareUvrModel(inputB)
    const { orderedIds, parentIdsById, childIdsById, nodeById } = getMergedFeatureGraph(uvrA, uvrB)

    const mergedFeatures: Record<string, UvrFeatureNode> = {}
    for (const id of orderedIds) {
        const entry = nodeById.get(id)!
        const primary = entry.a ?? entry.b!
        const secondary = entry.a && entry.b ? entry.b : undefined
        const localConstraints = [...primary.localConstraints]
        if (secondary) {
            for (const cst of secondary.localConstraints) {
                const exists = localConstraints.some(
                    existing =>
                        existing.type === cst.type &&
                        existing.targets.length === cst.targets.length &&
                        existing.targets.every((t, idx) => t === cst.targets[idx])
                )
                if (!exists) {
                    localConstraints.push(cst)
                }
            }
        }
        mergedFeatures[id] = {
            ...primary,
            id,
            groupLogic: primary.groupLogic !== 'none' ? primary.groupLogic : secondary?.groupLogic ?? 'none',
            nature: primary.nature === 'abstract' || secondary?.nature === 'abstract' ? 'abstract' : 'concrete',
            presence: primary.presence === 'optional' || secondary?.presence === 'optional' ? 'optional' : primary.presence,
            parentIds: [...(parentIdsById.get(id) ?? [])],
            childFeatureIds: [...(childIdsById.get(id) ?? [])],
            localConstraints
        }
    }

    const rootFeatureIds = orderedIds.filter(id => (parentIdsById.get(id)?.length ?? 0) === 0)
    const configurations = [...(uvrA?.configurations ?? [])]
    const seenCfgIds = new Set(configurations.map(cfg => cfg.id))
    for (const cfg of uvrB?.configurations ?? []) {
        if (!seenCfgIds.has(cfg.id)) {
            seenCfgIds.add(cfg.id)
            configurations.push(cfg)
        }
    }

    const globalConstraints = [...(uvrA?.globalConstraints ?? [])]
    const seenCstIds = new Set(globalConstraints.map(cst => cst.id))
    for (const cst of uvrB?.globalConstraints ?? []) {
        if (!seenCstIds.has(cst.id)) {
            seenCstIds.add(cst.id)
            globalConstraints.push(cst)
        }
    }

    const baseDoc = uvrA?.document ?? uvrB?.document ?? { version: 2 as const, parts: [], submodels: [] }

    return {
        isUvrModel: Boolean(uvrA?.isUvrModel || uvrB?.isUvrModel),
        is150Percent: Boolean(uvrA?.is150Percent || uvrB?.is150Percent),
        document: baseDoc,
        configurations,
        features: mergedFeatures,
        rootFeatureIds,
        globalConstraints,
        parts: { ...(uvrB?.parts ?? {}), ...(uvrA?.parts ?? {}) },
        unassignedRootParts: uvrA?.unassignedRootParts ?? uvrB?.unassignedRootParts ?? []
    }
}

function isUvrOrDocument(value: unknown): value is UvrModel | CustomLDrawDocument {
    if (!value || typeof value !== 'object') {
        return false
    }
    return ('isUvrModel' in value && 'features' in value) || ('version' in value && 'parts' in value)
}

function completeMandatoryActiveChoiceGroups(
    unionUvr: UvrModel,
    selectedFeatureIds: readonly string[],
    changeMap: OptionChangeMap
): string[] {
    let next = normalizeCanonicalFeatureIds(selectedFeatureIds)
    if (!unionUvr.isUvrModel) {
        return next
    }
    const maxIterations = Math.max(1, Object.keys(unionUvr.features).length)
    for (let step = 0; step < maxIterations; step++) {
        const validation = validateUvrSelection(unionUvr, next)
        const activeSet = new Set(Array.from(validation.activeFeatureIds, id => canonicalizeUvrId(id) || id))
        let added = false
        for (const node of Object.values(unionUvr.features)) {
            const nodeId = canonicalizeUvrId(node.id) || node.id
            if (
                !activeSet.has(nodeId)
                || node.nature !== 'abstract'
                || (node.groupLogic !== 'xor' && node.groupLogic !== 'or')
                || node.childFeatureIds.length === 0
            ) {
                continue
            }
            const hasActiveChild = node.childFeatureIds.some(cid => activeSet.has(canonicalizeUvrId(cid) || cid))
            if (hasActiveChild) {
                continue
            }
            const preferredChild =
                node.childFeatureIds.find(cid => {
                    const canon = canonicalizeUvrId(cid) || cid
                    return Boolean(changeMap[canon] && changeMap[canon] !== 'same')
                })
                ?? node.childFeatureIds[0]
            if (preferredChild) {
                next = normalizeCanonicalFeatureIds(activateUvrFeatureSelection(unionUvr, next, preferredChild))
                added = true
                break
            }
        }
        if (!added) {
            break
        }
    }
    return next
}

function resolveDefaultSelectionForCompare(
    uvrA: UvrModel | null,
    uvrB: UvrModel | null,
    unionUvr: UvrModel,
    changeMap: OptionChangeMap
): string[] {
    const seedSource = uvrA && uvrA.isUvrModel ? uvrA : uvrB && uvrB.isUvrModel ? uvrB : unionUvr
    const base = seedSource.configurations.length > 0
        ? normalizeCanonicalFeatureIds(defaultFeatureSelection(seedSource))
        : []
    return completeMandatoryActiveChoiceGroups(unionUvr, base, changeMap)
}

function getBranchAncestors(unionUvr: UvrModel, featureId: string): string[] {
    const ancestors: string[] = []
    const visited = new Set<string>()
    const queue = [canonicalizeUvrId(featureId)]
    while (queue.length > 0) {
        const current = queue.shift()
        if (!current || visited.has(current)) {
            continue
        }
        visited.add(current)
        ancestors.push(current)
        const node = unionUvr.features[current]
        if (node) {
            for (const pid of node.parentIds) {
                const canon = canonicalizeUvrId(pid)
                if (canon && !visited.has(canon)) {
                    queue.push(canon)
                }
            }
        }
    }
    return ancestors
}

function hasXorConflictWithActivatedChanges(
    unionUvr: UvrModel,
    candidateId: string,
    activatedChangedSet: ReadonlySet<string>
): boolean {
    if (activatedChangedSet.size === 0) {
        return false
    }
    const candidateChain = getBranchAncestors(unionUvr, candidateId)
    for (const nodeId of candidateChain) {
        const node = unionUvr.features[nodeId]
        if (!node) {
            continue
        }
        for (const pid of node.parentIds) {
            const parent = unionUvr.features[pid]
            if (!parent || parent.nature !== 'abstract' || parent.groupLogic !== 'xor') {
                continue
            }
            for (const activatedId of activatedChangedSet) {
                const activatedChain = getBranchAncestors(unionUvr, activatedId)
                if (!activatedChain.includes(pid)) {
                    continue
                }
                const activatedBranchUnderParent = parent.childFeatureIds.find(cid => activatedChain.includes(cid))
                if (activatedBranchUnderParent && activatedBranchUnderParent !== nodeId) {
                    return true
                }
            }
        }
    }
    return false
}

export function pickChangesFirstSelection(
    uvrA: CompareUvrInput,
    uvrBOrChangeMap?: CompareUvrInput | OptionChangeMap,
    maybeChangeMapOrUvrB?: OptionChangeMap | CompareUvrInput
): string[] {
    let uvrAObj: UvrModel | null
    let uvrBObj: UvrModel | null
    let changeMap: OptionChangeMap

    if (isUvrOrDocument(uvrBOrChangeMap)) {
        uvrAObj = toCompareUvrModel(uvrA)
        uvrBObj = toCompareUvrModel(uvrBOrChangeMap)
        changeMap = (maybeChangeMapOrUvrB && !isUvrOrDocument(maybeChangeMapOrUvrB))
            ? maybeChangeMapOrUvrB
            : computeOptionChangeMap(uvrAObj, uvrBObj)
    } else {
        uvrAObj = toCompareUvrModel(uvrA)
        uvrBObj = isUvrOrDocument(maybeChangeMapOrUvrB) ? toCompareUvrModel(maybeChangeMapOrUvrB) : null
        changeMap = uvrBOrChangeMap ?? computeOptionChangeMap(uvrAObj, uvrBObj)
    }

    const unionUvr = buildUnionUvrModel(uvrAObj, uvrBObj)
    if (!unionUvr.isUvrModel) {
        return []
    }

    let selection = resolveDefaultSelectionForCompare(uvrAObj, uvrBObj, unionUvr, changeMap)
    const changedConcreteIds = Object.entries(changeMap)
        .filter(([id, status]) => {
            if (id === BASIC_PARTS_OPTION_ID || status === 'same') {
                return false
            }
            const node = unionUvr.features[id]
            return Boolean(node && node.nature !== 'abstract')
        })
        .map(([id]) => id)

    if (changedConcreteIds.length === 0) {
        return selection
    }

    // Prefer keeping changed features that are already in the base default selection first
    const baseSet = new Set(selection)
    const orderedCandidates = [
        ...changedConcreteIds.filter(id => baseSet.has(id)),
        ...changedConcreteIds.filter(id => !baseSet.has(id))
    ]

    const activatedChanged = new Set<string>()
    for (const candidateId of orderedCandidates) {
        if (hasXorConflictWithActivatedChanges(unionUvr, candidateId, activatedChanged)) {
            continue
        }
        selection = activateUvrFeatureSelection(unionUvr, selection, candidateId)
        activatedChanged.add(candidateId)
    }

    return completeMandatoryActiveChoiceGroups(unionUvr, selection, changeMap)
}

function getCombinedActiveFeatureSet(
    uvrA: UvrModel | null,
    uvrB: UvrModel | null,
    selectedFeatureIds: readonly string[]
): Set<string> {
    const active = new Set<string>()
    const normalized = normalizeCanonicalFeatureIds(selectedFeatureIds)
    if (uvrA) {
        const resA = validateUvrSelection(uvrA, normalized)
        for (const fid of resA.activeFeatureIds) {
            active.add(canonicalizeUvrId(fid))
        }
    }
    if (uvrB) {
        const resB = validateUvrSelection(uvrB, normalized)
        for (const fid of resB.activeFeatureIds) {
            active.add(canonicalizeUvrId(fid))
        }
    }
    return active
}

function classifyUnreachableReason(
    unionUvr: UvrModel,
    featureId: string,
    activeFeatureSet: ReadonlySet<string>
): { reason: UnreachableChangeReason; conflictingFeatureIds: string[] } {
    const chain = getBranchAncestors(unionUvr, featureId)
    const xorConflicts: string[] = []

    for (const nodeId of chain) {
        const node = unionUvr.features[nodeId]
        if (!node) {
            continue
        }
        for (const pid of node.parentIds) {
            const parent = unionUvr.features[pid]
            if (!parent || parent.nature !== 'abstract' || parent.groupLogic !== 'xor') {
                continue
            }
            for (const sibId of parent.childFeatureIds) {
                if (sibId !== nodeId && activeFeatureSet.has(sibId) && !xorConflicts.includes(sibId)) {
                    xorConflicts.push(sibId)
                }
            }
        }
    }

    if (xorConflicts.length > 0) {
        return {
            reason: 'xor_conflict',
            conflictingFeatureIds: xorConflicts
        }
    }

    const exclConflicts: string[] = []
    const targetNode = unionUvr.features[featureId]
    if (targetNode) {
        for (const cst of targetNode.localConstraints) {
            if (cst.type === 'EXCL') {
                for (const target of cst.targets) {
                    if (activeFeatureSet.has(target) && !exclConflicts.includes(target)) {
                        exclConflicts.push(target)
                    }
                }
            }
        }
    }
    for (const activeId of activeFeatureSet) {
        const activeNode = unionUvr.features[activeId]
        if (!activeNode) {
            continue
        }
        for (const cst of activeNode.localConstraints) {
            if (cst.type === 'EXCL' && cst.targets.includes(featureId) && !exclConflicts.includes(activeId)) {
                exclConflicts.push(activeId)
            }
        }
    }

    if (exclConflicts.length > 0) {
        return {
            reason: 'constraint_conflict',
            conflictingFeatureIds: exclConflicts
        }
    }

    return {
        reason: 'unselected',
        conflictingFeatureIds: []
    }
}

export function listUnreachableChanges(
    uvrA: CompareUvrInput,
    uvrBOrChangeMap: CompareUvrInput | OptionChangeMap,
    changeMapOrSelected: OptionChangeMap | readonly string[],
    maybeSelected?: readonly string[]
): UnreachableChange[] {
    let uvrAObj: UvrModel | null
    let uvrBObj: UvrModel | null
    let changeMap: OptionChangeMap
    let selectedFeatureIds: readonly string[]

    if (isUvrOrDocument(uvrBOrChangeMap)) {
        uvrAObj = toCompareUvrModel(uvrA)
        uvrBObj = toCompareUvrModel(uvrBOrChangeMap)
        if (Array.isArray(changeMapOrSelected)) {
            changeMap = computeOptionChangeMap(uvrAObj, uvrBObj)
            selectedFeatureIds = changeMapOrSelected
        } else {
            changeMap = changeMapOrSelected as OptionChangeMap
            selectedFeatureIds = maybeSelected ?? []
        }
    } else {
        uvrAObj = toCompareUvrModel(uvrA)
        uvrBObj = null
        changeMap = uvrBOrChangeMap ?? {}
        selectedFeatureIds = Array.isArray(changeMapOrSelected) ? changeMapOrSelected : maybeSelected ?? []
    }

    const unionUvr = buildUnionUvrModel(uvrAObj, uvrBObj)
    const activeFeatureSet = getCombinedActiveFeatureSet(uvrAObj, uvrBObj, selectedFeatureIds)

    const unreachable: UnreachableChange[] = []
    for (const [rawId, status] of Object.entries(changeMap)) {
        const fid = canonicalizeUvrId(rawId) || rawId
        if (fid === BASIC_PARTS_OPTION_ID || status === 'same') {
            continue
        }
        const node = unionUvr.features[fid]
        if (!node || node.nature === 'abstract') {
            continue
        }
        if (activeFeatureSet.has(fid)) {
            continue
        }
        const inA = Boolean(uvrAObj?.features[fid])
        const inB = Boolean(uvrBObj?.features[fid])
        const presence: CompareSidePresence = uvrBObj
            ? resolveFeaturePresence(inA, inB)
            : status === 'only-a'
                ? 'only-a'
                : status === 'only-b'
                    ? 'only-b'
                    : 'both'
        const { reason, conflictingFeatureIds } = classifyUnreachableReason(unionUvr, fid, activeFeatureSet)
        unreachable.push({
            featureId: fid,
            label: humanizeUvrIdentifier(node.label || node.submodelName || fid) || node.label || fid,
            status,
            presence,
            reason,
            conflictingFeatureIds
        })
    }

    return unreachable
}

export function validateCompareSelection(
    uvrA: CompareUvrInput,
    uvrB: CompareUvrInput,
    selectedFeatureIds: readonly string[]
): {
    validationA: UvrValidationResult | null
    validationB: UvrValidationResult | null
    violations: UvrConstraintViolation[]
} {
    const modelA = toCompareUvrModel(uvrA)
    const modelB = toCompareUvrModel(uvrB)
    const normalized = normalizeCanonicalFeatureIds(selectedFeatureIds)

    const validationA = modelA && modelA.isUvrModel ? validateUvrSelection(modelA, normalized) : null
    const validationB = modelB && modelB.isUvrModel ? validateUvrSelection(modelB, normalized) : null

    const filterCrossSideUnknowns = (
        result: UvrValidationResult | null,
        otherModel: UvrModel | null
    ): UvrConstraintViolation[] => {
        if (!result) {
            return []
        }
        return result.violations.filter(v => {
            if (v.kind === 'unknown_feature' && otherModel) {
                const existsInOther = v.targetFeatureIds.every(fid => Boolean(otherModel.features[fid]))
                if (existsInOther) {
                    return false
                }
            }
            return true
        })
    }

    const combinedViolations: UvrConstraintViolation[] = []
    const seenMessages = new Set<string>()
    for (const v of [
        ...filterCrossSideUnknowns(validationA, modelB),
        ...filterCrossSideUnknowns(validationB, modelA)
    ]) {
        const key = `${v.kind}:${v.sourceFeatureId ?? ''}:${v.targetFeatureIds.join(',')}`
        if (!seenMessages.has(key)) {
            seenMessages.add(key)
            combinedViolations.push(v)
        }
    }

    return {
        validationA,
        validationB,
        violations: combinedViolations
    }
}

export function isCompareTreePending(
    requestedKey: string | undefined,
    loadedKey: string | null | undefined
): boolean {
    return requestedKey !== undefined && loadedKey !== undefined && loadedKey !== requestedKey
}
