import * as React from 'react'

import { Group, Object3D } from 'three'

import { SimulationVerdictLevel, VersionRead } from 'productboard-common'
import { AbstractOperation, UvrConstraintViolation } from 'productboard-ldraw'

import { getInitialResolvedTheme, useOptionalTheme } from '../../contexts/Theme'
import {
    buildPartNameIndex,
    collectScenePartNameIndex,
    groupHistoryOperationsByVersion,
    resolveOperationPlainSummary,
    resolveVersionIndicatorColor
} from '../../functions/operationSummary'
import { formatDateHourMinute, formatTime } from '../../functions/time'
import { FormulaFeatureOption } from '../../functions/uvrFormulaBuilder'
import { OperationThumbnailMap, TimeTravelBranch } from '../../hooks/useEditorOperations'
import { SimulationListItem } from '../../hooks/useModelSimulations'
import { AbortIcon, ChevronDownIcon, ChevronRightIcon, ConflictIcon, DeleteIcon, EditorOperationIcon, HistoryIcon, PlusIcon, SaveIcon, TreeIcon, VariantsIcon } from '../icons/EditorIcons'
import { SignatureSidebar, SignatureSidebarEmpty, SignatureSidebarTab } from '../layout/SignatureSidebar'
import { ConfirmDialog } from '../modal/ConfirmDialog'
import { Modal } from '../modal/Modal'
import { SignatureTabPanel } from '../tabs/SignatureTabs'
import { ProductUserName } from '../values/ProductUserName'
import { ProductUserPicture } from '../values/ProductUserPicture'
import {
    ModelGraph,
    ModelGraphConstraintRequest,
    ModelGraphConstraintRowModel,
    ModelGraphInsertNodeRequest,
    ModelGraphRevealTarget,
    ModelGraphUpdateConstraintRequest,
    ModelGraphUpdateNodeRequest
} from '../widgets/ModelGraph'
import { UserPictureWidget } from '../widgets/UserPicture'

export interface NamedVariantOption {
    id: string
    name: string
}

export interface EditorDrawerTab {
    id: string
    label: string
    icon: NonNullable<React.ReactNode>
    badge?: number | string
    render: () => React.ReactNode
}

export interface HistoryTreeDrawerProps {
    isOpen: boolean
    activeTab: string
    onTabChange: (tabId: string) => void
    onClose?: () => void
    embeddedInSheet?: boolean
    docked?: boolean
    operations: AbstractOperation[]
    effectiveOperationIndex: number
    thumbnails: OperationThumbnailMap
    thumbnailsGenerating: boolean
    versions: VersionRead[] | undefined
    versionColors: { [versionId: string]: number }
    onSelectOperation: (index: number) => void
    graphModel: Group | undefined
    selectedGraphPaths: string[]
    onSelectGraphObject: (object: Object3D) => void
    extraTabs?: EditorDrawerTab[]
    branchedTimelines?: TimeTravelBranch<AbstractOperation>[]
    onRestoreBranch?: (branchId: string) => void
    onDismissBranch?: (branchId: string) => void
    simulations?: SimulationListItem[]
    currentVersionId?: string
    productId?: string
    partNameIndex?: ReadonlyMap<string, string>
    onSelectSimulation?: (item: SimulationListItem) => void
    isDrawerExpanded?: boolean
    expandedFallback?: boolean
    onToggleDrawerExpanded?: () => void
    readOnly?: boolean
    onReparentParts?: (partIds: string[], targetSubmodelName: string | null) => void
    onInsertNode?: (request: ModelGraphInsertNodeRequest) => Promise<void> | void
    onUpdateNode?: (request: ModelGraphUpdateNodeRequest) => Promise<void> | void
    focusedPartModuleId?: string | null
    revealInsertedNode?: ModelGraphRevealTarget | null
    onInspectUvrFeature?: (featureId: string) => void
    uvrVariantSelectionEnabled?: boolean
    namedVariants?: ReadonlyArray<NamedVariantOption>
    selectedVariantId?: string | null
    onSelectNamedVariant?: (variantId: string) => void
    selectedFeatureIds?: string[]
    activeFeatureIds?: string[]
    onToggleFeatureSelection?: (featureId: string) => void
    onActivateFeatureSelection?: (featureIds: readonly string[]) => void
    canSaveCurrentVariant?: boolean
    onSaveCurrentVariant?: (name: string) => Promise<void> | void
    onDeleteNamedVariant?: (variantId: string) => Promise<void> | void
    uvrFeatureOptions?: FormulaFeatureOption[]
    constraintViolations?: UvrConstraintViolation[]
    onInsertConstraint?: (request: ModelGraphConstraintRequest) => Promise<void> | void
    onUpdateConstraint?: (request: ModelGraphUpdateConstraintRequest) => Promise<void> | void
    onRemoveConstraint?: (row: ModelGraphConstraintRowModel) => Promise<void> | void
    onFocusFeature?: (featureId: string) => void
}

