import * as React from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { Group } from 'three'

import { VersionRead } from 'productboard-common'
import { getVersionColorHSL } from 'productboard-ldraw'

import { clampSplitRatio } from './ProductVersionCompareContent'
import { formatVersionTag, orderVersionsChronological } from './ProductVersionContent'
import { ProductVersionMergeModal } from './ProductVersionMergeModal'
import {
    canMoveMergeStep,
    formatVersionSemVerLabel,
    getAdjacentConflictIndex,
    MergeReferenceKey,
    MergeUrlSelectionResult,
    pickDefaultMergeReference,
    resolveOperationPlainSummary
} from '../../functions/mergeHelpers'
import { getPlainPartLabel, humanizeOperationType } from '../../functions/plainLabels'
import { computeColor } from '../../functions/tree'
import { MergeSessionActions, MergeSessionState } from '../../hooks/useMergeSession'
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
import { BorderLayout } from '../layout/BorderLayout'
import { MergeChoiceCard, MergeFinalCheck, MergeStepCard, MergeThumb } from '../merge/MergeCards'
import { ModelTreeDiff } from '../widgets/ModelTreeDiff'

export type MergeViewMode = 'result' | 'split'

export interface ProductVersionMergeContentProps {
    productId: string
    versions: VersionRead[]
    isCompact: boolean
    selection: MergeUrlSelectionResult
    session?: MergeSessionState
    actions: MergeSessionActions
    initialShowAllSteps?: boolean
    initialViewMode?: MergeViewMode
    referenceKey?: MergeReferenceKey
    onReferenceKeyChange?: (key: MergeReferenceKey) => void
    onReferenceNeededChange?: (needed: boolean) => void
    initialModels?: { result?: Group; reference?: Group }
    resultModel?: Group
    referenceModel?: Group
    renderViewport?: (params: { viewMode: MergeViewMode; splitRatio: number }) => React.ReactNode
    renderModelTreeDiff?: (params: { modelA?: Group; modelB?: Group; labelA: string; labelB: string }) => React.ReactNode
    targetPickerOpen?: boolean
    onOpenTargetPicker?: () => void
    onCloseTargetPicker?: () => void
    onSelectTarget?: (source: VersionRead, target: VersionRead) => void
    onRequestSave: () => void
    onResetCamera?: () => void
    onLeave: () => void
    overlay?: React.ReactNode
}

