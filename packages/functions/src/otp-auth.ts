export interface OtpAuthUser {
    uid: string
    email?: string
    displayName?: string
}

export interface OtpUserDoc {
    id: string
    data: Record<string, unknown>
}

export interface OtpAuthStore {
    getUserById(uid: string): Promise<Record<string, unknown> | null>
    getPublicUserById(uid: string): Promise<Record<string, unknown> | null>
    findActiveUsersByEmail(email: string): Promise<OtpUserDoc[]>
    writeUserBundle(input: {
        uid: string
        userRecord: Record<string, unknown>
        publicRecord: Record<string, unknown>
        deleteOrphanIds: string[]
    }): Promise<void>
}

export interface OtpAuthProvider {
    getUserByEmail(email: string): Promise<OtpAuthUser | null>
    createUser(input: {
        uid: string
        email: string
        emailVerified: boolean
        displayName?: string
    }): Promise<OtpAuthUser>
    setCustomUserClaims(uid: string, claims: { admin: boolean }): Promise<void>
    createCustomToken(uid: string, claims: { admin: boolean }): Promise<string>
}

export interface ResolveVerifiedOtpUserDeps {
    email: string
    store: OtpAuthStore
    auth: OtpAuthProvider
    generateId: () => string
    now?: () => number
    schemaVersion?: number
}

export interface ResolveVerifiedOtpUserResult {
    uid: string
    customToken: string
    user: Record<string, unknown>
}

const DEFAULT_SCHEMA_VERSION = 1

function getAuthErrorCode(err: unknown): string {
    if (!err || typeof err !== 'object') {
        return ''
    }
    const record = err as Record<string, unknown>
    if (typeof record['code'] === 'string') {
        return record['code']
    }
    const errorInfo = record['errorInfo']
    if (errorInfo && typeof errorInfo === 'object') {
        const infoCode = (errorInfo as Record<string, unknown>)['code']
        if (typeof infoCode === 'string') {
            return infoCode
        }
    }
    return ''
}

async function tryGetAuthUserByEmail(auth: OtpAuthProvider, email: string): Promise<OtpAuthUser | null> {
    try {
        return await auth.getUserByEmail(email)
    } catch (err) {
        if (getAuthErrorCode(err) === 'auth/user-not-found') {
            return null
        }
        throw err
    }
}

function scoreProfileCompleteness(data: Record<string, unknown>): number {
    const hasName = typeof data['name'] === 'string' && data['name'].trim().length > 0
    if (Boolean(data['consent']) && hasName) {
        return 2
    }
    if (data['name'] != null || data['consent'] === true) {
        return 1
    }
    return 0
}

function isIncompleteOrphanDoc(doc: OtpUserDoc, canonicalUid: string): boolean {
    if (doc.id === canonicalUid) {
        return false
    }
    return doc.data['name'] == null && !doc.data['consent']
}

function pickBestUserDoc(docs: OtpUserDoc[]): OtpUserDoc | null {
    if (docs.length === 0) {
        return null
    }
    const sorted = [...docs].sort((a, b) => {
        const scoreDiff = scoreProfileCompleteness(b.data) - scoreProfileCompleteness(a.data)
        if (scoreDiff !== 0) {
            return scoreDiff
        }
        const adminDiff = Number(Boolean(b.data['admin'])) - Number(Boolean(a.data['admin']))
        if (adminDiff !== 0) {
            return adminDiff
        }
        return Number(a.data['created'] || 0) - Number(b.data['created'] || 0)
    })
    return sorted[0] ?? null
}

function buildDefaultUserRecord(
    uid: string,
    email: string,
    timestamp: number,
    schemaVersion: number
): Record<string, unknown> {
    return {
        userId: uid,
        email,
        name: null,
        pictureId: null,
        consent: false,
        emailNotification: true,
        admin: false,
        created: timestamp,
        updated: timestamp,
        deleted: null,
        schemaVersion
    }
}

