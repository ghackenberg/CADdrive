import * as React from 'react'
import { useState, useContext } from 'react'
import { Redirect, useParams } from 'react-router'

import { IssueClient } from 'productboard-client'
import { IssueRead } from 'productboard-common'

import { LoadingView } from './Loading'
import { useDisplayLocation } from '../../contexts/DisplayLocation'
import { UserContext } from '../../contexts/User'
import { collectParts } from '../../functions/markdown'
import { buildIssuePartCounts, buildIssueStatusFilterOptions } from '../../functions/tableEngine'
import { useProduct } from '../../hooks/entity'
import { useAsyncHistory } from '../../hooks/history'
import { useIssues, useMembers, useMilestones } from '../../hooks/list'
import { useIssuesComments, useUsersMap } from '../../hooks/map'
import { useModalRoute } from '../../hooks/useModalRoute'
import { useIssueStateFilter } from '../../hooks/useTableState'
import { PartCount } from '../counts/Parts'
import { DeleteIcon, EditIcon, MilestoneIcon, PlusIcon } from '../icons/EditorIcons'
import { ConfirmDialog } from '../modal/ConfirmDialog'
import { LegalFooter } from '../snippets/LegalFooter'
import { ProductFooter, ProductFooterItem } from '../snippets/ProductFooter'
import { Toolbar, ToolbarButton, ToolbarDropdownItem } from '../toolbar/Toolbar'
import { MilestoneName } from '../values/MilestoneName'
import { ProductUserPicture } from '../values/ProductUserPicture'
import { IssuesOverviewChart } from '../widgets/IssuesOverviewChart'
import { Column, Table } from '../widgets/Table'

import RightIcon from '/src/images/chart.png'
import IssueIcon from '/src/images/issue.png'
import LeftIcon from '/src/images/list.png'

export const ProductIssueView = () => {

    // HISTORY

    const { push } = useAsyncHistory()

    // CONTEXTS

    const { contextUser } = useContext(UserContext)

    // LOCATION

    const { hash } = useDisplayLocation()
    const { modalLink, openModal } = useModalRoute()

    // PARAMS

    const { productId } = useParams<{ productId: string }>()

    // FILTER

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
        return ids
    }, [issues])
    const usersById = useUsersMap(userIds)

    const milestoneLabelById = React.useMemo(() => {
        const map: Record<string, string> = {}
        for (const milestone of milestones || []) {
            map[milestone.milestoneId] = milestone.label
        }
        return map
    }, [milestones])

    const partCountsById = React.useMemo(
        () => buildIssuePartCounts(issues || [], comments, text => (text ? collectParts(text).length : 0)),
        [issues, comments]
    )

    // STATES
    
    // - Interactions
    const [deleteTarget, setDeleteTarget] = useState<IssueRead>()
    const [deleting, setDeleting] = useState(false)
    const [deleteError, setDeleteError] = useState<string>()

    const mountedRef = React.useRef(true)
    React.useEffect(() => () => {
        mountedRef.current = false
    }, [])

    const canEdit = Boolean(
        contextUser && members && (
            contextUser.admin || members.some(member => member.userId === contextUser.userId)
        )
    )

    // FUNCTIONS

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

    // CONSTANTS

    const columns: Column<IssueRead>[] = [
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
            filterAllLabel: `All (${issues ? issues.length : 0})`,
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
                issue.milestoneId ? (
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

    const items: ProductFooterItem[] = [
        { text: 'List view', image: LeftIcon, hash: '' },
        { text: 'Chart view', image: RightIcon, hash: '#model' }
    ]

    const stageContextActions: ToolbarDropdownItem[] = [
        contextUser ? (
            canEdit ? {
                key: 'new-issue',
                label: 'New issue',
                icon: <PlusIcon size={16}/>,
                onSelect: () => openModal(`/products/${productId}/issues/new/settings`)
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
            key: 'milestones',
            label: 'Milestones',
            icon: <MilestoneIcon size={16}/>,
            to: `/products/${productId}/milestones`
        }
    ]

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
                                            to={modalLink(`/products/${productId}/issues/new/settings`)}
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
                            </Toolbar>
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
                                        onClick={issue => push(`/products/${productId}/issues/${issue.issueId}/comments`)}
                                    />
                                </div>
                            ) }
                            <LegalFooter/>
                        </div>
                        <div>
                            <IssuesOverviewChart
                                issues={issues}
                                milestones={milestones || []}
                                members={members}
                                comments={comments}
                                toolbarActions={stageContextActions}
                                onSelectIssue={issue => push(`/products/${productId}/issues/${issue.issueId}/comments`)}
                            />
                        </div>
                    </main>
                    <ProductFooter items={items}/>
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
                </>
            )
        ) : (
            <LoadingView/>
        )
    )
}