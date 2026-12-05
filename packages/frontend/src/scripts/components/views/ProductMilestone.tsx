import * as React from 'react'
import { useContext, useState } from 'react'
import { Redirect, useParams } from 'react-router'

import { MilestoneClient } from 'productboard-client'
import { MilestoneRead } from 'productboard-common'

import { LoadingView } from './Loading'
import { useDisplayLocation } from '../../contexts/DisplayLocation'
import { UserContext } from '../../contexts/User'
import { computeMilestoneProgress } from '../../functions/tableEngine'
import { formatDate, formatDateHourMinute } from '../../functions/time'
import { useProduct } from '../../hooks/entity'
import { useAsyncHistory } from '../../hooks/history'
import { useIssues, useMembers, useMilestones } from '../../hooks/list'
import { useUsersMap } from '../../hooks/map'
import { useModalRoute } from '../../hooks/useModalRoute'
import { DeleteIcon, EditIcon, IssueIcon, PlusIcon } from '../icons/EditorIcons'
import { ConfirmDialog } from '../modal/ConfirmDialog'
import { LegalFooter } from '../snippets/LegalFooter'
import { ProductFooter, ProductFooterItem } from '../snippets/ProductFooter'
import { Toolbar, ToolbarButton, ToolbarDropdownItem } from '../toolbar/Toolbar'
import { ProductUserPicture } from '../values/ProductUserPicture'
import { MilestoneProgressWidget } from '../widgets/MilestoneProgress'
import { MilestoneRoadmapChart } from '../widgets/MilestoneRoadmapChart'
import { Column, Table } from '../widgets/Table'

import RightIcon from '/src/images/chart.png'
import LeftIcon from '/src/images/list.png'
import MilestoneIcon from '/src/images/milestone.png'

