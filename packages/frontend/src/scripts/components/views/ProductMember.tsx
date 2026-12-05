import * as React from 'react'
import { useContext, useState } from 'react'
import { Redirect, useParams } from 'react-router'

import { MemberClient } from 'productboard-client'
import { MemberRead } from 'productboard-common'

import { LoadingView } from './Loading'
import { useDisplayLocation } from '../../contexts/DisplayLocation'
import { UserContext } from '../../contexts/User'
import { useProduct } from '../../hooks/entity'
import { useIssues, useMembers } from '../../hooks/list'
import { useUsersMap } from '../../hooks/map'
import { useModalRoute } from '../../hooks/useModalRoute'
import { DeleteIcon, MembersIcon, PlusIcon, SettingsIcon } from '../icons/EditorIcons'
import { ConfirmDialog } from '../modal/ConfirmDialog'
import { LegalFooter } from '../snippets/LegalFooter'
import { ProductFooter, ProductFooterItem } from '../snippets/ProductFooter'
import { Toolbar, ToolbarButton, ToolbarDropdownItem } from '../toolbar/Toolbar'
import { ProductUserName } from '../values/ProductUserName'
import { ProductUserPicture } from '../values/ProductUserPicture'
import { MembersCircleChart } from '../widgets/MembersCircleChart'
import { Column, Table } from '../widgets/Table'

import RightIcon from '/src/images/chart.png'
import LeftIcon from '/src/images/list.png'

export const ProductMemberView = () => {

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
    const issues = useIssues(productId)

    const userIds = React.useMemo(
        () => (members || []).map(member => member.userId),
        [members]
    )
    const usersById = useUsersMap(userIds)

    // STATES

    const [deleteTarget, setDeleteTarget] = useState<MemberRead>()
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
            await MemberClient.deleteMember(productId, deleteTarget.memberId)
            if (mountedRef.current) {
                setDeleteTarget(undefined)
            }
        } catch (error) {
            if (mountedRef.current) {
                setDeleteError(error instanceof Error ? error.message : 'Failed to remove member.')
            }
        } finally {
            if (mountedRef.current) {
                setDeleting(false)
            }
        }
    }

    // CONSTANTS

    const columns: Column<MemberRead>[] = [
        {
            id: 'avatar',
            label: '👤',
            dataType: 'none',
            sortable: false,
            filterable: false,
            content: member => (
                <ProductUserPicture userId={member.userId} productId={productId} class='icon medium round middle'/>
            )
        },
        {
            id: 'name',
            label: 'Name',
            class: 'left nowrap member-name-col table-truncate-sm',
            dataType: 'text',
            accessor: member => usersById[member.userId]?.name,
            content: member => (
                <ProductUserName userId={member.userId} productId={productId}/>
            )
        },
        {
            id: 'role',
            label: 'Role',
            class: 'fill left nowrap',
            hideClass: 'table-hide-xs',
            field: 'role',
            dataType: 'enum',
            filterKind: 'select',
            filterShowCounts: true,
            content: member => (
                <span className={`badge role ${member.role}`}>{member.role}</span>
            )
        },
        {
            id: 'actions',
            label: '🛠️',
            class: 'center',
            dataType: 'none',
            sortable: false,
            filterable: false,
            content: member => (
                canManage ? (
                    <div className='table-row-actions'>
                        <button
                            type='button'
                            className='table-row-action-btn is-danger'
                            title='Remove member'
                            aria-label='Remove member'
                            onClick={event => {
                                event.stopPropagation()
                                setDeleteError(undefined)
                                setDeleteTarget(member)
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
                key: 'add-member',
                label: 'Add member',
                icon: <MembersIcon size={16}/>,
                onSelect: () => openModal(`/products/${productId}/members/new/settings`)
            } : {
                key: 'add-member',
                label: 'Add member (requires role)',
                icon: <MembersIcon size={16}/>,
                disabled: true,
                title: 'Requires manager role'
            }
        ) : {
            key: 'add-member',
            label: 'Add member (requires login)',
            icon: <MembersIcon size={16}/>,
            to: '/auth/email'
        }
    ]

    if (canManage) {
        stageContextActions.push({
            key: 'product-settings',
            label: 'Product settings',
            icon: <SettingsIcon size={16}/>,
            onSelect: () => openModal(`/products/${productId}/settings`)
        })
    }

    // RETURN

    return (
        (product && members) ? (
            product.deleted ? (
                <Redirect to='/'/>
            ) : (
                <>
                    <main className={`view product-member sidebar ${!hash ? 'hidden' : 'visible'}` }>
                        <div>
                            <Toolbar label='Members toolbar'>
                                {contextUser ? (
                                    canManage ? (
                                        <ToolbarButton
                                            variant='success'
                                            icon={<PlusIcon size={16}/>}
                                            to={modalLink(`/products/${productId}/members/new/settings`)}
                                            label={<><strong>New</strong> member</>}
                                        />
                                    ) : (
                                        <ToolbarButton
                                            variant='success'
                                            icon={<PlusIcon size={16}/>}
                                            disabled={true}
                                            title='Requires manager role'
                                            label={<><strong>New</strong> member</>}
                                        >
                                            <span className='badge'>requires role</span>
                                        </ToolbarButton>
                                    )
                                ) : (
                                    <ToolbarButton
                                        variant='success'
                                        icon={<PlusIcon size={16}/>}
                                        to='/auth/email'
                                        title='Sign in to add a member'
                                        label={<><strong>New</strong> member</>}
                                    >
                                        <span className='badge'>requires login</span>
                                    </ToolbarButton>
                                )}
                            </Toolbar>
                            { members.length == 0 ? (
                                <div className='main center'>
                                    <div>
                                        <MembersIcon className='user-empty-icon' aria-hidden='true'/>
                                        <p>No members found.</p>
                                    </div>
                                </div>
                            ) : (
                                <div className='main'>
                                    <Table
                                        columns={columns}
                                        items={members}
                                        rowKey={member => member.memberId}
                                        emptyFilteredMessage='No matching members.'
                                        onClick={member => openModal(`/products/${productId}/members/${member.memberId}/settings`)}
                                    />
                                </div>
                            ) }
                            <LegalFooter/>
                        </div>
                        <div>
                            <MembersCircleChart
                                productId={productId}
                                members={members}
                                issues={issues || []}
                                toolbarActions={stageContextActions}
                                onSelectMember={member => openModal(`/products/${productId}/members/${member.memberId}/settings`)}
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
                        title='Remove member?'
                        subtitle={deleteTarget ? (
                            <ProductUserName userId={deleteTarget.userId} productId={productId}/>
                        ) : undefined}
                        message='This member will lose access to this product. This action cannot be undone.'
                        confirmLabel={deleting ? 'Removing...' : 'Remove'}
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