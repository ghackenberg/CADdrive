import * as React from 'react'

import { Group, Material } from 'three'

import { FileClient, VersionClient } from 'productboard-client'
import { UserRead, VersionRead } from 'productboard-common'
import {
    AbstractOperation,
    createMergePlan,
    CustomLDrawDocument,
    finalizeMergedOperations,
    formatSemVer,
    MergePlan,
    MergeStep,
    moveMergeStep,
    normalizeCustomLDrawModel,
    parseCustomLDrawDelta,
    parseCustomLDrawModel,
    renderPreparation,
    resolveMergeConflict,
    toggleMergeStep
} from 'productboard-ldraw'

import { OperationThumbnailMap } from './useEditorOperations'
import { isLDrawVersionType, loadVersionAsCustomLDrawDocument } from './useProductUvrSummaries'
import { getInitialResolvedTheme, ResolvedTheme, useOptionalTheme } from '../contexts/Theme'
import {
    collectObjectPathsByIds,
    createScene,
    disposeReplayGroup,
    disposeTransientMaterials,
    serializeCustomLDrawGroup,
    yieldToMainThread
} from '../functions/editor'
import {
    applyMergeDecisionSnapshot,
    buildMergeChangeEntries,
    buildMergeOriginPartIds,
    buildMergeSides,
    buildPartNameIndex,
    canRedoMerge,
    canUndoMerge,
    captureMergeDecisionSnapshot,
    collectScenePartNameIndex,
    createMergeDecisionHistory,
    deriveInitialMergeStage,
    evaluateMergePlanUvrStatus,
    findFirstChangedStepIndex,
    getMergeSaveGateState,
    MergeDecisionHistory,
    MergeReferenceKey,
    MergeSaveGateState,
    MergeStage,
    MergeUrlSelectionResult,
    MergeUvrStatus,
    MOVE_INSIDE_VERSIONS,
    pickDefaultMergeReference,
    pickHighestSemVerVersion,
    pushMergeSnapshot,
    redoMergeSnapshot,
    undoMergeSnapshot
} from '../functions/mergeHelpers'
import { buildMergeReferenceGroup, replayMergePlanIntoGroup } from '../functions/mergeReplay'
import { CompareDiffPartRole } from '../functions/modelTreeDiff'
import { render, renderCleanPreviewBlob } from '../functions/render'
import { computeNextSemVer, SemVer, SemVerBump } from '../functions/semver'
import { computeColor } from '../functions/tree'
import { getMaterials, LDRAW_LOADER, loadMaterials } from '../loaders/ldraw'

export interface MergeSessionState {
    plan: MergePlan | null
    isLoading: boolean
    loadError?: string
    replayError?: string
    stage: MergeStage
    focusedConflictId?: string
    inspectedOpId?: string
    isolateIn3D: boolean
    reviewedConflictIds: string[]
    canUndo: boolean
    canRedo: boolean
    thumbnails: OperationThumbnailMap
    thumbnailsEnabled: boolean
    thumbnailsGenerating: boolean
    partNameIndex: Map<string, string>
    operationOrigins?: ReadonlyMap<string, string>
    uvrStatus: MergeUvrStatus
    saveGate: MergeSaveGateState
    friendlySaveStatus: string
    hasUnsavedChanges: boolean
    activeBranchCount: number
    baseVersionLabel: string
    nextSemVer: SemVer
    sceneTick: number
    replayLimit?: number
    maxReplayLimit?: number
    referenceDocs?: CustomLDrawDocument[]
    versionColors?: { [versionId: string]: number }
}

export interface MergeSessionActions {
    setStage(stage: MergeStage): void
    resolveConflict(conflictId: string, keepOperationIds: string[], focusOpId?: string): void
    toggleStep(step: MergeStep): void
    moveStep(fromIndex: number, toIndex: number): void
    undo(): void
    redo(): void
    focusConflict(conflictId: string): void
    inspectOperation(operationId: string, conflictId?: string): void
    focusIn3D(conflictId: string): void
    setIsolateIn3D(value: boolean): void
    setThumbnailsEnabled(value: boolean): void
    requestThumbnail(operationId: string): void
    setReplayLimit?(limit: number): void
    retry(): void
    dismissReplayError(): void
}

export interface UseMergeSessionOptions {
    productId: string
    versions: VersionRead[] | undefined
    urlSelection: MergeUrlSelectionResult
    versionId: string | undefined
    bump: SemVerBump
    blocked: boolean
    contextUser: UserRead | null | undefined
    onSaved?: (version: VersionRead) => void | Promise<void>
}

export interface UseMergeSessionResult {
    state: MergeSessionState
    actions: MergeSessionActions
    mergedModel: Group | undefined
    referenceModel: Group | undefined
    referenceKey: MergeReferenceKey
    setReferenceKey: (key: MergeReferenceKey) => void
    setReferenceNeeded: (needed: boolean) => void
    modelLoadVersion: number
    sceneTick: number
    highlightedPaths: string[]
    selectedPaths: string[]
    originRoleMap: Record<string, CompareDiffPartRole>
    isSaving: boolean
    saveError?: string
    clearSaveError: () => void
    confirmSave: (description: string, bumpOverride?: SemVerBump) => Promise<VersionRead | undefined>
}

const EMPTY_PLAN: MergePlan = {
    steps: [],
    conflicts: [],
    baseCount: 0,
    compatibleCount: 0,
    versionIds: []
}

