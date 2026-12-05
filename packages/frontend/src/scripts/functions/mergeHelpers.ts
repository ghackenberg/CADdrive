import { VersionRead } from 'productboard-common'
import {
    applyOperationsToCustomDocument,
    CustomLDrawDocument,
    findVersionForOperation,
    formatSemVer,
    MergePlan,
    MergeStep,
    parseUvrModel,
    UvrFeatureNode,
    validateUvrSelection,
    validateVersionsForMerge,
    VersionLike
} from 'productboard-ldraw'

import {
    buildPartNameIndex,
    collectScenePartNameIndex,
    formatLDrawColorLabel,
    formatVersionSemVerLabel,
    PlainOperationSummary,
    resolveOperationDeltaDetail,
    resolveOperationPartNames,
    resolveOperationPlainSummary
} from './operationSummary'
import {
    humanizeUvrIdentifier,
    humanizeUvrViolation
} from './plainLabels'

export {
    buildPartNameIndex,
    collectScenePartNameIndex,
    formatLDrawColorLabel,
    formatVersionSemVerLabel,
    PlainOperationSummary,
    resolveOperationDeltaDetail,
    resolveOperationPartNames,
    resolveOperationPlainSummary
}

export function isVersionMergeable(
    version: Pick<VersionRead, 'modelType' | 'deltaType'> | null | undefined
): boolean {
    return Boolean(version && version.modelType === 'ldraw-model' && version.deltaType === 'ldraw-delta')
}

export function pickMergeSourceVersion<
    T extends Pick<VersionRead, 'versionId' | 'modelType' | 'deltaType' | 'deleted'>
>(
    activeVersion: T | null | undefined,
    orderedVersions: readonly T[]
): T | undefined {
    if (activeVersion && !activeVersion.deleted && isVersionMergeable(activeVersion)) {
        return activeVersion
    }
    return orderedVersions.find(version => !version.deleted && isVersionMergeable(version))
}

export function getMergeableTargetCandidates<
    T extends Pick<VersionRead, 'versionId' | 'modelType' | 'deltaType' | 'deleted'>
>(
    sourceVersion: Pick<VersionRead, 'versionId'> | null | undefined,
    orderedVersions: readonly T[]
): T[] {
    if (!sourceVersion) {
        return []
    }
    return orderedVersions.filter(
        version => !version.deleted && isVersionMergeable(version) && version.versionId !== sourceVersion.versionId
    )
}

export function pickDefaultMergeTarget<
    T extends Pick<VersionRead, 'versionId' | 'baseVersionIds'>
>(
    sourceVersion: Pick<VersionRead, 'versionId' | 'baseVersionIds'> | null | undefined,
    candidates: readonly T[]
): T | undefined {
    if (!sourceVersion || candidates.length === 0) {
        return undefined
    }
    const candidateById = new Map(candidates.map(candidate => [candidate.versionId, candidate]))
    for (const baseId of sourceVersion.baseVersionIds || []) {
        const basePartner = candidateById.get(baseId)
        if (basePartner) {
            return basePartner
        }
    }
    const childPartner = candidates.find(candidate =>
        (candidate.baseVersionIds || []).includes(sourceVersion.versionId)
    )
    return childPartner ?? candidates[0]
}

export interface MergeUrlSelectionResult<T extends VersionRead = VersionRead> {
    valid: boolean
    isLoading: boolean
    versionIds: string[]
    selectedVersions: T[]
    reason?: string
    singleSourceCandidate?: T
}

