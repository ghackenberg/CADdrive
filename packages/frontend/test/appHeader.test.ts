import assert from 'node:assert/strict'
import test from 'node:test'

import * as React from 'react'
import * as ReactDOMServer from 'react-dom/server'
import { StaticRouter } from 'react-router-dom'

import { ProductRead, UserRead } from 'productboard-common'

import { AppHeaderBoot } from '../src/scripts/components/layout/AppHeaderBoot'
import { AppHeaderContent } from '../src/scripts/components/layout/AppHeaderContent'
import { AppNavDrawer } from '../src/scripts/components/layout/AppNavDrawer'
import { ProductNavTabsContent } from '../src/scripts/components/layout/ProductNavTabsContent'
import { ProfileMenu } from '../src/scripts/components/layout/ProfileMenu'
import { buildBreadcrumbs } from '../src/scripts/functions/breadcrumbs'

function makeUser(admin = false): UserRead {
    return {
        userId: 'user-1',
        created: 1000,
        updated: 1000,
        deleted: 0,
        email: 'alice@example.com',
        name: 'Alice Builder',
        pictureId: 'pic-1',
        emailNotification: true,
        consent: true,
        admin
    }
}

function makeProduct(): ProductRead {
    return {
        userId: 'user-1',
        productId: 'prod-1',
        created: 1000,
        updated: 1000,
        deleted: 0,
        name: 'Quadcopter',
        description: 'FPV quad frame',
        public: true,
        versionCount: 4,
        openIssueCount: 2,
        closedIssueCount: 1,
        openMilestoneCount: 1,
        closedMilestoneCount: 0,
        memberCount: 3
    }
}

test('AppHeaderBoot renders single gray boot header with CADdrive wordmark', () => {
    const html = ReactDOMServer.renderToStaticMarkup(React.createElement(AppHeaderBoot))
    assert.ok(html.includes('class="app-header app-header-boot"'))
    assert.ok(html.includes('CADdrive'))
})

test('AppHeaderContent renders GitHub-style single gray header across routes and hides on fullscreen routes', () => {
    const product = makeProduct()
    const user = makeUser(true)

    const productsHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(StaticRouter, { location: '/products' },
            React.createElement(AppHeaderContent, {
                pathname: '/products',
                crumbs: buildBreadcrumbs('/products'),
                user: null
            })
        )
    )
    assert.ok(productsHtml.includes('class="app-header"'))
    assert.ok(productsHtml.includes('aria-label="Open navigation menu"'))
    assert.ok(productsHtml.includes('CADdrive'))
    assert.ok(productsHtml.includes('Sign in'))
    assert.equal(productsHtml.includes('app-header-back-btn'), false)

    const productVersionsHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(StaticRouter, { location: '/products/prod-1/versions' },
            React.createElement(AppHeaderContent, {
                pathname: '/products/prod-1/versions',
                crumbs: buildBreadcrumbs('/products/prod-1/versions', {
                    productName: product.name,
                    productPublic: product.public
                }),
                product,
                user
            })
        )
    )
    assert.ok(productVersionsHtml.includes('class="app-header has-product-tabs"'))
    assert.ok(productVersionsHtml.includes('app-header-back-btn'))
    assert.ok(productVersionsHtml.includes('Quadcopter'))
    assert.ok(productVersionsHtml.includes('class="badge public"'))
    assert.ok(productVersionsHtml.includes('Account menu (Alice Builder)'))

    const issueHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(StaticRouter, { location: '/products/prod-1/issues/i1/comments' },
            React.createElement(AppHeaderContent, {
                pathname: '/products/prod-1/issues/i1/comments',
                crumbs: buildBreadcrumbs('/products/prod-1/issues/i1/comments', {
                    productName: product.name,
                    productPublic: product.public,
                    issueNumber: 7,
                    issueLabel: 'Stiff frame'
                }),
                product,
                user
            })
        )
    )
    assert.ok(issueHtml.includes('#7 Stiff frame'))
    assert.ok(issueHtml.includes('is-mobile-primary'))

    const authHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(StaticRouter, { location: '/auth/email' },
            React.createElement(AppHeaderContent, {
                pathname: '/auth/email',
                crumbs: buildBreadcrumbs('/auth/email'),
                user: null
            })
        )
    )
    assert.ok(authHtml.includes('is-desktop-visible'))
    assert.equal(authHtml.includes('app-header-right'), false)

    const editorHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(StaticRouter, { location: '/products/prod-1/versions/v1/editor' },
            React.createElement(AppHeaderContent, {
                pathname: '/products/prod-1/versions/v1/editor',
                crumbs: buildBreadcrumbs('/products/prod-1/versions/v1/editor'),
                product,
                user
            })
        )
    )
    assert.equal(editorHtml, '')
})

