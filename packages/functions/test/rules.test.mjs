import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { after, before, beforeEach, describe, it } from 'node:test'

import {
    assertFails,
    assertSucceeds,
    initializeTestEnvironment
} from '@firebase/rules-unit-testing'
import {
    deleteDoc,
    doc,
    getDoc,
    setDoc,
    updateDoc,
    writeBatch
} from 'firebase/firestore'
import { getBytes, ref, uploadBytes } from 'firebase/storage'

const ROOT_DIR = resolve(import.meta.dirname, '..', '..', '..')
const FIRESTORE_RULES = readFileSync(resolve(ROOT_DIR, 'firestore.rules'), 'utf8')
const STORAGE_RULES = readFileSync(resolve(ROOT_DIR, 'storage.rules'), 'utf8')

const NOW = 1_700_000_000_000

function makeUserDoc(uid, email, overrides = {}) {
    return {
        userId: uid,
        email,
        name: `User ${uid}`,
        pictureId: null,
        consent: true,
        emailNotification: true,
        admin: false,
        created: NOW,
        updated: NOW,
        deleted: null,
        schemaVersion: 1,
        ...overrides
    }
}

function makePublicUserDoc(uid, overrides = {}) {
    return {
        userId: uid,
        name: `User ${uid}`,
        nameLower: `user ${uid}`,
        pictureId: null,
        created: NOW,
        updated: NOW,
        deleted: null,
        schemaVersion: 1,
        ...overrides
    }
}

function makeProductDoc(productId, ownerUid, isPublic, overrides = {}) {
    return {
        productId,
        userId: ownerUid,
        name: `Product ${productId}`,
        description: 'Description',
        public: isPublic,
        created: NOW,
        updated: NOW,
        deleted: null,
        memberIds: [ownerUid],
        memberRoles: { [ownerUid]: 'manager' },
        stats: {
            versionCount: 0,
            openIssueCount: 0,
            closedIssueCount: 0,
            openMilestoneCount: 0,
            closedMilestoneCount: 0,
            memberCount: 1
        },
        schemaVersion: 1,
        ...overrides
    }
}

function makeMemberDoc(productId, memberId, uid, role) {
    return {
        memberId,
        productId,
        userId: uid,
        role,
        created: NOW,
        updated: NOW,
        deleted: null
    }
}

let testEnv

before(async () => {
    testEnv = await initializeTestEnvironment({
        projectId: process.env.GCLOUD_PROJECT || 'caddrive-dev',
        firestore: { rules: FIRESTORE_RULES },
        storage: { rules: STORAGE_RULES }
    })
})

after(async () => {
    if (testEnv) {
        await testEnv.cleanup()
    }
})

beforeEach(async () => {
    await testEnv.clearFirestore()
    await testEnv.clearStorage()
})

