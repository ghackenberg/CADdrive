import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as path from 'node:path'
import test from 'node:test'

import * as React from 'react'
import * as ReactDOMServer from 'react-dom/server'
import { StaticRouter } from 'react-router-dom'

import { ProductRead, UserRead } from 'productboard-common'

import { PrivacySettingsModal } from '../src/scripts/components/dialogs/PrivacySettingsModal'
import { AppHeaderBoot } from '../src/scripts/components/layout/AppHeaderBoot'
import { AppHeaderContent } from '../src/scripts/components/layout/AppHeaderContent'
import { AppHeaderLegal } from '../src/scripts/components/layout/AppHeaderLegal'
import { AppNavDrawer } from '../src/scripts/components/layout/AppNavDrawer'
import { ProductNavTabsContent } from '../src/scripts/components/layout/ProductNavTabsContent'
import { ProfileMenu } from '../src/scripts/components/layout/ProfileMenu'
import { UserPictureWidget } from '../src/scripts/components/widgets/UserPicture'
import { buildBreadcrumbs } from '../src/scripts/functions/breadcrumbs'
import { isPlausibleOptedOut } from '../src/scripts/plausible'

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

function resolveFrontendSrcFile(...segments: string[]): string {
    const candidates = [
        path.resolve(__dirname, '..', '..', '..', 'src', ...segments),
        path.resolve(__dirname, '..', 'src', ...segments)
    ]
    for (const candidate of candidates) {
        if (fs.existsSync(candidate)) {
            return fs.readFileSync(candidate, 'utf8')
        }
    }
    throw new Error(`Could not locate src/${segments.join('/')} from ${__dirname}`)
}

test('AppHeaderBoot renders single gray boot header with logo slot and CADdrive wordmark', () => {
    const html = ReactDOMServer.renderToStaticMarkup(React.createElement(AppHeaderBoot))
    assert.ok(html.includes('class="app-header app-header-boot"'))
    assert.ok(html.includes('class="app-header-leading-slot"'))
    assert.ok(html.includes('class="app-header-icon-btn app-header-logo-slot"'))
    assert.ok(html.includes('app-header-logo'))
    assert.ok(html.includes('CADdrive'))

    const withAppLogoHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(AppHeaderBoot, {
            logo: React.createElement('img', {
                src: '/app.png',
                alt: '',
                className: 'app-header-logo app-mono-icon'
            })
        })
    )
    assert.ok(withAppLogoHtml.includes('class="app-header-logo app-mono-icon"'))

    const appHeaderSrc = resolveFrontendSrcFile('scripts', 'components', 'layout', 'AppHeader.tsx')
    assert.ok(appHeaderSrc.includes("className='app-header-logo app-mono-icon'"))
    const mainSrc = resolveFrontendSrcFile('scripts', 'main.tsx')
    assert.ok(mainSrc.includes("className='app-header-logo app-mono-icon'"))
})