function findCommonAncestorVersion(
    selectedVersions: readonly VersionRead[],
    allVersions: readonly VersionRead[] | undefined
): VersionRead | undefined {
    if (!allVersions || selectedVersions.length < 2) {
        return undefined
    }
    const byId = new Map(allVersions.map(v => [v.versionId, v]))
    const collectAncestors = (startId: string): Map<string, number> => {
        const distances = new Map<string, number>()
        const queue: Array<{ id: string; depth: number }> = [{ id: startId, depth: 0 }]
        while (queue.length > 0) {
            const current = queue.shift()
            if (!current) {
                continue
            }
            const ver = byId.get(current.id)
            if (!ver) {
                continue
            }
            for (const baseId of ver.baseVersionIds || []) {
                const nextDepth = current.depth + 1
                const prevDepth = distances.get(baseId)
                if (prevDepth === undefined || nextDepth < prevDepth) {
                    distances.set(baseId, nextDepth)
                    queue.push({ id: baseId, depth: nextDepth })
                }
            }
        }
        return distances
    }

    const ancestorMaps = selectedVersions.map(v => collectAncestors(v.versionId))
    const firstMap = ancestorMaps[0]
    if (!firstMap) {
        return undefined
    }

    let bestVersion: VersionRead | undefined
    let bestScore = Number.MAX_SAFE_INTEGER
    for (const [candidateId, depth] of firstMap.entries()) {
        let totalDepth = depth
        let commonToAll = true
        for (let i = 1; i < ancestorMaps.length; i++) {
            const otherDepth = ancestorMaps[i]?.get(candidateId)
            if (otherDepth === undefined) {
                commonToAll = false
                break
            }
            totalDepth += otherDepth
        }
        if (!commonToAll) {
            continue
        }
        const candidate = byId.get(candidateId)
        if (candidate && isLDrawVersionType(candidate.modelType) && totalDepth < bestScore) {
            bestScore = totalDepth
            bestVersion = candidate
        }
    }
    return bestVersion
}

