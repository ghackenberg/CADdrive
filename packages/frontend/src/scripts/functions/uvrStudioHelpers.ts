import { Group, Object3D } from 'three'

import {
    canonicalizeUvrId,
    CustomLDrawDocument,
    CustomLDrawModelPart,
    CustomLDrawSubmodel,
    isEditableModelObject,
    parseUvrSubmodelName,
    UvrFeatureNode,
    UvrModel,
    validateUvrSelection
} from 'productboard-ldraw'

import { humanizeUvrIdentifier, PlainConstraintMessage } from './plainLabels'
import { FormulaFeatureOption } from './uvrFormulaBuilder'

export const IDENTITY_ORIENTATION_16: number[] = [
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    0, 0, 0, 1
]

export function sameFeatureSet(a: readonly string[], b: readonly string[]): boolean {
    const setA = new Set(a.map(id => canonicalizeUvrId(id)))
    const setB = new Set(b.map(id => canonicalizeUvrId(id)))
    if (setA.size !== setB.size) {
        return false
    }
    return Array.from(setA).every(id => setB.has(id))
}

function collectFeatureDescendantIds(uvrModel: UvrModel, rootId: string): Set<string> {
    const descendants = new Set<string>()
    const visited = new Set<string>([rootId])
    const stack = [...(uvrModel.features[rootId]?.childFeatureIds || [])]
    while (stack.length > 0) {
        const rawChildId = stack.pop()
        if (!rawChildId) {
            continue
        }
        const childId = canonicalizeUvrId(rawChildId)
        if (!childId || visited.has(childId)) {
            continue
        }
        visited.add(childId)
        descendants.add(childId)
        const childNode = uvrModel.features[childId]
        if (childNode) {
            for (const nextId of childNode.childFeatureIds) {
                stack.push(nextId)
            }
        }
    }
    return descendants
}

export function findMatchingUvrConfigurationId(
    uvrModel: UvrModel,
    selectedFeatureIds: readonly string[]
): string | null {
    const match = uvrModel.configurations.find(cfg => sameFeatureSet(cfg.requiredFeatures, selectedFeatureIds))
    return match ? match.id : null
}

function normalizeFeatureIds(ids: readonly string[]): string[] {
    const normalized: string[] = []
    const seen = new Set<string>()
    for (const id of ids) {
        const canon = canonicalizeUvrId(id)
        if (canon && !seen.has(canon)) {
            seen.add(canon)
            normalized.push(canon)
        }
    }
    return normalized
}

function getUvrFeatureNode(uvrModel: UvrModel, featureId: string): UvrFeatureNode | undefined {
    const canon = canonicalizeUvrId(featureId)
    return (canon ? uvrModel.features[canon] : undefined) ?? uvrModel.features[featureId]
}

function isSelectableChoiceNode(node: UvrFeatureNode, uvrModel: UvrModel): boolean {
    if (node.presence === 'optional') {
        return true
    }
    return node.parentIds.some(pid => {
        const parent = getUvrFeatureNode(uvrModel, pid)
        return Boolean(parent && parent.nature === 'abstract' && (parent.groupLogic === 'xor' || parent.groupLogic === 'or'))
    })
}

function hasAncestorInSet(
    uvrModel: UvrModel,
    startId: string,
    targetSet: ReadonlySet<string>
): boolean {
    const visited = new Set<string>()
    const stack = [canonicalizeUvrId(startId)]
    while (stack.length > 0) {
        const currentId = stack.pop()
        if (!currentId || visited.has(currentId)) {
            continue
        }
        visited.add(currentId)
        if (targetSet.has(currentId)) {
            return true
        }
        const node = getUvrFeatureNode(uvrModel, currentId)
        if (node) {
            for (const pid of node.parentIds) {
                const canonPid = canonicalizeUvrId(pid)
                if (canonPid && !visited.has(canonPid)) {
                    stack.push(canonPid)
                }
            }
        }
    }
    return false
}

/**
 * Idempotently activates one or more target features along with their full UVR choice chain
 * (outermost to innermost), clearing conflicting XOR siblings and their descendants.
 */
