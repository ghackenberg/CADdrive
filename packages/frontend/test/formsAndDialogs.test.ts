import assert from 'node:assert/strict'
import test from 'node:test'

import * as React from 'react'
import * as ReactDOMServer from 'react-dom/server'

import { IssueRead, MemberRead, MilestoneRead, ProductRead, UserRead, VersionRead } from 'productboard-common'

import { IssueEditModalContent } from '../src/scripts/components/dialogs/IssueEditModal'
import { MemberSettingsModalContent } from '../src/scripts/components/dialogs/MemberSettingsModal'
import { MilestoneEditModalContent } from '../src/scripts/components/dialogs/MilestoneEditModal'
import { ProductSettingsModalContent } from '../src/scripts/components/dialogs/ProductSettingsModal'
import { UserSettingsModalContent } from '../src/scripts/components/dialogs/UserSettingsModal'
import { VersionUploadModalContent } from '../src/scripts/components/dialogs/VersionUploadModal'
import { IssueForm } from '../src/scripts/components/forms/IssueForm'
import { MemberForm } from '../src/scripts/components/forms/MemberForm'
import { formatDatetimeLocalValue, MilestoneForm, parseDatetimeLocalValue } from '../src/scripts/components/forms/MilestoneForm'
import { ProductForm } from '../src/scripts/components/forms/ProductForm'
import { UserForm } from '../src/scripts/components/forms/UserForm'
import { VersionUploadForm } from '../src/scripts/components/forms/VersionUploadForm'

function makeUser(overrides: Partial<UserRead> = {}): UserRead {
    return {
        userId: 'user-1',
        created: 1700000000000,
        updated: 1700000000000,
        deleted: 0,
        email: 'alice@example.com',
        name: 'Alice Builder',
        pictureId: 'pic-1',
        emailNotification: true,
        consent: true,
        admin: false,
        ...overrides
    }
}

function makeProduct(overrides: Partial<ProductRead> = {}): ProductRead {
    return {
        userId: 'user-1',
        productId: 'prod-1',
        created: 1700000000000,
        updated: 1700000000000,
        deleted: 0,
        name: 'Quadcopter',
        description: 'FPV quad frame',
        public: true,
        versionCount: 2,
        openIssueCount: 1,
        closedIssueCount: 0,
        openMilestoneCount: 1,
        closedMilestoneCount: 0,
        memberCount: 2,
        ...overrides
    }
}

function makeMember(overrides: Partial<MemberRead> = {}): MemberRead {
    return {
        userId: 'user-1',
        productId: 'prod-1',
        memberId: 'mem-1',
        created: 1700000000000,
        updated: 1700000000000,
        deleted: 0,
        role: 'manager',
        ...overrides
    }
}

function makeMilestone(overrides: Partial<MilestoneRead> = {}): MilestoneRead {
    return {
        userId: 'user-1',
        productId: 'prod-1',
        milestoneId: 'ms-1',
        created: 1700000000000,
        updated: 1700000000000,
        deleted: 0,
        label: 'Alpha v0.2',
        start: 1700000000000,
        end: 1701209600000,
        openIssueCount: 2,
        closedIssueCount: 1,
        ...overrides
    }
}

function makeIssue(overrides: Partial<IssueRead> = {}): IssueRead {
    return {
        userId: 'user-1',
        productId: 'prod-1',
        issueId: 'iss-1',
        created: 1700000000000,
        updated: 1700000000000,
        deleted: 0,
        number: 7,
        label: 'Reinforce motor mount',
        state: 'open',
        milestoneId: 'ms-1',
        assignedUserIds: ['user-1'],
        commentCount: 3,
        ...overrides
    }
}

function makeVersion(overrides: Partial<VersionRead> = {}): VersionRead {
    return {
        userId: 'user-1',
        productId: 'prod-1',
        versionId: 'ver-1',
        created: 1700000000000,
        updated: 1700000000000,
        deleted: 0,
        modelType: 'ldraw-model',
        deltaType: 'ldraw-delta',
        imageType: 'png',
        baseVersionIds: [],
        major: 0,
        minor: 1,
        patch: 0,
        description: 'Base frame',
        ...overrides
    }
}

