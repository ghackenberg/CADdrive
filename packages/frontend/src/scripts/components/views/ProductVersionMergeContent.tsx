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
import { SignatureSidebar, SignatureSidebarEmpty, SignatureSidebarSearch } from '../layout/SignatureSidebar'
import { MergeChoiceCard, MergeFinalCheck, MergeStepCard, MergeThumb } from '../merge/MergeCards'
import { SignatureTabItem, SignatureTabPanel, SignatureTabs } from '../tabs/SignatureTabs'
import { Toolbar, ToolbarGroup, ToolbarSpacer } from '../toolbar/Toolbar'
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
    const [leftExpanded, setLeftExpanded] = useState<boolean>(false)
    const [rightExpanded, setRightExpanded] = useState<boolean>(false)
    const [viewMode, setViewMode] = useState<MergeViewMode>(initialViewMode)
    const [splitRatio, setSplitRatio] = useState<number>(0.5)
    const [isDraggingSplit, setIsDraggingSplit] = useState<boolean>(false)
    const [showBaseSteps, setShowBaseSteps] = useState<boolean>(false)
    const [showCompatibleSteps, setShowCompatibleSteps] = useState<boolean>(true)
    const [showAllSteps, setShowAllSteps] = useState<boolean>(initialShowAllSteps)
    const [stepSearch, setStepSearch] = useState<string>('')
    const [localTargetPickerOpen, setLocalTargetPickerOpen] = useState<boolean>(false)
    const splitStageRef = useRef<HTMLDivElement | null>(null)

    const plan = session?.plan ?? null
    const conflicts = useMemo(() => (plan ? plan.conflicts : []), [plan])
    const baseStepsWithIndex = useMemo(
        () => (plan ? plan.steps.map((step, stepIndex) => ({ step, stepIndex })).filter(entry => entry.step.isBase) : []),
        [plan]
    )
    const branchStepsWithIndex = useMemo(
        () => (plan ? plan.steps.map((step, stepIndex) => ({ step, stepIndex })).filter(entry => !entry.step.isBase) : []),
        [plan]
    )
    const compatibleStepsWithIndex = useMemo(
        () => branchStepsWithIndex.filter(entry => !entry.step.isConflict),
        [branchStepsWithIndex]
    )
    const conflictStepsWithIndex = useMemo(
        () => branchStepsWithIndex.filter(entry => entry.step.isConflict),
        [branchStepsWithIndex]
    )
    const activeCompatibleCount = useMemo(
        () => compatibleStepsWithIndex.filter(entry => !entry.step.disabled).length,
        [compatibleStepsWithIndex]
    )
    const saveGate = session?.saveGate ?? {
        allowed: false,
        totalConflicts: 0,
        reviewedConflicts: 0,
        openConflicts: 0,
        statusLabel: 'Loading...'
    }
    const currentStage: MergeSessionState['stage'] = session?.stage ?? 'choices'
    const partNameIndex = useMemo(
        () => session?.partNameIndex ?? new Map<string, string>(),
        [session?.partNameIndex]
    )

    const activeReferenceKey = referenceKey ?? pickDefaultMergeReference(selection.selectedVersions, plan?.baseCount ?? 0)
    const matchedRefVersion = activeReferenceKey === 'start'
        ? undefined
        : (selection.selectedVersions.find(v => v.versionId === activeReferenceKey)
            ?? visibleVersions.find(v => v.versionId === activeReferenceKey))
    const refLabel = activeReferenceKey === 'start'
        ? 'Start'
        : (matchedRefVersion ? formatVersionTag(matchedRefVersion) : 'Reference')

    const stepperItems = useMemo<SignatureTabItem[]>(() => [
        {
            id: 'matching',
            label: `1. Matching (${compatibleStepsWithIndex.length})`,
            done: currentStage !== 'matching',
            panelId: 'merge-stage-panel'
        },
        {
            id: 'choices',
            label: `2. Choices (${conflicts.length})`,
            done: saveGate.allowed && currentStage === 'finish',
            tone: conflicts.length > 0 && !saveGate.allowed ? 'warning' : undefined,
            panelId: 'merge-stage-panel'
        },
        {
            id: 'finish',
            label: '3. Finish',
            panelId: 'merge-stage-panel'
        }
    ], [compatibleStepsWithIndex.length, conflicts.length, currentStage, saveGate.allowed])

    const referenceItems = useMemo<SignatureTabItem[]>(() => {
        const items: SignatureTabItem[] = []
        if (plan && plan.baseCount > 0) {
            items.push({ id: 'start', label: 'Start' })
        }
        for (const ver of selection.selectedVersions) {
            items.push({ id: ver.versionId, label: formatVersionTag(ver) })
        }
        return items
    }, [plan, selection.selectedVersions])

    const viewModeItems = useMemo<SignatureTabItem[]>(() => [
        { id: 'result', label: 'Result' },
        { id: 'split', label: 'Before/After' }
    ], [])

    const normalizedStepSearch = stepSearch.trim().toLowerCase()
    const stepMatchesSearch = useCallback((step: (typeof baseStepsWithIndex)[number]['step']) => {
        if (!normalizedStepSearch) {
            return true
        }
        const summary = resolveOperationPlainSummary(step.operation, partNameIndex)
        const versionLabel = formatVersionSemVerLabel(step.operation.versionId, visibleVersions, step.isBase ? 'Starter' : 'Model')
        const haystack = `${summary.headline} ${summary.detail} ${versionLabel}`.toLowerCase()
        return haystack.includes(normalizedStepSearch)
    }, [normalizedStepSearch, partNameIndex, visibleVersions])

    const filteredBaseSteps = useMemo(
        () => (normalizedStepSearch ? baseStepsWithIndex.filter(entry => stepMatchesSearch(entry.step)) : baseStepsWithIndex),
        [baseStepsWithIndex, normalizedStepSearch, stepMatchesSearch]
    )
    const filteredCompatibleSteps = useMemo(
        () => (normalizedStepSearch ? compatibleStepsWithIndex.filter(entry => stepMatchesSearch(entry.step)) : compatibleStepsWithIndex),
        [compatibleStepsWithIndex, normalizedStepSearch, stepMatchesSearch]
    )
    const filteredConflictSteps = useMemo(
        () => (normalizedStepSearch ? conflictStepsWithIndex.filter(entry => stepMatchesSearch(entry.step)) : conflictStepsWithIndex),
        [conflictStepsWithIndex, normalizedStepSearch, stepMatchesSearch]
    )
    const filteredConflicts = useMemo(() => {
        if (!normalizedStepSearch) {
            return conflicts
        }
        return conflicts.filter(conflict => {
            const types = conflict.types.map(t => humanizeOperationType(t)).join(' ').toLowerCase()
            const partNames = conflict.partIds
                .map(pid => partNameIndex.get(pid))
                .filter((name): name is string => Boolean(name))
                .map(name => getPlainPartLabel(name))
                .join(' ')
                .toLowerCase()
            const opsMatch = (plan?.steps ?? [])
                .filter(s => s.conflictId === conflict.conflictId)
                .some(stepMatchesSearch)
            return types.includes(normalizedStepSearch) || partNames.includes(normalizedStepSearch) || opsMatch
        })
    }, [conflicts, normalizedStepSearch, partNameIndex, plan?.steps, stepMatchesSearch])

    useEffect(() => {
        setLeftOpen(!isCompact)
        setRightOpen(!isCompact)
        if (isCompact) {
            setLeftExpanded(false)
            setRightExpanded(false)
        }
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

    const effectiveResultModel = resultModel ?? initialModels?.result
    const effectiveReferenceModel = referenceModel ?? initialModels?.reference

    const handleJumpToConflict = (conflictId: string) => {
        actions.focusConflict(conflictId)
        actions.setStage('choices')
    }

    const renderMatchingStage = () => {
        if (!plan || !session) {
            return null
        }
        const noMatchingSearchResults = Boolean(normalizedStepSearch)
            && filteredBaseSteps.length === 0
            && filteredCompatibleSteps.length === 0
            && filteredConflictSteps.length === 0
        const baseExpanded = Boolean(normalizedStepSearch) || showBaseSteps
        const compatibleExpanded = Boolean(normalizedStepSearch) || showCompatibleSteps
        const conflictsExpanded = Boolean(normalizedStepSearch) || showAllSteps

        return (
            <div className='merge-steps-panel'>
                {noMatchingSearchResults ? (
                    <SignatureSidebarEmpty
                        title='No matching steps'
                        description='Try clearing or adjusting the search filter.'
                        action={(
                            <button
                                type='button'
                                className='compare-toolbar-btn'
                                onClick={() => setStepSearch('')}
                            >
                                Reset filter
                            </button>
                        )}
                    />
                ) : (
                    <>
                        {filteredBaseSteps.length > 0 && (
                            <div className='merge-base-section'>
                                <button
                                    type='button'
                                    className='merge-base-toggle'
                                    aria-expanded={baseExpanded}
                                    onClick={() => setShowBaseSteps(prev => !prev)}
                                >
                                    {baseExpanded ? <ChevronUpIcon/> : <ChevronDownIcon/>}
                                    <span>Starter parts ({filteredBaseSteps.length})</span>
                                </button>

                                {baseExpanded && (
                                    <ol className='merge-steps-list base-list'>
                                        {filteredBaseSteps.map(({ step, stepIndex }) => (
                                            <MergeStepCard
                                                key={step.operation.operationId}
                                                step={step}
                                                stepIndex={stepIndex}
                                                steps={plan.steps}
                                                displayIndex={stepIndex}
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

                        {(!normalizedStepSearch || filteredCompatibleSteps.length > 0) && (
                            <div className='merge-group-section'>
                                <button
                                    type='button'
                                    className='merge-base-toggle'
                                    aria-expanded={compatibleExpanded}
                                    onClick={() => setShowCompatibleSteps(prev => !prev)}
                                >
                                    {compatibleExpanded ? <ChevronUpIcon/> : <ChevronDownIcon/>}
                                    <span>Changes that fit ({activeCompatibleCount}/{compatibleStepsWithIndex.length} included)</span>
                                </button>

                                {compatibleExpanded && (
                                    filteredCompatibleSteps.length === 0 ? (
                                        <div className='merge-empty-state compact'>
                                            <p>No separate matching edits found between these models.</p>
                                        </div>
                                    ) : (
                                        <ol className='merge-steps-list'>
                                            {filteredCompatibleSteps.map(({ step, stepIndex }) => (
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
                        )}

                        {filteredConflictSteps.length > 0 && (
                            <div className='merge-group-section'>
                                <button
                                    type='button'
                                    className='merge-base-toggle'
                                    aria-expanded={conflictsExpanded}
                                    onClick={() => setShowAllSteps(prev => !prev)}
                                >
                                    {conflictsExpanded ? <ChevronUpIcon/> : <ChevronDownIcon/>}
                                    <span>Changes to choose ({filteredConflictSteps.length})</span>
                                </button>
                                {conflictsExpanded && (
                                    <ol className='merge-steps-list'>
                                        {filteredConflictSteps.map(({ step, stepIndex }) => (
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
                    </>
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
                {filteredConflicts.length === 0 ? (
                    <SignatureSidebarEmpty
                        title='No matching choices'
                        description='Try clearing or adjusting the search filter.'
                        action={(
                            <button
                                type='button'
                                className='compare-toolbar-btn'
                                onClick={() => setStepSearch('')}
                            >
                                Reset filter
                            </button>
                        )}
                    />
                ) : (
                    <div className='merge-conflict-list'>
                        {filteredConflicts.map(conflict => (
                            <MergeChoiceCard
                                key={conflict.conflictId}
                                conflict={conflict}
                                conflictIndex={conflicts.indexOf(conflict)}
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
                )}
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
        <SignatureSidebar
            side='left'
            mode='docked'
            size='wide'
            tone={saveGate.openConflicts > 0 ? 'warning' : 'neutral'}
            open={leftOpen}
            keepMounted
            ariaLabel='Combine'
            title='Combine'
            titleTag='h3'
            className='merge-left-panel'
            expanded={!isCompact && leftExpanded}
            onExpandToggle={() => setLeftExpanded(prev => !prev)}
            onClose={() => setLeftOpen(false)}
            closeLabel='Close Combine sidebar'
            closeTitle='Close Combine sidebar'
            headerActions={(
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
            )}
            subHeader={plan && session ? (
                <>
                    <div className='merge-wizard-header'>
                        <SignatureTabs
                            idPrefix='merge-stage'
                            mode='tabs'
                            variant='segmented'
                            size='sm'
                            overflow='scroll'
                            ariaLabel='Combine progress'
                            items={stepperItems}
                            activeId={currentStage}
                            onChange={id => actions.setStage(id as MergeSessionState['stage'])}
                            className='merge-wizard-stepper'
                            tabClassName='merge-wizard-pill'
                            activeTabClassName='active'
                        />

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
                    <SignatureSidebarSearch
                        value={stepSearch}
                        onChange={setStepSearch}
                        placeholder='Filter steps or choices...'
                        ariaLabel='Filter steps or choices'
                        clearLabel='Clear step filter'
                    />
                </>
            ) : undefined}
            bodyScrollable={false}
        >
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

            <SignatureTabPanel
                tabId={currentStage}
                activeId={currentStage}
                idPrefix='merge-stage'
                panelId='merge-stage-panel'
                className='main merge-content'
            >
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
            </SignatureTabPanel>
        </SignatureSidebar>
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
        <SignatureSidebar
            side='right'
            mode='docked'
            size='standard'
            open={rightOpen}
            keepMounted
            ariaLabel='Differences'
            title='Differences'
            titleTag='h3'
            expanded={!isCompact && rightExpanded}
            onExpandToggle={() => setRightExpanded(prev => !prev)}
            onClose={() => setRightOpen(false)}
            closeLabel='Close Differences sidebar'
            closeTitle='Close Differences sidebar'
            headerActions={(
                <div className='compare-diff-pair-badges'>
                    <span className='badge blue'>Result</span>
                    <span className='badge green'>vs {refLabel}</span>
                </div>
            )}
            subHeader={(
                <SignatureTabs
                    idPrefix='merge-ref'
                    mode='tabs'
                    variant='segmented'
                    size='sm'
                    overflow='scroll'
                    ariaLabel='Compare result against'
                    items={referenceItems}
                    activeId={activeReferenceKey}
                    onChange={id => onReferenceKeyChange?.(id as MergeReferenceKey)}
                    className='merge-reference-picker'
                    activeTabClassName='active'
                />
            )}
            bodyScrollable={false}
        >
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
        </SignatureSidebar>
    )

    const bottomBar = (
        <Toolbar embedded={true} label='Combine bottom toolbar'>
            <ToolbarGroup className='border-layout-bottom-group' label='Steps sidebar toggle'>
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
            </ToolbarGroup>

            <ToolbarSpacer/>

            <ToolbarGroup className='border-layout-bottom-group compare-split-controls merge-center-controls' label='Combine viewport and save controls'>
                <SignatureTabs
                    idPrefix='merge-view-mode'
                    mode='tabs'
                    variant='segmented'
                    size='sm'
                    overflow='stretch'
                    ariaLabel='3D viewport mode'
                    items={viewModeItems}
                    activeId={viewMode}
                    onChange={id => setViewMode(id as MergeViewMode)}
                    className='merge-view-mode-tabs'
                    tabClassName='compare-toolbar-btn'
                    activeTabClassName='active'
                />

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
            </ToolbarGroup>

            <ToolbarSpacer/>

            <ToolbarGroup className='border-layout-bottom-group' label='Details sidebar toggle'>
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
            </ToolbarGroup>
        </Toolbar>
    )

    return (
        <BorderLayout
            className='product-version-merge'
            bottomClassName='merge-bottom-bar'
            bottomAriaLabel='Combine bottom toolbar'
            leftAriaLabel='Steps sidebar'
            rightAriaLabel='Details sidebar'
            centerAriaLabel='Combined 3D model viewport'
            leftSize='wide'
            isCompact={isCompact}
            leftOpen={leftOpen}
            rightOpen={rightOpen}
            leftExpanded={!isCompact && leftExpanded}
            rightExpanded={!isCompact && rightExpanded}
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
