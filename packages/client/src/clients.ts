import { onAuthStateChanged, signInWithCustomToken, signOut } from 'firebase/auth'
import {
    collection,
    doc,
    getDoc,
    getDocs,
    limit,
    orderBy,
    query,
    setDoc,
    updateDoc,
    where,
    writeBatch
} from 'firebase/firestore'
import { httpsCallable } from 'firebase/functions'
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage'
import shortid from 'shortid'

import {
    AttachmentCreate,
    AttachmentREST,
    AttachmentRead,
    AttachmentUpdate,
    CommentCreate,
    CommentPreviewRef,
    CommentPreviewUpload,
    CommentREST,
    CommentRead,
    CommentUpdate,
    DeleteAccountResult,
    FileREST,
    IssueCreate,
    IssueREST,
    IssueRead,
    IssueUpdate,
    MemberCreate,
    MemberREST,
    MemberRead,
    MemberUpdate,
    MilestoneCreate,
    MilestoneREST,
    MilestoneRead,
    MilestoneUpdate,
    ModelType,
    ProductCreate,
    ProductREST,
    ProductRead,
    ProductUpdate,
    SimulationArtifactData,
    SimulationCommentCreate,
    SimulationCommentRead,
    SimulationCommentUpdate,
    SimulationCreate,
    SimulationREST,
    SimulationRead,
    TokenActivateRequest,
    TokenActivateResponse,
    TokenCreateRequest,
    TokenCreateResponse,
    TokenREST,
    TokenRefreshResponse,
    UserREST,
    UserRead,
    UserUpdate,
    VersionCreate,
    VersionREST,
    VersionRead,
    VersionUpdate
} from 'productboard-common'
import {
    CustomLDrawModel,
    parseUvrModel,
    validateUvrSelection
} from 'productboard-ldraw'

import {
    CacheAPI,
    UvrVersionSummary,
    getCachedVersionUvrSummary,
    mapAttachmentDoc,
    mapCommentDoc,
    mapIssueDoc,
    mapMemberDoc,
    mapMilestoneDoc,
    mapProductDoc,
    mapSimulationCommentDoc,
    mapSimulationDoc,
    mapUserDoc,
    mapVersionDoc,
    registerFileProductHint,
    resolveStoragePath,
    setCachedVersionUvrSummary
} from './cache'
import { ensureFirebase, getFunctionsEndpoint } from './firebase'
import { packLDrawTextClient } from './ldraw'
import {
    deserializeSimulationArtifact,
    normalizeSimulationSummary,
    serializeSimulationArtifact
} from './simulation'

const SCHEMA_VERSION = 1

async function isCurrentUserAdmin(): Promise<boolean> {
    const runtime = await ensureFirebase()
    const user = runtime.auth.currentUser
    if (!user) {
        return false
    }
    const result = await user.getIdTokenResult().catch(() => null)
    return Boolean(result?.claims['admin'])
}

async function requireUid(): Promise<string> {
    const runtime = await ensureFirebase()
    if (!runtime.auth.currentUser) {
        throw new Error('Authentication required')
    }
    return runtime.auth.currentUser.uid
}

async function resizeAvatarJpeg(file: File): Promise<Blob> {
    if (typeof document === 'undefined' || typeof createImageBitmap === 'undefined') {
        return file
    }
    const bitmap = await createImageBitmap(file)
    const size = Math.min(bitmap.width, bitmap.height)
    const sx = Math.floor((bitmap.width - size) / 2)
    const sy = Math.floor((bitmap.height - size) / 2)
    const canvas = document.createElement('canvas')
    canvas.width = 128
    canvas.height = 128
    const ctx = canvas.getContext('2d')
    if (!ctx) {
        bitmap.close()
        return file
    }
    ctx.drawImage(bitmap, sx, sy, size, size, 0, 0, 128, 128)
    bitmap.close()
    return new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(blob => {
            if (blob) {
                resolve(blob)
            } else {
                reject(new Error('Failed to encode avatar image'))
            }
        }, 'image/jpeg', 0.9)
    })
}

function resolveModelType(file: Blob): ModelType {
    const type = file.type || ''
    if (type === 'application/x-ldraw') {
        return 'ldr'
    }
    if (type === 'application/x-ldraw-model') {
        return 'ldraw-model'
    }
    if (type === 'application/x-ldraw-delta') {
        return 'ldraw-model'
    }
    const named = file as { name?: string }
    const name = named.name || ''
    const ext = name.includes('.') ? name.substring(name.lastIndexOf('.') + 1) : ''
    const validTypes: ModelType[] = ['dae', 'stl', 'ply', 'fbx', 'glb', 'ldr', 'mpd', 'ldraw-model', 'FCStd', 'stp', 'step']
    const matched = validTypes.find(candidate => candidate.toLowerCase() === ext.toLowerCase())
    if (!matched) {
        throw new Error(`Unsupported model type: ${name || type}`)
    }
    return matched
}

function computeUvrSummaryFromText(text: string, modelType: ModelType): UvrVersionSummary | null {
    if (modelType !== 'ldr' && modelType !== 'mpd' && modelType !== 'ldraw-model') {
        return null
    }
    const emptySummary: UvrVersionSummary = {
        isUvr: false,
        is150Percent: false,
        variantCount: 0,
        invalidVariantCount: 0,
        featureCount: 0,
        partModuleCount: 0,
        variantNames: []
    }
    try {
        if (modelType !== 'ldraw-model' && !/\b(?:ct|ft|pt)_/i.test(text)) {
            return emptySummary
        }
        if (modelType === 'ldraw-model' && !text.includes('ct_') && !text.includes('ft_') && !text.includes('pt_')) {
            return emptySummary
        }
        const uvr = modelType === 'ldraw-model'
            ? parseUvrModel(JSON.parse(text) as CustomLDrawModel)
            : parseUvrModel(text)
        if (!uvr.isUvrModel) {
            return emptySummary
        }
        let invalidVariantCount = 0
        for (const cfg of uvr.configurations) {
            if (!validateUvrSelection(uvr, cfg.id).valid) {
                invalidVariantCount++
            }
        }
        return {
            isUvr: true,
            is150Percent: uvr.is150Percent,
            variantCount: uvr.configurations.length,
            invalidVariantCount,
            featureCount: Object.keys(uvr.features).length,
            partModuleCount: Object.keys(uvr.parts).length,
            variantNames: uvr.configurations.map(cfg => cfg.name)
        }
    } catch {
        return null
    }
}

