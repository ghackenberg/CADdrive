import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { resolveVerifiedOtpUser } from '../src/otp-auth.ts'

function createFakeEnv({ users = {}, usersPublic = {}, authUsers = {} } = {}) {
    const userDocs = new Map(Object.entries(users).map(([id, data]) => [id, structuredClone(data)]))
    const publicDocs = new Map(Object.entries(usersPublic).map(([id, data]) => [id, structuredClone(data)]))
    const authByEmail = new Map()
    for (const u of Object.values(authUsers)) {
        authByEmail.set(String(u.email).toLowerCase(), structuredClone(u))
    }

    const events = []

    const store = {
        async getUserById(uid) {
            const doc = userDocs.get(uid)
            return doc ? structuredClone(doc) : null
        },
        async getPublicUserById(uid) {
            const doc = publicDocs.get(uid)
            return doc ? structuredClone(doc) : null
        },
        async findActiveUsersByEmail(email) {
            const out = []
            for (const [id, data] of userDocs.entries()) {
                if (String(data.email || '').toLowerCase() === email.toLowerCase() && data.deleted == null) {
                    out.push({ id, data: structuredClone(data) })
                }
            }
            return out
        },
        async writeUserBundle({ uid, userRecord, publicRecord, deleteOrphanIds }) {
            events.push({ type: 'writeUserBundle', uid, deleteOrphanIds: [...deleteOrphanIds] })
            userDocs.set(uid, structuredClone(userRecord))
            publicDocs.set(uid, structuredClone(publicRecord))
            for (const orphanId of deleteOrphanIds) {
                if (orphanId && orphanId !== uid) {
                    userDocs.delete(orphanId)
                    publicDocs.delete(orphanId)
                }
            }
        }
    }

    const auth = {
        async getUserByEmail(email) {
            events.push({ type: 'getUserByEmail', email })
            const found = authByEmail.get(email.toLowerCase())
            if (!found) {
                const err = new Error('User not found')
                err.code = 'auth/user-not-found'
                throw err
            }
            return structuredClone(found)
        },
        async createUser(input) {
            events.push({ type: 'createUser', uid: input.uid, email: input.email })
            if (authByEmail.has(input.email.toLowerCase())) {
                const err = new Error('Email already exists')
                err.code = 'auth/email-already-exists'
                throw err
            }
            const created = {
                uid: input.uid,
                email: input.email,
                displayName: input.displayName
            }
            authByEmail.set(input.email.toLowerCase(), created)
            return structuredClone(created)
        },
        async setCustomUserClaims(uid, claims) {
            events.push({ type: 'setCustomUserClaims', uid, claims })
        },
        async createCustomToken(uid, claims) {
            events.push({ type: 'createCustomToken', uid, claims })
            return `token:${uid}:${Boolean(claims.admin)}`
        }
    }

    return { userDocs, publicDocs, authByEmail, events, store, auth }
}