function buildMigratedUserRecord(
    uid: string,
    email: string,
    source: Record<string, unknown>,
    timestamp: number,
    schemaVersion: number
): Record<string, unknown> {
    return {
        userId: uid,
        email: typeof source['email'] === 'string' && source['email'] ? source['email'] : email,
        name: typeof source['name'] === 'string' ? source['name'] : null,
        pictureId: typeof source['pictureId'] === 'string' ? source['pictureId'] : null,
        consent: source['consent'] != null ? Boolean(source['consent']) : false,
        emailNotification: source['emailNotification'] != null ? Boolean(source['emailNotification']) : true,
        admin: Boolean(source['admin']),
        created: Number(source['created'] || timestamp),
        updated: timestamp,
        deleted: null,
        schemaVersion: Number(source['schemaVersion'] || schemaVersion)
    }
}

export function buildPublicUserRecord(
    userRecord: Record<string, unknown>,
    schemaVersion = DEFAULT_SCHEMA_VERSION
): Record<string, unknown> {
    const userId = String(userRecord['userId'])
    const name = typeof userRecord['name'] === 'string' ? userRecord['name'] : null
    return {
        userId,
        name,
        nameLower: name ? name.toLowerCase() : null,
        pictureId: typeof userRecord['pictureId'] === 'string' ? userRecord['pictureId'] : null,
        created: Number(userRecord['created'] || 0),
        updated: Number(userRecord['updated'] || 0),
        deleted: userRecord['deleted'] ?? null,
        schemaVersion: Number(userRecord['schemaVersion'] || schemaVersion)
    }
}

async function resolveForExistingAuthUser(
    authUser: OtpAuthUser,
    email: string,
    store: OtpAuthStore,
    timestamp: number,
    schemaVersion: number
): Promise<{ uid: string; userRecord: Record<string, unknown> }> {
    const uid = authUser.uid
    const [existingUser, existingPublic] = await Promise.all([
        store.getUserById(uid),
        store.getPublicUserById(uid)
    ])

    if (existingUser) {
        const isDeleted = existingUser['deleted'] != null
        const needsPublicRepair = !existingPublic || existingPublic['deleted'] != null
        const normalizedUser: Record<string, unknown> = isDeleted
            ? {
                ...existingUser,
                userId: String(existingUser['userId'] || uid),
                email: typeof existingUser['email'] === 'string' && existingUser['email'] ? existingUser['email'] : email,
                deleted: null,
                updated: timestamp,
                schemaVersion: Number(existingUser['schemaVersion'] || schemaVersion)
            }
            : {
                ...existingUser,
                userId: String(existingUser['userId'] || uid),
                email: typeof existingUser['email'] === 'string' && existingUser['email'] ? existingUser['email'] : email
            }

        if (isDeleted || needsPublicRepair || existingUser['userId'] == null) {
            await store.writeUserBundle({
                uid,
                userRecord: normalizedUser,
                publicRecord: buildPublicUserRecord(normalizedUser, schemaVersion),
                deleteOrphanIds: []
            })
        }

        return { uid, userRecord: normalizedUser }
    }

    const activeEmailDocs = await store.findActiveUsersByEmail(email)
    const bestDoc = pickBestUserDoc(activeEmailDocs)
    const hasCompleteLegacy = bestDoc != null && scoreProfileCompleteness(bestDoc.data) >= 1
    const deleteOrphanIds = activeEmailDocs
        .filter(doc => isIncompleteOrphanDoc(doc, uid))
        .map(doc => doc.id)

    const userRecord = hasCompleteLegacy && bestDoc
        ? buildMigratedUserRecord(uid, email, bestDoc.data, timestamp, schemaVersion)
        : buildDefaultUserRecord(uid, email, timestamp, schemaVersion)

    await store.writeUserBundle({
        uid,
        userRecord,
        publicRecord: buildPublicUserRecord(userRecord, schemaVersion),
        deleteOrphanIds
    })

    return { uid, userRecord }
}

