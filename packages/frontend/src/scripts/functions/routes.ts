import { matchPath } from 'react-router-dom'

export const FULLSCREEN_ROUTES = [
    '/products/:productId/versions/:versionId/editor',
    '/products/:productId/versions/:versionId/compare',
    '/products/:productId/versions/:versionId/merge'
]

export const MODAL_ROUTES = [
    '/products/new/settings',
    '/products/:productId/settings',
    '/products/:productId/members/:memberId/settings',
    '/products/:productId/milestones/:milestoneId/issues/:issueId/settings',
    '/products/:productId/milestones/:milestoneId/settings',
    '/products/:productId/issues/:issueId/settings',
    '/products/:productId/versions/:versionId/settings',
    '/users/:userId/settings',
    '/auth',
    '/auth/:step'
]

export interface ModalBackgroundLocation {
    pathname: string
    search?: string
    hash?: string
    state?: unknown
}

export interface ModalLocationState {
    background?: ModalBackgroundLocation
}

export interface LocationLike {
    pathname: string
    search?: string
    hash?: string
    state?: unknown
}

export interface ParsedRouteTarget {
    pathname: string
    search: string
    hash: string
}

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

export function parseRouteTarget(to: string): ParsedRouteTarget {
    const hashIdx = to.indexOf('#')
    const beforeHash = hashIdx >= 0 ? to.slice(0, hashIdx) : to
    const hash = hashIdx >= 0 ? to.slice(hashIdx) : ''
    const queryIdx = beforeHash.indexOf('?')
    const pathname = queryIdx >= 0 ? beforeHash.slice(0, queryIdx) : beforeHash
    const search = queryIdx >= 0 ? beforeHash.slice(queryIdx) : ''
    return {
        pathname: pathname || '/',
        search,
        hash
    }
}

export function isFullscreenRoute(pathname: string | undefined | null): boolean {
    const normalized = normalizePathname(pathname)
    if (!normalized) {
        return false
    }
    return Boolean(matchPath(normalized, { path: FULLSCREEN_ROUTES, exact: false }))
}

export function isProductsHome(pathname: string | undefined | null): boolean {
    const normalized = normalizePathname(pathname)
    return normalized === '/' || normalized === '/products'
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

export function isModalRoute(pathname: string | undefined | null): boolean {
    const normalized = normalizePathname(pathname)
    if (!normalized) {
        return false
    }
    return Boolean(matchPath(normalized, { path: MODAL_ROUTES, exact: true }))
}

export function getModalBackgroundPath(pathname: string | undefined | null): string {
    const normalized = normalizePathname(pathname)
    if (!normalized) {
        return '/products'
    }

    if (matchPath(normalized, { path: '/products/new/settings', exact: true })) {
        return '/products'
    }

    const productSettings = matchPath<{ productId: string }>(normalized, {
        path: '/products/:productId/settings',
        exact: true
    })
    if (productSettings) {
        return `/products/${productSettings.params.productId}/versions`
    }

    const memberSettings = matchPath<{ productId: string; memberId: string }>(normalized, {
        path: '/products/:productId/members/:memberId/settings',
        exact: true
    })
    if (memberSettings) {
        return `/products/${memberSettings.params.productId}/members`
    }

    const milestoneIssueSettings = matchPath<{ productId: string; milestoneId: string; issueId: string }>(normalized, {
        path: '/products/:productId/milestones/:milestoneId/issues/:issueId/settings',
        exact: true
    })
    if (milestoneIssueSettings) {
        const { productId, milestoneId, issueId } = milestoneIssueSettings.params
        if (issueId === 'new') {
            return `/products/${productId}/issues?scope=${encodeURIComponent(milestoneId)}`
        }
        return `/products/${productId}/issues/${issueId}/comments?scope=${encodeURIComponent(milestoneId)}`
    }

    const milestoneSettings = matchPath<{ productId: string; milestoneId: string }>(normalized, {
        path: '/products/:productId/milestones/:milestoneId/settings',
        exact: true
    })
    if (milestoneSettings) {
        const { productId, milestoneId } = milestoneSettings.params
        if (milestoneId === 'new') {
            return `/products/${productId}/issues?stage=roadmap`
        }
        return `/products/${productId}/issues?scope=${encodeURIComponent(milestoneId)}`
    }

    const issueSettings = matchPath<{ productId: string; issueId: string }>(normalized, {
        path: '/products/:productId/issues/:issueId/settings',
        exact: true
    })
    if (issueSettings) {
        const { productId, issueId } = issueSettings.params
        if (issueId === 'new') {
            return `/products/${productId}/issues`
        }
        return `/products/${productId}/issues/${issueId}/comments`
    }

    const versionSettings = matchPath<{ productId: string; versionId: string }>(normalized, {
        path: '/products/:productId/versions/:versionId/settings',
        exact: true
    })
    if (versionSettings) {
        return `/products/${versionSettings.params.productId}/versions`
    }

    const userSettings = matchPath<{ userId: string }>(normalized, {
        path: '/users/:userId/settings',
        exact: true
    })
    if (userSettings) {
        return '/products'
    }

    if (matchPath(normalized, { path: '/auth', exact: false })) {
        return '/products'
    }

    return '/products'
}

export function resolveModalBackground(location: LocationLike): ModalBackgroundLocation {
    const state = location.state as ModalLocationState | undefined
    if (state?.background?.pathname && !isModalRoute(state.background.pathname)) {
        return {
            pathname: state.background.pathname,
            search: state.background.search || '',
            hash: state.background.hash || ''
        }
    }
    if (isModalRoute(location.pathname)) {
        const bgTarget = parseRouteTarget(getModalBackgroundPath(location.pathname))
        return {
            pathname: bgTarget.pathname,
            search: bgTarget.search,
            hash: bgTarget.hash
        }
    }
    return {
        pathname: location.pathname,
        search: location.search || '',
        hash: location.hash || ''
    }
}

export function buildModalLinkState(location: LocationLike): ModalLocationState {
    return {
        background: resolveModalBackground(location)
    }
}