test('AppHeaderContent unifies gray header badges, leading logo/back slot, and fullscreen routes', () => {
    const product = makeProduct()
    const user = makeUser(true)

    // Home (/products and /): cube logo slot with rounded border, CADdrive wordmark, Products page badge, NO back button
    for (const homePath of ['/', '/products']) {
        const homeHtml = ReactDOMServer.renderToStaticMarkup(
            React.createElement(StaticRouter, { location: homePath },
                React.createElement(AppHeaderContent, {
                    pathname: homePath,
                    crumbs: buildBreadcrumbs(homePath),
                    user: null
                })
            )
        )
        assert.ok(homeHtml.includes('class="app-header"'))
        assert.ok(homeHtml.includes('aria-label="Open navigation menu"'))
        assert.ok(homeHtml.includes('class="app-header-leading-slot"'))
        assert.ok(homeHtml.includes('app-header-logo-slot'))
        assert.ok(homeHtml.includes('app-header-logo'))
        assert.ok(homeHtml.includes('CADdrive'))
        assert.ok(homeHtml.includes('class="app-breadcrumbs-current app-header-page-badge"'))
        assert.ok(homeHtml.includes('>Products<'))
        assert.ok(homeHtml.includes('Sign in'))
        assert.equal(homeHtml.includes('app-header-back-btn'), false)
        assert.ok(homeHtml.includes('class="app-header-legal"'))
        assert.ok(homeHtml.includes('app-header-legal-trigger'))
        assert.ok(homeHtml.includes('>Legal<'))
        assert.ok(homeHtml.includes('title="Legal (© 2023–2026 FHOOE)"'))
    }

    // Produktdetail (/products/:id/versions): Back slot instead of cube logo, CADdrive wordmark, ONLY product name page badge (no public/Versions)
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
    assert.ok(productVersionsHtml.includes('class="app-header-leading-slot"'))
    assert.ok(productVersionsHtml.includes('app-header-back-btn'))
    assert.ok(productVersionsHtml.includes('href="/products"'))
    assert.equal(productVersionsHtml.includes('app-header-logo-slot'), false)
    assert.equal(productVersionsHtml.includes('app-header-logo'), false)
    assert.ok(productVersionsHtml.includes('CADdrive'))
    assert.ok(productVersionsHtml.includes('app-header-page-badge'))
    assert.ok(productVersionsHtml.includes('>Quadcopter<'))
    assert.equal(productVersionsHtml.includes('badge public'), false)
    assert.equal(productVersionsHtml.includes('>public<'), false)
    assert.equal(productVersionsHtml.includes('>Versions<'), false)
    assert.equal(productVersionsHtml.includes('>Products<'), false)
    assert.ok(productVersionsHtml.includes('app-header-legal'))
    assert.ok(productVersionsHtml.includes('Account menu (Alice Builder)'))

    // Fullscreen routes (3D editor, comparison editor, merge editor): gray header WITH CADdrive, product name badge only, back button to versions, NO product tabs
    for (const fsPath of [
        '/products/prod-1/versions/v1/editor',
        '/products/prod-1/versions/v1+v2/compare',
        '/products/prod-1/versions/v1+v2/merge'
    ]) {
        const fsHtml = ReactDOMServer.renderToStaticMarkup(
            React.createElement(StaticRouter, { location: fsPath },
                React.createElement(AppHeaderContent, {
                    pathname: fsPath,
                    crumbs: buildBreadcrumbs(fsPath, {
                        productName: product.name,
                        productPublic: product.public,
                        versionTag: 'v0.2.0'
                    }),
                    product,
                    user
                })
            )
        )
        assert.ok(fsHtml.includes('class="app-header"'), `Expected gray header without has-product-tabs on ${fsPath}`)
        assert.equal(fsHtml.includes('has-product-tabs'), false)
        assert.ok(fsHtml.includes('class="app-header-leading-slot"'))
        assert.ok(fsHtml.includes('app-header-back-btn'))
        assert.ok(fsHtml.includes('href="/products/prod-1/versions"'))
        assert.equal(fsHtml.includes('app-header-logo-slot'), false)
        assert.equal(fsHtml.includes('app-header-logo'), false)
        assert.ok(fsHtml.includes('CADdrive'))
        assert.ok(fsHtml.includes('app-header-page-badge'))
        assert.ok(fsHtml.includes('>Quadcopter<'))
        assert.equal(fsHtml.includes('badge public'), false)
        assert.equal(fsHtml.includes('>Versions<'), false)
        assert.equal(fsHtml.includes('v0.2.0'), false)
        assert.equal(fsHtml.includes('>Editor<'), false)
        assert.equal(fsHtml.includes('>Compare<'), false)
        assert.equal(fsHtml.includes('>Merge<'), false)
        assert.ok(fsHtml.includes('Account menu (Alice Builder)'))
    }

    // Tab subpages (Issues, Members): Back slot to /products, CADdrive, ONLY product name page badge (no Issues/Members/public badge, analogous to Versions)
    for (const [tabPath, tabLabel] of [
        ['/products/prod-1/issues', 'Issues'],
        ['/products/prod-1/members', 'Members']
    ]) {
        const tabHtml = ReactDOMServer.renderToStaticMarkup(
            React.createElement(StaticRouter, { location: tabPath },
                React.createElement(AppHeaderContent, {
                    pathname: tabPath,
                    crumbs: buildBreadcrumbs(tabPath, {
                        productName: product.name,
                        productPublic: product.public
                    }),
                    product,
                    user
                })
            )
        )
        assert.ok(tabHtml.includes('class="app-header has-product-tabs"'))
        assert.ok(tabHtml.includes('app-header-back-btn'))
        assert.ok(tabHtml.includes('href="/products"'))
        assert.equal(tabHtml.includes('app-header-logo'), false)
        assert.ok(tabHtml.includes('CADdrive'))
        assert.ok(tabHtml.includes('app-header-page-badge"><span class="app-breadcrumbs-text">Quadcopter</span>'))
        assert.ok(tabHtml.includes('is-mobile-primary'))
        assert.equal(tabHtml.includes('badge public'), false)
        assert.equal(tabHtml.includes(`>${tabLabel}<`), false)
        assert.equal(tabHtml.includes('>Versions<'), false)
    }

    // Scoped Issues route (/products/prod-1/issues?scope=ms-1)
    const scopedIssueTabHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(StaticRouter, { location: '/products/prod-1/issues?scope=ms-1' },
            React.createElement(AppHeaderContent, {
                pathname: '/products/prod-1/issues',
                crumbs: buildBreadcrumbs('/products/prod-1/issues', {
                    productName: product.name,
                    productPublic: product.public,
                    milestoneLabel: 'Beta 1'
                }, '?scope=ms-1'),
                product,
                user
            })
        )
    )
    assert.ok(scopedIssueTabHtml.includes('>Issues<'))
    assert.ok(scopedIssueTabHtml.includes('app-header-page-badge"><span class="app-breadcrumbs-text">Beta 1</span>'))

    // Deep issue comments route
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
    assert.ok(issueHtml.includes('CADdrive'))
    assert.ok(issueHtml.includes('>#7 Stiff frame<'))
    assert.ok(issueHtml.includes('app-header-page-badge'))
    assert.ok(issueHtml.includes('is-mobile-primary'))
    assert.ok(issueHtml.includes('app-header-back-btn'))
    assert.equal(issueHtml.includes('app-header-logo'), false)

    // Auth route: Back button in leading slot (no cube logo), CADdrive wordmark, Sign in page badge, no right profile menu
    const authHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(StaticRouter, { location: '/auth/email' },
            React.createElement(AppHeaderContent, {
                pathname: '/auth/email',
                crumbs: buildBreadcrumbs('/auth/email'),
                user: null
            })
        )
    )
    assert.ok(authHtml.includes('app-header-back-btn'))
    assert.equal(authHtml.includes('app-header-logo'), false)
    assert.ok(authHtml.includes('CADdrive'))
    assert.ok(authHtml.includes('app-header-page-badge'))
    assert.ok(authHtml.includes('>Sign in<'))
    assert.equal(authHtml.includes('app-header-right'), false)
})