function normalizeVersionId(versionId: string | null | undefined): string | null {
    if (!versionId || versionId === 'new') {
        return null
    }
    return versionId
}

export function formatSimulationVerdictLabel(level: SimulationVerdictLevel): 'Pass' | 'Close' | 'Issue' {
    if (level === 'green') {
        return 'Pass'
    }
    if (level === 'yellow') {
        return 'Close'
    }
    return 'Issue'
}

export function resolveOperationSimulationsMap(
    operations: AbstractOperation[],
    simulations: SimulationListItem[] | undefined,
    currentVersionId?: string
): Map<number, SimulationListItem[]> {
    const result = new Map<number, SimulationListItem[]>()
    if (!simulations || simulations.length === 0 || operations.length === 0) {
        return result
    }

    const opIndexById = new Map<string, number>()
    for (let index = 0; index < operations.length; index++) {
        const opId = operations[index]?.operationId
        if (opId && !opIndexById.has(opId)) {
            opIndexById.set(opId, index)
        }
    }

    const hasVersionContext = currentVersionId !== undefined
    const normalizedCurrentVersionId = hasVersionContext ? normalizeVersionId(currentVersionId) : null

    for (const sim of simulations) {
        let matchedIndex = -1
        const idIndex = sim.operationId ? opIndexById.get(sim.operationId) : undefined
        if (idIndex !== undefined) {
            matchedIndex = idIndex
        } else if (
            typeof sim.operationIndex === 'number'
            && sim.operationIndex >= 0
            && sim.operationIndex < operations.length
        ) {
            const matchesSameSnapshot = hasVersionContext
                ? (sim.versionId ?? null) === normalizedCurrentVersionId
                : !sim.operationId && (sim.versionId ?? null) === null
            if (matchesSameSnapshot) {
                matchedIndex = sim.operationIndex
            }
        }

        if (matchedIndex >= 0) {
            const bucket = result.get(matchedIndex)
            if (bucket) {
                bucket.push(sim)
            } else {
                result.set(matchedIndex, [sim])
            }
        }
    }

    for (const bucket of result.values()) {
        if (bucket.length > 1) {
            bucket.sort((a, b) => (b.created - a.created) || (b.updated - a.updated))
        }
    }

    return result
}

