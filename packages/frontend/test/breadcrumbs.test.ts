import assert from 'node:assert/strict'
import test from 'node:test'

import { buildBreadcrumbs, getBackTarget } from '../src/scripts/functions/breadcrumbs'
import { isAuthOrLegalRoute, isFullscreenRoute, matchProductId } from '../src/scripts/functions/routes'

test('routes helpers match fullscreen, auth/legal, and product routes accurately', () => {
    assert.equal(isFullscreenRoute('/products/p1/versions/v1/editor'), true)
    assert.equal(isFullscreenRoute('/products/p1/versions/v1+v2/compare'), true)
    assert.equal(isFullscreenRoute('/products/p1/versions/v1+v2/merge/'), true)
    assert.equal(isFullscreenRoute('/products/p1/versions/v1/variants'), false)
    assert.equal(isFullscreenRoute('/products/p1/versions'), false)
    assert.equal(isFullscreenRoute(''), false)
    assert.equal(isFullscreenRoute(undefined), false)

    assert.equal(isAuthOrLegalRoute('/auth/email'), true)
    assert.equal(isAuthOrLegalRoute('/auth'), true)
    assert.equal(isAuthOrLegalRoute('/legal/privacy'), true)
    assert.equal(isAuthOrLegalRoute('/products'), false)

    assert.equal(matchProductId('/products/p1/versions'), 'p1')
    assert.equal(matchProductId('/products/new/settings'), 'new')
    assert.equal(matchProductId('/products'), undefined)
    assert.equal(matchProductId('/users/u1/settings'), undefined)
})

test('buildBreadcrumbs & getBackTarget cover home, product tabs, deep entities, users, auth, legal, and unknown', () => {
    const home = buildBreadcrumbs('/products')
    assert.equal(home.length, 1)
    assert.equal(home[0]?.label, 'Products')
    assert.equal(home[0]?.mobilePrimary, true)
    assert.equal(getBackTarget(home), undefined)

    const newProd = buildBreadcrumbs('/products/new/settings')
    assert.deepEqual(newProd.map(c => c.label), ['Products', 'New product'])
    assert.equal(getBackTarget(newProd), '/products')

    const versionsTab = buildBreadcrumbs('/products/p1/versions', { productName: 'Quadcopter', productPublic: true })
    assert.deepEqual(versionsTab.map(c => c.label), ['Products', 'Quadcopter', 'Versions'])
    assert.equal(versionsTab[1]?.badge, 'public')
    assert.equal(versionsTab[1]?.mobilePrimary, true)
    assert.equal(getBackTarget(versionsTab), '/products')

    const issuesTab = buildBreadcrumbs('/products/p1/issues', { productName: 'Quadcopter', productPublic: false })
    assert.deepEqual(issuesTab.map(c => c.label), ['Products', 'Quadcopter', 'Issues'])
    assert.equal(issuesTab[1]?.badge, 'private')
    assert.equal(issuesTab[1]?.mobilePrimary, true)
    assert.equal(getBackTarget(issuesTab), '/products')

    const issueComments = buildBreadcrumbs('/products/p1/issues/i1/comments', {
        productName: 'Quadcopter',
        issueNumber: 12,
        issueLabel: 'Fix wing'
    })
    assert.deepEqual(issueComments.map(c => c.label), ['Products', 'Quadcopter', 'Issues', '#12 Fix wing'])
    assert.equal(issueComments[3]?.mobilePrimary, true)
    assert.equal(getBackTarget(issueComments), '/products/p1/issues')

    const issueSettings = buildBreadcrumbs('/products/p1/issues/i1/settings', {
        productName: 'Quadcopter',
        issueNumber: 12,
        issueLabel: 'Fix wing'
    })
    assert.deepEqual(issueSettings.map(c => c.label), ['Products', 'Quadcopter', 'Issues', '#12 Fix wing', 'Settings'])
    assert.equal(issueSettings[4]?.mobilePrimary, true)
    assert.equal(getBackTarget(issueSettings), '/products/p1/issues/i1/comments')

    const milestoneIssue = buildBreadcrumbs('/products/p1/milestones/m1/issues/i2/comments', {
        productName: 'Quadcopter',
        milestoneLabel: 'Beta 1',
        issueNumber: 4,
        issueLabel: 'Add motor'
    })
    assert.deepEqual(milestoneIssue.map(c => c.label), ['Products', 'Quadcopter', 'Milestones', 'Beta 1', '#4 Add motor'])
    assert.equal(getBackTarget(milestoneIssue), '/products/p1/milestones/m1/issues')

    const variants = buildBreadcrumbs('/products/p1/versions/v1/variants', {
        productName: 'Quadcopter',
        versionTag: 'v0.2.0'
    })
    assert.deepEqual(variants.map(c => c.label), ['Products', 'Quadcopter', 'Versions', 'v0.2.0', 'Variants'])
    assert.equal(variants[4]?.mobilePrimary, true)
    assert.equal(getBackTarget(variants), '/products/p1/versions/v1/settings')

    const userSettings = buildBreadcrumbs('/users/u1/settings', { userName: 'Alice' })
    assert.deepEqual(userSettings.map(c => c.label), ['Products', 'Users', 'Alice'])
    assert.equal(getBackTarget(userSettings), '/users')

    const auth = buildBreadcrumbs('/auth/email')
    assert.deepEqual(auth.map(c => c.label), ['Sign in'])
    assert.equal(getBackTarget(auth), undefined)

    const legal = buildBreadcrumbs('/legal/privacy')
    assert.deepEqual(legal.map(c => c.label), ['Privacy'])
    assert.equal(getBackTarget(legal), undefined)

    const unknown = buildBreadcrumbs('/something/unknown')
    assert.deepEqual(unknown.map(c => c.label), ['Products', 'Not found'])
})