export const AuthSession = {
    async init(): Promise<void> {
        await ensureFirebase()
    },

    onSessionChanged(callback: (user: UserRead | null) => void): () => void {
        let active = true
        let unsub: (() => void) | null = null
        void ensureFirebase().then(runtime => {
            if (!active) {
                return
            }
            unsub = onAuthStateChanged(runtime.auth, async fbUser => {
                if (!fbUser) {
                    callback(null)
                    return
                }
                try {
                    const user = await UserClient.getUser(fbUser.uid)
                    callback(user)
                } catch {
                    callback(null)
                }
            })
        })
        return () => {
            active = false
            if (unsub) {
                unsub()
            }
        }
    },

    async signOut(): Promise<void> {
        const runtime = await ensureFirebase()
        await signOut(runtime.auth)
        CacheAPI.clear()
    }
}

export const KeyClient = {
    async getPublicJWK(): Promise<Record<string, unknown>> {
        return {}
    }
}

export interface TokenActivateWithUserResponse extends TokenActivateResponse {
    user?: UserRead
}

export const TokenClient: Omit<TokenREST, 'activateToken'> & {
    activateToken(tokenId: string, request: TokenActivateRequest): Promise<TokenActivateWithUserResponse>
} = {
    async createToken(request: TokenCreateRequest): Promise<TokenCreateResponse> {
        const runtime = await ensureFirebase()
        const response = await fetch(getFunctionsEndpoint('requestEmailOtp', runtime), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(request)
        })
        const payload = (await response.json().catch(() => ({}))) as { tokenId?: string; error?: string }
        if (!response.ok || !payload.tokenId) {
            throw new Error(payload.error || `Failed to create OTP token (${response.status})`)
        }
        return { tokenId: payload.tokenId }
    },

    async activateToken(tokenId: string, request: TokenActivateRequest): Promise<TokenActivateWithUserResponse> {
        const runtime = await ensureFirebase()
        const response = await fetch(getFunctionsEndpoint('verifyEmailOtp', runtime), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ tokenId, code: request.code })
        })
        const payload = (await response.json().catch(() => ({}))) as {
            customToken?: string
            user?: UserRead
            error?: string
        }
        if (!response.ok || !payload.customToken) {
            const err = new Error(payload.error || `Verification failed (${response.status})`) as Error & {
                response?: { status: number }
            }
            err.response = { status: response.status }
            throw err
        }
        const credential = await signInWithCustomToken(runtime.auth, payload.customToken)
        const jwt = await credential.user.getIdToken(true)
        if (payload.user) {
            CacheAPI.putUser(payload.user)
        }
        return { jwt, user: payload.user }
    },

    async refreshToken(): Promise<TokenRefreshResponse> {
        const runtime = await ensureFirebase()
        const current = runtime.auth.currentUser
        if (!current) {
            throw new Error('No authenticated Firebase user')
        }
        const jwt = await current.getIdToken(true)
        return { jwt }
    }
}

export const UserClient: UserREST<UserUpdate, File> = {
    async findUsers(productId?: string, queryStr?: string): Promise<UserRead[]> {
        const runtime = await ensureFirebase()
        const usersSnap = await getDocs(
            query(
                collection(runtime.db, 'users_public'),
                where('deleted', '==', null),
                orderBy('updated', 'desc'),
                limit(100)
            )
        )
        const existingMemberIds = new Set<string>()
        if (productId) {
            const membersSnap = await getDocs(
                query(collection(runtime.db, 'products', productId, 'members'), where('deleted', '==', null))
            ).catch(() => null)
            if (membersSnap) {
                for (const memberDoc of membersSnap.docs) {
                    const memberData = memberDoc.data() as Record<string, unknown>
                    if (memberData['userId']) {
                        existingMemberIds.add(String(memberData['userId']))
                    }
                }
            }
        }
        const needle = (queryStr || '').trim().toLowerCase()
        const currentUid = runtime.auth.currentUser?.uid
        const result: UserRead[] = []
        for (const docSnap of usersSnap.docs) {
            const data = docSnap.data() as Record<string, unknown>
            const user = mapUserDoc(data, currentUid === data['userId'])
            if (productId && existingMemberIds.has(user.userId)) {
                continue
            }
            if (needle && !(user.name || '').toLowerCase().includes(needle)) {
                continue
            }
            result.push(user)
            if (result.length >= 50) {
                break
            }
        }
        return result
    },

    async getUser(userId: string): Promise<UserRead> {
        const runtime = await ensureFirebase()
        const currentUid = runtime.auth.currentUser?.uid
        const isAdmin = await isCurrentUserAdmin()
        const readPrivate = currentUid === userId || isAdmin
        if (readPrivate) {
            const snap = await getDoc(doc(runtime.db, 'users', userId))
            if (snap.exists()) {
                const user = mapUserDoc(snap.data() as Record<string, unknown>, true)
                return CacheAPI.putUser(user)
            }
        }
        const pubSnap = await getDoc(doc(runtime.db, 'users_public', userId))
        if (!pubSnap.exists()) {
            throw new Error(`User not found: ${userId}`)
        }
        const user = mapUserDoc(pubSnap.data() as Record<string, unknown>, false)
        return CacheAPI.putUser(user)
    },

    async updateUser(userId: string, data: UserUpdate, file?: File): Promise<UserRead> {
        const runtime = await ensureFirebase()
        const currentRef = doc(runtime.db, 'users', userId)
        const currentSnap = await getDoc(currentRef)
        if (!currentSnap.exists()) {
            throw new Error(`User not found: ${userId}`)
        }
        const existing = mapUserDoc(currentSnap.data() as Record<string, unknown>, true)
        const updated = Date.now()
        let pictureId = existing.pictureId
        if (file && /^image\/(jpeg|png|bmp|tiff|gif)$/i.test(file.type)) {
            pictureId = shortid()
            const avatarBlob = await resizeAvatarJpeg(file)
            await uploadBytes(
                ref(runtime.storage, `uploads/users/${userId}/${pictureId}.jpg`),
                avatarBlob,
                { contentType: 'image/jpeg' }
            )
        }
        const batch = writeBatch(runtime.db)
        batch.update(currentRef, {
            updated,
            consent: Boolean(data.consent),
            name: data.name ?? null,
            emailNotification: Boolean(data.emailNotification),
            pictureId: pictureId ?? null
        })
        batch.update(doc(runtime.db, 'users_public', userId), {
            updated,
            name: data.name ?? null,
            nameLower: data.name ? data.name.toLowerCase() : null,
            pictureId: pictureId ?? null
        })
        await batch.commit()
        const updatedUser: UserRead = {
            ...existing,
            updated,
            consent: Boolean(data.consent),
            name: data.name ?? null,
            emailNotification: Boolean(data.emailNotification),
            pictureId: pictureId ?? null
        }
        return CacheAPI.putUser(updatedUser)
    },

    async deleteUser(userId: string): Promise<UserRead> {
        const runtime = await ensureFirebase()
        const currentRef = doc(runtime.db, 'users', userId)
        const currentSnap = await getDoc(currentRef)
        if (!currentSnap.exists()) {
            throw new Error(`User not found: ${userId}`)
        }
        const existing = mapUserDoc(currentSnap.data() as Record<string, unknown>, true)
        const deleted = Date.now()
        const batch = writeBatch(runtime.db)
        batch.update(currentRef, { deleted, updated: deleted })
        batch.update(doc(runtime.db, 'users_public', userId), { deleted, updated: deleted })
        await batch.commit()
        return CacheAPI.putUser({ ...existing, deleted, updated: deleted })
    },

    async deleteAccount(): Promise<DeleteAccountResult> {
        const runtime = await ensureFirebase()
        if (!runtime.auth.currentUser) {
            throw new Error('Authentication required')
        }
        const callable = httpsCallable<undefined, DeleteAccountResult>(runtime.functions, 'deleteAccount')
        const response = await callable()
        await signOut(runtime.auth).catch(() => undefined)
        CacheAPI.clear()
        return response.data
    }
}

