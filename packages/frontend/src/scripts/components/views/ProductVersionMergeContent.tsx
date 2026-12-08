import * as React from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'

import { Group } from 'three'

import { VersionRead } from 'productboard-common'

import { formatVersionTag } from './ProductVersionContent'
import { ProductVersionMergeModal } from './ProductVersionMergeModal'
import {
    buildMergeChangeEntries,
    buildMergeSides,
    canCombineConflictOperations,
    countMergeChangeEntries,
    deriveConflictOutcome,
    findNextOpenConflictId,
    findPreviewedConflictSide,
    formatVersionSemVerLabel,
    groupConflictSides,
    MergeChangeEntry,
    MergeReferenceKey,
    MergeUrlSelectionResult,
    resolveMergeOperationOrigin,
    resolveOperationPlainSummary
} from '../../functions/mergeHelpers'
import { CompareDisplayMode } from '../../functions/modelTreeDiff'
import { formatSemVer } from '../../functions/semver'
import { MergeSessionActions, MergeSessionState } from '../../hooks/useMergeSession'
import {
    AbortIcon,
    BackIcon,
    ChevronDownIcon,
    ChevronUpIcon,
    ConflictIcon,
    HistoryIcon,
    LockIcon,
    MergeIcon,
    PartIcon,
    RedoIcon,
    ResetCameraIcon,
    SaveIcon,
    TreeIcon,
    UndoIcon
} from '../icons/EditorIcons'
import { BorderLayout } from '../layout/BorderLayout'
import { SignatureSidebar, SignatureSidebarEmpty, SignatureSidebarSearch, SignatureSidebarTab } from '../layout/SignatureSidebar'
import { MergeStepCard } from '../merge/MergeCards'
import { MergeDecisionPanel } from '../merge/MergeDecisionPanel'
import { collectMergeTreeGrouping, MergeResultTree, resolveEntryGroupLabel } from '../merge/MergeResultTree'
import { SignatureTabItem, SignatureTabPanel, SignatureTabs } from '../tabs/SignatureTabs'
import { Toolbar, ToolbarGroup, ToolbarSpacer } from '../toolbar/Toolbar'
import { ModelTreeDiff } from '../widgets/ModelTreeDiff'

export type MergePeekKey = 'new' | 'start' | string
export type MergeColorMode = 'origin' | 'real'

export interface MergeViewportParams {
    peek: MergePeekKey
    displayMode: CompareDisplayMode
    colorMode: MergeColorMode
}

const COMPARE_DISPLAY_MODE_ITEMS: SignatureTabItem[] = [
    {
        id: 'normal',
        label: 'Normal',
        title: 'Normal 3D shading'
    },
    {
        id: 'transparent',
        label: 'Transparent',
        title: 'Transparent unchanged parts with highlighted differences'
    },
    {
        id: 'outline',
        label: 'Outline',
        title: 'Outline unchanged parts with highlighted differences'
    }
]

const COLOR_MODE_ITEMS: SignatureTabItem[] = [
    {
        id: 'origin',
        label: 'Color by origin'
    },
    {
        id: 'real',
        label: 'Real colors'
    }
]

export interface ProductVersionMergeContentProps {
    productId: string
    versions: VersionRead[]
    isCompact: boolean
    selection: MergeUrlSelectionResult
    session?: MergeSessionState
    actions: MergeSessionActions
    initialShowAllSteps?: boolean
    initialPeek?: MergePeekKey
    initialDisplayMode?: CompareDisplayMode
    initialWholeModelDiffOpen?: boolean
    initialSearch?: string
    referenceKey?: MergeReferenceKey
    onReferenceKeyChange?: (key: MergeReferenceKey) => void
    onReferenceNeededChange?: (needed: boolean) => void
    initialModels?: { result?: Group; reference?: Group }
    resultModel?: Group
    referenceModel?: Group
    renderViewport?: (params: MergeViewportParams) => React.ReactNode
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
    initialPeek = 'new',
    initialDisplayMode = 'normal',
    initialWholeModelDiffOpen = false,
    initialSearch = '',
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

