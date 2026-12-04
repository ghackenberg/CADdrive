import { matchPath } from 'react-router-dom'

import { ProductRead } from 'productboard-common'

import { useIssue, useMember, useMilestone, useProduct, useUser, useVersion } from './entity'
import { buildBreadcrumbs, Crumb } from '../functions/breadcrumbs'

export interface UseBreadcrumbsResult {
    crumbs: Crumb[]
    product?: ProductRead
    productId?: string
}

export function useBreadcrumbs(pathname: string): UseBreadcrumbsResult {
    const productMatch = matchPath<{ productId?: string }>(pathname, { path: '/products/:productId', exact: false })
    const versionMatch = matchPath<{ versionId?: string }>(pathname, { path: '/products/:productId/versions/:versionId', exact: false })
    const milestoneMatch = matchPath<{ milestoneId?: string }>(pathname, { path: '/products/:productId/milestones/:milestoneId', exact: false })
    const issueMatch = matchPath<{ issueId?: string }>(pathname, {
        path: [
            '/products/:productId/milestones/:milestoneId/issues/:issueId',
            '/products/:productId/issues/:issueId'
        ],
        exact: false
    })
    const memberMatch = matchPath<{ memberId?: string }>(pathname, { path: '/products/:productId/members/:memberId', exact: false })
    const userMatch = matchPath<{ userId?: string }>(pathname, { path: '/users/:userId', exact: false })

    const productId = productMatch?.params.productId || ''
    const versionId = versionMatch?.params.versionId || ''
    const milestoneId = milestoneMatch?.params.milestoneId || ''
    const issueId = issueMatch?.params.issueId || ''
    const memberId = memberMatch?.params.memberId || ''
    const userId = userMatch?.params.userId || ''

    const product = useProduct(productId)
    const version = useVersion(productId, versionId)
    const milestone = useMilestone(productId, milestoneId)
    const issue = useIssue(productId, issueId)
    const member = useMember(productId, memberId)
    const memberUser = useUser(member?.userId || '')
    const routeUser = useUser(userId)

    const versionTag = version ? `v${version.major}.${version.minor}.${version.patch}` : undefined

    const crumbs = buildBreadcrumbs(pathname, {
        productName: product?.name,
        productPublic: product?.public,
        issueNumber: issue?.number,
        issueLabel: issue?.label,
        milestoneLabel: milestone?.label,
        versionTag,
        memberName: memberUser?.name,
        userName: routeUser?.name
    })

    return {
        crumbs,
        product,
        productId: productId || undefined
    }
}