export const ProductClient: ProductREST = {
    async findProducts(_public?: 'true' | 'false'): Promise<ProductRead[]> {
        const runtime = await ensureFirebase()
        const uid = runtime.auth.currentUser?.uid
        const admin = await isCurrentUserAdmin()
        const productsRef = collection(runtime.db, 'products')

        const docsMap = new Map<string, ProductRead>()
        const collectSnap = (snap: Awaited<ReturnType<typeof getDocs>>) => {
            for (const d of snap.docs) {
                const product = mapProductDoc(d.data() as Record<string, unknown>)
                docsMap.set(product.productId, product)
            }
        }

        if (_public === 'true' || (!uid && !_public)) {
            collectSnap(await getDocs(query(productsRef, where('public', '==', true), where('deleted', '==', null), orderBy('updated', 'desc'), limit(50))))
        } else if (_public === 'false') {
            if (!uid) {
                return []
            }
            if (admin) {
                collectSnap(await getDocs(query(productsRef, where('public', '==', false), where('deleted', '==', null), orderBy('updated', 'desc'), limit(50))))
            } else {
                collectSnap(await getDocs(query(productsRef, where('memberIds', 'array-contains', uid), where('public', '==', false), where('deleted', '==', null), orderBy('updated', 'desc'), limit(50))))
            }
        } else if (admin) {
            collectSnap(await getDocs(query(productsRef, where('deleted', '==', null), orderBy('updated', 'desc'), limit(50))))
        } else {
            const [pubSnap, memSnap] = await Promise.all([
                getDocs(query(productsRef, where('public', '==', true), where('deleted', '==', null), orderBy('updated', 'desc'), limit(50))),
                getDocs(query(productsRef, where('memberIds', 'array-contains', uid), where('deleted', '==', null), orderBy('updated', 'desc'), limit(50)))
            ])
            collectSnap(pubSnap)
            collectSnap(memSnap)
        }

        return Array.from(docsMap.values())
            .sort((a, b) => b.updated - a.updated)
            .slice(0, 50)
            .map(p => CacheAPI.putProduct(p))
    },

    async addProduct(data: ProductCreate): Promise<ProductRead> {
        const runtime = await ensureFirebase()
        const userId = await requireUid()
        const productId = shortid()
        const memberId = shortid()
        const created = Date.now()

        const productDoc = {
            productId,
            userId,
            name: data.name,
            description: data.description,
            public: Boolean(data.public),
            created,
            updated: created,
            deleted: null as number | null,
            memberIds: [userId],
            memberRoles: { [userId]: 'manager' },
            stats: {
                versionCount: 0,
                openIssueCount: 0,
                closedIssueCount: 0,
                openMilestoneCount: 0,
                closedMilestoneCount: 0,
                memberCount: 1
            },
            schemaVersion: SCHEMA_VERSION
        }

        const memberDoc = {
            memberId,
            productId,
            userId,
            invitedByUserId: userId,
            role: 'manager' as const,
            created,
            updated: created,
            deleted: null as number | null
        }

        const batch = writeBatch(runtime.db)
        batch.set(doc(runtime.db, 'products', productId), productDoc)
        batch.set(doc(runtime.db, 'products', productId, 'members', memberId), memberDoc)
        await batch.commit()

        CacheAPI.putMember(mapMemberDoc(memberDoc))
        return CacheAPI.putProduct(mapProductDoc(productDoc))
    },

    async getProduct(productId: string): Promise<ProductRead> {
        const runtime = await ensureFirebase()
        const snap = await getDoc(doc(runtime.db, 'products', productId))
        if (!snap.exists()) {
            throw new Error(`Product not found: ${productId}`)
        }
        return CacheAPI.putProduct(mapProductDoc(snap.data() as Record<string, unknown>))
    },

    async updateProduct(productId: string, data: ProductUpdate): Promise<ProductRead> {
        const runtime = await ensureFirebase()
        const productRef = doc(runtime.db, 'products', productId)
        const updated = Date.now()
        await updateDoc(productRef, {
            name: data.name,
            description: data.description,
            public: Boolean(data.public),
            updated
        })
        const snap = await getDoc(productRef)
        return CacheAPI.putProduct(mapProductDoc(snap.data() as Record<string, unknown>))
    },

    async deleteProduct(productId: string): Promise<ProductRead> {
        const runtime = await ensureFirebase()
        const productRef = doc(runtime.db, 'products', productId)
        const deleted = Date.now()
        await updateDoc(productRef, { deleted, updated: deleted })
        const snap = await getDoc(productRef)
        return CacheAPI.putProduct(mapProductDoc(snap.data() as Record<string, unknown>))
    }
}