export function resolveMergeUrlSelection<T extends VersionRead = VersionRead>(
    versionIdParam: string | undefined,
    versions: readonly T[] | null | undefined
): MergeUrlSelectionResult<T> {
    if (!versions) {
        return {
            valid: false,
            isLoading: true,
            versionIds: [],
            selectedVersions: [],
            reason: undefined
        }
    }

    const visibleVersions = versions.filter(version => !version.deleted)
    const mergeableVisibleVersions = visibleVersions.filter(version => isVersionMergeable(version))
    const rawIds = (versionIdParam || '')
        .split('+')
        .map(part => part.trim())
        .filter(Boolean)

    const uniqueIds: string[] = []
    const seenIds = new Set<string>()
    for (const id of rawIds) {
        if (!seenIds.has(id)) {
            seenIds.add(id)
            uniqueIds.push(id)
        }
    }
    const hasDuplicateIds = uniqueIds.length !== rawIds.length

    if (rawIds.length === 0) {
        return {
            valid: false,
            isLoading: false,
            versionIds: [],
            selectedVersions: [],
            reason: 'Select two brick models created with the 3D editor to combine them.'
        }
    }

    const visibleById = new Map(visibleVersions.map(version => [version.versionId, version]))
    const selectedVersions = uniqueIds
        .map(id => visibleById.get(id))
        .filter((version): version is T => Boolean(version))

    if (selectedVersions.length !== uniqueIds.length) {
        return {
            valid: false,
            isLoading: false,
            versionIds: uniqueIds,
            selectedVersions,
            reason: 'One or more selected models could not be found in this product.'
        }
    }

    const singleCandidate = (
        selectedVersions.length === 1 &&
        isVersionMergeable(selectedVersions[0]) &&
        mergeableVisibleVersions.length >= 2
    )
        ? selectedVersions[0]
        : undefined

    if (hasDuplicateIds) {
        return {
            valid: false,
            isLoading: false,
            versionIds: uniqueIds,
            selectedVersions,
            reason: 'Select two different brick models to combine.',
            singleSourceCandidate: singleCandidate
        }
    }

    if (selectedVersions.length === 1 && !isVersionMergeable(selectedVersions[0])) {
        const nonMergeable = selectedVersions[0]
        return {
            valid: false,
            isLoading: false,
            versionIds: uniqueIds,
            selectedVersions,
            reason: `Only versions created with the 3D editor (ldraw-delta) can be merged. Incompatible: ${formatSemVer(nonMergeable)} (${nonMergeable.modelType || 'unknown'})`
        }
    }

    const validation = validateVersionsForMerge(selectedVersions)
    if (!validation.valid) {
        const reason = selectedVersions.length === 1
            ? (singleCandidate
                ? 'Choose a target brick model created with the 3D editor to combine with this model.'
                : 'Create at least two brick models with the 3D editor to combine them.')
            : (validation.reason || 'Select two brick models created with the 3D editor to combine them.')

        return {
            valid: false,
            isLoading: false,
            versionIds: uniqueIds,
            selectedVersions,
            reason,
            singleSourceCandidate: singleCandidate
        }
    }

    return {
        valid: true,
        isLoading: false,
        versionIds: uniqueIds,
        selectedVersions
    }
}

export interface MergeSaveGateState {
    allowed: boolean
    totalConflicts: number
    reviewedConflicts: number
    openConflicts: number
    statusLabel: string
}

export function getMergeSaveGateState(
    conflictIds: readonly string[],
    reviewedConflictIds: readonly string[]
): MergeSaveGateState {
    const uniqueConflictIds = Array.from(new Set(conflictIds.filter(Boolean)))
    const reviewedSet = new Set(reviewedConflictIds.filter(Boolean))
    const totalConflicts = uniqueConflictIds.length
    const reviewedConflicts = uniqueConflictIds.filter(id => reviewedSet.has(id)).length
    const openConflicts = Math.max(0, totalConflicts - reviewedConflicts)
    const allowed = openConflicts === 0

    let statusLabel = 'Ready to save'
    if (totalConflicts > 0 && openConflicts > 0) {
        statusLabel = `${openConflicts}/${totalConflicts} open — decide all conflicts to unlock Save`
    } else if (totalConflicts > 0) {
        statusLabel = `All ${totalConflicts} conflict${totalConflicts === 1 ? '' : 's'} reviewed`
    }

    return {
        allowed,
        totalConflicts,
        reviewedConflicts,
        openConflicts,
        statusLabel
    }
}

export function canConfirmMergeSave(
    conflictIds: readonly string[],
    reviewedConflictIds: readonly string[]
): boolean {
    return getMergeSaveGateState(conflictIds, reviewedConflictIds).allowed
}

export interface MergeStepOrderState {
    operationId: string
    disabled: boolean
}

export interface MergeDecisionSnapshot {
    steps: MergeStepOrderState[]
    reviewedConflictIds: string[]
    focusedConflictId?: string
    inspectedOpId?: string
    label?: string
}

export interface MergeDecisionHistory {
    past: MergeDecisionSnapshot[]
    present: MergeDecisionSnapshot
    future: MergeDecisionSnapshot[]
}

