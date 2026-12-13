import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
    SoleManagerError,
    classifyUserProducts,
    executeAccountDeletion
} from '../src/account-deletion.ts'

function createFakeDeletionEnv({
    users = {},
    usersPublic = {},
    products = {},
    otpTokens = {},
    storageFiles = [],
    authUsers = []
} = {}) {
    const userDocs = new Map(Object.entries(users).map(([id, data]) => [id, structuredClone(data)]))
    const publicDocs = new Map(Object.entries(usersPublic).map(([id, data]) => [id, structuredClone(data)]))
    const productDocs = new Map(Object.entries(products).map(([id, data]) => [id, structuredClone(data)]))
    const otpDocs = new Map(Object.entries(otpTokens).map(([id, data]) => [id, structuredClone(data)]))
    const files = new Set(storageFiles)
    const authSet = new Set(authUsers)
    const events = []

    const store = {
        async getUserEmail(uid) {
            const doc = userDocs.get(uid)
            const email = doc?.email
            return typeof email === 'string' && email.trim() ? email.trim().toLowerCase() : null
        },
        async findActiveProductsForMember(uid) {
            const out = []
            for (const [productId, product] of productDocs.entries()) {
                if (product.deleted != null) {
                    continue
                }
                const activeMembers = (product.members || []).filter(m => m.deleted == null)
                if (!activeMembers.some(m => m.userId === uid)) {
                    continue
                }
                out.push({
                    productId,
                    name: product.name || productId,
                    activeMembers: activeMembers.map(m => ({
                        memberId: m.memberId,
                        userId: m.userId,
                        role: m.role
                    }))
                })
            }
            return out
        },
        async leaveSharedProduct(productId, uid, now) {
            events.push({ type: 'leaveSharedProduct', productId, uid, now })
            const product = productDocs.get(productId)
            if (!product) {
                return
            }
            for (const member of product.members || []) {
                if (member.userId === uid && member.deleted == null) {
                    member.deleted = now
                    member.updated = now
                }
            }
            for (const issue of product.issues || []) {
                if (issue.deleted == null && Array.isArray(issue.assignedUserIds)) {
                    issue.assignedUserIds = issue.assignedUserIds.filter(id => id !== uid)
                    issue.updated = now
                }
            }
        },
        async hardDeleteSoloProduct(productId) {
            events.push({ type: 'hardDeleteSoloProduct', productId })
            productDocs.delete(productId)
            for (const path of Array.from(files)) {
                if (path.startsWith(`uploads/products/${productId}/`)) {
                    files.delete(path)
                }
            }
        },
        async deleteUserStorage(uid) {
            events.push({ type: 'deleteUserStorage', uid })
            for (const path of Array.from(files)) {
                if (path.startsWith(`uploads/users/${uid}/`)) {
                    files.delete(path)
                }
            }
        },
        async deleteOtpTokensByEmail(email) {
            events.push({ type: 'deleteOtpTokensByEmail', email })
            for (const [tokenId, token] of otpDocs.entries()) {
                if (String(token.email || '').toLowerCase() === email.toLowerCase()) {
                    otpDocs.delete(tokenId)
                }
            }
        },
        async anonymizePublicUserAndDeleteUser(uid, now) {
            events.push({ type: 'anonymizePublicUserAndDeleteUser', uid, now })
            const existingPublic = publicDocs.get(uid) || {}
            const existingUser = userDocs.get(uid) || {}
            publicDocs.set(uid, {
                userId: uid,
                name: null,
                nameLower: null,
                pictureId: null,
                created: existingPublic.created ?? existingUser.created ?? now,
                updated: now,
                deleted: now,
                schemaVersion: existingPublic.schemaVersion ?? existingUser.schemaVersion ?? 1
            })
            userDocs.delete(uid)
        }
    }

    const auth = {
        async deleteUser(uid) {
            events.push({ type: 'deleteAuthUser', uid })
            if (!authSet.has(uid)) {
                const err = new Error('User not found')
                err.code = 'auth/user-not-found'
                throw err
            }
            authSet.delete(uid)
        }
    }

    return {
        store,
        auth,
        userDocs,
        publicDocs,
        productDocs,
        otpDocs,
        files,
        authSet,
        events
    }
}