test('ProductNavTabsContent and ProfileMenu render tabs, counts, loading, and guest states', () => {
    const product = makeProduct()
    const tabsHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(StaticRouter, { location: '/products/prod-1/issues' },
            React.createElement(ProductNavTabsContent, {
                productId: 'prod-1',
                product,
                pathname: '/products/prod-1/issues'
            })
        )
    )
    assert.ok(tabsHtml.includes('class="product-nav-tabs"'))
    assert.ok(tabsHtml.includes('>Versions<'))
    assert.ok(tabsHtml.includes('>Issues<'))
    assert.ok(tabsHtml.includes('>Milestones<'))
    assert.ok(tabsHtml.includes('>Members<'))
    assert.ok(tabsHtml.includes('>Settings<'))
    assert.ok(tabsHtml.includes('>4<'))
    assert.ok(tabsHtml.includes('>2<'))

    const newTabsHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(StaticRouter, { location: '/products/new/settings' },
            React.createElement(ProductNavTabsContent, {
                productId: 'new',
                pathname: '/products/new/settings'
            })
        )
    )
    assert.ok(newTabsHtml.includes('aria-current="page"'))
    assert.equal(newTabsHtml.includes('>Versions<'), false)

    const loadingHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(StaticRouter, { location: '/products' },
            React.createElement(ProfileMenu, { user: undefined })
        )
    )
    assert.ok(loadingHtml.includes('aria-label="Loading account"'))
})

test('AppNavDrawer marks only the current trail crumb active and wraps trail labels separately from badges', () => {
    const product = makeProduct()
    const user = makeUser(false)

    const issuesDrawerHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(StaticRouter, { location: '/products/prod-1/issues' },
            React.createElement(AppNavDrawer, {
                open: true,
                onClose: () => {},
                crumbs: buildBreadcrumbs('/products/prod-1/issues', {
                    productName: 'ICED27 Bench: FPV Drone 150%',
                    productPublic: true
                }),
                product,
                user
            })
        )
    )
    const trailMatch = issuesDrawerHtml.match(/<ul class="app-nav-drawer-list app-nav-drawer-trail">([\s\S]*?)<\/ul>/)
    assert.ok(trailMatch, 'Expected current location trail list in drawer')
    const trailHtml = trailMatch[1] || ''
    const activeLinks = trailHtml.match(/class="app-nav-drawer-item active"/g) || []
    assert.equal(activeLinks.length, 1, 'Only current trail crumb should carry .active')
    assert.equal((trailHtml.match(/aria-current="page"/g) || []).length, 1, 'Only current trail crumb should carry aria-current')
    assert.match(trailHtml, /<a[^>]*class="app-nav-drawer-item"[^>]*href="\/products"|<a[^>]*href="\/products"[^>]*class="app-nav-drawer-item"/)
    assert.match(trailHtml, /<a[^>]*class="app-nav-drawer-item"[^>]*href="\/products\/prod-1\/versions"|<a[^>]*href="\/products\/prod-1\/versions"[^>]*class="app-nav-drawer-item"/)
    assert.match(trailHtml, /<a[^>]*class="app-nav-drawer-item active"[^>]*href="\/products\/prod-1\/issues"/)
    assert.ok(trailHtml.includes('<span class="app-nav-drawer-trail-label">ICED27 Bench: FPV Drone 150%</span><span class="badge public">public</span>'))

    const versionsDrawerHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(StaticRouter, { location: '/products/prod-1/versions' },
            React.createElement(AppNavDrawer, {
                open: true,
                onClose: () => {},
                crumbs: buildBreadcrumbs('/products/prod-1/versions', {
                    productName: product.name,
                    productPublic: product.public
                }),
                product,
                user
            })
        )
    )
    const versionsTrail = (versionsDrawerHtml.match(/<ul class="app-nav-drawer-list app-nav-drawer-trail">([\s\S]*?)<\/ul>/) || [])[1] || ''
    assert.equal((versionsTrail.match(/class="app-nav-drawer-item active"/g) || []).length, 1)
    assert.equal((versionsTrail.match(/aria-current="page"/g) || []).length, 1)
    assert.match(versionsTrail, /<a[^>]*class="app-nav-drawer-item active"[^>]*href="\/products\/prod-1\/versions"/)

    const variantsDrawerHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(StaticRouter, { location: '/products/prod-1/versions/v1/variants' },
            React.createElement(AppNavDrawer, {
                open: true,
                onClose: () => {},
                crumbs: buildBreadcrumbs('/products/prod-1/versions/v1/variants', {
                    productName: product.name,
                    productPublic: product.public,
                    versionTag: 'v0.2.0'
                }),
                product,
                user
            })
        )
    )
    const variantsTrail = (variantsDrawerHtml.match(/<ul class="app-nav-drawer-list app-nav-drawer-trail">([\s\S]*?)<\/ul>/) || [])[1] || ''
    assert.equal((variantsTrail.match(/aria-current="page"/g) || []).length, 1)
    assert.ok(variantsTrail.includes('class="app-nav-drawer-item active is-current-static" aria-current="page"'))
})
