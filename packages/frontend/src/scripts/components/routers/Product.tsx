import * as React from 'react'
import { Redirect, Route, Switch } from 'react-router'

import { useDisplayLocation } from '../../contexts/DisplayLocation'
import {
    buildModalLinkState,
    getModalBackgroundPath,
    parseRouteTarget
} from '../../functions/routes'
import { isFullscreenWorkbenchPath } from '../layout/BorderLayout'
import { ProductNavTabs } from '../layout/ProductNavTabs'
import { ProductVersionEditorWithUvr } from '../uvr/ProductVersionEditorWithUvr'
import { ProductVersionWithUvr } from '../uvr/UvrVersionSlots'
import { ProductIssueView } from '../views/ProductIssue'
import { ProductIssueCommentView } from '../views/ProductIssueComment'
import { ProductMemberView } from '../views/ProductMember'
import { ProductVersionCompareView } from '../views/ProductVersionCompare'
import { ProductVersionMergeView } from '../views/ProductVersionMerge'

function buildLegacyRedirectSearch(currentSearch: string | undefined, updates: Record<string, string>): string {
    const params = new URLSearchParams(currentSearch || '')
    for (const [key, value] of Object.entries(updates)) {
        params.set(key, value)
    }
    const serialized = params.toString()
    return serialized ? `?${serialized}` : ''
}

const RedirectToModal: React.FC<{ to: string }> = ({ to }) => {
    const target = parseRouteTarget(to)
    const background = parseRouteTarget(getModalBackgroundPath(target.pathname))
    return (
        <Redirect
            to={{
                pathname: target.pathname,
                search: target.search,
                hash: target.hash,
                state: buildModalLinkState(background)
            }}
            push={false}
        />
    )
}

const ProductRouter = () => {
    const displayLocation = useDisplayLocation()
    const { pathname } = displayLocation

    return (
        <>
            {!isFullscreenWorkbenchPath(pathname) && <ProductNavTabs/>}
            <Switch location={displayLocation}>
                <Route
                    path="/products/:productId/members/:memberId"
                    render={({ match }) => (
                        <RedirectToModal to={`/products/${match.params['productId']}/members/${match.params['memberId']}/settings`}/>
                    )}
                />
                <Route path="/products/:productId/members" component={ProductMemberView}/>

                <Route path="/products/:productId/milestones/:milestoneId/issues/:issueId/comments" component={ProductIssueCommentView}/>
                <Route
                    path="/products/:productId/milestones/:milestoneId/issues/:issueId"
                    render={({ match, location }) => (
                        <Redirect
                            to={{
                                pathname: `/products/${match.params['productId']}/issues/${match.params['issueId']}/comments`,
                                search: buildLegacyRedirectSearch(location.search, {
                                    scope: match.params['milestoneId']
                                }),
                                hash: location.hash
                            }}
                            push={false}
                        />
                    )}
                />
                <Route
                    path={[
                        '/products/:productId/milestones/:milestoneId/issues',
                        '/products/:productId/milestones/:milestoneId'
                    ]}
                    render={({ match, location }) => (
                        <Redirect
                            to={{
                                pathname: `/products/${match.params['productId']}/issues`,
                                search: buildLegacyRedirectSearch(location.search, {
                                    scope: match.params['milestoneId'],
                                    stage: 'burndown'
                                }),
                                hash: location.hash
                            }}
                            push={false}
                        />
                    )}
                />
                <Route
                    path="/products/:productId/milestones"
                    render={({ match, location }) => (
                        <Redirect
                            to={{
                                pathname: `/products/${match.params['productId']}/issues`,
                                search: buildLegacyRedirectSearch(location.search, {
                                    stage: 'roadmap'
                                }),
                                hash: location.hash
                            }}
                            push={false}
                        />
                    )}
                />

                <Route path="/products/:productId/issues/:issueId/comments" component={ProductIssueCommentView}/>
                <Redirect path="/products/:productId/issues/:issueId" to="/products/:productId/issues/:issueId/comments" push={false}/>
                <Route path="/products/:productId/issues" component={ProductIssueView}/>

                <Route path="/products/:productId/versions/:versionId/merge" component={ProductVersionMergeView}/>
                <Route path="/products/:productId/versions/:versionId/compare" component={ProductVersionCompareView}/>
                <Route
                    path="/products/:productId/versions/:versionId/variants"
                    render={({ match, location }) => {
                        const params = new URLSearchParams(location.search || '')
                        params.set('tab', 'variants')
                        return (
                            <Redirect
                                to={{
                                    pathname: `/products/${match.params['productId']}/versions/${match.params['versionId']}/editor`,
                                    search: `?${params.toString()}`
                                }}
                                push={false}
                            />
                        )
                    }}
                />
                <Route path="/products/:productId/versions/:versionId/editor" component={ProductVersionEditorWithUvr}/>
                <Route
                    path="/products/:productId/versions/:versionId"
                    render={({ match }) => (
                        <RedirectToModal to={`/products/${match.params['productId']}/versions/${match.params['versionId']}/settings`}/>
                    )}
                />
                <Route path="/products/:productId/versions" component={ProductVersionWithUvr}/>
                <Redirect path="/products/:productId" to="/products/:productId/versions" push={false}/>
            </Switch>
        </>
    )
}

export default ProductRouter