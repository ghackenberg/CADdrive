import * as React from 'react'

import { AuthSession } from 'productboard-client'

import { AppHeaderContent } from './AppHeaderContent'
import { useDisplayLocation } from '../../contexts/DisplayLocation'
import { useOptionalHeaderWorkbench } from '../../contexts/HeaderWorkbench'
import { UserContext } from '../../contexts/User'
import { useAsyncHistory } from '../../hooks/history'
import { resolveNavigationTarget, useNavigationStack } from '../../hooks/navigation'
import { useBreadcrumbs } from '../../hooks/useBreadcrumbs'
import { UserPictureWidget } from '../widgets/UserPicture'

import AppIcon from '/src/images/app.png'

export { AppHeaderContent } from './AppHeaderContent'
export type { AppHeaderContentProps } from './AppHeaderContent'

export const AppHeader: React.FC = () => {
    const { pathname, search } = useDisplayLocation()
    const { contextUser, setContextUser } = React.useContext(UserContext)
    const { crumbs, product } = useBreadcrumbs(pathname, search)
    const { navigateTo } = useNavigationStack()
    const { goBack } = useAsyncHistory()
    const workbench = useOptionalHeaderWorkbench()

    const handleBack = () => {
        if (workbench) {
            workbench.requestLeave(() => {
                void goBack()
            })
            return
        }
        void goBack()
    }

    const handleNavigate = (event: React.MouseEvent<HTMLAnchorElement>) => {
        event.preventDefault()
        const fallbackSearch = search || (typeof window !== 'undefined' ? window.location?.search : '')
        const nextTarget = resolveNavigationTarget(event.currentTarget, fallbackSearch)
        if (workbench) {
            workbench.requestLeave(() => {
                void navigateTo(nextTarget)
            })
            return
        }
        void navigateTo(nextTarget)
    }

    return (
        <AppHeaderContent
            pathname={pathname}
            crumbs={crumbs}
            product={product}
            user={contextUser}
            logo={<img src={AppIcon} alt='' className='app-header-logo app-mono-icon'/>}
            hasCenterSlot={workbench?.hasCenterContent}
            centerSlotRef={workbench?.setCenterSlotEl}
            onBack={handleBack}
            onNavigate={handleNavigate}
            onSignOut={async () => {
                await AuthSession.signOut()
                setContextUser(null)
            }}
            renderAvatar={user => (
                <UserPictureWidget userId={user.userId} user={user} class='icon small round'/>
            )}
        />
    )
}
