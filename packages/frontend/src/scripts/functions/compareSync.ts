import {
    canonicalizeUvrId,
    classifyUvrConstraintExpression,
    findUvrConfiguration,
    UvrFeatureNode,
    UvrModel,
    validateUvrSelection
} from 'productboard-ldraw'

import { normalizeCanonicalFeatureIds } from './compareVariants'
import { humanizeUvrIdentifier } from './plainLabels'
import {
    activateUvrFeatureSelection,
    defaultFeatureSelection,
    sameFeatureSet,
    toggleUvrFeatureSelection
} from './uvrStudioHelpers'

export type CompareSide = 'a' | 'b'

export interface SideModels {
    uvrA: UvrModel | null
    uvrB: UvrModel | null
}

export type SyncNoticeKind = 'missing-option' | 'missing-choice' | 'missing-variant' | 'rule-blocked'

export interface SyncNotice {
    side: CompareSide
    kind: SyncNoticeKind
    featureLabel: string
    keptLabel?: string
}

export type SyncGapReason = 'only-in-a' | 'only-in-b' | 'rule-blocked' | 'different-choice'

export interface SyncGap {
    featureId: string
    label: string
    reason: SyncGapReason
}

export interface SyncResult {
    selA: string[]
    selB: string[]
    notice: SyncNotice | null
}

function getFeatureNode(uvr: UvrModel | null, rawId: string): UvrFeatureNode | undefined {
    if (!uvr || !rawId) {
        return undefined
    }
    const canon = canonicalizeUvrId(rawId)
    return (canon ? uvr.features[canon] : undefined) ?? uvr.features[rawId]
}

export function hasFeature(uvr: UvrModel | null, id: string): boolean {
    return Boolean(getFeatureNode(uvr, id))
}

export function otherSide(side: CompareSide): CompareSide {
    return side === 'a' ? 'b' : 'a'
}

function getFeatureLabel(uvr: UvrModel | null, rawId: string): string {
    const canon = canonicalizeUvrId(rawId) || rawId
    const node = getFeatureNode(uvr, canon)
    return humanizeUvrIdentifier(node?.label || node?.submodelName || canon) || node?.label || canon
}

function hasXorParent(uvr: UvrModel, featureId: string): boolean {
    const node = getFeatureNode(uvr, featureId)
    if (!node) {
        return false
    }
    return node.parentIds.some(pid => {
        const parent = getFeatureNode(uvr, pid)
        return Boolean(parent && parent.nature === 'abstract' && parent.groupLogic === 'xor')
    })
}

function hasSelectedDescendant(
    uvr: UvrModel,
    selectedIds: readonly string[],
    rootId: string
): boolean {
    const selectedSet = new Set(normalizeCanonicalFeatureIds(selectedIds))
    const canonRoot = canonicalizeUvrId(rootId) || rootId
    const visited = new Set<string>([canonRoot])
    const stack = [...(getFeatureNode(uvr, canonRoot)?.childFeatureIds ?? [])]
    while (stack.length > 0) {
        const rawChild = stack.pop()
        if (!rawChild) {
            continue
        }
        const childId = canonicalizeUvrId(rawChild)
        if (!childId || visited.has(childId)) {
            continue
        }
        visited.add(childId)
        if (selectedSet.has(childId)) {
            return true
        }
        const childNode = getFeatureNode(uvr, childId)
        if (childNode) {
            for (const nextId of childNode.childFeatureIds) {
                stack.push(nextId)
            }
        }
    }
    return false
}