test('app-header.css guarantees 0-layout-shift leading slot dimensions and rounded border parity across logo and back button', () => {
    const css = resolveFrontendSrcFile('styles', 'layout', 'app-header.css')
    assert.match(css, /\.app-header-leading-slot\s*\{[^}]*width:\s*2\.25rem;[^}]*height:\s*2\.25rem;[^}]*box-sizing:\s*border-box;/s)
    assert.match(css, /\.app-header-icon-btn\s*\{[^}]*width:\s*2\.25rem;[^}]*height:\s*2\.25rem;[^}]*border:\s*1px solid var\(--header-border\);[^}]*border-radius:\s*var\(--radius-sm\);[^}]*background-color:\s*var\(--surface-card\);[^}]*box-sizing:\s*border-box;/s)
    assert.match(css, /\.app-header-back-btn\s*\{[^}]*display:\s*inline-flex;/s)
    assert.equal(css.includes('.app-header-back-btn.is-desktop-visible'), false)
    assert.match(css, /\.app-header-logo-slot\s*\{[^}]*display:\s*inline-flex;/s)
    assert.match(css, /\.app-breadcrumbs-current\.app-header-page-badge\s*\{[^}]*border:\s*1px solid var\(--header-border\);[^}]*border-radius:\s*var\(--radius-pill\);[^}]*background-color:\s*var\(--surface-card\);/s)
    assert.match(css, /\.app-header-menu-btn,\s*\n\s*\.app-header-leading-slot,\s*\n\s*\.app-header-logo-slot,\s*\n\s*\.app-header-back-btn\s*\{[^}]*width:\s*44px;\s*\n\s*height:\s*44px;/s)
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
    assert.ok(tabsHtml.includes('sig-tabs sig-tabs--underline sig-tabs--mode-nav'))
    assert.ok(tabsHtml.includes('product-nav-tabs-inner'))
    assert.ok(tabsHtml.includes('sig-tab sig-tab--tone-accent-header product-nav-tab'))
    assert.ok(tabsHtml.includes('sig-tab-badge product-nav-tab-count'))
    assert.match(tabsHtml, /id="product-nav-tab-issues"[^>]*class="[^"]*is-active active[^"]*"|class="[^"]*is-active active[^"]*"[^>]*id="product-nav-tab-issues"/)
    assert.ok(tabsHtml.includes('>Versions<'))
    assert.ok(tabsHtml.includes('>Issues<'))
    assert.equal(tabsHtml.includes('>Milestones<'), false)
    assert.ok(tabsHtml.includes('>Members<'))
    assert.ok(tabsHtml.includes('>Settings<'))
    assert.ok(tabsHtml.includes('>4<'))
    assert.ok(tabsHtml.includes('>2<'))

    const membersTabsHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(StaticRouter, { location: '/products/prod-1/members' },
            React.createElement(ProductNavTabsContent, {
                productId: 'prod-1',
                product,
                pathname: '/products/prod-1/members'
            })
        )
    )
    assert.match(
        membersTabsHtml,
        /id="product-nav-tab-members"[^>]*class="[^"]*is-active active[^"]*"|class="[^"]*is-active active[^"]*"[^>]*id="product-nav-tab-members"/
    )
    assert.ok(membersTabsHtml.includes('aria-current="page"'))

    const legacyMilestoneTabsHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(StaticRouter, { location: '/products/prod-1/milestones/ms-1/issues' },
            React.createElement(ProductNavTabsContent, {
                productId: 'prod-1',
                product,
                pathname: '/products/prod-1/milestones/ms-1/issues'
            })
        )
    )
    assert.match(
        legacyMilestoneTabsHtml,
        /id="product-nav-tab-issues"[^>]*class="[^"]*is-active active[^"]*"|class="[^"]*is-active active[^"]*"[^>]*id="product-nav-tab-issues"/
    )

    const newTabsHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(StaticRouter, { location: '/products/new/settings' },
            React.createElement(ProductNavTabsContent, {
                productId: 'new',
                pathname: '/products/new/settings'
            })
        )
    )
    assert.ok(newTabsHtml.includes('sig-tabs--underline'))
    assert.ok(newTabsHtml.includes('sig-tab--tone-accent-header'))
    assert.ok(newTabsHtml.includes('id="product-nav-tab-settings"'))
    assert.ok(newTabsHtml.includes('is-active active product-nav-tab'))
    assert.ok(newTabsHtml.includes('aria-current="page"'))
    assert.equal(newTabsHtml.includes('>Versions<'), false)

    const loadingHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(StaticRouter, { location: '/products' },
            React.createElement(ProfileMenu, { user: undefined })
        )
    )
    assert.ok(loadingHtml.includes('aria-label="Loading account"'))

    const appHeaderCss = resolveFrontendSrcFile('styles', 'layout', 'app-header.css')
    assert.equal(appHeaderCss.includes('rgba(175, 184, 193'), false)
    assert.match(
        appHeaderCss,
        /nav\.product-nav-tabs\s+\.product-nav-tab\s+\.product-nav-tab-count\s*\{[^}]*border:\s*1px solid var\(--header-ink-muted\);[^}]*background-color:\s*var\(--surface-card\);[^}]*color:\s*var\(--ink-label\);/s
    )
    assert.match(
        appHeaderCss,
        /nav\.product-nav-tabs\s+\.product-nav-tab:hover:not\(:disabled\):not\(\.is-disabled\):not\(\.is-active\):not\(\.active\)\s+\.product-nav-tab-count\s*\{[^}]*border-color:\s*var\(--header-ink\);[^}]*color:\s*var\(--header-ink\);/s
    )
    assert.match(
        appHeaderCss,
        /nav\.product-nav-tabs\s+\.product-nav-tab\.active\s+\.product-nav-tab-count,\s*\nnav\.product-nav-tabs\s+\.product-nav-tab\.is-active\s+\.product-nav-tab-count\s*\{[^}]*background-color:\s*var\(--header-ink\);[^}]*border-color:\s*var\(--header-ink\);[^}]*color:\s*var\(--ink-inverse\);/s
    )

    const navDrawerCss = resolveFrontendSrcFile('styles', 'layout', 'nav-drawer.css')
    assert.equal(navDrawerCss.includes('rgba(175, 184, 193'), false)
    assert.match(
        navDrawerCss,
        /\.app-nav-drawer-count\s*\{[^}]*border:\s*1px solid var\(--header-ink-muted\);[^}]*background-color:\s*var\(--surface-card\);[^}]*color:\s*var\(--ink-label\);/s
    )
    assert.match(
        navDrawerCss,
        /\.app-nav-drawer-item\.active\s+\.app-nav-drawer-count\s*\{[^}]*background-color:\s*var\(--header-ink\);[^}]*border-color:\s*var\(--header-ink\);[^}]*color:\s*var\(--ink-inverse\);/s
    )
})

