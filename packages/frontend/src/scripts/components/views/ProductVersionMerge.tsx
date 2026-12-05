import * as React from 'react'
import { useLocation, useParams } from 'react-router'

import { Group, Material } from 'three'

import { FileClient, VersionClient } from 'productboard-client'
import { VersionRead } from 'productboard-common'
import {
    AbstractOperation,
    createMergePlan,
    CustomLDrawDocument,
    disposeObjectResources,
    finalizeMergedOperations,
    formatSemVer,
    getVersionColorHSL,
    isEditableModelObject,
    MergeConflict,
    MergePlan,
    MergeStep,
    moveMergeStep,
    normalizeCustomLDrawModel,
    parseCustomLDrawDelta,
    renderPreparation,
    resolveMergeConflict,
    toggleMergeStep
} from 'productboard-ldraw'

import { LoadingView } from './Loading'
import { orderVersionsChronological } from './ProductVersionContent'
import { ProductVersionMergeModal } from './ProductVersionMergeModal'
import { UserContext } from '../../contexts/User'
import { VersionContext } from '../../contexts/Version'
import {
    collectObjectPathsByIds,
    createScene,
    disposeReplayGroup,
    disposeTransientMaterials,
    serializeCustomLDrawGroup,
    yieldToMainThread
} from '../../functions/editor'
import {
    applyMergeDecisionSnapshot,
    buildPartNameIndex,
    canRedoMerge,
    canUndoMerge,
    captureMergeDecisionSnapshot,
    collectScenePartNameIndex,
    createMergeDecisionHistory,
    evaluateMergePlanUvrStatus,
    formatVersionSemVerLabel,
    getMergeSaveGateState,
    MergeDecisionHistory,
    pushMergeSnapshot,
    redoMergeSnapshot,
    resolveMergeUrlSelection,
    resolveOperationPlainSummary,
    undoMergeSnapshot
} from '../../functions/mergeHelpers'
import { getPlainPartLabel, humanizeOperationType } from '../../functions/plainLabels'
import { render, renderCleanPreviewBlob } from '../../functions/render'
import { computeColor } from '../../functions/tree'
import { useAsyncHistory } from '../../hooks/history'
import { useVersions } from '../../hooks/list'
import { computeNextSemVer, OperationThumbnailMap, SemVerBump } from '../../hooks/useEditorOperations'
import { isLDrawVersionType, loadVersionAsCustomLDrawDocument } from '../../hooks/useProductUvrSummaries'
import { getMaterials, LDRAW_LOADER, loadMaterials } from '../../loaders/ldraw'
import { EditorSaveModal } from '../editor/EditorSaveModal'
import {
    AbortIcon,
    ArrowDownIcon,
    ArrowUpIcon,
    BackIcon,
    CheckIcon,
    ChevronDownIcon,
    ChevronLeftIcon,
    ChevronRightIcon,
    ChevronUpIcon,
    ConflictIcon,
    EditorOperationIcon,
    HideIcon,
    HistoryIcon,
    MergeIcon,
    PartIcon,
    RedoIcon,
    ResetCameraIcon,
    SaveIcon,
    ShowIcon,
    UndoIcon
} from '../icons/EditorIcons'
import { BorderLayout, useCompactLayout } from '../layout/BorderLayout'
import { ConfirmDialog } from '../modal/ConfirmDialog'
import { ModelView3D } from '../widgets/ModelView3D'
import { UserPictureWidget } from '../widgets/UserPicture'

const MOVE_INSIDE_VERSIONS = false

type MergeTab = 'conflicts' | 'steps'
type WizardStep = 1 | 2 | 3