    const [leftOpen, setLeftOpen] = useState<boolean>(() => !isCompact)
    const [rightOpen, setRightOpen] = useState<boolean>(() => !isCompact)
    const [leftExpanded, setLeftExpanded] = useState<boolean>(false)
    const [rightExpanded, setRightExpanded] = useState<boolean>(false)
    const [leftTab, setLeftTab] = useState<'parts' | 'steps'>(initialShowAllSteps ? 'steps' : 'parts')
    const [treeFilter, setTreeFilter] = useState<'all' | 'changed' | 'choose'>('all')
    const [search, setSearch] = useState<string>(initialSearch)
    const [unchangedOpen, setUnchangedOpen] = useState<boolean>(false)
    const [peek, setPeek] = useState<MergePeekKey>(initialPeek)
    const [displayMode, setDisplayMode] = useState<CompareDisplayMode>(initialDisplayMode)
    const [colorMode, setColorMode] = useState<MergeColorMode>('origin')
    const [wholeDiffOpen, setWholeDiffOpen] = useState<boolean>(initialWholeModelDiffOpen)
    const [showBaseSteps, setShowBaseSteps] = useState<boolean>(false)
    const [showBranchSteps, setShowBranchSteps] = useState<boolean>(true)
    const [localTargetPickerOpen, setLocalTargetPickerOpen] = useState<boolean>(false)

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
    const activeBranchStepsCount = useMemo(
        () => branchStepsWithIndex.filter(entry => !entry.step.disabled).length,
        [branchStepsWithIndex]
    )
    const saveGate = session?.saveGate ?? {
        allowed: false,
        totalConflicts: 0,
        reviewedConflicts: 0,
        openConflicts: 0,
        statusLabel: 'Loading...'
    }
    const partNameIndex = useMemo(
        () => session?.partNameIndex ?? new Map<string, string>(),
        [session?.partNameIndex]
    )

    const effectiveResultModel = resultModel ?? initialModels?.result
    const effectiveReferenceModel = referenceModel ?? initialModels?.reference

    const sides = useMemo(
        () => buildMergeSides(selection.selectedVersions),
        [selection.selectedVersions]
    )
    const sideByVersionId = useMemo(
        () => new Map(sides.map(side => [side.versionId, side])),
        [sides]
    )
    const operationOrigins = useMemo(
        () => session?.operationOrigins ?? new Map<string, string>(),
        [session?.operationOrigins]
    )

    const entries = useMemo(
        () => (plan
            ? buildMergeChangeEntries(plan, {
                sides,
                origins: operationOrigins,
                selectedVersions: selection.selectedVersions,
                reviewedConflictIds: session?.reviewedConflictIds ?? [],
                partNameIndex
            })
            : []),
        [plan, sides, operationOrigins, selection.selectedVersions, session?.reviewedConflictIds, partNameIndex]
    )

    const counts = useMemo(
        () => countMergeChangeEntries(entries),
        [entries]
    )

    const treeGrouping = useMemo(
        () => collectMergeTreeGrouping(effectiveResultModel, entries, partNameIndex),
        [effectiveResultModel, entries, partNameIndex]
    )

    const stepCountsBySide = useMemo(() => {
        const map = new Map<string, number>()
        if (!plan) {
            return map
        }
        for (const step of plan.steps) {
            if (step.isBase) {
                continue
            }
            const originId = resolveMergeOperationOrigin(step.operation, operationOrigins, selection.selectedVersions)
            if (originId) {
                map.set(originId, (map.get(originId) ?? 0) + 1)
            }
        }
        return map
    }, [plan, operationOrigins, selection.selectedVersions])

    const normalizedSearch = search.trim().toLowerCase()
    const stepMatchesSearch = useCallback((step: (typeof baseStepsWithIndex)[number]['step']) => {
        if (!normalizedSearch) {
            return true
        }
        const summary = resolveOperationPlainSummary(step.operation, partNameIndex)
        const versionLabel = formatVersionSemVerLabel(step.operation.versionId, visibleVersions, step.isBase ? 'Starting point' : 'Model')
        const haystack = `${summary.headline} ${summary.detail} ${versionLabel}`.toLowerCase()
        return haystack.includes(normalizedSearch)
    }, [normalizedSearch, partNameIndex, visibleVersions])

