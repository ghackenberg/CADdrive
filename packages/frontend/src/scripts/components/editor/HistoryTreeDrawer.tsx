import * as React from 'react'

import { Group, Object3D } from 'three'

import { SimulationVerdictLevel, VersionRead } from 'productboard-common'
import { AbstractOperation } from 'productboard-ldraw'

import { humanizeOperationType } from '../../functions/plainLabels'
import { getVersionHSL, OperationThumbnailMap, TimeTravelBranch } from '../../hooks/useEditorOperations'
import { SimulationListItem } from '../../hooks/useModelSimulations'
import { EditorOperationIcon, HistoryIcon, TreeIcon } from '../icons/EditorIcons'
import { SignatureSidebar, SignatureSidebarEmpty, SignatureSidebarTab } from '../layout/SignatureSidebar'
import { SignatureTabPanel } from '../tabs/SignatureTabs'
import { ModelGraph, ModelGraphGroupTarget } from '../widgets/ModelGraph'
import { UserPictureWidget } from '../widgets/UserPicture'

export interface EditorDrawerTab {
    id: string
    label: string
    icon?: React.ReactNode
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
    onSelectSimulation?: (item: SimulationListItem) => void
    isDrawerExpanded?: boolean
    readOnly?: boolean
    showDesignRules?: boolean
    onShowDesignRulesChange?: (show: boolean) => void
    onReparentParts?: (partIds: string[], targetSubmodelName: string | null) => void
    onMoveSelectionToGroup?: (targetSubmodelName: string | null) => void
    partGroupTargets?: ModelGraphGroupTarget[]
    focusedPartModuleId?: string | null
    onRevealInVariants?: (targetId: string, tier?: 'feature' | 'part' | 'configuration') => void
    onInspectUvrFeature?: (featureId: string) => void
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
    onSelectSimulation,
    isDrawerExpanded = false,
    readOnly = false,
    showDesignRules,
    onShowDesignRulesChange,
    onReparentParts,
    onMoveSelectionToGroup,
    partGroupTargets,
    focusedPartModuleId,
    onRevealInVariants,
    onInspectUvrFeature
}) => {
    const visibleOperations = React.useMemo(() => {
        const result: { operation: AbstractOperation; index: number }[] = []
        for (let index = 0; index < operations.length; index++) {
            const operation = operations[index]
            if (operation.type !== 'select') {
                result.push({ operation, index })
            }
        }
        return result
    }, [operations])

    const operationSimulationsMap = React.useMemo(
        () => resolveOperationSimulationsMap(operations, simulations, currentVersionId),
        [currentVersionId, operations, simulations]
    )

    const drawerTabs = React.useMemo<SignatureSidebarTab[]>(() => [
        {
            id: 'history',
            label: 'Steps',
            icon: <HistoryIcon/>,
            badge: visibleOperations.length > 0 ? visibleOperations.length : undefined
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
    ], [visibleOperations.length, extraTabs])

    if (!isOpen && !embeddedInSheet && !docked) {
        return null
    }

    const activeExtraTab = extraTabs.find(tab => tab.id === activeTab)
    const resolvedTab = activeExtraTab ? activeExtraTab.id : activeTab === 'tree' ? 'tree' : 'history'
    const resolvedSize = resolvedTab === 'variants' || resolvedTab === 'simulation' ? 'wide' : 'standard'

    return (
        <SignatureSidebar
            side='left'
            mode={docked ? 'docked' : (embeddedInSheet ? 'sheet' : 'floating')}
            size={resolvedSize}
            open={isOpen || embeddedInSheet}
            keepMounted={docked}
            ariaLabel='Steps and parts'
            className={`editor-drawer editor-history-drawer ${embeddedInSheet ? 'embedded' : ''} ${docked ? 'docked' : ''} ${isDrawerExpanded ? 'is-expanded' : ''}`.trim()}
            tabs={embeddedInSheet ? undefined : drawerTabs}
            activeTab={resolvedTab}
            onTabChange={onTabChange}
            tabsAriaLabel='Inspector tabs'
            tabsIdPrefix='editor-inspector'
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
                        {graphModel && graphModel.children.length > 0 ? (
                            <ModelGraph
                                model={graphModel}
                                selected={selectedGraphPaths}
                                click={onSelectGraphObject}
                                readOnly={readOnly}
                                showDesignRules={showDesignRules}
                                onShowDesignRulesChange={onShowDesignRulesChange}
                                onReparentParts={onReparentParts}
                                onMoveSelectionToGroup={onMoveSelectionToGroup}
                                partGroupTargets={partGroupTargets}
                                focusedPartModuleId={focusedPartModuleId}
                                onRevealInVariants={onRevealInVariants}
                                onInspectUvrFeature={onInspectUvrFeature}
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
                        {visibleOperations.length > 0 ? (
                            <ul className='OperationList'>
                                {visibleOperations.map((entry, listIdx, arr) => {
                                    const { operation, index } = entry
                                    const prevOp = listIdx > 0 ? arr[listIdx - 1].operation : undefined
                                    const thumbnailUrl = thumbnails[operation.operationId]
                                    const isSelected = effectiveOperationIndex === index
                                    const friendlyType = humanizeOperationType(operation.type)
                                    const matchedSims = operationSimulationsMap.get(index)
                                    const latestSim = matchedSims?.[0]
                                    const verdictLabel = latestSim ? formatSimulationVerdictLabel(latestSim.verdictLevel) : null
                                    return (
                                        <React.Fragment key={operation.operationId || `op-${index}`}>
                                            {listIdx > 0 && prevOp && prevOp.versionId !== operation.versionId && (
                                                <li
                                                    className='Version Element'
                                                    key={`Version-${prevOp.versionId ?? 'new'}-${index}`}
                                                    style={{ backgroundColor: getVersionHSL(prevOp.versionId, versionColors, versions) }}
                                                >
                                                    {prevOp.versionId == null ? 'Unsaved Steps' : `Snapshot v${prevOp.versionId}`}
                                                </li>
                                            )}
                                            <li
                                                key={operation.operationId || `item-${index}`}
                                                className={`editor-op-item ${isSelected ? 'selected' : ''}`}
                                                role='button'
                                                tabIndex={0}
                                                aria-pressed={isSelected}
                                                title={friendlyType}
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
                                                <div className='editor-op-card'>
                                                    {thumbnailUrl ? (
                                                        <img
                                                            src={thumbnailUrl}
                                                            alt={friendlyType}
                                                            className='editor-op-thumb'
                                                        />
                                                    ) : (
                                                        <div className='editor-op-placeholder'>
                                                            <EditorOperationIcon type={operation.type} className='medium'/>
                                                            <span>{friendlyType}</span>
                                                        </div>
                                                    )}
                                                    <span className='operation icon' title={friendlyType}>
                                                        <EditorOperationIcon type={operation.type}/>
                                                    </span>
                                                    <UserPictureWidget userId={operation.userId} class='user picture'/>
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
                                                                } else {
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
                                            </li>
                                            {listIdx === arr.length - 1 && (
                                                <li
                                                    className='Version Element'
                                                    key={`Version-end-${operation.versionId ?? 'new'}`}
                                                    style={{ backgroundColor: getVersionHSL(operation.versionId, versionColors, versions) }}
                                                >
                                                    {operation.versionId == null ? 'Unsaved Steps' : `Snapshot v${operation.versionId}`}
                                                </li>
                                            )}
                                        </React.Fragment>
                                    )
                                })}
                            </ul>
                        ) : (
                            <SignatureSidebarEmpty className='editor-empty-state' title='No build steps yet'/>
                        )}
                    </div>
                )}
            </SignatureTabPanel>
        </SignatureSidebar>
    )
}