export const MemberClient: MemberREST = {
    async findMembers(productId: string): Promise<MemberRead[]> {
        const runtime = await ensureFirebase()
        const snap = await getDocs(
            query(collection(runtime.db, 'products', productId, 'members'), where('deleted', '==', null), orderBy('created', 'asc'))
        )
        return snap.docs.map(d => CacheAPI.putMember(mapMemberDoc(d.data() as Record<string, unknown>)))
    },

    async addMember(productId: string, data: MemberCreate): Promise<MemberRead> {
        const runtime = await ensureFirebase()
        const actorUid = await requireUid()
        const memberId = shortid()
        const created = Date.now()
        const memberDoc = {
            memberId,
            productId,
            userId: data.userId,
            invitedByUserId: actorUid,
            role: data.role,
            created,
            updated: created,
            deleted: null as number | null
        }
        await setDoc(doc(runtime.db, 'products', productId, 'members', memberId), memberDoc)
        return CacheAPI.putMember(mapMemberDoc(memberDoc))
    },

    async getMember(productId: string, memberId: string): Promise<MemberRead> {
        const runtime = await ensureFirebase()
        const snap = await getDoc(doc(runtime.db, 'products', productId, 'members', memberId))
        if (!snap.exists()) {
            throw new Error(`Member not found: ${memberId}`)
        }
        return CacheAPI.putMember(mapMemberDoc(snap.data() as Record<string, unknown>))
    },

    async updateMember(productId: string, memberId: string, data: MemberUpdate): Promise<MemberRead> {
        const runtime = await ensureFirebase()
        const memberRef = doc(runtime.db, 'products', productId, 'members', memberId)
        const updated = Date.now()
        await updateDoc(memberRef, { role: data.role, updated })
        const snap = await getDoc(memberRef)
        return CacheAPI.putMember(mapMemberDoc(snap.data() as Record<string, unknown>))
    },

    async deleteMember(productId: string, memberId: string): Promise<MemberRead> {
        const runtime = await ensureFirebase()
        const memberRef = doc(runtime.db, 'products', productId, 'members', memberId)
        const deleted = Date.now()
        await updateDoc(memberRef, { deleted, updated: deleted })
        const snap = await getDoc(memberRef)
        return CacheAPI.putMember(mapMemberDoc(snap.data() as Record<string, unknown>))
    }
}