function findKeptXorChoiceLabel(
    uvrSrc: UvrModel | null,
    uvrDst: UvrModel,
    missingFeatureId: string,
    dstSel: readonly string[]
): string | undefined {
    const srcNode = getFeatureNode(uvrSrc, missingFeatureId)
    if (!srcNode) {
        return undefined
    }
    const normDst = normalizeCanonicalFeatureIds(dstSel)
    const dstActive = new Set<string>([
        ...normDst,
        ...validateUvrSelection(uvrDst, normDst).activeFeatureIds.map(id => canonicalizeUvrId(id) || id)
    ])

    for (const rawPid of srcNode.parentIds) {
        const pid = canonicalizeUvrId(rawPid)
        if (!pid) {
            continue
        }
        const srcParent = getFeatureNode(uvrSrc, pid)
        const dstParent = getFeatureNode(uvrDst, pid)
        if (
            dstParent
            && dstParent.nature === 'abstract'
            && dstParent.groupLogic === 'xor'
            && (!srcParent || srcParent.groupLogic === 'xor')
        ) {
            for (const rawChildId of dstParent.childFeatureIds) {
                const childId = canonicalizeUvrId(rawChildId)
                if (childId && dstActive.has(childId)) {
                    return getFeatureLabel(uvrDst, childId)
                }
            }
        }
    }
    return undefined
}

function applyOnTarget(
    uvrDst: UvrModel,
    dstSel: readonly string[],
    op: (current: string[]) => string[]
): { sel: string[]; blocked: boolean } {
    const base = normalizeCanonicalFeatureIds(dstSel)
    const next = normalizeCanonicalFeatureIds(op(base))
    if (sameFeatureSet(next, base)) {
        return { sel: base, blocked: false }
    }
    const validation = validateUvrSelection(uvrDst, next)
    if (!validation.valid) {
        return { sel: base, blocked: true }
    }
    return { sel: next, blocked: false }
}

function makeMissingFeatureNotice(
    uvrSrc: UvrModel | null,
    uvrDst: UvrModel,
    dstSide: CompareSide,
    featureId: string,
    dstSel: readonly string[]
): SyncNotice {
    const featureLabel = getFeatureLabel(uvrSrc, featureId)
    const keptLabel = findKeptXorChoiceLabel(uvrSrc, uvrDst, featureId, dstSel)
    if (keptLabel) {
        return {
            side: dstSide,
            kind: 'missing-choice',
            featureLabel,
            keptLabel
        }
    }
    return {
        side: dstSide,
        kind: 'missing-option',
        featureLabel
    }
}

export function syncToggleFeature(
    models: SideModels,
    sel: { a: string[]; b: string[] },
    side: CompareSide,
    featureId: string,
    linked: boolean
): SyncResult {
    const canonId = canonicalizeUvrId(featureId) || featureId
    const uvrSrc = side === 'a' ? models.uvrA : models.uvrB
    const uvrDst = side === 'a' ? models.uvrB : models.uvrA
    const srcSel = normalizeCanonicalFeatureIds(side === 'a' ? sel.a : sel.b)
    const dstSel = normalizeCanonicalFeatureIds(side === 'a' ? sel.b : sel.a)

    const nextSrc = uvrSrc && uvrSrc.isUvrModel && hasFeature(uvrSrc, canonId)
        ? normalizeCanonicalFeatureIds(toggleUvrFeatureSelection(uvrSrc, srcSel, canonId))
        : srcSel

    let nextDst = dstSel
    let notice: SyncNotice | null = null

    if (linked && uvrDst && uvrDst.isUvrModel && canonId) {
        const dstSide = otherSide(side)
        if (!hasFeature(uvrDst, canonId)) {
            notice = makeMissingFeatureNotice(uvrSrc, uvrDst, dstSide, canonId, dstSel)
        } else {
            const wasActiveOnSrc = uvrSrc
                ? (srcSel.includes(canonId) || hasSelectedDescendant(uvrSrc, srcSel, canonId))
                : false
            const isActiveOnSrcAfter = uvrSrc
                ? (nextSrc.includes(canonId) || hasSelectedDescendant(uvrSrc, nextSrc, canonId))
                : true
            const shouldDeactivate = wasActiveOnSrc && !isActiveOnSrcAfter

            const applied = applyOnTarget(uvrDst, dstSel, current => {
                if (shouldDeactivate) {
                    const isActiveOnDst = current.includes(canonId) || hasSelectedDescendant(uvrDst, current, canonId)
                    return isActiveOnDst ? toggleUvrFeatureSelection(uvrDst, current, canonId) : current
                }
                return activateUvrFeatureSelection(uvrDst, current, canonId)
            })
            nextDst = applied.sel
            if (applied.blocked) {
                notice = {
                    side: dstSide,
                    kind: 'rule-blocked',
                    featureLabel: getFeatureLabel(uvrSrc ?? uvrDst, canonId)
                }
            }
        }
    }

    return {
        selA: side === 'a' ? nextSrc : nextDst,
        selB: side === 'a' ? nextDst : nextSrc,
        notice
    }
}