export function activateUvrFeatureSelection(
    uvrModel: UvrModel,
    selectedFeatureIds: readonly string[],
    targetFeatureIds: string | readonly string[]
): string[] {
    const normalizedSelected = normalizeFeatureIds(selectedFeatureIds)
    const rawTargets = typeof targetFeatureIds === 'string' ? [targetFeatureIds] : targetFeatureIds
    const normalizedTargets = normalizeFeatureIds(rawTargets)
    if (normalizedTargets.length === 0) {
        return normalizedSelected
    }

    const explicitTargetSet = new Set(normalizedTargets)
    const chainOuterToInner: string[] = []
    const seenInChain = new Set<string>()

    for (const targetId of normalizedTargets) {
        const branchInnerToOuter: string[] = []
        const visited = new Set<string>()
        let currentId = targetId
        while (currentId && !visited.has(currentId)) {
            const node = getUvrFeatureNode(uvrModel, currentId)
            if (!node) {
                break
            }
            const canonicalNodeId = canonicalizeUvrId(node.id) || currentId
            visited.add(currentId)
            visited.add(canonicalNodeId)
            branchInnerToOuter.push(canonicalNodeId)
            const preferredParentId = node.parentIds.length > 1
                ? node.parentIds.find(pid => hasAncestorInSet(uvrModel, pid, explicitTargetSet))
                : undefined
            const nextParentId = preferredParentId ?? node.parentIds[0]
            currentId = nextParentId ? canonicalizeUvrId(nextParentId) : ''
        }
        branchInnerToOuter.reverse()
        for (const fid of branchInnerToOuter) {
            if (!seenInChain.has(fid)) {
                seenInChain.add(fid)
                chainOuterToInner.push(fid)
            }
        }
    }

    if (chainOuterToInner.length === 0) {
        return normalizedSelected
    }

    let nextSelected = [...normalizedSelected]
    for (const fid of chainOuterToInner) {
        const node = getUvrFeatureNode(uvrModel, fid)
        if (!node) {
            continue
        }
        const nodeId = canonicalizeUvrId(node.id) || fid
        const xorParents = node.parentIds
            .map(pid => getUvrFeatureNode(uvrModel, pid))
            .filter((p): p is UvrFeatureNode => Boolean(p && p.nature === 'abstract' && p.groupLogic === 'xor'))

        if (xorParents.length > 0) {
            const toRemove = new Set<string>()
            for (const xorParent of xorParents) {
                for (const rawSiblingId of xorParent.childFeatureIds) {
                    const sibId = canonicalizeUvrId(rawSiblingId)
                    if (!sibId || sibId === nodeId) {
                        continue
                    }
                    toRemove.add(sibId)
                    for (const descId of collectFeatureDescendantIds(uvrModel, sibId)) {
                        toRemove.add(descId)
                    }
                }
            }
            if (toRemove.size > 0) {
                nextSelected = nextSelected.filter(id => !toRemove.has(id))
            }
        }

        if (isSelectableChoiceNode(node, uvrModel) && !nextSelected.includes(nodeId)) {
            nextSelected.push(nodeId)
        }
    }

    return nextSelected
}

export function toggleUvrFeatureSelection(
    uvrModel: UvrModel,
    selectedFeatureIds: readonly string[],
    featureId: string
): string[] {
    const normalizedSelected = normalizeFeatureIds(selectedFeatureIds)
    const seen = new Set(normalizedSelected)
    const targetId = canonicalizeUvrId(featureId)
    const node = getUvrFeatureNode(uvrModel, featureId)

    if (!node) {
        return normalizedSelected
    }

    const nodeId = canonicalizeUvrId(node.id) || targetId
    const hasXorParent = node.parentIds.some(pid => {
        const parent = getUvrFeatureNode(uvrModel, pid)
        return Boolean(parent && parent.nature === 'abstract' && parent.groupLogic === 'xor')
    })

    const descendantIds = collectFeatureDescendantIds(uvrModel, nodeId)
    const hasSelectedDescendant = Array.from(descendantIds).some(descId => seen.has(descId))
    const shouldDeselect = !hasXorParent && (seen.has(nodeId) || (node.presence === 'optional' && hasSelectedDescendant))

    if (!shouldDeselect) {
        return activateUvrFeatureSelection(uvrModel, normalizedSelected, nodeId)
    }

    const toRemove = new Set<string>([nodeId, ...descendantIds])
    let remaining = normalizedSelected.filter(id => !toRemove.has(id))
    let remainingSet = new Set(remaining)

    // Remove empty optional abstract or/xor ancestors so deactivating the last option avoids group_or/group_xor violations
    const queue = node.parentIds.map(pid => canonicalizeUvrId(pid)).filter(Boolean)
    const processed = new Set<string>()
    while (queue.length > 0) {
        const ancestorId = queue.shift()
        if (!ancestorId || processed.has(ancestorId)) {
            continue
        }
        processed.add(ancestorId)
        const ancestor = getUvrFeatureNode(uvrModel, ancestorId)
        if (!ancestor) {
            continue
        }
        const canonicalAncestorId = canonicalizeUvrId(ancestor.id) || ancestorId
        const isAbstractGroup = ancestor.nature === 'abstract' && (ancestor.groupLogic === 'or' || ancestor.groupLogic === 'xor')
        const isDirectXorChild = ancestor.parentIds.some(pid => {
            const p = getUvrFeatureNode(uvrModel, pid)
            return Boolean(p && p.nature === 'abstract' && p.groupLogic === 'xor')
        })
        const canCleanupAncestor = isAbstractGroup && (
            ancestor.presence === 'optional'
            || (ancestor.presence === 'derived' && !isDirectXorChild)
        )
        let removedAncestor = false
        if (canCleanupAncestor && remainingSet.has(canonicalAncestorId)) {
            const ancDescendants = collectFeatureDescendantIds(uvrModel, canonicalAncestorId)
            const hasSelectedAncDesc = remaining.some(id => ancDescendants.has(id))
            const hasMandatoryChild = ancestor.childFeatureIds.some(cid => getUvrFeatureNode(uvrModel, cid)?.presence === 'mandatory')
            if (!hasSelectedAncDesc && !hasMandatoryChild) {
                remaining = remaining.filter(id => id !== canonicalAncestorId)
                remainingSet = new Set(remaining)
                removedAncestor = true
            }
        }
        for (const nextPid of ancestor.parentIds) {
            const nextCanon = canonicalizeUvrId(nextPid)
            if (!nextCanon) {
                continue
            }
            if (removedAncestor) {
                processed.delete(nextCanon)
            }
            if (!processed.has(nextCanon)) {
                queue.push(nextCanon)
            }
        }
    }

    return remaining
}