    const filteredBaseSteps = useMemo(
        () => (normalizedSearch ? baseStepsWithIndex.filter(entry => stepMatchesSearch(entry.step)) : baseStepsWithIndex),
        [baseStepsWithIndex, normalizedSearch, stepMatchesSearch]
    )
    const filteredBranchSteps = useMemo(
        () => (normalizedSearch ? branchStepsWithIndex.filter(entry => stepMatchesSearch(entry.step)) : branchStepsWithIndex),
        [branchStepsWithIndex, normalizedSearch, stepMatchesSearch]
    )

    const focusedConflict = useMemo(
        () => (plan && session?.focusedConflictId ? conflicts.find(c => c.conflictId === session.focusedConflictId) : undefined),
        [plan, session?.focusedConflictId, conflicts]
    )
    const conflictSides = useMemo(
        () => (focusedConflict && plan
            ? groupConflictSides(focusedConflict, plan.steps, sides, operationOrigins, selection.selectedVersions)
            : []),
        [focusedConflict, plan, sides, operationOrigins, selection.selectedVersions]
    )
    const isFocusedReviewed = Boolean(
        focusedConflict && session?.reviewedConflictIds.includes(focusedConflict.conflictId)
    )
    const outcome = useMemo(
        () => (focusedConflict && plan
            ? deriveConflictOutcome(focusedConflict.conflictId, plan.steps, conflictSides, isFocusedReviewed)
            : undefined),
        [focusedConflict, plan, conflictSides, isFocusedReviewed]
    )
    const previewedSide = useMemo(
        () => (focusedConflict && plan
            ? findPreviewedConflictSide(focusedConflict.conflictId, plan.steps, conflictSides)
            : undefined),
        [focusedConflict, plan, conflictSides]
    )
    const canCombine = useMemo(
        () => (focusedConflict && plan ? canCombineConflictOperations(focusedConflict, plan.steps) : false),
        [focusedConflict, plan]
    )
    const stepCardActions = useMemo(() => ({
        ...actions,
        inspectOperation: (opId: string, cid?: string) => {
            const matchedConflictId = cid ?? plan?.steps.find(s => s.operation.operationId === opId)?.conflictId ?? ''
            actions.inspectOperation(opId, matchedConflictId)
        }
    }), [actions, plan?.steps])
    const peekItems = useMemo<SignatureTabItem[]>(() => {
        const sideTabs: SignatureTabItem[] = sides.map(side => ({
            id: side.versionId,
            label: `Only ${side.letter}`
        }))
        const newTab: SignatureTabItem = { id: 'new', label: 'New version' }
        const startTab: SignatureTabItem[] = plan && plan.baseCount > 0
            ? [{ id: 'start', label: 'Starting point' }]
            : []
        if (sideTabs.length === 0) {
            return [...startTab, newTab]
        }
        return [...startTab, sideTabs[0], newTab, ...sideTabs.slice(1)]
    }, [plan, sides])
    const displayModeItems = useMemo<SignatureTabItem[]>(() => (
        COMPARE_DISPLAY_MODE_ITEMS.map(item => ({
            ...item,
            disabled: peek !== 'new',
            title: peek !== 'new' ? 'Available for the new version' : item.title
        }))
    ), [peek])

    useEffect(() => {
        setLeftOpen(!isCompact)
        setRightOpen(!isCompact)
        if (isCompact) {
            setLeftExpanded(false)
            setRightExpanded(false)
        }
    }, [isCompact])

    useEffect(() => {
        onReferenceNeededChange?.(selection.valid && (peek !== 'new' || (rightOpen && wholeDiffOpen)))
    }, [selection.valid, peek, rightOpen, wholeDiffOpen, onReferenceNeededChange])

    useEffect(() => {
        if (onReferenceKeyChange) {
            onReferenceKeyChange(peek !== 'new' ? peek : 'start')
        }
    }, [peek, wholeDiffOpen, onReferenceKeyChange])

