import * as React from 'react'
import { useHistory, useLocation } from 'react-router'

import { resolveNavigationTarget } from './navigation'
import {
    buildModalLinkState,
    getModalBackgroundPath,
    isModalRoute,
    ModalBackgroundLocation,
    ModalLocationState,
    parseRouteTarget,
    resolveModalBackground
} from '../functions/routes'

export interface ModalLinkDescriptor {
    pathname: string
    search: string
    hash: string
    state: ModalLocationState
}

export function useModalRoute() {
    const location = useLocation<ModalLocationState | undefined>()
    const history = useHistory<ModalLocationState | undefined>()

    const isModalOpen = isModalRoute(location.pathname)

    const backgroundLocation = React.useMemo<ModalBackgroundLocation | undefined>(() => {
        if (!isModalOpen) {
            return undefined
        }
        return resolveModalBackground(location)
    }, [isModalOpen, location])

    const modalLink = React.useCallback((to: string): ModalLinkDescriptor => {
        const parsed = parseRouteTarget(to)
        return {
            pathname: parsed.pathname,
            search: parsed.search,
            hash: parsed.hash,
            state: buildModalLinkState(location)
        }
    }, [location])

    const openModal = React.useCallback((to: string) => {
        history.push(modalLink(to))
    }, [history, modalLink])

    const replaceModal = React.useCallback((to: string) => {
        history.replace(modalLink(to))
    }, [history, modalLink])

    const closeModal = React.useCallback(() => {
        const bg = location.state?.background
        if (bg?.pathname && !isModalRoute(bg.pathname)) {
            history.goBack()
            return
        }
        history.replace(
            resolveNavigationTarget(parseRouteTarget(getModalBackgroundPath(location.pathname)), location.search)
        )
    }, [history, location.pathname, location.search, location.state])

    return {
        isModalOpen,
        backgroundLocation,
        modalLink,
        openModal,
        replaceModal,
        closeModal
    }
}