export function useMergeSession({
    productId,
    versions,
    urlSelection,
    versionId,
    bump,
    blocked,
    contextUser,
    onSaved
}: UseMergeSessionOptions): UseMergeSessionResult {
    const versionIds = urlSelection.versionIds
    const selectedVersions = urlSelection.selectedVersions

    const [availableMaterials, setAvailableMaterials] = React.useState<Material[]>()
    const [mergePlan, setMergePlan] = React.useState<MergePlan | null>(null)
    const [referenceDocs, setReferenceDocs] = React.useState<CustomLDrawDocument[]>([])
    const [mergedModel, setMergedModel] = React.useState<Group | undefined>(undefined)
    const [referenceModel, setReferenceModel] = React.useState<Group | undefined>(undefined)
    const [referenceKey, setReferenceKey] = React.useState<MergeReferenceKey>('start')
    const [referenceNeeded, setReferenceNeeded] = React.useState<boolean>(false)
    const [modelLoadVersion, setModelLoadVersion] = React.useState<number>(0)
    const [sceneTick, setSceneTick] = React.useState<number>(0)
    const [operationOrigins, setOperationOrigins] = React.useState<ReadonlyMap<string, string>>(() => new Map())

    const [isLoading, setIsLoading] = React.useState<boolean>(true)
    const [loadError, setLoadError] = React.useState<string>()
    const [replayError, setReplayError] = React.useState<string>()
    const [reloadToken, setReloadToken] = React.useState<number>(0)

    const [stage, setStage] = React.useState<MergeStage>('choices')
    const [focusedConflictId, setFocusedConflictId] = React.useState<string>()
    const [inspectedOpId, setInspectedOpId] = React.useState<string>()
    const [isolateIn3D, setIsolateIn3D] = React.useState<boolean>(false)
    const [reviewedConflictIds, setReviewedConflictIds] = React.useState<string[]>([])
    const [decisionHistory, setDecisionHistory] = React.useState<MergeDecisionHistory | null>(null)
    const [replayLimit, setReplayLimitState] = React.useState<number | null>(null)

    const [thumbnailsEnabled, setThumbnailsEnabled] = React.useState<boolean>(true)
    const [thumbnails, setThumbnails] = React.useState<OperationThumbnailMap>({})
    const [thumbnailsGenerating, setThumbnailsGenerating] = React.useState<boolean>(false)
    const [requestedThumbVersion, setRequestedThumbVersion] = React.useState<number>(0)

    const [isSaving, setIsSaving] = React.useState<boolean>(false)
    const [saveError, setSaveError] = React.useState<string>()

    const resolvedTheme = useOptionalTheme()?.resolvedTheme ?? getInitialResolvedTheme()
    const thumbnailThemeRef = React.useRef<ResolvedTheme>(resolvedTheme)

    // Refs for cancellation-safe async queues
    const mountedRef = React.useRef<boolean>(true)
    const savedRef = React.useRef<boolean>(false)
    const mergedModelRef = React.useRef<Group | undefined>(undefined)
    const lcaBaseModelRef = React.useRef<Group | undefined>(undefined)
    const referenceModelRef = React.useRef<Group | undefined>(undefined)
    const availableMaterialsRef = React.useRef<Material[] | undefined>(undefined)
    const mergePlanRef = React.useRef<MergePlan | null>(null)
    const initialPlanRef = React.useRef<MergePlan | null>(null)
    const operationVersionMapRef = React.useRef<Map<string, string>>(new Map())
    const selectedVersionsRef = React.useRef<VersionRead[]>(selectedVersions)
    const reviewedRef = React.useRef<string[]>([])
    const historyRef = React.useRef<MergeDecisionHistory | null>(null)
    const replayLimitRef = React.useRef<number | null>(null)
    const focusedConflictIdRef = React.useRef<string | undefined>(undefined)
    const inspectedOpIdRef = React.useRef<string | undefined>(undefined)
    const thumbnailsRef = React.useRef<OperationThumbnailMap>({})
    const thumbnailsEnabledRef = React.useRef<boolean>(true)
    const requestedThumbIdsRef = React.useRef<Set<string>>(new Set())
    const activeThumbRunRef = React.useRef<number>(0)
    const replayQueueRef = React.useRef<Promise<void>>(Promise.resolve())
    const replayRunRef = React.useRef<number>(0)
    const referenceRunRef = React.useRef<number>(0)

    mergedModelRef.current = mergedModel
    referenceModelRef.current = referenceModel
    availableMaterialsRef.current = availableMaterials
    mergePlanRef.current = mergePlan
    selectedVersionsRef.current = selectedVersions
    reviewedRef.current = reviewedConflictIds
    historyRef.current = decisionHistory
    replayLimitRef.current = replayLimit
    focusedConflictIdRef.current = focusedConflictId
    inspectedOpIdRef.current = inspectedOpId
    thumbnailsEnabledRef.current = thumbnailsEnabled

    React.useEffect(() => {
        mountedRef.current = true
        return () => {
            mountedRef.current = false
            activeThumbRunRef.current += 1
            replayRunRef.current += 1
            referenceRunRef.current += 1
            if (mergedModelRef.current) {
                disposeReplayGroup(mergedModelRef.current, availableMaterialsRef.current || [])
                mergedModelRef.current = undefined
            }
            if (lcaBaseModelRef.current) {
                disposeReplayGroup(lcaBaseModelRef.current, availableMaterialsRef.current || [])
                lcaBaseModelRef.current = undefined
            }
            if (referenceModelRef.current) {
                disposeReplayGroup(referenceModelRef.current, availableMaterialsRef.current || [])
                referenceModelRef.current = undefined
            }
        }
    }, [])

    // Load shared LDraw materials
    React.useEffect(() => {
        let exec = true
        getMaterials().then(materials => {
            if (exec) {
                setAvailableMaterials(materials)
            }
        }).catch(() => {
            // handled lazily when rendering previews
        })
        return () => {
            exec = false
        }
    }, [])

    const requestThumbnail = React.useCallback((operationId: string) => {
        if (!operationId || thumbnailsRef.current[operationId] || requestedThumbIdsRef.current.has(operationId)) {
            return
        }
        requestedThumbIdsRef.current.add(operationId)
        setRequestedThumbVersion(prev => prev + 1)
    }, [])

    // Load selected version deltas and construct initial immutable MergePlan
    React.useEffect(() => {
        if (!versions) {
            return undefined
        }
        if (!urlSelection.valid) {
            initialPlanRef.current = null
            operationVersionMapRef.current = new Map()
            setOperationOrigins(new Map())
            referenceRunRef.current += 1
            if (referenceModelRef.current) {
                disposeReplayGroup(referenceModelRef.current, availableMaterialsRef.current || [])
                referenceModelRef.current = undefined
                setReferenceModel(undefined)
            }
            setIsLoading(false)
            setMergePlan(null)
            setDecisionHistory(null)
            return undefined
        }

        const currentSelectedVersions = urlSelection.selectedVersions
        let exec = true
        savedRef.current = false
        activeThumbRunRef.current += 1
        replayRunRef.current += 1
        referenceRunRef.current += 1
        initialPlanRef.current = null
        operationVersionMapRef.current = new Map()
        setOperationOrigins(new Map())
        if (referenceModelRef.current) {
            disposeReplayGroup(referenceModelRef.current, availableMaterialsRef.current || [])
            referenceModelRef.current = undefined
            setReferenceModel(undefined)
        }
        requestedThumbIdsRef.current = new Set()
        thumbnailsRef.current = {}
        setThumbnails({})
        setThumbnailsGenerating(false)
        setIsLoading(true)
        setLoadError(undefined)
        setReplayError(undefined)
        setReviewedConflictIds([])
        setDecisionHistory(null)
        setReferenceDocs([])

        ;(async () => {
            try {
                await loadMaterials()
                const lcaVersion = findCommonAncestorVersion(currentSelectedVersions, versions)
                const [deltaTexts, settledDocs, lcaModelGroup] = await Promise.all([
                    Promise.all(
                        currentSelectedVersions.map(async v => {
                            const buf = await FileClient.getFile(`${v.versionId}.${v.deltaType}`, productId)
                            return new TextDecoder().decode(buf)
                        })
                    ),
                    Promise.allSettled(
                        currentSelectedVersions
                            .filter(v => isLDrawVersionType(v.modelType))
                            .map(v => loadVersionAsCustomLDrawDocument(v))
                    ),
                    lcaVersion
                        ? (async (): Promise<Group | undefined> => {
                            try {
                                const buf = await FileClient.getFile(`${lcaVersion.versionId}.${lcaVersion.modelType}`, productId)
                                const text = new TextDecoder().decode(buf)
                                return await parseCustomLDrawModel(LDRAW_LOADER, loadMaterials(), text)
                            } catch {
                                return undefined
                            }
                        })()
                        : Promise.resolve(undefined)
                ])
                if (!exec) {
                    if (lcaModelGroup) {
                        disposeReplayGroup(lcaModelGroup, availableMaterialsRef.current || [])
                    }
                    return
                }

                const loadedDocs = settledDocs
                    .filter((res): res is PromiseFulfilledResult<CustomLDrawDocument | null> => res.status === 'fulfilled')
                    .map(res => res.value)
                    .filter((doc): doc is CustomLDrawDocument => Boolean(doc))

                const parsedDeltas: AbstractOperation[][] = await Promise.all(
                    deltaTexts.map(text => parseCustomLDrawDelta(text))
                )
                if (!exec) {
                    return
                }

                const opVersionMap = new Map<string, string>()
                for (let i = 0; i < parsedDeltas.length; i++) {
                    const verId = currentSelectedVersions[i]?.versionId
                    if (!verId) {
                        continue
                    }
                    for (const op of parsedDeltas[i]) {
                        if (!opVersionMap.has(op.operationId)) {
                            opVersionMap.set(op.operationId, verId)
                        }
                    }
                }

                const plan = createMergePlan(parsedDeltas)
                const sceneModel = createScene().model
                await replayMergePlanIntoGroup(sceneModel, plan.steps, lcaModelGroup)
                if (!exec) {
                    disposeReplayGroup(sceneModel, availableMaterialsRef.current || [])
                    if (lcaModelGroup) {
                        disposeReplayGroup(lcaModelGroup, availableMaterialsRef.current || [])
                    }
                    return
                }

                if (mergedModelRef.current) {
                    disposeReplayGroup(mergedModelRef.current, availableMaterialsRef.current || [])
                }
                if (lcaBaseModelRef.current) {
                    disposeReplayGroup(lcaBaseModelRef.current, availableMaterialsRef.current || [])
                }
                lcaBaseModelRef.current = lcaModelGroup

                const firstConflict = plan.conflicts[0]
                const lastActiveBranch = [...plan.steps].reverse().find(s => !s.disabled)
                const initialInspected = firstConflict?.operations[0]?.operationId || lastActiveBranch?.operation.operationId

                const initialSnapshot = captureMergeDecisionSnapshot(plan, [], {
                    focusedConflictId: firstConflict?.conflictId,
                    inspectedOpId: initialInspected,
                    label: 'Initial plan'
                })
                const initialHistory = createMergeDecisionHistory(initialSnapshot)
                const defaultRefKey = pickDefaultMergeReference(currentSelectedVersions, plan.baseCount)

                mergedModelRef.current = sceneModel
                mergePlanRef.current = plan
                initialPlanRef.current = plan
                operationVersionMapRef.current = opVersionMap
                setOperationOrigins(opVersionMap)
                historyRef.current = initialHistory
                reviewedRef.current = []
                replayLimitRef.current = null

                setReplayLimitState(null)
                setReferenceDocs(loadedDocs)
                setMergedModel(sceneModel)
                setMergePlan(plan)
                setDecisionHistory(initialHistory)
                setReferenceKey(defaultRefKey)
                setModelLoadVersion(prev => prev + 1)
                setSceneTick(prev => prev + 1)

                setStage(deriveInitialMergeStage(plan.conflicts.length))
                setFocusedConflictId(firstConflict?.conflictId)
                setInspectedOpId(initialInspected)
                setIsLoading(false)
            } catch (err) {
                if (exec) {
                    setLoadError(err instanceof Error ? err.message : 'Failed to load models for combining')
                    setIsLoading(false)
                }
            }
        })()

        return () => {
            exec = false
        }
    }, [versions, urlSelection.valid, versionId, reloadToken, productId])

    // Lazily build and dispose comparison reference model only when needed (split view or Details sidebar open)
    React.useEffect(() => {
        if (!urlSelection.valid || isLoading || !referenceNeeded || !initialPlanRef.current) {
            referenceRunRef.current += 1
            if (referenceModelRef.current) {
                disposeReplayGroup(referenceModelRef.current, availableMaterialsRef.current || [])
                referenceModelRef.current = undefined
                setReferenceModel(undefined)
            }
            return undefined
        }

        const planSnapshot = initialPlanRef.current
        const opVersionMap = operationVersionMapRef.current
        const selectedSnapshot = selectedVersionsRef.current
        const currentKey = referenceKey
        const runId = ++referenceRunRef.current
        let cancelled = false

        replayQueueRef.current = replayQueueRef.current.then(async () => {
            if (cancelled || !mountedRef.current || referenceRunRef.current !== runId) {
                return
            }
            try {
                const group = await buildMergeReferenceGroup(planSnapshot.steps, currentKey, {
                    versions: selectedSnapshot,
                    operationVersionMap: opVersionMap,
                    sharedMaterials: availableMaterialsRef.current
                })
                if (cancelled || !mountedRef.current || referenceRunRef.current !== runId) {
                    disposeReplayGroup(group, availableMaterialsRef.current || [])
                    return
                }
                if (referenceModelRef.current) {
                    disposeReplayGroup(referenceModelRef.current, availableMaterialsRef.current || [])
                }
                referenceModelRef.current = group
                setReferenceModel(group)
            } catch {
                // Keep UI usable even if reference replay fails
            }
        }, async () => undefined)

        return () => {
            cancelled = true
            referenceRunRef.current += 1
        }
    }, [urlSelection.valid, isLoading, modelLoadVersion, referenceNeeded, referenceKey])

    // Auto-request thumbnails for all operations inside the currently focused conflict
    React.useEffect(() => {
        if (!mergePlan || !focusedConflictId || stage !== 'choices') {
            return
        }
        const conflict = mergePlan.conflicts.find(c => c.conflictId === focusedConflictId)
        if (!conflict) {
            return
        }
        for (const op of conflict.operations) {
            requestThumbnail(op.operationId)
        }
    }, [mergePlan, focusedConflictId, stage, requestThumbnail])

    React.useEffect(() => {
        if (thumbnailThemeRef.current === resolvedTheme) {
            return
        }
        thumbnailThemeRef.current = resolvedTheme
        activeThumbRunRef.current += 1
        thumbnailsRef.current = {}
        setThumbnails({})
        setThumbnailsGenerating(false)
        if (requestedThumbIdsRef.current.size > 0) {
            setRequestedThumbVersion(prev => prev + 1)
        }
    }, [resolvedTheme])

    // Cancellable, yield-based lazy WebGL thumbnail generator
    React.useEffect(() => {
        if (!thumbnailsEnabled || !mergePlan || !availableMaterials || mergePlan.steps.length === 0) {
            setThumbnailsGenerating(false)
            return undefined
        }

        const pendingRequested = mergePlan.steps.some(
            step => requestedThumbIdsRef.current.has(step.operation.operationId) && !thumbnailsRef.current[step.operation.operationId]
        )
        if (!pendingRequested) {
            return undefined
        }

        const runId = ++activeThumbRunRef.current
        const materials = availableMaterials
        const stepsSnapshot = mergePlan.steps

        setThumbnailsGenerating(true)

        ;(async () => {
            const replayModel = createScene().model
            try {
                for (const step of stepsSnapshot) {
                    if (!mountedRef.current || activeThumbRunRef.current !== runId || !thumbnailsEnabledRef.current) {
                        break
                    }

                    const op = step.operation
                    const isRequested = requestedThumbIdsRef.current.has(op.operationId)
                    const alreadyRendered = Boolean(thumbnailsRef.current[op.operationId])

                    if (!step.disabled) {
                        await op.redo(replayModel, LDRAW_LOADER)
                        if (isRequested && !alreadyRendered) {
                            if (!mountedRef.current || activeThumbRunRef.current !== runId || !thumbnailsEnabledRef.current) {
                                break
                            }
                            const prepared = await renderPreparation(op, replayModel.clone(), materials, LDRAW_LOADER)
                            try {
                                const rendered = await render(prepared, 150, 150, thumbnailThemeRef.current)
                                if (!mountedRef.current || activeThumbRunRef.current !== runId) {
                                    break
                                }
                                const nextMap: OperationThumbnailMap = {
                                    ...thumbnailsRef.current,
                                    [op.operationId]: rendered.dataUrl
                                }
                                thumbnailsRef.current = nextMap
                                setThumbnails(nextMap)
                            } finally {
                                disposeTransientMaterials(prepared, materials)
                            }
                            await yieldToMainThread()
                        }
                    } else if (isRequested && !alreadyRendered) {
                        const previewBase = replayModel.clone()
                        try {
                            if (op.type !== 'insert') {
                                await op.redo(previewBase, LDRAW_LOADER)
                            }
                            const prepared = await renderPreparation(op, previewBase, materials, LDRAW_LOADER)
                            try {
                                const rendered = await render(prepared, 150, 150, thumbnailThemeRef.current)
                                if (!mountedRef.current || activeThumbRunRef.current !== runId) {
                                    break
                                }
                                const nextMap: OperationThumbnailMap = {
                                    ...thumbnailsRef.current,
                                    [op.operationId]: rendered.dataUrl
                                }
                                thumbnailsRef.current = nextMap
                                setThumbnails(nextMap)
                            } finally {
                                disposeTransientMaterials(prepared, materials)
                            }
                        } finally {
                            disposeReplayGroup(previewBase, materials)
                        }
                        await yieldToMainThread()
                    }
                }
            } finally {
                disposeReplayGroup(replayModel, materials)
                if (mountedRef.current && activeThumbRunRef.current === runId) {
                    setThumbnailsGenerating(false)
                }
            }
        })()

        return () => {
            activeThumbRunRef.current += 1
        }
    }, [thumbnailsEnabled, mergePlan, availableMaterials, requestedThumbVersion])

    // Apply immutable MergePlan update and rebuild 3D preview sequentially with rollback on invalid reorder/toggle
    const applyPlanTransition = React.useCallback((
        updater: (current: MergePlan) => MergePlan,
        options?: {
            nextReviewedConflictIds?: string[]
            nextFocusedConflictId?: string
            nextInspectedOpId?: string
            recordHistory?: boolean
            nextHistory?: MergeDecisionHistory
            label?: string
        }
    ) => {
        const previousPlan = mergePlanRef.current
        const previousHistory = historyRef.current
        const previousReviewed = reviewedRef.current
        const activeModel = mergedModelRef.current
        if (!previousPlan || !activeModel) {
            return
        }

        const nextPlan = updater(previousPlan)
        const nextReviewed = options?.nextReviewedConflictIds ?? previousReviewed
        const nextFocused = options?.nextFocusedConflictId ?? focusedConflictIdRef.current
        const nextInspected = options?.nextInspectedOpId ?? inspectedOpIdRef.current

        const changedFrom = findFirstChangedStepIndex(previousPlan.steps, nextPlan.steps)
        const preservedThumbnails: OperationThumbnailMap = {}
        for (let i = 0; i < changedFrom; i++) {
            const id = nextPlan.steps[i].operation.operationId
            if (thumbnailsRef.current[id]) {
                preservedThumbnails[id] = thumbnailsRef.current[id]
            }
        }

        let updatedHistory = options?.nextHistory ?? previousHistory
        if (options?.recordHistory !== false && previousHistory) {
            const snap = captureMergeDecisionSnapshot(nextPlan, nextReviewed, {
                focusedConflictId: nextFocused,
                inspectedOpId: nextInspected,
                label: options?.label
            })
            updatedHistory = pushMergeSnapshot(previousHistory, snap)
        }

        activeThumbRunRef.current += 1
        thumbnailsRef.current = preservedThumbnails
        setThumbnails(preservedThumbnails)
        setThumbnailsGenerating(false)
        setReplayError(undefined)
        setMergePlan(nextPlan)
        mergePlanRef.current = nextPlan
        setReviewedConflictIds(nextReviewed)
        reviewedRef.current = nextReviewed
        if (updatedHistory) {
            setDecisionHistory(updatedHistory)
            historyRef.current = updatedHistory
        }
        if (options?.nextFocusedConflictId !== undefined) {
            setFocusedConflictId(options.nextFocusedConflictId)
        }
        if (options?.nextInspectedOpId !== undefined) {
            setInspectedOpId(options.nextInspectedOpId)
        }

        const runId = ++replayRunRef.current
        replayQueueRef.current = replayQueueRef.current.then(async () => {
            if (!mountedRef.current || replayRunRef.current !== runId) {
                return
            }
            const targetModel = mergedModelRef.current
            if (!targetModel) {
                return
            }
            try {
                const limit = replayLimitRef.current
                const stepsToReplay = limit === null
                    ? nextPlan.steps
                    : (() => {
                        let branchSeen = 0
                        return nextPlan.steps.filter(s => s.isBase || (++branchSeen <= limit))
                    })()
                await replayMergePlanIntoGroup(targetModel, stepsToReplay, lcaBaseModelRef.current)
                if (mountedRef.current && replayRunRef.current === runId) {
                    setSceneTick(prev => prev + 1)
                }
            } catch (err) {
                const limit = replayLimitRef.current
                const prevStepsToReplay = limit === null
                    ? previousPlan.steps
                    : (() => {
                        let branchSeen = 0
                        return previousPlan.steps.filter(s => s.isBase || (++branchSeen <= limit))
                    })()
                await replayMergePlanIntoGroup(targetModel, prevStepsToReplay, lcaBaseModelRef.current).catch(() => undefined)
                if (mountedRef.current && replayRunRef.current === runId) {
                    setMergePlan(previousPlan)
                    mergePlanRef.current = previousPlan
                    setReviewedConflictIds(previousReviewed)
                    reviewedRef.current = previousReviewed
                    if (previousHistory) {
                        setDecisionHistory(previousHistory)
                        historyRef.current = previousHistory
                    }
                    setReplayError(
                        err instanceof Error
                            ? `Action undone because those brick steps cannot play together: ${err.message}`
                            : 'Action undone because those brick steps could not be combined.'
                    )
                    setSceneTick(prev => prev + 1)
                }
            }
        }, async () => undefined)
    }, [])

    const resolveConflict = React.useCallback((conflictId: string, keepOperationIds: string[], focusOpId?: string) => {
        const nextReviewed = reviewedRef.current.includes(conflictId)
            ? reviewedRef.current
            : [...reviewedRef.current, conflictId]
        applyPlanTransition(
            plan => resolveMergeConflict(plan, conflictId, keepOperationIds),
            {
                nextReviewedConflictIds: nextReviewed,
                nextFocusedConflictId: conflictId,
                nextInspectedOpId: focusOpId,
                label: 'Picked choice'
            }
        )
    }, [applyPlanTransition])

    const toggleStep = React.useCallback((step: MergeStep) => {
        const nextReviewed = step.conflictId && !reviewedRef.current.includes(step.conflictId)
            ? [...reviewedRef.current, step.conflictId]
            : reviewedRef.current
        applyPlanTransition(
            plan => toggleMergeStep(plan, step.operation.operationId, step.disabled),
            {
                nextReviewedConflictIds: nextReviewed,
                nextInspectedOpId: step.operation.operationId,
                label: step.disabled ? 'Enabled step' : 'Disabled step'
            }
        )
    }, [applyPlanTransition])

    const moveStep = React.useCallback((fromIndex: number, toIndex: number) => {
        const moving = mergePlanRef.current?.steps[fromIndex]
        applyPlanTransition(
            plan => moveMergeStep(plan, fromIndex, toIndex, MOVE_INSIDE_VERSIONS),
            {
                nextInspectedOpId: moving?.operation.operationId,
                label: 'Reordered step'
            }
        )
    }, [applyPlanTransition])

    const undo = React.useCallback(() => {
        const currentHistory = historyRef.current
        if (!currentHistory) {
            return
        }
        const undone = undoMergeSnapshot(currentHistory)
        if (!undone) {
            return
        }
        applyPlanTransition(
            plan => applyMergeDecisionSnapshot(plan, undone.snapshot),
            {
                recordHistory: false,
                nextHistory: undone.history,
                nextReviewedConflictIds: undone.snapshot.reviewedConflictIds,
                nextFocusedConflictId: undone.snapshot.focusedConflictId,
                nextInspectedOpId: undone.snapshot.inspectedOpId
            }
        )
    }, [applyPlanTransition])

    const redo = React.useCallback(() => {
        const currentHistory = historyRef.current
        if (!currentHistory) {
            return
        }
        const redone = redoMergeSnapshot(currentHistory)
        if (!redone) {
            return
        }
        applyPlanTransition(
            plan => applyMergeDecisionSnapshot(plan, redone.snapshot),
            {
                recordHistory: false,
                nextHistory: redone.history,
                nextReviewedConflictIds: redone.snapshot.reviewedConflictIds,
                nextFocusedConflictId: redone.snapshot.focusedConflictId,
                nextInspectedOpId: redone.snapshot.inspectedOpId
            }
        )
    }, [applyPlanTransition])

    const focusConflict = React.useCallback((conflictId: string) => {
        setFocusedConflictId(conflictId)
        const conflict = mergePlanRef.current?.conflicts.find(c => c.conflictId === conflictId)
        const primary = conflict?.operations[0]
        if (primary) {
            setInspectedOpId(primary.operationId)
        }
    }, [])

    const inspectOperation = React.useCallback((operationId: string, conflictId?: string) => {
        setFocusedConflictId(conflictId)
        setInspectedOpId(operationId)
    }, [])

    const focusIn3D = React.useCallback((conflictId: string) => {
        focusConflict(conflictId)
        setIsolateIn3D(true)
    }, [focusConflict])

    const retry = React.useCallback(() => {
        setReloadToken(prev => prev + 1)
    }, [])

    const dismissReplayError = React.useCallback(() => {
        setReplayError(undefined)
    }, [])

    const setReplayLimit = React.useCallback((limit: number) => {
        const currentPlan = mergePlanRef.current
        if (!currentPlan) {
            return
        }
        const branchCount = currentPlan.steps.filter(s => !s.isBase).length
        const clamped = Math.max(0, Math.min(Math.round(limit), branchCount))
        const nextLimit = clamped >= branchCount ? null : clamped
        if (nextLimit === replayLimitRef.current) {
            return
        }
        replayLimitRef.current = nextLimit
        setReplayLimitState(nextLimit)

        const runId = ++replayRunRef.current
        replayQueueRef.current = replayQueueRef.current.then(async () => {
            if (!mountedRef.current || replayRunRef.current !== runId) {
                return
            }
            const targetModel = mergedModelRef.current
            if (!targetModel) {
                return
            }
            let branchSeen = 0
            const stepsToReplay = nextLimit === null
                ? currentPlan.steps
                : currentPlan.steps.filter(s => s.isBase || (++branchSeen <= nextLimit))
            await replayMergePlanIntoGroup(targetModel, stepsToReplay, lcaBaseModelRef.current).catch(() => undefined)
            if (mountedRef.current && replayRunRef.current === runId) {
                setSceneTick(prev => prev + 1)
            }
        }, async () => undefined)
    }, [])

    const clearSaveError = React.useCallback(() => {
        setSaveError(undefined)
    }, [])

    const hasUnsavedChanges = Boolean(
        !savedRef.current &&
        mergePlan &&
        decisionHistory &&
        (decisionHistory.past.length > 0 || reviewedConflictIds.length > 0)
    )

    // Keyboard Undo / Redo (Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z)
    React.useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            if (blocked || isSaving) {
                return
            }
            const target = event.target as HTMLElement | null
            if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) {
                return
            }
            if (!(event.ctrlKey || event.metaKey) || event.altKey) {
                return
            }
            const key = event.key.toLowerCase()
            if (key === 'z' && !event.shiftKey) {
                if (canUndoMerge(historyRef.current)) {
                    event.preventDefault()
                    undo()
                }
            } else if (key === 'y' || (key === 'z' && event.shiftKey)) {
                if (canRedoMerge(historyRef.current)) {
                    event.preventDefault()
                    redo()
                }
            }
        }
        window.addEventListener('keydown', handleKeyDown)
        return () => window.removeEventListener('keydown', handleKeyDown)
    }, [blocked, isSaving, undo, redo])

    // Unsaved decision guard on browser unload
    React.useEffect(() => {
        if (!hasUnsavedChanges || isSaving) {
            return undefined
        }
        const onBeforeUnload = (event: BeforeUnloadEvent) => {
            event.preventDefault()
            event.returnValue = ''
        }
        window.addEventListener('beforeunload', onBeforeUnload)
        return () => window.removeEventListener('beforeunload', onBeforeUnload)
    }, [hasUnsavedChanges, isSaving])

    const relativeVersion = React.useMemo(
        () => pickHighestSemVerVersion(selectedVersions),
        [selectedVersions]
    )

    const nextSemVer = React.useMemo(
        () => computeNextSemVer(versions, relativeVersion, bump),
        [versions, relativeVersion, bump]
    )

    const conflicts = React.useMemo(
        () => (mergePlan ? mergePlan.conflicts : []),
        [mergePlan]
    )

    const saveGate = React.useMemo(
        () => getMergeSaveGateState(conflicts.map(c => c.conflictId), reviewedConflictIds),
        [conflicts, reviewedConflictIds]
    )

    const friendlySaveStatus = React.useMemo(() => {
        if (!saveGate.allowed) {
            return `Need ${saveGate.openConflicts} choice${saveGate.openConflicts === 1 ? '' : 's'} before saving`
        }
        if (conflicts.length > 0) {
            return `All ${conflicts.length} choice${conflicts.length === 1 ? '' : 's'} picked ✓`
        }
        return 'Ready to save'
    }, [saveGate.allowed, saveGate.openConflicts, conflicts.length])

    const partNameIndex = React.useMemo(() => {
        const seed = buildPartNameIndex(mergePlan?.steps || [], referenceDocs)
        return collectScenePartNameIndex(mergedModel, seed)
    }, [mergePlan, referenceDocs, mergedModel, sceneTick])

    const uvrStatus = React.useMemo(() => {
        if (!mergePlan || !mergedModel) {
            return evaluateMergePlanUvrStatus(EMPTY_PLAN, null, null)
        }
        const serialized = serializeCustomLDrawGroup(mergedModel)
        const liveDoc = normalizeCustomLDrawModel(serialized)
        const baseDoc = referenceDocs[0] || null
        return evaluateMergePlanUvrStatus(mergePlan, baseDoc, liveDoc)
    }, [mergePlan, mergedModel, referenceDocs, sceneTick])

    const activeBranchCount = React.useMemo(
        () => (mergePlan ? mergePlan.steps.filter(step => !step.isBase && !step.disabled).length : 0),
        [mergePlan]
    )

    const baseVersionLabel = React.useMemo(
        () => selectedVersions.map(v => formatSemVer(v)).join(' + '),
        [selectedVersions]
    )

    const confirmSave = React.useCallback(async (
        description: string,
        bumpOverride?: SemVerBump
    ): Promise<VersionRead | undefined> => {
        const currentPlan = mergePlanRef.current
        if (!currentPlan || !versions) {
            return undefined
        }
        if (!saveGate.allowed) {
            setSaveError(friendlySaveStatus)
            return undefined
        }
        if (!contextUser) {
            setSaveError('Please sign in to save the combined model.')
            return undefined
        }
        if (!description.trim()) {
            setSaveError('Please enter a model description.')
            return undefined
        }

        setIsSaving(true)
        setSaveError(undefined)

        const saveModel = createScene().model
        try {
            const { major, minor, patch } = computeNextSemVer(versions, relativeVersion, bumpOverride ?? bump)
            const targetSemVer = `${major}.${minor}.${patch}`
            const finalizedDelta = finalizeMergedOperations(currentPlan, contextUser.userId, targetSemVer)

            await replayMergePlanIntoGroup(saveModel, currentPlan.steps, lcaBaseModelRef.current)
            const ldrawModel = serializeCustomLDrawGroup(saveModel)

            const modelBlob = new Blob([JSON.stringify(ldrawModel)], { type: 'application/x-ldraw-model' })
            const deltaBlob = new Blob([JSON.stringify(finalizedDelta)], { type: 'application/x-ldraw-delta' })
            const imageBlob = await renderCleanPreviewBlob(saveModel, 1000, 1000, thumbnailThemeRef.current)

            const newVers = await VersionClient.addVersion(
                productId,
                {
                    baseVersionIds: versionIds,
                    major,
                    minor,
                    patch,
                    description: description.trim()
                },
                { model: modelBlob, delta: deltaBlob, image: imageBlob }
            )
            savedRef.current = true
            await onSaved?.(newVers)
            return newVers
        } catch (err) {
            if (mountedRef.current) {
                setSaveError(err instanceof Error ? err.message : 'Failed to save combined model')
            }
            return undefined
        } finally {
            disposeReplayGroup(saveModel, availableMaterialsRef.current || [])
            if (mountedRef.current) {
                setIsSaving(false)
            }
        }
    }, [versions, saveGate.allowed, friendlySaveStatus, contextUser, relativeVersion, bump, productId, versionIds, onSaved])

    const targetPartIds = React.useMemo(() => {
        if (!mergePlan) {
            return []
        }
        if (stage === 'choices' && focusedConflictId) {
            const conflict = mergePlan.conflicts.find(c => c.conflictId === focusedConflictId)
            if (conflict) {
                return conflict.partIds
            }
        }
        if (inspectedOpId) {
            const step = mergePlan.steps.find(s => s.operation.operationId === inspectedOpId)
            if (step) {
                return step.operation.getIds()
            }
        }
        return []
    }, [mergePlan, stage, focusedConflictId, inspectedOpId])

    const highlightedPaths = React.useMemo(() => {
        if (!isolateIn3D || targetPartIds.length === 0) {
            return []
        }
        return collectObjectPathsByIds(mergedModel, targetPartIds, 'document')
    }, [isolateIn3D, mergedModel, sceneTick, targetPartIds])

    const selectedPaths = React.useMemo(() => {
        if (isolateIn3D || targetPartIds.length === 0) {
            return []
        }
        return collectObjectPathsByIds(mergedModel, targetPartIds, 'document')
    }, [isolateIn3D, mergedModel, sceneTick, targetPartIds])

    const originRoleMap = React.useMemo<Record<string, CompareDiffPartRole>>(() => {
        if (!mergePlan || !mergedModel) {
            return {}
        }
        const sides = buildMergeSides(selectedVersions)
        const entries = buildMergeChangeEntries(mergePlan, {
            sides,
            origins: operationOrigins,
            selectedVersions,
            reviewedConflictIds,
            partNameIndex
        })
        const ids = buildMergeOriginPartIds(entries, sides)
        const map: Record<string, CompareDiffPartRole> = {}
        for (const p of collectObjectPathsByIds(mergedModel, ids.a, 'document')) {
            map[p] = 'only-a'
        }
        for (const p of collectObjectPathsByIds(mergedModel, ids.b, 'document')) {
            map[p] = 'only-b'
        }
        for (const p of collectObjectPathsByIds(mergedModel, ids.decide, 'document')) {
            map[p] = 'modified'
        }
        return map
    }, [mergePlan, mergedModel, sceneTick, selectedVersions, operationOrigins, reviewedConflictIds, partNameIndex])

    const canUndo = canUndoMerge(decisionHistory)
    const canRedo = canRedoMerge(decisionHistory)

    const versionColors = React.useMemo(
        () => (versions ? computeColor(versions) : undefined),
        [versions]
    )

    const state = React.useMemo<MergeSessionState>(() => ({
        plan: mergePlan,
        isLoading,
        loadError,
        replayError,
        stage,
        focusedConflictId,
        inspectedOpId,
        isolateIn3D,
        reviewedConflictIds,
        canUndo,
        canRedo,
        thumbnails,
        thumbnailsEnabled,
        thumbnailsGenerating,
        partNameIndex,
        operationOrigins,
        uvrStatus,
        saveGate,
        friendlySaveStatus,
        hasUnsavedChanges,
        activeBranchCount,
        baseVersionLabel,
        nextSemVer,
        sceneTick,
        replayLimit: replayLimit === null ? (mergePlan ? mergePlan.steps.filter(s => !s.isBase).length : 0) : replayLimit,
        maxReplayLimit: mergePlan ? mergePlan.steps.filter(s => !s.isBase).length : 0,
        referenceDocs,
        versionColors
    }), [
        mergePlan,
        isLoading,
        loadError,
        replayError,
        stage,
        focusedConflictId,
        inspectedOpId,
        isolateIn3D,
        reviewedConflictIds,
        canUndo,
        canRedo,
        thumbnails,
        thumbnailsEnabled,
        thumbnailsGenerating,
        partNameIndex,
        operationOrigins,
        uvrStatus,
        saveGate,
        friendlySaveStatus,
        hasUnsavedChanges,
        activeBranchCount,
        baseVersionLabel,
        nextSemVer,
        sceneTick,
        replayLimit,
        referenceDocs,
        versionColors
    ])

    const actions = React.useMemo<MergeSessionActions>(() => ({
        setStage,
        resolveConflict,
        toggleStep,
        moveStep,
        undo,
        redo,
        focusConflict,
        inspectOperation,
        focusIn3D,
        setIsolateIn3D,
        setThumbnailsEnabled,
        requestThumbnail,
        setReplayLimit,
        retry,
        dismissReplayError
    }), [
        resolveConflict,
        toggleStep,
        moveStep,
        undo,
        redo,
        focusConflict,
        inspectOperation,
        focusIn3D,
        requestThumbnail,
        setReplayLimit,
        retry,
        dismissReplayError
    ])

    return {
        state,
        actions,
        mergedModel,
        referenceModel,
        referenceKey,
        setReferenceKey,
        setReferenceNeeded,
        modelLoadVersion,
        sceneTick,
        highlightedPaths,
        selectedPaths,
        originRoleMap,
        isSaving,
        saveError,
        clearSaveError,
        confirmSave
    }
}
