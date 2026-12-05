import assert from 'node:assert/strict'
import test from 'node:test'

import { buildBreadcrumbs, getBackTarget } from '../src/scripts/functions/breadcrumbs'
import { isAuthOrLegalRoute, isFullscreenRoute, isProductsHome, matchProductId } from '../src/scripts/functions/routes'

test('routes helpers match home, fullscreen, auth/legal, and product routes accurately', () => {
    assert.equal(isProductsHome('/'), true)
    assert.equal(isProductsHome('/products'), true)
    assert.equal(isProductsHome('/products/'), true)
    assert.equal(isProductsHome('/products/p1/versions'), false)
    assert.equal(isProductsHome('/auth/email'), false)
    assert.equal(isProductsHome(''), false)
    assert.equal(isProductsHome(undefined), false)

    assert.equal(isFullscreenRoute('/products/p1/versions/v1/editor'), true)
    assert.equal(isFullscreenRoute('/products/p1/versions/v1+v2/compare'), true)
    assert.equal(isFullscreenRoute('/products/p1/versions/v1+v2/merge/'), true)
    assert.equal(isFullscreenRoute('/products/p1/versions/v1/variants'), false) // Legacy /variants redirects to /editor?tab=variants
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

test('buildBreadcrumbs & getBackTarget cover home, product detail, fullscreen editors, tabs, deep entities, users, auth, legal, and unknown', () => {
    const home = buildBreadcrumbs('/products')
    assert.equal(home.length, 1)
    assert.equal(home[0]?.label, 'Products')
    assert.equal(home[0]?.mobilePrimary, true)
    assert.equal(getBackTarget(home), undefined)
    assert.equal(getBackTarget(buildBreadcrumbs('/')), undefined)

    const newProd = buildBreadcrumbs('/products/new/settings')
    assert.deepEqual(newProd.map(c => c.label), ['New product'])
    assert.equal(getBackTarget(newProd), '/products')

    // Product detail (/products/:id and /products/:id/versions): product name only, no public/private or Versions badge
    const productRoot = buildBreadcrumbs('/products/p1', { productName: 'Quadcopter', productPublic: true })
    assert.deepEqual(productRoot.map(c => c.label), ['Quadcopter'])
    assert.equal(productRoot[0]?.badge, undefined)
    assert.equal(productRoot[0]?.mobilePrimary, true)
    assert.equal(getBackTarget(productRoot), '/products')

    const versionsTab = buildBreadcrumbs('/products/p1/versions', { productName: 'Quadcopter', productPublic: true })
    assert.deepEqual(versionsTab.map(c => c.label), ['Quadcopter'])
    assert.equal(versionsTab[0]?.badge, undefined)
    assert.equal(versionsTab[0]?.mobilePrimary, true)
    assert.equal(getBackTarget(versionsTab), '/products')

    // Fullscreen editors: product name only, no public/private or Versions/Editor/Compare/Merge badge, back to versions
    for (const editorPath of [
        '/products/p1/versions/v1/editor',
        '/products/p1/versions/v1+v2/compare',
        '/products/p1/versions/v1+v2/merge'
    ]) {
        const crumbs = buildBreadcrumbs(editorPath, {
            productName: 'Quadcopter',
            productPublic: true,
            versionTag: 'v0.2.0'
        })
        assert.deepEqual(crumbs.map(c => c.label), ['Quadcopter'])
        assert.equal(crumbs[0]?.badge, undefined)
        assert.equal(crumbs[0]?.mobilePrimary, true)
        assert.equal(getBackTarget(crumbs), '/products/p1/versions')
    }

    // Top-level product tabs (Issues, Milestones alias, Members): product name only, no Issues/Members/public badge (analogous to Versions)
    const issuesTab = buildBreadcrumbs('/products/p1/issues', { productName: 'Quadcopter', productPublic: false })
    assert.deepEqual(issuesTab.map(c => c.label), ['Quadcopter'])
    assert.equal(issuesTab[0]?.badge, undefined)
    assert.equal(issuesTab[0]?.mobilePrimary, true)
    assert.equal(getBackTarget(issuesTab), '/products')

    const milestonesTab = buildBreadcrumbs('/products/p1/milestones', { productName: 'Quadcopter', productPublic: true })
    assert.deepEqual(milestonesTab.map(c => c.label), ['Quadcopter'])
    assert.equal(milestonesTab[0]?.badge, undefined)
    assert.equal(milestonesTab[0]?.mobilePrimary, true)
    assert.equal(getBackTarget(milestonesTab), '/products')

    const scopedMilestoneTab = buildBreadcrumbs(
        '/products/p1/issues',
        { productName: 'Quadcopter', milestoneLabel: 'Beta 1' },
        '?scope=m1'
    )
    assert.deepEqual(scopedMilestoneTab.map(c => c.label), ['Quadcopter', 'Issues', 'Beta 1'])
    assert.equal(scopedMilestoneTab[2]?.mobilePrimary, true)
    assert.equal(scopedMilestoneTab[2]?.to, '/products/p1/issues?scope=m1')
    assert.equal(getBackTarget(scopedMilestoneTab), '/products/p1/issues')

    const scopedBacklogTab = buildBreadcrumbs('/products/p1/issues', { productName: 'Quadcopter' }, '?scope=unscheduled')
    assert.deepEqual(scopedBacklogTab.map(c => c.label), ['Quadcopter', 'Issues', 'Backlog'])
    assert.equal(scopedBacklogTab[2]?.to, '/products/p1/issues?scope=unscheduled')
    assert.equal(getBackTarget(scopedBacklogTab), '/products/p1/issues')

    const scopedAllTab = buildBreadcrumbs('/products/p1/issues', { productName: 'Quadcopter' }, '?scope=all')
    assert.deepEqual(scopedAllTab.map(c => c.label), ['Quadcopter'])
    assert.equal(getBackTarget(scopedAllTab), '/products')

    const membersTab = buildBreadcrumbs('/products/p1/members', { productName: 'Quadcopter' })
    assert.deepEqual(membersTab.map(c => c.label), ['Quadcopter'])
    assert.equal(membersTab[0]?.badge, undefined)
    assert.equal(membersTab[0]?.mobilePrimary, true)
    assert.equal(getBackTarget(membersTab), '/products')

    const issueComments = buildBreadcrumbs('/products/p1/issues/i1/comments', {
        productName: 'Quadcopter',
        issueNumber: 12,
        issueLabel: 'Fix wing'
    })
    assert.deepEqual(issueComments.map(c => c.label), ['Quadcopter', 'Issues', '#12 Fix wing'])
    assert.equal(issueComments[2]?.mobilePrimary, true)
    assert.equal(getBackTarget(issueComments), '/products/p1/issues')

    const issueSettings = buildBreadcrumbs('/products/p1/issues/i1/settings', {
        productName: 'Quadcopter',
        issueNumber: 12,
        issueLabel: 'Fix wing'
    })
    assert.deepEqual(issueSettings.map(c => c.label), ['Quadcopter', 'Issues', '#12 Fix wing', 'Settings'])
    assert.equal(issueSettings[3]?.mobilePrimary, true)
    assert.equal(getBackTarget(issueSettings), '/products/p1/issues/i1/comments')

    const scopedIssueComments = buildBreadcrumbs('/products/p1/issues/i1/comments', {
        productName: 'Quadcopter',
        milestoneLabel: 'Beta 1',
        issueNumber: 12,
        issueLabel: 'Fix wing'
    }, '?scope=m1')
    assert.deepEqual(scopedIssueComments.map(c => c.label), ['Quadcopter', 'Issues', 'Beta 1', '#12 Fix wing'])
    assert.equal(scopedIssueComments[3]?.mobilePrimary, true)
    assert.equal(getBackTarget(scopedIssueComments), '/products/p1/issues?scope=m1')

    const backlogIssueComments = buildBreadcrumbs('/products/p1/issues/i1/comments', {
        productName: 'Quadcopter',
        issueNumber: 12,
        issueLabel: 'Fix wing'
    }, '?scope=unscheduled')
    assert.deepEqual(backlogIssueComments.map(c => c.label), ['Quadcopter', 'Issues', 'Backlog', '#12 Fix wing'])
    assert.equal(getBackTarget(backlogIssueComments), '/products/p1/issues?scope=unscheduled')

    const milestoneIssue = buildBreadcrumbs('/products/p1/milestones/m1/issues/i2/comments', {
        productName: 'Quadcopter',
        milestoneLabel: 'Beta 1',
        issueNumber: 4,
        issueLabel: 'Add motor'
    })
    assert.deepEqual(milestoneIssue.map(c => c.label), ['Quadcopter', 'Issues', 'Beta 1', '#4 Add motor'])
    assert.equal(getBackTarget(milestoneIssue), '/products/p1/issues?scope=m1')

    const legacyVariants = buildBreadcrumbs('/products/p1/versions/v1/variants', {
        productName: 'Quadcopter',
        versionTag: 'v0.2.0'
    })
    assert.deepEqual(legacyVariants.map(c => c.label), ['Quadcopter', 'Versions', 'v0.2.0'])
    assert.equal(getBackTarget(legacyVariants), '/products/p1/versions')

    const versionSettings = buildBreadcrumbs('/products/p1/versions/v1/settings', {
        productName: 'Quadcopter',
        versionTag: 'v0.2.0'
    })
    assert.deepEqual(versionSettings.map(c => c.label), ['Quadcopter', 'Versions', 'v0.2.0', 'Settings'])
    assert.equal(versionSettings[3]?.mobilePrimary, true)
    assert.equal(getBackTarget(versionSettings), '/products/p1/versions')

    const variantsTargetEditor = buildBreadcrumbs('/products/p1/versions/v1/editor', {
        productName: 'Quadcopter',
        versionTag: 'v0.2.0'
    })
    assert.deepEqual(variantsTargetEditor.map(c => c.label), ['Quadcopter'])
    assert.equal(getBackTarget(variantsTargetEditor), '/products/p1/versions')

    const users = buildBreadcrumbs('/users')
    assert.deepEqual(users.map(c => c.label), ['Users'])
    assert.equal(getBackTarget(users), '/products')

    const userSettings = buildBreadcrumbs('/users/u1/settings', { userName: 'Alice' })
    assert.deepEqual(userSettings.map(c => c.label), ['Users', 'Alice'])
    assert.equal(getBackTarget(userSettings), '/users')

    const auth = buildBreadcrumbs('/auth/email')
    assert.deepEqual(auth.map(c => c.label), ['Sign in'])
    assert.equal(getBackTarget(auth), undefined)

    const legal = buildBreadcrumbs('/legal/privacy')
    assert.deepEqual(legal.map(c => c.label), ['Privacy'])
    assert.equal(getBackTarget(legal), undefined)

    const unknown = buildBreadcrumbs('/something/unknown')
    assert.deepEqual(unknown.map(c => c.label), ['Not found'])
    assert.equal(getBackTarget(unknown), '/products')
})
