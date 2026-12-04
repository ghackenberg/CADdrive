import * as React from 'react'
import { useState, useContext } from 'react'
import { Redirect, useParams } from 'react-router'
import { NavLink } from 'react-router-dom'

import { IssueClient } from 'productboard-client'
import { IssueRead } from 'productboard-common'

import { LoadingView } from './Loading'
import { useDisplayLocation } from '../../contexts/DisplayLocation'
import { UserContext } from '../../contexts/User'
import { useProduct } from '../../hooks/entity'
import { useAsyncHistory } from '../../hooks/history'
import { useIssues, useMembers } from '../../hooks/list'
import { useModalRoute } from '../../hooks/useModalRoute'
import { PartCount } from '../counts/Parts'
import { DeleteIcon, EditIcon, MilestoneIcon, PlusIcon } from '../icons/EditorIcons'
import { ConfirmDialog } from '../modal/ConfirmDialog'
import { LegalFooter } from '../snippets/LegalFooter'
import { ProductFooter, ProductFooterItem } from '../snippets/ProductFooter'
import { ToolbarDropdownItem } from '../toolbar/Toolbar'
import { MilestoneName } from '../values/MilestoneName'
import { ProductUserPicture } from '../values/ProductUserPicture'
import { ProductView3D } from '../widgets/ProductView3D'
import { Column, Table } from '../widgets/Table'

import IssueIcon from '/src/images/issue.png'
import LeftIcon from '/src/images/list.png'
import RightIcon from '/src/images/part.png'

export const ProductIssueView = () => {

    // HISTORY

    const { push } = useAsyncHistory()

    // CONTEXTS

    const { contextUser } = useContext(UserContext)

    // LOCATION

    const { hash, search } = useDisplayLocation()
    const { modalLink, openModal } = useModalRoute()

    // PARAMS

    const { productId } = useParams<{ productId: string }>()

    // QUERY

    const state = new URLSearchParams(search).get('state') || 'open'

    // ENTITIES

    const product = useProduct(productId)
    const members = useMembers(productId)
    const issues = useIssues(productId)

    // STATES
    
    // - Interactions
    const [hovered, setHovered] = useState<IssueRead>()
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

    let timeout: NodeJS.Timeout

    function handleMouseOver(issue: IssueRead) {
        setHovered(issue)
        if (timeout !== undefined) {
            clearTimeout(timeout)
            timeout = undefined
        }
    }

    function handleMouseOut() {
        // TODO handle unmount!
        timeout = setTimeout(() => {
            setHovered(undefined)
            timeout = undefined
        }, 0)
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

    // CONSTANTS

    const columns: Column<IssueRead>[] = [
        { label: '🧑', class: 'center', content: issue => (
            <ProductUserPicture userId={issue.userId} productId={productId} class='icon small round'/>
        ) },
        { label: '#', class: 'center nowrap', content: issue => (
            <span className='badge'>
                {issue.number}
            </span>
        ) },
        { label: 'Label', class: 'left fill', content: issue => (
            issue.label
        ) },
        { label: 'Milestone', class: 'center nowrap', content: issue => (
            issue.milestoneId ? (
                <MilestoneName productId={productId} milestoneId={issue.milestoneId} class='badge'/>
            ) : (
                <span className='badge stroke italic'>not scheduled</span>
            )
        ) },
        { label: 'Assignees', class: 'left nowrap assignees', content: issue => (
            issue.assignedUserIds.length > 0 ? (
                issue.assignedUserIds.map((assignedUserId) => (
                    <ProductUserPicture key={assignedUserId} userId={assignedUserId} productId={productId} class='icon small round'/>
                ))
            ) : (
                <span className='badge stroke italic'>not assigned</span>
            )
        ) },
        { label: 'Comments', class: 'center nowrap', content: issue => (
            <span className='badge'>
                {issue.commentCount}
            </span>
        ) },
        { label: 'Parts', class: 'center nowrap', content: issue => (
            <span className='badge'>
                <PartCount productId={productId} issueId={issue.issueId}/>
            </span>
        ) },
        { label: '🛠️', class: 'center', content: issue => (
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
        ) }
    ]

    const items: ProductFooterItem[] = [
        { text: 'List view', image: LeftIcon, hash: '' },
        { text: 'Model view', image: RightIcon, hash: '#model' }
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
                            <div className='header'>
                                {contextUser ? (
                                    canEdit ? (
                                        <NavLink to={modalLink(`/products/${productId}/issues/new/settings`)} className='button fill green button block-when-responsive'>
                                            <strong>New</strong> issue
                                        </NavLink>
                                    ) : (
                                        <a className='button fill green block-when-responsive'>
                                            <strong>New</strong> issue <span className='badge'>requires role</span>
                                        </a>
                                    )
                                ) : (
                                    <NavLink to='/auth/email' className='button fill green block-when-responsive'>
                                        <strong>New</strong> issue <span className='badge'>requires login</span>
                                    </NavLink>
                                )}
                                <NavLink to={`/products/${productId}/issues?state=open`} replace={true} className={`button ${state == 'open' ? 'fill' : 'stroke'} blue`}>
                                    <strong>Open</strong> issues <span className='badge'>{ product.openIssueCount }</span>
                                </NavLink>
                                <NavLink to={`/products/${productId}/issues?state=closed`} replace={true} className={`button ${state == 'closed' ? 'fill' : 'stroke'} blue`}>
                                    <strong>Closed</strong> issues <span className='badge'>{ product.closedIssueCount }</span>
                                </NavLink>
                            </div>
                            { issues.filter(issue => issue.state == state).length == 0 ? (
                                <div className='main center'>
                                    <div>
                                        <img src={IssueIcon}/>
                                        <p>No <strong>{state}</strong> issues found.</p>
                                    </div>
                                </div>
                            ) : (
                                <div className='main'>
                                    <Table columns={columns} items={issues.filter(issue => issue.state == state)} onMouseOver={handleMouseOver} onMouseOut={handleMouseOut} onClick={issue => push(`/products/${productId}/issues/${issue.issueId}/comments`)}/>
                                </div>
                            ) }
                            <LegalFooter/>
                        </div>
                        <div>
                            <ProductView3D productId={productId} issueId={hovered && hovered.issueId} mouse={true} contextActions={stageContextActions}/>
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