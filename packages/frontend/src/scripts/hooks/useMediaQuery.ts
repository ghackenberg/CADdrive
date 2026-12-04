import * as React from 'react'

export const MOBILE_MEDIA_QUERY = '(max-width: 767px)'

export function matchesMediaQuery(query: string): boolean {
    if (typeof window === 'undefined' || !window.matchMedia) {
        return false
    }
    return window.matchMedia(query).matches
}

export function useMediaQuery(query: string): boolean {
    const [matches, setMatches] = React.useState<boolean>(() => matchesMediaQuery(query))

    React.useEffect(() => {
        if (typeof window === 'undefined' || !window.matchMedia) {
            return undefined
        }
        const mediaQueryList = window.matchMedia(query)
        const handleChange = () => setMatches(mediaQueryList.matches)
        handleChange()
        if (mediaQueryList.addEventListener) {
            mediaQueryList.addEventListener('change', handleChange)
            return () => mediaQueryList.removeEventListener('change', handleChange)
        }
        mediaQueryList.addListener(handleChange)
        return () => mediaQueryList.removeListener(handleChange)
    }, [query])

    return matches
}
