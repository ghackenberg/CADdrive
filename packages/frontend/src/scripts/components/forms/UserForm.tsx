import * as React from 'react'

import { AuthSession, TokenClient, UserClient } from 'productboard-client'
import { UserRead } from 'productboard-common'

import { ConflictIcon, SignOutIcon } from '../icons/EditorIcons'

export interface UseUserFormOptions {
    userId: string
    user?: UserRead
    contextUser?: UserRead | null
    setContextUser: (user: UserRead | null | undefined) => void
    onSaved: (updatedUser: UserRead) => void
    onSignedOut: () => void
}

export function useUserForm({
    userId,
    user,
    contextUser,
    setContextUser,
    onSaved,
    onSignedOut
}: UseUserFormOptions) {
    const [email, setEmail] = React.useState(user?.email || '')
    const [name, setName] = React.useState(user?.name || '')
    const [emailNotification, setEmailNotification] = React.useState<boolean>(user ? user.emailNotification : true)
    const [picture, setPicture] = React.useState<File>()
    const [token, setToken] = React.useState('')
    const [isSaving, setIsSaving] = React.useState(false)
    const [isSigningOut, setIsSigningOut] = React.useState(false)
    const [errorMessage, setErrorMessage] = React.useState<string>()

    React.useEffect(() => {
        if (!user) {
            return
        }
        setEmail(user.email || '')
        setName(user.name || '')
        setEmailNotification(Boolean(user.emailNotification))
        setErrorMessage(undefined)
    }, [user])

    const isSelf = Boolean(contextUser && contextUser.userId === userId)

    React.useEffect(() => {
        let active = true
        if (isSelf) {
            TokenClient.refreshToken()
                .then(res => active && setToken(res.jwt))
                .catch(() => active && setToken(''))
        } else {
            setToken('')
        }
        return () => {
            active = false
        }
    }, [isSelf, userId])

    const canSave = Boolean(contextUser && (contextUser.admin || isSelf))
    const saveDisabledReason = !contextUser
        ? 'requires login'
        : (!canSave ? 'requires permission' : undefined)
    const busy = isSaving || isSigningOut

    const handleSubmit = React.useCallback(async (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault()
        if (!canSave || busy || !user) {
            return
        }
        const trimmedName = name.trim()
        if (!trimmedName) {
            setErrorMessage('Please enter a display name.')
            return
        }
        setIsSaving(true)
        setErrorMessage(undefined)
        try {
            const newUser = await UserClient.updateUser(
                userId,
                { consent: user.consent, name: trimmedName, emailNotification },
                picture
            )
            if (isSelf && contextUser) {
                setContextUser({ ...contextUser, ...newUser })
            }
            onSaved(newUser)
        } catch (err) {
            setErrorMessage(err instanceof Error ? err.message : 'Could not save user profile.')
            setIsSaving(false)
        }
    }, [canSave, busy, user, name, userId, emailNotification, picture, isSelf, contextUser, setContextUser, onSaved])

    const handleSignOut = React.useCallback(async () => {
        if (!isSelf || busy) {
            return
        }
        setIsSigningOut(true)
        setErrorMessage(undefined)
        try {
            await AuthSession.signOut()
            setContextUser(null)
            onSignedOut()
        } catch (err) {
            setErrorMessage(err instanceof Error ? err.message : 'Could not sign out.')
            setIsSigningOut(false)
        }
    }, [isSelf, busy, setContextUser, onSignedOut])

    return {
        email,
        name,
        setName,
        emailNotification,
        setEmailNotification,
        picture,
        setPicture,
        token,
        isSelf,
        canSave,
        saveDisabledReason,
        isSaving,
        isSigningOut,
        busy,
        errorMessage,
        handleSubmit,
        handleSignOut
    }
}

export interface UserFormProps {
    userId?: string
    email: string
    name: string
    onNameChange: (value: string) => void
    emailNotification: boolean
    onEmailNotificationChange: (value: boolean) => void
    picture?: File
    onPictureChange: (file: File | undefined) => void
    token?: string
    isSelf: boolean
    canSave: boolean
    busy?: boolean
    errorMessage?: string
    nameInputRef?: React.RefObject<HTMLInputElement>
    onSignOut?: () => void
}

export const UserForm: React.FC<UserFormProps> = ({
    email,
    name,
    onNameChange,
    emailNotification,
    onEmailNotificationChange,
    picture,
    onPictureChange,
    token,
    isSelf,
    canSave,
    busy = false,
    errorMessage,
    nameInputRef,
    onSignOut
}) => {
    const disabled = !canSave || busy

    return (
        <div className='app-modal-fields'>
            {email && (
                <div className='app-modal-field'>
                    <label htmlFor='modal-user-email'>Email</label>
                    <input
                        id='modal-user-email'
                        type='email'
                        className='app-modal-input'
                        disabled={true}
                        value={email}
                    />
                </div>
            )}

            <div className='app-modal-field'>
                <label htmlFor='modal-user-name'>Name</label>
                <input
                    id='modal-user-name'
                    ref={nameInputRef}
                    type='text'
                    className='app-modal-input'
                    placeholder='Please enter your profile name here'
                    required={true}
                    disabled={disabled}
                    value={name}
                    onChange={event => onNameChange(event.currentTarget.value)}
                />
            </div>

            <div className='app-modal-field'>
                <label htmlFor='modal-user-picture'>Profile picture</label>
                <label className={`app-modal-file-picker${disabled ? ' is-disabled' : ''}`}>
                    <input
                        id='modal-user-picture'
                        type='file'
                        className='app-modal-file-input'
                        accept='image/jpeg, image/png, image/bmp, image/tiff, image/gif'
                        disabled={disabled}
                        onChange={event => {
                            const file = event.currentTarget.files && event.currentTarget.files[0]
                            onPictureChange(file || undefined)
                        }}
                    />
                    <span className='app-modal-file-action'>
                        {picture ? 'Change image...' : 'Choose profile picture...'}
                    </span>
                    {picture && <span className='app-modal-file-name'>{picture.name}</span>}
                </label>
            </div>

            <label className='app-modal-checkbox-row'>
                <input
                    type='checkbox'
                    checked={emailNotification}
                    disabled={disabled}
                    onChange={event => onEmailNotificationChange(event.currentTarget.checked)}
                />
                <span>Receive email notifications</span>
            </label>

            {isSelf && (
                <details className='app-modal-advanced'>
                    <summary>API token</summary>
                    <div className='app-modal-advanced-body'>
                        <div className='app-modal-field'>
                            <label htmlFor='modal-user-token'>Session JWT</label>
                            <input
                                id='modal-user-token'
                                type='text'
                                className='app-modal-input'
                                readOnly={true}
                                value={token || ''}
                            />
                        </div>
                    </div>
                </details>
            )}

            {errorMessage && (
                <div className='app-modal-error' role='alert'>
                    <ConflictIcon/>
                    <span>{errorMessage}</span>
                </div>
            )}

            {isSelf && onSignOut && (
                <div className='app-modal-danger'>
                    <button
                        type='button'
                        className='button stroke red editor-icon-btn'
                        disabled={busy}
                        onClick={onSignOut}
                    >
                        <SignOutIcon/>
                        <span>Sign out</span>
                    </button>
                </div>
            )}
        </div>
    )
}
