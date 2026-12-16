import * as React from 'react'

import { useUser } from '../../hooks/entity'
import { useMembers } from '../../hooks/list'

export const ProductUserName = (props: { productId: string, userId: string, class?: string }) => {
    // HOOKS

    const members = useMembers(props.productId)
    const user = useUser(props.userId)

    const resolvedName = members && user
        ? (user.deleted ? (user.name || 'Deleted user') : user.name)
        : undefined

    // RETURN

    return (
        <span className={`value product_user_name ${props.class || ''}`} title={resolvedName || undefined}>
            {members && user ? (
                user.deleted ? (
                    <del style={{opacity: 0.5}}>
                        {user.name || 'Deleted user'}
                    </del>
                ) : (
                    members.map(member => member.userId).includes(user.userId) ? (
                        <>
                            {user.name}
                        </>
                    ) : (
                        <del>
                            {user.name}
                        </del>
                    )
                )
            ) : (
                <span className='loading'/>
            )}
        </span>
    )
}