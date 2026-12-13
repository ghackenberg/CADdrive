import * as React from 'react'

import { AuthSession, TokenClient, UserClient } from 'productboard-client'
import { UserRead } from 'productboard-common'

import { ConflictIcon, DeleteIcon, SignOutIcon } from '../icons/EditorIcons'
import { UserPictureWidget } from '../widgets/UserPicture'

export interface UseUserFormOptions {
    userId: string
    user?: UserRead
    contextUser?: UserRead | null
    setContextUser: (user: UserRead | null | undefined) => void
    onSaved: (updatedUser: UserRead) => void
    onSignedOut: () => void
    onAccountDeleted?: () => void
}

interface SoleManagerProductLike {
    productId?: unknown
    name?: unknown
}

export function formatDeleteAccountError(err: unknown): string {
    if (err && typeof err === 'object') {
        const record = err as Record<string, unknown>
        const details = record['details']
        if (details && typeof details === 'object') {
            const detailsRecord = details as Record<string, unknown>
            if (detailsRecord['code'] === 'SOLE_MANAGER_OF_SHARED_PRODUCTS') {
                const rawProducts = Array.isArray(detailsRecord['products'])
                    ? (detailsRecord['products'] as SoleManagerProductLike[])
                    : []
                const productNames = rawProducts
                    .map(item => (item && typeof item.name === 'string' ? item.name.trim() : ''))
                    .filter(Boolean)
                const productList = productNames.length > 0
                    ? `: ${productNames.join(', ')}.`
                    : '.'
                return `You are the sole manager of shared products${productList} Please transfer the manager role to another member or delete those products first.`
            }
        }
    }
    if (err instanceof Error && err.message) {
        return err.message
    }
    return 'Could not delete account.'
}

export function createImagePreviewUrl(file?: File): string | undefined {
    if (!file || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
        return undefined
    }
    return URL.createObjectURL(file)
}

export function revokeImagePreviewUrl(url?: string): void {
    if (url && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(url)
    }
}

export function useUserForm({
    userId,
    user,
    contextUser,
    setContextUser,
    onSaved,
    onSignedOut,
    onAccountDeleted
}: UseUserFormOptions) {
    const [email, setEmail] = React.useState(user?.email || '')
    const [name, setName] = React.useState(user?.name || '')
    const [emailNotification, setEmailNotification] = React.useState<boolean>(user ? user.emailNotification : true)
    const [picture, setPicture] = React.useState<File>()
    const [previewUrl, setPreviewUrl] = React.useState<string>()
    const [token, setToken] = React.useState('')
    const [isSaving, setIsSaving] = React.useState(false)
    const [isSigningOut, setIsSigningOut] = React.useState(false)
    const [isDeleting, setIsDeleting] = React.useState(false)
    const [confirmingDelete, setConfirmingDelete] = React.useState(false)
    const [deleteConfirmationText, setDeleteConfirmationText] = React.useState('')
    const [errorMessage, setErrorMessage] = React.useState<string>()
    const [deleteErrorMessage, setDeleteErrorMessage] = React.useState<string>()

    const mountedRef = React.useRef(true)
    React.useEffect(() => () => {
        mountedRef.current = false
    }, [])

    React.useEffect(() => {
        setPicture(undefined)
    }, [userId])

    React.useEffect(() => {
        const nextUrl = createImagePreviewUrl(picture)
        setPreviewUrl(nextUrl)
        return () => {
            revokeImagePreviewUrl(nextUrl)
        }
    }, [picture])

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
    const busy = isSaving || isSigningOut || isDeleting
    const isDeleteConfirmed = deleteConfirmationText.trim() === 'DELETE'

    const clearDeleteError = React.useCallback(() => {
        setDeleteErrorMessage(undefined)
    }, [])

    const openDeleteConfirm = React.useCallback(() => {
        setDeleteConfirmationText('')
        setDeleteErrorMessage(undefined)
        setConfirmingDelete(true)
    }, [])

    const closeDeleteConfirm = React.useCallback(() => {
        if (isDeleting) {
            return
        }
        setConfirmingDelete(false)
        setDeleteConfirmationText('')
        setDeleteErrorMessage(undefined)
    }, [isDeleting])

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
            if (mountedRef.current) {
                setPicture(undefined)
                setIsSaving(false)
            }
            onSaved(newUser)
        } catch (err) {
            if (mountedRef.current) {
                setErrorMessage(err instanceof Error ? err.message : 'Could not save user profile.')
                setIsSaving(false)
            }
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
            if (mountedRef.current) {
                setErrorMessage(err instanceof Error ? err.message : 'Could not sign out.')
                setIsSigningOut(false)
            }
        }
    }, [isSelf, busy, setContextUser, onSignedOut])

    const handleConfirmDelete = React.useCallback(async () => {
        if (!isSelf || busy || !isDeleteConfirmed) {
            return
        }
        setIsDeleting(true)
        setDeleteErrorMessage(undefined)
        try {
            await UserClient.deleteAccount()
            setContextUser(null)
            if (mountedRef.current) {
                setConfirmingDelete(false)
                setDeleteConfirmationText('')
                setIsDeleting(false)
            }
            const afterDelete = onAccountDeleted ?? onSignedOut
            afterDelete()
        } catch (err) {
            if (mountedRef.current) {
                setDeleteErrorMessage(formatDeleteAccountError(err))
                setIsDeleting(false)
            }
        }
    }, [isSelf, busy, isDeleteConfirmed, setContextUser, onAccountDeleted, onSignedOut])

    return {
        email,
        name,
        setName,
        emailNotification,
        setEmailNotification,
        picture,
        setPicture,
        previewUrl,
        token,
        isSelf,
        canSave,
        saveDisabledReason,
        isSaving,
        isSigningOut,
        isDeleting,
        confirmingDelete,
        openDeleteConfirm,
        closeDeleteConfirm,
        deleteConfirmationText,
        setDeleteConfirmationText,
        isDeleteConfirmed,
        deleteErrorMessage,
        clearDeleteError,
        busy,
        errorMessage,
        handleSubmit,
        handleSignOut,
        handleConfirmDelete
    }
}

