import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as path from 'node:path'
import test from 'node:test'

import * as React from 'react'
import * as ReactDOMServer from 'react-dom/server'
import { StaticRouter } from 'react-router-dom'

import { CacheAPI } from 'productboard-client'
import { MemberRead, UserRead } from 'productboard-common'

import { createImagePreviewUrl, revokeImagePreviewUrl } from '../src/scripts/components/forms/UserForm'
import { MembersLink } from '../src/scripts/components/links/MembersLink'
import { UserLink } from '../src/scripts/components/links/UserLink'
import { UsersLink } from '../src/scripts/components/links/UsersLink'
import { ProductUserName } from '../src/scripts/components/values/ProductUserName'
import { ProductUserPicture } from '../src/scripts/components/values/ProductUserPicture'
import { buildAvatarClassName, pickFreshestUser, UserPictureWidget } from '../src/scripts/components/widgets/UserPicture'
import { UserContext } from '../src/scripts/contexts/User'
import { createAuthorizedObjectUrl, revokeAuthorizedObjectUrl } from '../src/scripts/hooks/useAuthorizedFileUrl'

function resolveFrontendRoot(): string {
    const candidates = [
        path.resolve(__dirname, '..', '..', '..'),
        path.resolve(__dirname, '..'),
        process.cwd()
    ]
    for (const candidate of candidates) {
        if (fs.existsSync(path.join(candidate, 'src', 'scripts', 'components', 'widgets', 'UserPicture.tsx'))) {
            return candidate
        }
    }
    throw new Error(`Could not locate packages/frontend root from ${__dirname}`)
}

function makeUser(overrides: Partial<UserRead> = {}): UserRead {
    return {
        userId: 'user-1',
        created: 1000,
        updated: 2000,
        deleted: 0,
        email: 'alice@example.com',
        name: 'Alice Builder',
        pictureId: 'pic-1',
        emailNotification: true,
        consent: true,
        ...overrides
    }
}

function makeMember(overrides: Partial<MemberRead> = {}): MemberRead {
    return {
        productId: 'prod-1',
        memberId: 'mem-1',
        userId: 'user-1',
        role: 'engineer',
        created: 1000,
        updated: 2000,
        deleted: 0,
        ...overrides
    }
}

function withUserContext(user: UserRead | null | undefined, element: React.ReactElement): React.ReactElement {
    return React.createElement(UserContext.Provider, {
        value: {
            contextUser: user as UserRead,
            setContextUser: () => {}
        }
    }, element)
}

test('pickFreshestUser & buildAvatarClassName select highest updated timestamp and deduplicate classes', () => {
    const older = makeUser({ updated: 1000, name: 'Old Alice', pictureId: 'pic-old' })
    const newer = makeUser({ updated: 5000, name: 'New Alice', pictureId: 'pic-new' })

    assert.equal(pickFreshestUser(undefined, older, null, newer)?.name, 'New Alice')
    assert.equal(pickFreshestUser(newer, older)?.pictureId, 'pic-new')
    assert.equal(pickFreshestUser(undefined, null), undefined)

    assert.equal(
        buildAvatarClassName('user-avatar', 'icon small round', undefined, false, 'icon round'),
        'user-avatar icon small round'
    )
})

test('UserPictureWidget renders real image on previewUrl, high-contrast UserIcon placeholder, deleted state, and freshest context sync', () => {
    const user = makeUser()

    // Works without UserContext.Provider (entity hook safety) and uses UserIcon placeholder
    const placeholderHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(UserPictureWidget, {
            userId: user.userId,
            user,
            class: 'icon medium round'
        })
    )
    assert.ok(placeholderHtml.includes('role="img"'))
    assert.ok(placeholderHtml.includes('aria-label="Alice Builder"'))
    assert.ok(placeholderHtml.includes('user-avatar user-avatar-placeholder icon medium round'))
    assert.ok(placeholderHtml.includes('user-avatar-icon'))
    assert.equal(placeholderHtml.includes('/src/images/user.png'), false)
    assert.equal(placeholderHtml.includes('/src/images/pixel.png'), false)

    // Preview URL renders direct <img> without opaque UserIcon foreground cover
    const previewHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(UserPictureWidget, {
            userId: user.userId,
            user,
            previewUrl: 'blob:preview-avatar',
            class: 'icon large round'
        })
    )
    assert.ok(previewHtml.includes('<img src="blob:preview-avatar"'))
    assert.ok(previewHtml.includes('alt="Alice Builder"'))
    assert.ok(previewHtml.includes('user-avatar is-image icon large round'))

    // Deleted user never exposes photo and shows deleted indicator
    const deletedUser = makeUser({ deleted: 9999 })
    const deletedHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(UserPictureWidget, {
            userId: deletedUser.userId,
            user: deletedUser,
            previewUrl: 'blob:should-not-show',
            class: 'icon small round'
        })
    )
    assert.equal(deletedHtml.includes('<img'), false)
    assert.ok(deletedHtml.includes('is-deleted'))
    assert.ok(deletedHtml.includes('user-avatar-overlay is-deleted'))

    // Missing user shows unloaded state
    const unloadedHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(UserPictureWidget, { userId: 'missing-user', class: 'icon small round' })
    )
    assert.ok(unloadedHtml.includes('is-unloaded'))
    assert.ok(unloadedHtml.includes('Loading user information...'))

    // Fresher UserContext overrides stale props.user
    const stalePropUser = makeUser({ updated: 1000, name: 'Stale Name' })
    const freshContextUser = makeUser({ updated: 9000, name: 'Fresh Context Name' })
    const freshHtml = ReactDOMServer.renderToStaticMarkup(
        withUserContext(
            freshContextUser,
            React.createElement(UserPictureWidget, {
                userId: stalePropUser.userId,
                user: stalePropUser,
                class: 'icon small round'
            })
        )
    )
    assert.ok(freshHtml.includes('aria-label="Fresh Context Name"'))
})

