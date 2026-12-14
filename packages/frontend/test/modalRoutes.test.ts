import assert from 'node:assert/strict'
import test from 'node:test'

import {
    buildModalLinkState,
    getModalBackgroundPath,
    isModalRoute,
    parseRouteTarget,
    resolveModalBackground
} from '../src/scripts/functions/routes'

test('isModalRoute recognizes all settings modal paths and ignores regular pages', () => {
    const modalPaths = [
        '/products/new/settings',
        '/products/p1/settings',
        '/products/p1/members/new/settings',
        '/products/p1/members/m1/settings',
        '/products/p1/milestones/new/settings',
        '/products/p1/milestones/ms1/settings',
        '/products/p1/milestones/ms1/issues/new/settings',
        '/products/p1/milestones/ms1/issues/i1/settings',
        '/products/p1/issues/new/settings',
        '/products/p1/issues/i1/settings',
        '/products/p1/versions/new/settings',
        '/products/p1/versions/v1/settings',
        '/users/u1/settings',
        '/auth',
        '/auth/email',
        '/auth/code'
    ]

    for (const route of modalPaths) {
        assert.equal(isModalRoute(route), true, `Expected ${route} to be a modal route`)
    }

    const pagePaths = [
        '/products',
        '/products/p1/versions',
        '/products/p1/issues',
        '/products/p1/issues/i1/comments',
        '/products/p1/milestones',
        '/products/p1/milestones/ms1/issues',
        '/products/p1/milestones/ms1/issues/i1/comments',
        '/products/p1/members',
        '/products/p1/versions/v1/editor',
        '/products/p1/versions/v1+v2/compare',
        '/products/p1/versions/v1+v2/merge',
        '/products/p1/versions/v1/variants',
        '/users',
        '/legal/privacy'
    ]

    for (const route of pagePaths) {
        assert.equal(isModalRoute(route), false, `Expected ${route} not to be a modal route`)
    }
})

test('getModalBackgroundPath resolves canonical parent background routes', () => {
    assert.equal(getModalBackgroundPath('/products/new/settings'), '/products')
    assert.equal(getModalBackgroundPath('/auth'), '/products')
    assert.equal(getModalBackgroundPath('/auth/email'), '/products')
    assert.equal(getModalBackgroundPath('/products/p1/settings'), '/products/p1/versions')
    assert.equal(getModalBackgroundPath('/products/p1/members/new/settings'), '/products/p1/members')
    assert.equal(getModalBackgroundPath('/products/p1/members/m1/settings'), '/products/p1/members')
    assert.equal(getModalBackgroundPath('/products/p1/milestones/new/settings'), '/products/p1/issues?stage=roadmap')
    assert.equal(getModalBackgroundPath('/products/p1/milestones/ms1/settings'), '/products/p1/issues?scope=ms1')
    assert.equal(getModalBackgroundPath('/products/p1/milestones/ms1/issues/new/settings'), '/products/p1/issues?scope=ms1')
    assert.equal(
        getModalBackgroundPath('/products/p1/milestones/ms1/issues/i1/settings'),
        '/products/p1/issues/i1/comments?scope=ms1'
    )
    assert.equal(getModalBackgroundPath('/products/p1/issues/new/settings'), '/products/p1/issues')
    assert.equal(getModalBackgroundPath('/products/p1/issues/i1/settings'), '/products/p1/issues/i1/comments')
    assert.equal(getModalBackgroundPath('/products/p1/versions/new/settings'), '/products/p1/versions')
    assert.equal(getModalBackgroundPath('/products/p1/versions/v1/settings'), '/products/p1/versions')
    assert.equal(getModalBackgroundPath('/users/u1/settings'), '/products')
})

test('buildModalLinkState and resolveModalBackground guard against nested modal backgrounds', () => {
    const fromList = buildModalLinkState({
        pathname: '/products/p1/issues',
        search: '?open=true',
        hash: '#top'
    })
    assert.deepEqual(fromList.background, {
        pathname: '/products/p1/issues',
        search: '?open=true',
        hash: '#top'
    })

    const fromOpenModalWithBg = buildModalLinkState({
        pathname: '/products/p1/issues/new/settings',
        state: {
            background: {
                pathname: '/products/p1/issues',
                search: '?open=true',
                hash: ''
            }
        }
    })
    assert.deepEqual(fromOpenModalWithBg.background, {
        pathname: '/products/p1/issues',
        search: '?open=true',
        hash: ''
    })

    const fromOpenModalWithoutBg = resolveModalBackground({
        pathname: '/products/p1/settings',
        state: {
            background: {
                pathname: '/users/u1/settings'
            }
        }
    })
    assert.deepEqual(fromOpenModalWithoutBg, {
        pathname: '/products/p1/versions',
        search: '',
        hash: ''
    })

    assert.deepEqual(resolveModalBackground({ pathname: '/products/p1/milestones/ms1/settings' }), {
        pathname: '/products/p1/issues',
        search: '?scope=ms1',
        hash: ''
    })
    assert.deepEqual(resolveModalBackground({ pathname: '/products/p1/milestones/new/settings' }), {
        pathname: '/products/p1/issues',
        search: '?stage=roadmap',
        hash: ''
    })

    assert.deepEqual(parseRouteTarget('/products/new/settings?public=true#draft'), {
        pathname: '/products/new/settings',
        search: '?public=true',
        hash: '#draft'
    })

    assert.deepEqual(parseRouteTarget('/products/p1/versions/v1/editor?tab=variants&preset=ct_ultralight&view=150-ghost'), {
        pathname: '/products/p1/versions/v1/editor',
        search: '?tab=variants&preset=ct_ultralight&view=150-ghost',
        hash: ''
    })
})