test('ProductForm & ProductSettingsModalContent render create, edit, loading, and read-only states', () => {
    const formHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ProductForm, {
            isNew: false,
            name: 'Quadcopter',
            onNameChange: () => {},
            description: 'FPV quad frame',
            onDescriptionChange: () => {},
            isPublic: true,
            onPublicChange: () => {},
            canSave: true,
            canDelete: false,
            deleteDisabledReason: 'requires owner',
            errorMessage: 'Name required'
        })
    )
    assert.ok(formHtml.includes('value="Quadcopter"'))
    assert.ok(formHtml.includes('Delete Product'))
    assert.ok(formHtml.includes('requires owner'))
    assert.ok(formHtml.includes('Name required'))

    const loadingHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ProductSettingsModalContent, {
            open: true,
            portal: false,
            productId: 'prod-1',
            isLoading: true,
            onClose: () => {},
            onSaved: () => {},
            onDeleted: () => {}
        })
    )
    assert.ok(loadingHtml.includes('Loading product settings...'))

    const createHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ProductSettingsModalContent, {
            open: true,
            portal: false,
            productId: 'new',
            initialPublic: false,
            contextUser: makeUser(),
            onClose: () => {},
            onSaved: () => {},
            onDeleted: () => {}
        })
    )
    assert.ok(createHtml.includes('New Product'))
    assert.ok(createHtml.includes('Create Product'))
    assert.equal(createHtml.includes('Delete Product'), false)

    const editHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ProductSettingsModalContent, {
            open: true,
            portal: false,
            productId: 'prod-1',
            product: makeProduct(),
            members: [makeMember()],
            contextUser: makeUser(),
            onClose: () => {},
            onSaved: () => {},
            onDeleted: () => {}
        })
    )
    assert.ok(editHtml.includes('Product Settings'))
    assert.ok(editHtml.includes('>Save<'))
    assert.ok(editHtml.includes('Delete Product'))

    const guestHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ProductSettingsModalContent, {
            open: true,
            portal: false,
            productId: 'prod-1',
            product: makeProduct(),
            members: [makeMember()],
            contextUser: null,
            onClose: () => {},
            onSaved: () => {},
            onDeleted: () => {}
        })
    )
    assert.ok(guestHtml.includes('Read-only (requires login).'))
    assert.ok(guestHtml.includes('>Close<'))
})

test('MemberForm & MemberSettingsModalContent render search, selected member, loading, and read-only states', () => {
    const user1 = makeUser()
    const user2 = makeUser({ userId: 'user-2', name: 'Bob Engineer', email: 'bob@example.com' })

    const searchHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(MemberForm, {
            isNew: true,
            onSelectUser: () => {},
            users: [user1, user2],
            query: 'bo',
            onQueryChange: () => {},
            role: 'engineer',
            onRoleChange: () => {},
            canSave: true,
            renderUserAvatar: u => React.createElement('span', { className: 'avatar-stub' }, u.name[0])
        })
    )
    assert.ok(searchHtml.includes('Search user'))
    assert.ok(searchHtml.includes('Alice Builder'))
    assert.ok(searchHtml.includes('Bob Engineer'))

    const editFormHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(MemberForm, {
            isNew: false,
            selectedUser: user2,
            onSelectUser: () => {},
            query: '',
            onQueryChange: () => {},
            role: 'engineer',
            onRoleChange: () => {},
            canSave: true,
            onRequestDelete: () => {},
            renderUserAvatar: u => React.createElement('span', { className: 'avatar-stub' }, u.name[0])
        })
    )
    assert.ok(editFormHtml.includes('Bob Engineer'))
    assert.ok(editFormHtml.includes('Remove Member'))

    const loadingHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(MemberSettingsModalContent, {
            open: true,
            portal: false,
            productId: 'prod-1',
            memberId: 'mem-1',
            isLoading: true,
            onClose: () => {},
            onSaved: () => {}
        })
    )
    assert.ok(loadingHtml.includes('Loading member details...'))

    const addModalHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(MemberSettingsModalContent, {
            open: true,
            portal: false,
            productId: 'prod-1',
            memberId: 'new',
            product: makeProduct(),
            members: [makeMember()],
            contextUser: user1,
            onClose: () => {},
            onSaved: () => {}
        })
    )
    assert.ok(addModalHtml.includes('Add Member'))
    assert.ok(addModalHtml.includes('disabled=""'))

    const readOnlyHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(MemberSettingsModalContent, {
            open: true,
            portal: false,
            productId: 'prod-1',
            memberId: 'mem-1',
            product: makeProduct(),
            member: makeMember({ memberId: 'mem-2', userId: 'user-2', role: 'engineer' }),
            members: [makeMember()],
            contextUser: user2,
            onClose: () => {},
            onSaved: () => {}
        })
    )
    assert.ok(readOnlyHtml.includes('Read-only (requires role).'))
    assert.ok(readOnlyHtml.includes('>Close<'))
})