describe('verifyEmailOtp user resolution helper', () => {
    it('reuses existing Auth + Firestore user without redundant writes or createUser', async () => {
        const env = createFakeEnv({
            authUsers: {
                'demo-user': { uid: 'demo-user', email: 'demo@caddrive.com', displayName: 'Demo User' }
            },
            users: {
                'demo-user': {
                    userId: 'demo-user',
                    email: 'demo@caddrive.com',
                    name: 'Demo User',
                    pictureId: null,
                    consent: true,
                    emailNotification: true,
                    admin: true,
                    created: 1000,
                    updated: 1000,
                    deleted: null,
                    schemaVersion: 1
                }
            },
            usersPublic: {
                'demo-user': {
                    userId: 'demo-user',
                    name: 'Demo User',
                    nameLower: 'demo user',
                    pictureId: null,
                    created: 1000,
                    updated: 1000,
                    deleted: null,
                    schemaVersion: 1
                }
            }
        })

        const result = await resolveVerifiedOtpUser({
            email: '  DEMO@caddrive.com ',
            store: env.store,
            auth: env.auth,
            generateId: () => 'unused-id',
            now: () => 5000
        })

        assert.equal(result.uid, 'demo-user')
        assert.equal(result.customToken, 'token:demo-user:true')
        assert.equal(result.user.admin, true)
        assert.equal(env.events.some(e => e.type === 'writeUserBundle'), false)
        assert.equal(env.events.some(e => e.type === 'createUser'), false)
    })

    it('repairs missing users_public document for an existing user', async () => {
        const env = createFakeEnv({
            authUsers: {
                u1: { uid: 'u1', email: 'u1@caddrive.com', displayName: 'Alice' }
            },
            users: {
                u1: {
                    userId: 'u1',
                    email: 'u1@caddrive.com',
                    name: 'Alice',
                    pictureId: 'pic-1',
                    consent: true,
                    emailNotification: true,
                    admin: false,
                    created: 1000,
                    updated: 1000,
                    deleted: null,
                    schemaVersion: 1
                }
            }
        })

        const result = await resolveVerifiedOtpUser({
            email: 'u1@caddrive.com',
            store: env.store,
            auth: env.auth,
            generateId: () => 'unused-id',
            now: () => 5000
        })

        assert.equal(result.uid, 'u1')
        assert.deepEqual(env.publicDocs.get('u1'), {
            userId: 'u1',
            name: 'Alice',
            nameLower: 'alice',
            pictureId: 'pic-1',
            created: 1000,
            updated: 1000,
            deleted: null,
            schemaVersion: 1
        })
    })

    it('reactivates a soft-deleted user in both users and users_public', async () => {
        const env = createFakeEnv({
            authUsers: {
                uDel: { uid: 'uDel', email: 'back@caddrive.com', displayName: 'Returned' }
            },
            users: {
                uDel: {
                    userId: 'uDel',
                    email: 'back@caddrive.com',
                    name: 'Returned',
                    pictureId: null,
                    consent: true,
                    emailNotification: false,
                    admin: false,
                    created: 1000,
                    updated: 2000,
                    deleted: 3000,
                    schemaVersion: 1
                }
            },
            usersPublic: {
                uDel: {
                    userId: 'uDel',
                    name: 'Returned',
                    nameLower: 'returned',
                    pictureId: null,
                    created: 1000,
                    updated: 2000,
                    deleted: 3000,
                    schemaVersion: 1
                }
            }
        })

        const result = await resolveVerifiedOtpUser({
            email: 'back@caddrive.com',
            store: env.store,
            auth: env.auth,
            generateId: () => 'unused-id',
            now: () => 9000
        })

        assert.equal(result.user.deleted, null)
        assert.equal(result.user.updated, 9000)
        assert.equal(env.userDocs.get('uDel').deleted, null)
        assert.equal(env.publicDocs.get('uDel').deleted, null)
        assert.equal(env.publicDocs.get('uDel').updated, 9000)
    })

    it('migrates complete legacy doc to authUid and deletes incomplete orphan docs like O0WpMJ-Vv', async () => {
        const env = createFakeEnv({
            authUsers: {
                'demo-user': { uid: 'demo-user', email: 'demo@caddrive.com', displayName: 'Demo User' }
            },
            users: {
                'O0WpMJ-Vv': {
                    userId: 'O0WpMJ-Vv',
                    email: 'demo@caddrive.com',
                    name: null,
                    pictureId: null,
                    consent: false,
                    emailNotification: true,
                    admin: false,
                    created: 1500,
                    updated: 1500,
                    deleted: null,
                    schemaVersion: 1
                },
                'legacy-demo': {
                    userId: 'legacy-demo',
                    email: 'demo@caddrive.com',
                    name: 'Demo User',
                    pictureId: 'pic-demo',
                    consent: true,
                    emailNotification: true,
                    admin: true,
                    created: 1000,
                    updated: 1200,
                    deleted: null,
                    schemaVersion: 1
                }
            },
            usersPublic: {
                'O0WpMJ-Vv': {
                    userId: 'O0WpMJ-Vv',
                    name: null,
                    nameLower: null,
                    pictureId: null,
                    created: 1500,
                    updated: 1500,
                    deleted: null,
                    schemaVersion: 1
                }
            }
        })

        const result = await resolveVerifiedOtpUser({
            email: 'demo@caddrive.com',
            store: env.store,
            auth: env.auth,
            generateId: () => 'should-not-generate',
            now: () => 7777
        })

        assert.equal(result.uid, 'demo-user')
        assert.equal(result.customToken, 'token:demo-user:true')
        assert.equal(result.user.userId, 'demo-user')
        assert.equal(result.user.name, 'Demo User')
        assert.equal(result.user.pictureId, 'pic-demo')
        assert.equal(result.user.consent, true)
        assert.equal(result.user.admin, true)
        assert.equal(env.userDocs.has('O0WpMJ-Vv'), false)
        assert.equal(env.publicDocs.has('O0WpMJ-Vv'), false)
        assert.equal(env.userDocs.get('demo-user').userId, 'demo-user')
        assert.equal(env.publicDocs.get('demo-user').nameLower, 'demo user')
    })

    it('creates fresh unconsented doc under authUid and deletes incomplete orphan when no complete legacy doc exists', async () => {
        const env = createFakeEnv({
            authUsers: {
                'demo-user': { uid: 'demo-user', email: 'demo@caddrive.com', displayName: 'Should Not Invent Consent' }
            },
            users: {
                'O0WpMJ-Vv': {
                    userId: 'O0WpMJ-Vv',
                    email: 'demo@caddrive.com',
                    name: null,
                    pictureId: null,
                    consent: false,
                    emailNotification: true,
                    admin: false,
                    created: 1500,
                    updated: 1500,
                    deleted: null,
                    schemaVersion: 1
                }
            },
            usersPublic: {
                'O0WpMJ-Vv': {
                    userId: 'O0WpMJ-Vv',
                    name: null,
                    nameLower: null,
                    pictureId: null,
                    created: 1500,
                    updated: 1500,
                    deleted: null,
                    schemaVersion: 1
                }
            }
        })

        const result = await resolveVerifiedOtpUser({
            email: 'demo@caddrive.com',
            store: env.store,
            auth: env.auth,
            generateId: () => 'should-not-generate',
            now: () => 8888
        })

        assert.equal(result.uid, 'demo-user')
        assert.equal(result.user.consent, false)
        assert.equal(result.user.name, null)
        assert.equal(result.user.admin, false)
        assert.equal(env.userDocs.has('O0WpMJ-Vv'), false)
        assert.equal(env.publicDocs.has('O0WpMJ-Vv'), false)
        assert.equal(env.userDocs.get('demo-user').consent, false)
    })

    it('creates Auth user before Firestore write for brand-new user and leaves 0 orphans on auth/email-already-exists race', async () => {
        const env = createFakeEnv()

        const result = await resolveVerifiedOtpUser({
            email: 'newbie@caddrive.com',
            store: env.store,
            auth: env.auth,
            generateId: () => 'new-uid-1',
            now: () => 1234
        })

        assert.equal(result.uid, 'new-uid-1')
        assert.equal(env.userDocs.get('new-uid-1').email, 'newbie@caddrive.com')
        assert.equal(env.publicDocs.get('new-uid-1').userId, 'new-uid-1')
        const createIdx = env.events.findIndex(e => e.type === 'createUser')
        const writeIdx = env.events.findIndex(e => e.type === 'writeUserBundle')
        assert.ok(createIdx >= 0 && writeIdx > createIdx, 'auth.createUser must execute before Firestore writeUserBundle')

        // Now simulate race condition: initial getUserByEmail misses, another request creates authUser, createUser throws auth/email-already-exists
        const raceEnv = createFakeEnv({
            users: {
                'winner-uid': {
                    userId: 'winner-uid',
                    email: 'race@caddrive.com',
                    name: 'Winner',
                    pictureId: null,
                    consent: true,
                    emailNotification: true,
                    admin: false,
                    created: 100,
                    updated: 100,
                    deleted: null,
                    schemaVersion: 1
                }
            },
            usersPublic: {
                'winner-uid': {
                    userId: 'winner-uid',
                    name: 'Winner',
                    nameLower: 'winner',
                    pictureId: null,
                    created: 100,
                    updated: 100,
                    deleted: null,
                    schemaVersion: 1
                }
            }
        })

        let lookupCount = 0
        const racingAuth = {
            ...raceEnv.auth,
            async getUserByEmail(email) {
                lookupCount++
                if (lookupCount === 1) {
                    const err = new Error('Not found yet')
                    err.code = 'auth/user-not-found'
                    throw err
                }
                return { uid: 'winner-uid', email, displayName: 'Winner' }
            },
            async createUser() {
                const err = new Error('Race: email exists')
                err.code = 'auth/email-already-exists'
                throw err
            }
        }

        const raceResult = await resolveVerifiedOtpUser({
            email: 'race@caddrive.com',
            store: raceEnv.store,
            auth: racingAuth,
            generateId: () => 'loser-orphan-id',
            now: () => 2000
        })

        assert.equal(raceResult.uid, 'winner-uid')
        assert.equal(raceEnv.userDocs.has('loser-orphan-id'), false, 'must leave 0 orphan docs on race')
        assert.equal(raceEnv.publicDocs.has('loser-orphan-id'), false)
    })

    it('creates Auth user for existing Firestore-only user and passes through non-not-found Auth errors', async () => {
        const env = createFakeEnv({
            users: {
                'fs-only': {
                    userId: 'fs-only',
                    email: 'fs@caddrive.com',
                    name: 'FS Only',
                    pictureId: null,
                    consent: true,
                    emailNotification: true,
                    admin: true,
                    created: 500,
                    updated: 500,
                    deleted: null,
                    schemaVersion: 1
                }
            }
        })

        const result = await resolveVerifiedOtpUser({
            email: 'fs@caddrive.com',
            store: env.store,
            auth: env.auth,
            generateId: () => 'unused',
            now: () => 600
        })

        assert.equal(result.uid, 'fs-only')
        assert.equal(result.customToken, 'token:fs-only:true')
        assert.equal(env.authByEmail.get('fs@caddrive.com').uid, 'fs-only')
        assert.equal(env.publicDocs.get('fs-only').name, 'FS Only')

        const failingAuth = {
            ...env.auth,
            async getUserByEmail() {
                const err = new Error('Auth service unavailable')
                err.code = 'auth/internal-error'
                throw err
            }
        }
        await assert.rejects(
            () => resolveVerifiedOtpUser({
                email: 'fs@caddrive.com',
                store: env.store,
                auth: failingAuth,
                generateId: () => 'unused'
            }),
            { code: 'auth/internal-error' }
        )
    })
})