export function defaultFeatureSelection(uvr: UvrModel): string[] {
    if (uvr.configurations.length > 0) {
        const validConfig = uvr.configurations.find(cfg => validateUvrSelection(uvr, cfg.id).valid)
        const initial = validConfig || uvr.configurations[0]
        return initial ? [...initial.requiredFeatures] : []
    }
    const chosen: string[] = []
    for (const node of Object.values(uvr.features)) {
        if (node.nature === 'abstract' && (node.groupLogic === 'xor' || node.groupLogic === 'or') && node.childFeatureIds.length > 0) {
            if (node.presence === 'mandatory') {
                const firstChild = node.childFeatureIds[0]
                if (firstChild) {
                    chosen.push(firstChild)
                }
            }
        }
    }
    return chosen
}

function cloneLDrawPart(part: CustomLDrawModelPart): CustomLDrawModelPart {
    return {
        ...part,
        position: { ...part.position },
        orientation: [...part.orientation]
    }
}

export function wrapDocumentAsVariantKit(doc: CustomLDrawDocument | null): CustomLDrawDocument {
    const baseDoc = doc || { version: 2 as const, rootName: 'model.ldr', parts: [], submodels: [] }
    const leafParts = baseDoc.parts.length > 0
        ? baseDoc.parts.map(cloneLDrawPart)
        : baseDoc.submodels.flatMap(sub => sub.parts.map(cloneLDrawPart))

    const splitIdx = Math.max(1, Math.ceil(leafParts.length * 0.65))
    const coreParts: CustomLDrawModelPart[] = leafParts.slice(0, splitIdx)
    const addonParts: CustomLDrawModelPart[] = leafParts.slice(splitIdx)

    const refPart = (id: string, subName: string): CustomLDrawModelPart => ({
        id,
        name: subName,
        color: '16',
        position: { x: 0, y: 0, z: 0 },
        orientation: [...IDENTITY_ORIENTATION_16],
        submodel: subName
    })

    const submodels: CustomLDrawSubmodel[] = [
        { name: 'ct_full_build (ft_mc_core_build + ft_oc_top_details).ldr', parts: [] },
        { name: 'ct_core_frame (ft_mc_core_build).ldr', parts: [] },
        { name: 'ft_mc_core_build.ldr', parts: [refPart('ref-pt-core', 'pt_core_build.ldr')] },
        { name: 'pt_core_build.ldr', parts: coreParts.length > 0 ? coreParts : [] }
    ]

    const rootParts: CustomLDrawModelPart[] = [
        refPart('ct-full', 'ct_full_build (ft_mc_core_build + ft_oc_top_details).ldr'),
        refPart('ct-core', 'ct_core_frame (ft_mc_core_build).ldr'),
        refPart('ft-core', 'ft_mc_core_build.ldr')
    ]

    if (addonParts.length > 0) {
        submodels.push(
            { name: 'ft_oc_top_details.ldr', parts: [refPart('ref-pt-addon', 'pt_top_details.ldr')] },
            { name: 'pt_top_details.ldr', parts: addonParts }
        )
        rootParts.push(refPart('ft-addon', 'ft_oc_top_details.ldr'))
    } else {
        submodels.splice(0, 2, { name: 'ct_standard_build (ft_mc_core_build).ldr', parts: [] })
        rootParts[0] = refPart('ct-standard', 'ct_standard_build (ft_mc_core_build).ldr')
        rootParts.splice(1, 1)
    }

    return {
        version: 2,
        rootName: baseDoc.rootName || 'variant-kit.ldr',
        parts: rootParts,
        submodels
    }
}