export const VersionClient: VersionREST<VersionCreate, VersionUpdate, Blob, Blob | null, Blob | null> & {
    getUvrSummaries(productId: string): Promise<Record<string, UvrVersionSummary>>
} = {
    async findVersions(productId: string): Promise<VersionRead[]> {
        const runtime = await ensureFirebase()
        const snap = await getDocs(
            query(collection(runtime.db, 'products', productId, 'versions'), where('deleted', '==', null), orderBy('created', 'asc'))
        )
        return snap.docs.map(d => CacheAPI.putVersion(mapVersionDoc(d.data() as Record<string, unknown>)))
    },

    async getUvrSummaries(productId: string): Promise<Record<string, UvrVersionSummary>> {
        const runtime = await ensureFirebase()
        const snap = await getDocs(
            query(collection(runtime.db, 'products', productId, 'versions'), where('deleted', '==', null))
        )
        const result: Record<string, UvrVersionSummary> = {}
        for (const docSnap of snap.docs) {
            const data = docSnap.data() as Record<string, unknown>
            const version = mapVersionDoc(data)
            CacheAPI.putVersion(version)
            if (version.modelType !== 'ldr' && version.modelType !== 'mpd' && version.modelType !== 'ldraw-model') {
                continue
            }
            const stored = (data['uvrSummary'] as UvrVersionSummary | undefined) || getCachedVersionUvrSummary(version.versionId)
            if (stored) {
                result[version.versionId] = stored
                continue
            }
            try {
                const raw = await CacheAPI.loadFile(`${version.versionId}.${version.modelType}`, productId)
                const text = new TextDecoder().decode(raw)
                const computed = computeUvrSummaryFromText(text, version.modelType)
                if (computed) {
                    setCachedVersionUvrSummary(version.versionId, computed)
                    result[version.versionId] = computed
                }
            } catch {
                // Skip unreadable version model file
            }
        }
        return result
    },

    async addVersion(productId: string, data: VersionCreate, files: { model: Blob; delta: Blob | null; image: Blob | null }): Promise<VersionRead> {
        const runtime = await ensureFirebase()
        const userId = await requireUid()
        const versionId = shortid()
        const created = Date.now()
        const modelType = resolveModelType(files.model)
        const deltaType = files.delta ? 'ldraw-delta' as const : null
        const imageType = files.image ? 'png' as const : null

        let uvrSummary: UvrVersionSummary | null = null
        if (modelType === 'ldr' || modelType === 'mpd' || modelType === 'ldraw-model') {
            const modelText = await files.model.text()
            uvrSummary = computeUvrSummaryFromText(modelText, modelType)
            if (modelType === 'ldr') {
                try {
                    const packed = await packLDrawTextClient(modelText)
                    await uploadBytes(
                        ref(runtime.storage, `uploads/products/${productId}/versions/${versionId}-packed.ldr`),
                        new Blob([packed], { type: 'text/plain' }),
                        { contentType: 'text/plain' }
                    )
                } catch {
                    // Fallback to unpacked .ldr if a custom sub-part is not in index
                }
            }
        }

        await uploadBytes(
            ref(runtime.storage, `uploads/products/${productId}/versions/${versionId}.${modelType}`),
            files.model,
            { contentType: files.model.type || 'application/octet-stream' }
        )

        if (files.delta && deltaType) {
            await uploadBytes(
                ref(runtime.storage, `uploads/products/${productId}/versions/${versionId}.${deltaType}`),
                files.delta,
                { contentType: 'application/json' }
            )
        }

        if (files.image && imageType) {
            await uploadBytes(
                ref(runtime.storage, `uploads/products/${productId}/versions/${versionId}.${imageType}`),
                files.image,
                { contentType: 'image/png' }
            )
        }

        const versionDoc: Record<string, unknown> = {
            versionId,
            productId,
            userId,
            baseVersionIds: data.baseVersionIds || [],
            major: Number(data.major || 0),
            minor: Number(data.minor || 0),
            patch: Number(data.patch || 0),
            description: data.description || '',
            modelType,
            deltaType,
            imageType,
            created,
            updated: created,
            deleted: null as number | null
        }
        if (uvrSummary) {
            versionDoc['uvrSummary'] = uvrSummary
        }

        await setDoc(doc(runtime.db, 'products', productId, 'versions', versionId), versionDoc)

        return CacheAPI.putVersion(mapVersionDoc(versionDoc))
    },

    async getVersion(productId: string, versionId: string): Promise<VersionRead> {
        const runtime = await ensureFirebase()
        const snap = await getDoc(doc(runtime.db, 'products', productId, 'versions', versionId))
        if (!snap.exists()) {
            throw new Error(`Version not found: ${versionId}`)
        }
        return CacheAPI.putVersion(mapVersionDoc(snap.data() as Record<string, unknown>))
    },

    async updateVersion(productId: string, versionId: string, data: VersionUpdate, files?: { model?: Blob | null; delta?: Blob | null; image?: Blob | null }): Promise<VersionRead> {
        const runtime = await ensureFirebase()
        const versionRef = doc(runtime.db, 'products', productId, 'versions', versionId)
        const existingSnap = await getDoc(versionRef)
        if (!existingSnap.exists()) {
            throw new Error(`Version not found: ${versionId}`)
        }
        const existingData = existingSnap.data() as Record<string, unknown>
        const updated = Date.now()
        const patch: Record<string, unknown> = {
            baseVersionIds: data.baseVersionIds || [],
            major: Number(data.major || 0),
            minor: Number(data.minor || 0),
            patch: Number(data.patch || 0),
            description: data.description || '',
            updated
        }

        let modelType = existingData['modelType'] as ModelType
        if (files?.model) {
            modelType = resolveModelType(files.model)
            patch['modelType'] = modelType
            await uploadBytes(
                ref(runtime.storage, `uploads/products/${productId}/versions/${versionId}.${modelType}`),
                files.model,
                { contentType: files.model.type || 'application/octet-stream' }
            )
            if (modelType === 'ldr' || modelType === 'mpd' || modelType === 'ldraw-model') {
                const text = await files.model.text()
                const uvrSummary = computeUvrSummaryFromText(text, modelType)
                if (uvrSummary) {
                    patch['uvrSummary'] = uvrSummary
                }
                if (modelType === 'ldr') {
                    try {
                        const packed = await packLDrawTextClient(text)
                        await uploadBytes(
                            ref(runtime.storage, `uploads/products/${productId}/versions/${versionId}-packed.ldr`),
                            new Blob([packed], { type: 'text/plain' }),
                            { contentType: 'text/plain' }
                        )
                    } catch {
                        // Ignore pack fallback error
                    }
                }
            }
            CacheAPI.clearFile(`${versionId}.${modelType}`)
        }

        if (files?.delta) {
            patch['deltaType'] = 'ldraw-delta'
            await uploadBytes(
                ref(runtime.storage, `uploads/products/${productId}/versions/${versionId}.ldraw-delta`),
                files.delta,
                { contentType: 'application/json' }
            )
            CacheAPI.clearFile(`${versionId}.ldraw-delta`)
        }

        if (files?.image) {
            patch['imageType'] = 'png'
            await uploadBytes(
                ref(runtime.storage, `uploads/products/${productId}/versions/${versionId}.png`),
                files.image,
                { contentType: 'image/png' }
            )
            CacheAPI.clearFile(`${versionId}.png`)
        }

        await updateDoc(versionRef, patch)

        const refreshed = await getDoc(versionRef)
        return CacheAPI.putVersion(mapVersionDoc(refreshed.data() as Record<string, unknown>))
    },

    async deleteVersion(productId: string, versionId: string): Promise<VersionRead> {
        const runtime = await ensureFirebase()
        const versionRef = doc(runtime.db, 'products', productId, 'versions', versionId)
        const deleted = Date.now()
        await updateDoc(versionRef, { deleted, updated: deleted })
        const snap = await getDoc(versionRef)
        return CacheAPI.putVersion(mapVersionDoc(snap.data() as Record<string, unknown>))
    }
}

export const MilestoneClient: MilestoneREST = {
    async findMilestones(productId: string): Promise<MilestoneRead[]> {
        const runtime = await ensureFirebase()
        const snap = await getDocs(
            query(collection(runtime.db, 'products', productId, 'milestones'), where('deleted', '==', null), orderBy('created', 'asc'))
        )
        return snap.docs.map(d => CacheAPI.putMilestone(mapMilestoneDoc(d.data() as Record<string, unknown>)))
    },

    async addMilestone(productId: string, data: MilestoneCreate): Promise<MilestoneRead> {
        const runtime = await ensureFirebase()
        const userId = await requireUid()
        const milestoneId = shortid()
        const created = Date.now()
        const milestoneDoc = {
            milestoneId,
            productId,
            userId,
            label: data.label,
            start: Number(data.start),
            end: Number(data.end),
            openIssueCount: 0,
            closedIssueCount: 0,
            created,
            updated: created,
            deleted: null as number | null
        }
        await setDoc(doc(runtime.db, 'products', productId, 'milestones', milestoneId), milestoneDoc)
        return CacheAPI.putMilestone(mapMilestoneDoc(milestoneDoc))
    },

    async getMilestone(productId: string, milestoneId: string): Promise<MilestoneRead> {
        const runtime = await ensureFirebase()
        const snap = await getDoc(doc(runtime.db, 'products', productId, 'milestones', milestoneId))
        if (!snap.exists()) {
            throw new Error(`Milestone not found: ${milestoneId}`)
        }
        return CacheAPI.putMilestone(mapMilestoneDoc(snap.data() as Record<string, unknown>))
    },

    async updateMilestone(productId: string, milestoneId: string, data: MilestoneUpdate): Promise<MilestoneRead> {
        const runtime = await ensureFirebase()
        const milestoneRef = doc(runtime.db, 'products', productId, 'milestones', milestoneId)
        const updated = Date.now()
        await updateDoc(milestoneRef, {
            label: data.label,
            start: Number(data.start),
            end: Number(data.end),
            updated
        })
        const snap = await getDoc(milestoneRef)
        return CacheAPI.putMilestone(mapMilestoneDoc(snap.data() as Record<string, unknown>))
    },

    async deleteMilestone(productId: string, milestoneId: string): Promise<MilestoneRead> {
        const runtime = await ensureFirebase()
        const milestoneRef = doc(runtime.db, 'products', productId, 'milestones', milestoneId)
        const deleted = Date.now()
        await updateDoc(milestoneRef, { deleted, updated: deleted })
        const snap = await getDoc(milestoneRef)
        return CacheAPI.putMilestone(mapMilestoneDoc(snap.data() as Record<string, unknown>))
    }
}

