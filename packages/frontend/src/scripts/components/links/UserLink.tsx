import * as React from 'react'
import { NavLink } from 'react-router-dom'

import { UserRead } from 'productboard-common'

import { UserIcon } from '../icons/EditorIcons'

export const UserLink = (props: {user?: UserRead}) => (
    props.user ? (
        <span>
            <NavLink to={`/users/${props.user.userId}`} replace={true}>
                <UserIcon className='small'/>
                <span>{props.user.name}</span>
            </NavLink>
        </span>
    ) : (
        <span>
            <NavLink to={`/users/new`} replace={true}>
                <UserIcon className='small'/>
                <span>New user</span>
            </NavLink>
        </span>
    )
)
