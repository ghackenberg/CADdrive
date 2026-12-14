import Plausible from 'plausible-tracker'

export const PLAUSIBLE_IGNORE_KEY = 'plausible_ignore'

export const plausible = Plausible({
    domain: 'caddrive.com',
    apiHost: 'https://analytics.mentawise.com'
})

let stopAutoPageviews: (() => void) | undefined
const listeners = new Set<(optedOut: boolean) => void>()

export function isPlausibleOptedOut(): boolean {
    if (typeof window === 'undefined') {
        return false
    }
    try {
        return window.localStorage.getItem(PLAUSIBLE_IGNORE_KEY) === 'true'
    } catch {
        return false
    }
}

export function syncPlausibleAutoPageviews(): boolean {
    if (typeof window === 'undefined') {
        return false
    }
    const optedOut = isPlausibleOptedOut()
    if (optedOut) {
        stopAutoPageviews?.()
        stopAutoPageviews = undefined
    } else if (!stopAutoPageviews) {
        stopAutoPageviews = plausible.enableAutoPageviews()
    }
    return optedOut
}

export function setPlausibleOptOut(optedOut: boolean): void {
    if (typeof window !== 'undefined') {
        try {
            if (optedOut) {
                window.localStorage.setItem(PLAUSIBLE_IGNORE_KEY, 'true')
            } else {
                window.localStorage.removeItem(PLAUSIBLE_IGNORE_KEY)
            }
        } catch {
            // Ignore storage access errors in restricted browser contexts.
        }
    }
    const resolved = syncPlausibleAutoPageviews()
    listeners.forEach(listener => listener(resolved))
}

export function subscribePlausibleOptOut(listener: (optedOut: boolean) => void): () => void {
    listeners.add(listener)
    return () => {
        listeners.delete(listener)
    }
}

export function applyAnalyticsQueryOptOut(): void {
    if (typeof window === 'undefined') {
        return
    }
    const param = new URLSearchParams(window.location.search).get('analytics')
    if (param === 'off') {
        setPlausibleOptOut(true)
    } else if (param === 'on') {
        setPlausibleOptOut(false)
    }
}

if (typeof window !== 'undefined') {
    applyAnalyticsQueryOptOut()
    syncPlausibleAutoPageviews()
}