function pickHighestSemVerVersion(selectedVersions: VersionRead[]): VersionRead | undefined {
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

function clearSceneEditableChildren(model: Group): void {
    const editable = model.children.filter(isEditableModelObject)
    for (const child of editable) {
        model.remove(child)
        disposeObjectResources(child)
    }
    const manipulator = model.children.find(child => child.name === 'manipulator')
    if (manipulator) {
        manipulator.visible = false
    }
    const box = model.children.find(child => child.name === 'box')
    if (box) {
        box.visible = false
    }
}

async function replayMergePlanIntoGroup(
    targetModel: Group,
    steps: MergeStep[]
): Promise<void> {
    clearSceneEditableChildren(targetModel)
    for (const step of steps) {
        if (!step.disabled) {
            await step.operation.redo(targetModel, LDRAW_LOADER)
        }
    }
    const manipulator = targetModel.children.find(child => child.name === 'manipulator')
    if (manipulator) {
        manipulator.visible = false
    }
    const box = targetModel.children.find(child => child.name === 'box')
    if (box) {
        box.visible = false
    }
}

function findFirstChangedStepIndex(prevSteps: MergeStep[], nextSteps: MergeStep[]): number {
    const minLen = Math.min(prevSteps.length, nextSteps.length)
    for (let i = 0; i < minLen; i++) {
        const a = prevSteps[i]
        const b = nextSteps[i]
        if (a.operation.operationId !== b.operation.operationId || a.disabled !== b.disabled) {
            return i
        }
    }
    return minLen
}

interface LazyObservedCardProps {
    operationId: string
    onVisible: (operationId: string) => void
    className?: string
    children: React.ReactNode
}

const LazyObservedBlock: React.FC<LazyObservedCardProps> = ({
    operationId,
    onVisible,
    className,
    children
}) => {
    const ref = React.useRef<HTMLDivElement>(null)

    React.useEffect(() => {
        if (typeof IntersectionObserver === 'undefined') {
            onVisible(operationId)
            return undefined
        }
        const element = ref.current
        if (!element) {
            return undefined
        }
        const observer = new IntersectionObserver(
            entries => {
                if (entries.some(entry => entry.isIntersecting)) {
                    onVisible(operationId)
                    observer.disconnect()
                }
            },
            { rootMargin: '140px' }
        )
        observer.observe(element)
        return () => observer.disconnect()
    }, [operationId, onVisible])

    return (
        <div ref={ref} className={className}>
            {children}
        </div>
    )
}

export const ProductVersionMergeView: React.FC = () => {
    const { search } = useLocation()
    const { productId, versionId } = useParams<{ productId: string; versionId: string }>()
    const { goBack, push, replace } = useAsyncHistory()
    const isCompact = useCompactLayout()

    const initialGuided = React.useMemo(
        () => new URLSearchParams(search).get('guided') !== '0',
        [search]
    )

    const versions = useVersions(productId)
    const { setContextVersion } = React.useContext(VersionContext)
    const { contextUser } = React.useContext(UserContext)

    const viewRef = React.useRef<ModelView3D>(null)

    const visibleVersions = React.useMemo(
        () => (versions ? versions.filter(v => !v.deleted) : []),
        [versions]
    )

    const chronologicalVersions = React.useMemo(
        () => orderVersionsChronological(visibleVersions),
        [visibleVersions]
    )

    const urlSelection = React.useMemo(
        () => resolveMergeUrlSelection(versionId, versions),
        [versionId, versions]
    )

    const versionIds = urlSelection.versionIds
    const selectedVersions = urlSelection.selectedVersions

    const versionColors = React.useMemo(
        () => computeColor(chronologicalVersions),
        [chronologicalVersions]
    )

    const [availableMaterials, setAvailableMaterials] = React.useState<Material[]>()
    const [mergePlan, setMergePlan] = React.useState<MergePlan | null>(null)
    const [referenceDocs, setReferenceDocs] = React.useState<CustomLDrawDocument[]>([])
    const [mergedModel, setMergedModel] = React.useState<Group | undefined>(undefined)
    const [modelLoadVersion, setModelLoadVersion] = React.useState<number>(0)
    const [sceneTick, setSceneTick] = React.useState<number>(0)

    const [isLoading, setIsLoading] = React.useState<boolean>(true)
    const [loadError, setLoadError] = React.useState<string>()
    const [replayError, setReplayError] = React.useState<string>()
    const [reloadToken, setReloadToken] = React.useState<number>(0)

    const [activeTab, setActiveTab] = React.useState<MergeTab>('conflicts')
    const [guidedMode, setGuidedMode] = React.useState<boolean>(initialGuided)
    const [wizardStep, setWizardStep] = React.useState<WizardStep>(1)
    const [focusedConflictId, setFocusedConflictId] = React.useState<string>()
    const [inspectedOpId, setInspectedOpId] = React.useState<string>()
    const [isolateIn3D, setIsolateIn3D] = React.useState<boolean>(false)
    const [showBaseSteps, setShowBaseSteps] = React.useState<boolean>(false)
    const [showCompatibleSteps, setShowCompatibleSteps] = React.useState<boolean>(true)
    const [showVariantDetails, setShowVariantDetails] = React.useState<boolean>(false)
    const [reviewedConflictIds, setReviewedConflictIds] = React.useState<string[]>([])
    const [decisionHistory, setDecisionHistory] = React.useState<MergeDecisionHistory | null>(null)

    const [thumbnailsEnabled, setThumbnailsEnabled] = React.useState<boolean>(true)
    const [thumbnails, setThumbnails] = React.useState<OperationThumbnailMap>({})
    const [thumbnailsGenerating, setThumbnailsGenerating] = React.useState<boolean>(false)
    const [requestedThumbVersion, setRequestedThumbVersion] = React.useState<number>(0)

    const [saveOpen, setSaveOpen] = React.useState<boolean>(false)
    const [confirmLeaveOpen, setConfirmLeaveOpen] = React.useState<boolean>(false)
    const [targetPickerOpen, setTargetPickerOpen] = React.useState<boolean>(false)
    const [bump, setBump] = React.useState<SemVerBump>('minor')
    const [description, setDescription] = React.useState<string>('')
    const [isSaving, setIsSaving] = React.useState<boolean>(false)
    const [saveError, setSaveError] = React.useState<string>()
    const [leftOpen, setLeftOpen] = React.useState<boolean>(() => !isCompact)
    const [rightOpen, setRightOpen] = React.useState<boolean>(() => !isCompact)

    React.useEffect(() => {
        setLeftOpen(!isCompact)
        setRightOpen(!isCompact)
    }, [isCompact])

    React.useEffect(() => {
        setTargetPickerOpen(false)
    }, [versionId, urlSelection.valid])

    // Refs for cancellation-safe async queues
    const mountedRef = React.useRef<boolean>(true)
    const savedRef = React.useRef<boolean>(false)
    const mergedModelRef = React.useRef<Group | undefined>(undefined)
    const availableMaterialsRef = React.useRef<Material[] | undefined>(undefined)
    const mergePlanRef = React.useRef<MergePlan | null>(null)
    const reviewedRef = React.useRef<string[]>([])
    const historyRef = React.useRef<MergeDecisionHistory | null>(null)
    const thumbnailsRef = React.useRef<OperationThumbnailMap>({})
    const thumbnailsEnabledRef = React.useRef<boolean>(true)
    const requestedThumbIdsRef = React.useRef<Set<string>>(new Set())
    const activeThumbRunRef = React.useRef<number>(0)
    const replayQueueRef = React.useRef<Promise<void>>(Promise.resolve())
    const replayRunRef = React.useRef<number>(0)

    mergedModelRef.current = mergedModel
    availableMaterialsRef.current = availableMaterials
    mergePlanRef.current = mergePlan
    reviewedRef.current = reviewedConflictIds
    historyRef.current = decisionHistory
    thumbnailsEnabledRef.current = thumbnailsEnabled

    React.useEffect(() => {
        mountedRef.current = true
        return () => {
            mountedRef.current = false
            activeThumbRunRef.current += 1
            replayRunRef.current += 1
            if (mergedModelRef.current) {
                disposeReplayGroup(mergedModelRef.current, availableMaterialsRef.current || [])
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
            setIsLoading(false)
            setMergePlan(null)
            setDecisionHistory(null)
            return undefined
        }

        let exec = true
        savedRef.current = false
        activeThumbRunRef.current += 1
        replayRunRef.current += 1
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
                const [deltaTexts, settledDocs] = await Promise.all([
                    Promise.all(
                        selectedVersions.map(async v => {
                            const buf = await FileClient.getFile(`${v.versionId}.${v.deltaType}`, productId)
                            return new TextDecoder().decode(buf)
                        })
                    ),
                    Promise.allSettled(
                        selectedVersions
                            .filter(v => isLDrawVersionType(v.modelType))
                            .map(v => loadVersionAsCustomLDrawDocument(v))
                    )
                ])
                if (!exec) {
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

                const plan = createMergePlan(parsedDeltas)
                const sceneModel = createScene().model
                await replayMergePlanIntoGroup(sceneModel, plan.steps)
                if (!exec) {
                    disposeReplayGroup(sceneModel, availableMaterialsRef.current || [])
                    return
                }

                if (mergedModelRef.current) {
                    disposeReplayGroup(mergedModelRef.current, availableMaterialsRef.current || [])
                }

                const hasConflicts = plan.conflicts.length > 0
                const firstConflict = plan.conflicts[0]
                const lastActiveBranch = [...plan.steps].reverse().find(s => !s.disabled)
                const initialInspected = firstConflict?.operations[0]?.operationId || lastActiveBranch?.operation.operationId

                const initialSnapshot = captureMergeDecisionSnapshot(plan, [], {
                    focusedConflictId: firstConflict?.conflictId,
                    inspectedOpId: initialInspected,
                    label: 'Initial plan'
                })
                const initialHistory = createMergeDecisionHistory(initialSnapshot)

                mergedModelRef.current = sceneModel
                mergePlanRef.current = plan
                historyRef.current = initialHistory
                reviewedRef.current = []

                setReferenceDocs(loadedDocs)
                setMergedModel(sceneModel)
                setMergePlan(plan)
                setDecisionHistory(initialHistory)
                setModelLoadVersion(prev => prev + 1)
                setSceneTick(prev => prev + 1)

                setActiveTab(hasConflicts ? 'conflicts' : 'steps')
                setWizardStep(hasConflicts ? 2 : 1)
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

    // Auto-request thumbnails for all operations inside the currently focused conflict
    React.useEffect(() => {
        if (!mergePlan || !focusedConflictId || (activeTab !== 'conflicts' && !(guidedMode && wizardStep === 2))) {
            return
        }
        const conflict = mergePlan.conflicts.find(c => c.conflictId === focusedConflictId)
        if (!conflict) {
            return
        }
        for (const op of conflict.operations) {
            requestThumbnail(op.operationId)
        }
    }, [mergePlan, focusedConflictId, activeTab, guidedMode, wizardStep, requestThumbnail])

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
                                const rendered = await render(prepared, 150, 150)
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
                                const rendered = await render(prepared, 150, 150)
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
        const nextFocused = options?.nextFocusedConflictId ?? focusedConflictId
        const nextInspected = options?.nextInspectedOpId ?? inspectedOpId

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
                await replayMergePlanIntoGroup(targetModel, nextPlan.steps)
                if (mountedRef.current && replayRunRef.current === runId) {
                    setSceneTick(prev => prev + 1)
                }
            } catch (err) {
                await replayMergePlanIntoGroup(targetModel, previousPlan.steps).catch(() => undefined)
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
    }, [focusedConflictId, inspectedOpId])

    function handleResolveConflict(conflictId: string, keepOperationIds: string[], focusOpId?: string) {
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
    }

    function handleToggleStep(step: MergeStep) {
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
    }

    function handleMoveStep(fromIndex: number, toIndex: number) {
        const moving = mergePlan?.steps[fromIndex]
        applyPlanTransition(
            plan => moveMergeStep(plan, fromIndex, toIndex, MOVE_INSIDE_VERSIONS),
            {
                nextInspectedOpId: moving?.operation.operationId,
                label: 'Reordered step'
            }
        )
    }

    const handleUndo = React.useCallback(() => {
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

    const handleRedo = React.useCallback(() => {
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

    const hasUnsavedChanges = Boolean(
        !savedRef.current &&
        mergePlan &&
        decisionHistory &&
        (decisionHistory.past.length > 0 || reviewedConflictIds.length > 0)
    )

    // Keyboard Undo / Redo (Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z)
    React.useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            if (saveOpen || confirmLeaveOpen || isSaving) {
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
                    handleUndo()
                }
            } else if (key === 'y' || (key === 'z' && event.shiftKey)) {
                if (canRedoMerge(historyRef.current)) {
                    event.preventDefault()
                    handleRedo()
                }
            }
        }
        window.addEventListener('keydown', handleKeyDown)
        return () => window.removeEventListener('keydown', handleKeyDown)
    }, [saveOpen, confirmLeaveOpen, isSaving, handleUndo, handleRedo])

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

    function navigateAway() {
        if (typeof window !== 'undefined' && window.history.length <= 1) {
            void push(`/products/${productId}/versions`)
            return
        }
        void goBack()
    }

    function handleLeave() {
        if (hasUnsavedChanges) {
            setConfirmLeaveOpen(true)
            return
        }
        navigateAway()
    }

    function handleConfirmLeave() {
        setConfirmLeaveOpen(false)
        navigateAway()
    }

    function handleInspectConflict(conflict: MergeConflict) {
        setFocusedConflictId(conflict.conflictId)
        const primary = conflict.operations[0]
        if (primary) {
            setInspectedOpId(primary.operationId)
        }
    }

    function handleFocusIn3D(conflict: MergeConflict) {
        handleInspectConflict(conflict)
        setIsolateIn3D(true)
        if (isCompact) {
            setLeftOpen(false)
            setRightOpen(false)
        } else {
            viewRef.current?.resetCamera()
        }
    }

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

    const mergeUvrStatus = React.useMemo(() => {
        if (!mergePlan || !mergedModel) {
            return evaluateMergePlanUvrStatus({ steps: [], conflicts: [], baseCount: 0, compatibleCount: 0, versionIds: [] }, null, null)
        }
        const serialized = serializeCustomLDrawGroup(mergedModel)
        const liveDoc = normalizeCustomLDrawModel(serialized)
        const baseDoc = referenceDocs[0] || null
        return evaluateMergePlanUvrStatus(mergePlan, baseDoc, liveDoc)
    }, [mergePlan, mergedModel, referenceDocs, sceneTick])

    async function handleConfirmSave() {
        if (!mergePlan || !versions) {
            return
        }
        if (!saveGate.allowed) {
            setSaveError(friendlySaveStatus)
            return
        }
        if (!contextUser) {
            setSaveError('Please sign in to save the combined model.')
            return
        }
        if (!description.trim()) {
            setSaveError('Please enter a model description.')
            return
        }

        setIsSaving(true)
        setSaveError(undefined)

        const saveModel = createScene().model
        try {
            const { major, minor, patch } = computeNextSemVer(versions, relativeVersion, bump)
            const targetSemVer = `${major}.${minor}.${patch}`
            const finalizedDelta = finalizeMergedOperations(mergePlan, contextUser.userId, targetSemVer)

            await replayMergePlanIntoGroup(saveModel, mergePlan.steps)
            const ldrawModel = serializeCustomLDrawGroup(saveModel)

            const modelBlob = new Blob([JSON.stringify(ldrawModel)], { type: 'application/x-ldraw-model' })
            const deltaBlob = new Blob([JSON.stringify(finalizedDelta)], { type: 'application/x-ldraw-delta' })
            const imageBlob = await renderCleanPreviewBlob(saveModel)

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
            setContextVersion(newVers)
            await goBack()
        } catch (err) {
            setSaveError(err instanceof Error ? err.message : 'Failed to save combined model')
            setIsSaving(false)
        } finally {
            disposeReplayGroup(saveModel, availableMaterialsRef.current || [])
        }
    }

    // Compute 3D highlight / selection paths without mutating Three.js materials
    const targetPartIds = React.useMemo(() => {
        if (!mergePlan) {
            return []
        }
        if ((activeTab === 'conflicts' || (guidedMode && wizardStep === 2)) && focusedConflictId) {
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
    }, [mergePlan, activeTab, guidedMode, wizardStep, focusedConflictId, inspectedOpId])

    const highlightedPaths = React.useMemo(() => {
        if (!isolateIn3D || targetPartIds.length === 0) {
            return []
        }
        return collectObjectPathsByIds(mergedModel, targetPartIds)
    }, [isolateIn3D, mergedModel, targetPartIds])

    const selectedPaths = React.useMemo(() => {
        if (isolateIn3D || targetPartIds.length === 0) {
            return []
        }
        return collectObjectPathsByIds(mergedModel, targetPartIds)
    }, [isolateIn3D, mergedModel, targetPartIds])

    const inspectedEntry = React.useMemo(() => {
        if (!mergePlan || !inspectedOpId) {
            return undefined
        }
        const idx = mergePlan.steps.findIndex(s => s.operation.operationId === inspectedOpId)
        if (idx < 0) {
            return undefined
        }
        return { step: mergePlan.steps[idx], stepIndex: idx }
    }, [mergePlan, inspectedOpId])

    if (!versions) {
        return <LoadingView/>
    }

    if (!urlSelection.valid) {
        const singleSource = urlSelection.singleSourceCandidate
        return (
            <BorderLayout
                className='product-version-merge merge-guard-view'
                topClassName='merge-toolbar'
                topAriaLabel='Combine models toolbar'
                closeTitle='Back to models'
                closeAriaLabel='Back to models'
                isCompact={isCompact}
                leftOpen={false}
                rightOpen={false}
                onClose={handleLeave}
                topBar={(
                    <div className='merge-toolbar-group'>
                        <span className='merge-toolbar-title'>Combine Models</span>
                    </div>
                )}
                overlay={singleSource ? (
                    <ProductVersionMergeModal
                        isOpen={targetPickerOpen}
                        sourceVersion={singleSource}
                        versions={visibleVersions}
                        onConfirm={(source, target) => {
                            setTargetPickerOpen(false)
                            void replace(`/products/${productId}/versions/${source.versionId}+${target.versionId}/merge`)
                        }}
                        onClose={() => setTargetPickerOpen(false)}
                    />
                ) : undefined}
            >
                <div className='merge-guard-card' role='alert'>
                    <ConflictIcon size={36}/>
                    <h2>{singleSource ? 'Select Target Model to Merge' : 'Cannot Combine Selected Models'}</h2>
                    <p>
                        {urlSelection.reason || 'Select two brick models created with the 3D editor to combine them.'}
                    </p>
                    <div className='merge-guard-actions'>
                        {singleSource && (
                            <button
                                type='button'
                                className='button fill green editor-icon-btn'
                                onClick={() => setTargetPickerOpen(true)}
                            >
                                <MergeIcon/>
                                <span>Choose Target Model</span>
                            </button>
                        )}
                        <button
                            type='button'
                            className={singleSource ? 'button stroke gray editor-icon-btn' : 'button fill green editor-icon-btn'}
                            onClick={handleLeave}
                        >
                            <BackIcon/>
                            <span>Back to models</span>
                        </button>
                    </div>
                </div>
            </BorderLayout>
        )
    }

    const baseSteps = mergePlan ? mergePlan.steps.filter(step => step.isBase) : []
    const branchStepsWithIndex = mergePlan
        ? mergePlan.steps
            .map((step, stepIndex) => ({ step, stepIndex }))
            .filter(entry => !entry.step.isBase)
        : []
    const compatibleStepsWithIndex = branchStepsWithIndex.filter(entry => !entry.step.isConflict)
    const conflictStepsWithIndex = branchStepsWithIndex.filter(entry => entry.step.isConflict)
    const activeBranchCount = branchStepsWithIndex.filter(entry => !entry.step.disabled).length
    const activeCompatibleCount = compatibleStepsWithIndex.filter(entry => !entry.step.disabled).length
    const focusedConflictIndex = focusedConflictId
        ? conflicts.findIndex(c => c.conflictId === focusedConflictId)
        : -1
    const baseVersionLabel = selectedVersions.map(v => formatSemVer(v)).join(' + ')
    const canUndo = canUndoMerge(decisionHistory)
    const canRedo = canRedoMerge(decisionHistory)

    const renderConflictCards = () => {
        if (!mergePlan) {
            return null
        }
        if (conflicts.length === 0) {
            return (
                <div className='merge-empty-state clean'>
                    <CheckIcon size={32}/>
                    <h3>All changes fit together!</h3>
                    <p>
                        {mergePlan.baseCount} starter brick{mergePlan.baseCount === 1 ? '' : 's'} and {compatibleStepsWithIndex.length} matching change{compatibleStepsWithIndex.length === 1 ? '' : 's'} fit cleanly.
                    </p>
                    <button
                        type='button'
                        className='button fill blue editor-icon-btn'
                        onClick={() => {
                            if (guidedMode) {
                                setWizardStep(3)
                            } else {
                                setActiveTab('steps')
                            }
                        }}
                    >
                        <HistoryIcon/>
                        <span>{guidedMode ? 'Continue to Finish & Save' : 'Inspect matching changes'}</span>
                    </button>
                </div>
            )
        }

        return (
            <>
                <div className='merge-conflict-nav'>
                    <span className='merge-conflict-progress'>
                        Choices ({saveGate.openConflicts} left · {reviewedConflictIds.length}/{conflicts.length} picked)
                    </span>
                    {conflicts.length > 1 && (
                        <div className='merge-conflict-stepper'>
                            <button
                                type='button'
                                className='button fill lightgray editor-icon-btn'
                                title='Previous choice'
                                aria-label='Previous choice'
                                onClick={() => {
                                    const prevIdx = focusedConflictIndex <= 0 ? conflicts.length - 1 : focusedConflictIndex - 1
                                    handleInspectConflict(conflicts[prevIdx])
                                }}
                            >
                                <ChevronLeftIcon/>
                            </button>
                            <span className='merge-stepper-label'>
                                {focusedConflictIndex >= 0 ? `${focusedConflictIndex + 1} / ${conflicts.length}` : `1 / ${conflicts.length}`}
                            </span>
                            <button
                                type='button'
                                className='button fill lightgray editor-icon-btn'
                                title='Next choice'
                                aria-label='Next choice'
                                onClick={() => {
                                    const nextIdx = focusedConflictIndex < 0 || focusedConflictIndex >= conflicts.length - 1 ? 0 : focusedConflictIndex + 1
                                    handleInspectConflict(conflicts[nextIdx])
                                }}
                            >
                                <ChevronRightIcon/>
                            </button>
                        </div>
                    )}
                </div>

                <div className='merge-conflict-list'>
                    {conflicts.map((conflict, conflictIdx) => {
                        const isFocused = focusedConflictId === conflict.conflictId
                        const isReviewed = reviewedConflictIds.includes(conflict.conflictId)
                        const conflictSteps = mergePlan.steps.filter(s => s.conflictId === conflict.conflictId)
                        const keptCount = conflictSteps.filter(s => !s.disabled).length
                        const plainTypes = Array.from(new Set(conflict.types.map(t => humanizeOperationType(t))))
                        const plainPartNames = Array.from(
                            new Set(
                                conflict.partIds
                                    .map(pid => partNameIndex.get(pid))
                                    .filter((name): name is string => Boolean(name))
                                    .map(name => getPlainPartLabel(name))
                            )
                        )
                        const partBadge = plainPartNames.length > 0
                            ? plainPartNames.slice(0, 2).join(', ')
                            : `${conflict.partIds.length} brick${conflict.partIds.length === 1 ? '' : 's'}`

                        return (
                            <section
                                key={conflict.conflictId}
                                className={`merge-conflict-card ${isFocused ? 'focused' : ''}`}
                                onClick={() => handleInspectConflict(conflict)}
                            >
                                <div className='merge-conflict-card-head'>
                                    <div className='merge-conflict-title-group'>
                                        <span className='merge-conflict-index'>Choice #{conflictIdx + 1}</span>
                                        <span className='merge-conflict-types'>{plainTypes.join(' vs ')}</span>
                                        <span className='merge-conflict-parts'>{partBadge}</span>
                                        <span className={`merge-review-pill ${isReviewed ? 'reviewed' : ''}`}>
                                            {isReviewed ? 'Picked ✓' : `${keptCount} active`}
                                        </span>
                                    </div>
                                    <div className='merge-conflict-quick-actions'>
                                        <button
                                            type='button'
                                            className={`merge-chip ${isFocused && isolateIn3D ? 'active' : ''}`}
                                            title='Focus affected brick in 3D view'
                                            onClick={event => {
                                                event.stopPropagation()
                                                handleFocusIn3D(conflict)
                                            }}
                                        >
                                            <span>Focus 3D</span>
                                        </button>
                                        <button
                                            type='button'
                                            className='merge-chip'
                                            title='Keep all competing changes in order'
                                            onClick={event => {
                                                event.stopPropagation()
                                                handleResolveConflict(
                                                    conflict.conflictId,
                                                    conflict.operations.map(op => op.operationId)
                                                )
                                            }}
                                        >
                                            <span>Keep All</span>
                                        </button>
                                        <button
                                            type='button'
                                            className='merge-chip'
                                            title='Skip all changes in this choice'
                                            onClick={event => {
                                                event.stopPropagation()
                                                handleResolveConflict(conflict.conflictId, [])
                                            }}
                                        >
                                            <span>Skip All</span>
                                        </button>
                                    </div>
                                </div>

                                <div className='merge-conflict-options'>
                                    {conflictSteps.map(step => {
                                        const op = step.operation
                                        const thumb = thumbnails[op.operationId]
                                        const isKept = !step.disabled
                                        const versionBg = getVersionColorHSL(op.versionId, versionColors, versions)
                                        const versionLabel = formatVersionSemVerLabel(op.versionId, versions, 'Model')
                                        const summary = resolveOperationPlainSummary(op, partNameIndex)

                                        return (
                                            <LazyObservedBlock
                                                key={op.operationId}
                                                operationId={op.operationId}
                                                onVisible={requestThumbnail}
                                                className={`merge-conflict-option ${isKept ? 'kept' : 'skipped'} ${inspectedOpId === op.operationId ? 'inspected' : ''}`}
                                            >
                                                <div
                                                    className='merge-option-body'
                                                    onClick={event => {
                                                        event.stopPropagation()
                                                        setFocusedConflictId(conflict.conflictId)
                                                        setInspectedOpId(op.operationId)
                                                    }}
                                                >
                                                    <div className='merge-thumb-box'>
                                                        {thumb ? (
                                                            <img className='merge-thumb-img' src={thumb} alt={summary.headline}/>
                                                        ) : (
                                                            <div className='merge-thumb-placeholder'>
                                                                <EditorOperationIcon type={op.type}/>
                                                            </div>
                                                        )}
                                                    </div>
                                                    <div className='merge-option-meta'>
                                                        <div className='merge-option-row'>
                                                            <span className='version label' style={{ backgroundColor: versionBg }}>
                                                                {versionLabel}
                                                            </span>
                                                            <span className='merge-op-type'>
                                                                <EditorOperationIcon type={op.type}/>
                                                                <span>{summary.headline}</span>
                                                            </span>
                                                            <UserPictureWidget userId={op.userId} class='icon small round'/>
                                                        </div>
                                                        <div className='merge-option-sub'>
                                                            {summary.detail}
                                                        </div>
                                                    </div>
                                                    <button
                                                        type='button'
                                                        className={`button ${isKept ? 'fill green' : 'stroke green'} editor-icon-btn merge-keep-btn`}
                                                        onClick={event => {
                                                            event.stopPropagation()
                                                            handleResolveConflict(conflict.conflictId, [op.operationId], op.operationId)
                                                        }}
                                                    >
                                                        {isKept && <CheckIcon/>}
                                                        <span>{isKept ? `Kept ${versionLabel}` : `Keep ${versionLabel}`}</span>
                                                    </button>
                                                </div>
                                            </LazyObservedBlock>
                                        )
                                    })}
                                </div>
                            </section>
                        )
                    })}
                </div>
            </>
        )
    }

    const renderStepItem = (step: MergeStep, stepIndex: number) => {
        if (!mergePlan) {
            return null
        }
        const op = step.operation
        const thumb = thumbnails[op.operationId]
        const versionBg = getVersionColorHSL(op.versionId, versionColors, versions)
        const versionLabel = formatVersionSemVerLabel(op.versionId, versions, 'Model')
        const summary = resolveOperationPlainSummary(op, partNameIndex)
        const prevStep = stepIndex > 0 ? mergePlan.steps[stepIndex - 1] : undefined
        const nextStep = stepIndex < mergePlan.steps.length - 1 ? mergePlan.steps[stepIndex + 1] : undefined
        const canMoveEarlier = Boolean(
            prevStep &&
            !prevStep.isBase &&
            (MOVE_INSIDE_VERSIONS || prevStep.sourceVersionId !== step.sourceVersionId)
        )
        const canMoveLater = Boolean(
            nextStep &&
            !nextStep.isBase &&
            (MOVE_INSIDE_VERSIONS || nextStep.sourceVersionId !== step.sourceVersionId)
        )

        return (
            <li
                key={op.operationId}
                className={`merge-step-card ${inspectedOpId === op.operationId ? 'selected' : ''} ${step.disabled ? 'disabled' : ''} ${step.isConflict ? 'has-conflict' : ''}`}
                onClick={() => setInspectedOpId(op.operationId)}
            >
                <LazyObservedBlock operationId={op.operationId} onVisible={requestThumbnail} className='merge-step-inner'>
                    <span className='merge-step-num'>#{stepIndex + 1}</span>
                    <div className='merge-thumb-box'>
                        {thumb ? (
                            <img className='merge-thumb-img' src={thumb} alt={summary.headline}/>
                        ) : (
                            <div className='merge-thumb-placeholder'>
                                <EditorOperationIcon type={op.type}/>
                            </div>
                        )}
                    </div>
                    <div className='merge-step-info'>
                        <div className='merge-option-row'>
                            <span className='version label' style={{ backgroundColor: versionBg }}>
                                {versionLabel}
                            </span>
                            <span className='merge-op-type'>
                                <EditorOperationIcon type={op.type}/>
                                <span>{summary.headline}</span>
                            </span>
                            <UserPictureWidget userId={op.userId} class='icon small round'/>
                            {step.isConflict && step.conflictId && (
                                <button
                                    type='button'
                                    className='merge-conflict-jump'
                                    title='Jump to choice card'
                                    onClick={event => {
                                        event.stopPropagation()
                                        setFocusedConflictId(step.conflictId || undefined)
                                        if (guidedMode) {
                                            setWizardStep(2)
                                        } else {
                                            setActiveTab('conflicts')
                                        }
                                    }}
                                >
                                    <ConflictIcon/>
                                    <span>Choice</span>
                                </button>
                            )}
                        </div>
                        <div className='merge-option-sub'>
                            {summary.detail}
                        </div>
                    </div>
                    <div className='merge-step-actions' onClick={event => event.stopPropagation()}>
                        <button
                            type='button'
                            className='button fill white editor-icon-btn'
                            title='Move step earlier'
                            aria-label='Move step earlier'
                            disabled={!canMoveEarlier}
                            onClick={() => handleMoveStep(stepIndex, stepIndex - 1)}
                        >
                            <ArrowUpIcon/>
                        </button>
                        <button
                            type='button'
                            className='button fill white editor-icon-btn'
                            title='Move step later'
                            aria-label='Move step later'
                            disabled={!canMoveLater}
                            onClick={() => handleMoveStep(stepIndex, stepIndex + 1)}
                        >
                            <ArrowDownIcon/>
                        </button>
                        <button
                            type='button'
                            className={`button ${step.disabled ? 'fill lightgray' : 'fill blue'} editor-icon-btn`}
                            title={step.disabled ? 'Include change' : 'Exclude change'}
                            aria-label={step.disabled ? 'Include change' : 'Exclude change'}
                            aria-pressed={!step.disabled}
                            onClick={() => handleToggleStep(step)}
                        >
                            {step.disabled ? <ShowIcon/> : <HideIcon/>}
                        </button>
                    </div>
                </LazyObservedBlock>
            </li>
        )
    }

    const renderCompatibleAndStepsPanel = (onlyCompatibleInWizard = false) => {
        if (!mergePlan) {
            return null
        }
        return (
            <div className='merge-steps-panel'>
                <div className='merge-summary-bar'>
                    <span>Starter bricks: <strong>{mergePlan.baseCount}</strong></span>
                    <span>Matching changes: <strong>{compatibleStepsWithIndex.length}</strong></span>
                    <span>Included edits: <strong>{activeBranchCount}</strong></span>
                </div>

                {baseSteps.length > 0 && (
                    <div className='merge-base-section'>
                        <button
                            type='button'
                            className='merge-base-toggle'
                            aria-expanded={showBaseSteps}
                            onClick={() => setShowBaseSteps(prev => !prev)}
                        >
                            {showBaseSteps ? <ChevronUpIcon/> : <ChevronDownIcon/>}
                            <span>Starter Bricks ({baseSteps.length})</span>
                        </button>

                        {showBaseSteps && (
                            <ol className='merge-steps-list base-list'>
                                {baseSteps.map((step, idx) => {
                                    const op = step.operation
                                    const thumb = thumbnails[op.operationId]
                                    const versionBg = getVersionColorHSL(op.versionId, versionColors, versions)
                                    const versionLabel = formatVersionSemVerLabel(op.versionId, versions, 'Starter')
                                    const summary = resolveOperationPlainSummary(op, partNameIndex)
                                    return (
                                        <li
                                            key={op.operationId}
                                            className={`merge-step-card is-base ${inspectedOpId === op.operationId ? 'selected' : ''}`}
                                            onClick={() => setInspectedOpId(op.operationId)}
                                        >
                                            <LazyObservedBlock operationId={op.operationId} onVisible={requestThumbnail} className='merge-step-inner'>
                                                <span className='merge-step-num'>#{idx + 1}</span>
                                                <div className='merge-thumb-box small'>
                                                    {thumb ? (
                                                        <img className='merge-thumb-img' src={thumb} alt={summary.headline}/>
                                                    ) : (
                                                        <div className='merge-thumb-placeholder'>
                                                            <EditorOperationIcon type={op.type}/>
                                                        </div>
                                                    )}
                                                </div>
                                                <div className='merge-step-info'>
                                                    <div className='merge-option-row'>
                                                        <span className='version label' style={{ backgroundColor: versionBg }}>
                                                            {versionLabel}
                                                        </span>
                                                        <span className='merge-op-type'>
                                                            <EditorOperationIcon type={op.type}/>
                                                            <span>{summary.headline}</span>
                                                        </span>
                                                        <UserPictureWidget userId={op.userId} class='icon small round'/>
                                                    </div>
                                                    <div className='merge-option-sub'>Starter brick (fixed)</div>
                                                </div>
                                            </LazyObservedBlock>
                                        </li>
                                    )
                                })}
                            </ol>
                        )}
                    </div>
                )}

                <div className='merge-group-section'>
                    <button
                        type='button'
                        className='merge-base-toggle'
                        aria-expanded={showCompatibleSteps}
                        onClick={() => setShowCompatibleSteps(prev => !prev)}
                    >
                        {showCompatibleSteps ? <ChevronUpIcon/> : <ChevronDownIcon/>}
                        <span>Matching Brick Changes ({activeCompatibleCount}/{compatibleStepsWithIndex.length} included)</span>
                    </button>

                    {showCompatibleSteps && (
                        compatibleStepsWithIndex.length === 0 ? (
                            <div className='merge-empty-state compact'>
                                <p>No separate matching edits found between these models.</p>
                            </div>
                        ) : (
                            <ol className='merge-steps-list'>
                                {compatibleStepsWithIndex.map(({ step, stepIndex }) => renderStepItem(step, stepIndex))}
                            </ol>
                        )
                    )}
                </div>

                {!onlyCompatibleInWizard && conflictStepsWithIndex.length > 0 && (
                    <div className='merge-group-section'>
                        <div className='merge-group-heading'>
                            <span>Choice Steps ({conflictStepsWithIndex.length})</span>
                        </div>
                        <ol className='merge-steps-list'>
                            {conflictStepsWithIndex.map(({ step, stepIndex }) => renderStepItem(step, stepIndex))}
                        </ol>
                    </div>
                )}
            </div>
        )
    }

    const renderGuidedWizardBody = () => {
        if (!mergePlan) {
            return null
        }
        return (
            <div className='merge-wizard-body'>
                <div className='merge-wizard-stepper' role='tablist' aria-label='Guided 3-step combine progress'>
                    <button
                        type='button'
                        role='tab'
                        aria-selected={wizardStep === 1}
                        className={`merge-wizard-pill ${wizardStep === 1 ? 'active' : wizardStep > 1 ? 'done' : ''}`}
                        onClick={() => setWizardStep(1)}
                    >
                        <span>1. Matching</span>
                    </button>
                    <button
                        type='button'
                        role='tab'
                        aria-selected={wizardStep === 2}
                        className={`merge-wizard-pill ${wizardStep === 2 ? 'active' : saveGate.allowed && wizardStep > 2 ? 'done' : ''}`}
                        onClick={() => setWizardStep(2)}
                    >
                        <span>2. Pick Choices</span>
                    </button>
                    <button
                        type='button'
                        role='tab'
                        aria-selected={wizardStep === 3}
                        className={`merge-wizard-pill ${wizardStep === 3 ? 'active' : ''}`}
                        onClick={() => setWizardStep(3)}
                    >
                        <span>3. Finish &amp; Save</span>
                    </button>
                </div>

                {wizardStep === 1 && (
                    <>
                        {renderCompatibleAndStepsPanel(true)}
                        <div className='merge-wizard-nav'>
                            <button
                                type='button'
                                className='button fill blue editor-icon-btn'
                                onClick={() => setWizardStep(2)}
                            >
                                <span>Next: Pick Choices</span>
                                <ChevronRightIcon/>
                            </button>
                        </div>
                    </>
                )}

                {wizardStep === 2 && (
                    <>
                        {renderConflictCards()}
                        <div className='merge-wizard-nav'>
                            <button
                                type='button'
                                className='button stroke gray editor-icon-btn'
                                onClick={() => setWizardStep(1)}
                            >
                                <ChevronLeftIcon/>
                                <span>Matching</span>
                            </button>
                            <button
                                type='button'
                                className='button fill blue editor-icon-btn'
                                onClick={() => setWizardStep(3)}
                            >
                                <span>Finish &amp; Save</span>
                                <ChevronRightIcon/>
                            </button>
                        </div>
                    </>
                )}

                {wizardStep === 3 && (
                    <div className='merge-review-checklist'>
                        <h3>Final Check</h3>
                        <ul className='merge-checklist-items'>
                            <li className={`merge-check-item ${saveGate.allowed ? 'ok' : 'warn'}`}>
                                {saveGate.allowed ? <CheckIcon/> : <ConflictIcon/>}
                                <div>
                                    <strong>Brick Choices</strong>
                                    <span>{friendlySaveStatus}</span>
                                </div>
                            </li>
                            <li className='merge-check-item ok'>
                                <CheckIcon/>
                                <div>
                                    <strong>Matching Changes</strong>
                                    <span>{activeCompatibleCount} of {compatibleStepsWithIndex.length} included ({activeBranchCount} active edits total)</span>
                                </div>
                            </li>
                            {mergeUvrStatus.totalVariants > 0 && (
                                <li className={`merge-check-item ${mergeUvrStatus.allValid ? 'ok' : 'warn'}`}>
                                    {mergeUvrStatus.allValid ? <CheckIcon/> : <ConflictIcon/>}
                                    <div>
                                        <strong>Model Variants Check</strong>
                                        <span>
                                            {mergeUvrStatus.validVariants} / {mergeUvrStatus.totalVariants} variants ready{mergeUvrStatus.allValid ? ' ✓' : ''}
                                        </span>
                                    </div>
                                </li>
                            )}
                        </ul>

                        <div className='merge-wizard-nav'>
                            <button
                                type='button'
                                className='button stroke gray editor-icon-btn'
                                onClick={() => setWizardStep(2)}
                            >
                                <ChevronLeftIcon/>
                                <span>Choices</span>
                            </button>
                            <button
                                type='button'
                                className='button fill green editor-icon-btn'
                                disabled={!saveGate.allowed}
                                title={saveGate.allowed ? 'Save combined model' : friendlySaveStatus}
                                onClick={() => {
                                    setSaveError(undefined)
                                    setSaveOpen(true)
                                }}
                            >
                                <SaveIcon/>
                                <span>Save Combined Model</span>
                            </button>
                        </div>
                    </div>
                )}
            </div>
        )
    }

    const focusedConflict = mergePlan && focusedConflictId
        ? mergePlan.conflicts.find(c => c.conflictId === focusedConflictId)
        : undefined

    const handleToggleLeft = () => {
        setLeftOpen(prev => {
            const next = !prev
            if (isCompact && next) {
                setRightOpen(false)
            }
            return next
        })
    }

    const handleToggleRight = () => {
        setRightOpen(prev => {
            const next = !prev
            if (isCompact && next) {
                setLeftOpen(false)
            }
            return next
        })
    }

    const handleCloseOverlays = () => {
        setLeftOpen(false)
        setRightOpen(false)
    }

    const topBar = (
        <>
            <div className='merge-toolbar-group'>
                <button
                    type='button'
                    className='button fill green editor-icon-btn'
                    title={saveGate.allowed ? 'Save combined model' : friendlySaveStatus}
                    aria-label={saveGate.allowed ? 'Save combined model' : friendlySaveStatus}
                    disabled={isLoading || Boolean(loadError) || !mergePlan || !saveGate.allowed}
                    onClick={() => {
                        setSaveError(undefined)
                        setSaveOpen(true)
                    }}
                >
                    <SaveIcon/>
                    <span className='merge-btn-label'>Save</span>
                    {activeBranchCount > 0 && (
                        <span className='merge-badge-count'>{activeBranchCount}</span>
                    )}
                </button>
                <button
                    type='button'
                    className='button fill white editor-icon-btn'
                    title='Undo last choice (Ctrl+Z)'
                    aria-label='Undo'
                    disabled={!canUndo || isLoading}
                    onClick={handleUndo}
                >
                    <UndoIcon/>
                </button>
                <button
                    type='button'
                    className='button fill white editor-icon-btn'
                    title='Redo choice (Ctrl+Y)'
                    aria-label='Redo'
                    disabled={!canRedo || isLoading}
                    onClick={handleRedo}
                >
                    <RedoIcon/>
                </button>
            </div>

            <div className='merge-version-pills' aria-label='Selected models'>
                {selectedVersions.map(ver => (
                    <span
                        key={ver.versionId}
                        className='merge-version-pill'
                        style={{ backgroundColor: `hsl(${versionColors[ver.versionId] ?? 240}, 50%, 46%)` }}
                    >
                        v{formatSemVer(ver)}
                    </span>
                ))}
            </div>

            <div className='merge-toolbar-spacer'/>

            {mergePlan && (
                <span className={`merge-status-pill ${!saveGate.allowed ? 'has-conflicts' : 'clean'}`}>
                    {!saveGate.allowed ? <ConflictIcon/> : <CheckIcon/>}
                    <span>
                        {!saveGate.allowed
                            ? `Need ${saveGate.openConflicts} choice${saveGate.openConflicts === 1 ? '' : 's'}`
                            : conflicts.length > 0
                                ? `${conflicts.length} picked ✓`
                                : 'Ready to save'}
                    </span>
                </span>
            )}
        </>
    )

    const leftSidebar = (
        <div className='merge-left-panel'>
            {mergePlan && (
                <>
                    <div className='merge-tabs-bar'>
                        <div className='merge-tabs' role='tablist' aria-label='Combine models views'>
                            <button
                                type='button'
                                role='tab'
                                aria-selected={!guidedMode && activeTab === 'conflicts'}
                                className={`merge-tab ${!guidedMode && activeTab === 'conflicts' ? 'active' : ''}`}
                                onClick={() => {
                                    setGuidedMode(false)
                                    setActiveTab('conflicts')
                                }}
                            >
                                <ConflictIcon/>
                                <span>Choices</span>
                                <span className='merge-tab-count'>{conflicts.length}</span>
                            </button>
                            <button
                                type='button'
                                role='tab'
                                aria-selected={!guidedMode && activeTab === 'steps'}
                                className={`merge-tab ${!guidedMode && activeTab === 'steps' ? 'active' : ''}`}
                                onClick={() => {
                                    setGuidedMode(false)
                                    setActiveTab('steps')
                                }}
                            >
                                <HistoryIcon/>
                                <span>Changes</span>
                                <span className='merge-tab-count'>{branchStepsWithIndex.length}</span>
                            </button>
                        </div>

                        <div className='merge-tabs-meta'>
                            <button
                                type='button'
                                className={`merge-chip ${guidedMode ? 'active' : ''}`}
                                title='Switch to Guided 3-Step Mode'
                                aria-pressed={guidedMode}
                                onClick={() => setGuidedMode(prev => !prev)}
                            >
                                <span>Guided 3-Step</span>
                            </button>
                            <button
                                type='button'
                                className={`merge-chip ${thumbnailsEnabled ? 'active' : ''}`}
                                title='Toggle brick preview thumbnails'
                                aria-pressed={thumbnailsEnabled}
                                onClick={() => setThumbnailsEnabled(prev => !prev)}
                            >
                                <span>{thumbnailsGenerating ? 'Rendering...' : thumbnailsEnabled ? 'Previews On' : 'Previews Off'}</span>
                            </button>
                        </div>
                    </div>

                    {mergeUvrStatus.totalVariants > 0 && (
                        <div className={`merge-uvr-strip ${mergeUvrStatus.allValid ? 'valid' : 'invalid'}`}>
                            <div className='merge-uvr-strip-head'>
                                <span className={`merge-uvr-badge ${mergeUvrStatus.allValid ? 'valid' : 'invalid'}`}>
                                    {`Variants: ${mergeUvrStatus.validVariants} / ${mergeUvrStatus.totalVariants} ready${mergeUvrStatus.allValid ? ' ✓' : ''}`}
                                </span>
                                {mergeUvrStatus.variants.length > 0 && (
                                    <button
                                        type='button'
                                        className='merge-uvr-details-toggle'
                                        aria-expanded={showVariantDetails}
                                        onClick={() => setShowVariantDetails(prev => !prev)}
                                    >
                                        <span>{showVariantDetails ? 'Hide variants' : 'Check variants'}</span>
                                        {showVariantDetails ? <ChevronUpIcon/> : <ChevronDownIcon/>}
                                    </button>
                                )}
                            </div>
                            {showVariantDetails && mergeUvrStatus.variants.length > 0 && (
                                <ul className='merge-uvr-variant-list'>
                                    {mergeUvrStatus.variants.map(variant => (
                                        <li key={variant.configId} className={`merge-uvr-variant-item ${variant.valid ? 'valid' : 'invalid'}`}>
                                            <span>{variant.label}</span>
                                            <span className='merge-uvr-variant-state'>
                                                {variant.valid ? 'Ready ✓' : variant.issues[0] || 'Needs adjustment'}
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>
                    )}
                </>
            )}

            {replayError && (
                <div className='merge-alert error' role='alert'>
                    <ConflictIcon/>
                    <span>{replayError}</span>
                    <button type='button' className='merge-alert-close' aria-label='Dismiss warning' onClick={() => setReplayError(undefined)}>
                        <AbortIcon/>
                    </button>
                </div>
            )}

            <div className='main merge-content'>
                {isLoading ? (
                    <div className='merge-empty-state'>
                        <p>Comparing models and preparing combine plan...</p>
                    </div>
                ) : loadError ? (
                    <div className='merge-empty-state error' role='alert'>
                        <ConflictIcon size={32}/>
                        <p>{loadError}</p>
                        <div className='merge-empty-actions'>
                            <button type='button' className='button fill blue editor-icon-btn' onClick={() => setReloadToken(prev => prev + 1)}>
                                <span>Retry</span>
                            </button>
                            <button type='button' className='button stroke gray editor-icon-btn' onClick={handleLeave}>
                                <BackIcon/>
                                <span>Go back</span>
                            </button>
                        </div>
                    </div>
                ) : mergePlan && guidedMode ? (
                    renderGuidedWizardBody()
                ) : mergePlan && activeTab === 'conflicts' ? (
                    <div className='merge-conflicts-panel'>
                        {renderConflictCards()}
                    </div>
                ) : mergePlan ? (
                    renderCompatibleAndStepsPanel(false)
                ) : null}
            </div>
        </div>
    )

    const rightSidebar = (
        <div className='merge-inspector-panel'>
            <div className='merge-inspector-header'>
                <h3>Merge Inspector</h3>
                {mergePlan && (
                    <span className={`merge-status-pill ${!saveGate.allowed ? 'has-conflicts' : 'clean'}`}>
                        {!saveGate.allowed
                            ? `${saveGate.openConflicts} open`
                            : 'Resolved ✓'}
                    </span>
                )}
            </div>

            <div className='merge-inspector-body'>
                {focusedConflict && mergePlan && (
                    <section className='merge-inspector-card'>
                        <div className='merge-inspector-card-head'>
                            <strong>
                                Choice #{conflicts.findIndex(c => c.conflictId === focusedConflict.conflictId) + 1}
                            </strong>
                            <span className={`merge-review-pill ${reviewedConflictIds.includes(focusedConflict.conflictId) ? 'reviewed' : ''}`}>
                                {reviewedConflictIds.includes(focusedConflict.conflictId) ? 'Picked ✓' : 'Needs decision'}
                            </span>
                        </div>
                        <p className='merge-inspector-sub'>
                            {Array.from(new Set(focusedConflict.types.map(t => humanizeOperationType(t)))).join(' vs ')}
                            {' · '}
                            {(() => {
                                const names = Array.from(new Set(
                                    focusedConflict.partIds
                                        .map(pid => partNameIndex.get(pid))
                                        .filter((name): name is string => Boolean(name))
                                        .map(name => getPlainPartLabel(name))
                                ))
                                return names.length > 0
                                    ? names.slice(0, 3).join(', ')
                                    : `${focusedConflict.partIds.length} brick(s)`
                            })()}
                        </p>
                        <div className='merge-inspector-actions'>
                            <button
                                type='button'
                                className={`merge-chip ${isolateIn3D ? 'active' : ''}`}
                                onClick={() => handleFocusIn3D(focusedConflict)}
                            >
                                Focus 3D
                            </button>
                            <button
                                type='button'
                                className='merge-chip'
                                onClick={() => handleResolveConflict(
                                    focusedConflict.conflictId,
                                    focusedConflict.operations.map(op => op.operationId)
                                )}
                            >
                                Keep All
                            </button>
                            <button
                                type='button'
                                className='merge-chip'
                                onClick={() => handleResolveConflict(focusedConflict.conflictId, [])}
                            >
                                Skip All
                            </button>
                        </div>
                    </section>
                )}

                {inspectedEntry && mergePlan ? (() => {
                    const { step, stepIndex } = inspectedEntry
                    const op = step.operation
                    const thumb = thumbnails[op.operationId]
                    const versionBg = getVersionColorHSL(op.versionId, versionColors, versions)
                    const versionLabel = formatVersionSemVerLabel(op.versionId, versions, step.isBase ? 'Starter' : 'Model')
                    const summary = resolveOperationPlainSummary(op, partNameIndex)
                    const prevStep = stepIndex > 0 ? mergePlan.steps[stepIndex - 1] : undefined
                    const nextStep = stepIndex < mergePlan.steps.length - 1 ? mergePlan.steps[stepIndex + 1] : undefined
                    const canMoveEarlier = Boolean(
                        !step.isBase &&
                        prevStep &&
                        !prevStep.isBase &&
                        (MOVE_INSIDE_VERSIONS || prevStep.sourceVersionId !== step.sourceVersionId)
                    )
                    const canMoveLater = Boolean(
                        !step.isBase &&
                        nextStep &&
                        !nextStep.isBase &&
                        (MOVE_INSIDE_VERSIONS || nextStep.sourceVersionId !== step.sourceVersionId)
                    )

                    return (
                        <section className='merge-inspector-card'>
                            <div className='merge-inspector-card-head'>
                                <span className='version label' style={{ backgroundColor: versionBg }}>
                                    {versionLabel}
                                </span>
                                <span className={`merge-review-pill ${step.disabled ? '' : 'reviewed'}`}>
                                    {step.disabled ? 'Excluded' : 'Included'}
                                </span>
                            </div>
                            <div className='merge-inspector-step-row'>
                                <div className='merge-thumb-box'>
                                    {thumb ? (
                                        <img className='merge-thumb-img' src={thumb} alt={summary.headline}/>
                                    ) : (
                                        <div className='merge-thumb-placeholder'>
                                            <EditorOperationIcon type={op.type}/>
                                        </div>
                                    )}
                                </div>
                                <div className='merge-inspector-step-meta'>
                                    <div className='merge-op-type'>
                                        <EditorOperationIcon type={op.type}/>
                                        <span>{summary.headline}</span>
                                    </div>
                                    <div className='merge-option-sub'>{summary.detail}</div>
                                    <div className='merge-inspector-author'>
                                        <UserPictureWidget userId={op.userId} class='icon small round'/>
                                        <span>Step #{stepIndex + 1}</span>
                                    </div>
                                </div>
                            </div>
                            {!step.isBase && (
                                <div className='merge-inspector-actions'>
                                    <button
                                        type='button'
                                        className={`button ${step.disabled ? 'fill lightgray' : 'fill blue'} editor-icon-btn`}
                                        onClick={() => handleToggleStep(step)}
                                    >
                                        {step.disabled ? <ShowIcon/> : <HideIcon/>}
                                        <span>{step.disabled ? 'Include' : 'Exclude'}</span>
                                    </button>
                                    <button
                                        type='button'
                                        className='button fill white editor-icon-btn'
                                        disabled={!canMoveEarlier}
                                        onClick={() => handleMoveStep(stepIndex, stepIndex - 1)}
                                    >
                                        <ArrowUpIcon/>
                                        <span>Move Earlier</span>
                                    </button>
                                    <button
                                        type='button'
                                        className='button fill white editor-icon-btn'
                                        disabled={!canMoveLater}
                                        onClick={() => handleMoveStep(stepIndex, stepIndex + 1)}
                                    >
                                        <ArrowDownIcon/>
                                        <span>Move Later</span>
                                    </button>
                                </div>
                            )}
                        </section>
                    )
                })() : !focusedConflict && (
                    <section className='merge-inspector-card'>
                        <p className='merge-inspector-sub'>
                            Select a choice card or change step to inspect details, toggle inclusion, or reorder operations.
                        </p>
                    </section>
                )}

                {mergePlan && (
                    <section className='merge-inspector-card'>
                        <div className='merge-inspector-card-head'>
                            <strong>Merge Summary</strong>
                        </div>
                        <dl className='merge-inspector-stats'>
                            <div>
                                <dt>Starter bricks</dt>
                                <dd>{mergePlan.baseCount}</dd>
                            </div>
                            <div>
                                <dt>Matching changes</dt>
                                <dd>{compatibleStepsWithIndex.length}</dd>
                            </div>
                            <div>
                                <dt>Included edits</dt>
                                <dd>{activeBranchCount}</dd>
                            </div>
                            <div>
                                <dt>Choices resolved</dt>
                                <dd>{conflicts.length - saveGate.openConflicts} / {conflicts.length}</dd>
                            </div>
                        </dl>
                    </section>
                )}

                {mergePlan && mergeUvrStatus.totalVariants > 0 && (
                    <section className='merge-inspector-card'>
                        <div className='merge-inspector-card-head'>
                            <strong>UVR Variants</strong>
                            <span className={`merge-uvr-badge ${mergeUvrStatus.allValid ? 'valid' : 'invalid'}`}>
                                {mergeUvrStatus.validVariants} / {mergeUvrStatus.totalVariants} ready
                            </span>
                        </div>
                        <ul className='merge-uvr-variant-list'>
                            {mergeUvrStatus.variants.map(variant => (
                                <li key={variant.configId} className={`merge-uvr-variant-item ${variant.valid ? 'valid' : 'invalid'}`}>
                                    <span>{variant.label}</span>
                                    <span className='merge-uvr-variant-state'>
                                        {variant.valid ? 'Ready ✓' : variant.issues[0] || 'Needs adjustment'}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </section>
                )}
            </div>
        </div>
    )

    const bottomBar = (
        <>
            <div className='border-layout-bottom-group'>
                <button
                    type='button'
                    className={`border-layout-toggle-btn${leftOpen ? ' active' : ''}`}
                    title='Toggle Choices & Steps sidebar'
                    aria-label='Toggle Choices & Steps sidebar'
                    aria-expanded={leftOpen}
                    onClick={handleToggleLeft}
                >
                    <HistoryIcon/>
                    <span>Choices &amp; Steps</span>
                </button>
            </div>

            <div className='border-layout-bottom-group'>
                <button
                    type='button'
                    className={`border-layout-toggle-btn${isolateIn3D ? ' active' : ''}`}
                    title='Focus selected brick in 3D view'
                    aria-pressed={isolateIn3D}
                    onClick={() => setIsolateIn3D(prev => !prev)}
                >
                    <ShowIcon/>
                    <span>{isolateIn3D ? 'Isolated' : 'Isolate 3D'}</span>
                </button>
                <button
                    type='button'
                    className='border-layout-toggle-btn'
                    title='Reset camera to fit combined model'
                    aria-label='Reset camera'
                    onClick={() => viewRef.current?.resetCamera()}
                >
                    <ResetCameraIcon/>
                    <span>Reset Camera</span>
                </button>
                {conflicts.length > 0 && (
                    <div className='merge-bottom-stepper'>
                        <button
                            type='button'
                            className='border-layout-toggle-btn'
                            title='Previous choice'
                            aria-label='Previous choice'
                            onClick={() => {
                                const prevIdx = focusedConflictIndex <= 0 ? conflicts.length - 1 : focusedConflictIndex - 1
                                handleInspectConflict(conflicts[prevIdx])
                            }}
                        >
                            <ChevronLeftIcon/>
                        </button>
                        <span className='merge-bottom-stepper-label'>
                            {saveGate.openConflicts > 0
                                ? `${saveGate.openConflicts} open`
                                : `${conflicts.length} resolved ✓`}
                        </span>
                        <button
                            type='button'
                            className='border-layout-toggle-btn'
                            title='Next choice'
                            aria-label='Next choice'
                            onClick={() => {
                                const nextIdx = focusedConflictIndex < 0 || focusedConflictIndex >= conflicts.length - 1 ? 0 : focusedConflictIndex + 1
                                handleInspectConflict(conflicts[nextIdx])
                            }}
                        >
                            <ChevronRightIcon/>
                        </button>
                    </div>
                )}
            </div>

            <div className='border-layout-bottom-group'>
                <button
                    type='button'
                    className={`border-layout-toggle-btn${rightOpen ? ' active' : ''}`}
                    title='Toggle Merge Inspector sidebar'
                    aria-label='Toggle Merge Inspector sidebar'
                    aria-expanded={rightOpen}
                    onClick={handleToggleRight}
                >
                    <PartIcon/>
                    <span>Inspector</span>
                </button>
            </div>
        </>
    )

    const overlay = (
        <>
            <EditorSaveModal
                isOpen={saveOpen}
                description={description}
                bump={bump}
                nextSemVer={nextSemVer}
                baseVersionLabel={baseVersionLabel}
                pendingOperationsCount={activeBranchCount}
                isSaving={isSaving}
                errorMessage={saveError}
                onDescriptionChange={setDescription}
                onBumpChange={setBump}
                onConfirmSave={handleConfirmSave}
                onCancel={() => setSaveOpen(false)}
            />
            <ConfirmDialog
                open={confirmLeaveOpen}
                onClose={() => setConfirmLeaveOpen(false)}
                onConfirm={handleConfirmLeave}
                tone='danger'
                title='Leave merge view?'
                message='You have unsaved choices. Go back without saving?'
                confirmLabel='Leave anyway'
                cancelLabel='Stay'
            />
        </>
    )

    return (
        <BorderLayout
            className='product-version-merge'
            topClassName='merge-toolbar'
            bottomClassName='merge-bottom-bar'
            topAriaLabel='Combine models toolbar'
            bottomAriaLabel='Combine models bottom toolbar'
            leftAriaLabel='Choices and changes sidebar'
            rightAriaLabel='Merge inspector sidebar'
            centerAriaLabel='Combined 3D model viewport'
            closeTitle='Back to models'
            closeAriaLabel='Back to models'
            isCompact={isCompact}
            leftOpen={leftOpen}
            rightOpen={rightOpen}
            onBackdropClick={handleCloseOverlays}
            onClose={handleLeave}
            topBar={topBar}
            bottomBar={bottomBar}
            leftSidebar={leftSidebar}
            rightSidebar={rightSidebar}
            overlay={overlay}
        >
            <div className='preview'>
                {mergedModel && (
                    <ModelView3D
                        ref={viewRef}
                        model={mergedModel}
                        update={modelLoadVersion}
                        gridRevision={sceneTick}
                        highlighted={highlightedPaths}
                        selected={selectedPaths}
                    />
                )}
            </div>
        </BorderLayout>
    )
}
