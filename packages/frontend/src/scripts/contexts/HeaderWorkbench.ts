import * as React from 'react'

export type HeaderLeaveGuard = (proceed: () => void) => void

export interface HeaderWorkbenchValue {
    centerSlotEl: HTMLDivElement | null
    setCenterSlotEl: (el: HTMLDivElement | null) => void
    hasCenterContent: boolean
    setHasCenterContent: (hasContent: boolean) => void
    registerLeaveGuard: (guard: HeaderLeaveGuard | null) => void
    requestLeave: (proceed: () => void) => void
}

export const HeaderWorkbenchContext = React.createContext<HeaderWorkbenchValue | undefined>(undefined)

export function useOptionalHeaderWorkbench(): HeaderWorkbenchValue | undefined {
    return React.useContext(HeaderWorkbenchContext)
}

export function useHeaderWorkbenchState(): HeaderWorkbenchValue {
    const [centerSlotEl, setCenterSlotElState] = React.useState<HTMLDivElement | null>(null)
    const [hasCenterContent, setHasCenterContent] = React.useState<boolean>(false)
    const leaveGuardRef = React.useRef<HeaderLeaveGuard | null>(null)

    const setCenterSlotEl = React.useCallback((el: HTMLDivElement | null) => {
        setCenterSlotElState(prev => (prev === el ? prev : el))
    }, [])

    const registerLeaveGuard = React.useCallback((guard: HeaderLeaveGuard | null) => {
        leaveGuardRef.current = guard
    }, [])

    const requestLeave = React.useCallback((proceed: () => void) => {
        const guard = leaveGuardRef.current
        if (guard) {
            guard(proceed)
            return
        }
        proceed()
    }, [])

    return React.useMemo(() => ({
        centerSlotEl,
        setCenterSlotEl,
        hasCenterContent,
        setHasCenterContent,
        registerLeaveGuard,
        requestLeave
    }), [centerSlotEl, setCenterSlotEl, hasCenterContent, registerLeaveGuard, requestLeave])
}
