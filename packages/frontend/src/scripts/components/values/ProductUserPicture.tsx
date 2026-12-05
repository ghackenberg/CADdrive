import * as React from 'react'

import { UserRead } from 'productboard-common'

import { UserContext } from '../../contexts/User'
import { useUser } from '../../hooks/entity'
import { useMembers } from '../../hooks/list'
import { useAuthorizedFileUrl } from '../../hooks/useAuthorizedFileUrl'
import { UserIcon } from '../icons/EditorIcons'
import { buildAvatarClassName, pickFreshestUser, UserAvatarOverlay } from '../widgets/UserPicture'

export interface ProductUserPictureProps {
    userId: string
    productId: string
    user?: UserRead | null
    background?: string
    class?: string
    className?: string
}

export const ProductUserPicture: React.FC<ProductUserPictureProps> = props => {
    const members = useMembers(props.productId)
    const subscribedUser = useUser(props.userId)
    const userContext = React.useContext(UserContext)
    const contextUser = userContext?.contextUser

    const matchingPropsUser = props.user && (!props.userId || props.user.userId === props.userId)
        ? props.user
        : undefined
    const matchingContextUser = contextUser && props.userId && contextUser.userId === props.userId
        ? contextUser
        : undefined

    const resolvedUser = pickFreshestUser(subscribedUser, matchingPropsUser, matchingContextUser)
    const fileId = props.userId && resolvedUser && !resolvedUser.deleted && resolvedUser.pictureId
        ? `${resolvedUser.userId}/${resolvedUser.pictureId}.jpg`
        : undefined

    const avatarUrl = useAuthorizedFileUrl(fileId)
    const extraClass = props.className || props.class
    const style = props.background ? { backgroundColor: props.background } : undefined

    if (!props.userId) {
        return (
            <span
                role='img'
                aria-label='Unassigned user'
                title='Unassigned user'
                style={style}
                className={buildAvatarClassName(
                    'value',
                    'product_user_picture',
                    'user-avatar',
                    'user-avatar-placeholder',
                    'is-unassigned',
                    extraClass
                )}
            >
                <UserIcon className='user-avatar-icon' aria-hidden='true'/>
            </span>
        )
    }

    if (resolvedUser && members) {
        const isDeleted = Boolean(resolvedUser.deleted)
        const isMember = members.some(member => member.userId === resolvedUser.userId)
        const baseName = resolvedUser.name || resolvedUser.email || resolvedUser.userId

        if (!isDeleted && isMember) {
            if (avatarUrl) {
                return (
                    <img
                        src={avatarUrl}
                        alt={baseName}
                        title={baseName}
                        draggable={false}
                        style={style}
                        className={buildAvatarClassName('value', 'product_user_picture', 'user-avatar', 'is-image', extraClass)}
                    />
                )
            }
            return (
                <span
                    role='img'
                    aria-label={baseName}
                    title={baseName}
                    style={style}
                    className={buildAvatarClassName(
                        'value',
                        'product_user_picture',
                        'user-avatar',
                        'user-avatar-placeholder',
                        extraClass
                    )}
                >
                    <UserIcon className='user-avatar-icon' aria-hidden='true'/>
                </span>
            )
        }

        if (isDeleted) {
            const deletedLabel = `${baseName} (deleted)`
            return (
                <span
                    role='img'
                    aria-label={deletedLabel}
                    title={deletedLabel}
                    style={style}
                    className={buildAvatarClassName(
                        'value',
                        'product_user_picture',
                        'user-avatar',
                        'user-avatar-placeholder',
                        'is-deleted',
                        extraClass
                    )}
                >
                    <UserIcon className='user-avatar-icon' aria-hidden='true'/>
                    <UserAvatarOverlay variant='deleted'/>
                </span>
            )
        }

        const nonMemberLabel = `${baseName} (not a member)`
        return (
            <span
                role='img'
                aria-label={nonMemberLabel}
                title={nonMemberLabel}
                style={style}
                className={buildAvatarClassName(
                    'value',
                    'product_user_picture',
                    'user-avatar',
                    avatarUrl ? 'is-image' : 'user-avatar-placeholder',
                    'is-non-member',
                    extraClass
                )}
            >
                {avatarUrl ? (
                    <img src={avatarUrl} alt='' draggable={false} className='user-avatar-photo'/>
                ) : (
                    <UserIcon className='user-avatar-icon' aria-hidden='true'/>
                )}
                <UserAvatarOverlay variant='non-member'/>
            </span>
        )
    }

    return (
        <span
            role='status'
            aria-label='Loading user'
            title='Loading user'
            style={style}
            className={buildAvatarClassName(
                'value',
                'product_user_picture',
                'user-avatar',
                'user-avatar-placeholder',
                'is-loading',
                extraClass
            )}
        >
            <svg viewBox='0 0 24 24' className='user-avatar-spinner animation spin' aria-hidden='true'>
                <circle
                    cx='12'
                    cy='12'
                    r='9'
                    fill='none'
                    stroke='currentColor'
                    strokeWidth='2.5'
                    strokeDasharray='42 18'
                    strokeLinecap='round'
                />
            </svg>
        </span>
    )
}
