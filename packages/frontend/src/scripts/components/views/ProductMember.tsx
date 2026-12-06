import * as React from 'react'
import { useCallback, useContext, useEffect, useRef, useState } from 'react'
import { Redirect, useParams } from 'react-router'

import { MemberClient } from 'productboard-client'
import { MemberRead } from 'productboard-common'

import { LoadingView } from './Loading'
import { useDisplayLocation } from '../../contexts/DisplayLocation'
import { UserContext } from '../../contexts/User'
import { MembersCircleMetric } from '../../functions/overviewCharts'
import { useProduct } from '../../hooks/entity'
import { useAsyncHistory } from '../../hooks/history'
import { useIssues, useMembers } from '../../hooks/list'
import { useUsersMap } from '../../hooks/map'
import { useModalRoute } from '../../hooks/useModalRoute'
import { ChevronLeftIcon, ChevronRightIcon, DeleteIcon, MembersIcon, PlusIcon } from '../icons/EditorIcons'
import { BorderLayout, useCompactLayout } from '../layout/BorderLayout'
import { SignatureSidebar } from '../layout/SignatureSidebar'
import { ConfirmDialog } from '../modal/ConfirmDialog'
import { LegalFooter } from '../snippets/LegalFooter'
import { ProductFooter, ProductFooterItem } from '../snippets/ProductFooter'
import { Toolbar, ToolbarButton, ToolbarSpacer } from '../toolbar/Toolbar'
import { ProductUserName } from '../values/ProductUserName'
import { ProductUserPicture } from '../values/ProductUserPicture'
import { MEMBERS_METRIC_TABS, MembersCircleChart } from '../widgets/MembersCircleChart'
import { Column, Table } from '../widgets/Table'

import RightIcon from '/src/images/chart.png'
import LeftIcon from '/src/images/list.png'

export const ProductMemberView = () => {

    // CONTEXTS

    const { contextUser } = useContext(UserContext)

    // LOCATION

    const { replace } = useAsyncHistory()
    const { pathname, search, hash } = useDisplayLocation()
    const { modalLink, openModal } = useModalRoute()
    const isCompactLayout = useCompactLayout()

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
    const [isStageSidebarOpen, setIsStageSidebarOpen] = useState<boolean>(() => !isCompactLayout || hash === '#model')
    const [isStageSidebarExpanded, setIsStageSidebarExpanded] = useState<boolean>(false)
    const [metric, setMetric] = useState<MembersCircleMetric>('all')
    const prevProductIdRef = useRef(productId)
    const prevCompactRef = useRef(isCompactLayout)
    const prevHashRef = useRef(hash)

    const mountedRef = React.useRef(true)
    React.useEffect(() => () => {
        mountedRef.current = false
    }, [])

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
            setMetric('all')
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

    const rightSidebar = (
        <SignatureSidebar
            side='right'
            mode='docked'
            size={isStageSidebarExpanded ? 'wide' : 'standard'}
            open={isStageSidebarOpen}
            keepMounted={true}
            bodyScrollable={false}
            ariaLabel='Team overview sidebar'
            tabs={MEMBERS_METRIC_TABS}
            activeTab={metric}
            onTabChange={id => setMetric(id as MembersCircleMetric)}
            tabsAriaLabel='Circle scale metric'
            tabsIdPrefix='members-metric'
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
            <MembersCircleChart
                productId={productId}
                members={members || []}
                issues={issues || []}
                metric={metric}
                onMetricChange={setMetric}
                hideMetricTabs={true}
                onSelectMember={member => openModal(`/products/${productId}/members/${member.memberId}/settings`)}
            />
        </SignatureSidebar>
    )

    // RETURN

    return (
        (product && members) ? (
            product.deleted ? (
                <Redirect to='/'/>
            ) : (
                <>
                    <BorderLayout
                        className={`product-member product-split-view${isStageSidebarExpanded ? ' is-sidebar-expanded' : ''}`}
                        isCompact={isCompactLayout}
                        centerAriaLabel='Members list'
                        rightAriaLabel='Team overview sidebar'
                        rightOpen={isStageSidebarOpen}
                        rightSize={isStageSidebarExpanded ? 'wide' : 'standard'}
                        rightSidebar={rightSidebar}
                        onBackdropClick={() => handleSetStageSidebarOpen(false)}
                    >
                        <div className='product-split-center'>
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
                                <ToolbarSpacer/>
                                <ToolbarButton
                                    label='Team Chart'
                                    icon={<MembersIcon size={16}/>}
                                    active={isStageSidebarOpen}
                                    activeTone='compare'
                                    expanded={isStageSidebarOpen}
                                    title={isStageSidebarOpen ? 'Hide Team Overview sidebar' : 'Show Team Overview sidebar'}
                                    ariaLabel='Toggle Team Overview sidebar'
                                    onClick={handleToggleStageSidebar}
                                />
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
                    </BorderLayout>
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