export function syncActivateFeatures(
    models: SideModels,
    sel: { a: string[]; b: string[] },
    side: CompareSide,
    featureIds: readonly string[],
    linked: boolean
): SyncResult {
    const ids = normalizeCanonicalFeatureIds(featureIds)
    const uvrSrc = side === 'a' ? models.uvrA : models.uvrB
    const uvrDst = side === 'a' ? models.uvrB : models.uvrA
    const srcSel = normalizeCanonicalFeatureIds(side === 'a' ? sel.a : sel.b)
    const dstSel = normalizeCanonicalFeatureIds(side === 'a' ? sel.b : sel.a)

    const srcTargets = uvrSrc ? ids.filter(id => hasFeature(uvrSrc, id)) : []
    const nextSrc = uvrSrc && uvrSrc.isUvrModel && srcTargets.length > 0
        ? normalizeCanonicalFeatureIds(activateUvrFeatureSelection(uvrSrc, srcSel, srcTargets))
        : srcSel

    let nextDst = dstSel
    let notice: SyncNotice | null = null

    if (linked && uvrDst && uvrDst.isUvrModel && ids.length > 0) {
        const dstSide = otherSide(side)
        const primaryTargetId = ids[ids.length - 1]
        if (!hasFeature(uvrDst, primaryTargetId)) {
            notice = makeMissingFeatureNotice(uvrSrc, uvrDst, dstSide, primaryTargetId, dstSel)
        } else {
            const dstTargets = ids.filter(id => hasFeature(uvrDst, id))
            const applied = applyOnTarget(
                uvrDst,
                dstSel,
                current => activateUvrFeatureSelection(uvrDst, current, dstTargets)
            )
            nextDst = applied.sel
            if (applied.blocked) {
                notice = {
                    side: dstSide,
                    kind: 'rule-blocked',
                    featureLabel: getFeatureLabel(uvrSrc ?? uvrDst, primaryTargetId)
                }
            }
        }
    }

    return {
        selA: side === 'a' ? nextSrc : nextDst,
        selB: side === 'a' ? nextDst : nextSrc,
        notice
    }
}

function collectUnitInTargets(
    uvr: UvrModel,
    startId: string,
    targetSet: ReadonlySet<string>,
    currentActiveSet: ReadonlySet<string>
): string[] {
    const unit: string[] = []
    const visited = new Set<string>()
    const queue = [startId]

    const enqueueTarget = (rawId: string) => {
        const id = canonicalizeUvrId(rawId)
        if (id && targetSet.has(id) && !visited.has(id)) {
            queue.push(id)
        }
    }

    const enqueueXorReplacementFor = (conflictingActiveId: string) => {
        if (!currentActiveSet.has(conflictingActiveId)) {
            return
        }
        const conflictNode = getFeatureNode(uvr, conflictingActiveId)
        if (!conflictNode) {
            return
        }
        for (const rawPid of conflictNode.parentIds) {
            const parent = getFeatureNode(uvr, rawPid)
            if (!parent || parent.nature !== 'abstract' || parent.groupLogic !== 'xor') {
                continue
            }
            for (const rawSibId of parent.childFeatureIds) {
                const sibId = canonicalizeUvrId(rawSibId)
                if (sibId && sibId !== conflictingActiveId && targetSet.has(sibId) && !visited.has(sibId)) {
                    queue.push(sibId)
                }
            }
        }
    }

    while (queue.length > 0) {
        const currentId = queue.shift()
        if (!currentId || visited.has(currentId)) {
            continue
        }
        visited.add(currentId)
        unit.push(currentId)

        const node = getFeatureNode(uvr, currentId)
        if (node) {
            for (const cst of node.localConstraints) {
                if (cst.type === 'REQ') {
                    for (const rawReq of cst.targets) {
                        enqueueTarget(rawReq)
                    }
                } else if (cst.type === 'EXCL') {
                    for (const rawExcl of cst.targets) {
                        const exclId = canonicalizeUvrId(rawExcl)
                        if (exclId) {
                            enqueueXorReplacementFor(exclId)
                        }
                    }
                }
            }
        }

        for (const activeId of currentActiveSet) {
            const activeNode = getFeatureNode(uvr, activeId)
            if (!activeNode) {
                continue
            }
            for (const cst of activeNode.localConstraints) {
                if (cst.type === 'EXCL' && cst.targets.some(raw => canonicalizeUvrId(raw) === currentId)) {
                    enqueueXorReplacementFor(activeId)
                }
            }
        }

        for (const gc of uvr.globalConstraints) {
            const simple = gc.expression ? classifyUvrConstraintExpression(gc.expression) : null
            if (!simple) {
                continue
            }
            const src = canonicalizeUvrId(simple.sourceId)
            const dst = canonicalizeUvrId(simple.targetId)
            if (simple.type === 'REQ' && src === currentId && dst) {
                enqueueTarget(dst)
            } else if (simple.type === 'EXCL') {
                if (src === currentId && dst) {
                    enqueueXorReplacementFor(dst)
                } else if (dst === currentId && src) {
                    enqueueXorReplacementFor(src)
                }
            }
        }
    }

    return unit
}