function areMergeSnapshotsEqual(a: MergeDecisionSnapshot, b: MergeDecisionSnapshot): boolean {
    if (a.steps.length !== b.steps.length) {
        return false
    }
    if (a.reviewedConflictIds.length !== b.reviewedConflictIds.length) {
        return false
    }
    for (let i = 0; i < a.steps.length; i++) {
        if (
            a.steps[i].operationId !== b.steps[i].operationId ||
            a.steps[i].disabled !== b.steps[i].disabled
        ) {
            return false
        }
    }
    const revB = new Set(b.reviewedConflictIds)
    return a.reviewedConflictIds.every(id => revB.has(id))
}

export function captureMergeDecisionSnapshot(
    plan: MergePlan,
    reviewedConflictIds: readonly string[],
    extras?: { focusedConflictId?: string; inspectedOpId?: string; label?: string }
): MergeDecisionSnapshot {
    return {
        steps: plan.steps.map(step => ({
            operationId: step.operation.operationId,
            disabled: step.disabled
        })),
        reviewedConflictIds: Array.from(new Set(reviewedConflictIds)),
        focusedConflictId: extras?.focusedConflictId,
        inspectedOpId: extras?.inspectedOpId,
        label: extras?.label
    }
}

export function applyMergeDecisionSnapshot(
    plan: MergePlan,
    snapshot: MergeDecisionSnapshot
): MergePlan {
    const stepById = new Map<string, MergeStep>()
    for (const step of plan.steps) {
        stepById.set(step.operation.operationId, step)
    }

    const usedIds = new Set<string>()
    const nextSteps: MergeStep[] = []

    for (const entry of snapshot.steps) {
        const existing = stepById.get(entry.operationId)
        if (!existing || usedIds.has(entry.operationId)) {
            continue
        }
        usedIds.add(entry.operationId)
        nextSteps.push({
            ...existing,
            disabled: existing.isBase ? false : entry.disabled
        })
    }

    for (const step of plan.steps) {
        if (!usedIds.has(step.operation.operationId)) {
            nextSteps.push(step)
        }
    }

    return {
        ...plan,
        steps: nextSteps
    }
}

export function createMergeDecisionHistory(initial: MergeDecisionSnapshot): MergeDecisionHistory {
    return {
        past: [],
        present: initial,
        future: []
    }
}

export function pushMergeSnapshot(
    history: MergeDecisionHistory,
    next: MergeDecisionSnapshot,
    maxHistory = 40
): MergeDecisionHistory {
    if (areMergeSnapshotsEqual(history.present, next)) {
        return history
    }
    return {
        past: [...history.past, history.present].slice(-maxHistory),
        present: next,
        future: []
    }
}

export function undoMergeSnapshot(
    history: MergeDecisionHistory
): { history: MergeDecisionHistory; snapshot: MergeDecisionSnapshot } | null {
    if (history.past.length === 0) {
        return null
    }
    const previous = history.past[history.past.length - 1]
    return {
        snapshot: previous,
        history: {
            past: history.past.slice(0, -1),
            present: previous,
            future: [history.present, ...history.future]
        }
    }
}

export function redoMergeSnapshot(
    history: MergeDecisionHistory
): { history: MergeDecisionHistory; snapshot: MergeDecisionSnapshot } | null {
    if (history.future.length === 0) {
        return null
    }
    const [next, ...restFuture] = history.future
    return {
        snapshot: next,
        history: {
            past: [...history.past, history.present],
            present: next,
            future: restFuture
        }
    }
}

export function canUndoMerge(history: MergeDecisionHistory | null | undefined): boolean {
    return Boolean(history && history.past.length > 0)
}

export function canRedoMerge(history: MergeDecisionHistory | null | undefined): boolean {
    return Boolean(history && history.future.length > 0)
}

export interface MergeUvrVariantStatus {
    configId: string
    label: string
    valid: boolean
    issues: string[]
}

export interface MergeUvrStatus {
    isUvrModel: boolean
    totalVariants: number
    validVariants: number
    allValid: boolean
    badgeLabel: string
    variants: MergeUvrVariantStatus[]
}

