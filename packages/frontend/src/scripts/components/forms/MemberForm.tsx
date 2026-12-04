import * as React from 'react'

import { CacheAPI, MemberClient, UserClient } from 'productboard-client'
import { MemberRead, MemberRole, UserRead } from 'productboard-common'

import { AbortIcon, ConflictIcon, DeleteIcon } from '../icons/EditorIcons'
import { UserPictureWidget } from '../widgets/UserPicture'

export const MEMBER_ROLES: MemberRole[] = ['manager', 'engineer', 'customer']

export interface UseMemberFormOptions {
    productId: string
    memberId: string
    member?: MemberRead
    members?: MemberRead[]
    contextUser?: UserRead | null
    onSaved: (savedMember: MemberRead, isNew: boolean) => void
    onDeleted?: (deletedMemberId: string) => void
}

export function useMemberForm({
    productId,
    memberId,
    member,
    members,
    contextUser,
    onSaved,
    onDeleted
}: UseMemberFormOptions) {
    const isNew = memberId === 'new'
    const [users, setUsers] = React.useState<UserRead[]>()
    const [selectedUser, setSelectedUser] = React.useState<UserRead | undefined>(
        () => (member ? CacheAPI.getUser(member.userId) : undefined)
    )
    const [userLoadError, setUserLoadError] = React.useState<string>()
    const [role, setRole] = React.useState<MemberRole>(member?.role || 'customer')
    const [query, setQuery] = React.useState('')
    const [isSaving, setIsSaving] = React.useState(false)
    const [isDeleting, setIsDeleting] = React.useState(false)
    const [confirmingDelete, setConfirmingDelete] = React.useState(false)
    const [errorMessage, setErrorMessage] = React.useState<string>()
    const [deleteErrorMessage, setDeleteErrorMessage] = React.useState<string>()

    const clearDeleteError = React.useCallback(() => {
        setDeleteErrorMessage(undefined)
    }, [])

    React.useEffect(() => {
        if (!isNew) {
            return undefined
        }
        let active = true
        const timer = setTimeout(() => {
            UserClient.findUsers(productId, query)
                .then(found => {
                    if (active) {
                        setUsers(found)
                    }
                })
                .catch(() => {
                    if (active) {
                        setUsers([])
                    }
                })
        }, 200)
        return () => {
            active = false
            clearTimeout(timer)
        }
    }, [isNew, productId, query])

    React.useEffect(() => {
        setDeleteErrorMessage(undefined)
        if (!member) {
            setUserLoadError(undefined)
            if (isNew) {
                setSelectedUser(undefined)
                setRole('customer')
            }
            return undefined
        }
        setRole(member.role)
        setUserLoadError(undefined)
        let active = true
        UserClient.getUser(member.userId)
            .then(loaded => {
                if (active) {
                    setSelectedUser(loaded)
                    setUserLoadError(undefined)
                }
            })
            .catch(() => {
                if (active) {
                    setSelectedUser(undefined)
                    setUserLoadError('Could not load full user profile.')
                }
            })
        return () => {
            active = false
        }
    }, [member, isNew])

    const isManager = Boolean(
        contextUser && members && members.some(m => m.userId === contextUser.userId && m.role === 'manager')
    )
    const canSave = Boolean(contextUser && (contextUser.admin || isManager))
    const saveDisabledReason = !contextUser
        ? 'requires login'
        : (!canSave ? 'requires role' : undefined)

    const busy = isSaving || isDeleting

    const handleSubmit = React.useCallback(async (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault()
        if (!canSave || busy) {
            return
        }
        if (isNew && !selectedUser) {
            setErrorMessage('Please choose a user first.')
            return
        }
        setIsSaving(true)
        setErrorMessage(undefined)
        try {
            if (isNew && selectedUser) {
                const created = await MemberClient.addMember(productId, {
                    userId: selectedUser.userId,
                    role
                })
                onSaved(created, true)
            } else {
                const updated = await MemberClient.updateMember(productId, memberId, { role })
                onSaved(updated, false)
            }
        } catch (err) {
            setErrorMessage(err instanceof Error ? err.message : 'Could not save member.')
            setIsSaving(false)
        }
    }, [canSave, busy, isNew, selectedUser, productId, role, memberId, onSaved])

    const handleConfirmDelete = React.useCallback(async () => {
        if (!canSave || isNew || busy || !onDeleted) {
            return
        }
        setIsDeleting(true)
        setDeleteErrorMessage(undefined)
        try {
            await MemberClient.deleteMember(productId, memberId)
            setConfirmingDelete(false)
            onDeleted(memberId)
        } catch (err) {
            setDeleteErrorMessage(err instanceof Error ? err.message : 'Could not remove member.')
            setIsDeleting(false)
        }
    }, [canSave, isNew, busy, onDeleted, productId, memberId])

    return {
        isNew,
        users,
        selectedUser,
        setSelectedUser,
        userLoadError,
        role,
        setRole,
        query,
        setQuery,
        isSaving,
        isDeleting,
        busy,
        confirmingDelete,
        setConfirmingDelete,
        errorMessage,
        deleteErrorMessage,
        clearDeleteError,
        canSave,
        saveDisabledReason,
        handleSubmit,
        handleConfirmDelete
    }
}

