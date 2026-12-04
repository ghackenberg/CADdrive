import * as React from 'react'
import { useHistory, useParams } from 'react-router'

import { MemberRead, ProductRead, UserRead } from 'productboard-common'

import { UserContext } from '../../contexts/User'
import { useMember, useProduct } from '../../hooks/entity'
import { useMembers } from '../../hooks/list'
import { useModalRoute } from '../../hooks/useModalRoute'
import { MemberForm, useMemberForm } from '../forms/MemberForm'
import { ConfirmDialog } from '../modal/ConfirmDialog'
import { FormModalFooter, FormModalReadOnlyNotice } from '../modal/FormModalFooter'
import { Modal } from '../modal/Modal'

export interface MemberSettingsModalContentProps {
    open?: boolean
    portal?: boolean
    productId: string
    memberId: string
    member?: MemberRead
    product?: ProductRead
    members?: MemberRead[]
    contextUser?: UserRead | null
    isLoading?: boolean
    onClose: () => void
    onSaved: (savedMember: MemberRead, isNew: boolean) => void
    onDeleted?: (deletedMemberId: string) => void
    renderUserAvatar?: (user: UserRead) => React.ReactNode
}

export const MemberSettingsModalContent: React.FC<MemberSettingsModalContentProps> = ({
    open = true,
    portal = true,
    productId,
    memberId,
    member,
    product,
    members,
    contextUser,
    isLoading = false,
    onClose,
    onSaved,
    onDeleted,
    renderUserAvatar
}) => {
    const searchInputRef = React.useRef<HTMLInputElement>(null)
    const roleSelectRef = React.useRef<HTMLSelectElement>(null)
    const form = useMemberForm({
        productId,
        memberId,
        member,
        members,
        contextUser,
        onSaved,
        onDeleted
    })

    const canSubmit = !(form.isNew && !form.selectedUser)

    const subtitle = !form.isNew && form.selectedUser
        ? (form.selectedUser.name || form.selectedUser.email || product?.name)
        : product?.name

    return (
        <>
            <Modal
                open={open}
                onClose={onClose}
                as='form'
                onSubmit={form.handleSubmit}
                variant='dialog'
                size='md'
                busy={form.busy}
                portal={portal}
                title={form.isNew ? 'Add Member' : 'Member Settings'}
                subtitle={subtitle}
                closeLabel='Close member dialog'
                initialFocusRef={!isLoading && form.canSave ? (form.selectedUser || !form.isNew ? roleSelectRef : searchInputRef) : undefined}
                footer={
                    <FormModalFooter
                        isLoading={isLoading}
                        canSave={form.canSave}
                        busy={form.busy}
                        canSubmit={canSubmit}
                        submitLabel={form.isNew ? 'Add Member' : 'Save'}
                        busyLabel={form.isNew ? 'Adding...' : 'Saving...'}
                        onClose={onClose}
                    />
                }
            >
                {isLoading ? (
                    <p className='app-modal-hint'>Loading member details...</p>
                ) : (
                    <>
                        <FormModalReadOnlyNotice reason={!form.canSave ? form.saveDisabledReason : undefined}/>
                        <MemberForm
                            isNew={form.isNew}
                            selectedUser={form.selectedUser}
                            memberUserId={member?.userId}
                            userLoadError={form.userLoadError}
                            onSelectUser={form.setSelectedUser}
                            users={form.users}
                            query={form.query}
                            onQueryChange={form.setQuery}
                            role={form.role}
                            onRoleChange={form.setRole}
                            canSave={form.canSave}
                            busy={form.busy}
                            errorMessage={form.errorMessage}
                            searchInputRef={searchInputRef}
                            roleSelectRef={roleSelectRef}
                            onRequestDelete={() => {
                                form.clearDeleteError()
                                form.setConfirmingDelete(true)
                            }}
                            renderUserAvatar={renderUserAvatar}
                        />
                    </>
                )}
            </Modal>

            <ConfirmDialog
                open={open && form.confirmingDelete}
                portal={portal}
                onClose={() => {
                    if (!form.isDeleting) {
                        form.setConfirmingDelete(false)
                    }
                }}
                onClearError={form.clearDeleteError}
                onConfirm={form.handleConfirmDelete}
                title='Remove member?'
                subtitle={form.selectedUser?.name || form.selectedUser?.email}
                tone='danger'
                busy={form.isDeleting}
                confirmLabel={form.isDeleting ? 'Removing...' : 'Remove Member'}
                cancelLabel='Cancel'
                errorMessage={form.deleteErrorMessage}
                message='This user will be removed from the product and will lose their member permissions.'
            />
        </>
    )
}

export const MemberSettingsModal: React.FC = () => {
    const { productId, memberId } = useParams<{ productId: string; memberId: string }>()
    const history = useHistory()
    const { closeModal } = useModalRoute()
    const { contextUser } = React.useContext(UserContext)

    const isNew = memberId === 'new'
    const product = useProduct(productId)
    const members = useMembers(productId)
    const member = useMember(productId, memberId)
    const isLoading = !product || !members || (!isNew && !member)
    const isDeleted = Boolean(product?.deleted || (!isNew && member?.deleted))

    React.useEffect(() => {
        if (isDeleted) {
            history.replace('/products')
        }
    }, [isDeleted, history])

    if (isDeleted) {
        return null
    }

    return (
        <MemberSettingsModalContent
            open={true}
            portal={true}
            productId={productId}
            memberId={memberId}
            member={member}
            product={product}
            members={members}
            contextUser={contextUser}
            isLoading={isLoading}
            onClose={closeModal}
            onSaved={() => {
                closeModal()
            }}
            onDeleted={() => {
                closeModal()
            }}
        />
    )
}