test('AppNavDrawer marks only the current trail crumb active and keeps product visibility badge inside product section', () => {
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
    assert.equal(issuesDrawerHtml.includes('app-nav-drawer-trail'), false)
    assert.match(issuesDrawerHtml, /<a[^>]*class="app-nav-drawer-item active"[^>]*href="\/products\/prod-1\/issues"/)
    assert.equal(issuesDrawerHtml.includes('/products/prod-1/milestones'), false)
    assert.ok(issuesDrawerHtml.includes('<span class="badge public">public</span>'))

    const scopedIssuesDrawerHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(StaticRouter, { location: '/products/prod-1/issues?scope=ms-1' },
            React.createElement(AppNavDrawer, {
                open: true,
                onClose: () => {},
                crumbs: buildBreadcrumbs('/products/prod-1/issues', {
                    productName: 'ICED27 Bench: FPV Drone 150%',
                    productPublic: true,
                    milestoneLabel: 'Beta 1'
                }, '?scope=ms-1'),
                product,
                user
            })
        )
    )
    const trailMatch = scopedIssuesDrawerHtml.match(/<ul class="app-nav-drawer-list app-nav-drawer-trail">([\s\S]*?)<\/ul>/)
    assert.ok(trailMatch, 'Expected current location trail list in drawer')
    const trailHtml = trailMatch[1] || ''
    const activeLinks = trailHtml.match(/class="app-nav-drawer-item active"/g) || []
    assert.equal(activeLinks.length, 1, 'Only current trail crumb should carry .active')
    assert.equal((trailHtml.match(/aria-current="page"/g) || []).length, 1, 'Only current trail crumb should carry aria-current')
    assert.match(trailHtml, /<a[^>]*class="app-nav-drawer-item"[^>]*href="\/products\/prod-1\/versions"|<a[^>]*href="\/products\/prod-1\/versions"[^>]*class="app-nav-drawer-item"/)
    assert.match(trailHtml, /<a[^>]*class="app-nav-drawer-item"[^>]*href="\/products\/prod-1\/issues"|<a[^>]*href="\/products\/prod-1\/issues"[^>]*class="app-nav-drawer-item"/)
    assert.match(trailHtml, /<a[^>]*class="app-nav-drawer-item active"[^>]*href="\/products\/prod-1\/issues\?scope=ms-1"/)
    assert.ok(trailHtml.includes('<span class="app-nav-drawer-trail-label">ICED27 Bench: FPV Drone 150%</span>'))
    assert.equal(trailHtml.includes('badge public'), false)
    assert.equal(scopedIssuesDrawerHtml.includes('/products/prod-1/milestones'), false)
    assert.ok(scopedIssuesDrawerHtml.includes('<span class="badge public">public</span>'))

    const legacyMilestoneDrawerHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(StaticRouter, { location: '/products/prod-1/milestones/ms-1/issues' },
            React.createElement(AppNavDrawer, {
                open: true,
                onClose: () => {},
                crumbs: buildBreadcrumbs('/products/prod-1/milestones/ms-1/issues', {
                    productName: product.name,
                    productPublic: product.public,
                    milestoneLabel: 'Beta 1'
                }),
                product,
                user
            })
        )
    )
    assert.match(legacyMilestoneDrawerHtml, /<a[^>]*class="app-nav-drawer-item active"[^>]*href="\/products\/prod-1\/issues"/)

    const settingsDrawerHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(StaticRouter, { location: '/products/prod-1/versions/v1/settings' },
            React.createElement(AppNavDrawer, {
                open: true,
                onClose: () => {},
                crumbs: buildBreadcrumbs('/products/prod-1/versions/v1/settings', {
                    productName: product.name,
                    productPublic: product.public,
                    versionTag: 'v0.2.0'
                }),
                product,
                user
            })
        )
    )
    const settingsTrail = (settingsDrawerHtml.match(/<ul class="app-nav-drawer-list app-nav-drawer-trail">([\s\S]*?)<\/ul>/) || [])[1] || ''
    assert.equal((settingsTrail.match(/aria-current="page"/g) || []).length, 1)
    assert.ok(settingsTrail.includes('class="app-nav-drawer-item active is-current-static" aria-current="page"'))
    assert.ok(settingsTrail.includes('>Settings<'))

    const variantTabEditorPath = '/products/prod-1/versions/v1/editor'
    const variantTabHeaderHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(StaticRouter, { location: `${variantTabEditorPath}?tab=variants` },
            React.createElement(AppHeaderContent, {
                pathname: variantTabEditorPath,
                crumbs: buildBreadcrumbs(variantTabEditorPath, {
                    productName: product.name,
                    productPublic: product.public,
                    versionTag: 'v0.2.0'
                }),
                product,
                user
            })
        )
    )
    assert.equal(variantTabHeaderHtml.includes('has-product-tabs'), false)
    assert.ok(variantTabHeaderHtml.includes('href="/products/prod-1/versions"'))
    assert.ok(variantTabHeaderHtml.includes('>Quadcopter<'))
    assert.equal(variantTabHeaderHtml.includes('>Variants<'), false)
})

