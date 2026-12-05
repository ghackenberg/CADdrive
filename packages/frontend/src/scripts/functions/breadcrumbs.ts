import { matchPath } from 'react-router-dom'

export interface Crumb {
    key: string
    label: string
    to?: string
    backTo?: string
    badge?: 'public' | 'private'
    mobilePrimary?: boolean
}

export interface CrumbLabels {
    productName?: string
    productPublic?: boolean
    issueNumber?: number
    issueLabel?: string
    milestoneLabel?: string
    versionTag?: string
    memberName?: string
    userName?: string
}

const AUTH_LABELS: Record<string, string> = {
    email: 'Sign in',
    code: 'Verification code',
    consent: 'Consent',
    name: 'Your name',
    picture: 'Profile picture',
    download: 'Backup key',
    welcome: 'Welcome'
}

const LEGAL_LABELS: Record<string, string> = {
    about: 'About',
    terms: 'Terms',
    privacy: 'Privacy',
    imprint: 'Imprint'
}

const PRODUCT_TAB_LABELS: Record<string, string> = {
    versions: 'Versions',
    issues: 'Issues',
    members: 'Members',
    settings: 'Settings'
}

function normalizePath(pathname: string): string {
    const trimmed = pathname.trim()
    if (!trimmed) {
        return '/'
    }
    if (trimmed.length > 1 && trimmed.endsWith('/')) {
        return trimmed.slice(0, -1)
    }
    return trimmed
}

function formatIssueLabel(issueId: string, labels: CrumbLabels): string {
    if (issueId === 'new') {
        return 'New issue'
    }
    if (labels.issueNumber !== undefined) {
        return labels.issueLabel ? `#${labels.issueNumber} ${labels.issueLabel}` : `#${labels.issueNumber}`
    }
    return labels.issueLabel || issueId
}

function formatVersionLabel(versionId: string, labels: CrumbLabels): string {
    if (versionId === 'new') {
        return 'New version'
    }
    return labels.versionTag || versionId
}

function buildProductRootCrumbs(
    productId: string,
    labels: CrumbLabels,
    productMobilePrimary: boolean,
    backTo?: string
): Crumb[] {
    return [
        {
            key: 'product',
            label: labels.productName || productId,
            to: `/products/${productId}/versions`,
            ...(backTo ? { backTo } : {}),
            mobilePrimary: productMobilePrimary
        }
    ]
}

function buildScopeCrumb(
    productId: string,
    scope: string,
    labels: CrumbLabels,
    mobilePrimary: boolean
): Crumb {
    return {
        key: 'milestone',
        label: scope === 'unscheduled' ? 'Backlog' : (labels.milestoneLabel || scope),
        to: `/products/${productId}/issues?scope=${encodeURIComponent(scope)}`,
        ...(mobilePrimary ? { mobilePrimary: true } : {})
    }
}