export function mergeUvrMetadataIntoDocument(
    liveDocument: CustomLDrawDocument,
    referenceDocs: readonly (CustomLDrawDocument | null | undefined)[]
): CustomLDrawDocument {
    const nextDoc: CustomLDrawDocument = {
        version: 2,
        ...(liveDocument.rootName ? { rootName: liveDocument.rootName } : {}),
        parts: liveDocument.parts.map(p => ({ ...p, position: { ...p.position }, orientation: [...p.orientation] })),
        submodels: liveDocument.submodels.map(s => ({
            name: s.name,
            ...(s.comments ? { comments: [...s.comments] } : {}),
            parts: s.parts.map(p => ({ ...p, position: { ...p.position }, orientation: [...p.orientation] }))
        }))
    }

    const existingSubNames = new Set(nextDoc.submodels.map(s => s.name))
    const existingRootSubRefs = new Set(nextDoc.parts.map(p => p.submodel || p.name))

    for (const ref of referenceDocs) {
        if (!ref) {
            continue
        }
        for (const sub of ref.submodels) {
            const lower = sub.name.toLowerCase()
            const isMetaSubmodel = lower.startsWith('ct_') || lower.startsWith('ft_cst_')
            if (isMetaSubmodel && !existingSubNames.has(sub.name)) {
                nextDoc.submodels.push({
                    name: sub.name,
                    ...(sub.comments ? { comments: [...sub.comments] } : {}),
                    parts: sub.parts.map(p => ({ ...p, position: { ...p.position }, orientation: [...p.orientation] }))
                })
                existingSubNames.add(sub.name)
            }
        }
        for (const part of ref.parts) {
            const refName = (part.submodel || part.name || '').toLowerCase()
            if ((refName.startsWith('ct_') || refName.startsWith('ft_cst_')) && !existingRootSubRefs.has(part.submodel || part.name)) {
                nextDoc.parts.push({ ...part, position: { ...part.position }, orientation: [...part.orientation] })
                existingRootSubRefs.add(part.submodel || part.name)
            }
        }
    }

    return nextDoc
}

export function evaluateMergeUvrStatus(document: CustomLDrawDocument | null | undefined): MergeUvrStatus {
    if (!document) {
        return {
            isUvrModel: false,
            totalVariants: 0,
            validVariants: 0,
            allValid: true,
            badgeLabel: 'Standard Build (No Variants)',
            variants: []
        }
    }

    const uvr = parseUvrModel(document)
    if (!uvr.isUvrModel) {
        return {
            isUvrModel: false,
            totalVariants: 0,
            validVariants: 0,
            allValid: true,
            badgeLabel: 'Standard Build (No Variants)',
            variants: []
        }
    }

    const featureMap = new Map<string, UvrFeatureNode>(Object.entries(uvr.features))

    if (uvr.configurations.length === 0) {
        const fallbackCheck = validateUvrSelection(uvr, uvr.rootFeatureIds)
        const issues = fallbackCheck.violations.map(v => humanizeUvrViolation(v, featureMap).headline)
        return {
            isUvrModel: true,
            totalVariants: 1,
            validVariants: fallbackCheck.valid ? 1 : 0,
            allValid: fallbackCheck.valid,
            badgeLabel: fallbackCheck.valid
                ? 'Variants Check: 1 / 1 valid ✓'
                : 'Variants Check: 0 / 1 valid',
            variants: [{
                configId: 'default',
                label: 'Base Variant Structure',
                valid: fallbackCheck.valid,
                issues
            }]
        }
    }

    const variants: MergeUvrVariantStatus[] = uvr.configurations.map(cfg => {
        const result = validateUvrSelection(uvr, cfg.id)
        return {
            configId: cfg.id,
            label: humanizeUvrIdentifier(cfg.name || cfg.id),
            valid: result.valid,
            issues: result.violations.map(v => humanizeUvrViolation(v, featureMap).headline)
        }
    })

    const totalVariants = variants.length
    const validVariants = variants.filter(v => v.valid).length
    const allValid = validVariants === totalVariants

    return {
        isUvrModel: true,
        totalVariants,
        validVariants,
        allValid,
        badgeLabel: allValid
            ? `Variants Check: ${validVariants} / ${totalVariants} valid ✓`
            : `Variants Check: ${validVariants} / ${totalVariants} valid`,
        variants
    }
}