export const ProductMilestoneView = () => {

    // HISTORY

    const { push } = useAsyncHistory()

    // CONTEXTS

    const { contextUser } = useContext(UserContext)

    // LOCATION

    const { hash } = useDisplayLocation()
    const { modalLink, openModal } = useModalRoute()

    // PARAMS

    const { productId } = useParams<{ productId: string }>()

    // ENTITIES

    const product = useProduct(productId)
    const members = useMembers(productId)
    const milestones = useMilestones(productId)
    const issues = useIssues(productId)

    const userIds = React.useMemo(
        () => (milestones || []).map(milestone => milestone.userId),
        [milestones]
    )
    const usersById = useUsersMap(userIds)

    // STATES

    const [deleteTarget, setDeleteTarget] = useState<MilestoneRead>()
    const [deleting, setDeleting] = useState(false)
    const [deleteError, setDeleteError] = useState<string>()

    const mountedRef = React.useRef(true)
    React.useEffect(() => () => {
        mountedRef.current = false
    }, [])

    const canManage = Boolean(
        contextUser && members && (
            contextUser.admin || members.some(member => member.userId === contextUser.userId && member.role === 'manager')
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
            await MilestoneClient.deleteMilestone(productId, deleteTarget.milestoneId)
            if (mountedRef.current) {
                setDeleteTarget(undefined)
            }
        } catch (error) {
            if (mountedRef.current) {
                setDeleteError(error instanceof Error ? error.message : 'Failed to delete milestone.')
            }
        } finally {
            if (mountedRef.current) {
                setDeleting(false)
            }
        }
    }

    // CONSTANTS

    const columns: Column<MilestoneRead>[] = [
        {
            id: 'author',
            label: '🧑',
            ariaLabel: 'Author',
            dataType: 'text',
            filterKind: 'select',
            accessor: milestone => usersById[milestone.userId]?.name,
            content: milestone => (
                <ProductUserPicture userId={milestone.userId} productId={productId} class='icon small round'/>
            )
        },
        {
            id: 'label',
            label: 'Label',
            class: 'left fill table-truncate-sm',
            field: 'label',
            dataType: 'text',
            content: milestone => (
                milestone.label
            )
        },
        {
            id: 'start',
            label: 'Start',
            class: 'nowrap center',
            hideClass: 'table-hide-lg',
            field: 'start',
            dataType: 'date',
            content: milestone => (
                <span className='badge stroke' title={formatDateHourMinute(new Date(milestone.start))}>
                    {formatDate(new Date(milestone.start))}
                </span>
            )
        },
        {
            id: 'end',
            label: 'End',
            class: 'nowrap center',
            hideClass: 'table-hide-lg',
            field: 'end',
            dataType: 'date',
            content: milestone => (
                <span className='badge stroke' title={formatDateHourMinute(new Date(milestone.end))}>
                    {formatDate(new Date(milestone.end))}
                </span>
            )
        },
        {
            id: 'open',
            label: 'Open',
            class: 'center',
            hideClass: 'table-hide-sm',
            dataType: 'number',
            accessor: milestone => milestone.openIssueCount ?? 0,
            content: milestone => (
                <span className='badge'>
                    {milestone.openIssueCount}
                </span>
            )
        },
        {
            id: 'closed',
            label: 'Closed',
            class: 'center',
            hideClass: 'table-hide-sm',
            dataType: 'number',
            accessor: milestone => milestone.closedIssueCount ?? 0,
            content: milestone => (
                <span className='badge'>
                    {milestone.closedIssueCount}
                </span>
            )
        },
        {
            id: 'progress',
            label: 'Progress',
            class: 'center',
            hideClass: 'table-hide-xxs',
            dataType: 'number',
            accessor: milestone => computeMilestoneProgress(milestone),
            content: milestone => (
                <MilestoneProgressWidget milestone={milestone}/>
            )
        },
        {
            id: 'actions',
            label: '🛠️',
            class: 'center',
            dataType: 'none',
            sortable: false,
            filterable: false,
            content: milestone => (
                canManage ? (
                    <div className='table-row-actions'>
                        <button
                            type='button'
                            className='table-row-action-btn'
                            title='Edit milestone'
                            aria-label={`Edit milestone ${milestone.label}`}
                            onClick={event => {
                                event.stopPropagation()
                                openModal(`/products/${productId}/milestones/${milestone.milestoneId}/settings`)
                            }}
                        >
                            <EditIcon size={16}/>
                        </button>
                        <button
                            type='button'
                            className='table-row-action-btn is-danger'
                            title='Delete milestone'
                            aria-label={`Delete milestone ${milestone.label}`}
                            onClick={event => {
                                event.stopPropagation()
                                setDeleteError(undefined)
                                setDeleteTarget(milestone)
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
            canManage ? {
                key: 'new-milestone',
                label: 'New milestone',
                icon: <PlusIcon size={16}/>,
                onSelect: () => openModal(`/products/${productId}/milestones/new/settings`)
            } : {
                key: 'new-milestone',
                label: 'New milestone (requires role)',
                icon: <PlusIcon size={16}/>,
                disabled: true,
                title: 'Requires manager role'
            }
        ) : {
            key: 'new-milestone',
            label: 'New milestone (requires login)',
            icon: <PlusIcon size={16}/>,
            to: '/auth/email'
        },
        {
            key: 'all-issues',
            label: 'All issues',
            icon: <IssueIcon size={16}/>,
            to: `/products/${productId}/issues`
        }
    ]

    // RETURN

    return (
        (product && members && milestones) ? (
            product.deleted ? (
                <Redirect to='/'/>
            ) : (
                <>
                    <main className={`view product-milestone sidebar ${!hash ? 'hidden' : 'visible'}`}>
                        <div>
                            <Toolbar label='Milestones toolbar'>
                                {contextUser ? (
                                    canManage ? (
                                        <ToolbarButton
                                            variant='success'
                                            icon={<PlusIcon size={16}/>}
                                            to={modalLink(`/products/${productId}/milestones/new/settings`)}
                                            label={<><strong>New</strong> milestone</>}
                                        />
                                    ) : (
                                        <ToolbarButton
                                            variant='success'
                                            icon={<PlusIcon size={16}/>}
                                            disabled={true}
                                            title='Requires manager role'
                                            label={<><strong>New</strong> milestone</>}
                                        >
                                            <span className='badge'>requires role</span>
                                        </ToolbarButton>
                                    )
                                ) : (
                                    <ToolbarButton
                                        variant='success'
                                        icon={<PlusIcon size={16}/>}
                                        to='/auth/email'
                                        title='Sign in to create a milestone'
                                        label={<><strong>New</strong> milestone</>}
                                    >
                                        <span className='badge'>requires login</span>
                                    </ToolbarButton>
                                )}
                            </Toolbar>
                            { milestones.length == 0 ? (
                                <div className='main center'>
                                    <div>
                                        <img src={MilestoneIcon}/>
                                        <p>No milestones found.</p>
                                    </div>
                                </div>
                            ) : (
                                <div className='main'>
                                    <Table
                                        columns={columns}
                                        items={milestones}
                                        rowKey={milestone => milestone.milestoneId}
                                        emptyFilteredMessage='No matching milestones.'
                                        onClick={milestone => push(`/products/${productId}/milestones/${milestone.milestoneId}/issues`)}
                                    />
                                </div>
                            ) }
                            <LegalFooter/>
                        </div>
                        <div>
                            <MilestoneRoadmapChart
                                milestones={milestones}
                                issues={issues}
                                toolbarActions={stageContextActions}
                                onSelectMilestone={milestone => push(`/products/${productId}/milestones/${milestone.milestoneId}/issues`)}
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
                        title='Delete milestone?'
                        subtitle={deleteTarget?.label}
                        message='This milestone will be deleted. This action cannot be undone.'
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