    useEffect(() => {
        if (!session || session.isLoading) {
            return
        }
        const targetStage: MergeSessionState['stage'] = leftTab === 'steps' ? 'matching' : 'choices'
        if (session.stage !== targetStage) {
            actions.setStage(targetStage)
        }
    }, [leftTab, session, actions])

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

    const selectedEntry: MergeChangeEntry | undefined = (() => {
        if (session?.focusedConflictId) {
            return entries.find(e => e.conflictId === session.focusedConflictId)
        }
        if (session?.inspectedOpId) {
            return entries.find(e => e.operationIds.includes(session.inspectedOpId))
        }
        return undefined
    })()

    const selectedGroupLabel = selectedEntry
        ? resolveEntryGroupLabel(selectedEntry, treeGrouping.partGroup, Boolean(effectiveResultModel))
        : undefined

    const prevOpenConflictId = findNextOpenConflictId(
        conflicts,
        session?.reviewedConflictIds ?? [],
        session?.focusedConflictId ?? '',
        -1
    )
    const nextOpenConflictId = findNextOpenConflictId(
        conflicts,
        session?.reviewedConflictIds ?? [],
        session?.focusedConflictId ?? '',
        1
    )

    const handleJumpToConflict = (conflictId: string) => {
        actions.focusConflict(conflictId)
        setLeftTab('parts')
        if (isCompact) {
            setLeftOpen(false)
            setRightOpen(true)
        }
    }

    const handleSelectTreeEntry = (entry: MergeChangeEntry) => {
        if (entry.kind === 'choice' && entry.conflictId) {
            actions.focusConflict(entry.conflictId)
        } else if (entry.operationIds[0]) {
            actions.inspectOperation(entry.operationIds[0], '')
        }
        if (isCompact) {
            setLeftOpen(false)
            setRightOpen(true)
        }
    }

    const nextDraftLabel = session?.nextSemVer ? `v${formatSemVer(session.nextSemVer)} · draft` : 'draft'
    const leftTabs: SignatureSidebarTab[] = [
        { id: 'parts', label: 'Parts', icon: <TreeIcon/>, badge: counts.total },
        { id: 'steps', label: 'Build steps', icon: <HistoryIcon/> }
    ]

    const filterItems: SignatureTabItem[] = [
        { id: 'all', label: 'All', badge: counts.total + treeGrouping.unchangedCount },
        { id: 'changed', label: 'Changed', badge: counts.total - counts.keptStart },
        {
            id: 'choose',
            label: 'To choose',
            badge: counts.toChoose,
            tone: saveGate.openConflicts > 0 ? 'warning' : undefined
        }
    ]

    const matchedPeekSide = peek !== 'new' && peek !== 'start'
        ? sides.find(s => s.versionId === peek)
        : undefined
    const peekTargetLabel = peek === 'start'
        ? 'Starting point'
        : (matchedPeekSide ? `${matchedPeekSide.letter} ${formatVersionTag(matchedPeekSide.version)}` : 'Selected version')

    const joinedSideLetters = sides.length > 0 ? sides.map(s => s.letter).join(' and ') : 'A and B'
    const sideCountsText = sides
        .map(side => `${counts.perSide.get(side.versionId) ?? 0} from ${side.letter}`)
        .join(' · ')
    const bothCountsText = counts.both > 0 ? ` · ${counts.both} from both` : ''
    const footerSideSummary = `${sideCountsText}${bothCountsText}`