export const IssueClient: IssueREST = {
    async findIssues(productId: string): Promise<IssueRead[]> {
        const runtime = await ensureFirebase()
        const snap = await getDocs(
            query(collection(runtime.db, 'products', productId, 'issues'), where('deleted', '==', null), orderBy('created', 'asc'))
        )
        return snap.docs.map(d => CacheAPI.putIssue(mapIssueDoc(d.data() as Record<string, unknown>)))
    },

    async addIssue(productId: string, data: IssueCreate): Promise<IssueRead> {
        const runtime = await ensureFirebase()
        const userId = await requireUid()
        const issueId = shortid()
        const created = Date.now()
        const existingSnap = await getDocs(
            query(collection(runtime.db, 'products', productId, 'issues'), orderBy('number', 'desc'), limit(1))
        ).catch(() => null)
        const topNumber = existingSnap && existingSnap.docs[0]
            ? Number((existingSnap.docs[0].data() as Record<string, unknown>)['number'] || 0)
            : 0
        const number = topNumber + 1
        const issueDoc = {
            issueId,
            productId,
            userId,
            milestoneId: data.milestoneId || null,
            assignedUserIds: data.assignedUserIds || [],
            number,
            state: 'open' as const,
            label: data.label,
            commentCount: 0,
            attachmentCount: 0,
            partCount: 0,
            created,
            updated: created,
            deleted: null as number | null
        }
        await setDoc(doc(runtime.db, 'products', productId, 'issues', issueId), issueDoc)
        return CacheAPI.putIssue(mapIssueDoc(issueDoc))
    },

    async getIssue(productId: string, issueId: string): Promise<IssueRead> {
        const runtime = await ensureFirebase()
        const snap = await getDoc(doc(runtime.db, 'products', productId, 'issues', issueId))
        if (!snap.exists()) {
            throw new Error(`Issue not found: ${issueId}`)
        }
        return CacheAPI.putIssue(mapIssueDoc(snap.data() as Record<string, unknown>))
    },

    async updateIssue(productId: string, issueId: string, data: IssueUpdate): Promise<IssueRead> {
        const runtime = await ensureFirebase()
        const issueRef = doc(runtime.db, 'products', productId, 'issues', issueId)
        const updated = Date.now()
        const nextMilestoneId = data.milestoneId || null
        await updateDoc(issueRef, {
            label: data.label,
            assignedUserIds: data.assignedUserIds || [],
            milestoneId: nextMilestoneId,
            updated
        })
        const snap = await getDoc(issueRef)
        return CacheAPI.putIssue(mapIssueDoc(snap.data() as Record<string, unknown>))
    },

    async deleteIssue(productId: string, issueId: string): Promise<IssueRead> {
        const runtime = await ensureFirebase()
        const issueRef = doc(runtime.db, 'products', productId, 'issues', issueId)
        const deleted = Date.now()
        await updateDoc(issueRef, { deleted, updated: deleted })
        const snap = await getDoc(issueRef)
        return CacheAPI.putIssue(mapIssueDoc(snap.data() as Record<string, unknown>))
    }
}

export const CommentClient: CommentREST = {
    async findComments(productId: string, issueId: string): Promise<CommentRead[]> {
        const runtime = await ensureFirebase()
        const snap = await getDocs(
            query(collection(runtime.db, 'products', productId, 'issues', issueId, 'comments'), where('deleted', '==', null), orderBy('created', 'asc'))
        )
        return snap.docs.map(d => CacheAPI.putComment(mapCommentDoc(d.data() as Record<string, unknown>)))
    },

    async addComment(
        productId: string,
        issueId: string,
        data: CommentCreate,
        previewUploads?: CommentPreviewUpload[]
    ): Promise<CommentRead> {
        const runtime = await ensureFirebase()
        const userId = await requireUid()
        const commentId = shortid()
        const created = Date.now()

        let uploadedPreviews: CommentPreviewRef[] | undefined = data.previews
        if (Array.isArray(previewUploads) && previewUploads.length > 0) {
            const limited = previewUploads.slice(0, 6)
            uploadedPreviews = await Promise.all(
                limited.map(async ({ preview, blob }) => {
                    const storagePath = `uploads/products/${productId}/issues/${issueId}/comments/${commentId}/previews/${preview.previewId}.png`
                    await uploadBytes(ref(runtime.storage, storagePath), blob, { contentType: 'image/png' })
                    return {
                        ...preview,
                        storagePath
                    }
                })
            )
        }

        const commentDoc = {
            commentId,
            productId,
            issueId,
            userId,
            text: data.text || '',
            action: data.action || 'none',
            ...(Array.isArray(uploadedPreviews) && uploadedPreviews.length > 0 ? { previews: uploadedPreviews } : {}),
            created,
            updated: created,
            deleted: null as number | null
        }
        const batch = writeBatch(runtime.db)
        batch.set(doc(runtime.db, 'products', productId, 'issues', issueId, 'comments', commentId), commentDoc)
        const issuePatch: Record<string, unknown> = { updated: created }
        if (commentDoc.action === 'close') {
            issuePatch['state'] = 'closed'
        } else if (commentDoc.action === 'reopen') {
            issuePatch['state'] = 'open'
        }
        batch.update(doc(runtime.db, 'products', productId, 'issues', issueId), issuePatch)
        await batch.commit()
        return CacheAPI.putComment(mapCommentDoc(commentDoc))
    },

    async getComment(productId: string, issueId: string, commentId: string): Promise<CommentRead> {
        const runtime = await ensureFirebase()
        const snap = await getDoc(doc(runtime.db, 'products', productId, 'issues', issueId, 'comments', commentId))
        if (!snap.exists()) {
            throw new Error(`Comment not found: ${commentId}`)
        }
        return CacheAPI.putComment(mapCommentDoc(snap.data() as Record<string, unknown>))
    },

    async updateComment(productId: string, issueId: string, commentId: string, data: CommentUpdate): Promise<CommentRead> {
        const runtime = await ensureFirebase()
        const commentRef = doc(runtime.db, 'products', productId, 'issues', issueId, 'comments', commentId)
        const updated = Date.now()
        await updateDoc(commentRef, { text: data.text || '', updated })
        const snap = await getDoc(commentRef)
        return CacheAPI.putComment(mapCommentDoc(snap.data() as Record<string, unknown>))
    },

    async deleteComment(productId: string, issueId: string, commentId: string): Promise<CommentRead> {
        const runtime = await ensureFirebase()
        const commentRef = doc(runtime.db, 'products', productId, 'issues', issueId, 'comments', commentId)
        const deleted = Date.now()
        await updateDoc(commentRef, { deleted, updated: deleted })
        const snap = await getDoc(commentRef)
        return CacheAPI.putComment(mapCommentDoc(snap.data() as Record<string, unknown>))
    }
}