export const ProductVersionMergeContent: React.FC<ProductVersionMergeContentProps> = ({
    versions,
    isCompact,
    selection,
    session,
    actions,
    initialShowAllSteps = false,
    initialViewMode = 'result',
    referenceKey,
    onReferenceKeyChange,
    onReferenceNeededChange,
    initialModels,
    resultModel,
    referenceModel,
    renderViewport,
    renderModelTreeDiff,
    targetPickerOpen,
    onOpenTargetPicker,
    onCloseTargetPicker,
    onSelectTarget,
    onRequestSave,
    onResetCamera,
    onLeave,
    overlay
}) => {
    const visibleVersions = useMemo(
        () => versions.filter(v => !v.deleted),
        [versions]
    )
    const chronologicalVersions = useMemo(
        () => orderVersionsChronological(visibleVersions),
        [visibleVersions]
    )
    const versionColors = useMemo(
        () => computeColor(chronologicalVersions),
        [chronologicalVersions]
    )

    const [leftOpen, setLeftOpen] = useState<boolean>(() => !isCompact)
    const [rightOpen, setRightOpen] = useState<boolean>(() => !isCompact)
    const [viewMode, setViewMode] = useState<MergeViewMode>(initialViewMode)
    const [splitRatio, setSplitRatio] = useState<number>(0.5)
    const [isDraggingSplit, setIsDraggingSplit] = useState<boolean>(false)
    const [showBaseSteps, setShowBaseSteps] = useState<boolean>(false)
    const [showCompatibleSteps, setShowCompatibleSteps] = useState<boolean>(true)
    const [showAllSteps, setShowAllSteps] = useState<boolean>(initialShowAllSteps)
    const [localTargetPickerOpen, setLocalTargetPickerOpen] = useState<boolean>(false)
    const splitStageRef = useRef<HTMLDivElement | null>(null)

    useEffect(() => {
        setLeftOpen(!isCompact)
        setRightOpen(!isCompact)
    }, [isCompact])

    useEffect(() => {
        onReferenceNeededChange?.(selection.valid && (viewMode === 'split' || rightOpen))
    }, [selection.valid, viewMode, rightOpen, onReferenceNeededChange])

    const updateSplitFromClientX = useCallback((clientX: number) => {
        const stageEl = splitStageRef.current
        if (!stageEl) {
            return
        }
        const rect = stageEl.getBoundingClientRect()
        if (rect.width <= 0) {
            return
        }
        setSplitRatio(clampSplitRatio((clientX - rect.left) / rect.width))
    }, [])

    useEffect(() => {
        if (!isDraggingSplit) {
            return undefined
        }
        const handlePointerMove = (event: PointerEvent) => {
            updateSplitFromClientX(event.clientX)
        }
        const stopDragging = () => {
            setIsDraggingSplit(false)
        }
        window.addEventListener('pointermove', handlePointerMove)
        window.addEventListener('pointerup', stopDragging)
        window.addEventListener('pointercancel', stopDragging)
        return () => {
            window.removeEventListener('pointermove', handlePointerMove)
            window.removeEventListener('pointerup', stopDragging)
            window.removeEventListener('pointercancel', stopDragging)
        }
    }, [isDraggingSplit, updateSplitFromClientX])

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

    const handleFocusIn3D = (conflictId: string) => {
        actions.focusIn3D(conflictId)
        if (isCompact) {
            setLeftOpen(false)
            setRightOpen(false)
        } else {
            onResetCamera?.()
        }
    }

    const openTargetPicker = () => {
        if (onOpenTargetPicker) {
            onOpenTargetPicker()
        } else {
            setLocalTargetPickerOpen(true)
        }
    }

    const closeTargetPicker = () => {
        if (onCloseTargetPicker) {
            onCloseTargetPicker()
        } else {
            setLocalTargetPickerOpen(false)
        }
    }

    if (!selection.valid) {
        const singleSource = selection.singleSourceCandidate
        const effectiveTargetPickerOpen = targetPickerOpen ?? localTargetPickerOpen
        const guardModalProps: React.ComponentProps<typeof ProductVersionMergeModal> | undefined = singleSource
            ? {
                isOpen: effectiveTargetPickerOpen,
                sourceVersion: singleSource,
                versions: visibleVersions,
                onConfirm: (source, target) => {
                    closeTargetPicker()
                    onSelectTarget?.(source, target)
                },
                onClose: closeTargetPicker
            }
            : undefined

        return (
            <BorderLayout
                className='product-version-merge merge-guard-view'
                isCompact={isCompact}
                leftOpen={false}
                rightOpen={false}
                overlay={guardModalProps ? <ProductVersionMergeModal {...guardModalProps}/> : undefined}
            >
                <div className='merge-guard-card' role='alert'>
                    <ConflictIcon size={36}/>
                    <h2>{singleSource ? 'Choose a second model to combine' : 'Cannot Combine Selected Models'}</h2>
                    <p>
                        {selection.reason || 'Select two brick models created with the 3D editor to combine them.'}
                    </p>
                    <div className='merge-guard-actions'>
                        {singleSource && (
                            <button
                                type='button'
                                className='button fill green editor-icon-btn'
                                onClick={openTargetPicker}
                            >
                                <MergeIcon/>
                                <span>Choose Target Model</span>
                            </button>
                        )}
                        <button
                            type='button'
                            className={singleSource ? 'button stroke gray editor-icon-btn' : 'button fill green editor-icon-btn'}
                            onClick={onLeave}
                        >
                            <BackIcon/>
                            <span>Back to models</span>
                        </button>
                    </div>
                </div>
            </BorderLayout>
        )
    }

    const plan = session?.plan ?? null
    const conflicts = plan ? plan.conflicts : []
    const baseSteps = plan ? plan.steps.filter(step => step.isBase) : []
    const branchStepsWithIndex = plan
        ? plan.steps
            .map((step, stepIndex) => ({ step, stepIndex }))
            .filter(entry => !entry.step.isBase)
        : []
    const compatibleStepsWithIndex = branchStepsWithIndex.filter(entry => !entry.step.isConflict)
    const conflictStepsWithIndex = branchStepsWithIndex.filter(entry => entry.step.isConflict)
    const activeCompatibleCount = compatibleStepsWithIndex.filter(entry => !entry.step.disabled).length
    const focusedConflictIndex = session?.focusedConflictId
        ? conflicts.findIndex(c => c.conflictId === session.focusedConflictId)
        : -1
    const focusedConflict = plan && session?.focusedConflictId
        ? conflicts.find(c => c.conflictId === session.focusedConflictId)
        : undefined
    const inspectedEntry = (() => {
        if (!plan || !session?.inspectedOpId) {
            return undefined
        }
        const idx = plan.steps.findIndex(s => s.operation.operationId === session.inspectedOpId)
        return idx >= 0 ? { step: plan.steps[idx], stepIndex: idx } : undefined
    })()

    const saveGate = session?.saveGate ?? {
        allowed: false,
        totalConflicts: 0,
        reviewedConflicts: 0,
        openConflicts: 0,
        statusLabel: 'Loading...'
    }

    const activeReferenceKey = referenceKey ?? pickDefaultMergeReference(selection.selectedVersions, plan?.baseCount ?? 0)
    const matchedRefVersion = activeReferenceKey === 'start'
        ? undefined
        : (selection.selectedVersions.find(v => v.versionId === activeReferenceKey)
            ?? visibleVersions.find(v => v.versionId === activeReferenceKey))
    const refLabel = activeReferenceKey === 'start'
        ? 'Start'
        : (matchedRefVersion ? formatVersionTag(matchedRefVersion) : 'Reference')

    const effectiveResultModel = resultModel ?? initialModels?.result
    const effectiveReferenceModel = referenceModel ?? initialModels?.reference
    const currentStage = session?.stage ?? 'choices'
    const partNameIndex = session?.partNameIndex ?? new Map<string, string>()

    const handleJumpToConflict = (conflictId: string) => {
        actions.focusConflict(conflictId)
        actions.setStage('choices')
    }

    const renderMatchingStage = () => {
        if (!plan || !session) {
            return null
        }
        return (
            <div className='merge-steps-panel'>
                {baseSteps.length > 0 && (
                    <div className='merge-base-section'>
                        <button
                            type='button'
                            className='merge-base-toggle'
                            aria-expanded={showBaseSteps}
                            onClick={() => setShowBaseSteps(prev => !prev)}
                        >
                            {showBaseSteps ? <ChevronUpIcon/> : <ChevronDownIcon/>}
                            <span>Starter parts ({baseSteps.length})</span>
                        </button>

                        {showBaseSteps && (
                            <ol className='merge-steps-list base-list'>
                                {baseSteps.map((step, idx) => (
                                    <MergeStepCard
                                        key={step.operation.operationId}
                                        step={step}
                                        stepIndex={idx}
                                        steps={plan.steps}
                                        displayIndex={idx}
                                        isSelected={session.inspectedOpId === step.operation.operationId}
                                        thumbnail={session.thumbnails[step.operation.operationId]}
                                        partNameIndex={partNameIndex}
                                        versionColors={versionColors}
                                        versions={visibleVersions}
                                        actions={actions}
                                    />
                                ))}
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
                        <span>Changes that fit ({activeCompatibleCount}/{compatibleStepsWithIndex.length} included)</span>
                    </button>

                    {showCompatibleSteps && (
                        compatibleStepsWithIndex.length === 0 ? (
                            <div className='merge-empty-state compact'>
                                <p>No separate matching edits found between these models.</p>
                            </div>
                        ) : (
                            <ol className='merge-steps-list'>
                                {compatibleStepsWithIndex.map(({ step, stepIndex }) => (
                                    <MergeStepCard
                                        key={step.operation.operationId}
                                        step={step}
                                        stepIndex={stepIndex}
                                        steps={plan.steps}
                                        isSelected={session.inspectedOpId === step.operation.operationId}
                                        thumbnail={session.thumbnails[step.operation.operationId]}
                                        partNameIndex={partNameIndex}
                                        versionColors={versionColors}
                                        versions={visibleVersions}
                                        actions={actions}
                                        onJumpToConflict={handleJumpToConflict}
                                    />
                                ))}
                            </ol>
                        )
                    )}
                </div>

                {conflictStepsWithIndex.length > 0 && (
                    <div className='merge-group-section'>
                        <button
                            type='button'
                            className='merge-base-toggle'
                            aria-expanded={showAllSteps}
                            onClick={() => setShowAllSteps(prev => !prev)}
                        >
                            {showAllSteps ? <ChevronUpIcon/> : <ChevronDownIcon/>}
                            <span>Changes to choose ({conflictStepsWithIndex.length})</span>
                        </button>
                        {showAllSteps && (
                            <ol className='merge-steps-list'>
                                {conflictStepsWithIndex.map(({ step, stepIndex }) => (
                                    <MergeStepCard
                                        key={step.operation.operationId}
                                        step={step}
                                        stepIndex={stepIndex}
                                        steps={plan.steps}
                                        isSelected={session.inspectedOpId === step.operation.operationId}
                                        thumbnail={session.thumbnails[step.operation.operationId]}
                                        partNameIndex={partNameIndex}
                                        versionColors={versionColors}
                                        versions={visibleVersions}
                                        actions={actions}
                                        onJumpToConflict={handleJumpToConflict}
                                    />
                                ))}
                            </ol>
                        )}
                    </div>
                )}

                <div className='merge-wizard-nav'>
                    <button
                        type='button'
                        className='button fill blue editor-icon-btn'
                        onClick={() => actions.setStage(conflicts.length > 0 ? 'choices' : 'finish')}
                    >
                        <span>{conflicts.length > 0 ? 'Next: Choices' : 'Next: Finish'}</span>
                        <ChevronRightIcon/>
                    </button>
                </div>
            </div>
        )
    }

    const renderChoicesStage = () => {
        if (!plan || !session) {
            return null
        }
        if (conflicts.length === 0) {
            return (
                <div className='merge-empty-state clean'>
                    <CheckIcon size={32}/>
                    <h3>All changes fit together!</h3>
                    <p>
                        {plan.baseCount} starter part{plan.baseCount === 1 ? '' : 's'} and {compatibleStepsWithIndex.length} matching change{compatibleStepsWithIndex.length === 1 ? '' : 's'} fit cleanly.
                    </p>
                    <button
                        type='button'
                        className='button fill blue editor-icon-btn'
                        onClick={() => actions.setStage('finish')}
                    >
                        <HistoryIcon/>
                        <span>Continue to Finish</span>
                    </button>
                </div>
            )
        }

        return (
            <>
                <div className='merge-conflict-list'>
                    {conflicts.map((conflict, conflictIdx) => (
                        <MergeChoiceCard
                            key={conflict.conflictId}
                            conflict={conflict}
                            conflictIndex={conflictIdx}
                            steps={plan.steps}
                            isFocused={session.focusedConflictId === conflict.conflictId}
                            isReviewed={session.reviewedConflictIds.includes(conflict.conflictId)}
                            isolateIn3D={session.isolateIn3D}
                            inspectedOpId={session.inspectedOpId}
                            thumbnails={session.thumbnails}
                            partNameIndex={partNameIndex}
                            versionColors={versionColors}
                            versions={visibleVersions}
                            actions={actions}
                            onFocusIn3D={handleFocusIn3D}
                        />
                    ))}
                </div>
                <div className='merge-wizard-nav'>
                    <button
                        type='button'
                        className='button stroke gray editor-icon-btn'
                        onClick={() => actions.setStage('matching')}
                    >
                        <ChevronLeftIcon/>
                        <span>Matching</span>
                    </button>
                    <button
                        type='button'
                        className='button fill blue editor-icon-btn'
                        onClick={() => actions.setStage('finish')}
                    >
                        <span>Finish</span>
                        <ChevronRightIcon/>
                    </button>
                </div>
            </>
        )
    }

    const leftSidebar = (
        <div className='compare-sidebar-panel merge-left-panel'>
            <div className='compare-sidebar-header merge-left-header'>
                <h3>Combine</h3>
                <div className='compare-sidebar-actions'>
                    <button
                        type='button'
                        className='compare-toolbar-btn'
                        title='Back to models'
                        aria-label='Back to models'
                        onClick={onLeave}
                    >
                        <BackIcon/>
                        <span>Back</span>
                    </button>
                    <button
                        type='button'
                        className='compare-toolbar-btn'
                        title='Undo last choice (Ctrl+Z)'
                        aria-label='Undo'
                        disabled={!session?.canUndo || session?.isLoading}
                        onClick={actions.undo}
                    >
                        <UndoIcon/>
                    </button>
                    <button
                        type='button'
                        className='compare-toolbar-btn'
                        title='Redo choice (Ctrl+Y)'
                        aria-label='Redo'
                        disabled={!session?.canRedo || session?.isLoading}
                        onClick={actions.redo}
                    >
                        <RedoIcon/>
                    </button>
                </div>
            </div>

            {plan && session && (
                <div className='merge-wizard-header'>
                    <div className='merge-wizard-stepper' role='tablist' aria-label='Combine progress'>
                        <button
                            type='button'
                            role='tab'
                            aria-selected={currentStage === 'matching'}
                            className={`merge-wizard-pill ${currentStage === 'matching' ? 'active' : 'done'}`}
                            onClick={() => actions.setStage('matching')}
                        >
                            <span>1. Matching ({compatibleStepsWithIndex.length})</span>
                        </button>
                        <button
                            type='button'
                            role='tab'
                            aria-selected={currentStage === 'choices'}
                            className={`merge-wizard-pill ${currentStage === 'choices' ? 'active' : saveGate.allowed && currentStage === 'finish' ? 'done' : ''}`}
                            onClick={() => actions.setStage('choices')}
                        >
                            <span>2. Choices ({conflicts.length})</span>
                        </button>
                        <button
                            type='button'
                            role='tab'
                            aria-selected={currentStage === 'finish'}
                            className={`merge-wizard-pill ${currentStage === 'finish' ? 'active' : ''}`}
                            onClick={() => actions.setStage('finish')}
                        >
                            <span>3. Finish</span>
                        </button>
                    </div>

                    <div className='merge-left-chips'>
                        <button
                            type='button'
                            className={`merge-chip ${session.thumbnailsEnabled ? 'active' : ''}`}
                            title='Toggle part preview thumbnails'
                            aria-pressed={session.thumbnailsEnabled}
                            onClick={() => actions.setThumbnailsEnabled(!session.thumbnailsEnabled)}
                        >
                            <span>{session.thumbnailsGenerating ? 'Rendering...' : session.thumbnailsEnabled ? 'Previews On' : 'Previews Off'}</span>
                        </button>
                        {session.uvrStatus.totalVariants > 0 && (
                            <button
                                type='button'
                                className={`merge-uvr-badge ${session.uvrStatus.allValid ? 'valid' : 'invalid'}`}
                                title='Review model variants in Finish'
                                onClick={() => actions.setStage('finish')}
                            >
                                {`Variants: ${session.uvrStatus.validVariants}/${session.uvrStatus.totalVariants}${session.uvrStatus.allValid ? ' ✓' : ''}`}
                            </button>
                        )}
                    </div>
                </div>
            )}

            {session?.replayError && (
                <div className='merge-alert error' role='alert'>
                    <ConflictIcon/>
                    <span>{session.replayError}</span>
                    <button
                        type='button'
                        className='merge-alert-close'
                        aria-label='Dismiss warning'
                        onClick={actions.dismissReplayError}
                    >
                        <AbortIcon/>
                    </button>
                </div>
            )}

            <div className='main merge-content'>
                {session?.isLoading ? (
                    <div className='merge-empty-state'>
                        <p>Comparing models and preparing combine plan...</p>
                    </div>
                ) : session?.loadError ? (
                    <div className='merge-empty-state error' role='alert'>
                        <ConflictIcon size={32}/>
                        <p>{session.loadError}</p>
                        <div className='merge-empty-actions'>
                            <button type='button' className='button fill blue editor-icon-btn' onClick={actions.retry}>
                                <span>Retry</span>
                            </button>
                            <button type='button' className='button stroke gray editor-icon-btn' onClick={onLeave}>
                                <BackIcon/>
                                <span>Go back</span>
                            </button>
                        </div>
                    </div>
                ) : plan && session ? (
                    currentStage === 'matching' ? (
                        renderMatchingStage()
                    ) : currentStage === 'choices' ? (
                        renderChoicesStage()
                    ) : (
                        <MergeFinalCheck
                            saveGate={saveGate}
                            friendlySaveStatus={session.friendlySaveStatus}
                            compatibleCount={compatibleStepsWithIndex.length}
                            activeCompatibleCount={activeCompatibleCount}
                            activeBranchCount={session.activeBranchCount}
                            uvrStatus={session.uvrStatus}
                            hasConflicts={conflicts.length > 0}
                            onBack={() => actions.setStage(conflicts.length > 0 ? 'choices' : 'matching')}
                            onRequestSave={onRequestSave}
                        />
                    )
                ) : null}
            </div>
        </div>
    )

    const renderActionsCard = () => {
        if (plan && session && currentStage === 'choices' && focusedConflict) {
            const conflictSteps = plan.steps.filter(s => s.conflictId === focusedConflict.conflictId)
            const multiLabel = conflictSteps.length > 2 ? 'all' : 'both'
            const typesLabel = Array.from(new Set(focusedConflict.types.map(t => humanizeOperationType(t)))).join(' vs ')
            const partNames = Array.from(new Set(
                focusedConflict.partIds
                    .map(pid => partNameIndex.get(pid))
                    .filter((name): name is string => Boolean(name))
                    .map(name => getPlainPartLabel(name))
            ))
            const partSummary = partNames.length > 0
                ? partNames.slice(0, 3).join(', ')
                : `${focusedConflict.partIds.length} part(s)`
            const isReviewed = session.reviewedConflictIds.includes(focusedConflict.conflictId)

            return (
                <section className='merge-actions-card'>
                    <div className='merge-actions-card-head'>
                        <strong>
                            Choice #{conflicts.findIndex(c => c.conflictId === focusedConflict.conflictId) + 1}
                        </strong>
                        <span className={`merge-review-pill ${isReviewed ? 'reviewed' : ''}`}>
                            {isReviewed ? 'Picked ✓' : 'Needs decision'}
                        </span>
                    </div>
                    <p className='merge-actions-sub'>
                        {typesLabel} · {partSummary}
                    </p>
                    <div className='merge-actions-buttons'>
                        <button
                            type='button'
                            className={`merge-chip ${session.isolateIn3D ? 'active' : ''}`}
                            onClick={() => handleFocusIn3D(focusedConflict.conflictId)}
                        >
                            Focus 3D
                        </button>
                        <button
                            type='button'
                            className='merge-chip'
                            onClick={() => actions.resolveConflict(
                                focusedConflict.conflictId,
                                focusedConflict.operations.map(op => op.operationId)
                            )}
                        >
                            {`Keep ${multiLabel}`}
                        </button>
                        <button
                            type='button'
                            className='merge-chip'
                            onClick={() => actions.resolveConflict(focusedConflict.conflictId, [])}
                        >
                            {`Skip ${multiLabel}`}
                        </button>
                    </div>
                </section>
            )
        }

        if (plan && session && inspectedEntry) {
            const { step, stepIndex } = inspectedEntry
            const op = step.operation
            const versionBg = getVersionColorHSL(op.versionId, versionColors, visibleVersions)
            const versionLabel = formatVersionSemVerLabel(op.versionId, visibleVersions, step.isBase ? 'Starter' : 'Model')
            const summary = resolveOperationPlainSummary(op, partNameIndex)
            const canMoveEarlier = canMoveMergeStep(plan.steps, stepIndex, -1)
            const canMoveLater = canMoveMergeStep(plan.steps, stepIndex, 1)

            return (
                <section className='merge-actions-card'>
                    <div className='merge-actions-card-head'>
                        <span className='version label' style={{ backgroundColor: versionBg }}>
                            {versionLabel}
                        </span>
                        <span className={`merge-review-pill ${step.disabled ? '' : 'reviewed'}`}>
                            {step.disabled ? 'Excluded' : 'Included'}
                        </span>
                    </div>
                    <div className='merge-actions-step-row'>
                        <MergeThumb
                            thumb={session.thumbnails[op.operationId]}
                            opType={op.type}
                            alt={summary.headline}
                            small
                        />
                        <div className='merge-actions-step-meta'>
                            <strong>{summary.headline}</strong>
                            <span className='merge-actions-sub'>
                                {step.isBase ? 'Starter part (fixed)' : summary.detail} · Step #{stepIndex + 1}
                            </span>
                        </div>
                    </div>
                    {!step.isBase && (
                        <div className='merge-actions-buttons'>
                            <button
                                type='button'
                                className={`button ${step.disabled ? 'fill lightgray' : 'fill blue'} editor-icon-btn`}
                                onClick={() => actions.toggleStep(step)}
                            >
                                {step.disabled ? <ShowIcon/> : <HideIcon/>}
                                <span>{step.disabled ? 'Include' : 'Exclude'}</span>
                            </button>
                            <button
                                type='button'
                                className='button fill white editor-icon-btn'
                                disabled={!canMoveEarlier}
                                onClick={() => actions.moveStep(stepIndex, stepIndex - 1)}
                            >
                                <ArrowUpIcon/>
                                <span>Move Earlier</span>
                            </button>
                            <button
                                type='button'
                                className='button fill white editor-icon-btn'
                                disabled={!canMoveLater}
                                onClick={() => actions.moveStep(stepIndex, stepIndex + 1)}
                            >
                                <ArrowDownIcon/>
                                <span>Move Later</span>
                            </button>
                        </div>
                    )}
                </section>
            )
        }

        return (
            <section className='merge-actions-card'>
                <p className='merge-actions-sub'>
                    Select a choice or change step on the left to inspect or adjust it.
                </p>
            </section>
        )
    }

    const rightSidebar = (
        <div className='compare-sidebar-panel'>
            <div className='compare-sidebar-header'>
                <h3>Differences</h3>
                <div className='compare-diff-pair-badges'>
                    <span className='badge blue'>Result</span>
                    <span className='badge green'>vs {refLabel}</span>
                </div>
                <div className='merge-reference-picker' role='tablist' aria-label='Compare result against'>
                    {Boolean(plan && plan.baseCount > 0) && (
                        <button
                            type='button'
                            role='tab'
                            aria-selected={activeReferenceKey === 'start'}
                            className={`merge-chip${activeReferenceKey === 'start' ? ' active' : ''}`}
                            onClick={() => onReferenceKeyChange?.('start')}
                        >
                            Start
                        </button>
                    )}
                    {selection.selectedVersions.map(ver => (
                        <button
                            key={ver.versionId}
                            type='button'
                            role='tab'
                            aria-selected={activeReferenceKey === ver.versionId}
                            className={`merge-chip${activeReferenceKey === ver.versionId ? ' active' : ''}`}
                            onClick={() => onReferenceKeyChange?.(ver.versionId)}
                        >
                            {formatVersionTag(ver)}
                        </button>
                    ))}
                </div>
            </div>

            {renderActionsCard()}

            <div className='compare-details-body'>
                {renderModelTreeDiff ? (
                    renderModelTreeDiff({
                        modelA: effectiveResultModel,
                        modelB: effectiveReferenceModel,
                        labelA: 'Result',
                        labelB: refLabel
                    })
                ) : (
                    <ModelTreeDiff
                        modelA={effectiveResultModel}
                        modelB={effectiveReferenceModel}
                        labels={{ a: 'Result', b: refLabel }}
                        revision={session?.sceneTick}
                    />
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
                    aria-expanded={leftOpen}
                    onClick={handleToggleLeft}
                    title='Toggle Steps sidebar'
                >
                    <HistoryIcon/>
                    <span>Steps</span>
                </button>
            </div>

            <div className='border-layout-bottom-group compare-split-controls merge-center-controls'>
                <div className='merge-view-mode-tabs' role='tablist' aria-label='3D viewport mode'>
                    <button
                        type='button'
                        role='tab'
                        aria-selected={viewMode === 'result'}
                        className={`compare-toolbar-btn${viewMode === 'result' ? ' active' : ''}`}
                        onClick={() => setViewMode('result')}
                    >
                        Result
                    </button>
                    <button
                        type='button'
                        role='tab'
                        aria-selected={viewMode === 'split'}
                        className={`compare-toolbar-btn${viewMode === 'split' ? ' active' : ''}`}
                        onClick={() => setViewMode('split')}
                    >
                        Before/After
                    </button>
                </div>

                {viewMode === 'split' && (
                    <>
                        <input
                            type='range'
                            min={5}
                            max={95}
                            aria-label='3D split slider between result and reference'
                            value={Math.round(splitRatio * 100)}
                            onChange={event => setSplitRatio(clampSplitRatio(Number(event.currentTarget.value) / 100))}
                        />
                        <button
                            type='button'
                            className='compare-toolbar-btn'
                            onClick={() => setSplitRatio(0.5)}
                            title='Reset split to 50%'
                        >
                            50%
                        </button>
                    </>
                )}

                {conflicts.length > 0 && (
                    <div className='merge-bottom-stepper'>
                        <button
                            type='button'
                            className='border-layout-toggle-btn'
                            title='Previous choice'
                            aria-label='Previous choice'
                            onClick={() => {
                                const prevIdx = getAdjacentConflictIndex(focusedConflictIndex, conflicts.length, -1)
                                if (prevIdx >= 0) {
                                    actions.focusConflict(conflicts[prevIdx].conflictId)
                                }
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
                                const nextIdx = getAdjacentConflictIndex(focusedConflictIndex, conflicts.length, 1)
                                if (nextIdx >= 0) {
                                    actions.focusConflict(conflicts[nextIdx].conflictId)
                                }
                            }}
                        >
                            <ChevronRightIcon/>
                        </button>
                    </div>
                )}

                <button
                    type='button'
                    className={`border-layout-toggle-btn${session?.isolateIn3D ? ' active' : ''}`}
                    title='Focus selected part in 3D view'
                    aria-pressed={Boolean(session?.isolateIn3D)}
                    onClick={() => actions.setIsolateIn3D(!session?.isolateIn3D)}
                >
                    <ShowIcon/>
                    <span>{session?.isolateIn3D ? 'Isolated' : 'Isolate'}</span>
                </button>

                <button
                    type='button'
                    className='border-layout-toggle-btn'
                    title='Reset camera to fit combined model'
                    aria-label='Reset camera'
                    onClick={() => onResetCamera?.()}
                >
                    <ResetCameraIcon/>
                    <span>Reset camera</span>
                </button>

                <button
                    type='button'
                    className='button fill green editor-icon-btn'
                    disabled={!session || session.isLoading || Boolean(session.loadError) || !plan || !saveGate.allowed}
                    title={saveGate.allowed ? 'Save combined model' : (session?.friendlySaveStatus || 'Save combined model')}
                    aria-label={saveGate.allowed ? 'Save combined model' : (session?.friendlySaveStatus || 'Save combined model')}
                    onClick={onRequestSave}
                >
                    <SaveIcon/>
                    <span>Save</span>
                    {Boolean(session && session.activeBranchCount > 0) && (
                        <span className='merge-badge-count'>{session?.activeBranchCount}</span>
                    )}
                </button>
            </div>

            <div className='border-layout-bottom-group'>
                <button
                    type='button'
                    className={`border-layout-toggle-btn${rightOpen ? ' active' : ''}`}
                    aria-expanded={rightOpen}
                    onClick={handleToggleRight}
                    title='Toggle Details sidebar'
                >
                    <PartIcon/>
                    <span>Details</span>
                </button>
            </div>
        </>
    )

    return (
        <BorderLayout
            className='product-version-merge'
            bottomClassName='merge-bottom-bar'
            bottomAriaLabel='Combine bottom toolbar'
            leftAriaLabel='Steps sidebar'
            rightAriaLabel='Details sidebar'
            centerAriaLabel='Combined 3D model viewport'
            isCompact={isCompact}
            leftOpen={leftOpen}
            rightOpen={rightOpen}
            onBackdropClick={handleCloseOverlays}
            bottomBar={bottomBar}
            leftSidebar={leftSidebar}
            rightSidebar={rightSidebar}
            overlay={overlay}
        >
            <div className='compare-viewport merge-viewport'>
                {renderViewport ? (
                    renderViewport({ viewMode, splitRatio })
                ) : (
                    <div className='compare-viewport-placeholder'/>
                )}
                {viewMode === 'split' && (
                    <>
                        <div className='merge-split-label is-result'>Result</div>
                        <div className='merge-split-label is-reference'>{refLabel}</div>
                        <div ref={splitStageRef} className='version-split-stage'>
                            <div
                                role='slider'
                                tabIndex={0}
                                aria-label='3D split comparison divider'
                                aria-valuemin={5}
                                aria-valuemax={95}
                                aria-valuenow={Math.round(splitRatio * 100)}
                                className={`version-split-divider${isDraggingSplit ? ' dragging' : ''}`}
                                style={{ left: `${splitRatio * 100}%` }}
                                onPointerDown={event => {
                                    event.stopPropagation()
                                    event.preventDefault()
                                    setIsDraggingSplit(true)
                                    updateSplitFromClientX(event.clientX)
                                }}
                                onKeyDown={event => {
                                    if (event.key === 'ArrowLeft') {
                                        event.preventDefault()
                                        setSplitRatio(prev => clampSplitRatio(prev - 0.05))
                                    } else if (event.key === 'ArrowRight') {
                                        event.preventDefault()
                                        setSplitRatio(prev => clampSplitRatio(prev + 0.05))
                                    }
                                }}
                            >
                                <span className='version-split-handle' aria-hidden='true'>⇄</span>
                            </div>
                        </div>
                    </>
                )}
            </div>
        </BorderLayout>
    )
}
