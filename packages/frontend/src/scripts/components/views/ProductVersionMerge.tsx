import * as React from 'react'
import { useLocation, useParams } from 'react-router'

import { Group, Material } from 'three'

import { FileClient, VersionClient } from 'productboard-client'
import { VersionRead } from 'productboard-common'
import {
    AbstractOperation,
    createMergePlan,
    disposeObjectResources,
    finalizeMergedOperations,
    formatSemVer,
    getVersionColorHSL,
    isEditableModelObject,
    MergeConflict,
    MergePlan,
    MergeStep,
    moveMergeStep,
    parseCustomLDrawDelta,
    renderPreparation,
    resolveMergeConflict,
    toggleMergeStep,
    updateGrid,
    validateVersionsForMerge
} from 'productboard-ldraw'

import { LoadingView } from './Loading'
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
import { render, renderCleanPreviewBlob } from '../../functions/render'
import { computeColor } from '../../functions/tree'
import { useAsyncHistory } from '../../hooks/history'
import { useVersions } from '../../hooks/list'
import { computeNextSemVer, OperationThumbnailMap, SemVerBump } from '../../hooks/useEditorOperations'
import { getMaterials, LDRAW_LOADER, MATERIAL_LOADING } from '../../loaders/ldraw'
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
    ResetCameraIcon,
    SaveIcon,
    ShowIcon
} from '../icons/EditorIcons'
import { ProductFooter, ProductFooterItem } from '../snippets/ProductFooter'
import { ModelView3D } from '../widgets/ModelView3D'
import { UserPictureWidget } from '../widgets/UserPicture'

import MergeIcon from '/src/images/merge.png'
import PartIcon from '/src/images/part.png'

const MOVE_INSIDE_VERSIONS = false