export const AttachmentClient: AttachmentREST<AttachmentCreate, AttachmentUpdate, File> & {
    getAttachmentUrl(productId: string, attachmentId: string, name: string): Promise<string>
} = {
    async findAttachments(productId: string): Promise<AttachmentRead[]> {
        const runtime = await ensureFirebase()
        const snap = await getDocs(
            query(collection(runtime.db, 'products', productId, 'attachments'), where('deleted', '==', null), orderBy('created', 'asc'))
        )
        return snap.docs.map(d => CacheAPI.putAttachment(mapAttachmentDoc(d.data() as Record<string, unknown>)))
    },

    async addAttachment(productId: string, data: AttachmentCreate, file: File): Promise<AttachmentRead> {
        const runtime = await ensureFirebase()
        const userId = await requireUid()
        const attachmentId = shortid()
        const created = Date.now()
        const storagePath = `uploads/products/${productId}/attachments/${attachmentId}/${data.name}`
        await uploadBytes(ref(runtime.storage, storagePath), file, { contentType: data.type || file.type || 'application/octet-stream' })
        const attachmentDoc = {
            attachmentId,
            productId,
            userId,
            name: data.name,
            type: data.type || file.type || 'application/octet-stream',
            created,
            updated: created,
            deleted: null as number | null
        }
        await setDoc(doc(runtime.db, 'products', productId, 'attachments', attachmentId), attachmentDoc)
        registerFileProductHint(`${attachmentId}/${data.name}`, productId)
        return CacheAPI.putAttachment(mapAttachmentDoc(attachmentDoc))
    },

    async getAttachment(productId: string, attachmentId: string): Promise<AttachmentRead> {
        const runtime = await ensureFirebase()
        const snap = await getDoc(doc(runtime.db, 'products', productId, 'attachments', attachmentId))
        if (!snap.exists()) {
            throw new Error(`Attachment not found: ${attachmentId}`)
        }
        return CacheAPI.putAttachment(mapAttachmentDoc(snap.data() as Record<string, unknown>))
    },

    async updateAttachment(productId: string, attachmentId: string, data: AttachmentUpdate, file: File): Promise<AttachmentRead> {
        const runtime = await ensureFirebase()
        const attachmentRef = doc(runtime.db, 'products', productId, 'attachments', attachmentId)
        const updated = Date.now()
        if (file) {
            await uploadBytes(
                ref(runtime.storage, `uploads/products/${productId}/attachments/${attachmentId}/${data.name}`),
                file,
                { contentType: data.type || file.type || 'application/octet-stream' }
            )
        }
        await updateDoc(attachmentRef, { name: data.name, type: data.type, updated })
        const snap = await getDoc(attachmentRef)
        return CacheAPI.putAttachment(mapAttachmentDoc(snap.data() as Record<string, unknown>))
    },

    async deleteAttachment(productId: string, attachmentId: string): Promise<AttachmentRead> {
        const runtime = await ensureFirebase()
        const attachmentRef = doc(runtime.db, 'products', productId, 'attachments', attachmentId)
        const deleted = Date.now()
        await updateDoc(attachmentRef, { deleted, updated: deleted })
        const snap = await getDoc(attachmentRef)
        return CacheAPI.putAttachment(mapAttachmentDoc(snap.data() as Record<string, unknown>))
    },

    async getAttachmentUrl(productId: string, attachmentId: string, name: string): Promise<string> {
        const runtime = await ensureFirebase()
        const storagePath = `uploads/products/${productId}/attachments/${attachmentId}/${name}`
        return getDownloadURL(ref(runtime.storage, storagePath))
    }
}

export const FileClient: FileREST<ArrayBuffer> & {
    getFile(fileId: string, productIdHint?: string): Promise<ArrayBuffer>
    getFileUrl(fileId: string, productIdHint?: string): Promise<string>
} = {
    async getFile(fileId: string, productIdHint?: string): Promise<ArrayBuffer> {
        return CacheAPI.loadFile(fileId, productIdHint)
    },

    async getFileUrl(fileId: string, productIdHint?: string): Promise<string> {
        return CacheAPI.loadFileUrl(resolveStoragePath(fileId, productIdHint))
    }
}

export const MqttAPI = {
    clear(): void {
        CacheAPI.clear()
    }
}

export { deserializeSimulationArtifact, serializeSimulationArtifact }

