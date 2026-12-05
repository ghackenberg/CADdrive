import * as React from 'react'

import { Group, Object3D } from 'three'

import { VersionRead } from 'productboard-common'
import { AbstractOperation } from 'productboard-ldraw'

import { humanizeOperationType } from '../../functions/plainLabels'
import { getVersionHSL, OperationThumbnailMap, TimeTravelBranch } from '../../hooks/useEditorOperations'
import { EditorOperationIcon, HistoryIcon, TreeIcon } from '../icons/EditorIcons'
import { SignatureSidebar, SignatureSidebarEmpty, SignatureSidebarTab } from '../layout/SignatureSidebar'
import { SignatureTabPanel } from '../tabs/SignatureTabs'
import { ModelGraph } from '../widgets/ModelGraph'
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
    onDismissBranch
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

    const drawerTabs = React.useMemo<SignatureSidebarTab[]>(() => [
        {
            id: 'history',
            label: 'Steps',
            icon: <HistoryIcon/>,
            badge: visibleOperations.length > 0 ? visibleOperations.length : undefined
        },
        {
            id: 'tree',
            label: 'Model Parts',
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
            ariaLabel='Steps and model parts'
            className={`editor-drawer editor-history-drawer ${embeddedInSheet ? 'embedded' : ''} ${docked ? 'docked' : ''}`.trim()}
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