type MergeTab = 'conflicts' | 'steps'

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
    updateGrid(targetModel)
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
    const { hash } = useLocation()
    const { productId, versionId } = useParams<{ productId: string; versionId: string }>()
    const { goBack, push } = useAsyncHistory()

    const versions = useVersions(productId)
    const { setContextVersion } = React.useContext(VersionContext)
    const { contextUser } = React.useContext(UserContext)

    const viewRef = React.useRef<ModelView3D>(null)

    const versionIds = React.useMemo(
        () => (versionId || '').split('+').filter(Boolean),
        [versionId]
    )

    const selectedVersions = React.useMemo(() => {
        if (!versions) {
            return []
        }
        return versionIds
            .map(id => versions.find(v => v.versionId === id))
            .filter((v): v is VersionRead => Boolean(v))
    }, [versions, versionIds])

    const versionValidation = React.useMemo(() => {
        if (!versions) {
            return { valid: false as const, reason: undefined }
        }
        if (selectedVersions.length !== versionIds.length) {
            return {
                valid: false as const,
                reason: 'One or more selected versions could not be found in this product.'
            }
        }
        return validateVersionsForMerge(selectedVersions)
    }, [versions, selectedVersions, versionIds])

    const versionColors = React.useMemo(
        () => (versions ? computeColor(versions) : {}),
        [versions]
    )

    const [availableMaterials, setAvailableMaterials] = React.useState<Material[]>()
    const [mergePlan, setMergePlan] = React.useState<MergePlan | null>(null)
    const [mergedModel, setMergedModel] = React.useState<Group | undefined>(undefined)
    const [modelLoadVersion, setModelLoadVersion] = React.useState<number>(0)
    const [, setSceneTick] = React.useState<number>(0)

    const [isLoading, setIsLoading] = React.useState<boolean>(true)
    const [loadError, setLoadError] = React.useState<string>()
    const [replayError, setReplayError] = React.useState<string>()
    const [reloadToken, setReloadToken] = React.useState<number>(0)

    const [activeTab, setActiveTab] = React.useState<MergeTab>('conflicts')
    const [focusedConflictId, setFocusedConflictId] = React.useState<string>()
    const [inspectedOpId, setInspectedOpId] = React.useState<string>()
    const [isolateIn3D, setIsolateIn3D] = React.useState<boolean>(false)
    const [showBaseSteps, setShowBaseSteps] = React.useState<boolean>(false)
    const [reviewedConflictIds, setReviewedConflictIds] = React.useState<string[]>([])

    const [thumbnailsEnabled, setThumbnailsEnabled] = React.useState<boolean>(true)
    const [thumbnails, setThumbnails] = React.useState<OperationThumbnailMap>({})
    const [thumbnailsGenerating, setThumbnailsGenerating] = React.useState<boolean>(false)
    const [requestedThumbVersion, setRequestedThumbVersion] = React.useState<number>(0)

    const [saveOpen, setSaveOpen] = React.useState<boolean>(false)
    const [bump, setBump] = React.useState<SemVerBump>('minor')
    const [description, setDescription] = React.useState<string>('')
    const [isSaving, setIsSaving] = React.useState<boolean>(false)
    const [saveError, setSaveError] = React.useState<string>()

    // Refs for cancellation-safe async queues
    const mountedRef = React.useRef<boolean>(true)
    const mergedModelRef = React.useRef<Group | undefined>(undefined)
    const availableMaterialsRef = React.useRef<Material[] | undefined>(undefined)
    const mergePlanRef = React.useRef<MergePlan | null>(null)
    const thumbnailsRef = React.useRef<OperationThumbnailMap>({})
    const thumbnailsEnabledRef = React.useRef<boolean>(true)
    const requestedThumbIdsRef = React.useRef<Set<string>>(new Set())
    const activeThumbRunRef = React.useRef<number>(0)
    const replayQueueRef = React.useRef<Promise<void>>(Promise.resolve())
    const replayRunRef = React.useRef<number>(0)

    mergedModelRef.current = mergedModel
    availableMaterialsRef.current = availableMaterials
    mergePlanRef.current = mergePlan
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
        if (!versionValidation.valid) {
            setIsLoading(false)
            setMergePlan(null)
            return undefined
        }

        let exec = true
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

        ;(async () => {
            try {
                await MATERIAL_LOADING
                const deltaTexts = await Promise.all(
                    selectedVersions.map(async v => {
                        const buf = await FileClient.getFile(`${v.versionId}.${v.deltaType}`)
                        return new TextDecoder().decode(buf)
                    })
                )
                if (!exec) {
                    return
                }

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

                mergedModelRef.current = sceneModel
                setMergedModel(sceneModel)
                setMergePlan(plan)
                setModelLoadVersion(prev => prev + 1)
                setSceneTick(prev => prev + 1)

                const hasConflicts = plan.conflicts.length > 0
                setActiveTab(hasConflicts ? 'conflicts' : 'steps')
                const firstConflict = plan.conflicts[0]
                setFocusedConflictId(firstConflict?.conflictId)
                const lastActiveBranch = [...plan.steps].reverse().find(s => !s.disabled)
                setInspectedOpId(firstConflict?.operations[0]?.operationId || lastActiveBranch?.operation.operationId)
                setIsLoading(false)
            } catch (err) {
                if (exec) {
                    setLoadError(err instanceof Error ? err.message : 'Failed to load merge versions')
                    setIsLoading(false)
                }
            }
        })()

        return () => {
            exec = false
        }
    }, [versions, versionValidation.valid, versionId, reloadToken])

    // Auto-request thumbnails for all operations inside the currently focused conflict
    React.useEffect(() => {
        if (!mergePlan || !focusedConflictId || activeTab !== 'conflicts') {
            return
        }
        const conflict = mergePlan.conflicts.find(c => c.conflictId === focusedConflictId)
        if (!conflict) {
            return
        }
        for (const op of conflict.operations) {
            requestThumbnail(op.operationId)
        }
    }, [mergePlan, focusedConflictId, activeTab, requestThumbnail])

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
    const applyPlanTransition = React.useCallback((updater: (current: MergePlan) => MergePlan) => {
        const previousPlan = mergePlanRef.current
        const activeModel = mergedModelRef.current
        if (!previousPlan || !activeModel) {
            return
        }

        const nextPlan = updater(previousPlan)
        if (nextPlan === previousPlan) {
            return
        }

        const changedFrom = findFirstChangedStepIndex(previousPlan.steps, nextPlan.steps)
        const preservedThumbnails: OperationThumbnailMap = {}
        for (let i = 0; i < changedFrom; i++) {
            const id = nextPlan.steps[i].operation.operationId
            if (thumbnailsRef.current[id]) {
                preservedThumbnails[id] = thumbnailsRef.current[id]
            }
        }

        activeThumbRunRef.current += 1
        thumbnailsRef.current = preservedThumbnails
        setThumbnails(preservedThumbnails)
        setThumbnailsGenerating(false)
        setReplayError(undefined)
        setMergePlan(nextPlan)
        mergePlanRef.current = nextPlan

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
                    setReplayError(
                        err instanceof Error
                            ? `Action reverted because the resulting operation sequence is invalid: ${err.message}`
                            : 'Action reverted because the resulting operation sequence could not be replayed.'
                    )
                    setSceneTick(prev => prev + 1)
                }
            }
        }, async () => undefined)
    }, [])

    function handleResolveConflict(conflictId: string, keepOperationIds: string[], focusOpId?: string) {
        setReviewedConflictIds(prev => (prev.includes(conflictId) ? prev : [...prev, conflictId]))
        setFocusedConflictId(conflictId)
        if (focusOpId) {
            setInspectedOpId(focusOpId)
        }
        applyPlanTransition(plan => resolveMergeConflict(plan, conflictId, keepOperationIds))
    }

    function handleToggleStep(step: MergeStep) {
        setInspectedOpId(step.operation.operationId)
        if (step.conflictId) {
            setReviewedConflictIds(prev => (prev.includes(step.conflictId) ? prev : [...prev, step.conflictId]))
        }
        applyPlanTransition(plan => toggleMergeStep(plan, step.operation.operationId, step.disabled))
    }

    function handleMoveStep(fromIndex: number, toIndex: number) {
        const moving = mergePlan?.steps[fromIndex]
        if (moving) {
            setInspectedOpId(moving.operation.operationId)
        }
        applyPlanTransition(plan => moveMergeStep(plan, fromIndex, toIndex, MOVE_INSIDE_VERSIONS))
    }

    function handleInspectConflict(conflict: MergeConflict) {
        setFocusedConflictId(conflict.conflictId)
        const primary = conflict.operations[0]
        if (primary) {
            setInspectedOpId(primary.operationId)
        }
    }

    async function handleFocusIn3D(conflict: MergeConflict) {
        handleInspectConflict(conflict)
        setIsolateIn3D(true)
        if (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(max-width: 70em)').matches && hash !== '#model') {
            await push('#model')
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

    async function handleConfirmSave() {
        if (!mergePlan || !versions) {
            return
        }
        if (!contextUser) {
            setSaveError('Please sign in to save the merged version.')
            return
        }
        if (!description.trim()) {
            setSaveError('Please enter a version description.')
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
            setContextVersion(newVers)
            await goBack()
        } catch (err) {
            setSaveError(err instanceof Error ? err.message : 'Failed to save merged version')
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
        if (activeTab === 'conflicts' && focusedConflictId) {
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
    }, [mergePlan, activeTab, focusedConflictId, inspectedOpId])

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

    const footerItems: ProductFooterItem[] = [
        { text: 'Merge view', image: MergeIcon, hash: '' },
        { text: 'Model view', image: PartIcon, hash: '#model' }
    ]

    if (!versions) {
        return <LoadingView/>
    }

    if (!versionValidation.valid) {
        return (
            <main className='view product-version-merge merge-guard-view'>
                <div className='merge-guard-card' role='alert'>
                    <ConflictIcon size={36}/>
                    <h2>Cannot Merge Selected Versions</h2>
                    <p>{versionValidation.reason || 'Select at least two versions created with the 3D editor.'}</p>
                    <button type='button' className='button fill green editor-icon-btn' onClick={() => void goBack()}>
                        <AbortIcon/>
                        <span>Back to versions</span>
                    </button>
                </div>
            </main>
        )
    }

    const baseSteps = mergePlan ? mergePlan.steps.filter(step => step.isBase) : []
    const branchStepsWithIndex = mergePlan
        ? mergePlan.steps
            .map((step, stepIndex) => ({ step, stepIndex }))
            .filter(entry => !entry.step.isBase)
        : []
    const activeBranchCount = branchStepsWithIndex.filter(entry => !entry.step.disabled).length
    const conflicts = mergePlan ? mergePlan.conflicts : []
    const focusedConflictIndex = focusedConflictId
        ? conflicts.findIndex(c => c.conflictId === focusedConflictId)
        : -1
    const baseVersionLabel = selectedVersions.map(v => formatSemVer(v)).join(' + ')

    return (
        <>
            <main className={`view product-version-merge sidebar ${!hash ? 'hidden' : 'visible'}`}>
                <div className='mergeData'>
                    <header className='merge-toolbar' role='toolbar' aria-label='Version merge toolbar'>
                        <div className='merge-toolbar-group'>
                            <button
                                type='button'
                                className='button fill green editor-icon-btn'
                                title='Save merged version'
                                aria-label='Save merged version'
                                disabled={isLoading || Boolean(loadError) || !mergePlan}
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
                                className='button fill red editor-icon-btn'
                                title='Abort merging and leave merger without saving'
                                aria-label='Abort merging and leave merger without saving'
                                onClick={() => void goBack()}
                            >
                                <AbortIcon/>
                            </button>
                        </div>

                        <div className='merge-version-pills' aria-label='Selected versions'>
                            {selectedVersions.map(ver => (
                                <span
                                    key={ver.versionId}
                                    className='merge-version-pill'
                                    style={{ backgroundColor: `hsl(${versionColors[ver.versionId] ?? 240}, 50%, 46%)` }}
                                >
                                    {formatSemVer(ver)}
                                </span>
                            ))}
                        </div>

                        <div className='merge-toolbar-spacer'/>

                        {mergePlan && (
                            <span className={`merge-status-pill ${conflicts.length > 0 ? 'has-conflicts' : 'clean'}`}>
                                {conflicts.length > 0 ? <ConflictIcon/> : <CheckIcon/>}
                                <span>
                                    {conflicts.length > 0
                                        ? `${conflicts.length} conflict${conflicts.length === 1 ? '' : 's'}`
                                        : 'No conflicts'}
                                </span>
                            </span>
                        )}
                    </header>

                    {mergePlan && (
                        <div className='merge-tabs-bar'>
                            <div className='merge-tabs' role='tablist' aria-label='Merge workbench tabs'>
                                <button
                                    type='button'
                                    role='tab'
                                    aria-selected={activeTab === 'conflicts'}
                                    className={`merge-tab ${activeTab === 'conflicts' ? 'active' : ''}`}
                                    onClick={() => setActiveTab('conflicts')}
                                >
                                    <ConflictIcon/>
                                    <span>Conflicts</span>
                                    <span className='merge-tab-count'>{conflicts.length}</span>
                                </button>
                                <button
                                    type='button'
                                    role='tab'
                                    aria-selected={activeTab === 'steps'}
                                    className={`merge-tab ${activeTab === 'steps' ? 'active' : ''}`}
                                    onClick={() => setActiveTab('steps')}
                                >
                                    <HistoryIcon/>
                                    <span>All Steps</span>
                                    <span className='merge-tab-count'>{branchStepsWithIndex.length}</span>
                                </button>
                            </div>

                            <div className='merge-tabs-meta'>
                                <button
                                    type='button'
                                    className={`merge-chip ${thumbnailsEnabled ? 'active' : ''}`}
                                    title='Toggle lazy thumbnail preview rendering'
                                    aria-pressed={thumbnailsEnabled}
                                    onClick={() => setThumbnailsEnabled(prev => !prev)}
                                >
                                    <span>{thumbnailsGenerating ? 'Rendering...' : thumbnailsEnabled ? 'Previews On' : 'Previews Off'}</span>
                                </button>
                            </div>
                        </div>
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
                                <p>Analyzing branch deltas and building merge plan...</p>
                            </div>
                        ) : loadError ? (
                            <div className='merge-empty-state error' role='alert'>
                                <ConflictIcon size={32}/>
                                <p>{loadError}</p>
                                <div className='merge-empty-actions'>
                                    <button type='button' className='button fill blue editor-icon-btn' onClick={() => setReloadToken(prev => prev + 1)}>
                                        <span>Retry</span>
                                    </button>
                                    <button type='button' className='button stroke gray editor-icon-btn' onClick={() => void goBack()}>
                                        <BackIcon/>
                                        <span>Go back</span>
                                    </button>
                                </div>
                            </div>
                        ) : mergePlan && activeTab === 'conflicts' ? (
                            <div className='merge-conflicts-panel'>
                                {conflicts.length === 0 ? (
                                    <div className='merge-empty-state clean'>
                                        <CheckIcon size={32}/>
                                        <h3>All branch changes are compatible</h3>
                                        <p>
                                            {mergePlan.baseCount} shared base step{mergePlan.baseCount === 1 ? '' : 's'} and {branchStepsWithIndex.length} branch change{branchStepsWithIndex.length === 1 ? '' : 's'} merged without conflicts.
                                        </p>
                                        <button type='button' className='button fill blue editor-icon-btn' onClick={() => setActiveTab('steps')}>
                                            <HistoryIcon/>
                                            <span>Inspect all steps</span>
                                        </button>
                                    </div>
                                ) : (
                                    <>
                                        <div className='merge-conflict-nav'>
                                            <span className='merge-conflict-progress'>
                                                {reviewedConflictIds.length} of {conflicts.length} reviewed
                                            </span>
                                            {conflicts.length > 1 && (
                                                <div className='merge-conflict-stepper'>
                                                    <button
                                                        type='button'
                                                        className='button fill lightgray editor-icon-btn'
                                                        title='Previous conflict'
                                                        aria-label='Previous conflict'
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
                                                        title='Next conflict'
                                                        aria-label='Next conflict'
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

                                                return (
                                                    <section
                                                        key={conflict.conflictId}
                                                        className={`merge-conflict-card ${isFocused ? 'focused' : ''}`}
                                                        onClick={() => handleInspectConflict(conflict)}
                                                    >
                                                        <div className='merge-conflict-card-head'>
                                                            <div className='merge-conflict-title-group'>
                                                                <span className='merge-conflict-index'>Conflict #{conflictIdx + 1}</span>
                                                                <span className='merge-conflict-types'>{conflict.types.join(' vs ')}</span>
                                                                <span className='merge-conflict-parts'>
                                                                    {conflict.partIds.length} part{conflict.partIds.length === 1 ? '' : 's'}
                                                                </span>
                                                                <span className={`merge-review-pill ${isReviewed ? 'reviewed' : ''}`}>
                                                                    {isReviewed ? 'Reviewed' : `${keptCount} kept`}
                                                                </span>
                                                            </div>
                                                            <div className='merge-conflict-quick-actions'>
                                                                <button
                                                                    type='button'
                                                                    className={`merge-chip ${isFocused && isolateIn3D ? 'active' : ''}`}
                                                                    title='Focus affected part(s) in 3D view'
                                                                    onClick={event => {
                                                                        event.stopPropagation()
                                                                        void handleFocusIn3D(conflict)
                                                                    }}
                                                                >
                                                                    <span>Focus 3D</span>
                                                                </button>
                                                                <button
                                                                    type='button'
                                                                    className='merge-chip'
                                                                    title='Keep all competing operations in sequence'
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
                                                                    title='Disable all operations in this conflict'
                                                                    onClick={event => {
                                                                        event.stopPropagation()
                                                                        handleResolveConflict(conflict.conflictId, [])
                                                                    }}
                                                                >
                                                                    <span>Disable All</span>
                                                                </button>
                                                            </div>
                                                        </div>

                                                        <div className='merge-conflict-options'>
                                                            {conflictSteps.map(step => {
                                                                const op = step.operation
                                                                const thumb = thumbnails[op.operationId]
                                                                const isKept = !step.disabled
                                                                const versionBg = getVersionColorHSL(op.versionId, versionColors, versions)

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
                                                                                    <img className='merge-thumb-img' src={thumb} alt={`${op.type} preview`}/>
                                                                                ) : (
                                                                                    <div className='merge-thumb-placeholder'>
                                                                                        <EditorOperationIcon type={op.type}/>
                                                                                    </div>
                                                                                )}
                                                                            </div>
                                                                            <div className='merge-option-meta'>
                                                                                <div className='merge-option-row'>
                                                                                    <span className='version label' style={{ backgroundColor: versionBg }}>
                                                                                        {op.versionId || 'merge'}
                                                                                    </span>
                                                                                    <span className='merge-op-type'>
                                                                                        <EditorOperationIcon type={op.type}/>
                                                                                        <span>{op.type}</span>
                                                                                    </span>
                                                                                    <UserPictureWidget userId={op.userId} class='icon small round'/>
                                                                                </div>
                                                                                <div className='merge-option-sub'>
                                                                                    Parts: {op.getIds().join(', ') || 'none'}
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
                                                                                <span>{isKept ? 'Kept' : `Keep ${op.versionId || ''}`}</span>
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
                                )}
                            </div>
                        ) : mergePlan ? (
                            <div className='merge-steps-panel'>
                                <div className='merge-summary-bar'>
                                    <span>Base: <strong>{mergePlan.baseCount}</strong></span>
                                    <span>Branch edits: <strong>{branchStepsWithIndex.length}</strong></span>
                                    <span>Active: <strong>{activeBranchCount}</strong></span>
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
                                            <span>Unchangeable base ancestor operations ({baseSteps.length})</span>
                                        </button>

                                        {showBaseSteps && (
                                            <ol className='merge-steps-list base-list'>
                                                {baseSteps.map((step, idx) => {
                                                    const op = step.operation
                                                    const thumb = thumbnails[op.operationId]
                                                    const versionBg = getVersionColorHSL(op.versionId, versionColors, versions)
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
                                                                        <img className='merge-thumb-img' src={thumb} alt={`${op.type} preview`}/>
                                                                    ) : (
                                                                        <div className='merge-thumb-placeholder'>
                                                                            <EditorOperationIcon type={op.type}/>
                                                                        </div>
                                                                    )}
                                                                </div>
                                                                <div className='merge-step-info'>
                                                                    <div className='merge-option-row'>
                                                                        <span className='version label' style={{ backgroundColor: versionBg }}>
                                                                            {op.versionId || 'base'}
                                                                        </span>
                                                                        <span className='merge-op-type'>
                                                                            <EditorOperationIcon type={op.type}/>
                                                                            <span>{op.type}</span>
                                                                        </span>
                                                                        <UserPictureWidget userId={op.userId} class='icon small round'/>
                                                                    </div>
                                                                    <div className='merge-option-sub'>Base ancestor (locked)</div>
                                                                </div>
                                                            </LazyObservedBlock>
                                                        </li>
                                                    )
                                                })}
                                            </ol>
                                        )}
                                    </div>
                                )}

                                {branchStepsWithIndex.length === 0 ? (
                                    <div className='merge-empty-state'>
                                        <p>No diverging branch operations found between selected versions.</p>
                                    </div>
                                ) : (
                                    <ol className='merge-steps-list'>
                                        {branchStepsWithIndex.map(({ step, stepIndex }) => {
                                            const op = step.operation
                                            const thumb = thumbnails[op.operationId]
                                            const versionBg = getVersionColorHSL(op.versionId, versionColors, versions)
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
                                                                <img className='merge-thumb-img' src={thumb} alt={`${op.type} preview`}/>
                                                            ) : (
                                                                <div className='merge-thumb-placeholder'>
                                                                    <EditorOperationIcon type={op.type}/>
                                                                </div>
                                                            )}
                                                        </div>
                                                        <div className='merge-step-info'>
                                                            <div className='merge-option-row'>
                                                                <span className='version label' style={{ backgroundColor: versionBg }}>
                                                                    {op.versionId || 'merge'}
                                                                </span>
                                                                <span className='merge-op-type'>
                                                                    <EditorOperationIcon type={op.type}/>
                                                                    <span>{op.type}</span>
                                                                </span>
                                                                <UserPictureWidget userId={op.userId} class='icon small round'/>
                                                                {step.isConflict && step.conflictId && (
                                                                    <button
                                                                        type='button'
                                                                        className='merge-conflict-jump'
                                                                        title='Jump to conflict resolution card'
                                                                        onClick={event => {
                                                                            event.stopPropagation()
                                                                            setFocusedConflictId(step.conflictId)
                                                                            setActiveTab('conflicts')
                                                                        }}
                                                                    >
                                                                        <ConflictIcon/>
                                                                        <span>Conflict</span>
                                                                    </button>
                                                                )}
                                                            </div>
                                                            <div className='merge-option-sub'>
                                                                Parts: {op.getIds().join(', ') || 'none'}
                                                            </div>
                                                        </div>
                                                        <div className='merge-step-actions' onClick={event => event.stopPropagation()}>
                                                            <button
                                                                type='button'
                                                                className='button fill white editor-icon-btn'
                                                                title='Move operation earlier'
                                                                aria-label='Move operation earlier'
                                                                disabled={!canMoveEarlier}
                                                                onClick={() => handleMoveStep(stepIndex, stepIndex - 1)}
                                                            >
                                                                <ArrowUpIcon/>
                                                            </button>
                                                            <button
                                                                type='button'
                                                                className='button fill white editor-icon-btn'
                                                                title='Move operation later'
                                                                aria-label='Move operation later'
                                                                disabled={!canMoveLater}
                                                                onClick={() => handleMoveStep(stepIndex, stepIndex + 1)}
                                                            >
                                                                <ArrowDownIcon/>
                                                            </button>
                                                            <button
                                                                type='button'
                                                                className={`button ${step.disabled ? 'fill lightgray' : 'fill blue'} editor-icon-btn`}
                                                                title={step.disabled ? 'Enable operation' : 'Disable operation'}
                                                                aria-label={step.disabled ? 'Enable operation' : 'Disable operation'}
                                                                aria-pressed={!step.disabled}
                                                                onClick={() => handleToggleStep(step)}
                                                            >
                                                                {step.disabled ? <ShowIcon/> : <HideIcon/>}
                                                            </button>
                                                        </div>
                                                    </LazyObservedBlock>
                                                </li>
                                            )
                                        })}
                                    </ol>
                                )}
                            </div>
                        ) : null}
                    </div>
                </div>

                <div className='preview'>
                    {mergedModel && (
                        <ModelView3D
                            ref={viewRef}
                            model={mergedModel}
                            update={modelLoadVersion}
                            highlighted={highlightedPaths}
                            selected={selectedPaths}
                        />
                    )}

                    <div className='merge-preview-hud'>
                        <button
                            type='button'
                            className={`button ${isolateIn3D ? 'fill blue' : 'fill white'} editor-icon-btn`}
                            title='Isolate selected conflict/step parts in 3D view'
                            aria-pressed={isolateIn3D}
                            onClick={() => setIsolateIn3D(prev => !prev)}
                        >
                            <ConflictIcon/>
                            <span className='merge-btn-label'>{isolateIn3D ? 'Isolated' : 'Isolate 3D'}</span>
                        </button>
                        <button
                            type='button'
                            className='button fill white editor-icon-btn'
                            title='Reset camera to fit merged model'
                            aria-label='Reset camera'
                            onClick={() => viewRef.current?.resetCamera()}
                        >
                            <ResetCameraIcon/>
                        </button>
                    </div>
                </div>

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
            </main>
            <ProductFooter items={footerItems}/>
        </>
    )
}