export function applyConstraintAutoFixSelection(
    prevSelected: string[],
    fix: PlainConstraintMessage,
    uvrModel?: UvrModel | null
): string[] {
    const xorGroupsAll = uvrModel
        ? Object.values(uvrModel.features).filter(f => f.nature === 'abstract' && f.groupLogic === 'xor')
        : []
    const toRemove = new Set(fix.deselectFeatureIds || [])
    const toAdd = fix.selectFeatureIds || []

    for (const addId of toAdd) {
        const parentXor = xorGroupsAll.find(g => g.childFeatureIds.includes(addId))
        if (parentXor) {
            for (const siblingId of parentXor.childFeatureIds) {
                if (siblingId !== addId) {
                    toRemove.add(siblingId)
                }
            }
        }
    }

    const next = prevSelected.filter(id => !toRemove.has(id))
    for (const addId of toAdd) {
        if (!next.includes(addId)) {
            next.push(addId)
        }
    }
    return next
}

export interface InsertTargetAnchor {
    kind: 'feature' | 'part-module'
    id: string
    submodelName?: string
    groupId?: string
    label?: string
}

export type DropInsertResolutionPriority = 'pin' | 'raycast' | 'variant' | 'root'

export interface ResolveDropInsertTargetInput {
    activeModel?: Group | null
    hoveredObject?: Object3D | null
    uvrModel?: UvrModel | null
    activeInsertTarget?: InsertTargetAnchor | null
    selectedFeatureIds?: string[]
    activeFeatureIds?: string[]
    previewConfigId?: string | null
    lastEditedFeatureId?: string | null
}

export interface DropInsertTargetResult {
    targetGroup?: Group
    parentId?: string
    submodelName?: string
    featureId?: string
    partModuleId?: string
    priority: DropInsertResolutionPriority
    needsAutoPartModuleForFeatureId?: string
    pinnedTargetHiddenFallback?: boolean
    label?: string
}

function getObjectSubmodelName(obj: Object3D): string {
    const sub = obj.userData?.['submodel']
    if (typeof sub === 'string' && sub.trim().length > 0) {
        return sub.trim()
    }
    return typeof obj.name === 'string' ? obj.name.trim() : ''
}

function isSubmodelGroup(obj: Object3D, activeModel?: Group | null): obj is Group {
    if (!(obj instanceof Group)) {
        return false
    }
    if (activeModel && obj === activeModel) {
        return false
    }
    if (obj.name === 'manipulator' || obj.name === 'box' || obj.userData?.['isTransientNewPart']) {
        return false
    }
    if (obj.userData?.['isSubmodel']) {
        return true
    }
    const subName = getObjectSubmodelName(obj)
    if (!subName || subName.toLowerCase().endsWith('.dat')) {
        return false
    }
    return Boolean(obj.userData?.['submodel'] || /^(?:ft|pt|ct)_/i.test(subName) || /\.(ldr|mpd)$/i.test(subName))
}

function isObjectVisibleChain(obj: Object3D, activeModel?: Group | null): boolean {
    let cur: Object3D | null = obj
    while (cur) {
        if (!cur.visible) {
            return false
        }
        if (activeModel && cur === activeModel) {
            break
        }
        cur = cur.parent
    }
    return true
}

function getGroupId(obj: Object3D | undefined, activeModel?: Group | null): string | undefined {
    if (!obj || (activeModel && obj === activeModel)) {
        return undefined
    }
    const rawId = obj.userData?.['id']
    return typeof rawId === 'string' && rawId.trim().length > 0 ? rawId.trim() : undefined
}