test('AppHeader renders high-contrast UserPictureWidget avatar without gray background or user.png', () => {
    const user = makeUser(true)
    const html = ReactDOMServer.renderToStaticMarkup(
        React.createElement(StaticRouter, { location: '/products' },
            React.createElement(AppHeaderContent, {
                pathname: '/products',
                crumbs: buildBreadcrumbs('/products'),
                user,
                renderAvatar: currentUser => React.createElement(UserPictureWidget, {
                    userId: currentUser.userId,
                    user: currentUser,
                    class: 'icon small round'
                })
            })
        )
    )

    assert.ok(html.includes('class="app-header-avatar"'))
    assert.ok(html.includes('user-avatar user-avatar-placeholder icon small round'))
    assert.ok(html.includes('aria-label="Alice Builder"'))
    assert.ok(html.includes('user-avatar-icon'))
    assert.equal(html.includes('background-color:gray'), false)
    assert.equal(html.includes('/src/images/user.png'), false)

    const appHeaderSrc = resolveFrontendSrcFile('scripts', 'components', 'layout', 'AppHeader.tsx')
    assert.ok(appHeaderSrc.includes('<UserPictureWidget userId={user.userId} user={user} class=\'icon small round\'/>'))
    assert.equal(appHeaderSrc.includes("background='gray'"), false)

    const appHeaderCss = resolveFrontendSrcFile('styles', 'layout', 'app-header.css')
    assert.ok(appHeaderCss.includes('.app-header-avatar > .user-avatar.icon'))
})