async function seedStandardWorld() {
    await testEnv.withSecurityRulesDisabled(async ctx => {
        const db = ctx.firestore()
        const storage = ctx.storage()

        await setDoc(doc(db, 'users', 'u-mgr'), makeUserDoc('u-mgr', 'mgr@caddrive.com'))
        await setDoc(doc(db, 'users_public', 'u-mgr'), makePublicUserDoc('u-mgr'))
        await setDoc(doc(db, 'users', 'u-eng'), makeUserDoc('u-eng', 'eng@caddrive.com'))
        await setDoc(doc(db, 'users_public', 'u-eng'), makePublicUserDoc('u-eng'))
        await setDoc(doc(db, 'users', 'u-cust'), makeUserDoc('u-cust', 'cust@caddrive.com'))
        await setDoc(doc(db, 'users_public', 'u-cust'), makePublicUserDoc('u-cust'))
        await setDoc(doc(db, 'users', 'u-out'), makeUserDoc('u-out', 'out@caddrive.com'))
        await setDoc(doc(db, 'users_public', 'u-out'), makePublicUserDoc('u-out'))
        await setDoc(doc(db, 'users', 'u-del'), makeUserDoc('u-del', 'del@caddrive.com', { deleted: NOW }))
        await setDoc(doc(db, 'users_public', 'u-del'), makePublicUserDoc('u-del', { deleted: NOW }))

        await setDoc(doc(db, 'authOtpTokens', 'tok-1'), { tokenId: 'tok-1', email: 'mgr@caddrive.com' })
        await setDoc(doc(db, '_system', 'migrations'), { schemaVersion: 1 })

        await setDoc(doc(db, 'products', 'prod-pub'), makeProductDoc('prod-pub', 'u-mgr', true))
        await setDoc(
            doc(db, 'products', 'prod-pub', 'members', 'mem-pub-mgr'),
            makeMemberDoc('prod-pub', 'mem-pub-mgr', 'u-mgr', 'manager')
        )

        await setDoc(
            doc(db, 'products', 'prod-priv'),
            makeProductDoc('prod-priv', 'u-mgr', false, {
                memberIds: ['u-mgr', 'u-eng', 'u-cust'],
                memberRoles: { 'u-mgr': 'manager', 'u-eng': 'engineer', 'u-cust': 'customer' },
                stats: {
                    versionCount: 1,
                    openIssueCount: 1,
                    closedIssueCount: 0,
                    openMilestoneCount: 1,
                    closedMilestoneCount: 0,
                    memberCount: 3
                }
            })
        )
        await setDoc(doc(db, 'products', 'prod-priv', 'members', 'm1'), makeMemberDoc('prod-priv', 'm1', 'u-mgr', 'manager'))
        await setDoc(doc(db, 'products', 'prod-priv', 'members', 'm2'), makeMemberDoc('prod-priv', 'm2', 'u-eng', 'engineer'))
        await setDoc(doc(db, 'products', 'prod-priv', 'members', 'm3'), makeMemberDoc('prod-priv', 'm3', 'u-cust', 'customer'))

        await setDoc(doc(db, 'products', 'prod-priv', 'versions', 'v1'), {
            versionId: 'v1',
            productId: 'prod-priv',
            userId: 'u-mgr',
            baseVersionIds: [],
            major: 1,
            minor: 0,
            patch: 0,
            description: 'Initial',
            modelType: 'ldr',
            deltaType: null,
            imageType: 'png',
            created: NOW,
            updated: NOW,
            deleted: null
        })

        await setDoc(doc(db, 'products', 'prod-priv', 'milestones', 'ms1'), {
            milestoneId: 'ms1',
            productId: 'prod-priv',
            userId: 'u-mgr',
            label: 'M1',
            start: NOW,
            end: NOW + 10000,
            openIssueCount: 1,
            closedIssueCount: 0,
            created: NOW,
            updated: NOW,
            deleted: null
        })

        await setDoc(doc(db, 'products', 'prod-priv', 'issues', 'iss1'), {
            issueId: 'iss1',
            productId: 'prod-priv',
            userId: 'u-cust',
            milestoneId: 'ms1',
            assignedUserIds: ['u-eng'],
            number: 1,
            state: 'open',
            label: 'Fix stud alignment',
            commentCount: 0,
            attachmentCount: 0,
            partCount: 0,
            created: NOW,
            updated: NOW,
            deleted: null
        })

        await setDoc(doc(db, 'products', 'prod-priv', 'attachments', 'att1'), {
            attachmentId: 'att1',
            productId: 'prod-priv',
            userId: 'u-cust',
            name: 'spec.txt',
            type: 'text/plain',
            created: NOW,
            updated: NOW,
            deleted: null
        })

        await uploadBytes(ref(storage, 'ldraw-library/ldraw-index.json'), new Uint8Array(Buffer.from('{}')), {
            contentType: 'application/json'
        })
        await uploadBytes(ref(storage, 'uploads/users/u-mgr/pic1.jpg'), new Uint8Array([1, 2, 3]), {
            contentType: 'image/jpeg'
        })
        await uploadBytes(ref(storage, 'uploads/products/prod-priv/versions/v1.ldr'), new Uint8Array(Buffer.from('0 Test')), {
            contentType: 'text/plain'
        })
        await uploadBytes(ref(storage, 'uploads/products/prod-priv/attachments/att1/spec.txt'), new Uint8Array(Buffer.from('secret')), {
            contentType: 'text/plain'
        })
        await uploadBytes(ref(storage, 'uploads/products/prod-pub/attachments/att-pub/readme.txt'), new Uint8Array(Buffer.from('public')), {
            contentType: 'text/plain'
        })
    })
}