function collectSubmodelGroups(
    activeModel: Group | null | undefined,
    onlyVisible: boolean
): Group[] {
    if (!activeModel) {
        return []
    }
    const groups: Group[] = []
    const visit = (node: Object3D) => {
        if (onlyVisible && !node.visible) {
            return
        }
        if (node.userData?.['isTransientNewPart'] || node.name === 'manipulator' || node.name === 'box') {
            return
        }
        if (isSubmodelGroup(node, activeModel)) {
            groups.push(node)
        }
        for (const child of node.children) {
            visit(child)
        }
    }
    visit(activeModel)
    return groups
}

function findEnclosingFeatureId(group: Group, activeModel?: Group | null): string | undefined {
    let cur: Object3D | null = group.parent
    while (cur && (!activeModel || cur !== activeModel)) {
        if (isSubmodelGroup(cur, activeModel)) {
            const subName = getObjectSubmodelName(cur)
            const parsed = parseUvrSubmodelName(subName)
            if (parsed.tier === 'feature') {
                return parsed.id
            }
        }
        cur = cur.parent
    }
    return undefined
}

export function resolveDropInsertTarget(input: ResolveDropInsertTargetInput): DropInsertTargetResult {
    const activeModel = input.activeModel ?? null
    const uvrModel = input.uvrModel ?? null

    const hasExplicitActive = Boolean(input.activeFeatureIds && input.activeFeatureIds.length > 0)
    const hasPreviewSelection = Boolean(input.previewConfigId) || Boolean(input.selectedFeatureIds && input.selectedFeatureIds.length > 0)
    const hasActivePreview = hasExplicitActive || hasPreviewSelection

    const activeFeatureSet = new Set<string>()
    if (hasExplicitActive && input.activeFeatureIds) {
        for (const id of input.activeFeatureIds) {
            const canon = canonicalizeUvrId(id)
            if (canon) {
                activeFeatureSet.add(canon)
            }
        }
    } else if (uvrModel && uvrModel.isUvrModel && hasPreviewSelection) {
        const target = input.selectedFeatureIds && input.selectedFeatureIds.length > 0
            ? input.selectedFeatureIds
            : (input.previewConfigId || '')
        const validation = validateUvrSelection(uvrModel, target)
        for (const id of validation.activeFeatureIds) {
            activeFeatureSet.add(canonicalizeUvrId(id))
        }
    }

    const visibleGroups = collectSubmodelGroups(activeModel, true)
    const allGroups = collectSubmodelGroups(activeModel, false)

    const findVisiblePtForFeature = (featureId: string): Group | undefined => {
        const canonFt = canonicalizeUvrId(featureId)
        // Prefer a visible pt_* group nested directly under the feature's group
        const ftGroups = visibleGroups.filter(g => canonicalizeUvrId(getObjectSubmodelName(g)) === canonFt)
        for (const ftGroup of ftGroups) {
            const stack: Object3D[] = [...ftGroup.children]
            while (stack.length > 0) {
                const child = stack.shift()
                if (!child || !child.visible || child.userData?.['isTransientNewPart']) {
                    continue
                }
                if (isSubmodelGroup(child, activeModel)) {
                    const childSub = getObjectSubmodelName(child)
                    const parsed = parseUvrSubmodelName(childSub)
                    if (parsed.tier === 'part') {
                        return child
                    }
                    if (parsed.tier === 'feature') {
                        continue
                    }
                }
                stack.push(...child.children)
            }
        }
        // Fallback: look up module references declared on the feature node
        const featureNode = uvrModel?.features[canonFt]
        if (featureNode) {
            for (const ref of featureNode.partModuleRefs) {
                const match = visibleGroups.find(g => canonicalizeUvrId(getObjectSubmodelName(g)) === ref.moduleId)
                if (match) {
                    return match
                }
            }
        }
        return undefined
    }

    const findVisibleFtGroup = (featureId: string): Group | undefined => {
        const canonFt = canonicalizeUvrId(featureId)
        return visibleGroups.find(g => canonicalizeUvrId(getObjectSubmodelName(g)) === canonFt)
    }

    let pinnedTargetHiddenFallback = false

    // P1: Explicit pinned insert target
    if (input.activeInsertTarget) {
        const pin = input.activeInsertTarget
        if (pin.kind === 'part-module') {
            const ptId = canonicalizeUvrId(pin.submodelName || pin.id)
            const partMeta = uvrModel?.parts[ptId]
            const partActiveInPreview = !hasActivePreview
                || !partMeta
                || partMeta.usedByFeatures.length === 0
                || partMeta.usedByFeatures.some(fid => activeFeatureSet.has(fid))

            if (partActiveInPreview) {
                if (activeModel) {
                    const matchingVisible = visibleGroups.filter(
                        g => canonicalizeUvrId(getObjectSubmodelName(g)) === ptId
                    )
                    const chosen = pin.groupId
                        ? matchingVisible.find(g => getGroupId(g, activeModel) === pin.groupId)
                        : matchingVisible[0]
                    if (chosen) {
                        const subName = getObjectSubmodelName(chosen)
                        const enclosingFt = findEnclosingFeatureId(chosen, activeModel)
                        const ownerFt = enclosingFt
                            || partMeta?.usedByFeatures.find(fid => activeFeatureSet.has(fid))
                            || partMeta?.usedByFeatures[0]
                        return {
                            targetGroup: chosen,
                            parentId: getGroupId(chosen, activeModel),
                            submodelName: subName,
                            featureId: ownerFt,
                            partModuleId: ptId,
                            priority: 'pin',
                            label: pin.label || humanizeUvrIdentifier(ptId)
                        }
                    }
                } else {
                    const ownerFt = partMeta?.usedByFeatures.find(fid => activeFeatureSet.has(fid))
                        || partMeta?.usedByFeatures[0]
                    return {
                        targetGroup: undefined,
                        parentId: pin.groupId,
                        submodelName: partMeta?.submodelName || pin.submodelName || `${ptId}.ldr`,
                        featureId: ownerFt,
                        partModuleId: ptId,
                        priority: 'pin',
                        label: pin.label || humanizeUvrIdentifier(ptId)
                    }
                }
            }
            pinnedTargetHiddenFallback = true
        } else if (pin.kind === 'feature') {
            const rawFtId = canonicalizeUvrId(pin.submodelName || pin.id)
            const resolveConcretePin = (featureId: string, visited = new Set<string>()): string | null => {
                if (!featureId || visited.has(featureId)) {
                    return null
                }
                visited.add(featureId)
                const node = uvrModel?.features[featureId]
                if (!node) {
                    if (hasActivePreview && activeFeatureSet.size > 0 && !activeFeatureSet.has(featureId)) {
                        return null
                    }
                    return featureId
                }
                if (node.nature === 'concrete') {
                    if (hasActivePreview && !activeFeatureSet.has(featureId)) {
                        return null
                    }
                    return featureId
                }
                for (const childId of node.childFeatureIds) {
                    if (hasActivePreview ? activeFeatureSet.has(childId) : true) {
                        if (!hasActivePreview && activeModel) {
                            const visibleChild = findVisibleFtGroup(childId)
                            if (!visibleChild) {
                                continue
                            }
                        } else if (!hasActivePreview) {
                            continue
                        }
                        const resolved = resolveConcretePin(childId, visited)
                        if (resolved) {
                            return resolved
                        }
                    }
                }
                return null
            }

            const resolvedFtId = resolveConcretePin(rawFtId)
            if (resolvedFtId) {
                const featureNode = uvrModel?.features[resolvedFtId]
                const allMatchingFt = allGroups.filter(g => canonicalizeUvrId(getObjectSubmodelName(g)) === resolvedFtId)
                const visibleFt = findVisibleFtGroup(resolvedFtId)
                const explicitlyHiddenInScene = allMatchingFt.length > 0 && !visibleFt

                if (!explicitlyHiddenInScene) {
                    const visiblePt = findVisiblePtForFeature(resolvedFtId)
                    if (visiblePt) {
                        const subName = getObjectSubmodelName(visiblePt)
                        return {
                            targetGroup: visiblePt,
                            parentId: getGroupId(visiblePt, activeModel),
                            submodelName: subName,
                            featureId: resolvedFtId,
                            partModuleId: canonicalizeUvrId(subName),
                            priority: 'pin',
                            label: pin.label || featureNode?.label || humanizeUvrIdentifier(resolvedFtId)
                        }
                    }
                    const hasDeclaredParts = Boolean(featureNode && featureNode.partModuleRefs.length > 0)
                    if (!activeModel || visibleFt || !hasDeclaredParts) {
                        return {
                            targetGroup: visibleFt ?? activeModel ?? undefined,
                            parentId: getGroupId(visibleFt, activeModel),
                            submodelName: visibleFt
                                ? getObjectSubmodelName(visibleFt)
                                : (featureNode?.submodelName || pin.submodelName),
                            featureId: resolvedFtId,
                            needsAutoPartModuleForFeatureId: resolvedFtId,
                            priority: 'pin',
                            label: pin.label || featureNode?.label || humanizeUvrIdentifier(resolvedFtId)
                        }
                    }
                }
            }
            pinnedTargetHiddenFallback = true
        }
    }

    const withFallbackFlag = (result: DropInsertTargetResult): DropInsertTargetResult => (
        pinnedTargetHiddenFallback ? { ...result, pinnedTargetHiddenFallback: true } : result
    )

    // P2: Contextual raycast hit on visible hoveredObject
    if (input.hoveredObject && isObjectVisibleChain(input.hoveredObject, activeModel)) {
        let ptGroup: Group | undefined
        let ftGroup: Group | undefined
        let otherSubGroup: Group | undefined

        let cur: Object3D | null = input.hoveredObject
        while (cur && (!activeModel || cur !== activeModel)) {
            if (isSubmodelGroup(cur, activeModel)) {
                const subName = getObjectSubmodelName(cur)
                const parsed = parseUvrSubmodelName(subName)
                if (parsed.tier === 'part' && !ptGroup) {
                    ptGroup = cur
                } else if (parsed.tier === 'feature' && !ftGroup) {
                    ftGroup = cur
                } else if (parsed.tier === 'other' && !otherSubGroup) {
                    otherSubGroup = cur
                }
            }
            cur = cur.parent
        }

        if (ptGroup) {
            const subName = getObjectSubmodelName(ptGroup)
            const ptId = canonicalizeUvrId(subName)
            const ftId = ftGroup
                ? canonicalizeUvrId(getObjectSubmodelName(ftGroup))
                : uvrModel?.parts[ptId]?.usedByFeatures.find(fid => activeFeatureSet.has(fid))
                    || uvrModel?.parts[ptId]?.usedByFeatures[0]
            return withFallbackFlag({
                targetGroup: ptGroup,
                parentId: getGroupId(ptGroup, activeModel),
                submodelName: subName,
                featureId: ftId,
                partModuleId: ptId,
                priority: 'raycast',
                label: humanizeUvrIdentifier(ptId)
            })
        }

        if (ftGroup) {
            const subName = getObjectSubmodelName(ftGroup)
            const ftId = canonicalizeUvrId(subName)
            return withFallbackFlag({
                targetGroup: ftGroup,
                parentId: getGroupId(ftGroup, activeModel),
                submodelName: subName,
                featureId: ftId,
                priority: 'raycast',
                label: uvrModel?.features[ftId]?.label || humanizeUvrIdentifier(ftId)
            })
        }

        if (otherSubGroup) {
            const subName = getObjectSubmodelName(otherSubGroup)
            return withFallbackFlag({
                targetGroup: otherSubGroup,
                parentId: getGroupId(otherSubGroup, activeModel),
                submodelName: subName,
                priority: 'raycast',
                label: humanizeUvrIdentifier(subName)
            })
        }
    }

    // P3: Active variant preview derivation
    if (uvrModel && uvrModel.isUvrModel && hasActivePreview && activeFeatureSet.size > 0) {
        const tryFeatureCandidate = (featureId: string, allowAutoEmpty: boolean): DropInsertTargetResult | null => {
            const node = uvrModel.features[featureId]
            if (!node || node.nature !== 'concrete' || !activeFeatureSet.has(featureId)) {
                return null
            }
            const visiblePt = findVisiblePtForFeature(featureId)
            if (visiblePt) {
                const subName = getObjectSubmodelName(visiblePt)
                return withFallbackFlag({
                    targetGroup: visiblePt,
                    parentId: getGroupId(visiblePt, activeModel),
                    submodelName: subName,
                    featureId,
                    partModuleId: canonicalizeUvrId(subName),
                    priority: 'variant',
                    label: node.label
                })
            }
            if (!activeModel && node.partModuleRefs.length > 0) {
                const modId = node.partModuleRefs[0].moduleId
                const mod = uvrModel.parts[modId]
                return withFallbackFlag({
                    targetGroup: undefined,
                    parentId: undefined,
                    submodelName: mod?.submodelName || `${modId}.ldr`,
                    featureId,
                    partModuleId: modId,
                    priority: 'variant',
                    label: node.label
                })
            }
            if (allowAutoEmpty) {
                const visibleFt = findVisibleFtGroup(featureId)
                if (visibleFt || node.partModuleRefs.length === 0) {
                    return withFallbackFlag({
                        targetGroup: visibleFt ?? activeModel ?? undefined,
                        parentId: getGroupId(visibleFt, activeModel),
                        submodelName: visibleFt ? getObjectSubmodelName(visibleFt) : node.submodelName,
                        featureId,
                        needsAutoPartModuleForFeatureId: featureId,
                        priority: 'variant',
                        label: node.label
                    })
                }
            }
            return null
        }

        if (input.lastEditedFeatureId) {
            const canonLast = canonicalizeUvrId(input.lastEditedFeatureId)
            const lastMatch = tryFeatureCandidate(canonLast, true)
            if (lastMatch) {
                return lastMatch
            }
        }

        const activeConcrete = Object.values(uvrModel.features).filter(
            f => f.nature === 'concrete' && activeFeatureSet.has(f.id)
        )
        for (const node of activeConcrete) {
            if (node.presence !== 'mandatory') {
                const variantMatch = tryFeatureCandidate(node.id, false)
                if (variantMatch) {
                    return variantMatch
                }
            }
        }
        for (const node of activeConcrete) {
            if (node.presence === 'mandatory') {
                const coreMatch = tryFeatureCandidate(node.id, false)
                if (coreMatch) {
                    return coreMatch
                }
            }
        }
    }

    // P4: Root fallback
    return withFallbackFlag({
        targetGroup: activeModel ?? undefined,
        parentId: undefined,
        submodelName: undefined,
        priority: 'root'
    })
}