export async function resolveVerifiedOtpUser(
    deps: ResolveVerifiedOtpUserDeps
): Promise<ResolveVerifiedOtpUserResult> {
    const email = deps.email.trim().toLowerCase()
    const timestamp = (deps.now ?? Date.now)()
    const schemaVersion = deps.schemaVersion ?? DEFAULT_SCHEMA_VERSION

    let resolved: { uid: string; userRecord: Record<string, unknown> }
    const existingAuthUser = await tryGetAuthUserByEmail(deps.auth, email)

    if (existingAuthUser) {
        resolved = await resolveForExistingAuthUser(
            existingAuthUser,
            email,
            deps.store,
            timestamp,
            schemaVersion
        )
    } else {
        const activeEmailDocs = await deps.store.findActiveUsersByEmail(email)
        const bestDoc = pickBestUserDoc(activeEmailDocs)

        if (bestDoc) {
            const uid = String(bestDoc.data['userId'] || bestDoc.id)
            const displayName = typeof bestDoc.data['name'] === 'string' && bestDoc.data['name'].trim().length > 0
                ? bestDoc.data['name']
                : undefined

            let createdOrRaced = false
            try {
                await deps.auth.createUser({
                    uid,
                    email,
                    emailVerified: true,
                    ...(displayName ? { displayName } : {})
                })
                createdOrRaced = true
            } catch (err) {
                if (getAuthErrorCode(err) !== 'auth/email-already-exists') {
                    throw err
                }
            }

            if (createdOrRaced) {
                const userRecord: Record<string, unknown> = {
                    ...bestDoc.data,
                    userId: uid,
                    email: typeof bestDoc.data['email'] === 'string' && bestDoc.data['email'] ? bestDoc.data['email'] : email
                }
                const existingPublic = await deps.store.getPublicUserById(uid)
                const deleteOrphanIds = activeEmailDocs
                    .filter(doc => isIncompleteOrphanDoc(doc, uid))
                    .map(doc => doc.id)
                if (!existingPublic || existingPublic['deleted'] != null || bestDoc.data['userId'] == null || deleteOrphanIds.length > 0) {
                    await storeWriteWithFallback(deps.store, uid, userRecord, deleteOrphanIds, schemaVersion)
                }
                resolved = { uid, userRecord }
            } else {
                const racedAuthUser = await tryGetAuthUserByEmail(deps.auth, email)
                if (!racedAuthUser) {
                    throw new Error(`Auth email "${email}" reported as existing but lookup returned null`)
                }
                resolved = await resolveForExistingAuthUser(
                    racedAuthUser,
                    email,
                    deps.store,
                    timestamp,
                    schemaVersion
                )
            }
        } else {
            const uid = deps.generateId()
            let createdNewUser = false
            try {
                await deps.auth.createUser({
                    uid,
                    email,
                    emailVerified: true
                })
                createdNewUser = true
            } catch (err) {
                if (getAuthErrorCode(err) !== 'auth/email-already-exists') {
                    throw err
                }
            }

            if (createdNewUser) {
                const userRecord = buildDefaultUserRecord(uid, email, timestamp, schemaVersion)
                await storeWriteWithFallback(deps.store, uid, userRecord, [], schemaVersion)
                resolved = { uid, userRecord }
            } else {
                const racedAuthUser = await tryGetAuthUserByEmail(deps.auth, email)
                if (!racedAuthUser) {
                    throw new Error(`Auth email "${email}" reported as existing but lookup returned null`)
                }
                resolved = await resolveForExistingAuthUser(
                    racedAuthUser,
                    email,
                    deps.store,
                    timestamp,
                    schemaVersion
                )
            }
        }
    }

    const isAdmin = Boolean(resolved.userRecord['admin'])
    await deps.auth.setCustomUserClaims(resolved.uid, { admin: isAdmin })
    const customToken = await deps.auth.createCustomToken(resolved.uid, { admin: isAdmin })

    return {
        uid: resolved.uid,
        customToken,
        user: resolved.userRecord
    }
}

async function storeWriteWithFallback(
    store: OtpAuthStore,
    uid: string,
    userRecord: Record<string, unknown>,
    deleteOrphanIds: string[],
    schemaVersion: number
): Promise<void> {
    await store.writeUserBundle({
        uid,
        userRecord,
        publicRecord: buildPublicUserRecord(userRecord, schemaVersion),
        deleteOrphanIds
    })
}
