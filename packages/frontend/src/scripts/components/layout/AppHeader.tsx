import * as React from 'react'

import { AuthSession } from 'productboard-client'

import { AppHeaderContent } from './AppHeaderContent'
import { useDisplayLocation } from '../../contexts/DisplayLocation'
import { UserContext } from '../../contexts/User'
import { useAsyncHistory } from '../../hooks/history'
import { useNavigationStack } from '../../hooks/navigation'
import { useBreadcrumbs } from '../../hooks/useBreadcrumbs'
import { UserPictureWidget } from '../widgets/UserPicture'

import AppIcon from '/src/images/app.png'

export { AppHeaderContent } from './AppHeaderContent'
export type { AppHeaderContentProps } from './AppHeaderContent'

export const AppHeader: React.FC = () => {
    const { pathname } = useDisplayLocation()
    const { contextUser, setContextUser } = React.useContext(UserContext)
    const { crumbs, product } = useBreadcrumbs(pathname)
    const { navigate } = useNavigationStack()
    const { goBack } = useAsyncHistory()

    return (
        <AppHeaderContent
            pathname={pathname}
            crumbs={crumbs}
            product={product}
            user={contextUser}
            logo={<img src={AppIcon} alt='' className='app-header-logo'/>}
            onBack={() => {
                void goBack()
            }}
            onNavigate={navigate}
            onSignOut={async () => {
                await AuthSession.signOut()
                setContextUser(null)
            }}
            renderAvatar={user => (
                <UserPictureWidget userId={user.userId} background='gray' class='icon small round'/>
            )}
        />
    )
}