export function applyUvrVisibilityFilter(
    activeModel: Group,
    activeSubmodels: Set<string> | null,
    options?: { dryRun?: boolean }
): boolean {
    let changed = false
    const setVisible = (node: Object3D, nextVisible: boolean) => {
        if (node.visible !== nextVisible) {
            changed = true
            if (!options?.dryRun) {
                node.visible = nextVisible
            }
        }
    }

    const visit = (node: Object3D, parentVisible: boolean) => {
        for (const child of node.children) {
            if (!isEditableModelObject(child)) {
                continue
            }
            if (child.userData?.['isSubmodel']) {
                const subName = String(child.userData['submodel'] || child.name || '')
                if (activeSubmodels === null) {
                    setVisible(child, true)
                    visit(child, true)
                } else {
                    const isVisible = parentVisible && activeSubmodels.has(subName)
                    setVisible(child, isVisible)
                    visit(child, isVisible)
                }
            } else {
                setVisible(child, parentVisible)
            }
        }
    }

    visit(activeModel, true)
    return changed
}

export function buildUvrFeatureOptions(
    uvrModel: UvrModel | null | undefined
): FormulaFeatureOption[] | undefined {
    if (!uvrModel || !uvrModel.isUvrModel) {
        return undefined
    }
    return Object.values(uvrModel.features).map(feat => {
        const parentId = feat.parentIds[0]
        const parentFeat = parentId ? uvrModel.features[parentId] : undefined
        const groupLabel = parentFeat
            ? humanizeUvrIdentifier(parentFeat.label || parentFeat.id)
            : undefined
        return {
            id: feat.id,
            label: humanizeUvrIdentifier(feat.label || feat.id),
            ...(groupLabel ? { groupLabel } : {})
        }
    })
}