test('AppHeaderLegal integrates compact Legal trigger into gray topbar and drawer without bottom footer', () => {
    const html = ReactDOMServer.renderToStaticMarkup(React.createElement(AppHeaderLegal))
    assert.ok(html.includes('class="app-header-legal"'))
    assert.ok(html.includes('app-header-legal-trigger'))
    assert.ok(html.includes('class="app-header-legal-label">Legal</span>'))
    assert.ok(html.includes('title="Legal (© 2023–2026 FHOOE)"'))
    assert.ok(html.includes('aria-label="Legal and copyright information"'))
    assert.equal(html.includes('class="footer"'), false)

    const drawerHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(StaticRouter, { location: '/products' },
            React.createElement(AppNavDrawer, {
                open: true,
                onClose: () => {},
                crumbs: buildBreadcrumbs('/products'),
                user: null
            })
        )
    )
    assert.ok(drawerHtml.includes('app-nav-drawer-legal'))
    assert.ok(drawerHtml.includes('© 2023–2026 FHOOE'))
    assert.ok(drawerHtml.includes('https://caddrive.org/en/imprint/'))

    const css = resolveFrontendSrcFile('styles', 'layout', 'app-header.css')
    assert.match(css, /\.app-header-legal-trigger\s*\{[^}]*display:\s*inline-flex;[^}]*font-size:\s*var\(--font-size-xs\);/s)
    assert.match(css, /@media screen and \(max-width:\s*767px\)[\s\S]*\.app-header-legal-trigger\s*\{[^}]*display:\s*inline-flex;[^}]*width:\s*44px;[^}]*height:\s*44px;/s)
    assert.match(css, /@media screen and \(max-width:\s*767px\)[\s\S]*\.app-header-legal-label,\s*\.app-header-legal-chevron\s*\{\s*display:\s*none;\s*\}/s)
    assert.match(css, /@media screen and \(max-height:\s*500px\) and \(orientation:\s*landscape\)[\s\S]*\.app-header-legal-label,\s*\.app-header-legal-chevron\s*\{\s*display:\s*none;\s*\}/s)
})

