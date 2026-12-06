import * as React from 'react'
import { useCallback, useContext, useEffect, useRef, useState } from 'react'
import { Redirect, useHistory, useParams } from 'react-router'

import { IssueClient, MilestoneClient } from 'productboard-client'
import { IssueRead, MilestoneRead } from 'productboard-common'

import { LoadingView } from './Loading'
import { useDisplayLocation } from '../../contexts/DisplayLocation'
import { UserContext } from '../../contexts/User'
import { collectParts } from '../../functions/markdown'
import { MilestoneRoadmapStatus } from '../../functions/overviewCharts'
import {
    applyOptimisticIssueMilestones,
    buildIssueMilestoneUpdatePayload,
    buildMilestoneIssueGroups,
    buildPlanningSearch,
    canUserMoveIssues,
    PlanningQueryState,
    PlanningScope,
    PlanningStageMode,
    resolveMilestoneMoveTarget,
    resolvePlanningQueryFromSearch
} from '../../functions/planningView'
import { buildIssuePartCounts, buildIssueStatusFilterOptions } from '../../functions/tableEngine'
import { formatDate } from '../../functions/time'
import { useProduct } from '../../hooks/entity'
import { useAsyncHistory } from '../../hooks/history'
import { useIssues, useMembers, useMilestones } from '../../hooks/list'
import { useIssuesComments, useUsersMap } from '../../hooks/map'
import { useModalRoute } from '../../hooks/useModalRoute'
import { useIssueStateFilter } from '../../hooks/useTableState'
import { PartCount } from '../counts/Parts'
import {
    ChevronLeftIcon,
    ChevronRightIcon,
    CloseIcon,
    DeleteIcon,
    DragHandleIcon,
    EditIcon,
    MilestoneIcon,
    PlusIcon
} from '../icons/EditorIcons'
import { BorderLayout, useCompactLayout } from '../layout/BorderLayout'
import { SignatureSidebar } from '../layout/SignatureSidebar'
import { ConfirmDialog } from '../modal/ConfirmDialog'
import { LegalFooter } from '../snippets/LegalFooter'
import { ProductFooter, ProductFooterItem } from '../snippets/ProductFooter'
import { Toolbar, ToolbarButton, ToolbarSpacer } from '../toolbar/Toolbar'
import { ProductUserPicture } from '../values/ProductUserPicture'
import { MilestoneProgressWidget } from '../widgets/MilestoneProgress'
import { PLANNING_STAGE_TABS, PlanningOverviewStage } from '../widgets/PlanningOverviewStage'
import { Column, Table, TableGroup } from '../widgets/Table'

import RightIcon from '/src/images/chart.png'
import IssueIcon from '/src/images/issue.png'
import LeftIcon from '/src/images/list.png'

const MILESTONE_STATUS_LABELS: Record<MilestoneRoadmapStatus, string> = {
    active: 'Active',
    upcoming: 'Upcoming',
    overdue: 'Overdue',
    completed: 'Completed'
}

