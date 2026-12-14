import * as React from 'react'
import { useHistory, useLocation } from 'react-router'

import { isModalRoute, ModalLocationState } from '../../functions/routes'
import { MOBILE_MEDIA_QUERY, useMediaQuery } from '../../hooks/useMediaQuery'
import { Modal } from '../modal/Modal'
import { LoadingView } from '../views/Loading'

const AuthRouter = React.lazy(() => import('../routers/Auth'))

export function useCloseAuthModal() {
    const history = useHistory<ModalLocationState | undefined>()
    const location = useLocation<ModalLocationState | undefined>()

    return React.useCallback(() => {
        const bg = location.state?.background
        if (bg?.pathname && !isModalRoute(bg.pathname)) {
            history.replace({
                pathname: bg.pathname,
                search: bg.search || '',
                hash: bg.hash || '',
                state: bg.state as ModalLocationState | undefined
            })
            return
        }
        const returnTo = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('authReturnTo') : null
        if (typeof sessionStorage !== 'undefined') {
            sessionStorage.removeItem('authReturnTo')
        }
        history.replace(returnTo && !returnTo.startsWith('/auth') ? returnTo : '/products')
    }, [history, location.state])
}

export const AuthModal: React.FC = () => {
    const isMobile = useMediaQuery(MOBILE_MEDIA_QUERY)
    const closeAuthModal = useCloseAuthModal()

    return (
        <Modal
            open={true}
            onClose={closeAuthModal}
            title='Sign in to CADdrive'
            size='sm'
            variant={isMobile ? 'sheet' : 'dialog'}
            className='app-auth-modal'
            dismissOnBackdrop={true}
        >
            <React.Suspense fallback={<LoadingView/>}>
                <AuthRouter/>
            </React.Suspense>
        </Modal>
    )
}
