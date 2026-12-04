import * as React from 'react'
import { useLocation } from 'react-router'

export interface DisplayLocationValue {
    pathname: string
    search: string
    hash: string
    state: unknown
}

export const DisplayLocationContext = React.createContext<DisplayLocationValue | undefined>(undefined)

export function useDisplayLocation(): DisplayLocationValue {
    const routeLocation = useLocation()
    const override = React.useContext(DisplayLocationContext)
    return override || routeLocation
}
