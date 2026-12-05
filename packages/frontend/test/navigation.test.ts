import assert from 'node:assert/strict'
import test from 'node:test'

import {
    buildRootInitHistoryPlan,
    extractEmulatorSearch,
    mergeEmulatorSearch,
    resolveNavigationTarget
} from '../src/scripts/hooks/navigation'

test('extractEmulatorSearch and mergeEmulatorSearch preserve useEmulators flag without leaking unrelated params', () => {
    assert.equal(extractEmulatorSearch(''), '')
    assert.equal(extractEmulatorSearch('?state=closed'), '')
    assert.equal(extractEmulatorSearch('?state=closed&useEmulators=0'), '?useEmulators=0')
    assert.equal(extractEmulatorSearch('?useEmulators=false'), '?useEmulators=false')

    assert.equal(mergeEmulatorSearch('', '?useEmulators=0'), '?useEmulators=0')
    assert.equal(mergeEmulatorSearch('?state=closed', '?useEmulators=0&public=false'), '?state=closed&useEmulators=0')
    assert.equal(mergeEmulatorSearch('?useEmulators=1', '?useEmulators=0'), '?useEmulators=1')
    assert.equal(mergeEmulatorSearch('?state=closed', '?public=false'), '?state=closed')
    assert.equal(mergeEmulatorSearch('', ''), '')

    assert.equal(
        resolveNavigationTarget(
            { pathname: '/products/p1/issues', search: '?state=open', hash: '#list' },
            '?useEmulators=0&ignored=1'
        ),
        '/products/p1/issues?state=open&useEmulators=0#list'
    )
    assert.equal(
        resolveNavigationTarget(
            { pathname: '/products/p1/versions', search: '', hash: '' },
            '?useEmulators=0'
        ),
        '/products/p1/versions?useEmulators=0'
    )
})

test('buildRootInitHistoryPlan preserves search, hash, and useEmulators across auth, user, product, modal, and fallback routes', () => {
    assert.deepEqual(
        buildRootInitHistoryPlan({ pathname: '/auth/email', search: '?useEmulators=0', hash: '#otp' }),
        [
            { method: 'replace', target: '/products?useEmulators=0' },
            { method: 'push', target: '/auth/email?useEmulators=0#otp' }
        ]
    )

    assert.deepEqual(
        buildRootInitHistoryPlan({ pathname: '/auth', search: '?useEmulators=0', hash: '' }),
        [
            { method: 'replace', target: '/products?useEmulators=0' },
            { method: 'push', target: '/auth?useEmulators=0' }
        ]
    )

    assert.deepEqual(
        buildRootInitHistoryPlan({ pathname: '/users', search: '?useEmulators=0', hash: '' }),
        [
            { method: 'replace', target: '/products?useEmulators=0' },
            { method: 'push', target: '/users?useEmulators=0' }
        ]
    )

    assert.deepEqual(
        buildRootInitHistoryPlan({ pathname: '/users/u1', search: '?useEmulators=0', hash: '#bio' }),
        [
            { method: 'replace', target: '/products?useEmulators=0' },
            { method: 'push', target: '/users/u1?useEmulators=0#bio' }
        ]
    )

    assert.deepEqual(
        buildRootInitHistoryPlan({ pathname: '/users/u1/profile', search: '?useEmulators=0', hash: '' }),
        [
            { method: 'replace', target: '/products?useEmulators=0' },
            { method: 'push', target: '/users/u1/profile?useEmulators=0' }
        ]
    )

    assert.deepEqual(
        buildRootInitHistoryPlan({ pathname: '/users/u1/settings', search: '?useEmulators=0', hash: '' }),
        [
            { method: 'replace', target: '/products?useEmulators=0' },
            {
                method: 'push',
                target: {
                    pathname: '/users/u1/settings',
                    search: '?useEmulators=0',
                    hash: '',
                    state: {
                        background: {
                            pathname: '/products',
                            search: '?useEmulators=0',
                            hash: ''
                        }
                    }
                }
            }
        ]
    )

    assert.deepEqual(
        buildRootInitHistoryPlan({ pathname: '/products/p1/settings', search: '?useEmulators=0', hash: '' }),
        [
            { method: 'replace', target: '/products?useEmulators=0' },
            { method: 'push', target: '/products/p1/versions?useEmulators=0' },
            {
                method: 'push',
                target: {
                    pathname: '/products/p1/settings',
                    search: '?useEmulators=0',
                    hash: '',
                    state: {
                        background: {
                            pathname: '/products/p1/versions',
                            search: '?useEmulators=0',
                            hash: ''
                        }
                    }
                }
            }
        ]
    )

    assert.deepEqual(
        buildRootInitHistoryPlan({ pathname: '/products/p1/issues', search: '?state=closed&useEmulators=0', hash: '#top' }),
        [
            { method: 'replace', target: '/products?useEmulators=0' },
            { method: 'push', target: '/products/p1/issues?state=closed&useEmulators=0#top' }
        ]
    )

    assert.deepEqual(
        buildRootInitHistoryPlan({ pathname: '/products/p1/milestones/ms1/settings', search: '?useEmulators=0', hash: '' }),
        [
            { method: 'replace', target: '/products?useEmulators=0' },
            { method: 'push', target: '/products/p1/issues?useEmulators=0' },
            { method: 'push', target: '/products/p1/issues?scope=ms1&useEmulators=0' },
            {
                method: 'push',
                target: {
                    pathname: '/products/p1/milestones/ms1/settings',
                    search: '?useEmulators=0',
                    hash: '',
                    state: {
                        background: {
                            pathname: '/products/p1/issues',
                            search: '?scope=ms1&useEmulators=0',
                            hash: ''
                        }
                    }
                }
            }
        ]
    )

    assert.deepEqual(
        buildRootInitHistoryPlan({ pathname: '/products/p1/milestones/ms1/issues/i1/settings', search: '?useEmulators=0', hash: '' }),
        [
            { method: 'replace', target: '/products?useEmulators=0' },
            { method: 'push', target: '/products/p1/issues?scope=ms1&useEmulators=0' },
            { method: 'push', target: '/products/p1/issues/i1/comments?scope=ms1&useEmulators=0' },
            {
                method: 'push',
                target: {
                    pathname: '/products/p1/milestones/ms1/issues/i1/settings',
                    search: '?useEmulators=0',
                    hash: '',
                    state: {
                        background: {
                            pathname: '/products/p1/issues/i1/comments',
                            search: '?scope=ms1&useEmulators=0',
                            hash: ''
                        }
                    }
                }
            }
        ]
    )

    assert.deepEqual(
        buildRootInitHistoryPlan({ pathname: '/', search: '?public=false&useEmulators=0', hash: '#all' }),
        [
            { method: 'replace', target: '/products?public=false&useEmulators=0#all' }
        ]
    )

    assert.deepEqual(
        buildRootInitHistoryPlan({ pathname: '/unknown/path', search: '?foo=1&useEmulators=0', hash: '#x' }),
        [
            { method: 'replace', target: '/products?useEmulators=0' }
        ]
    )
})