export const SimulationClient: SimulationREST = {
    async findSimulations(productId: string, versionId?: string): Promise<SimulationRead[]> {
        const runtime = await ensureFirebase()
        const constraints = versionId
            ? [where('versionId', '==', versionId), where('deleted', '==', null), orderBy('created', 'desc')]
            : [where('deleted', '==', null), orderBy('created', 'desc')]
        const snap = await getDocs(
            query(collection(runtime.db, 'products', productId, 'simulations'), ...constraints)
        )
        return snap.docs.map(d => CacheAPI.putSimulation(mapSimulationDoc(d.data() as Record<string, unknown>)))
    },

    async addSimulation(productId: string, data: SimulationCreate, artifact?: SimulationArtifactData | null): Promise<SimulationRead> {
        const runtime = await ensureFirebase()
        const userId = await requireUid()
        const simulationId = shortid()
        const created = Date.now()
        const hasArtifact = Boolean(artifact)

        if (artifact) {
            const serialized = serializeSimulationArtifact(artifact)
            const json = JSON.stringify(serialized)
            await uploadBytes(
                ref(runtime.storage, `uploads/products/${productId}/simulations/${simulationId}.json`),
                new Blob([json], { type: 'application/json' }),
                { contentType: 'application/json' }
            )
        }

        const simulationDoc: Record<string, unknown> = {
            simulationId,
            productId,
            userId,
            versionId: data.versionId || null,
            operationId: data.operationId || null,
            operationIndex: typeof data.operationIndex === 'number' && Number.isFinite(data.operationIndex)
                ? Math.max(0, Math.trunc(data.operationIndex))
                : null,
            operationLabel: typeof data.operationLabel === 'string' ? data.operationLabel : null,
            modelSignature: String(data.modelSignature || ''),
            title: String(data.title ?? ''),
            gravityPreset: data.gravityPreset,
            pushLoadPreset: data.pushLoadPreset,
            fixedPartIds: Array.isArray(data.fixedPartIds) ? data.fixedPartIds.map(String) : [],
            verdictLevel: data.verdictLevel,
            headline: String(data.headline || ''),
            hints: Array.isArray(data.hints) ? data.hints.map(String) : [],
            summary: normalizeSimulationSummary(data.summary),
            hasArtifact,
            commentCount: 0,
            created,
            updated: created,
            deleted: null as number | null
        }

        await setDoc(doc(runtime.db, 'products', productId, 'simulations', simulationId), simulationDoc)
        return CacheAPI.putSimulation(mapSimulationDoc(simulationDoc))
    },

    async getSimulation(productId: string, simulationId: string): Promise<SimulationRead> {
        const runtime = await ensureFirebase()
        const snap = await getDoc(doc(runtime.db, 'products', productId, 'simulations', simulationId))
        if (!snap.exists()) {
            throw new Error(`Simulation not found: ${simulationId}`)
        }
        return CacheAPI.putSimulation(mapSimulationDoc(snap.data() as Record<string, unknown>))
    },

    async getSimulationArtifact(productId: string, simulationId: string): Promise<SimulationArtifactData> {
        const runtime = await ensureFirebase()
        const storagePath = `uploads/products/${productId}/simulations/${simulationId}.json`
        const downloadUrl = await getDownloadURL(ref(runtime.storage, storagePath))
        const response = await fetch(downloadUrl)
        if (!response.ok) {
            throw new Error(`Simulation artifact download failed (${response.status}): ${storagePath}`)
        }
        const payload: unknown = await response.json()
        return deserializeSimulationArtifact(payload)
    },

    async deleteSimulation(productId: string, simulationId: string): Promise<SimulationRead> {
        const runtime = await ensureFirebase()
        const simRef = doc(runtime.db, 'products', productId, 'simulations', simulationId)
        const deleted = Date.now()
        await updateDoc(simRef, { deleted, updated: deleted })
        const snap = await getDoc(simRef)
        return CacheAPI.putSimulation(mapSimulationDoc(snap.data() as Record<string, unknown>))
    },

    async findComments(productId: string, simulationId: string): Promise<SimulationCommentRead[]> {
        const runtime = await ensureFirebase()
        const snap = await getDocs(
            query(
                collection(runtime.db, 'products', productId, 'simulations', simulationId, 'comments'),
                where('deleted', '==', null),
                orderBy('created', 'asc')
            )
        )
        return snap.docs.map(d => CacheAPI.putSimulationComment(mapSimulationCommentDoc(d.data() as Record<string, unknown>)))
    },

    async addComment(productId: string, simulationId: string, data: SimulationCommentCreate): Promise<SimulationCommentRead> {
        const runtime = await ensureFirebase()
        const userId = await requireUid()
        const commentId = shortid()
        const created = Date.now()
        const commentDoc = {
            commentId,
            productId,
            simulationId,
            userId,
            text: data.text || '',
            referencedPartId: data.referencedPartId || null,
            referencedOperationId: data.referencedOperationId || null,
            created,
            updated: created,
            deleted: null as number | null
        }
        // Only write the comment document; customers lack simulation update permission,
        // so commentCount & updated are maintained by Cloud Function onSimulationCommentWrite.
        await setDoc(doc(runtime.db, 'products', productId, 'simulations', simulationId, 'comments', commentId), commentDoc)
        return CacheAPI.putSimulationComment(mapSimulationCommentDoc(commentDoc))
    },

    async getComment(productId: string, simulationId: string, commentId: string): Promise<SimulationCommentRead> {
        const runtime = await ensureFirebase()
        const snap = await getDoc(doc(runtime.db, 'products', productId, 'simulations', simulationId, 'comments', commentId))
        if (!snap.exists()) {
            throw new Error(`Simulation comment not found: ${commentId}`)
        }
        return CacheAPI.putSimulationComment(mapSimulationCommentDoc(snap.data() as Record<string, unknown>))
    },

    async updateComment(
        productId: string,
        simulationId: string,
        commentId: string,
        data: SimulationCommentUpdate
    ): Promise<SimulationCommentRead> {
        const runtime = await ensureFirebase()
        const commentRef = doc(runtime.db, 'products', productId, 'simulations', simulationId, 'comments', commentId)
        const updated = Date.now()
        const patch: Record<string, unknown> = {
            text: data.text || '',
            updated
        }
        if (data.referencedPartId !== undefined) {
            patch['referencedPartId'] = data.referencedPartId || null
        }
        if (data.referencedOperationId !== undefined) {
            patch['referencedOperationId'] = data.referencedOperationId || null
        }
        await updateDoc(commentRef, patch)
        const snap = await getDoc(commentRef)
        return CacheAPI.putSimulationComment(mapSimulationCommentDoc(snap.data() as Record<string, unknown>))
    },

    async deleteComment(productId: string, simulationId: string, commentId: string): Promise<SimulationCommentRead> {
        const runtime = await ensureFirebase()
        const commentRef = doc(runtime.db, 'products', productId, 'simulations', simulationId, 'comments', commentId)
        const deleted = Date.now()
        await updateDoc(commentRef, { deleted, updated: deleted })
        const snap = await getDoc(commentRef)
        return CacheAPI.putSimulationComment(mapSimulationCommentDoc(snap.data() as Record<string, unknown>))
    }
}