export function evaluateMergePlanUvrStatus(
    plan: MergePlan,
    baseDocument: CustomLDrawDocument | null | undefined,
    liveDocument?: CustomLDrawDocument | null
): MergeUvrStatus {
    if (liveDocument) {
        const mergedMeta = baseDocument
            ? mergeUvrMetadataIntoDocument(liveDocument, [baseDocument])
            : liveDocument
        return evaluateMergeUvrStatus(mergedMeta)
    }
    if (!baseDocument) {
        return evaluateMergeUvrStatus(null)
    }
    const activeBranchOps = plan.steps
        .filter(step => !step.isBase && !step.disabled)
        .map(step => step.operation)
    const resultingDoc = applyOperationsToCustomDocument(baseDocument, activeBranchOps)
    return evaluateMergeUvrStatus(resultingDoc)
}

export const MOVE_INSIDE_VERSIONS = false

export type MergeStage = 'matching' | 'choices' | 'finish'

export function deriveInitialMergeStage(conflictCount: number): MergeStage {
    return conflictCount > 0 ? 'choices' : 'matching'
}

export function pickHighestSemVerVersion(selectedVersions: readonly VersionRead[]): VersionRead | undefined {
    let highest: VersionRead | undefined
    for (const version of selectedVersions) {
        if (!highest) {
            highest = version
            continue
        }
        if (
            version.major > highest.major ||
            (version.major === highest.major && version.minor > highest.minor) ||
            (version.major === highest.major && version.minor === highest.minor && version.patch > highest.patch)
        ) {
            highest = version
        }
    }
    return highest
}

export function findFirstChangedStepIndex(prevSteps: readonly MergeStep[], nextSteps: readonly MergeStep[]): number {
    const minLen = Math.min(prevSteps.length, nextSteps.length)
    for (let i = 0; i < minLen; i++) {
        const a = prevSteps[i]
        const b = nextSteps[i]
        if (!a || !b || a.operation.operationId !== b.operation.operationId || a.disabled !== b.disabled) {
            return i
        }
    }
    return minLen
}

export type MergeReferenceKey = 'start' | string

export interface MergeReferenceOptions {
    versions?: readonly VersionLike[]
    operationVersionMap?: ReadonlyMap<string, string>
}

export function buildMergeReferenceSteps(
    initialSteps: readonly MergeStep[],
    key: MergeReferenceKey,
    options?: MergeReferenceOptions
): MergeStep[] {
    if (key === 'start') {
        return initialSteps
            .filter(step => step.isBase)
            .map(step => ({ ...step, disabled: false }))
    }

    const versionList = options?.versions ? [...options.versions] : undefined
    return initialSteps
        .filter(step => {
            if (step.isBase) {
                return true
            }
            if (options?.operationVersionMap?.get(step.operation.operationId) === key) {
                return true
            }
            if (step.sourceVersionId === key) {
                return true
            }
            if (versionList && versionList.length > 0) {
                const matched = findVersionForOperation(step.sourceVersionId, versionList)
                return matched?.versionId === key
            }
            return false
        })
        .map(step => ({ ...step, disabled: false }))
}

export function pickDefaultMergeReference(selected: readonly VersionRead[], baseCount: number): MergeReferenceKey {
    if (selected.length >= 2 && selected[1]?.versionId) {
        return selected[1].versionId
    }
    if (baseCount > 0) {
        return 'start'
    }
    return selected[0]?.versionId || 'start'
}

export function getAdjacentConflictIndex(currentIndex: number, total: number, dir: -1 | 1): number {
    if (total <= 0) {
        return -1
    }
    if (dir === 1) {
        return currentIndex < 0 || currentIndex >= total - 1 ? 0 : currentIndex + 1
    }
    return currentIndex <= 0 ? total - 1 : currentIndex - 1
}

export function canMoveMergeStep(
    steps: readonly MergeStep[],
    index: number,
    dir: -1 | 1,
    moveInsideVersions = MOVE_INSIDE_VERSIONS
): boolean {
    if (index < 0 || index >= steps.length) {
        return false
    }
    const step = steps[index]
    const targetIndex = index + dir
    if (targetIndex < 0 || targetIndex >= steps.length) {
        return false
    }
    const adjacent = steps[targetIndex]
    if (!step || !adjacent || step.isBase || adjacent.isBase) {
        return false
    }
    return moveInsideVersions || adjacent.sourceVersionId !== step.sourceVersionId
}