test('ProductUserPicture renders unassigned, loading, active member, non-member diagonal overlay, and deleted states', () => {
    const unassignedHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ProductUserPicture, { userId: '', productId: 'prod-1', class: 'icon small round' })
    )
    assert.ok(unassignedHtml.includes('is-unassigned'))
    assert.ok(unassignedHtml.includes('aria-label="Unassigned user"'))
    assert.ok(unassignedHtml.includes('user-avatar-icon'))

    const loadingHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ProductUserPicture, { userId: 'user-1', productId: 'prod-1', class: 'icon small round' })
    )
    assert.ok(loadingHtml.includes('role="status"'))
    assert.ok(loadingHtml.includes('is-loading'))
    assert.ok(loadingHtml.includes('user-avatar-spinner animation spin'))

    const origGetUser = CacheAPI.getUser
    const origGetMembers = CacheAPI.getMembers
    try {
        const alice = makeUser({ userId: 'user-1', name: 'Alice' })
        const bob = makeUser({ userId: 'user-2', name: 'Bob' })
        const deletedEve = makeUser({ userId: 'user-3', name: 'Eve', deleted: 5000 })
        const usersById: Record<string, UserRead> = {
            'user-1': alice,
            'user-2': bob,
            'user-3': deletedEve
        }

        CacheAPI.getUser = (id: string) => usersById[id]
        CacheAPI.getMembers = () => [
            makeMember({ userId: 'user-1' }),
            makeMember({ memberId: 'mem-3', userId: 'user-3' })
        ]

        const memberHtml = ReactDOMServer.renderToStaticMarkup(
            React.createElement(ProductUserPicture, { userId: 'user-1', productId: 'prod-1', class: 'icon small round' })
        )
        assert.ok(memberHtml.includes('aria-label="Alice"'))
        assert.ok(memberHtml.includes('user-avatar-placeholder'))
        assert.equal(memberHtml.includes('is-non-member'), false)
        assert.equal(memberHtml.includes('is-deleted'), false)

        const nonMemberHtml = ReactDOMServer.renderToStaticMarkup(
            React.createElement(ProductUserPicture, { userId: 'user-2', productId: 'prod-1', class: 'icon small round' })
        )
        assert.ok(nonMemberHtml.includes('is-non-member'))
        assert.ok(nonMemberHtml.includes('aria-label="Bob (not a member)"'))
        assert.ok(nonMemberHtml.includes('user-avatar-overlay is-non-member'))

        const deletedMemberHtml = ReactDOMServer.renderToStaticMarkup(
            React.createElement(ProductUserPicture, { userId: 'user-3', productId: 'prod-1', class: 'icon small round' })
        )
        assert.ok(deletedMemberHtml.includes('is-deleted'))
        assert.ok(deletedMemberHtml.includes('aria-label="Eve (deleted)"'))
        assert.ok(deletedMemberHtml.includes('user-avatar-overlay is-deleted'))

        const tombstoneUser = makeUser({
            userId: 'user-4',
            name: null as unknown as string,
            email: null as unknown as string,
            pictureId: null as unknown as string,
            deleted: 123
        })
        usersById['user-4'] = tombstoneUser

        const tombstoneNameHtml = ReactDOMServer.renderToStaticMarkup(
            React.createElement(ProductUserName, { userId: 'user-4', productId: 'prod-1' })
        )
        assert.ok(tombstoneNameHtml.includes('<del'))
        assert.ok(tombstoneNameHtml.includes('Deleted user</del>'))

        const tombstonePictureHtml = ReactDOMServer.renderToStaticMarkup(
            React.createElement(ProductUserPicture, { userId: 'user-4', productId: 'prod-1', class: 'icon small round' })
        )
        assert.ok(tombstonePictureHtml.includes('is-deleted'))
        assert.equal(tombstonePictureHtml.includes('user-avatar-spinner'), false)
        assert.equal(tombstonePictureHtml.includes('<img'), false)

        const tombstoneWidgetHtml = ReactDOMServer.renderToStaticMarkup(
            React.createElement(UserPictureWidget, { userId: 'user-4', user: tombstoneUser, class: 'icon small round' })
        )
        assert.ok(tombstoneWidgetHtml.includes('is-deleted'))
        assert.equal(tombstoneWidgetHtml.includes('<img'), false)
    } finally {
        CacheAPI.getUser = origGetUser
        CacheAPI.getMembers = origGetMembers
    }
})