test('IssueForm & IssueEditModalContent render create, locked milestone, edit, loading, and read-only states', () => {
    const user1 = makeUser()
    const member1 = makeMember()
    const milestone1 = makeMilestone()
    const issue1 = makeIssue()

    const formHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(IssueForm, {
            productId: 'prod-1',
            issueId: 'iss-1',
            issue: issue1,
            members: [member1],
            milestones: [milestone1],
            label: issue1.label,
            onLabelChange: () => {},
            milestoneId: 'ms-1',
            onMilestoneChange: () => {},
            lockMilestone: true,
            assignedUserIds: ['user-1'],
            onToggleAssignee: () => {},
            canSave: true,
            renderMemberAvatar: () => React.createElement('span', null, 'A'),
            renderMemberName: () => React.createElement('span', null, 'Alice')
        })
    )
    assert.ok(formHtml.includes('Issue #7'))
    assert.ok(formHtml.includes('Alpha v0.2'))
    assert.ok(formHtml.includes('checked=""'))

    const loadingHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(IssueEditModalContent, {
            open: true,
            portal: false,
            productId: 'prod-1',
            issueId: 'iss-1',
            isLoading: true,
            onClose: () => {},
            onSaved: () => {}
        })
    )
    assert.ok(loadingHtml.includes('Loading issue details...'))

    const newHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(IssueEditModalContent, {
            open: true,
            portal: false,
            productId: 'prod-1',
            issueId: 'new',
            presetMilestoneId: 'ms-1',
            lockMilestone: true,
            product: makeProduct(),
            members: [member1],
            milestones: [milestone1],
            contextUser: user1,
            renderMemberAvatar: () => React.createElement('span', null, 'A'),
            renderMemberName: () => React.createElement('span', null, 'Alice'),
            onClose: () => {},
            onSaved: () => {}
        })
    )
    assert.ok(newHtml.includes('New Issue'))
    assert.ok(newHtml.includes('Create Issue'))

    const editHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(IssueEditModalContent, {
            open: true,
            portal: false,
            productId: 'prod-1',
            issueId: 'iss-1',
            issue: issue1,
            product: makeProduct(),
            members: [member1],
            milestones: [milestone1],
            contextUser: user1,
            renderMemberAvatar: () => React.createElement('span', null, 'A'),
            renderMemberName: () => React.createElement('span', null, 'Alice'),
            onClose: () => {},
            onSaved: () => {}
        })
    )
    assert.ok(editHtml.includes('Edit Issue'))
    assert.ok(editHtml.includes('#7 · Quadcopter'))
    assert.ok(editHtml.includes('>Save<'))

    const nonMemberHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(IssueEditModalContent, {
            open: true,
            portal: false,
            productId: 'prod-1',
            issueId: 'iss-1',
            issue: issue1,
            product: makeProduct(),
            members: [member1],
            contextUser: makeUser({ userId: 'outsider' }),
            renderMemberAvatar: () => React.createElement('span', null, 'A'),
            renderMemberName: () => React.createElement('span', null, 'Alice'),
            onClose: () => {},
            onSaved: () => {}
        })
    )
    assert.ok(nonMemberHtml.includes('Read-only (requires role).'))
})