test('AppHeaderContent center slot, leave-guard wiring, and 3-column/mobile/landscape CSS contracts', () => {
    const product = makeProduct()
    const user = makeUser(true)
    const editorPath = '/products/prod-1/versions/v1/editor'
    const crumbs = buildBreadcrumbs(editorPath, {
        productName: product.name,
        productPublic: product.public,
        versionTag: 'v0.2.0'
    })

    const defaultHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(StaticRouter, { location: editorPath },
            React.createElement(AppHeaderContent, {
                pathname: editorPath,
                crumbs,
                product,
                user
            })
        )
    )
    assert.equal(defaultHtml.includes('has-center-slot'), false)
    assert.equal(defaultHtml.includes('app-header-center'), false)

    const centerHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(StaticRouter, { location: editorPath },
            React.createElement(AppHeaderContent, {
                pathname: editorPath,
                crumbs,
                product,
                user,
                hasCenterSlot: true,
                centerContent: React.createElement('div', { className: 'editor-header-toolbar' }, 'Save Snapshot')
            })
        )
    )
    assert.ok(centerHtml.includes('<header class="app-header has-center-slot">'))
    assert.ok(centerHtml.includes('<div class="app-header-center"><div class="editor-header-toolbar">Save Snapshot</div></div>'))

    const portalTargetRef = React.createRef<HTMLDivElement>()
    const portalSlotHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(StaticRouter, { location: editorPath },
            React.createElement(AppHeaderContent, {
                pathname: editorPath,
                crumbs,
                product,
                user,
                hasCenterSlot: true,
                centerSlotRef: portalTargetRef,
                onBrandNavigate: () => {}
            })
        )
    )
    assert.ok(portalSlotHtml.includes('<header class="app-header has-center-slot">'))
    assert.ok(portalSlotHtml.includes('<div class="app-header-center"></div>'))
    assert.ok(portalSlotHtml.includes('app-header-brand'))
    assert.ok(portalSlotHtml.includes('aria-label="CADdrive Products"'))

    const appHeaderContentSrc = resolveFrontendSrcFile('scripts', 'components', 'layout', 'AppHeaderContent.tsx')
    assert.ok(appHeaderContentSrc.includes('onClick={onBrandNavigate ?? onNavigate}'))

    const appHeaderSrc = resolveFrontendSrcFile('scripts', 'components', 'layout', 'AppHeader.tsx')
    assert.ok(appHeaderSrc.includes('useOptionalHeaderWorkbench'))
    assert.ok(appHeaderSrc.includes('workbench.requestLeave'))
    assert.ok(appHeaderSrc.includes('hasCenterSlot={workbench?.hasCenterContent}'))
    assert.ok(appHeaderSrc.includes('centerSlotRef={workbench?.setCenterSlotEl}'))
    assert.ok(appHeaderSrc.includes('onBack={handleBack}'))
    assert.ok(appHeaderSrc.includes('onNavigate={handleNavigate}'))

    const navDrawerSrc = resolveFrontendSrcFile('scripts', 'components', 'layout', 'AppNavDrawer.tsx')
    assert.ok(navDrawerSrc.includes('handleLinkClick'))

    const css = resolveFrontendSrcFile('styles', 'layout', 'app-header.css')
    assert.match(css, /\.app-header:not\(\.has-center-slot\) \.app-header-center\s*\{\s*display:\s*none;\s*\}/)
    assert.match(css, /header\.app-header\.has-center-slot \.app-header-row\s*\{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s+auto\s+minmax\(0,\s*1fr\);/s)
    assert.match(css, /@media screen and \(max-width:\s*767px\)[\s\S]*header\.app-header\.has-center-slot \.app-header-row\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s+auto;[^}]*grid-template-areas:\s*"left right"\s*"center center";/s)
    assert.match(css, /@media screen and \(max-width:\s*767px\)[\s\S]*header\.app-header\.has-center-slot \.app-header-center \.app-toolbar-btn\s*\{[^}]*min-width:\s*44px;[^}]*min-height:\s*44px;/s)
    assert.match(css, /@media screen and \(max-height:\s*500px\) and \(orientation:\s*landscape\)[\s\S]*header\.app-header\.has-center-slot \.app-header-row\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s+auto\s+minmax\(0,\s*1fr\);[^}]*grid-template-areas:\s*none;/s)
    assert.match(css, /@media screen and \(max-width:\s*639px\) and \(max-height:\s*500px\) and \(orientation:\s*landscape\)[\s\S]*header\.app-header \.editor-save-btn \.app-toolbar-btn-label\s*\{\s*display:\s*none;\s*\}/s)
})

test('PrivacySettingsModal and plausible opt-out helper are SSR-safe and wired into Legal navigation', () => {
    assert.equal(isPlausibleOptedOut(), false)

    const modalHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(PrivacySettingsModal, {
            open: true,
            portal: false,
            onClose: () => {}
        })
    )
    assert.ok(modalHtml.includes('Privacy &amp; Analytics'))
    assert.ok(modalHtml.includes('Web analytics (Plausible)'))
    assert.ok(modalHtml.includes('localStorage.plausible_ignore'))
    assert.ok(modalHtml.includes('https://caddrive.org/en/privacy/'))

    const legalSrc = resolveFrontendSrcFile('scripts', 'components', 'layout', 'AppHeaderLegal.tsx')
    assert.ok(legalSrc.includes('Privacy settings'))
    assert.ok(legalSrc.includes('<PrivacySettingsModal'))

    const drawerHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(StaticRouter, { location: '/products' },
            React.createElement(AppNavDrawer, {
                open: true,
                onClose: () => {},
                crumbs: buildBreadcrumbs('/products'),
                user: null
            })
        )
    )
    assert.ok(drawerHtml.includes('Privacy settings'))
})