    const renderBuildSteps = () => {
        if (!plan || !session) {
            return null
        }
        const noMatchingSearchResults = Boolean(normalizedSearch)
            && filteredBaseSteps.length === 0
            && filteredBranchSteps.length === 0

        if (noMatchingSearchResults) {
            return (
                <div className='merge-steps-panel'>
                    <SignatureSidebarEmpty
                        title='No steps match your search'
                        description='Try clearing or adjusting the search filter.'
                        action={(
                            <button
                                type='button'
                                className='compare-toolbar-btn'
                                onClick={() => setSearch('')}
                            >
                                Reset filter
                            </button>
                        )}
                    />
                </div>
            )
        }

        const baseExpanded = Boolean(normalizedSearch) || showBaseSteps
        const branchExpanded = Boolean(normalizedSearch) || showBranchSteps

        return (
            <div className='merge-steps-panel'>
                {filteredBaseSteps.length > 0 && (
                    <div className='merge-base-section'>
                        <button
                            type='button'
                            className='merge-base-toggle'
                            aria-expanded={baseExpanded}
                            onClick={() => setShowBaseSteps(prev => !prev)}
                        >
                            {baseExpanded ? <ChevronUpIcon/> : <ChevronDownIcon/>}
                            <span>Starting point steps ({filteredBaseSteps.length})</span>
                        </button>
                        {baseExpanded && (
                            <ol className='merge-steps-list base-list'>
                                {filteredBaseSteps.map(({ step, stepIndex }) => (
                                    <MergeStepCard
                                        key={step.operation.operationId}
                                        step={step}
                                        stepIndex={stepIndex}
                                        steps={plan.steps}
                                        isSelected={session.inspectedOpId === step.operation.operationId}
                                        thumbnail={session.thumbnails[step.operation.operationId]}
                                        partNameIndex={partNameIndex}
                                        versions={visibleVersions}
                                        actions={stepCardActions}
                                    />
                                ))}
                            </ol>
                        )}
                    </div>
                )}

                {(!normalizedSearch || filteredBranchSteps.length > 0) && (
                    <div className='merge-group-section'>
                        <button
                            type='button'
                            className='merge-base-toggle'
                            aria-expanded={branchExpanded}
                            onClick={() => setShowBranchSteps(prev => !prev)}
                        >
                            {branchExpanded ? <ChevronUpIcon/> : <ChevronDownIcon/>}
                            <span>
                                Changes from {joinedSideLetters} ({activeBranchStepsCount}/{branchStepsWithIndex.length} used)
                            </span>
                        </button>
                        {branchExpanded && (
                            filteredBranchSteps.length === 0 ? (
                                <div className='merge-empty-state compact'>
                                    <p>No changes recorded from {joinedSideLetters}.</p>
                                </div>
                            ) : (
                                <ol className='merge-steps-list'>
                                    {filteredBranchSteps.map(({ step, stepIndex }) => {
                                        const originVersionId = resolveMergeOperationOrigin(
                                            step.operation,
                                            operationOrigins,
                                            selection.selectedVersions
                                        )
                                        const originSide = originVersionId ? sideByVersionId.get(originVersionId) : undefined
                                        return (
                                            <MergeStepCard
                                                key={step.operation.operationId}
                                                step={step}
                                                stepIndex={stepIndex}
                                                steps={plan.steps}
                                                isSelected={session.inspectedOpId === step.operation.operationId}
                                                thumbnail={session.thumbnails[step.operation.operationId]}
                                                partNameIndex={partNameIndex}
                                                origin={originSide}
                                                versions={visibleVersions}
                                                actions={stepCardActions}
                                                onJumpToConflict={handleJumpToConflict}
                                            />
                                        )
                                    })}
                                </ol>
                            )
                        )}
                    </div>
                )}
            </div>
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
            ariaLabel='New version'
            title='New version'
            titleTag='h3'
            statusBadge={<span className='merge-role-chip is-new'>{nextDraftLabel}</span>}
            className='merge-left-panel'
            expanded={!isCompact && leftExpanded}
            onExpandToggle={() => setLeftExpanded(prev => !prev)}
            onClose={() => setLeftOpen(false)}
            closeLabel='Close New version sidebar'
            closeTitle='Close New version sidebar'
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
                </div>
            )}
            tabs={leftTabs}
            activeTab={leftTab}
            onTabChange={id => setLeftTab(id === 'steps' ? 'steps' : 'parts')}
            tabsIdPrefix='merge-left'
            tabsAriaLabel='Parts or build steps'
            tabsVariant='segmented'
            subHeader={plan && session ? (
                leftTab === 'parts' ? (
                    <>
                        <SignatureSidebarSearch
                            value={search}
                            onChange={setSearch}
                            placeholder='Find a part...'
                            ariaLabel='Find a part'
                            clearLabel='Clear search'
                        />
                        <SignatureTabs
                            idPrefix='merge-filter'
                            mode='filter'
                            variant='segmented'
                            size='sm'
                            overflow='stretch'
                            ariaLabel='Filter parts'
                            items={filterItems}
                            activeId={treeFilter}
                            onChange={id => setTreeFilter(id as 'all' | 'changed' | 'choose')}
                            className='merge-filter-tabs'
                            tabClassName='compare-toolbar-btn'
                            activeTabClassName='active'
                        />
                        <div className='merge-legend-row'>
                            {sides.map(side => (
                                <span key={side.versionId} className={`merge-role-chip is-${side.tone}`}>
                                    {side.letter} {formatVersionTag(side.version)}
                                </span>
                            ))}
                            <span className='merge-role-chip is-decide'>? To choose</span>
                        </div>
                    </>
                ) : (
                    <SignatureSidebarSearch
                        value={search}
                        onChange={setSearch}
                        placeholder='Filter build steps...'
                        ariaLabel='Filter build steps'
                        clearLabel='Clear search'
                    />
                )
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
                tabId={leftTab}
                activeId={leftTab}
                idPrefix='merge-left'
                className='main merge-content'
            >
                {session?.isLoading ? (
                    <div className='merge-empty-state'>
                        <p>Preparing parts and build steps...</p>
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
                    leftTab === 'parts' ? (
                        <MergeResultTree
                            entries={entries}
                            sides={sides}
                            resultModel={effectiveResultModel}
                            partNameIndex={partNameIndex}
                            filter={treeFilter}
                            search={search}
                            selectedKey={session.focusedConflictId || session.inspectedOpId}
                            unchangedOpen={unchangedOpen}
                            onToggleUnchanged={() => setUnchangedOpen(prev => !prev)}
                            onSelect={handleSelectTreeEntry}
                            onResetFilter={() => {
                                setSearch('')
                                setTreeFilter('all')
                            }}
                            renderEmpty={() => (
                                <SignatureSidebarEmpty
                                    title='No matching parts'
                                    description='Try clearing or adjusting the search filter.'
                                    action={(
                                        <button
                                            type='button'
                                            className='compare-toolbar-btn'
                                            onClick={() => {
                                                setSearch('')
                                                setTreeFilter('all')
                                            }}
                                        >
                                            Reset filter
                                        </button>
                                    )}
                                />
                            )}
                        />
                    ) : renderBuildSteps()
                ) : null}
            </SignatureTabPanel>
        </SignatureSidebar>
    )

    const rightSidebar = (
        <SignatureSidebar
            side='right'
            mode='docked'
            size='standard'
            open={rightOpen}
            keepMounted
            ariaLabel='Inspector'
            title='Inspector'
            titleTag='h3'
            className='merge-right-panel'
            expanded={!isCompact && rightExpanded}
            onExpandToggle={() => setRightExpanded(prev => !prev)}
            onClose={() => setRightOpen(false)}
            closeLabel='Close Inspector sidebar'
            closeTitle='Close Inspector sidebar'
            bodyScrollable={true}
        >
            <MergeDecisionPanel
                plan={plan}
                sides={sides}
                entry={selectedEntry}
                conflict={focusedConflict}
                conflictSides={conflictSides}
                outcome={outcome}
                previewedSide={previewedSide}
                canCombine={canCombine}
                groupLabel={selectedGroupLabel}
                session={session}
                actions={actions}
                counts={counts}
                hasPrevious={Boolean(prevOpenConflictId)}
                hasNextOpen={Boolean(nextOpenConflictId)}
                onPrevious={() => {
                    if (prevOpenConflictId) {
                        actions.focusConflict(prevOpenConflictId)
                    }
                }}
                onNextOpen={() => {
                    if (nextOpenConflictId) {
                        actions.focusConflict(nextOpenConflictId)
                    }
                }}
                onFocusIn3D={handleFocusIn3D}
                wholeModelDiff={
                    renderModelTreeDiff ? (
                        renderModelTreeDiff({
                            modelA: effectiveResultModel,
                            modelB: effectiveReferenceModel,
                            labelA: 'New version',
                            labelB: 'Starting point'
                        })
                    ) : (
                        <ModelTreeDiff
                            modelA={effectiveResultModel}
                            modelB={effectiveReferenceModel}
                            labels={{ a: 'New version', b: 'Starting point' }}
                            revision={session?.sceneTick}
                        />
                    )
                }
                wholeDiffOpen={wholeDiffOpen}
                onToggleWholeDiff={() => setWholeDiffOpen(prev => !prev)}
            />
        </SignatureSidebar>
    )

    const saveReasonText = saveGate.openConflicts > 0
        ? (saveGate.openConflicts === 1 ? 'Resolve 1 choice to save' : `Resolve ${saveGate.openConflicts} items to save`)
        : (session?.friendlySaveStatus || '')
    const showSaveReason = Boolean(plan && session && !session.isLoading && !saveGate.allowed && saveReasonText)

    const bottomBar = (
        <Toolbar embedded={true} label='Combine bottom toolbar'>
            <ToolbarGroup className='border-layout-bottom-group' label='Parts sidebar toggle'>
                <button
                    type='button'
                    className={`border-layout-toggle-btn${leftOpen ? ' active' : ''}`}
                    aria-expanded={leftOpen}
                    onClick={handleToggleLeft}
                    title='Toggle Parts sidebar'
                >
                    <TreeIcon/>
                    <span>Parts</span>
                </button>
            </ToolbarGroup>

            <ToolbarSpacer/>

            <ToolbarGroup className='border-layout-bottom-group merge-footer-center' label='Progress and save'>
                <span className='merge-footer-counts'>
                    {footerSideSummary && (
                        <span className='merge-footer-counts-sides'>{footerSideSummary}</span>
                    )}
                    {counts.toChoose > 0 && (
                        <>
                            {footerSideSummary ? ' · ' : ''}
                            <span className='is-decide'>{counts.toChoose} to choose</span>
                        </>
                    )}
                </span>

                <button
                    type='button'
                    className='border-layout-toggle-btn'
                    title='Undo last pick (Ctrl+Z)'
                    aria-label='Undo'
                    disabled={!session?.canUndo || session?.isLoading}
                    onClick={actions.undo}
                >
                    <UndoIcon/>
                </button>
                <button
                    type='button'
                    className='border-layout-toggle-btn'
                    title='Redo pick (Ctrl+Y)'
                    aria-label='Redo'
                    disabled={!session?.canRedo || session?.isLoading}
                    onClick={actions.redo}
                >
                    <RedoIcon/>
                </button>

                <button
                    type='button'
                    className='button fill merge-save-btn editor-icon-btn'
                    disabled={!session || session.isLoading || Boolean(session.loadError) || !plan || !saveGate.allowed}
                    aria-describedby={showSaveReason ? 'merge-save-reason' : undefined}
                    title={saveGate.allowed
                        ? (session?.nextSemVer ? `Save as v${formatSemVer(session.nextSemVer)}` : 'Save')
                        : (saveReasonText || 'Save')}
                    onClick={onRequestSave}
                >
                    {saveGate.allowed ? <SaveIcon/> : <LockIcon/>}
                    <span>{session?.nextSemVer ? `Save as v${formatSemVer(session.nextSemVer)}` : 'Save'}</span>
                </button>
                {showSaveReason && (
                    <span id='merge-save-reason' className='merge-save-reason'>
                        {saveReasonText}
                    </span>
                )}
            </ToolbarGroup>

            <ToolbarSpacer/>

            <ToolbarGroup className='border-layout-bottom-group' label='Inspector sidebar toggle'>
                <button
                    type='button'
                    className={`border-layout-toggle-btn${rightOpen ? ' active' : ''}`}
                    aria-expanded={rightOpen}
                    onClick={handleToggleRight}
                    title='Toggle Inspector sidebar'
                >
                    <PartIcon/>
                    <span>Inspector</span>
                </button>
            </ToolbarGroup>
        </Toolbar>
    )

    const sideProcessParts = sides
        .map(side => `${side.letter} ${formatVersionTag(side.version)} (${stepCountsBySide.get(side.versionId) ?? 0})`)
        .join(' + ')

    return (
        <BorderLayout
            className='product-version-merge'
            bottomClassName='merge-bottom-bar'
            bottomAriaLabel='Combine bottom toolbar'
            leftAriaLabel='Parts sidebar'
            rightAriaLabel='Inspector sidebar'
            centerAriaLabel='New version 3D viewport'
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
            <Toolbar
                label='3D display mode toolbar'
                compact={isCompact}
                className='compare-viewport-topbar merge-viewport-topbar'
            >
                <SignatureTabs
                    idPrefix='merge-peek'
                    mode='filter'
                    variant='segmented'
                    size='sm'
                    ariaLabel='Show version'
                    className='merge-peek-tabs'
                    tabClassName='compare-toolbar-btn'
                    activeTabClassName='active'
                    items={peekItems}
                    activeId={peek}
                    onChange={id => setPeek(id)}
                />
                <ToolbarSpacer/>
                <SignatureTabs
                    idPrefix='merge-display-mode'
                    mode='filter'
                    variant='segmented'
                    size='sm'
                    ariaLabel='3D display mode'
                    items={displayModeItems}
                    activeId={displayMode}
                    onChange={id => setDisplayMode(id as CompareDisplayMode)}
                    className='compare-display-mode-tabs'
                    tabClassName='compare-toolbar-btn'
                    activeTabClassName='active'
                />
                <button
                    type='button'
                    className='compare-toolbar-btn'
                    aria-label='Reset camera'
                    title='Reset camera to fit the model'
                    onClick={() => onResetCamera?.()}
                >
                    <ResetCameraIcon/>
                </button>
            </Toolbar>

            <div className='compare-viewport merge-viewport'>
                {renderViewport ? (
                    renderViewport({ peek, displayMode, colorMode })
                ) : (
                    <div className='compare-viewport-placeholder'/>
                )}

                <div className='merge-top-pill' role='status'>
                    {peek === 'new' ? (
                        <>
                            <span>
                                {plan && plan.baseCount > 0 ? 'Starting point + ' : ''}
                                {sideProcessParts}
                                {` → New ${nextDraftLabel}`}
                            </span>
                            <span className='merge-top-pill-extra'>
                                {` · ${joinedSideLetters} stay unchanged`}
                            </span>
                        </>
                    ) : (
                        <>
                            <span>
                                {!effectiveReferenceModel
                                    ? `Loading ${peekTargetLabel}...`
                                    : (peek === 'start'
                                        ? 'Showing Starting point'
                                        : `Showing ${peekTargetLabel} as it is`)}
                            </span>
                            <span> · </span>
                            <button
                                type='button'
                                className='merge-top-pill-back'
                                onClick={() => setPeek('new')}
                            >
                                Back to New version
                            </button>
                        </>
                    )}
                </div>

                {peek === 'new' && (
                    <div className='merge-origin-legend'>
                        <SignatureTabs
                            idPrefix='merge-color-mode'
                            mode='filter'
                            variant='segmented'
                            size='sm'
                            ariaLabel='3D colors'
                            items={COLOR_MODE_ITEMS}
                            activeId={colorMode}
                            onChange={id => setColorMode(id as MergeColorMode)}
                            tabClassName='compare-toolbar-btn'
                            activeTabClassName='active'
                        />
                        {colorMode === 'origin' && (
                            <div className='merge-origin-legend-counts'>
                                {sides.map(side => (
                                    <span key={side.versionId} className={`merge-role-chip is-${side.tone}`}>
                                        {side.letter} {counts.perSide.get(side.versionId) ?? 0}
                                    </span>
                                ))}
                                <span className='merge-role-chip is-decide'>
                                    To choose {counts.toChoose}
                                </span>
                                <span className='merge-role-chip is-start'>
                                    Unchanged
                                </span>
                            </div>
                        )}
                    </div>
                )}
            </div>
        </BorderLayout>
    )
}