export function projectSelection(
    uvrSrc: UvrModel | null,
    uvrDst: UvrModel | null,
    selSrc: readonly string[],
    selDst: readonly string[]
): { sel: string[]; blocked: string[] } {
    const normSrc = normalizeCanonicalFeatureIds(selSrc)
    const normDst = normalizeCanonicalFeatureIds(selDst)

    if (!uvrDst || !uvrDst.isUvrModel) {
        return { sel: normDst, blocked: [] }
    }
    if (!uvrSrc || !uvrSrc.isUvrModel) {
        return { sel: normDst, blocked: [] }
    }

    const srcValidation = validateUvrSelection(uvrSrc, normSrc)
    const srcActiveSet = new Set<string>([
        ...normSrc,
        ...srcValidation.activeFeatureIds.map(id => canonicalizeUvrId(id) || id)
    ])

    const targets = normSrc.filter(id => hasFeature(uvrDst, id))
    const seedDst = normDst.length > 0
        ? normDst.filter(id => hasFeature(uvrDst, id))
        : normalizeCanonicalFeatureIds(defaultFeatureSelection(uvrDst))

    // Keep XOR choices and dst-only options; drop non-XOR optional features that exist in uvrSrc and are OFF there
    let base = seedDst.filter(id => {
        if (hasXorParent(uvrDst, id)) {
            return true
        }
        const node = getFeatureNode(uvrDst, id)
        if (!node || node.presence === 'mandatory') {
            return true
        }
        if (hasFeature(uvrSrc, id) && !srcActiveSet.has(id)) {
            return false
        }
        return true
    })

    if (!validateUvrSelection(uvrDst, base).valid) {
        if (normDst.length > 0 && validateUvrSelection(uvrDst, normDst).valid) {
            base = normDst
        } else {
            const defaults = normalizeCanonicalFeatureIds(defaultFeatureSelection(uvrDst))
            const mergedDefaults = normalizeCanonicalFeatureIds(activateUvrFeatureSelection(uvrDst, defaults, base))
            if (validateUvrSelection(uvrDst, mergedDefaults).valid) {
                base = mergedDefaults
            }
        }
    }

    if (targets.length === 0) {
        return { sel: base, blocked: [] }
    }

    const batchCandidate = normalizeCanonicalFeatureIds(
        activateUvrFeatureSelection(uvrDst, base, targets)
    )
    const batchValidation = validateUvrSelection(uvrDst, batchCandidate)
    if (batchValidation.valid) {
        return { sel: batchCandidate, blocked: [] }
    }

    const targetSet = new Set(targets)
    const orderedTargets = [
        ...targets.filter(id => hasXorParent(uvrDst, id) || getFeatureNode(uvrDst, id)?.presence === 'mandatory'),
        ...targets.filter(id => !hasXorParent(uvrDst, id) && getFeatureNode(uvrDst, id)?.presence !== 'mandatory')
    ]
    let current = base
    const blocked: string[] = []
    const blockedSet = new Set<string>()

    for (const targetId of orderedTargets) {
        const currentValidation = validateUvrSelection(uvrDst, current)
        const currentActiveSet = new Set<string>([
            ...current,
            ...currentValidation.activeFeatureIds.map(id => canonicalizeUvrId(id) || id)
        ])
        if (currentActiveSet.has(targetId)) {
            continue
        }

        const unit = collectUnitInTargets(uvrDst, targetId, targetSet, currentActiveSet)
        const unitCandidate = normalizeCanonicalFeatureIds(
            activateUvrFeatureSelection(uvrDst, current, unit)
        )
        const unitValidation = validateUvrSelection(uvrDst, unitCandidate)
        if (unitValidation.valid) {
            current = unitCandidate
        } else if (!blockedSet.has(targetId)) {
            blockedSet.add(targetId)
            blocked.push(targetId)
        }
    }

    return {
        sel: current,
        blocked
    }
}