export function buildBreadcrumbs(pathname: string, labels: CrumbLabels = {}, search?: string): Crumb[] {
    const queryIdx = pathname.indexOf('?')
    const rawPath = queryIdx >= 0 ? pathname.slice(0, queryIdx) : pathname
    const resolvedSearch = search !== undefined ? search : (queryIdx >= 0 ? pathname.slice(queryIdx) : '')
    const scopeParam = (new URLSearchParams(resolvedSearch).get('scope') || '').trim()
    const activeScope = scopeParam && scopeParam !== 'all' ? scopeParam : undefined
    const path = normalizePath(rawPath)

    if (path === '/' || path === '/products') {
        return [{ key: 'products', label: 'Products', to: '/products', mobilePrimary: true }]
    }

    if (path === '/products/new' || path === '/products/new/settings') {
        return [
            {
                key: 'product-new',
                label: 'New product',
                to: '/products/new/settings',
                backTo: '/products',
                mobilePrimary: true
            }
        ]
    }

    // Auth routes
    const authStepMatch = matchPath<{ step: string }>(path, { path: '/auth/:step', exact: true })
    if (authStepMatch) {
        const step = authStepMatch.params.step
        return [{ key: 'auth', label: AUTH_LABELS[step] || 'Sign in', mobilePrimary: true }]
    }
    if (path === '/auth') {
        return [{ key: 'auth', label: 'Sign in', mobilePrimary: true }]
    }

    // Legal routes
    const legalPageMatch = matchPath<{ page: string }>(path, { path: '/legal/:page', exact: true })
    if (legalPageMatch) {
        const page = legalPageMatch.params.page
        return [{ key: 'legal', label: LEGAL_LABELS[page] || 'Legal', mobilePrimary: true }]
    }
    if (path === '/legal') {
        return [{ key: 'legal', label: 'Legal', mobilePrimary: true }]
    }

    // Users routes
    if (path === '/users') {
        return [
            { key: 'users', label: 'Users', to: '/users', backTo: '/products', mobilePrimary: true }
        ]
    }
    const userMatch = matchPath<{ userId: string }>(path, { path: ['/users/:userId/settings', '/users/:userId'], exact: true })
    if (userMatch) {
        const userId = userMatch.params.userId
        return [
            { key: 'users', label: 'Users', to: '/users' },
            {
                key: 'user',
                label: userId === 'new' ? 'New user' : (labels.userName || userId),
                to: userId === 'new' ? undefined : `/users/${userId}/settings`,
                mobilePrimary: true
            }
        ]
    }

    // Milestone issue routes (most specific product routes first)
    const milestoneIssueActionMatch = matchPath<{ productId: string; milestoneId: string; issueId: string; action: string }>(path, {
        path: '/products/:productId/milestones/:milestoneId/issues/:issueId/:action',
        exact: true
    })
    if (milestoneIssueActionMatch) {
        const { productId, milestoneId, issueId, action } = milestoneIssueActionMatch.params
        const scopedListPath = `/products/${productId}/issues?scope=${encodeURIComponent(milestoneId)}`
        const base = [
            ...buildProductRootCrumbs(productId, labels, false),
            { key: 'issues', label: 'Issues', to: `/products/${productId}/issues` },
            buildScopeCrumb(productId, milestoneId, labels, false)
        ]
        if (issueId === 'new' && action === 'settings') {
            return [...base, { key: 'issue-new', label: 'New issue', mobilePrimary: true }]
        }
        const commentsPath = `/products/${productId}/issues/${issueId}/comments?scope=${encodeURIComponent(milestoneId)}`
        const issueLabel = formatIssueLabel(issueId, labels)
        if (action === 'settings') {
            return [
                ...base,
                { key: 'issue', label: issueLabel, to: commentsPath },
                { key: 'settings', label: 'Settings', mobilePrimary: true }
            ]
        }
        return [
            ...base,
            { key: 'issue', label: issueLabel, to: commentsPath, backTo: scopedListPath, mobilePrimary: true }
        ]
    }

    const milestoneIssueBaseMatch = matchPath<{ productId: string; milestoneId: string; issueId: string }>(path, {
        path: '/products/:productId/milestones/:milestoneId/issues/:issueId',
        exact: true
    })
    if (milestoneIssueBaseMatch) {
        const { productId, milestoneId, issueId } = milestoneIssueBaseMatch.params
        const scopedListPath = `/products/${productId}/issues?scope=${encodeURIComponent(milestoneId)}`
        return [
            ...buildProductRootCrumbs(productId, labels, false),
            { key: 'issues', label: 'Issues', to: `/products/${productId}/issues` },
            buildScopeCrumb(productId, milestoneId, labels, false),
            {
                key: 'issue',
                label: formatIssueLabel(issueId, labels),
                to: `/products/${productId}/issues/${issueId}/comments?scope=${encodeURIComponent(milestoneId)}`,
                backTo: scopedListPath,
                mobilePrimary: true
            }
        ]
    }

    // Milestone routes
    const milestoneMatch = matchPath<{ productId: string; milestoneId: string; tab?: string }>(path, {
        path: ['/products/:productId/milestones/:milestoneId/:tab', '/products/:productId/milestones/:milestoneId'],
        exact: true
    })
    if (milestoneMatch) {
        const { productId, milestoneId, tab } = milestoneMatch.params
        const base = [
            ...buildProductRootCrumbs(productId, labels, false),
            { key: 'issues', label: 'Issues', to: `/products/${productId}/issues` }
        ]
        if (milestoneId === 'new') {
            return [...base, { key: 'milestone-new', label: 'New milestone', mobilePrimary: true }]
        }
        const scopedIssuesPath = `/products/${productId}/issues?scope=${encodeURIComponent(milestoneId)}`
        const milestoneLabel = labels.milestoneLabel || milestoneId
        if (tab === 'settings') {
            return [
                ...base,
                { key: 'milestone', label: milestoneLabel, to: scopedIssuesPath },
                { key: 'settings', label: 'Settings', mobilePrimary: true }
            ]
        }
        return [...base, { key: 'milestone', label: milestoneLabel, to: scopedIssuesPath, mobilePrimary: true }]
    }

    // Issue routes
    const issueActionMatch = matchPath<{ productId: string; issueId: string; action: string }>(path, {
        path: '/products/:productId/issues/:issueId/:action',
        exact: true
    })
    if (issueActionMatch) {
        const { productId, issueId, action } = issueActionMatch.params
        const base: Crumb[] = [
            ...buildProductRootCrumbs(productId, labels, false),
            { key: 'issues', label: 'Issues', to: `/products/${productId}/issues` }
        ]
        if (activeScope) {
            base.push(buildScopeCrumb(productId, activeScope, labels, false))
        }
        if (issueId === 'new' && action === 'settings') {
            return [...base, { key: 'issue-new', label: 'New issue', mobilePrimary: true }]
        }
        const scopedBackTo = activeScope ? `/products/${productId}/issues?scope=${encodeURIComponent(activeScope)}` : undefined
        const commentsPath = activeScope
            ? `/products/${productId}/issues/${issueId}/comments?scope=${encodeURIComponent(activeScope)}`
            : `/products/${productId}/issues/${issueId}/comments`
        const issueLabel = formatIssueLabel(issueId, labels)
        if (action === 'settings') {
            return [
                ...base,
                { key: 'issue', label: issueLabel, to: commentsPath },
                { key: 'settings', label: 'Settings', mobilePrimary: true }
            ]
        }
        return [
            ...base,
            {
                key: 'issue',
                label: issueLabel,
                to: commentsPath,
                ...(scopedBackTo ? { backTo: scopedBackTo } : {}),
                mobilePrimary: true
            }
        ]
    }

    const issueBaseMatch = matchPath<{ productId: string; issueId: string }>(path, {
        path: '/products/:productId/issues/:issueId',
        exact: true
    })
    if (issueBaseMatch) {
        const { productId, issueId } = issueBaseMatch.params
        const base: Crumb[] = [
            ...buildProductRootCrumbs(productId, labels, false),
            { key: 'issues', label: 'Issues', to: `/products/${productId}/issues` }
        ]
        if (activeScope) {
            base.push(buildScopeCrumb(productId, activeScope, labels, false))
        }
        const scopedBackTo = activeScope ? `/products/${productId}/issues?scope=${encodeURIComponent(activeScope)}` : undefined
        const commentsPath = activeScope
            ? `/products/${productId}/issues/${issueId}/comments?scope=${encodeURIComponent(activeScope)}`
            : `/products/${productId}/issues/${issueId}/comments`
        return [
            ...base,
            {
                key: 'issue',
                label: formatIssueLabel(issueId, labels),
                to: commentsPath,
                ...(scopedBackTo ? { backTo: scopedBackTo } : {}),
                mobilePrimary: true
            }
        ]
    }

    // Member routes
    const memberMatch = matchPath<{ productId: string; memberId: string }>(path, {
        path: ['/products/:productId/members/:memberId/settings', '/products/:productId/members/:memberId'],
        exact: true
    })
    if (memberMatch) {
        const { productId, memberId } = memberMatch.params
        return [
            ...buildProductRootCrumbs(productId, labels, false),
            { key: 'members', label: 'Members', to: `/products/${productId}/members` },
            {
                key: 'member',
                label: memberId === 'new' ? 'Add member' : (labels.memberName || memberId),
                mobilePrimary: true
            }
        ]
    }

    // Version routes
    const versionActionMatch = matchPath<{ productId: string; versionId: string; action: string }>(path, {
        path: '/products/:productId/versions/:versionId/:action',
        exact: true
    })
    if (versionActionMatch) {
        const { productId, versionId, action } = versionActionMatch.params
        if (action === 'editor' || action === 'compare' || action === 'merge') {
            return buildProductRootCrumbs(productId, labels, true, `/products/${productId}/versions`)
        }
        const versionsPath = `/products/${productId}/versions`
        const base = [
            ...buildProductRootCrumbs(productId, labels, false),
            { key: 'versions', label: 'Versions', to: versionsPath }
        ]
        if (versionId === 'new' && action === 'settings') {
            return [...base, { key: 'version-new', label: 'New version', mobilePrimary: true }]
        }
        const versionLabel = formatVersionLabel(versionId, labels)
        if (action === 'settings') {
            return [
                ...base,
                { key: 'version', label: versionLabel },
                { key: 'settings', label: 'Settings', backTo: versionsPath, mobilePrimary: true }
            ]
        }
        return [
            ...base,
            { key: 'version', label: versionLabel, backTo: versionsPath, mobilePrimary: true }
        ]
    }

    const versionBaseMatch = matchPath<{ productId: string; versionId: string }>(path, {
        path: '/products/:productId/versions/:versionId',
        exact: true
    })
    if (versionBaseMatch) {
        const { productId, versionId } = versionBaseMatch.params
        const versionsPath = `/products/${productId}/versions`
        return [
            ...buildProductRootCrumbs(productId, labels, false),
            { key: 'versions', label: 'Versions', to: versionsPath },
            {
                key: 'version',
                label: formatVersionLabel(versionId, labels),
                backTo: versionsPath,
                mobilePrimary: true
            }
        ]
    }

    // Product top-level tabs (/products/:productId/:tab or /products/:productId)
    const productTabMatch = matchPath<{ productId: string; tab?: string }>(path, {
        path: ['/products/:productId/:tab', '/products/:productId'],
        exact: true
    })
    if (productTabMatch) {
        const { productId, tab } = productTabMatch.params
        if (tab === 'milestones') {
            return [
                ...buildProductRootCrumbs(productId, labels, false),
                {
                    key: 'issues',
                    label: 'Issues',
                    to: `/products/${productId}/issues`,
                    mobilePrimary: true
                }
            ]
        }
        const resolvedTab = tab && PRODUCT_TAB_LABELS[tab] ? tab : 'versions'
        if (resolvedTab === 'versions') {
            return buildProductRootCrumbs(productId, labels, true, '/products')
        }
        if (resolvedTab === 'issues' && activeScope) {
            return [
                ...buildProductRootCrumbs(productId, labels, false),
                { key: 'issues', label: 'Issues', to: `/products/${productId}/issues` },
                buildScopeCrumb(productId, activeScope, labels, true)
            ]
        }
        return [
            ...buildProductRootCrumbs(productId, labels, false),
            {
                key: resolvedTab,
                label: PRODUCT_TAB_LABELS[resolvedTab],
                to: `/products/${productId}/${resolvedTab}`,
                mobilePrimary: true
            }
        ]
    }

    return [
        { key: 'unknown', label: 'Not found', backTo: '/products', mobilePrimary: true }
    ]
}

export function getBackTarget(crumbs: Crumb[]): string | undefined {
    if (crumbs.length === 0) {
        return undefined
    }
    const primaryIdx = crumbs.findIndex(crumb => crumb.mobilePrimary)
    const anchorIdx = primaryIdx >= 0 ? primaryIdx : crumbs.length - 1
    const anchor = crumbs[anchorIdx]
    if (anchor?.backTo) {
        return anchor.backTo
    }
    for (let i = anchorIdx - 1; i >= 0; i--) {
        const candidate = crumbs[i]
        if (candidate?.to) {
            return candidate.to
        }
    }
    return undefined
}