export const HistoryTreeDrawer: React.FC<HistoryTreeDrawerProps> = ({
    isOpen,
    activeTab,
    onTabChange,
    onClose,
    embeddedInSheet = false,
    docked = false,
    operations,
    effectiveOperationIndex,
    thumbnails,
    thumbnailsGenerating,
    versions,
    versionColors,
    onSelectOperation,
    graphModel,
    selectedGraphPaths,
    onSelectGraphObject,
    extraTabs = [],
    branchedTimelines = [],
    onRestoreBranch,
    onDismissBranch,
    simulations,
    currentVersionId,
    productId,
    partNameIndex,
    onSelectSimulation,
    isDrawerExpanded,
    expandedFallback,
    onToggleDrawerExpanded,
    readOnly = false,
    onReparentParts,
    onInsertNode,
    onUpdateNode,
    focusedPartModuleId,
    revealInsertedNode,
    onInspectUvrFeature,
    uvrVariantSelectionEnabled,
    namedVariants,
    selectedVariantId,
    onSelectNamedVariant,
    selectedFeatureIds,
    activeFeatureIds,
    onToggleFeatureSelection,
    onActivateFeatureSelection,
    canSaveCurrentVariant,
    onSaveCurrentVariant,
    onDeleteNamedVariant,
    uvrFeatureOptions,
    constraintViolations,
    onInsertConstraint,
    onUpdateConstraint,
    onRemoveConstraint,
    onFocusFeature
}) => {
    const [collapsedGroups, setCollapsedGroups] = React.useState<{ [groupKey: string]: boolean }>({})
    const [internalExpanded, setInternalExpanded] = React.useState(false)
    const [isSaveVariantOpen, setIsSaveVariantOpen] = React.useState(false)
    const [saveVariantName, setSaveVariantName] = React.useState('')
    const [isSavingVariant, setIsSavingVariant] = React.useState(false)
    const [saveVariantError, setSaveVariantError] = React.useState<string | null>(null)
    const saveVariantInputRef = React.useRef<HTMLInputElement>(null)
    const [deleteVariantTarget, setDeleteVariantTarget] = React.useState<NamedVariantOption | null>(null)
    const [isDeletingVariant, setIsDeletingVariant] = React.useState(false)
    const [deleteVariantError, setDeleteVariantError] = React.useState<string | null>(null)
    const resolvedTheme = useOptionalTheme()?.resolvedTheme ?? getInitialResolvedTheme()
    const controlledExpanded = isDrawerExpanded !== undefined ? isDrawerExpanded : expandedFallback
    const effectiveExpanded = controlledExpanded ?? internalExpanded

    const handleToggleExpanded = React.useCallback(() => {
        if (controlledExpanded === undefined) {
            setInternalExpanded(prev => !prev)
        }
        onToggleDrawerExpanded?.()
    }, [controlledExpanded, onToggleDrawerExpanded])

    const resolvedPartNameIndex = React.useMemo(
        () => partNameIndex ?? collectScenePartNameIndex(graphModel, buildPartNameIndex(operations)),
        [graphModel, operations, partNameIndex]
    )

    const versionGroups = React.useMemo(
        () => groupHistoryOperationsByVersion(operations, versions, versionColors, effectiveOperationIndex),
        [effectiveOperationIndex, operations, versionColors, versions]
    )

    const visibleCount = React.useMemo(
        () => versionGroups.reduce((sum, group) => sum + group.entries.length, 0),
        [versionGroups]
    )

    const operationSimulationsMap = React.useMemo(
        () => resolveOperationSimulationsMap(operations, simulations, currentVersionId),
        [currentVersionId, operations, simulations]
    )

    const drawerTabs = React.useMemo<SignatureSidebarTab[]>(() => [
        {
            id: 'history',
            label: 'Steps',
            icon: <HistoryIcon/>
        },
        {
            id: 'tree',
            label: 'Parts',
            icon: <TreeIcon/>
        },
        ...extraTabs.map(tab => ({
            id: tab.id,
            label: tab.label,
            icon: tab.icon,
            badge: tab.badge
        }))
    ], [extraTabs])

    const activeExtraTab = extraTabs.find(tab => tab.id === activeTab)
    const resolvedTab = activeExtraTab ? activeExtraTab.id : activeTab === 'tree' ? 'tree' : 'history'
    const resolvedSize = 'standard'
    const showPartsVariantsToolbar = resolvedTab === 'tree' && Boolean(uvrVariantSelectionEnabled)
    const variantOptions = namedVariants ?? []
    const hasNamedVariants = variantOptions.length > 0
    const matchedVariant = selectedVariantId
        ? variantOptions.find(variant => variant.id === selectedVariantId)
        : undefined
    const resolvedSelectedVariantId = matchedVariant ? matchedVariant.id : ''
    const isCustomMix = !resolvedSelectedVariantId
    const showSaveCurrentVariant = Boolean(!readOnly && canSaveCurrentVariant && onSaveCurrentVariant)
    const showDeleteSelectedVariant = Boolean(!readOnly && matchedVariant && onDeleteNamedVariant)

    React.useEffect(() => {
        if (!showSaveCurrentVariant || !showPartsVariantsToolbar) {
            setIsSaveVariantOpen(false)
            setSaveVariantName('')
            setSaveVariantError(null)
            setIsSavingVariant(false)
        }
    }, [showPartsVariantsToolbar, showSaveCurrentVariant])

    React.useEffect(() => {
        if (!showPartsVariantsToolbar || !showDeleteSelectedVariant || !matchedVariant) {
            setDeleteVariantTarget(null)
            setDeleteVariantError(null)
            setIsDeletingVariant(false)
            return
        }
        setDeleteVariantTarget(prev => (prev && prev.id === matchedVariant.id ? prev : null))
    }, [matchedVariant, showDeleteSelectedVariant, showPartsVariantsToolbar])

    const handleCloseSaveVariantModal = React.useCallback(() => {
        if (isSavingVariant) {
            return
        }
        setIsSaveVariantOpen(false)
        setSaveVariantName('')
        setSaveVariantError(null)
    }, [isSavingVariant])

    const handleSaveVariantSubmit = React.useCallback(async (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault()
        if (!onSaveCurrentVariant || isSavingVariant) {
            return
        }
        const trimmed = saveVariantName.trim()
        if (!trimmed) {
            setSaveVariantError('Enter a variant name.')
            return
        }
        setIsSavingVariant(true)
        setSaveVariantError(null)
        try {
            await onSaveCurrentVariant(trimmed)
            setSaveVariantName('')
            setIsSaveVariantOpen(false)
        } catch (err) {
            setSaveVariantError(err instanceof Error ? err.message : 'Could not save variant.')
        } finally {
            setIsSavingVariant(false)
        }
    }, [isSavingVariant, onSaveCurrentVariant, saveVariantName])

    const handleCloseDeleteVariantDialog = React.useCallback(() => {
        if (isDeletingVariant) {
            return
        }
        setDeleteVariantTarget(null)
        setDeleteVariantError(null)
    }, [isDeletingVariant])

    const handleConfirmDeleteVariant = React.useCallback(async () => {
        if (!onDeleteNamedVariant || !deleteVariantTarget || isDeletingVariant) {
            return
        }
        setIsDeletingVariant(true)
        setDeleteVariantError(null)
        try {
            await onDeleteNamedVariant(deleteVariantTarget.id)
            setDeleteVariantTarget(null)
            setDeleteVariantError(null)
        } catch (err) {
            setDeleteVariantError(err instanceof Error ? err.message : 'Could not delete variant.')
        } finally {
            setIsDeletingVariant(false)
        }
    }, [deleteVariantTarget, isDeletingVariant, onDeleteNamedVariant])

    if (!isOpen && !embeddedInSheet && !docked) {
        return null
    }

    const partsVariantsToolbar = (
        <div className='editor-parts-variants-toolbar' role='region' aria-label='Named variants'>
            <div className='editor-parts-variants-row'>
                <div className='editor-parts-variants-select-wrap'>
                    <span className='editor-parts-variants-icon' aria-hidden='true'>
                        <VariantsIcon/>
                    </span>
                    <select
                        className={`app-toolbar-select editor-parts-variants-select${isCustomMix ? ' is-custom-mix' : ''}`}
                        aria-label='Named variant'
                        title={isCustomMix ? 'Unsaved custom mix' : `Viewing design: ${matchedVariant?.name ?? ''}`}
                        value={resolvedSelectedVariantId}
                        disabled={!hasNamedVariants || !onSelectNamedVariant}
                        onChange={event => {
                            const nextId = event.currentTarget.value
                            if (nextId) {
                                onSelectNamedVariant?.(nextId)
                            }
                        }}
                    >
                        {isCustomMix && (
                            <option value='' disabled>
                                {hasNamedVariants ? 'Custom mix' : 'Custom mix (no saved variants)'}
                            </option>
                        )}
                        {variantOptions.map(variant => (
                            <option key={variant.id} value={variant.id}>
                                {variant.name}
                            </option>
                        ))}
                    </select>
                </div>

                {showSaveCurrentVariant && (
                    <button
                        type='button'
                        className='button fill green editor-parts-variants-save-btn'
                        title='Save current mix as a named variant'
                        onClick={() => {
                            setSaveVariantError(null)
                            setIsSaveVariantOpen(true)
                        }}
                    >
                        <PlusIcon/>
                        <span>Save</span>
                    </button>
                )}

                {showDeleteSelectedVariant && matchedVariant && (
                    <button
                        type='button'
                        className='button stroke red editor-parts-variants-delete-btn'
                        title={`Delete variant "${matchedVariant.name}"`}
                        aria-label={`Delete variant ${matchedVariant.name}`}
                        onClick={() => {
                            setDeleteVariantError(null)
                            setDeleteVariantTarget(matchedVariant)
                        }}
                    >
                        <DeleteIcon/>
                    </button>
                )}
            </div>
        </div>
    )

    return (
        <>
            <SignatureSidebar
            side='left'
            mode={docked ? 'docked' : (embeddedInSheet ? 'sheet' : 'floating')}
            size={resolvedSize}
            open={isOpen || embeddedInSheet}
            keepMounted={docked}
            ariaLabel='Steps and parts'
            className={`editor-drawer editor-history-drawer ${embeddedInSheet ? 'embedded' : ''} ${docked ? 'docked' : ''} ${!embeddedInSheet && effectiveExpanded ? 'is-expanded' : ''}`.trim()}
            tabs={embeddedInSheet ? undefined : drawerTabs}
            activeTab={resolvedTab}
            onTabChange={onTabChange}
            tabsAriaLabel='Inspector tabs'
            tabsIdPrefix='editor-inspector'
            subHeader={resolvedTab === 'tree' && uvrVariantSelectionEnabled ? partsVariantsToolbar : undefined}
            expanded={!embeddedInSheet && effectiveExpanded}
            onExpandToggle={embeddedInSheet ? undefined : handleToggleExpanded}
            onClose={embeddedInSheet ? undefined : onClose}
            closeLabel='Close inspector drawer'
            closeTitle='Close inspector drawer'
            bodyScrollable={false}
        >
            <SignatureTabPanel
                tabId={resolvedTab}
                activeId={resolvedTab}
                idPrefix='editor-inspector'
                className='editor-drawer-tab-panel'
            >
                {activeExtraTab ? (
                    <div className='editor-extra-tab-panel'>
                        {activeExtraTab.render()}
                    </div>
                ) : resolvedTab === 'tree' ? (
                    <div className='editor-tree-panel'>
                        {graphModel && (graphModel.children.length > 0 || (!readOnly && Boolean(onInsertNode))) ? (
                            <ModelGraph
                                model={graphModel}
                                selected={selectedGraphPaths}
                                click={onSelectGraphObject}
                                readOnly={readOnly}
                                onReparentParts={onReparentParts}
                                onInsertNode={onInsertNode}
                                onUpdateNode={onUpdateNode}
                                focusedPartModuleId={focusedPartModuleId}
                                revealInsertedNode={revealInsertedNode}
                                isDrawerVisible={isOpen || embeddedInSheet}
                                onInspectUvrFeature={onInspectUvrFeature}
                                uvrVariantSelectionEnabled={uvrVariantSelectionEnabled}
                                selectedFeatureIds={selectedFeatureIds}
                                activeFeatureIds={activeFeatureIds}
                                onToggleFeatureSelection={onToggleFeatureSelection}
                                onActivateFeatureSelection={onActivateFeatureSelection}
                                uvrFeatureOptions={uvrFeatureOptions}
                                constraintViolations={constraintViolations}
                                onInsertConstraint={onInsertConstraint}
                                onUpdateConstraint={onUpdateConstraint}
                                onRemoveConstraint={onRemoveConstraint}
                                onFocusFeature={onFocusFeature}
                            />
                        ) : (
                            <SignatureSidebarEmpty className='editor-empty-state' title='No bricks in this model yet'/>
                        )}
                    </div>
                ) : (
                    <div className='editor-history-panel'>
                        {thumbnailsGenerating && (
                            <div className='editor-history-status'>Drawing step previews…</div>
                        )}
                        {branchedTimelines.length > 0 && (
                            <div className='editor-branch-list' aria-label='Saved idea branches'>
                                {branchedTimelines.map(branch => (
                                    <div key={branch.id} className='editor-branch-banner'>
                                        <div className='editor-branch-info'>
                                            <strong>{branch.label}</strong>
                                            <span>Saved before stepping back</span>
                                        </div>
                                        <div className='editor-branch-actions'>
                                            {onRestoreBranch && (
                                                <button
                                                    type='button'
                                                    className='button fill blue editor-branch-restore-btn'
                                                    onClick={() => onRestoreBranch(branch.id)}
                                                >
                                                    Restore Idea Branch
                                                </button>
                                            )}
                                            {onDismissBranch && (
                                                <button
                                                    type='button'
                                                    className='editor-branch-dismiss-btn'
                                                    title='Dismiss saved idea branch'
                                                    aria-label='Dismiss saved idea branch'
                                                    onClick={() => onDismissBranch(branch.id)}
                                                >
                                                    ×
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                        {visibleCount > 0 ? (
                            <div className='history-version-groups' aria-label='Build steps by version'>
                                {versionGroups.map((group, groupIdx) => {
                                    const collapsedOverride = collapsedGroups[group.key]
                                    const isExpanded = collapsedOverride !== undefined
                                        ? !collapsedOverride
                                        : (
                                            group.isDraft
                                            || groupIdx === 0
                                            || (Boolean(versionGroups[0]?.isDraft) && groupIdx === 1)
                                            || group.containsSelected
                                            || group.hasFutureSteps
                                        )
                                    const groupListId = `history-group-${group.key.replace(/[^a-zA-Z0-9_-]/g, '-')}`

                                    return (
                                        <section
                                            key={group.key}
                                            className={`history-version-group${group.isDraft ? ' is-draft' : ''}${isExpanded ? ' is-expanded' : ' is-collapsed'}`}
                                        >
                                            <button
                                                type='button'
                                                className='history-version-header'
                                                aria-expanded={isExpanded}
                                                aria-controls={groupListId}
                                                onClick={() => setCollapsedGroups(prev => ({
                                                    ...prev,
                                                    [group.key]: isExpanded
                                                }))}
                                            >
                                                {isExpanded ? (
                                                    <ChevronDownIcon className='history-version-chevron' aria-hidden='true'/>
                                                ) : (
                                                    <ChevronRightIcon className='history-version-chevron' aria-hidden='true'/>
                                                )}
                                                <span
                                                    className={`history-version-badge${group.isDraft ? ' is-draft' : ''}`}
                                                    style={{ backgroundColor: group.color }}
                                                >
                                                    {group.versionLabel}
                                                </span>
                                                {group.description && (
                                                    <span className='history-version-desc' title={group.description}>
                                                        {group.description}
                                                    </span>
                                                )}
                                                <span className='history-version-count'>
                                                    {group.entries.length} {group.entries.length === 1 ? 'step' : 'steps'}
                                                </span>
                                            </button>
                                            {isExpanded && (
                                                <ul id={groupListId} className='OperationList history-op-list'>
                                                    {group.entries.map(entry => {
                                                        const { operation, index, stepNumber, isSelected, isFuture } = entry
                                                        const thumbnailUrl = thumbnails[operation.operationId]
                                                        const summary = resolveOperationPlainSummary(operation, resolvedPartNameIndex)
                                                        const matchedSims = operationSimulationsMap.get(index)
                                                        const latestSim = matchedSims?.[0]
                                                        const verdictLabel = latestSim ? formatSimulationVerdictLabel(latestSim.verdictLevel) : null
                                                        const hasTimestamp = Number.isFinite(operation.timestamp) && operation.timestamp > 0
                                                        const operationDate = hasTimestamp ? new Date(operation.timestamp) : null

                                                        return (
                                                            <li
                                                                key={operation.operationId || `op-${index}`}
                                                                className={`editor-op-item history-op-item${isSelected ? ' selected is-selected' : ''}${isFuture ? ' is-future' : ''}`}
                                                                role='button'
                                                                tabIndex={0}
                                                                aria-pressed={isSelected}
                                                                aria-current={isSelected ? 'step' : undefined}
                                                                title={`#${stepNumber} ${summary.headline}`}
                                                                onClick={() => onSelectOperation(index)}
                                                                onKeyDown={event => {
                                                                    if (event.target !== event.currentTarget) {
                                                                        return
                                                                    }
                                                                    if (event.key === 'Enter' || event.key === ' ') {
                                                                        event.preventDefault()
                                                                        onSelectOperation(index)
                                                                    }
                                                                }}
                                                            >
                                                                <div className='history-op-rail' aria-hidden='true'>
                                                                    <span
                                                                        className='history-op-dot'
                                                                        style={!isSelected && !isFuture ? { backgroundColor: resolveVersionIndicatorColor(group.color, resolvedTheme) } : undefined}
                                                                    />
                                                                    <span className='history-op-step-num'>#{stepNumber}</span>
                                                                </div>
                                                                <div className='editor-op-card history-op-card'>
                                                                    <div className='history-op-thumb-box'>
                                                                        {thumbnailUrl ? (
                                                                            <img
                                                                                src={thumbnailUrl}
                                                                                alt={summary.headline}
                                                                                className='editor-op-thumb'
                                                                            />
                                                                        ) : (
                                                                            <div className='editor-op-placeholder'>
                                                                                <EditorOperationIcon type={operation.type} className='medium'/>
                                                                            </div>
                                                                        )}
                                                                    </div>
                                                                    <div className='history-op-body'>
                                                                        <div className='history-op-head'>
                                                                            <span className='operation icon history-op-type-icon' aria-hidden='true'>
                                                                                <EditorOperationIcon type={operation.type}/>
                                                                            </span>
                                                                            <span className='history-op-title'>{summary.headline}</span>
                                                                            {isSelected && (
                                                                                <span className='history-op-status is-current'>Current</span>
                                                                            )}
                                                                            {!isSelected && isFuture && (
                                                                                <span className='history-op-status is-undone'>Undone</span>
                                                                            )}
                                                                        </div>
                                                                        <div className='history-op-meta'>
                                                                            <span className='history-op-author'>
                                                                                {productId ? (
                                                                                    <>
                                                                                        <ProductUserPicture
                                                                                            productId={productId}
                                                                                            userId={operation.userId}
                                                                                            class='user picture icon small round'
                                                                                        />
                                                                                        <ProductUserName
                                                                                            productId={productId}
                                                                                            userId={operation.userId}
                                                                                            class='history-op-author-name'
                                                                                        />
                                                                                    </>
                                                                                ) : (
                                                                                    <UserPictureWidget
                                                                                        userId={operation.userId}
                                                                                        class='user picture icon small round'
                                                                                    />
                                                                                )}
                                                                            </span>
                                                                            {operationDate && (
                                                                                <time
                                                                                    className='history-op-time'
                                                                                    dateTime={operationDate.toISOString()}
                                                                                    title={formatDateHourMinute(operationDate)}
                                                                                >
                                                                                    {formatTime(operationDate)}
                                                                                </time>
                                                                            )}
                                                                            {latestSim && verdictLabel && (
                                                                                <button
                                                                                    type='button'
                                                                                    className={`editor-op-sim-badge level-${latestSim.verdictLevel}`}
                                                                                    title={latestSim.title ? `${verdictLabel}: ${latestSim.title}` : verdictLabel}
                                                                                    aria-label={`Open ${verdictLabel} strength test (${latestSim.title})`}
                                                                                    onClick={event => {
                                                                                        event.stopPropagation()
                                                                                        if (onSelectSimulation) {
                                                                                            onSelectSimulation(latestSim)
                                                                                        } else if (extraTabs.some(tab => tab.id === 'simulation')) {
                                                                                            onTabChange('simulation')
                                                                                        }
                                                                                    }}
                                                                                    onKeyDown={event => {
                                                                                        if (event.key === 'Enter' || event.key === ' ') {
                                                                                            event.stopPropagation()
                                                                                        }
                                                                                    }}
                                                                                >
                                                                                    <span className={`editor-op-sim-dot level-${latestSim.verdictLevel}`} aria-hidden='true'/>
                                                                                    <span className='editor-op-sim-label'>{verdictLabel}</span>
                                                                                    {matchedSims && matchedSims.length > 1 && (
                                                                                        <span className='editor-op-sim-count'>×{matchedSims.length}</span>
                                                                                    )}
                                                                                </button>
                                                                            )}
                                                                        </div>
                                                                    </div>
                                                                </div>
                                                            </li>
                                                        )
                                                    })}
                                                </ul>
                                            )}
                                        </section>
                                    )
                                })}
                            </div>
                        ) : (
                            <SignatureSidebarEmpty className='editor-empty-state' title='No build steps yet'/>
                        )}
                    </div>
                )}
            </SignatureTabPanel>
        </SignatureSidebar>
        <Modal
            open={Boolean(showPartsVariantsToolbar && showSaveCurrentVariant && isSaveVariantOpen)}
            onClose={handleCloseSaveVariantModal}
            as='form'
            onSubmit={handleSaveVariantSubmit}
            variant='dialog'
            size='sm'
            busy={isSavingVariant}
            className='editor-save-variant-modal'
            title='Save as Named Variant'
            titleIcon={<VariantsIcon/>}
            closeLabel='Cancel save variant'
            initialFocusRef={saveVariantInputRef}
            footer={
                <>
                    <button
                        type='button'
                        className='button stroke gray editor-icon-btn'
                        disabled={isSavingVariant}
                        onClick={handleCloseSaveVariantModal}
                    >
                        <AbortIcon/>
                        <span>Cancel</span>
                    </button>
                    <button
                        type='submit'
                        className='button fill green editor-icon-btn'
                        disabled={isSavingVariant}
                    >
                        <SaveIcon/>
                        <span>{isSavingVariant ? 'Saving…' : 'Save Variant'}</span>
                    </button>
                </>
            }
        >
            <div className='app-modal-fields'>
                <div className='app-modal-field'>
                    <label htmlFor='editor-variant-name'>Variant name</label>
                    <input
                        id='editor-variant-name'
                        ref={saveVariantInputRef}
                        type='text'
                        className='app-modal-input'
                        aria-label='New named variant name'
                        placeholder='Variant name (e.g. Racing)'
                        value={saveVariantName}
                        disabled={isSavingVariant}
                        onChange={event => {
                            setSaveVariantName(event.currentTarget.value)
                            if (saveVariantError) {
                                setSaveVariantError(null)
                            }
                        }}
                    />
                </div>
                {saveVariantError && (
                    <div className='app-modal-error' role='alert'>
                        <ConflictIcon/>
                        <span>{saveVariantError}</span>
                    </div>
                )}
            </div>
        </Modal>
        <ConfirmDialog
            open={Boolean(showPartsVariantsToolbar && showDeleteSelectedVariant && deleteVariantTarget)}
            onClose={handleCloseDeleteVariantDialog}
            onClearError={() => setDeleteVariantError(null)}
            onConfirm={handleConfirmDeleteVariant}
            title='Delete named variant?'
            subtitle={deleteVariantTarget?.name}
            message='Remove this saved variant from the model? Parts and design choices stay unchanged.'
            confirmLabel={isDeletingVariant ? 'Deleting…' : 'Delete'}
            cancelLabel='Cancel'
            tone='danger'
            busy={isDeletingVariant}
            errorMessage={deleteVariantError ?? undefined}
        />
        </>
    )
}
