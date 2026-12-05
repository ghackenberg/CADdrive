import * as React from 'react'
import { useState, useEffect, useContext } from 'react'
import { Redirect, useParams } from 'react-router'

import { CommentClient } from 'productboard-client'
import { IssueRead } from 'productboard-common'

import { LoadingView } from './Loading'
import { useDisplayLocation } from '../../contexts/DisplayLocation'
import { UserContext } from '../../contexts/User'
import { calculateActual } from '../../functions/burndown'
import { collectParts } from '../../functions/markdown'
import { buildIssuePartCounts, buildIssueStatusFilterOptions } from '../../functions/tableEngine'
import { formatDateHourMinute } from '../../functions/time'
import { useMilestone, useProduct } from '../../hooks/entity'
import { useAsyncHistory } from '../../hooks/history'
import { useMembers, useIssues } from '../../hooks/list'
import { useIssuesComments, useUsersMap } from '../../hooks/map'
import { useModalRoute } from '../../hooks/useModalRoute'
import { useIssueStateFilter } from '../../hooks/useTableState'
import { PartCount } from '../counts/Parts'
import { CheckIcon, EditIcon, MilestoneIcon, PlusIcon, RotateIcon } from '../icons/EditorIcons'
import { ConfirmDialog } from '../modal/ConfirmDialog'
import { LegalFooter } from '../snippets/LegalFooter'
import { ProductFooter, ProductFooterItem } from '../snippets/ProductFooter'
import { Toolbar, ToolbarButton, ToolbarDropdownItem, ToolbarSpacer } from '../toolbar/Toolbar'
import { ProductUserName } from '../values/ProductUserName'
import { ProductUserPicture } from '../values/ProductUserPicture'
import { BurndownChartWidget } from '../widgets/BurndownChart'
import { Column, Table } from '../widgets/Table'

import RightIcon from '/src/images/chart.png'
import IssueIcon from '/src/images/issue.png'
import LeftIcon from '/src/images/list.png'