describe('account-deletion', () => {
    it('classifies solo, shared-allowed, and sole-manager blocking products', () => {
        const result = classifyUserProducts('u1', [
            {
                productId: 'p-solo',
                name: 'Solo',
                activeMembers: [{ memberId: 'm1', userId: 'u1', role: 'manager' }]
            },
            {
                productId: 'p-shared-co-manager',
                name: 'Co-managed',
                activeMembers: [
                    { memberId: 'm1', userId: 'u1', role: 'manager' },
                    { memberId: 'm2', userId: 'u2', role: 'manager' }
                ]
            },
            {
                productId: 'p-shared-engineer',
                name: 'Engineer',
                activeMembers: [
                    { memberId: 'm1', userId: 'u1', role: 'engineer' },
                    { memberId: 'm2', userId: 'u2', role: 'manager' }
                ]
            },
            {
                productId: 'p-blocking',
                name: 'Blocking Shared',
                activeMembers: [
                    { memberId: 'm1', userId: 'u1', role: 'manager' },
                    { memberId: 'm2', userId: 'u2', role: 'engineer' }
                ]
            }
        ])

        assert.deepEqual(result.soloProductIds, ['p-solo'])
        assert.deepEqual(result.sharedProductIds, ['p-shared-co-manager', 'p-shared-engineer'])
        assert.deepEqual(result.blockingProducts, [{ productId: 'p-blocking', name: 'Blocking Shared' }])
    })

    it('blocks deletion before modifying any data when user is sole manager of shared products', async () => {
        const env = createFakeDeletionEnv({
            users: {
                u1: { userId: 'u1', email: 'u1@example.com', name: 'Alice', created: 100 }
            },
            usersPublic: {
                u1: { userId: 'u1', name: 'Alice', nameLower: 'alice', pictureId: 'pic1', created: 100 }
            },
            products: {
                p1: {
                    name: 'Blocking Product',
                    deleted: null,
                    members: [
                        { memberId: 'm1', userId: 'u1', role: 'manager', deleted: null },
                        { memberId: 'm2', userId: 'u2', role: 'customer', deleted: null }
                    ],
                    issues: [{ issueId: 'i1', assignedUserIds: ['u1', 'u2'], deleted: null }]
                },
                p2: {
                    name: 'Solo Product',
                    deleted: null,
                    members: [{ memberId: 'm1', userId: 'u1', role: 'manager', deleted: null }]
                }
            },
            otpTokens: {
                t1: { email: 'u1@example.com' }
            },
            storageFiles: [
                'uploads/users/u1/pic1.jpg',
                'uploads/products/p2/versions/v1.ldr'
            ],
            authUsers: ['u1']
        })

        await assert.rejects(
            () => executeAccountDeletion({ uid: 'u1', store: env.store, auth: env.auth, now: () => 5000 }),
            err => {
                assert.ok(err instanceof SoleManagerError)
                assert.deepEqual(err.blockingProducts, [{ productId: 'p1', name: 'Blocking Product' }])
                return true
            }
        )

        assert.equal(env.events.length, 0)
        assert.equal(env.userDocs.has('u1'), true)
        assert.equal(env.publicDocs.get('u1')?.name, 'Alice')
        assert.equal(env.productDocs.has('p2'), true)
        assert.equal(env.otpDocs.has('t1'), true)
        assert.equal(env.files.has('uploads/users/u1/pic1.jpg'), true)
        assert.equal(env.authSet.has('u1'), true)
    })

    it('deletes solo products, leaves shared products, scrubs PII, cleans OTP/storage, and deletes auth user', async () => {
        const env = createFakeDeletionEnv({
            users: {
                u1: { userId: 'u1', email: 'Alice@Example.com', name: 'Alice', created: 100, schemaVersion: 1 }
            },
            usersPublic: {
                u1: {
                    userId: 'u1',
                    name: 'Alice',
                    nameLower: 'alice',
                    pictureId: 'pic1',
                    created: 100,
                    updated: 200,
                    deleted: null,
                    schemaVersion: 1
                }
            },
            products: {
                solo1: {
                    name: 'Solo 1',
                    deleted: null,
                    members: [{ memberId: 'm1', userId: 'u1', role: 'manager', deleted: null }]
                },
                shared1: {
                    name: 'Shared Co-Managed',
                    deleted: null,
                    members: [
                        { memberId: 'm1', userId: 'u1', role: 'manager', deleted: null },
                        { memberId: 'm2', userId: 'u2', role: 'manager', deleted: null }
                    ],
                    issues: [
                        { issueId: 'i1', assignedUserIds: ['u1', 'u2'], deleted: null },
                        { issueId: 'i2', assignedUserIds: ['u2'], deleted: null }
                    ]
                },
                shared2: {
                    name: 'Shared Engineer',
                    deleted: null,
                    members: [
                        { memberId: 'm3', userId: 'u1', role: 'engineer', deleted: null },
                        { memberId: 'm4', userId: 'u2', role: 'manager', deleted: null }
                    ],
                    issues: []
                },
                deletedSolo: {
                    name: 'Already Deleted',
                    deleted: 50,
                    members: [{ memberId: 'm5', userId: 'u1', role: 'manager', deleted: null }]
                }
            },
            otpTokens: {
                t1: { email: 'alice@example.com' },
                t2: { email: 'other@example.com' }
            },
            storageFiles: [
                'uploads/users/u1/pic1.jpg',
                'uploads/products/solo1/versions/v1.ldr',
                'uploads/products/solo1/attachments/a1/spec.pdf',
                'uploads/products/solo1/simulations/s1.json',
                'uploads/products/shared1/versions/v1.ldr'
            ],
            authUsers: ['u1']
        })

        const result = await executeAccountDeletion({
            uid: 'u1',
            store: env.store,
            auth: env.auth,
            now: () => 9999
        })

        assert.deepEqual(result, {
            deleted: true,
            deletedSoloProducts: 1,
            leftSharedProducts: 2
        })

        assert.equal(env.productDocs.has('solo1'), false)
        assert.equal(env.productDocs.has('deletedSolo'), true)
        assert.equal(env.files.has('uploads/products/solo1/versions/v1.ldr'), false)
        assert.equal(env.files.has('uploads/products/solo1/attachments/a1/spec.pdf'), false)
        assert.equal(env.files.has('uploads/products/solo1/simulations/s1.json'), false)
        assert.equal(env.files.has('uploads/products/shared1/versions/v1.ldr'), true)
        assert.equal(env.files.has('uploads/users/u1/pic1.jpg'), false)

        const shared1 = env.productDocs.get('shared1')
        assert.equal(shared1.members.find(m => m.userId === 'u1').deleted, 9999)
        assert.equal(shared1.members.find(m => m.userId === 'u2').deleted, null)
        assert.deepEqual(shared1.issues[0].assignedUserIds, ['u2'])

        assert.equal(env.otpDocs.has('t1'), false)
        assert.equal(env.otpDocs.has('t2'), true)

        assert.equal(env.userDocs.has('u1'), false)
        assert.deepEqual(env.publicDocs.get('u1'), {
            userId: 'u1',
            name: null,
            nameLower: null,
            pictureId: null,
            created: 100,
            updated: 9999,
            deleted: 9999,
            schemaVersion: 1
        })

        assert.equal(env.authSet.has('u1'), false)
    })

    it('treats missing Firebase Auth user as idempotent and skips OTP cleanup when email is absent', async () => {
        const env = createFakeDeletionEnv({
            users: {
                u1: { userId: 'u1', email: null, created: 100 }
            },
            usersPublic: {
                u1: { userId: 'u1', name: 'NoEmail', nameLower: 'noemail', pictureId: null, created: 100 }
            },
            authUsers: []
        })

        const result = await executeAccountDeletion({
            uid: 'u1',
            store: env.store,
            auth: env.auth,
            now: () => 1234
        })

        assert.deepEqual(result, {
            deleted: true,
            deletedSoloProducts: 0,
            leftSharedProducts: 0
        })
        assert.equal(env.events.some(e => e.type === 'deleteOtpTokensByEmail'), false)
        assert.equal(env.userDocs.has('u1'), false)
        assert.equal(env.publicDocs.get('u1')?.deleted, 1234)
    })

    it('rethrows unexpected Firebase Auth errors', async () => {
        const env = createFakeDeletionEnv({
            users: { u1: { userId: 'u1', email: 'u1@example.com', created: 100 } },
            authUsers: ['u1']
        })

        await assert.rejects(
            () => executeAccountDeletion({
                uid: 'u1',
                store: env.store,
                auth: {
                    async deleteUser() {
                        const err = new Error('Internal failure')
                        err.code = 'auth/internal-error'
                        throw err
                    }
                },
                now: () => 1234
            }),
            { code: 'auth/internal-error' }
        )
    })
})