export interface MemberFormProps {
    isNew: boolean
    selectedUser?: UserRead
    memberUserId?: string
    userLoadError?: string
    onSelectUser: (user: UserRead | undefined) => void
    users?: UserRead[]
    query: string
    onQueryChange: (value: string) => void
    role: MemberRole
    onRoleChange: (value: MemberRole) => void
    canSave: boolean
    busy?: boolean
    errorMessage?: string
    searchInputRef?: React.RefObject<HTMLInputElement>
    roleSelectRef?: React.RefObject<HTMLSelectElement>
    onRequestDelete?: () => void
    renderUserAvatar?: (user: UserRead) => React.ReactNode
}

export const MemberForm: React.FC<MemberFormProps> = ({
    isNew,
    selectedUser,
    memberUserId,
    userLoadError,
    onSelectUser,
    users,
    query,
    onQueryChange,
    role,
    onRoleChange,
    canSave,
    busy = false,
    errorMessage,
    searchInputRef,
    roleSelectRef,
    onRequestDelete,
    renderUserAvatar
}) => {
    const disabled = !canSave || busy
    const showSelectedBranch = Boolean(selectedUser) || !isNew
    const fallbackUserId = memberUserId || 'Unknown user'

    return (
        <div className='app-modal-fields'>
            {showSelectedBranch ? (
                <>
                    <div className='app-modal-field'>
                        <span className='app-modal-label'>User</span>
                        <div className='app-modal-selected-user'>
                            {selectedUser ? (
                                renderUserAvatar
                                    ? renderUserAvatar(selectedUser)
                                    : <UserPictureWidget userId={selectedUser.userId} user={selectedUser} class='icon medium round'/>
                            ) : (
                                <UserPictureWidget userId={memberUserId || ''} class='icon medium round'/>
                            )}
                            <span className='app-modal-selected-user-name'>
                                {selectedUser
                                    ? (selectedUser.name || selectedUser.email || selectedUser.userId)
                                    : fallbackUserId}
                            </span>
                            {isNew && (
                                <button
                                    type='button'
                                    className='button stroke gray editor-icon-btn'
                                    disabled={busy}
                                    onClick={() => onSelectUser(undefined)}
                                >
                                    <AbortIcon/>
                                    <span>Change</span>
                                </button>
                            )}
                        </div>
                        {!selectedUser && userLoadError && (
                            <span className='app-modal-hint'>{userLoadError}</span>
                        )}
                    </div>

                    <div className='app-modal-field'>
                        <label htmlFor='modal-member-role'>Role</label>
                        <select
                            id='modal-member-role'
                            ref={roleSelectRef}
                            className='app-modal-select'
                            value={role}
                            disabled={disabled}
                            onChange={event => onRoleChange(event.currentTarget.value as MemberRole)}
                        >
                            {MEMBER_ROLES.map(r => (
                                <option key={r} value={r}>
                                    {r}
                                </option>
                            ))}
                        </select>
                    </div>
                </>
            ) : (
                <>
                    <div className='app-modal-field'>
                        <label htmlFor='modal-member-search'>Search user</label>
                        <input
                            id='modal-member-search'
                            ref={searchInputRef}
                            type='text'
                            className='app-modal-input'
                            placeholder='Type name or full email'
                            disabled={busy}
                            value={query}
                            onChange={event => onQueryChange(event.currentTarget.value)}
                        />
                    </div>

                    <div className='app-modal-field'>
                        <span className='app-modal-label'>Matching users</span>
                        {users && users.length > 0 ? (
                            <div className='app-modal-user-list' role='list'>
                                {users.map(candidate => (
                                    <button
                                        key={candidate.userId}
                                        type='button'
                                        role='listitem'
                                        className='app-modal-user-option'
                                        disabled={busy}
                                        onClick={() => onSelectUser(candidate)}
                                    >
                                        {renderUserAvatar
                                            ? renderUserAvatar(candidate)
                                            : <UserPictureWidget userId={candidate.userId} user={candidate} class='icon medium round'/>}
                                        <span className='app-modal-user-option-name'>{candidate.name || candidate.email}</span>
                                    </button>
                                ))}
                            </div>
                        ) : (
                            <p className='app-modal-hint'>
                                {users ? 'No matching users found.' : 'Searching users...'}
                            </p>
                        )}
                    </div>
                </>
            )}

            {errorMessage && (
                <div className='app-modal-error' role='alert'>
                    <ConflictIcon/>
                    <span>{errorMessage}</span>
                </div>
            )}

            {showSelectedBranch && !isNew && onRequestDelete && canSave && (
                <div className='app-modal-danger'>
                    <button
                        type='button'
                        className='button stroke red editor-icon-btn'
                        disabled={busy}
                        onClick={onRequestDelete}
                    >
                        <DeleteIcon/>
                        <span>Remove Member</span>
                    </button>
                </div>
            )}
        </div>
    )
}