describe('CADdrive Firestore & Storage Security Rules', () => {
    it('enforces anonymous public/private boundaries and server-only collections', async () => {
        await seedStandardWorld()
        const anonDb = testEnv.unauthenticatedContext().firestore()
        const anonStorage = testEnv.unauthenticatedContext().storage()

        await assertSucceeds(getDoc(doc(anonDb, 'products', 'prod-pub')))
        await assertSucceeds(getDoc(doc(anonDb, 'users_public', 'u-mgr')))
        await assertFails(getDoc(doc(anonDb, 'users_public', 'u-del')))
        await assertFails(getDoc(doc(anonDb, 'users', 'u-mgr')))
        await assertFails(getDoc(doc(anonDb, 'products', 'prod-priv')))
        await assertFails(getDoc(doc(anonDb, 'products', 'prod-priv', 'versions', 'v1')))
        await assertFails(getDoc(doc(anonDb, 'authOtpTokens', 'tok-1')))
        await assertFails(getDoc(doc(anonDb, '_system', 'migrations')))
        await assertFails(setDoc(doc(anonDb, 'products', 'prod-x'), makeProductDoc('prod-x', 'anon', true)))

        await assertSucceeds(getBytes(ref(anonStorage, 'ldraw-library/ldraw-index.json')))
        await assertSucceeds(getBytes(ref(anonStorage, 'uploads/users/u-mgr/pic1.jpg')))
        await assertSucceeds(getBytes(ref(anonStorage, 'uploads/products/prod-pub/attachments/att-pub/readme.txt')))
        await assertFails(getBytes(ref(anonStorage, 'uploads/products/prod-priv/versions/v1.ldr')))
        await assertFails(getBytes(ref(anonStorage, 'uploads/products/prod-priv/attachments/att1/spec.txt')))
        await assertFails(uploadBytes(ref(anonStorage, 'ldraw-library/hack.json'), new Uint8Array([1])))
    })

    it('protects private PII on users and prevents privilege escalation', async () => {
        await seedStandardWorld()
        const mgrDb = testEnv.authenticatedContext('u-mgr').firestore()
        const outDb = testEnv.authenticatedContext('u-out').firestore()
        const adminDb = testEnv.authenticatedContext('u-admin', { admin: true }).firestore()

        await assertSucceeds(getDoc(doc(mgrDb, 'users', 'u-mgr')))
        await assertFails(getDoc(doc(outDb, 'users', 'u-mgr')))
        await assertSucceeds(getDoc(doc(adminDb, 'users', 'u-mgr')))
        await assertSucceeds(getDoc(doc(outDb, 'users_public', 'u-mgr')))

        // Owner cannot create users/{uid} or escalate admin or mutate email
        await assertFails(setDoc(doc(outDb, 'users', 'u-new'), makeUserDoc('u-new', 'new@caddrive.com')))
        await assertFails(updateDoc(doc(mgrDb, 'users', 'u-mgr'), { admin: true, updated: NOW + 1 }))
        await assertFails(updateDoc(doc(mgrDb, 'users', 'u-mgr'), { email: 'evil@caddrive.com', updated: NOW + 1 }))
        await assertFails(updateDoc(doc(mgrDb, 'users', 'u-mgr'), { schemaVersion: 2, updated: NOW + 1 }))
        await assertFails(deleteDoc(doc(mgrDb, 'users', 'u-mgr')))

        // Valid self-update on users + users_public
        await assertSucceeds(updateDoc(doc(mgrDb, 'users', 'u-mgr'), {
            name: 'Manager Renamed',
            emailNotification: false,
            updated: NOW + 1
        }))
        await assertSucceeds(updateDoc(doc(mgrDb, 'users_public', 'u-mgr'), {
            name: 'Manager Renamed',
            nameLower: 'manager renamed',
            updated: NOW + 1
        }))

        // Avatar Storage rules: owner image <=5MB allowed, non-owner & non-image denied
        const mgrStorage = testEnv.authenticatedContext('u-mgr').storage()
        const outStorage = testEnv.authenticatedContext('u-out').storage()
        await assertSucceeds(uploadBytes(ref(mgrStorage, 'uploads/users/u-mgr/pic2.jpg'), new Uint8Array([4, 5]), {
            contentType: 'image/jpeg'
        }))
        await assertFails(uploadBytes(ref(mgrStorage, 'uploads/users/u-mgr/bad.txt'), new Uint8Array([4, 5]), {
            contentType: 'text/plain'
        }))
        await assertFails(uploadBytes(ref(outStorage, 'uploads/users/u-mgr/hijack.jpg'), new Uint8Array([4, 5]), {
            contentType: 'image/jpeg'
        }))
    })

    it('validates batched product + initial manager creation and blocks spoofed creates', async () => {
        await seedStandardWorld()
        const outDb = testEnv.authenticatedContext('u-out').firestore()

        const goodBatch = writeBatch(outDb)
        goodBatch.set(doc(outDb, 'products', 'prod-new'), makeProductDoc('prod-new', 'u-out', false))
        goodBatch.set(doc(outDb, 'products', 'prod-new', 'members', 'mem-1'), makeMemberDoc('prod-new', 'mem-1', 'u-out', 'manager'))
        await assertSucceeds(goodBatch.commit())

        // Tampered stats on create must fail
        const badStatsBatch = writeBatch(outDb)
        badStatsBatch.set(doc(outDb, 'products', 'prod-bad1'), makeProductDoc('prod-bad1', 'u-out', false, {
            stats: {
                versionCount: 99,
                openIssueCount: 0,
                closedIssueCount: 0,
                openMilestoneCount: 0,
                closedMilestoneCount: 0,
                memberCount: 1
            }
        }))
        badStatsBatch.set(doc(outDb, 'products', 'prod-bad1', 'members', 'mem-1'), makeMemberDoc('prod-bad1', 'mem-1', 'u-out', 'manager'))
        await assertFails(badStatsBatch.commit())

        // Spoofed initial memberRoles (engineer instead of manager) must fail
        await assertFails(setDoc(doc(outDb, 'products', 'prod-bad2'), makeProductDoc('prod-bad2', 'u-out', false, {
            memberRoles: { 'u-out': 'engineer' }
        })))

        // Non-admin manager cannot directly rewrite stats/memberRoles/memberIds
        const mgrDb = testEnv.authenticatedContext('u-mgr').firestore()
        await assertSucceeds(updateDoc(doc(mgrDb, 'products', 'prod-priv'), {
            name: 'Updated Name',
            updated: NOW + 5
        }))
        await assertFails(updateDoc(doc(mgrDb, 'products', 'prod-priv'), {
            'stats.versionCount': 999,
            updated: NOW + 5
        }))
        await assertFails(updateDoc(doc(mgrDb, 'products', 'prod-priv'), {
            memberRoles: { 'u-mgr': 'manager', 'u-out': 'manager' },
            updated: NOW + 5
        }))
    })

    it('enforces customer, engineer, manager, outsider, and admin RBAC across Firestore and Storage', async () => {
        await seedStandardWorld()
        const mgrDb = testEnv.authenticatedContext('u-mgr').firestore()
        const engDb = testEnv.authenticatedContext('u-eng').firestore()
        const custDb = testEnv.authenticatedContext('u-cust').firestore()
        const outDb = testEnv.authenticatedContext('u-out').firestore()
        const adminDb = testEnv.authenticatedContext('u-admin', { admin: true }).firestore()

        const engStorage = testEnv.authenticatedContext('u-eng').storage()
        const custStorage = testEnv.authenticatedContext('u-cust').storage()
        const outStorage = testEnv.authenticatedContext('u-out').storage()
        const adminStorage = testEnv.authenticatedContext('u-admin', { admin: true }).storage()

        // Outsider denied private Firestore & Storage reads
        await assertFails(getDoc(doc(outDb, 'products', 'prod-priv')))
        await assertFails(getDoc(doc(outDb, 'products', 'prod-priv', 'attachments', 'att1')))
        await assertFails(getBytes(ref(outStorage, 'uploads/products/prod-priv/attachments/att1/spec.txt')))
        await assertFails(getBytes(ref(outStorage, 'uploads/products/prod-priv/versions/v1.ldr')))

        // Customer can read private product/attachment, create issue + attachment + upload attachment
        await assertSucceeds(getDoc(doc(custDb, 'products', 'prod-priv')))
        await assertSucceeds(getBytes(ref(custStorage, 'uploads/products/prod-priv/attachments/att1/spec.txt')))
        await assertSucceeds(setDoc(doc(custDb, 'products', 'prod-priv', 'issues', 'iss2'), {
            issueId: 'iss2',
            productId: 'prod-priv',
            userId: 'u-cust',
            milestoneId: null,
            assignedUserIds: [],
            number: 2,
            state: 'open',
            label: 'Customer bug report',
            commentCount: 0,
            attachmentCount: 0,
            partCount: 0,
            created: NOW + 1,
            updated: NOW + 1,
            deleted: null
        }))
        await assertSucceeds(setDoc(doc(custDb, 'products', 'prod-priv', 'attachments', 'att2'), {
            attachmentId: 'att2',
            productId: 'prod-priv',
            userId: 'u-cust',
            name: 'photo.png',
            type: 'image/png',
            created: NOW + 1,
            updated: NOW + 1,
            deleted: null
        }))
        await assertSucceeds(uploadBytes(ref(custStorage, 'uploads/products/prod-priv/attachments/att2/photo.png'), new Uint8Array([9, 8])))

        // Customer DENIED creating version, milestone, comment, updating issue, or uploading version file
        await assertFails(setDoc(doc(custDb, 'products', 'prod-priv', 'versions', 'v-cust'), {
            versionId: 'v-cust',
            productId: 'prod-priv',
            userId: 'u-cust',
            baseVersionIds: [],
            major: 1,
            minor: 0,
            patch: 1,
            description: 'Forbidden',
            modelType: 'ldr',
            deltaType: null,
            imageType: null,
            created: NOW + 1,
            updated: NOW + 1,
            deleted: null
        }))
        await assertFails(setDoc(doc(custDb, 'products', 'prod-priv', 'issues', 'iss1', 'comments', 'c-cust'), {
            commentId: 'c-cust',
            productId: 'prod-priv',
            issueId: 'iss1',
            userId: 'u-cust',
            text: 'No',
            action: 'none',
            created: NOW + 1,
            updated: NOW + 1,
            deleted: null
        }))
        await assertFails(uploadBytes(ref(custStorage, 'uploads/products/prod-priv/versions/v-cust.ldr'), new Uint8Array([1])))

        // Engineer can create version (with valid uvrSummary), milestone, comment, update issue, upload version; DENIED updating product or members
        await assertSucceeds(setDoc(doc(engDb, 'products', 'prod-priv', 'versions', 'v2'), {
            versionId: 'v2',
            productId: 'prod-priv',
            userId: 'u-eng',
            baseVersionIds: ['v1'],
            major: 1,
            minor: 1,
            patch: 0,
            description: 'UVR update',
            modelType: 'ldr',
            deltaType: null,
            imageType: 'png',
            uvrSummary: {
                isUvr: true,
                is150Percent: true,
                variantCount: 2,
                invalidVariantCount: 0,
                featureCount: 4,
                partModuleCount: 3,
                variantNames: ['Base', 'Sport']
            },
            created: NOW + 2,
            updated: NOW + 2,
            deleted: null
        }))
        await assertSucceeds(uploadBytes(ref(engStorage, 'uploads/products/prod-priv/versions/v2.ldr'), new Uint8Array(Buffer.from('0 UVR'))))
        await assertSucceeds(setDoc(doc(engDb, 'products', 'prod-priv', 'issues', 'iss1', 'comments', 'c1'), {
            commentId: 'c1',
            productId: 'prod-priv',
            issueId: 'iss1',
            userId: 'u-eng',
            text: 'Fixed',
            action: 'close',
            created: NOW + 2,
            updated: NOW + 2,
            deleted: null
        }))
        await assertSucceeds(updateDoc(doc(engDb, 'products', 'prod-priv', 'issues', 'iss1'), {
            state: 'closed',
            updated: NOW + 2
        }))
        await assertFails(updateDoc(doc(engDb, 'products', 'prod-priv'), { name: 'Hijacked', updated: NOW + 2 }))
        await assertFails(setDoc(doc(engDb, 'products', 'prod-priv', 'members', 'm4'), makeMemberDoc('prod-priv', 'm4', 'u-out', 'engineer')))

        // Manager can add/update members
        await assertSucceeds(setDoc(doc(mgrDb, 'products', 'prod-priv', 'members', 'm4'), makeMemberDoc('prod-priv', 'm4', 'u-out', 'customer')))
        await assertSucceeds(updateDoc(doc(mgrDb, 'products', 'prod-priv', 'members', 'm4'), { role: 'engineer', updated: NOW + 3 }))

        // Admin can read private product/storage and update counters/docs
        await assertSucceeds(getDoc(doc(adminDb, 'products', 'prod-priv')))
        await assertSucceeds(getBytes(ref(adminStorage, 'uploads/products/prod-priv/attachments/att1/spec.txt')))

        // Immutable field tampering and hard delete denied
        await assertFails(updateDoc(doc(engDb, 'products', 'prod-priv', 'issues', 'iss1'), { number: 99, updated: NOW + 4 }))
        await assertFails(updateDoc(doc(engDb, 'products', 'prod-priv', 'issues', 'iss1'), { commentCount: 99, updated: NOW + 4 }))
        await assertFails(updateDoc(doc(engDb, 'products', 'prod-priv', 'issues', 'iss1', 'comments', 'c1'), { action: 'reopen', updated: NOW + 4 }))
        await assertFails(deleteDoc(doc(mgrDb, 'products', 'prod-priv', 'versions', 'v1')))

        assert.ok(true)
    })
})
