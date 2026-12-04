import * as React from 'react'
import { Link } from 'react-router-dom'

import { UserRead } from 'productboard-common'

import { LoadingView } from './Loading'
import { useUser } from '../../hooks/entity'
import { useUsers } from '../../hooks/list'
import { useModalRoute } from '../../hooks/useModalRoute'
import { UserIcon } from '../icons/EditorIcons'
import { LegalFooter } from '../snippets/LegalFooter'
import { Column, Table } from '../widgets/Table'
import { pickFreshestUser, UserPictureWidget } from '../widgets/UserPicture'

const UserRowName: React.FC<{ user: UserRead }> = ({ user }) => {
    const liveUser = useUser(user.userId)
    const resolved = pickFreshestUser(liveUser, user) || user
    return <>{resolved.name}</>
}

export const UserView = () => {

    // ROUTING

    const { modalLink } = useModalRoute()

    // ENTITIES

    const users = useUsers()

    // CONSTANTS

    const columns: Column<UserRead>[] = [
        { label: '👤', content: user => (
            <Link to={modalLink(`/users/${user.userId}/settings`)}>
                <UserPictureWidget userId={user.userId} user={user} class='icon medium round'/>
            </Link>
        ) },
        { label: 'Name', class: 'left nowrap fill', content: user => (
            <Link to={modalLink(`/users/${user.userId}/settings`)}>
                <UserRowName user={user}/>
            </Link>
        ) }
    ]

    // RETURN

    return (
        users ? (
            <main className="view user">
                <div>
                    { users.length == 0 ? (
                        <div className='main center'>
                            <div>
                                <UserIcon className='user-empty-icon' aria-hidden='true'/>
                                <p>No user found.</p>
                            </div>
                        </div>
                    ) : (
                        <div className='main'>
                            <Table columns={columns} items={users}/>
                        </div>
                    ) }
                    <LegalFooter/>
                </div>
            </main>
        ) : (
            <LoadingView/>
        )
    )

}
