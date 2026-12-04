import * as React from 'react'

import { UserRead } from 'productboard-common'

import { UserContext } from '../../contexts/User'
import { useUser } from '../../hooks/entity'
import { useAuthorizedFileUrl } from '../../hooks/useAuthorizedFileUrl'
import { UserIcon } from '../icons/EditorIcons'

export interface UserPictureProps {
    userId: string
    user?: UserRead | null
    previewUrl?: string
    background?: string
    class?: string
    className?: string
}

export function pickFreshestUser(...candidates: Array<UserRead | null | undefined>): UserRead | undefined {
    let best: UserRead | undefined
    for (const candidate of candidates) {
        if (!candidate) {
            continue
        }
        if (!best || (candidate.updated ?? 0) > (best.updated ?? 0)) {
            best = candidate
        }
    }
    return best
}

export function buildAvatarClassName(...parts: Array<string | undefined | false>): string {
    const tokens: string[] = []
    for (const part of parts) {
        if (!part) {
            continue
        }
        for (const token of part.split(/\s+/)) {
            if (token && !tokens.includes(token)) {
                tokens.push(token)
            }
        }
    }
    return tokens.join(' ')
}

export const UserAvatarOverlay: React.FC<{ variant: 'deleted' | 'non-member' }> = ({ variant }) => (
    <svg
        viewBox='0 0 24 24'
        className={`user-avatar-overlay is-${variant}`}
        aria-hidden='true'
    >
        <line x1='3' y1='21' x2='21' y2='3' className='user-avatar-overlay-halo'/>
        <line x1='3' y1='21' x2='21' y2='3' className='user-avatar-overlay-stroke'/>
    </svg>
)

export const UserPictureWidget: React.FC<UserPictureProps> = props => {
    const userContext = React.useContext(UserContext)
    const contextUser = userContext?.contextUser
    const subscribedUser = useUser(props.userId)

    const matchingPropsUser = props.user && (!props.userId || props.user.userId === props.userId)
        ? props.user
        : undefined
    const matchingContextUser = contextUser && props.userId && contextUser.userId === props.userId
        ? contextUser
        : undefined

    const resolvedUser = pickFreshestUser(subscribedUser, matchingPropsUser, matchingContextUser)
    const isDeleted = Boolean(resolvedUser?.deleted)
    const fileId = !props.previewUrl && resolvedUser && !isDeleted && resolvedUser.pictureId
        ? `${resolvedUser.userId}/${resolvedUser.pictureId}.jpg`
        : undefined

    const loadedAvatarUrl = useAuthorizedFileUrl(fileId)
    const avatarUrl = props.previewUrl || loadedAvatarUrl

    const title = resolvedUser
        ? (resolvedUser.name || resolvedUser.email || resolvedUser.userId)
        : 'Loading user information...'
    const extraClass = props.className || props.class
    const style = props.background ? { backgroundColor: props.background } : undefined

    if (avatarUrl && !isDeleted) {
        return (
            <img
                src={avatarUrl}
                alt={title}
                title={title}
                style={style}
                className={buildAvatarClassName('user-avatar', 'is-image', extraClass)}
            />
        )
    }

    return (
        <span
            role='img'
            aria-label={title}
            title={title}
            style={style}
            className={buildAvatarClassName(
                'user-avatar',
                'user-avatar-placeholder',
                isDeleted && 'is-deleted',
                !resolvedUser && 'is-unloaded',
                extraClass
            )}
        >
            <UserIcon className='user-avatar-icon' aria-hidden='true'/>
            {isDeleted && <UserAvatarOverlay variant='deleted'/>}
        </span>
    )
}