export function buildUvrNamedVariantOptions(
    uvrModel: UvrModel | null | undefined
): Array<{ id: string; name: string }> | undefined {
    if (!uvrModel || !uvrModel.isUvrModel) {
        return undefined
    }
    return uvrModel.configurations.map(cfg => ({
        id: cfg.id,
        name: humanizeUvrIdentifier(cfg.name)
    }))
}

export function resolveUvrFeaturesAlongPath(
    root: Group | null | undefined,
    objectPath: string
): string[] {
    if (!root || !objectPath) {
        return []
    }
    const segments = objectPath.split('-').filter(Boolean)
    if (segments.length === 0 || segments[0] !== '0') {
        return []
    }
    const featureIds: string[] = []
    const seen = new Set<string>()
    let current: Object3D = root
    for (let i = 1; i < segments.length; i++) {
        const idx = Number(segments[i])
        if (!Number.isInteger(idx) || idx < 0 || idx >= current.children.length) {
            break
        }
        current = current.children[idx]
        if (current.userData?.['isSubmodel']) {
            const subName = String(current.userData['submodel'] || current.name || '')
            const parsed = parseUvrSubmodelName(subName)
            if (parsed.tier === 'feature') {
                const canonId = canonicalizeUvrId(parsed.id) || parsed.id
                if (canonId && !seen.has(canonId)) {
                    seen.add(canonId)
                    featureIds.push(canonId)
                }
            }
        }
    }
    return featureIds
}
