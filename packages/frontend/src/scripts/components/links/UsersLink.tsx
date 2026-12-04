import * as React from 'react'
import { NavLink } from 'react-router-dom'

import { UserIcon } from '../icons/EditorIcons'

export const UsersLink = () => {
    return (
        <span>
            <NavLink to="/users" replace={true}>
                <UserIcon className='small'/>
                <span>Users</span>
            </NavLink>
        </span>
    )
}
