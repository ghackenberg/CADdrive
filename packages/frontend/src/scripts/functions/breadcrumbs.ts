import { matchPath } from 'react-router-dom'

export interface Crumb {
    key: string
    label: string
    to?: string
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
    milestones: 'Milestones',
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

function buildProductRootCrumbs(productId: string, labels: CrumbLabels, productMobilePrimary: boolean): Crumb[] {
    const badge = labels.productPublic === true ? 'public' : (labels.productPublic === false ? 'private' : undefined)
    return [
        { key: 'products', label: 'Products', to: '/products' },
        {
            key: 'product',
            label: labels.productName || productId,
            to: `/products/${productId}/versions`,
            badge,
            mobilePrimary: productMobilePrimary
        }
    ]
}

export function buildBreadcrumbs(pathname: string, labels: CrumbLabels = {}): Crumb[] {
    const path = normalizePath(pathname)

    if (path === '/' || path === '/products') {
        return [{ key: 'products', label: 'Products', to: '/products', mobilePrimary: true }]
    }

    if (path === '/products/new' || path === '/products/new/settings') {
        return [
            { key: 'products', label: 'Products', to: '/products' },
            { key: 'product-new', label: 'New product', to: '/products/new/settings', mobilePrimary: true }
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
            { key: 'products', label: 'Products', to: '/products' },
            { key: 'users', label: 'Users', to: '/users', mobilePrimary: true }
        ]
    }
    const userMatch = matchPath<{ userId: string }>(path, { path: ['/users/:userId/settings', '/users/:userId'], exact: true })
    if (userMatch) {
        const userId = userMatch.params.userId
        return [
            { key: 'products', label: 'Products', to: '/products' },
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
        const base = [
            ...buildProductRootCrumbs(productId, labels, false),
            { key: 'milestones', label: 'Milestones', to: `/products/${productId}/milestones` },
            {
                key: 'milestone',
                label: labels.milestoneLabel || milestoneId,
                to: `/products/${productId}/milestones/${milestoneId}/issues`
            }
        ]
        if (issueId === 'new' && action === 'settings') {
            return [...base, { key: 'issue-new', label: 'New issue', mobilePrimary: true }]
        }
        const commentsPath = `/products/${productId}/milestones/${milestoneId}/issues/${issueId}/comments`
        const issueLabel = formatIssueLabel(issueId, labels)
        if (action === 'settings') {
            return [
                ...base,
                { key: 'issue', label: issueLabel, to: commentsPath },
                { key: 'settings', label: 'Settings', mobilePrimary: true }
            ]
        }
        return [...base, { key: 'issue', label: issueLabel, to: commentsPath, mobilePrimary: true }]
    }

    const milestoneIssueBaseMatch = matchPath<{ productId: string; milestoneId: string; issueId: string }>(path, {
        path: '/products/:productId/milestones/:milestoneId/issues/:issueId',
        exact: true
    })
    if (milestoneIssueBaseMatch) {
        const { productId, milestoneId, issueId } = milestoneIssueBaseMatch.params
        return [
            ...buildProductRootCrumbs(productId, labels, false),
            { key: 'milestones', label: 'Milestones', to: `/products/${productId}/milestones` },
            {
                key: 'milestone',
                label: labels.milestoneLabel || milestoneId,
                to: `/products/${productId}/milestones/${milestoneId}/issues`
            },
            {
                key: 'issue',
                label: formatIssueLabel(issueId, labels),
                to: `/products/${productId}/milestones/${milestoneId}/issues/${issueId}/comments`,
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
            { key: 'milestones', label: 'Milestones', to: `/products/${productId}/milestones` }
        ]
        if (milestoneId === 'new') {
            return [...base, { key: 'milestone-new', label: 'New milestone', mobilePrimary: true }]
        }
        const issuesPath = `/products/${productId}/milestones/${milestoneId}/issues`
        const milestoneLabel = labels.milestoneLabel || milestoneId
        if (tab === 'settings') {
            return [
                ...base,
                { key: 'milestone', label: milestoneLabel, to: issuesPath },
                { key: 'settings', label: 'Settings', mobilePrimary: true }
            ]
        }
        return [...base, { key: 'milestone', label: milestoneLabel, to: issuesPath, mobilePrimary: true }]
    }

    // Issue routes
    const issueActionMatch = matchPath<{ productId: string; issueId: string; action: string }>(path, {
        path: '/products/:productId/issues/:issueId/:action',
        exact: true
    })
    if (issueActionMatch) {
        const { productId, issueId, action } = issueActionMatch.params
        const base = [
            ...buildProductRootCrumbs(productId, labels, false),
            { key: 'issues', label: 'Issues', to: `/products/${productId}/issues` }
        ]
        if (issueId === 'new' && action === 'settings') {
            return [...base, { key: 'issue-new', label: 'New issue', mobilePrimary: true }]
        }
        const commentsPath = `/products/${productId}/issues/${issueId}/comments`
        const issueLabel = formatIssueLabel(issueId, labels)
        if (action === 'settings') {
            return [
                ...base,
                { key: 'issue', label: issueLabel, to: commentsPath },
                { key: 'settings', label: 'Settings', mobilePrimary: true }
            ]
        }
        return [...base, { key: 'issue', label: issueLabel, to: commentsPath, mobilePrimary: true }]
    }

    const issueBaseMatch = matchPath<{ productId: string; issueId: string }>(path, {
        path: '/products/:productId/issues/:issueId',
        exact: true
    })
    if (issueBaseMatch) {
        const { productId, issueId } = issueBaseMatch.params
        return [
            ...buildProductRootCrumbs(productId, labels, false),
            { key: 'issues', label: 'Issues', to: `/products/${productId}/issues` },
            {
                key: 'issue',
                label: formatIssueLabel(issueId, labels),
                to: `/products/${productId}/issues/${issueId}/comments`,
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
        const base = [
            ...buildProductRootCrumbs(productId, labels, false),
            { key: 'versions', label: 'Versions', to: `/products/${productId}/versions` }
        ]
        if (versionId === 'new' && action === 'settings') {
            return [...base, { key: 'version-new', label: 'New version', mobilePrimary: true }]
        }
        const versionLabel = formatVersionLabel(versionId, labels)
        const versionSettingsPath = versionId === 'new' ? undefined : `/products/${productId}/versions/${versionId}/settings`
        if (action === 'variants') {
            return [
                ...base,
                { key: 'version', label: versionLabel, to: versionSettingsPath },
                { key: 'variants', label: 'Variants', mobilePrimary: true }
            ]
        }
        if (action === 'editor' || action === 'compare' || action === 'merge') {
            const label = action.charAt(0).toUpperCase() + action.slice(1)
            return [
                ...base,
                { key: 'version', label: versionLabel, to: versionSettingsPath },
                { key: action, label, mobilePrimary: true }
            ]
        }
        if (action === 'settings') {
            return [
                ...base,
                { key: 'version', label: versionLabel, to: versionSettingsPath },
                { key: 'settings', label: 'Settings', mobilePrimary: true }
            ]
        }
        return [...base, { key: 'version', label: versionLabel, to: versionSettingsPath, mobilePrimary: true }]
    }

    const versionBaseMatch = matchPath<{ productId: string; versionId: string }>(path, {
        path: '/products/:productId/versions/:versionId',
        exact: true
    })
    if (versionBaseMatch) {
        const { productId, versionId } = versionBaseMatch.params
        return [
            ...buildProductRootCrumbs(productId, labels, false),
            { key: 'versions', label: 'Versions', to: `/products/${productId}/versions` },
            {
                key: 'version',
                label: formatVersionLabel(versionId, labels),
                to: versionId === 'new' ? undefined : `/products/${productId}/versions/${versionId}/settings`,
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
        const resolvedTab = tab && PRODUCT_TAB_LABELS[tab] ? tab : 'versions'
        return [
            ...buildProductRootCrumbs(productId, labels, true),
            {
                key: resolvedTab,
                label: PRODUCT_TAB_LABELS[resolvedTab] || 'Versions',
                to: `/products/${productId}/${resolvedTab}`
            }
        ]
    }

    return [
        { key: 'products', label: 'Products', to: '/products' },
        { key: 'unknown', label: 'Not found', mobilePrimary: true }
    ]
}

export function getBackTarget(crumbs: Crumb[]): string | undefined {
    if (crumbs.length === 0) {
        return undefined
    }
    const primaryIdx = crumbs.findIndex(crumb => crumb.mobilePrimary)
    const anchorIdx = primaryIdx >= 0 ? primaryIdx : crumbs.length - 1
    for (let i = anchorIdx - 1; i >= 0; i--) {
        const candidate = crumbs[i]
        if (candidate?.to) {
            return candidate.to
        }
    }
    return undefined
}
