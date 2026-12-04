import * as React from 'react'
import { useHistory, useParams } from 'react-router'

import { UserRead } from 'productboard-common'

import { UserContext } from '../../contexts/User'
import { useUser } from '../../hooks/entity'
import { useModalRoute } from '../../hooks/useModalRoute'
import { UserForm, useUserForm } from '../forms/UserForm'
import { SaveIcon } from '../icons/EditorIcons'
import { Modal } from '../modal/Modal'

export interface UserSettingsModalContentProps {
    open?: boolean
    portal?: boolean
    userId: string
    user?: UserRead
    contextUser?: UserRead | null
    setContextUser?: (user: UserRead | null | undefined) => void
    isLoading?: boolean
    onClose: () => void
    onSaved: (updatedUser: UserRead) => void
    onSignedOut: () => void
}

const NOOP_SET_CONTEXT_USER = (): void => undefined

export const UserSettingsModalContent: React.FC<UserSettingsModalContentProps> = ({
    open = true,
    portal = true,
    userId,
    user,
    contextUser,
    setContextUser = NOOP_SET_CONTEXT_USER,
    isLoading = false,
    onClose,
    onSaved,
    onSignedOut
}) => {
    const nameInputRef = React.useRef<HTMLInputElement>(null)
    const form = useUserForm({
        userId,
        user,
        contextUser,
        setContextUser,
        onSaved,
        onSignedOut
    })

    const footerContent = (!isLoading && form.canSave) ? (
        <>
            <button
                type='button'
                className='button stroke gray editor-icon-btn'
                disabled={form.busy}
                onClick={onClose}
            >
                <span>Cancel</span>
            </button>
            <button type='submit' className='button fill green editor-icon-btn' disabled={form.busy}>
                <SaveIcon/>
                <span>{form.isSaving ? 'Saving...' : 'Save'}</span>
            </button>
        </>
    ) : (
        <button type='button' className='button stroke gray editor-icon-btn' disabled={form.busy} onClick={onClose}>
            <span>Close</span>
        </button>
    )

    return (
        <Modal
            open={open}
            onClose={onClose}
            as='form'
            onSubmit={form.handleSubmit}
            variant='dialog'
            size='md'
            busy={form.busy}
            portal={portal}
            title={userId === 'new' ? 'New User' : 'User Settings'}
            subtitle={user ? (user.name || user.email) : undefined}
            closeLabel='Close user settings'
            initialFocusRef={!isLoading && form.canSave ? nameInputRef : undefined}
            footer={footerContent}
        >
            {isLoading ? (
                <p className='app-modal-hint'>Loading user settings...</p>
            ) : (
                <>
                    {!form.canSave && form.saveDisabledReason && (
                        <p className='app-modal-hint'>
                            Read-only ({form.saveDisabledReason}).
                        </p>
                    )}
                    <UserForm
                        userId={userId}
                        email={form.email}
                        name={form.name}
                        onNameChange={form.setName}
                        emailNotification={form.emailNotification}
                        onEmailNotificationChange={form.setEmailNotification}
                        picture={form.picture}
                        onPictureChange={form.setPicture}
                        token={form.token}
                        isSelf={form.isSelf}
                        canSave={form.canSave}
                        busy={form.busy}
                        errorMessage={form.errorMessage}
                        nameInputRef={nameInputRef}
                        onSignOut={form.isSelf ? form.handleSignOut : undefined}
                    />
                </>
            )}
        </Modal>
    )
}

export const UserSettingsModal: React.FC = () => {
    const { userId } = useParams<{ userId: string }>()
    const history = useHistory()
    const { closeModal } = useModalRoute()
    const { contextUser, setContextUser } = React.useContext(UserContext)

    const isNew = userId === 'new'
    const user = useUser(userId)
    const isLoading = !isNew && !user
    const isDeleted = Boolean(user?.deleted)

    React.useEffect(() => {
        if (isDeleted) {
            history.replace('/products')
        }
    }, [isDeleted, history])

    if (isDeleted) {
        return null
    }

    return (
        <UserSettingsModalContent
            open={true}
            portal={true}
            userId={userId}
            user={user}
            contextUser={contextUser}
            setContextUser={setContextUser}
            isLoading={isLoading}
            onClose={closeModal}
            onSaved={() => {
                closeModal()
            }}
            onSignedOut={() => {
                history.replace('/products')
            }}
        />
    )
}