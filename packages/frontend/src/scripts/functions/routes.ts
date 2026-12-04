import { matchPath } from 'react-router-dom'

export const FULLSCREEN_ROUTES = [
    '/products/:productId/versions/:versionId/editor',
    '/products/:productId/versions/:versionId/compare',
    '/products/:productId/versions/:versionId/merge'
]

function normalizePathname(pathname: string | undefined | null): string {
    if (!pathname) {
        return ''
    }
    const trimmed = pathname.trim()
    if (trimmed.length > 1 && trimmed.endsWith('/')) {
        return trimmed.slice(0, -1)
    }
    return trimmed
}

export function isFullscreenRoute(pathname: string | undefined | null): boolean {
    const normalized = normalizePathname(pathname)
    if (!normalized) {
        return false
    }
    return Boolean(matchPath(normalized, { path: FULLSCREEN_ROUTES, exact: false }))
}

export function isAuthOrLegalRoute(pathname: string | undefined | null): boolean {
    const normalized = normalizePathname(pathname)
    if (!normalized) {
        return false
    }
    return Boolean(matchPath(normalized, { path: ['/auth', '/legal'], exact: false }))
}

export function matchProductId(pathname: string | undefined | null): string | undefined {
    const normalized = normalizePathname(pathname)
    if (!normalized) {
        return undefined
    }
    const match = matchPath<{ productId?: string }>(normalized, { path: '/products/:productId', exact: false })
    return match?.params.productId
}
