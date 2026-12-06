import * as React from 'react'
import { Redirect, useHistory, useParams } from 'react-router'

import { UserRead } from 'productboard-common'

import { getInitialResolvedTheme, ThemePreference, useOptionalTheme } from '../../contexts/Theme'
import { UserContext } from '../../contexts/User'
import { useUser } from '../../hooks/entity'
import { useModalRoute } from '../../hooks/useModalRoute'
import { UserForm, useUserForm } from '../forms/UserForm'
import { MoonIcon, SunIcon, SystemThemeIcon } from '../icons/EditorIcons'
import { FormModalFooter, FormModalReadOnlyNotice } from '../modal/FormModalFooter'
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
    const themeContext = useOptionalTheme()
    const themePreference: ThemePreference = themeContext?.theme ?? 'system'
    const resolvedTheme = themeContext?.resolvedTheme ?? getInitialResolvedTheme()
    const themeOptions: Array<{ value: ThemePreference, label: string, icon: React.ReactNode }> = [
        { value: 'system', label: 'System', icon: <SystemThemeIcon size={15}/> },
        { value: 'light', label: 'Light', icon: <SunIcon size={15}/> },
        { value: 'dark', label: 'Dark', icon: <MoonIcon size={15}/> }
    ]
    const form = useUserForm({
        userId,
        user,
        contextUser,
        setContextUser,
        onSaved,
        onSignedOut
    })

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
            title='User Settings'
            subtitle={user ? (user.name || user.email) : undefined}
            closeLabel='Close user settings'
            initialFocusRef={!isLoading && form.canSave ? nameInputRef : undefined}
            footer={
                <FormModalFooter
                    isLoading={isLoading}
                    canSave={form.canSave}
                    busy={form.busy}
                    submitLabel='Save'
                    busyLabel='Saving...'
                    onClose={onClose}
                />
            }
        >
            {isLoading ? (
                <p className='app-modal-hint'>Loading user settings...</p>
            ) : (
                <div className='app-modal-fields'>
                    <FormModalReadOnlyNotice reason={!form.canSave ? form.saveDisabledReason : undefined}/>
                    <div className='app-modal-field'>
                        <span className='app-modal-label'>Appearance</span>
                        <div className='editor-bump-group' role='radiogroup' aria-label='Theme preference'>
                            {themeOptions.map(option => {
                                const selected = themePreference === option.value
                                return (
                                    <button
                                        key={option.value}
                                        type='button'
                                        role='radio'
                                        aria-checked={selected}
                                        className={`editor-bump-option${selected ? ' selected' : ''}`}
                                        onClick={() => themeContext?.setTheme(option.value)}
                                    >
                                        {option.icon}
                                        <span>{option.label}</span>
                                    </button>
                                )
                            })}
                        </div>
                        {themePreference === 'system' && (
                            <p className='app-modal-hint'>
                                Follows system preference (currently {resolvedTheme === 'dark' ? 'Dark' : 'Light'}).
                            </p>
                        )}
                    </div>
                    <UserForm
                        userId={userId}
                        user={user}
                        email={form.email}
                        name={form.name}
                        onNameChange={form.setName}
                        emailNotification={form.emailNotification}
                        onEmailNotificationChange={form.setEmailNotification}
                        picture={form.picture}
                        previewUrl={form.previewUrl}
                        onPictureChange={form.setPicture}
                        token={form.token}
                        isSelf={form.isSelf}
                        canSave={form.canSave}
                        busy={form.busy}
                        errorMessage={form.errorMessage}
                        nameInputRef={nameInputRef}
                        onSignOut={form.isSelf ? form.handleSignOut : undefined}
                    />
                </div>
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
    const user = useUser(isNew ? '' : userId)
    const isLoading = !isNew && !user
    const isDeleted = Boolean(user?.deleted)

    React.useEffect(() => {
        if (isDeleted) {
            history.replace('/products')
        }
    }, [isDeleted, history])

    if (isNew) {
        return <Redirect to='/products'/>
    }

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