export function syncSelectNamedVariant(
    models: SideModels,
    sel: { a: string[]; b: string[] },
    side: CompareSide,
    variantId: string,
    linked: boolean
): SyncResult {
    const uvrSrc = side === 'a' ? models.uvrA : models.uvrB
    const uvrDst = side === 'a' ? models.uvrB : models.uvrA
    const srcSel = normalizeCanonicalFeatureIds(side === 'a' ? sel.a : sel.b)
    const dstSel = normalizeCanonicalFeatureIds(side === 'a' ? sel.b : sel.a)

    const srcCfg = uvrSrc ? findUvrConfiguration(uvrSrc, variantId) : undefined
    if (!srcCfg) {
        return {
            selA: side === 'a' ? srcSel : dstSel,
            selB: side === 'a' ? dstSel : srcSel,
            notice: null
        }
    }

    const nextSrc = normalizeCanonicalFeatureIds(srcCfg.requiredFeatures)
    let nextDst = dstSel
    let notice: SyncNotice | null = null

    if (linked && uvrDst && uvrDst.isUvrModel) {
        const dstCfg = findUvrConfiguration(uvrDst, srcCfg.id) ?? findUvrConfiguration(uvrDst, variantId)
        if (dstCfg) {
            nextDst = normalizeCanonicalFeatureIds(dstCfg.requiredFeatures)
        } else {
            const projected = projectSelection(uvrSrc, uvrDst, nextSrc, dstSel)
            nextDst = projected.sel
            const variantLabel = humanizeUvrIdentifier(srcCfg.name)
                || srcCfg.name
                || humanizeUvrIdentifier(srcCfg.id)
                || variantId
            notice = {
                side: otherSide(side),
                kind: 'missing-variant',
                featureLabel: variantLabel
            }
        }
    }

    return {
        selA: side === 'a' ? nextSrc : nextDst,
        selB: side === 'a' ? nextDst : nextSrc,
        notice
    }
}

function isReportableGapFeature(node: UvrFeatureNode): boolean {
    return node.nature !== 'abstract' || node.childFeatureIds.length === 0
}