test('MilestoneForm & MilestoneEditModalContent render date helpers, burndown slot, loading, and role guards', () => {
    const startDate = new Date(2026, 0, 15, 9, 30)
    const endDate = new Date(2026, 0, 30, 17, 0)
    const formatted = formatDatetimeLocalValue(startDate)
    assert.equal(formatted, '2026-01-15T09:30')
    assert.ok(parseDatetimeLocalValue(formatted))
    assert.equal(parseDatetimeLocalValue(''), undefined)

    const formHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(MilestoneForm, {
            label: 'Alpha v0.2',
            onLabelChange: () => {},
            start: startDate,
            onStartChange: () => {},
            end: endDate,
            onEndChange: () => {},
            canSave: true,
            dateRangeError: 'Start date must be before end date.',
            burndownPreview: React.createElement('div', { className: 'burndown-stub' }, 'Chart')
        })
    )
    assert.ok(formHtml.includes('Burndown preview'))
    assert.ok(formHtml.includes('Chart'))
    assert.ok(formHtml.includes('Start date must be before end date.'))

    const loadingHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(MilestoneEditModalContent, {
            open: true,
            portal: false,
            productId: 'prod-1',
            milestoneId: 'ms-1',
            isLoading: true,
            onClose: () => {},
            onSaved: () => {}
        })
    )
    assert.ok(loadingHtml.includes('Loading milestone details...'))

    const editHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(MilestoneEditModalContent, {
            open: true,
            portal: false,
            productId: 'prod-1',
            milestoneId: 'ms-1',
            milestone: makeMilestone(),
            product: makeProduct(),
            members: [makeMember()],
            contextUser: makeUser(),
            renderBurndownPreview: () => React.createElement('div', null, 'LazyChart'),
            onClose: () => {},
            onSaved: () => {}
        })
    )
    assert.ok(editHtml.includes('Edit Milestone'))
    assert.ok(editHtml.includes('LazyChart'))
    assert.ok(editHtml.includes('>Save<'))

    const engineerHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(MilestoneEditModalContent, {
            open: true,
            portal: false,
            productId: 'prod-1',
            milestoneId: 'new',
            product: makeProduct(),
            members: [makeMember({ userId: 'user-2', role: 'engineer' })],
            contextUser: makeUser({ userId: 'user-2' }),
            onClose: () => {},
            onSaved: () => {}
        })
    )
    assert.ok(engineerHtml.includes('Read-only (requires role).'))
})

test('UserForm & UserSettingsModalContent render profile fields, API token, sign-out, loading, and permission guard', () => {
    const user1 = makeUser()
    const user2 = makeUser({ userId: 'user-2', name: 'Bob', email: 'bob@example.com' })

    const formHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(UserForm, {
            userId: 'user-1',
            email: user1.email,
            name: user1.name,
            onNameChange: () => {},
            emailNotification: true,
            onEmailNotificationChange: () => {},
            onPictureChange: () => {},
            token: 'jwt-secret',
            isSelf: true,
            canSave: true,
            onSignOut: () => {}
        })
    )
    assert.ok(formHtml.includes('API token'))
    assert.ok(formHtml.includes('jwt-secret'))
    assert.ok(formHtml.includes('Sign out'))

    const loadingHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(UserSettingsModalContent, {
            open: true,
            portal: false,
            userId: 'user-1',
            isLoading: true,
            onClose: () => {},
            onSaved: () => {},
            onSignedOut: () => {}
        })
    )
    assert.ok(loadingHtml.includes('Loading user settings...'))

    const selfModalHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(UserSettingsModalContent, {
            open: true,
            portal: false,
            userId: 'user-1',
            user: user1,
            contextUser: user1,
            onClose: () => {},
            onSaved: () => {},
            onSignedOut: () => {}
        })
    )
    assert.ok(selfModalHtml.includes('User Settings'))
    assert.ok(selfModalHtml.includes('>Save<'))
    assert.ok(selfModalHtml.includes('Sign out'))

    const otherModalHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(UserSettingsModalContent, {
            open: true,
            portal: false,
            userId: 'user-2',
            user: user2,
            contextUser: user1,
            onClose: () => {},
            onSaved: () => {},
            onSignedOut: () => {}
        })
    )
    assert.ok(otherModalHtml.includes('Read-only (requires permission).'))
})

