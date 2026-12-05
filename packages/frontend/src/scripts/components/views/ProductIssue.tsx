import * as React from 'react'
import { useState, useContext } from 'react'
import { Redirect, useHistory, useParams } from 'react-router'

import { CommentClient, IssueClient, MilestoneClient } from 'productboard-client'
import { IssueRead, MilestoneRead } from 'productboard-common'

import { LoadingView } from './Loading'
import { useDisplayLocation } from '../../contexts/DisplayLocation'
import { UserContext } from '../../contexts/User'
import { collectParts } from '../../functions/markdown'
import { classifyMilestoneStatus, MilestoneRoadmapStatus } from '../../functions/overviewCharts'
import {
    buildMilestoneIssueGroups,
    buildPlanningSearch,
    isMilestoneScope,
    PlanningQueryState,
    resolveBacklogSummary,
    resolvePlanningQueryFromSearch
} from '../../functions/planningView'
import { buildIssuePartCounts, buildIssueStatusFilterOptions } from '../../functions/tableEngine'
import { formatDate, formatDateHourMinute } from '../../functions/time'
import { useProduct } from '../../hooks/entity'
import { useAsyncHistory } from '../../hooks/history'
import { useIssues, useMembers, useMilestones } from '../../hooks/list'
import { useIssuesComments, useUsersMap } from '../../hooks/map'
import { useModalRoute } from '../../hooks/useModalRoute'
import { useIssueStateFilter } from '../../hooks/useTableState'
import { PartCount } from '../counts/Parts'
import { CheckIcon, DeleteIcon, EditIcon, MilestoneIcon, PlusIcon, RotateIcon } from '../icons/EditorIcons'
import { ConfirmDialog } from '../modal/ConfirmDialog'
import { LegalFooter } from '../snippets/LegalFooter'
import { ProductFooter, ProductFooterItem } from '../snippets/ProductFooter'
import { SignatureTabItem, SignatureTabs } from '../tabs/SignatureTabs'
import { Toolbar, ToolbarButton, ToolbarDropdownItem, ToolbarGroup, ToolbarSpacer } from '../toolbar/Toolbar'
import { MilestoneName } from '../values/MilestoneName'
import { ProductUserName } from '../values/ProductUserName'
import { ProductUserPicture } from '../values/ProductUserPicture'
import { MilestoneProgressWidget } from '../widgets/MilestoneProgress'
import { PlanningOverviewStage } from '../widgets/PlanningOverviewStage'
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

    const { push } = useAsyncHistory()
    const history = useHistory()

    // CONTEXTS

    const { contextUser } = useContext(UserContext)

    // LOCATION

    const { pathname, search, hash, state } = useDisplayLocation()
    const { modalLink, openModal } = useModalRoute()

    // PARAMS

    const { productId } = useParams<{ productId: string }>()

    // QUERY & FILTER

    const planningQuery = resolvePlanningQueryFromSearch(search)
    const { filters: issueFilters, onFiltersChange: handleIssueFiltersChange } = useIssueStateFilter(
        `${productId}:${planningQuery.scope}`
    )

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

    const activeMilestones = React.useMemo(
        () => (milestones || []).filter(milestone => !milestone.deleted),
        [milestones]
    )
    const activeIssues = React.useMemo(
        () => (issues || []).filter(issue => !issue.deleted),
        [issues]
    )

    const milestoneLabelById = React.useMemo(() => {
        const map: Record<string, string> = {}
        for (const milestone of activeMilestones) {
            map[milestone.milestoneId] = milestone.label
        }
        return map
    }, [activeMilestones])

    const partCountsById = React.useMemo(
        () => buildIssuePartCounts(activeIssues, comments, text => (text ? collectParts(text).length : 0)),
        [activeIssues, comments]
    )

    // STATES

    const [deleteTarget, setDeleteTarget] = useState<IssueRead>()
    const [deleting, setDeleting] = useState(false)
    const [deleteError, setDeleteError] = useState<string>()

    const [toggleTarget, setToggleTarget] = useState<{ issue: IssueRead; action: 'close' | 'reopen' }>()
    const [toggling, setToggling] = useState(false)
    const [toggleError, setToggleError] = useState<string>()

    const [deleteMilestoneTarget, setDeleteMilestoneTarget] = useState<MilestoneRead>()
    const [deletingMilestone, setDeletingMilestone] = useState(false)
    const [deleteMilestoneError, setDeleteMilestoneError] = useState<string>()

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

    // PLANNING DERIVATIONS

    const selectedMilestone = isMilestoneScope(planningQuery.scope)
        ? activeMilestones.find(milestone => milestone.milestoneId === planningQuery.scope)
        : undefined
    const effectiveScope = isMilestoneScope(planningQuery.scope) && milestones !== undefined && !selectedMilestone
        ? 'all'
        : planningQuery.scope
    const effectiveGroupMode = planningQuery.group
    const effectiveStageMode = planningQuery.stage

    const planningSections = React.useMemo(
        () => buildMilestoneIssueGroups(activeMilestones, activeIssues),
        [activeMilestones, activeIssues]
    )
    const backlogSummary = React.useMemo(
        () => resolveBacklogSummary(activeMilestones, activeIssues),
        [activeMilestones, activeIssues]
    )

    const isGroupedMode = effectiveScope === 'all' && effectiveGroupMode === 'milestone' && activeMilestones.length > 0
    const showMilestoneColumn = effectiveScope === 'all' && !isGroupedMode

    const scopedIssues = React.useMemo(() => {
        if (effectiveScope === 'unscheduled') {
            return backlogSummary.issues
        }
        if (isMilestoneScope(effectiveScope)) {
            return activeIssues.filter(issue => issue.milestoneId === effectiveScope)
        }
        return activeIssues
    }, [effectiveScope, activeIssues, backlogSummary.issues])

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
        if (isMilestoneScope(effectiveScope)) {
            return `/products/${productId}/issues/${issue.issueId}/comments?scope=${encodeURIComponent(effectiveScope)}`
        }
        return `/products/${productId}/issues/${issue.issueId}/comments`
    }

    async function handleConfirmDelete() {
        if (!deleteTarget || deleting) {
            return
        }
        setDeleting(true)
        setDeleteError(undefined)
        try {
            await IssueClient.deleteIssue(productId, deleteTarget.issueId)
            if (mountedRef.current) {
                setDeleteTarget(undefined)
            }
        } catch (error) {
            if (mountedRef.current) {
                setDeleteError(error instanceof Error ? error.message : 'Failed to delete issue.')
            }
        } finally {
            if (mountedRef.current) {
                setDeleting(false)
            }
        }
    }

    async function handleConfirmToggle() {
        if (!toggleTarget || toggling) {
            return
        }
        setToggling(true)
        setToggleError(undefined)
        try {
            await CommentClient.addComment(productId, toggleTarget.issue.issueId, {
                action: toggleTarget.action,
                text: ''
            })
            if (mountedRef.current) {
                setToggleTarget(undefined)
            }
        } catch (error) {
            if (mountedRef.current) {
                setToggleError(error instanceof Error ? error.message : 'Failed to update issue status.')
            }
        } finally {
            if (mountedRef.current) {
                setToggling(false)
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
                if (effectiveScope === targetId) {
                    updatePlanningQuery({ scope: 'all', stage: 'roadmap' })
                }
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

    const allColumns: Column<IssueRead>[] = [
        {
            id: 'author',
            label: '🧑',
            ariaLabel: 'Author',
            class: 'center',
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
            filterAllLabel: `All (${scopedIssues.length})`,
            filterOptions: buildIssueStatusFilterOptions,
            content: issue => (
                <span className={`state badge ${issue.state == 'open' ? 'red' : 'green'}`}>
                    {issue.state}
                </span>
            )
        },
        {
            id: 'milestone',
            label: 'Milestone',
            class: 'center nowrap',
            hideClass: 'table-hide-md',
            dataType: 'enum',
            filterKind: 'select',
            filterEmptyLabel: 'not scheduled',
            accessor: issue => (issue.milestoneId ? milestoneLabelById[issue.milestoneId] : undefined),
            content: issue => (
                issue.milestoneId && milestoneLabelById[issue.milestoneId] ? (
                    <MilestoneName productId={productId} milestoneId={issue.milestoneId} class='badge'/>
                ) : (
                    <span className='badge stroke italic'>not scheduled</span>
                )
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
        },
        {
            id: 'actions',
            label: '🛠️',
            class: 'center',
            dataType: 'none',
            sortable: false,
            filterable: false,
            content: issue => (
                canEdit ? (
                    <div className='table-row-actions'>
                        {issue.state == 'open' ? (
                            <button
                                type='button'
                                className='table-row-action-btn'
                                title='Close issue'
                                aria-label={`Close issue #${issue.number}`}
                                onClick={event => {
                                    event.stopPropagation()
                                    setToggleError(undefined)
                                    setToggleTarget({ issue, action: 'close' })
                                }}
                            >
                                <CheckIcon size={16}/>
                            </button>
                        ) : (
                            <button
                                type='button'
                                className='table-row-action-btn'
                                title='Re-open issue'
                                aria-label={`Re-open issue #${issue.number}`}
                                onClick={event => {
                                    event.stopPropagation()
                                    setToggleError(undefined)
                                    setToggleTarget({ issue, action: 'reopen' })
                                }}
                            >
                                <RotateIcon size={16}/>
                            </button>
                        )}
                        <button
                            type='button'
                            className='table-row-action-btn'
                            title='Edit issue'
                            aria-label={`Edit issue #${issue.number}`}
                            onClick={event => {
                                event.stopPropagation()
                                openModal(`/products/${productId}/issues/${issue.issueId}/settings`)
                            }}
                        >
                            <EditIcon size={16}/>
                        </button>
                        <button
                            type='button'
                            className='table-row-action-btn is-danger'
                            title='Delete issue'
                            aria-label={`Delete issue #${issue.number}`}
                            onClick={event => {
                                event.stopPropagation()
                                setDeleteError(undefined)
                                setDeleteTarget(issue)
                            }}
                        >
                            <DeleteIcon size={16}/>
                        </button>
                    </div>
                ) : null
            )
        }
    ]

    const columns = showMilestoneColumn
        ? allColumns
        : allColumns.filter(column => column.id !== 'milestone')

    // SCOPE STRIP & TABLE GROUPS

    const scopeTabItems: SignatureTabItem[] = [
        {
            id: 'all',
            label: 'All',
            badge: activeIssues.length,
            title: 'Show all issues across milestones and backlog'
        },
        {
            id: 'unscheduled',
            label: 'Backlog',
            badge: backlogSummary.totalCount,
            title: 'Show unscheduled backlog issues'
        },
        ...planningSections
            .filter(section => section.kind === 'milestone')
            .map<SignatureTabItem>(section => ({
                id: section.id,
                label: section.label,
                badge: section.openCount,
                tone: section.status === 'overdue' ? 'danger' : (section.status === 'active' ? 'focus' : undefined),
                title: `${section.label} (${section.openCount} open, ${section.closedCount} closed)`
            }))
    ]

    const tableGroups: TableGroup<IssueRead>[] | undefined = isGroupedMode
        ? planningSections.map(section => {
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
                    actions: (
                        <>
                            <button
                                type='button'
                                className='planning-group-action-btn'
                                title={`Focus on ${section.label}`}
                                onClick={() => updatePlanningQuery({ scope: section.id, stage: 'burndown' })}
                            >
                                Focus
                            </button>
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
                                <button
                                    type='button'
                                    className='planning-group-action-btn'
                                    title={`Edit ${section.label}`}
                                    aria-label={`Edit milestone ${section.label}`}
                                    onClick={() => openModal(`/products/${productId}/milestones/${section.id}/settings`)}
                                >
                                    <EditIcon size={14}/>
                                </button>
                            )}
                        </>
                    )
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
                actions: (
                    <>
                        <button
                            type='button'
                            className='planning-group-action-btn'
                            title='Focus on backlog'
                            onClick={() => updatePlanningQuery({ scope: 'unscheduled' })}
                        >
                            Focus
                        </button>
                        {canEdit && (
                            <button
                                type='button'
                                className='planning-group-action-btn'
                                title='New backlog issue'
                                aria-label='New backlog issue'
                                onClick={() => openModal(getNewIssueModalPath())}
                            >
                                <PlusIcon size={14}/>
                            </button>
                        )}
                    </>
                )
            }
        })
        : undefined

    const footerItems: ProductFooterItem[] = [
        { text: 'List view', image: LeftIcon, hash: '' },
        { text: 'Chart view', image: RightIcon, hash: '#model' }
    ]

    const newIssuePresetId = isMilestoneScope(effectiveScope) ? effectiveScope : undefined
    const newIssueModalPath = getNewIssueModalPath(newIssuePresetId)

    const stageContextActions: ToolbarDropdownItem[] = [
        contextUser ? (
            canEdit ? {
                key: 'new-issue',
                label: 'New issue',
                icon: <PlusIcon size={16}/>,
                onSelect: () => openModal(newIssueModalPath)
            } : {
                key: 'new-issue',
                label: 'New issue (requires role)',
                icon: <PlusIcon size={16}/>,
                disabled: true,
                title: 'Requires project member role'
            }
        ) : {
            key: 'new-issue',
            label: 'New issue (requires login)',
            icon: <PlusIcon size={16}/>,
            to: '/auth/email'
        },
        ...(canManage ? [{
            key: 'new-milestone',
            label: 'New milestone',
            icon: <MilestoneIcon size={16}/>,
            onSelect: () => openModal(`/products/${productId}/milestones/new/settings`)
        }] : [])
    ]

    const selectedMilestoneCounts = React.useMemo(() => {
        if (!selectedMilestone) {
            return undefined
        }
        const milestoneIssues = activeIssues.filter(issue => issue.milestoneId === selectedMilestone.milestoneId)
        const openCount = milestoneIssues.filter(issue => issue.state !== 'closed').length
        const closedCount = milestoneIssues.length - openCount
        const status = classifyMilestoneStatus(
            selectedMilestone.start,
            selectedMilestone.end,
            openCount,
            closedCount,
            Date.now()
        )
        return { openCount, closedCount, totalCount: milestoneIssues.length, status }
    }, [selectedMilestone, activeIssues])

    const hasNoItemsInScope = isGroupedMode
        ? activeIssues.length === 0 && activeMilestones.length === 0
        : scopedIssues.length === 0

    // RETURN

    return (
        (product && members && issues) ? (
            product.deleted ? (
                <Redirect to='/'/>
            ) : (
                <>
                    <main className={`view product-issue sidebar ${!hash ? 'hidden' : 'visible'}`}>
                        <div>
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
                                {effectiveScope === 'all' && activeMilestones.length > 0 && (
                                    <ToolbarGroup label='Issue grouping'>
                                        <ToolbarButton
                                            label='Grouped'
                                            active={effectiveGroupMode === 'milestone'}
                                            pressed={effectiveGroupMode === 'milestone'}
                                            title='Group issues by milestone and backlog'
                                            onClick={() => updatePlanningQuery({ group: 'milestone' })}
                                        />
                                        <ToolbarButton
                                            label='Flat'
                                            active={effectiveGroupMode === 'flat'}
                                            pressed={effectiveGroupMode === 'flat'}
                                            title='Show flat sortable issue list'
                                            onClick={() => updatePlanningQuery({ group: 'flat' })}
                                        />
                                    </ToolbarGroup>
                                )}
                            </Toolbar>

                            <div className='planning-scope-bar'>
                                <SignatureTabs
                                    items={scopeTabItems}
                                    activeId={effectiveScope}
                                    onChange={nextScope => {
                                        const nextStage = isMilestoneScope(nextScope)
                                            ? (effectiveStageMode === 'workload' ? 'workload' : 'burndown')
                                            : (effectiveStageMode === 'burndown' ? 'roadmap' : effectiveStageMode)
                                        updatePlanningQuery({ scope: nextScope, stage: nextStage })
                                    }}
                                    ariaLabel='Planning scope'
                                    mode='filter'
                                    variant='pill'
                                    size='sm'
                                    overflow='scroll'
                                    className='planning-scope-strip'
                                />
                            </div>

                            {selectedMilestone && selectedMilestoneCounts && (
                                <section className='planning-milestone-banner' aria-label='Selected milestone summary'>
                                    <div className='planning-milestone-banner-top'>
                                        <div className='planning-milestone-banner-title'>
                                            <h2>{selectedMilestone.label}</h2>
                                            <span className={`overview-status-pill status-${selectedMilestoneCounts.status}`}>
                                                {MILESTONE_STATUS_LABELS[selectedMilestoneCounts.status]}
                                            </span>
                                        </div>
                                        {canManage && (
                                            <div className='planning-milestone-banner-actions'>
                                                <button
                                                    type='button'
                                                    className='planning-group-action-btn'
                                                    onClick={() => openModal(`/products/${productId}/milestones/${selectedMilestone.milestoneId}/settings`)}
                                                >
                                                    <EditIcon size={14}/>
                                                    <span>Edit milestone</span>
                                                </button>
                                                <button
                                                    type='button'
                                                    className='planning-group-action-btn is-danger'
                                                    onClick={() => {
                                                        setDeleteMilestoneError(undefined)
                                                        setDeleteMilestoneTarget(selectedMilestone)
                                                    }}
                                                >
                                                    <DeleteIcon size={14}/>
                                                    <span>Delete milestone</span>
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                    <div className='planning-milestone-banner-meta'>
                                        <span className='planning-milestone-creator'>
                                            <ProductUserPicture productId={productId} userId={selectedMilestone.userId} class='icon small round'/>
                                            <ProductUserName productId={productId} userId={selectedMilestone.userId}/>
                                            <span>created on {formatDateHourMinute(new Date(selectedMilestone.created))}</span>
                                        </span>
                                        <span className='planning-milestone-dates'>
                                            {formatDateHourMinute(new Date(selectedMilestone.start))} {'->'} {formatDateHourMinute(new Date(selectedMilestone.end))}
                                        </span>
                                    </div>
                                    <div className='planning-milestone-banner-progress'>
                                        <MilestoneProgressWidget milestone={selectedMilestone}/>
                                        <span>
                                            {selectedMilestoneCounts.closedCount}/{selectedMilestoneCounts.totalCount} closed · {selectedMilestoneCounts.openCount} open
                                        </span>
                                    </div>
                                </section>
                            )}

                            {hasNoItemsInScope ? (
                                <div className='main center'>
                                    <div>
                                        <img src={IssueIcon} alt=''/>
                                        <p>
                                            {effectiveScope === 'unscheduled'
                                                ? 'No unscheduled issues in backlog.'
                                                : (selectedMilestone
                                                    ? 'No issues in this milestone yet.'
                                                    : 'No issues found.')}
                                        </p>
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
                                                {canManage && effectiveScope === 'all' && activeMilestones.length === 0 && (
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
                                    <Table
                                        columns={columns}
                                        items={scopedIssues}
                                        groups={tableGroups}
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
                        <div>
                            <PlanningOverviewStage
                                milestones={milestones || []}
                                issues={issues}
                                members={members}
                                comments={comments}
                                scope={effectiveScope}
                                stageMode={effectiveStageMode}
                                onSelectScope={nextScope => updatePlanningQuery({ scope: nextScope, stage: effectiveStageMode })}
                                onStageModeChange={nextStage => updatePlanningQuery({ stage: nextStage })}
                                onSelectIssue={issue => push(getIssueCommentsPath(issue))}
                                onEditMilestone={canManage ? (milestone => openModal(`/products/${productId}/milestones/${milestone.milestoneId}/settings`)) : undefined}
                                toolbarActions={stageContextActions}
                            />
                        </div>
                    </main>
                    <ProductFooter items={footerItems}/>
                    <ConfirmDialog
                        open={Boolean(deleteTarget)}
                        onClose={() => {
                            if (!deleting) {
                                setDeleteTarget(undefined)
                                setDeleteError(undefined)
                            }
                        }}
                        onConfirm={handleConfirmDelete}
                        title='Delete issue?'
                        subtitle={deleteTarget ? `#${deleteTarget.number} · ${deleteTarget.label}` : undefined}
                        message='This issue and its comments will be deleted. This action cannot be undone.'
                        confirmLabel={deleting ? 'Deleting...' : 'Delete'}
                        tone='danger'
                        busy={deleting}
                        errorMessage={deleteError}
                    />
                    <ConfirmDialog
                        open={Boolean(toggleTarget)}
                        onClose={() => {
                            if (!toggling) {
                                setToggleTarget(undefined)
                                setToggleError(undefined)
                            }
                        }}
                        onConfirm={handleConfirmToggle}
                        title={toggleTarget?.action === 'close' ? 'Close issue?' : 'Re-open issue?'}
                        subtitle={toggleTarget ? `#${toggleTarget.issue.number} · ${toggleTarget.issue.label}` : undefined}
                        message={toggleTarget?.action === 'close'
                            ? 'Close this issue without adding a comment?'
                            : 'Re-open this issue without adding a comment?'}
                        confirmLabel={toggling
                            ? 'Updating...'
                            : (toggleTarget?.action === 'close' ? 'Close issue' : 'Re-open issue')}
                        tone='primary'
                        busy={toggling}
                        errorMessage={toggleError}
                    />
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