export function computeSyncGaps(
    models: SideModels,
    selA: readonly string[],
    selB: readonly string[]
): SyncGap[]
export function computeSyncGaps(
    uvrA: UvrModel | null,
    uvrB: UvrModel | null,
    selA: readonly string[],
    selB: readonly string[]
): SyncGap[]
export function computeSyncGaps(
    modelsOrUvrA: SideModels | UvrModel | null,
    selAOrUvrB: readonly string[] | UvrModel | null,
    selBOrSelA: readonly string[],
    maybeSelB?: readonly string[]
): SyncGap[] {
    let uvrA: UvrModel | null
    let uvrB: UvrModel | null
    let selA: readonly string[]
    let selB: readonly string[]

    if (Array.isArray(selAOrUvrB)) {
        const models = modelsOrUvrA as SideModels
        uvrA = models.uvrA
        uvrB = models.uvrB
        selA = selAOrUvrB
        selB = selBOrSelA
    } else {
        uvrA = modelsOrUvrA as UvrModel | null
        uvrB = selAOrUvrB as UvrModel | null
        selA = selBOrSelA
        selB = maybeSelB ?? []
    }

    if (!uvrA || !uvrA.isUvrModel || !uvrB || !uvrB.isUvrModel) {
        return []
    }

    const normA = normalizeCanonicalFeatureIds(selA)
    const normB = normalizeCanonicalFeatureIds(selB)
    const activeA = new Set(
        validateUvrSelection(uvrA, normA).activeFeatureIds.map(id => canonicalizeUvrId(id) || id)
    )
    const activeB = new Set(
        validateUvrSelection(uvrB, normB).activeFeatureIds.map(id => canonicalizeUvrId(id) || id)
    )

    const blockedOnB = new Set(projectSelection(uvrA, uvrB, normA, normB).blocked)
    const blockedOnA = new Set(projectSelection(uvrB, uvrA, normB, normA).blocked)

    const orderedIds: string[] = []
    const seenIds = new Set<string>()
    for (const rawId of [...Object.keys(uvrA.features), ...Object.keys(uvrB.features)]) {
        const id = canonicalizeUvrId(rawId) || rawId
        if (!seenIds.has(id)) {
            seenIds.add(id)
            orderedIds.push(id)
        }
    }

    const gaps: SyncGap[] = []
    for (const id of orderedIds) {
        const nodeA = getFeatureNode(uvrA, id)
        const nodeB = getFeatureNode(uvrB, id)
        const node = nodeA ?? nodeB
        if (!node || !isReportableGapFeature(node)) {
            continue
        }

        const inActiveA = activeA.has(id)
        const inActiveB = activeB.has(id)
        if (inActiveA === inActiveB) {
            continue
        }

        const label = getFeatureLabel(nodeA ? uvrA : uvrB, id)
        let reason: SyncGapReason
        if (inActiveA && !inActiveB) {
            if (!nodeB) {
                reason = 'only-in-a'
            } else if (blockedOnB.has(id)) {
                reason = 'rule-blocked'
            } else {
                reason = 'different-choice'
            }
        } else if (!nodeA) {
            reason = 'only-in-b'
        } else if (blockedOnA.has(id)) {
            reason = 'rule-blocked'
        } else {
            reason = 'different-choice'
        }

        gaps.push({
            featureId: id,
            label,
            reason
        })
    }

    return gaps
}

export function computeRelocatedFeatureIds(
    uvrA: UvrModel | null,
    uvrB: UvrModel | null
): Set<string> {
    const relocated = new Set<string>()
    if (!uvrA || !uvrA.isUvrModel || !uvrB || !uvrB.isUvrModel) {
        return relocated
    }

    for (const rawId of Object.keys(uvrA.features)) {
        const id = canonicalizeUvrId(rawId) || rawId
        const nodeA = getFeatureNode(uvrA, id)
        const nodeB = getFeatureNode(uvrB, id)
        if (!nodeA || !nodeB) {
            continue
        }
        const parentsA = normalizeCanonicalFeatureIds(nodeA.parentIds).sort()
        const parentsB = normalizeCanonicalFeatureIds(nodeB.parentIds).sort()
        if (parentsA.length !== parentsB.length || parentsA.some((pid, idx) => pid !== parentsB[idx])) {
            relocated.add(id)
        }
    }

    return relocated
}

export function formatSyncNotice(notice: SyncNotice, otherLabel: string): string {
    switch (notice.kind) {
        case 'missing-option':
            return `‘${notice.featureLabel}’ isn’t in ${otherLabel} — ${otherLabel} stays as is`
        case 'missing-choice':
            return notice.keptLabel
                ? `${otherLabel} has no ‘${notice.featureLabel}’ — keeps ‘${notice.keptLabel}’`
                : `${otherLabel} has no ‘${notice.featureLabel}’ — ${otherLabel} stays as is`
        case 'missing-variant':
            return `${otherLabel} has no saved variant ‘${notice.featureLabel}’ — showing the closest match`
        case 'rule-blocked':
            return `Couldn’t apply ‘${notice.featureLabel}’ in ${otherLabel} — a rule there prevents it`
    }
}