export const ProductMilestoneIssueView = () => {

    // HISTORY
    
    const { push } = useAsyncHistory()

    // CONTEXTS

    const { contextUser } = useContext(UserContext)

    // LOCATION

    const { hash } = useDisplayLocation()
    const { modalLink, openModal } = useModalRoute()

    // PARAMS

    const { productId, milestoneId } = useParams<{ productId: string, milestoneId: string }>()

    // FILTER

    const { filters: issueFilters, onFiltersChange: handleIssueFiltersChange } = useIssueStateFilter(`${productId}:${milestoneId}`)

    // ENTITIES

    const product = useProduct(productId)
    const members = useMembers(productId)
    const milestone = useMilestone(productId, milestoneId)
    const issues = useIssues(productId, milestoneId)
    const comments = useIssuesComments(productId, milestoneId)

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
        return ids
    }, [issues])
    const usersById = useUsersMap(userIds)

    const partCountsById = React.useMemo(
        () => buildIssuePartCounts(issues || [], comments, text => (text ? collectParts(text).length : 0)),
        [issues, comments]
    )

    // INITIAL STATES

    const initialTotal = issues && issues.length
    const initialActual = milestone && issues && comments && calculateActual(milestone.start, milestone.end, issues, comments)
    
    // STATES

    // - Computations
    const [total, setTotalIssueCount] = useState(initialTotal)
    const [actual, setActualBurndown] = useState(initialActual)
    const [toggleTarget, setToggleTarget] = useState<{ issue: IssueRead; action: 'close' | 'reopen' }>()
    const [toggling, setToggling] = useState(false)
    const [toggleError, setToggleError] = useState<string>()

    const mountedRef = React.useRef(true)
    React.useEffect(() => () => {
        mountedRef.current = false
    }, [])

    const canManage = Boolean(
        contextUser && members && (
            contextUser.admin || members.some(member => member.userId === contextUser.userId && member.role === 'manager')
        )
    )
    const canEditIssue = Boolean(
        contextUser && members && (
            contextUser.admin || members.some(member => member.userId === contextUser.userId)
        )
    )

    // EFFECTS

    useEffect(() => {
        function updateActualBurndown() {
            setActualBurndown(milestone && issues && comments && calculateActual(milestone.start, milestone.end, issues, comments))
        }
        let interval: NodeJS.Timer
        const timeout = setTimeout(() => {
            interval = setInterval(updateActualBurndown, 1000)
            updateActualBurndown()
        }, 1000 - Date.now() % 1000)
        return () => {
            clearTimeout(timeout)
            interval && clearInterval(interval)
        }
    })

    useEffect(() => {
        if (issues) {
            setTotalIssueCount(issues.length)
        } else {
            setTotalIssueCount(undefined)
        }
    }, [issues])

    useEffect(() => {
        if (milestone && issues && comments) {
            setActualBurndown(calculateActual(milestone.start, milestone.end, issues, comments))
        } else {
            setActualBurndown(undefined)
        }
    }, [milestone, issues, comments])

    // FUNCTIONS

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

    async function handleClickIssue(issue: IssueRead) {
        await push(`/products/${productId}/milestones/${milestoneId}/issues/${issue.issueId}/comments`)
    }
    
    // CONSTANTS

    const columns: Column<IssueRead>[] = [
        {
            id: 'author',
            label: '🧑',
            ariaLabel: 'Author',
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
                issue.number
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
            filterAllLabel: `All (${issues ? issues.length : 0})`,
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
        },
        {
            id: 'actions',
            label: '🛠️',
            class: 'center',
            dataType: 'none',
            sortable: false,
            filterable: false,
            content: issue => (
                canEditIssue ? (
                    <div className='table-row-actions'>
                        <button
                            type='button'
                            className='table-row-action-btn'
                            title='Edit issue'
                            aria-label={`Edit issue #${issue.number}`}
                            onClick={event => {
                                event.stopPropagation()
                                openModal(`/products/${productId}/milestones/${milestoneId}/issues/${issue.issueId}/settings`)
                            }}
                        >
                            <EditIcon size={16}/>
                        </button>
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
                    </div>
                ) : null
            )
        }
    ]

    const items: ProductFooterItem[] = [
        { text: 'List view', image: LeftIcon, hash: '' },
        { text: 'Chart view', image: RightIcon, hash: '#model' }
    ]

    const chartToolbarActions: ToolbarDropdownItem[] = [
        contextUser ? (
            canManage ? {
                key: 'edit-milestone',
                label: 'Edit milestone',
                icon: <EditIcon size={16}/>,
                onSelect: () => openModal(`/products/${productId}/milestones/${milestoneId}/settings`)
            } : {
                key: 'edit-milestone',
                label: 'Edit milestone (requires role)',
                icon: <EditIcon size={16}/>,
                disabled: true,
                title: 'Requires manager role'
            }
        ) : {
            key: 'edit-milestone',
            label: 'Edit milestone (requires login)',
            icon: <EditIcon size={16}/>,
            to: '/auth/email'
        },
        contextUser ? (
            canEditIssue ? {
                key: 'new-issue',
                label: 'New issue',
                icon: <PlusIcon size={16}/>,
                onSelect: () => openModal(`/products/${productId}/milestones/${milestoneId}/issues/new/settings`)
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
        {
            key: 'all-milestones',
            label: 'All milestones',
            icon: <MilestoneIcon size={16}/>,
            to: `/products/${productId}/milestones`
        }
    ]

    // RETURN

    return (
        (issues && product && milestone) ? (
            product.deleted ? (
                <Redirect to='/'/>
            ) : (
                <>
                    <main className= {`view product-milestone-issue sidebar ${!hash ? 'hidden' : 'visible'}`}>
                        <div>
                            <Toolbar label='Milestone issues toolbar'>
                                {contextUser ? (
                                    canEditIssue ? (
                                        <ToolbarButton
                                            variant='success'
                                            icon={<PlusIcon size={16}/>}
                                            to={modalLink(`/products/${productId}/milestones/${milestoneId}/issues/new/settings`)}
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
                                <ToolbarSpacer/>
                                {contextUser ? (
                                    canManage ? (
                                        <ToolbarButton
                                            variant='subtle'
                                            icon={<EditIcon size={16}/>}
                                            to={modalLink(`/products/${productId}/milestones/${milestoneId}/settings`)}
                                            label={<><strong>Edit</strong> milestone</>}
                                        />
                                    ) : (
                                        <ToolbarButton
                                            variant='subtle'
                                            icon={<EditIcon size={16}/>}
                                            disabled={true}
                                            title='Requires manager role'
                                            label={<><strong>Edit</strong> milestone</>}
                                        >
                                            <span className='badge'>requires role</span>
                                        </ToolbarButton>
                                    )
                                ) : (
                                    <ToolbarButton
                                        variant='subtle'
                                        icon={<EditIcon size={16}/>}
                                        to='/auth/email'
                                        title='Sign in to edit this milestone'
                                        label={<><strong>Edit</strong> milestone</>}
                                    >
                                        <span className='badge'>requires login</span>
                                    </ToolbarButton>
                                )}
                            </Toolbar>
                            <div className='header'>
                                <h1>
                                    {milestone.label}
                                </h1>
                                <p>
                                    <ProductUserPicture productId={productId} userId={milestone.userId} class='icon small round'/>
                                    <span> </span>
                                    <ProductUserName productId={productId} userId={milestone.userId}/>
                                    <span> created this milestone on </span>
                                    <span className='date'>{formatDateHourMinute(new Date(milestone.created))}</span>
                                </p>
                                <p style={{color: 'gray'}}>
                                    <span>This milestone starts on</span>    
                                    <span className='badge stroke'>
                                        {formatDateHourMinute(new Date(milestone.start))}
                                    </span>
                                    <span className='milestone-end-label'>and ends on</span>  
                                    <span className='badge stroke'>
                                        {formatDateHourMinute(new Date(milestone.end))}
                                    </span>
                                </p>
                            </div>
                            { issues.length == 0 ? (
                                <div className='main center'>
                                    <div>
                                        <img src={IssueIcon}/>
                                        <p>No issues found.</p>
                                    </div>
                                </div>
                            ) : (
                                <div className='main'>
                                    <Table
                                        columns={columns}
                                        items={issues}
                                        rowKey={issue => issue.issueId}
                                        filters={issueFilters}
                                        onFiltersChange={handleIssueFiltersChange}
                                        emptyFilteredMessage='No matching issues.'
                                        onClick={handleClickIssue}
                                    />
                                </div>
                            ) }
                            <LegalFooter/>
                        </div>
                        <div>
                            <BurndownChartWidget
                                start={milestone.start}
                                end={milestone.end}
                                total={total}
                                actual={actual}
                                showToolbar={true}
                                toolbarActions={chartToolbarActions}
                            />
                        </div>
                    </main>                            
                    <ProductFooter items={items}/>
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
                </>
            )
        ) : (
            <LoadingView/>
        )
    )
}