test('Object URL helpers guard empty buffers and manage Blob/URL lifecycle cleanly', () => {
    assert.equal(createAuthorizedObjectUrl(undefined), undefined)
    assert.equal(createAuthorizedObjectUrl(new ArrayBuffer(0)), undefined)
    assert.equal(createImagePreviewUrl(undefined), undefined)

    const origCreate = URL.createObjectURL
    const origRevoke = URL.revokeObjectURL
    const revoked: string[] = []
    let createdCount = 0

    try {
        URL.createObjectURL = () => {
            createdCount += 1
            return `blob:mock-${createdCount}`
        }
        URL.revokeObjectURL = (url: string) => {
            revoked.push(url)
        }

        assert.equal(createAuthorizedObjectUrl(new ArrayBuffer(0)), undefined)
        const bufferUrl = createAuthorizedObjectUrl(new Uint8Array([1, 2, 3, 4]).buffer)
        assert.equal(bufferUrl, 'blob:mock-1')
        revokeAuthorizedObjectUrl(bufferUrl)
        assert.deepEqual(revoked, ['blob:mock-1'])

        const fakeFile = { name: 'avatar.jpg', size: 12, type: 'image/jpeg' } as unknown as File
        const previewUrl = createImagePreviewUrl(fakeFile)
        assert.equal(previewUrl, 'blob:mock-2')
        revokeImagePreviewUrl(previewUrl)
        assert.deepEqual(revoked, ['blob:mock-1', 'blob:mock-2'])
    } finally {
        URL.createObjectURL = origCreate
        URL.revokeObjectURL = origRevoke
    }
})

test('Link components, hook hardening, and CSS avatar selectors use crisp SVG icons without user.png regressions', () => {
    const user = makeUser()
    const linksHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(StaticRouter, { location: '/users' },
            React.createElement('div', null,
                React.createElement(UserLink, { user }),
                React.createElement(UserLink, {}),
                React.createElement(UsersLink),
                React.createElement(MembersLink, {
                    product: {
                        userId: 'user-1',
                        productId: 'prod-1',
                        created: 1000,
                        updated: 1000,
                        deleted: 0,
                        name: 'Quad',
                        description: '',
                        public: true,
                        versionCount: 1,
                        openIssueCount: 0,
                        closedIssueCount: 0,
                        openMilestoneCount: 0,
                        closedMilestoneCount: 0,
                        memberCount: 2
                    }
                })
            )
        )
    )
    assert.ok(linksHtml.includes('editor-icon small'))
    assert.equal(linksHtml.includes('/src/images/user.png'), false)

    const root = resolveFrontendRoot()
    const entityHookSrc = fs.readFileSync(path.join(root, 'src', 'scripts', 'hooks', 'entity.ts'), 'utf8')
    assert.ok(entityHookSrc.includes('userContext?.contextUser'))
    assert.ok(entityHookSrc.includes('setValue(initialValue)'))

    const fileUrlHookSrc = fs.readFileSync(path.join(root, 'src', 'scripts', 'hooks', 'useAuthorizedFileUrl.ts'), 'utf8')
    assert.ok(fileUrlHookSrc.includes('setObjectUrl(undefined)'))
    assert.ok(fileUrlHookSrc.includes('buffer.byteLength === 0'))

    const cssChecks: Array<[string[], string]> = [
        [['styles', 'classes', 'icon.css'], '*.user-avatar.user-avatar-placeholder'],
        [['styles', 'components', 'modal.css'], '.app-modal-meta-author .user-avatar.icon'],
        [['styles', 'elements', 'anchor.css'], 'a > .icon:first-child'],
        [['styles', 'elements', 'main.css'], 'svg.user-empty-icon'],
        [['styles', 'views', 'ProductIssue.css'], 'td.assignees .user-avatar'],
        [['styles', 'views', 'ProductVersion.css'], '.version-maker > .user-avatar.icon'],
        [['styles', 'views', 'ProductVersionEditor.css'], 'li.editor-op-item .user.picture'],
        [['styles', 'widgets', 'IssueThread.css'], '.chat-avatar > a > .user-avatar'],
        [['styles', 'widgets', 'ProductList.css'], 'div.user > .user-avatar']
    ]
    for (const [segments, needle] of cssChecks) {
        const content = fs.readFileSync(path.join(root, 'src', ...segments), 'utf8')
        assert.ok(content.includes(needle), `Expected ${segments.join('/')} to contain ${needle}`)
    }
})