export interface UserFormProps {
    userId?: string
    user?: UserRead
    email: string
    name: string
    onNameChange: (value: string) => void
    emailNotification: boolean
    onEmailNotificationChange: (value: boolean) => void
    picture?: File
    previewUrl?: string
    onPictureChange: (file: File | undefined) => void
    token?: string
    isSelf: boolean
    canSave: boolean
    busy?: boolean
    errorMessage?: string
    nameInputRef?: React.RefObject<HTMLInputElement>
    onSignOut?: () => void
    onRequestDelete?: () => void
}

export const UserForm: React.FC<UserFormProps> = ({
    userId,
    user,
    email,
    name,
    onNameChange,
    emailNotification,
    onEmailNotificationChange,
    picture,
    previewUrl,
    onPictureChange,
    token,
    isSelf,
    canSave,
    busy = false,
    errorMessage,
    nameInputRef,
    onSignOut,
    onRequestDelete
}) => {
    const disabled = !canSave || busy
    const fileInputRef = React.useRef<HTMLInputElement>(null)
    const [fallbackPreviewUrl, setFallbackPreviewUrl] = React.useState<string>()

    React.useEffect(() => {
        if (!picture && fileInputRef.current) {
            fileInputRef.current.value = ''
        }
    }, [picture])

    React.useEffect(() => {
        if (previewUrl !== undefined) {
            setFallbackPreviewUrl(undefined)
            return undefined
        }
        const nextUrl = createImagePreviewUrl(picture)
        setFallbackPreviewUrl(nextUrl)
        return () => {
            revokeImagePreviewUrl(nextUrl)
        }
    }, [picture, previewUrl])

    const effectivePreviewUrl = previewUrl !== undefined ? previewUrl : fallbackPreviewUrl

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
                <div className='app-modal-avatar-editor'>
                    <div className='app-modal-avatar-preview'>
                        <UserPictureWidget
                            userId={userId || ''}
                            user={user}
                            previewUrl={effectivePreviewUrl}
                            class='icon large round'
                        />
                    </div>
                    <label className={`app-modal-file-picker${disabled ? ' is-disabled' : ''}`}>
                        <input
                            ref={fileInputRef}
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
                    {picture && !disabled && (
                        <button
                            type='button'
                            className='button stroke gray'
                            onClick={() => onPictureChange(undefined)}
                        >
                            Clear
                        </button>
                    )}
                </div>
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

            {isSelf && (onSignOut || onRequestDelete) && (
                <div className='app-modal-danger'>
                    {onSignOut && (
                        <button
                            type='button'
                            className='button stroke red editor-icon-btn'
                            disabled={busy}
                            onClick={onSignOut}
                        >
                            <SignOutIcon/>
                            <span>Sign out</span>
                        </button>
                    )}
                    {onRequestDelete && (
                        <button
                            type='button'
                            className='button stroke red editor-icon-btn'
                            disabled={busy}
                            onClick={onRequestDelete}
                        >
                            <DeleteIcon/>
                            <span>Delete account</span>
                        </button>
                    )}
                </div>
            )}
        </div>
    )
}