test('VersionUploadForm & VersionUploadModalContent render upload, dependent warning, loading, and role guards', () => {
    const v1 = makeVersion()
    const v2 = makeVersion({ versionId: 'ver-2', minor: 2, baseVersionIds: ['ver-1'], created: 1700001000000 })

    const formHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(VersionUploadForm, {
            isNew: false,
            major: 0,
            onMajorChange: () => {},
            minor: 1,
            onMinorChange: () => {},
            patch: 0,
            onPatchChange: () => {},
            baseVersionIds: [],
            onToggleBaseVersion: () => {},
            candidateBaseVersions: [v1],
            dependentVersions: [v2],
            description: 'Base frame',
            onDescriptionChange: () => {},
            onFileChange: () => {},
            canAuthor: true,
            onRequestDelete: () => {},
            renderBaseThumb: v => React.createElement('span', { className: 'thumb-stub' }, v.versionId)
        })
    )
    assert.ok(formHtml.includes('1 dependent model builds on this one:'))
    assert.ok(formHtml.includes('v0.2.0'))
    assert.ok(formHtml.includes('Delete Model'))
    assert.ok(formHtml.includes('ver-1'))

    const loadingHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(VersionUploadModalContent, {
            open: true,
            portal: false,
            productId: 'prod-1',
            versionId: 'ver-1',
            isLoading: true,
            onClose: () => {},
            onSaved: () => {}
        })
    )
    assert.ok(loadingHtml.includes('Loading model settings...'))

    const uploadHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(VersionUploadModalContent, {
            open: true,
            portal: false,
            productId: 'prod-1',
            versionId: 'new',
            versions: [v1],
            product: makeProduct(),
            members: [makeMember({ role: 'engineer' })],
            contextUser: makeUser(),
            onClose: () => {},
            onSaved: () => {}
        })
    )
    assert.ok(uploadHtml.includes('Upload 3D Model'))
    assert.ok(uploadHtml.includes('Upload Model'))
    assert.ok(uploadHtml.includes('disabled=""'))

    const editHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(VersionUploadModalContent, {
            open: true,
            portal: false,
            productId: 'prod-1',
            versionId: 'ver-1',
            version: v1,
            versions: [v1, v2],
            product: makeProduct(),
            members: [makeMember({ role: 'engineer' })],
            contextUser: makeUser(),
            onClose: () => {},
            onSaved: () => {}
        })
    )
    assert.ok(editHtml.includes('Model Settings'))
    assert.ok(editHtml.includes('v0.1.0'))
    assert.ok(editHtml.includes('Delete Model'))

    const customerHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(VersionUploadModalContent, {
            open: true,
            portal: false,
            productId: 'prod-1',
            versionId: 'ver-1',
            version: v1,
            versions: [v1],
            product: makeProduct(),
            members: [makeMember({ role: 'customer' })],
            contextUser: makeUser(),
            onClose: () => {},
            onSaved: () => {}
        })
    )
    assert.ok(customerHtml.includes('Read-only (requires role).'))
})