export const ProductIssueView = () => {

    // HISTORY

    const { push, replace } = useAsyncHistory()
    const history = useHistory()

    // CONTEXTS

    const { contextUser } = useContext(UserContext)

    // LOCATION

    const { pathname, search, hash, state } = useDisplayLocation()
    const { modalLink, openModal } = useModalRoute()
    const isCompactLayout = useCompactLayout()

    // PARAMS

    const { productId } = useParams<{ productId: string }>()

    // QUERY & FILTER

    const planningQuery = resolvePlanningQueryFromSearch(search)
    const { filters: issueFilters, onFiltersChange: handleIssueFiltersChange } = useIssueStateFilter(productId)

    // ENTITIES

    const product = useProduct(productId)
    const members = useMembers(productId)
    const issues = useIssues(productId)
    const milestones = useMilestones(productId)
    const comments = useIssuesComments(productId)

    const userIds = React.useMemo(() => {
        const ids: string[] = []
        for (const issue of issues || []) {
            if (issue.userId) {
                ids.push(issue.userId)
            }
            for (const assignedUserId of issue.assignedUserIds || []) {
                if (assignedUserId) {
                    ids.push(assignedUserId)
                }
            }
        }
        for (const milestone of milestones || []) {
            if (milestone.userId) {
                ids.push(milestone.userId)
            }
        }
        return ids
    }, [issues, milestones])
    const usersById = useUsersMap(userIds)

    // STATES

    const [deleteMilestoneTarget, setDeleteMilestoneTarget] = useState<MilestoneRead>()
    const [deletingMilestone, setDeletingMilestone] = useState(false)
    const [deleteMilestoneError, setDeleteMilestoneError] = useState<string>()

    const [stageScope, setStageScope] = useState<PlanningScope>('all')
    const [optimisticMilestones, setOptimisticMilestones] = useState<Record<string, string | null>>({})
    const [pendingMoveIds, setPendingMoveIds] = useState<Record<string, boolean>>({})
    const [moveError, setMoveError] = useState<string | null>(null)
    const [isStageSidebarOpen, setIsStageSidebarOpen] = useState<boolean>(() => !isCompactLayout || hash === '#model')
    const [isStageSidebarExpanded, setIsStageSidebarExpanded] = useState<boolean>(false)
    const prevProductIdRef = useRef(productId)
    const prevCompactRef = useRef(isCompactLayout)
    const prevHashRef = useRef(hash)

    const activeMilestones = React.useMemo(
        () => (milestones || []).filter(milestone => !milestone.deleted),
        [milestones]
    )
    const effectiveIssues = React.useMemo(
        () => applyOptimisticIssueMilestones(issues, optimisticMilestones),
        [issues, optimisticMilestones]
    )
    const activeIssues = React.useMemo(
        () => (effectiveIssues || []).filter(issue => !issue.deleted),
        [effectiveIssues]
    )

    const partCountsById = React.useMemo(
        () => buildIssuePartCounts(activeIssues, comments, text => (text ? collectParts(text).length : 0)),
        [activeIssues, comments]
    )

    const activeProductIdRef = React.useRef(productId)
    activeProductIdRef.current = productId

    React.useEffect(() => {
        setStageScope('all')
        setOptimisticMilestones({})
        setPendingMoveIds({})
        setMoveError(null)
    }, [productId])

    useEffect(() => {
        const productChanged = prevProductIdRef.current !== productId
        const compactChanged = prevCompactRef.current !== isCompactLayout
        const hashChanged = prevHashRef.current !== hash
        prevProductIdRef.current = productId
        prevCompactRef.current = isCompactLayout
        prevHashRef.current = hash

        if (productChanged) {
            setIsStageSidebarOpen(!isCompactLayout || hash === '#model')
            setIsStageSidebarExpanded(false)
            return
        }
        if (compactChanged) {
            setIsStageSidebarOpen(!isCompactLayout || hash === '#model')
            if (isCompactLayout) {
                setIsStageSidebarExpanded(false)
            }
            return
        }
        if (hashChanged) {
            if (hash === '#model') {
                setIsStageSidebarOpen(true)
            } else if (isCompactLayout) {
                setIsStageSidebarOpen(false)
            }
        }
    }, [productId, isCompactLayout, hash])

    const handleSetStageSidebarOpen = useCallback((nextOpen: boolean) => {
        setIsStageSidebarOpen(nextOpen)
        if (isCompactLayout) {
            if (nextOpen && hash !== '#model') {
                void replace(`${pathname}${search}#model`)
            } else if (!nextOpen && hash === '#model') {
                void replace(`${pathname}${search}`)
            }
        }
    }, [isCompactLayout, hash, pathname, search, replace])

    const handleToggleStageSidebar = useCallback(() => {
        handleSetStageSidebarOpen(!isStageSidebarOpen)
    }, [handleSetStageSidebarOpen, isStageSidebarOpen])

    const mountedRef = React.useRef(true)
    React.useEffect(() => () => {
        mountedRef.current = false
    }, [])

    const canEdit = Boolean(
        contextUser && members && (
            contextUser.admin || members.some(member => member.userId === contextUser.userId)
        )
    )
    const canManage = Boolean(
        contextUser && members && (
            contextUser.admin || members.some(member => member.userId === contextUser.userId && member.role === 'manager')
        )
    )
    const canMoveIssues = canUserMoveIssues(contextUser, members)

    // PLANNING DERIVATIONS

    const effectiveStageMode = planningQuery.stage

    const planningSections = React.useMemo(
        () => buildMilestoneIssueGroups(activeMilestones, activeIssues),
        [activeMilestones, activeIssues]
    )

    const updatePlanningQuery = React.useCallback((patch: Partial<PlanningQueryState>) => {
        const nextSearch = buildPlanningSearch(search, patch)
        if (nextSearch !== (search || '')) {
            history.replace({
                pathname,
                search: nextSearch,
                hash,
                state
            })
        }
    }, [history, pathname, search, hash, state])

    // FUNCTIONS

    function getNewIssueModalPath(presetMilestoneId?: string): string {
        if (presetMilestoneId) {
            return `/products/${productId}/issues/new/settings?milestone=${encodeURIComponent(presetMilestoneId)}`
        }
        return `/products/${productId}/issues/new/settings`
    }

    function getIssueCommentsPath(issue: IssueRead): string {
        return `/products/${productId}/issues/${issue.issueId}/comments`
    }

    async function handleDropIssueToGroup(issue: IssueRead, _sourceGroupId: string, targetGroupId: string) {
        if (!canMoveIssues || pendingMoveIds[issue.issueId]) {
            return
        }
        const target = resolveMilestoneMoveTarget(issue, targetGroupId, activeMilestones)
        if (!target) {
            return
        }
        const requestProductId = productId
        const issueId = issue.issueId
        const payload = buildIssueMilestoneUpdatePayload(issue, target.targetMilestoneId)

        setOptimisticMilestones(prev => ({
            ...prev,
            [issueId]: target.targetMilestoneId
        }))
        setPendingMoveIds(prev => ({
            ...prev,
            [issueId]: true
        }))
        setMoveError(null)

        try {
            await IssueClient.updateIssue(requestProductId, issueId, payload)
            if (!mountedRef.current || activeProductIdRef.current !== requestProductId) {
                return
            }
            setOptimisticMilestones(prev => {
                if (!Object.prototype.hasOwnProperty.call(prev, issueId)) {
                    return prev
                }
                const next = { ...prev }
                delete next[issueId]
                return next
            })
        } catch (error) {
            if (!mountedRef.current || activeProductIdRef.current !== requestProductId) {
                return
            }
            setOptimisticMilestones(prev => {
                if (!Object.prototype.hasOwnProperty.call(prev, issueId)) {
                    return prev
                }
                const next = { ...prev }
                delete next[issueId]
                return next
            })
            const reason = error instanceof Error && error.message
                ? error.message
                : 'Update failed.'
            setMoveError(`Could not move #${issue.number} to ${target.targetLabel}: ${reason}`)
        } finally {
            if (mountedRef.current && activeProductIdRef.current === requestProductId) {
                setPendingMoveIds(prev => {
                    if (!prev[issueId]) {
                        return prev
                    }
                    const next = { ...prev }
                    delete next[issueId]
                    return next
                })
            }
        }
    }

    async function handleConfirmDeleteMilestone() {
        if (!deleteMilestoneTarget || deletingMilestone) {
            return
        }
        setDeletingMilestone(true)
        setDeleteMilestoneError(undefined)
        const targetId = deleteMilestoneTarget.milestoneId
        try {
            await MilestoneClient.deleteMilestone(productId, targetId)
            if (mountedRef.current) {
                setDeleteMilestoneTarget(undefined)
                setStageScope(prev => (prev === targetId ? 'all' : prev))
            }
        } catch (error) {
            if (mountedRef.current) {
                setDeleteMilestoneError(error instanceof Error ? error.message : 'Failed to delete milestone.')
            }
        } finally {
            if (mountedRef.current) {
                setDeletingMilestone(false)
            }
        }
    }

    // COLUMNS

    const columns: Column<IssueRead>[] = [
        ...(canMoveIssues ? [{
            id: 'drag',
            label: '',
            ariaLabel: 'Reorder',
            class: 'center nowrap planning-drag-col',
            dataType: 'none' as const,
            sortable: false,
            filterable: false,
            content: () => (
                <span
                    className='planning-drag-handle'
                    aria-hidden='true'
                    title='Drag to move between milestones and Backlog'
                >
                    <DragHandleIcon size={13}/>
                </span>
            )
        }] : []),
        {
            id: 'author',
            label: '🧑',
            ariaLabel: 'Author',
            class: 'center nowrap planning-author-col',
            dataType: 'text',
            filterKind: 'select',
            accessor: issue => usersById[issue.userId]?.name,
            content: issue => (
                <ProductUserPicture userId={issue.userId} productId={productId} class='icon small round'/>
            )
        },
        {
            id: 'number',
            label: '#',
            class: 'center nowrap',
            field: 'number',
            dataType: 'number',
            content: issue => (
                <span className='badge'>
                    {issue.number}
                </span>
            )
        },
        {
            id: 'label',
            label: 'Label',
            class: 'left fill table-truncate-sm',
            field: 'label',
            dataType: 'text',
            content: issue => (
                issue.label
            )
        },
        {
            id: 'status',
            label: 'Status',
            class: 'center nowrap',
            field: 'state',
            dataType: 'enum',
            filterKind: 'select',
            filterShowCounts: true,
            filterAllLabel: `All (${activeIssues.length})`,
            filterOptions: buildIssueStatusFilterOptions,
            content: issue => (
                <span className={`state badge ${issue.state == 'open' ? 'red' : 'green'}`}>
                    {issue.state}
                </span>
            )
        },
        {
            id: 'assignees',
            label: 'Assignees',
            class: 'left assignees',
            hideClass: 'table-hide-md',
            dataType: 'list',
            filterKind: 'select',
            filterEmptyLabel: 'not assigned',
            accessor: issue => issue.assignedUserIds.map(id => usersById[id]?.name || id),
            content: issue => (
                issue.assignedUserIds.length > 0 ? (
                    <div className='table-assignees-list'>
                        {issue.assignedUserIds.map((assignedUserId) => (
                            <ProductUserPicture key={assignedUserId} userId={assignedUserId} productId={productId} class='icon small round'/>
                        ))}
                    </div>
                ) : (
                    <span className='badge stroke italic'>not assigned</span>
                )
            )
        },
        {
            id: 'comments',
            label: 'Comments',
            class: 'center nowrap',
            hideClass: 'table-hide-md',
            dataType: 'number',
            accessor: issue => issue.commentCount ?? 0,
            content: issue => (
                <span className='badge'>
                    {issue.commentCount}
                </span>
            )
        },
        {
            id: 'parts',
            label: 'Parts',
            class: 'center nowrap',
            hideClass: 'table-hide-md',
            dataType: 'number',
            accessor: issue => partCountsById[issue.issueId] ?? 0,
            content: issue => (
                <span className='badge'>
                    <PartCount productId={productId} issueId={issue.issueId}/>
                </span>
            )
        }
    ]

    // TABLE GROUPS

    const tableGroups: TableGroup<IssueRead>[] = planningSections.map(section => {
        if (section.kind === 'milestone' && section.milestone && section.status) {
            const milestone = section.milestone
            const statusLabel = MILESTONE_STATUS_LABELS[section.status]
            return {
                id: section.id,
                label: section.label,
                items: section.issues,
                ariaLabel: `Toggle milestone ${section.label}`,
                badge: (
                    <span className={`overview-status-pill status-${section.status}`}>
                        {statusLabel}
                    </span>
                ),
                meta: (
                    <span>
                        {formatDate(new Date(milestone.start))} {'->'} {formatDate(new Date(milestone.end))} · {section.closedCount}/{section.totalCount} done · {section.openCount} open
                    </span>
                ),
                progress: <MilestoneProgressWidget milestone={milestone}/>,
                emptyMessage: <em>No issues in this milestone yet.</em>,
                emptyFilteredMessage: <em>No matching issues in this milestone.</em>,
                actions: (canEdit || canManage) ? (
                    <>
                        {canEdit && (
                            <button
                                type='button'
                                className='planning-group-action-btn'
                                title={`New issue in ${section.label}`}
                                aria-label={`New issue in ${section.label}`}
                                onClick={() => openModal(getNewIssueModalPath(section.id))}
                            >
                                <PlusIcon size={14}/>
                            </button>
                        )}
                        {canManage && (
                            <>
                                <button
                                    type='button'
                                    className='planning-group-action-btn'
                                    title={`Edit ${section.label}`}
                                    aria-label={`Edit milestone ${section.label}`}
                                    onClick={() => openModal(`/products/${productId}/milestones/${section.id}/settings`)}
                                >
                                    <EditIcon size={14}/>
                                </button>
                                <button
                                    type='button'
                                    className='planning-group-action-btn is-danger'
                                    title={`Delete ${section.label}`}
                                    aria-label={`Delete milestone ${section.label}`}
                                    onClick={() => {
                                        setDeleteMilestoneError(undefined)
                                        setDeleteMilestoneTarget(milestone)
                                    }}
                                >
                                    <DeleteIcon size={14}/>
                                </button>
                            </>
                        )}
                    </>
                ) : undefined
            }
        }
        return {
            id: section.id,
            label: section.label,
            items: section.issues,
            className: 'is-backlog-group',
            ariaLabel: 'Toggle Backlog (Unscheduled)',
            badge: <span className='overview-status-pill status-upcoming'>Unscheduled</span>,
            meta: <span>{section.openCount} open · {section.closedCount} closed</span>,
            emptyMessage: <em>No unscheduled backlog issues.</em>,
            emptyFilteredMessage: <em>No matching backlog issues.</em>,
            actions: canEdit ? (
                <button
                    type='button'
                    className='planning-group-action-btn'
                    title='New backlog issue'
                    aria-label='New backlog issue'
                    onClick={() => openModal(getNewIssueModalPath())}
                >
                    <PlusIcon size={14}/>
                </button>
            ) : undefined
        }
    })

    const footerItems: ProductFooterItem[] = [
        { text: 'List view', image: LeftIcon, hash: '' },
        { text: 'Chart view', image: RightIcon, hash: '#model' }
    ]

    const newIssueModalPath = getNewIssueModalPath()

    const hasNoItems = activeIssues.length === 0 && activeMilestones.length === 0

    const rightSidebar = (
        <SignatureSidebar
            side='right'
            mode='docked'
            size={isStageSidebarExpanded ? 'wide' : 'standard'}
            open={isStageSidebarOpen}
            keepMounted={true}
            bodyScrollable={false}
            ariaLabel='Planning overview sidebar'
            tabs={PLANNING_STAGE_TABS}
            activeTab={effectiveStageMode}
            onTabChange={nextStage => updatePlanningQuery({ stage: nextStage as PlanningStageMode })}
            tabsAriaLabel='Planning stage mode'
            tabsIdPrefix='planning-stage'
            onClose={() => handleSetStageSidebarOpen(false)}
            headerActions={(
                <button
                    type='button'
                    className={`sig-sidebar-icon-btn product-sidebar-expand-btn${isStageSidebarExpanded ? ' is-active' : ''}`}
                    title={isStageSidebarExpanded ? 'Collapse sidebar' : 'Expand sidebar'}
                    aria-label={isStageSidebarExpanded ? 'Collapse sidebar' : 'Expand sidebar'}
                    aria-expanded={isStageSidebarExpanded}
                    onClick={() => setIsStageSidebarExpanded(prev => !prev)}
                >
                    {isStageSidebarExpanded ? <ChevronRightIcon/> : <ChevronLeftIcon/>}
                </button>
            )}
        >
            <PlanningOverviewStage
                milestones={milestones || []}
                issues={effectiveIssues}
                members={members || []}
                comments={comments}
                scope={stageScope}
                stageMode={effectiveStageMode}
                hideStageTabs={true}
                onSelectScope={setStageScope}
                onStageModeChange={nextStage => updatePlanningQuery({ stage: nextStage })}
                onSelectIssue={issue => push(getIssueCommentsPath(issue))}
                onEditMilestone={canManage ? (milestone => openModal(`/products/${productId}/milestones/${milestone.milestoneId}/settings`)) : undefined}
            />
        </SignatureSidebar>
    )

    // RETURN

    return (
        (product && members && issues) ? (
            product.deleted ? (
                <Redirect to='/'/>
            ) : (
                <>
                    <BorderLayout
                        className={`product-issue product-split-view${isStageSidebarExpanded ? ' is-sidebar-expanded' : ''}`}
                        isCompact={isCompactLayout}
                        centerAriaLabel='Issues list'
                        rightAriaLabel='Planning overview sidebar'
                        rightOpen={isStageSidebarOpen}
                        rightSize={isStageSidebarExpanded ? 'wide' : 'standard'}
                        rightSidebar={rightSidebar}
                        onBackdropClick={() => handleSetStageSidebarOpen(false)}
                    >
                        <div className='product-split-center'>
                            <Toolbar label='Issues toolbar'>
                                {contextUser ? (
                                    canEdit ? (
                                        <ToolbarButton
                                            variant='success'
                                            icon={<PlusIcon size={16}/>}
                                            to={modalLink(newIssueModalPath)}
                                            label={<><strong>New</strong> issue</>}
                                        />
                                    ) : (
                                        <ToolbarButton
                                            variant='success'
                                            icon={<PlusIcon size={16}/>}
                                            disabled={true}
                                            title='Requires project member role'
                                            label={<><strong>New</strong> issue</>}
                                        >
                                            <span className='badge'>requires role</span>
                                        </ToolbarButton>
                                    )
                                ) : (
                                    <ToolbarButton
                                        variant='success'
                                        icon={<PlusIcon size={16}/>}
                                        to='/auth/email'
                                        title='Sign in to create an issue'
                                        label={<><strong>New</strong> issue</>}
                                    >
                                        <span className='badge'>requires login</span>
                                    </ToolbarButton>
                                )}
                                {canManage && (
                                    <ToolbarButton
                                        variant='subtle'
                                        icon={<MilestoneIcon size={16}/>}
                                        to={modalLink(`/products/${productId}/milestones/new/settings`)}
                                        label={<><strong>New</strong> milestone</>}
                                    />
                                )}
                                <ToolbarSpacer/>
                                <ToolbarButton
                                    label='Overview'
                                    icon={<MilestoneIcon size={16}/>}
                                    active={isStageSidebarOpen}
                                    activeTone='compare'
                                    expanded={isStageSidebarOpen}
                                    title={isStageSidebarOpen ? 'Hide Planning Overview sidebar' : 'Show Planning Overview sidebar'}
                                    ariaLabel='Toggle Planning Overview sidebar'
                                    onClick={handleToggleStageSidebar}
                                />
                            </Toolbar>

                            {hasNoItems ? (
                                <div className='main center'>
                                    <div>
                                        <img src={IssueIcon} alt=''/>
                                        <p>No issues found.</p>
                                        {canEdit && (
                                            <div className='planning-empty-actions'>
                                                <button
                                                    type='button'
                                                    className='planning-group-action-btn'
                                                    onClick={() => openModal(newIssueModalPath)}
                                                >
                                                    <PlusIcon size={14}/>
                                                    <span>New issue</span>
                                                </button>
                                                {canManage && activeMilestones.length === 0 && (
                                                    <button
                                                        type='button'
                                                        className='planning-group-action-btn'
                                                        onClick={() => openModal(`/products/${productId}/milestones/new/settings`)}
                                                    >
                                                        <MilestoneIcon size={14}/>
                                                        <span>New milestone</span>
                                                    </button>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            ) : (
                                <div className='main'>
                                    {moveError && (
                                        <div
                                            className='planning-move-feedback is-error'
                                            role='alert'
                                        >
                                            <span>{moveError}</span>
                                            <button
                                                type='button'
                                                className='planning-move-feedback-close'
                                                aria-label='Dismiss move error notification'
                                                onClick={() => setMoveError(null)}
                                            >
                                                <CloseIcon size={12}/>
                                            </button>
                                        </div>
                                    )}
                                    <Table
                                        columns={columns}
                                        items={activeIssues}
                                        groups={tableGroups}
                                        hideEmptyGroupsOnFilter={false}
                                        groupDrag={{
                                            enabled: canMoveIssues,
                                            canDragItem: issue => !pendingMoveIds[issue.issueId],
                                            canDropOnGroup: (issue, _sourceGroupId, targetGroupId) =>
                                                Boolean(resolveMilestoneMoveTarget(issue, targetGroupId, activeMilestones)),
                                            getRowClassName: issue => (
                                                pendingMoveIds[issue.issueId] ? 'is-saving-row' : undefined
                                            ),
                                            onDropItem: handleDropIssueToGroup
                                        }}
                                        rowKey={issue => issue.issueId}
                                        filters={issueFilters}
                                        onFiltersChange={handleIssueFiltersChange}
                                        emptyFilteredMessage='No matching issues.'
                                        onClick={issue => push(getIssueCommentsPath(issue))}
                                    />
                                </div>
                            )}
                            <LegalFooter/>
                        </div>
                    </BorderLayout>
                    <ProductFooter items={footerItems}/>
                    <ConfirmDialog
                        open={Boolean(deleteMilestoneTarget)}
                        onClose={() => {
                            if (!deletingMilestone) {
                                setDeleteMilestoneTarget(undefined)
                                setDeleteMilestoneError(undefined)
                            }
                        }}
                        onConfirm={handleConfirmDeleteMilestone}
                        title='Delete milestone?'
                        subtitle={deleteMilestoneTarget?.label}
                        message='This milestone will be deleted. Linked issues will return to Backlog. This action cannot be undone.'
                        confirmLabel={deletingMilestone ? 'Deleting...' : 'Delete'}
                        tone='danger'
                        busy={deletingMilestone}
                        errorMessage={deleteMilestoneError}
                    />
                </>
            )
        ) : (
            <LoadingView/>
        )
    )
}
