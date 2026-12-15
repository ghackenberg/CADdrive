import { Unsubscribe, collection, doc, onSnapshot } from 'firebase/firestore'
import { getDownloadURL, getMetadata, ref } from 'firebase/storage'

import {
    AttachmentRead,
    CommentRead,
    IssueRead,
    MemberRead,
    MilestoneRead,
    ProductRead,
    SimulationCommentRead,
    SimulationRead,
    UserRead,
    VersionRead
} from 'productboard-common'

import { buildStorageMediaUrl, ensureFirebase } from './firebase'
import { normalizeSimulationSummary, toNonNegInt } from './simulation'

type Index<T> = { [id: string]: T }
type Put<T> = (value: T) => T
type Callback<T> = (value: T) => void
type Entity = { created: number; updated: number; deleted: number }

export interface UvrVersionSummary {
    isUvr: boolean
    is150Percent: boolean
    variantCount: number
    invalidVariantCount: number
    featureCount: number
    partModuleCount: number
    variantNames: string[]
}

const FILE_REQUEST: Index<Promise<ArrayBuffer>> = {}
const FILE_URL_REQUEST: Index<Promise<string>> = {}
const FILE_PRODUCT_HINT: Index<string> = {}
const VERSION_UVR_CACHE: Index<UvrVersionSummary> = {}

const USER_SUBSCRIPTIONS: Index<Unsubscribe> = {}
const PRODUCT_SUBSCRIPTIONS: Index<Unsubscribe> = {}
const COMMENTS_SUBSCRIPTIONS: Index<Unsubscribe> = {}
const SIMULATION_COMMENTS_SUBSCRIPTIONS: Index<Unsubscribe> = {}

const USER_CALLBACKS: Index<Callback<UserRead>[]> = {}
const PRODUCT_CALLBACKS: Index<Callback<ProductRead>[]> = {}
const MEMBER_CALLBACKS: Index<Callback<MemberRead>[]> = {}
const ISSUE_CALLBACKS: Index<Callback<IssueRead>[]> = {}
const COMMENT_CALLBACKS: Index<Callback<CommentRead>[]> = {}
const ATTACHMENT_CALLBACKS: Index<Callback<AttachmentRead>[]> = {}
const MILESTONE_CALLBACKS: Index<Callback<MilestoneRead>[]> = {}
const VERSION_CALLBACKS: Index<Callback<VersionRead>[]> = {}
const SIMULATION_CALLBACKS: Index<Callback<SimulationRead>[]> = {}
const SIMULATION_COMMENT_CALLBACKS: Index<Callback<SimulationCommentRead>[]> = {}

const MEMBERS_CALLBACKS: Index<Callback<MemberRead[]>[]> = {}
const ISSUES_CALLBACKS: Index<Callback<IssueRead[]>[]> = {}
const COMMENTS_CALLBACKS: Index<Callback<CommentRead[]>[]> = {}
const ATTACHMENTS_CALLBACKS: Index<Callback<AttachmentRead[]>[]> = {}
const MILESTONES_CALLBACKS: Index<Callback<MilestoneRead[]>[]> = {}
const VERSIONS_CALLBACKS: Index<Callback<VersionRead[]>[]> = {}
const SIMULATIONS_CALLBACKS: Index<Callback<SimulationRead[]>[]> = {}
const SIMULATION_COMMENTS_CALLBACKS: Index<Callback<SimulationCommentRead[]>[]> = {}

const USER_CACHE: Index<UserRead> = {}
const PRODUCT_CACHE: Index<ProductRead> = {}
const MEMBER_CACHE: Index<MemberRead> = {}
const ISSUE_CACHE: Index<IssueRead> = {}
const COMMENT_CACHE: Index<CommentRead> = {}
const ATTACHMENT_CACHE: Index<AttachmentRead> = {}
const MILESTONE_CACHE: Index<MilestoneRead> = {}
const VERSION_CACHE: Index<VersionRead> = {}
const SIMULATION_CACHE: Index<SimulationRead> = {}
const SIMULATION_COMMENT_CACHE: Index<SimulationCommentRead> = {}

const MEMBERS_CACHE: Index<Index<boolean>> = {}
const ISSUES_CACHE: Index<Index<boolean>> = {}
const COMMENTS_CACHE: Index<Index<boolean>> = {}
const ATTACHMENTS_CACHE: Index<Index<boolean>> = {}
const MILESTONES_CACHE: Index<Index<boolean>> = {}
const VERSIONS_CACHE: Index<Index<boolean>> = {}
const SIMULATIONS_CACHE: Index<Index<boolean>> = {}
const SIMULATION_COMMENTS_CACHE: Index<Index<boolean>> = {}

let BATCH_DEPTH = 0
const PENDING_PARENT_NOTIFIES = new Map<unknown, Map<string, () => void>>()

function notify<T>(callbacks: Index<Callback<T>[]>, id: string, value: T): void {
    const list = callbacks[id]
    if (!list) {
        return
    }
    for (const callback of [...list]) {
        callback(value)
    }
}

function enqueueParentNotify<T>(childCallbacks: Index<Callback<T>[]>, parentId: string, emit: () => void): void {
    let bucket = PENDING_PARENT_NOTIFIES.get(childCallbacks)
    if (!bucket) {
        bucket = new Map<string, () => void>()
        PENDING_PARENT_NOTIFIES.set(childCallbacks, bucket)
    }
    bucket.set(parentId, emit)
}

function update<T extends Entity>(
    entityCache: Index<T>,
    childCache: Index<Index<boolean>>,
    entityCallbacks: Index<Callback<T>[]>,
    childCallbacks: Index<Callback<T[]>[]>,
    entityId: string,
    parentId: string,
    value: T
): T {
    const existing = entityCache[entityId]
    if (!existing || existing.updated < value.updated) {
        entityCache[entityId] = value
        if (parentId) {
            let bucket = childCache[parentId]
            if (!bucket) {
                bucket = {}
                childCache[parentId] = bucket
            }
            bucket[entityId] = true
        }
        notify(entityCallbacks, entityId, value)
        if (parentId) {
            const emitParent = () => notify(childCallbacks, parentId, resolve(entityCache, childCache, parentId))
            if (BATCH_DEPTH > 0) {
                enqueueParentNotify(childCallbacks, parentId, emitParent)
            } else {
                emitParent()
            }
        }
    }
    return entityCache[entityId] || value
}

function clearIndex<T>(cache: Index<T>): void {
    for (const key in cache) {
        delete cache[key]
    }
}

function putAll<T>(entities: T[], putOne: Put<T>): void {
    BATCH_DEPTH++
    try {
        for (const entity of entities || []) {
            putOne(entity)
        }
    } finally {
        BATCH_DEPTH--
        if (BATCH_DEPTH === 0 && PENDING_PARENT_NOTIFIES.size > 0) {
            const buckets = Array.from(PENDING_PARENT_NOTIFIES.values())
            PENDING_PARENT_NOTIFIES.clear()
            for (const bucket of buckets) {
                for (const emit of bucket.values()) {
                    emit()
                }
            }
        }
    }
}

function subscribe<T>(index: Index<Callback<T>[]>, id: string, callback: Callback<T>): Unsubscribe {
    let list = index[id]
    if (!list) {
        list = []
        index[id] = list
    }
    list.push(callback)
    return () => {
        const current = index[id]
        if (current) {
            const idx = current.indexOf(callback)
            if (idx !== -1) {
                current.splice(idx, 1)
            }
        }
    }
}

function resolve<T extends Entity>(entityCache: Index<T>, childCache: Index<Index<boolean>>, parentId: string): T[] {
    const bucket = childCache[parentId]
    if (!bucket) {
        return []
    }
    const results: T[] = []
    for (const entityId of Object.keys(bucket)) {
        const entity = entityCache[entityId]
        if (entity && !entity.deleted) {
            results.push(entity)
        }
    }
    return results
}

export function mapUserDoc(data: Record<string, unknown>, includePrivate: boolean): UserRead {
    return {
        userId: String(data['userId'] || ''),
        pictureId: (data['pictureId'] as string) ?? null,
        created: Number(data['created'] || 0),
        updated: Number(data['updated'] || 0),
        deleted: (data['deleted'] as number) ?? null,
        email: includePrivate ? String(data['email'] || '') : (null as unknown as string),
        consent: includePrivate ? Boolean(data['consent']) : (null as unknown as boolean),
        name: (data['name'] as string) ?? null,
        emailNotification: includePrivate ? Boolean(data['emailNotification']) : (null as unknown as boolean),
        admin: includePrivate ? Boolean(data['admin']) : false
    }
}

export function mapProductDoc(data: Record<string, unknown>): ProductRead {
    const stats = (data['stats'] as Record<string, unknown>) || {}
    return {
        userId: String(data['userId'] || ''),
        productId: String(data['productId'] || ''),
        created: Number(data['created'] || 0),
        updated: Number(data['updated'] || 0),
        deleted: (data['deleted'] as number) ?? null,
        name: String(data['name'] || ''),
        description: String(data['description'] || ''),
        public: Boolean(data['public']),
        versionCount: Number(stats['versionCount'] || 0),
        openIssueCount: Number(stats['openIssueCount'] || 0),
        closedIssueCount: Number(stats['closedIssueCount'] || 0),
        openMilestoneCount: Number(stats['openMilestoneCount'] || 0),
        closedMilestoneCount: Number(stats['closedMilestoneCount'] || 0),
        memberCount: Number(stats['memberCount'] || 0)
    }
}

export function mapMemberDoc(data: Record<string, unknown>): MemberRead {
    return {
        userId: String(data['userId'] || ''),
        productId: String(data['productId'] || ''),
        memberId: String(data['memberId'] || ''),
        invitedByUserId: typeof data['invitedByUserId'] === 'string' ? data['invitedByUserId'] : null,
        created: Number(data['created'] || 0),
        updated: Number(data['updated'] || 0),
        deleted: (data['deleted'] as number) ?? null,
        role: (data['role'] as MemberRead['role']) || 'customer'
    }
}

export function mapVersionDoc(data: Record<string, unknown>): VersionRead {
    const summary = data['uvrSummary'] as UvrVersionSummary | undefined
    const versionId = String(data['versionId'] || '')
    if (summary && versionId) {
        VERSION_UVR_CACHE[versionId] = summary
    }
    return {
        userId: String(data['userId'] || ''),
        productId: String(data['productId'] || ''),
        versionId,
        baseVersionIds: Array.isArray(data['baseVersionIds']) ? data['baseVersionIds'].map(String) : [],
        created: Number(data['created'] || 0),
        updated: Number(data['updated'] || 0),
        deleted: (data['deleted'] as number) ?? null,
        major: Number(data['major'] || 0),
        minor: Number(data['minor'] || 0),
        patch: Number(data['patch'] || 0),
        description: String(data['description'] || ''),
        modelType: data['modelType'] as VersionRead['modelType'],
        deltaType: (data['deltaType'] as VersionRead['deltaType']) ?? null,
        imageType: (data['imageType'] as VersionRead['imageType']) ?? null
    }
}

export function mapMilestoneDoc(data: Record<string, unknown>): MilestoneRead {
    return {
        userId: String(data['userId'] || ''),
        productId: String(data['productId'] || ''),
        milestoneId: String(data['milestoneId'] || ''),
        created: Number(data['created'] || 0),
        updated: Number(data['updated'] || 0),
        deleted: (data['deleted'] as number) ?? null,
        label: String(data['label'] || ''),
        start: Number(data['start'] || 0),
        end: Number(data['end'] || 0),
        openIssueCount: Number(data['openIssueCount'] || 0),
        closedIssueCount: Number(data['closedIssueCount'] || 0)
    }
}

export function mapIssueDoc(data: Record<string, unknown>): IssueRead {
    return {
        userId: String(data['userId'] || ''),
        productId: String(data['productId'] || ''),
        milestoneId: (data['milestoneId'] as string) ?? null,
        assignedUserIds: Array.isArray(data['assignedUserIds']) ? data['assignedUserIds'].map(String) : [],
        issueId: String(data['issueId'] || ''),
        created: Number(data['created'] || 0),
        updated: Number(data['updated'] || 0),
        deleted: (data['deleted'] as number) ?? null,
        number: Number(data['number'] || 0),
        state: (data['state'] as IssueRead['state']) || 'open',
        label: String(data['label'] || ''),
        commentCount: Number(data['commentCount'] || 0),
        attachmentCount: Number(data['attachmentCount'] || 0),
        partCount: Number(data['partCount'] || 0)
    }
}

export function mapCommentDoc(data: Record<string, unknown>): CommentRead {
    const rawPreviews = Array.isArray(data['previews']) ? data['previews'] : undefined
    return {
        userId: String(data['userId'] || ''),
        productId: String(data['productId'] || ''),
        issueId: String(data['issueId'] || ''),
        commentId: String(data['commentId'] || ''),
        created: Number(data['created'] || 0),
        updated: Number(data['updated'] || 0),
        deleted: (data['deleted'] as number) ?? null,
        text: String(data['text'] || ''),
        action: (data['action'] as CommentRead['action']) || 'none',
        ...(rawPreviews ? { previews: rawPreviews as CommentRead['previews'] } : {})
    }
}

export function mapAttachmentDoc(data: Record<string, unknown>): AttachmentRead {
    return {
        userId: String(data['userId'] || ''),
        productId: String(data['productId'] || ''),
        attachmentId: String(data['attachmentId'] || ''),
        created: Number(data['created'] || 0),
        updated: Number(data['updated'] || 0),
        deleted: (data['deleted'] as number) ?? null,
        name: String(data['name'] || ''),
        type: String(data['type'] || '')
    }
}

export function mapSimulationDoc(data: Record<string, unknown>): SimulationRead {
    const gravityRaw = data['gravityPreset']
    const gravityPreset: SimulationRead['gravityPreset'] =
        gravityRaw === 'heavy' || gravityRaw === 'super' ? gravityRaw : 'normal'
    const pushRaw = data['pushLoadPreset']
    const pushLoadPreset: SimulationRead['pushLoadPreset'] =
        pushRaw === 'apple' || pushRaw === 'book' || pushRaw === 'brick' ? pushRaw : 'none'
    const verdictRaw = data['verdictLevel']
    const verdictLevel: SimulationRead['verdictLevel'] =
        verdictRaw === 'yellow' || verdictRaw === 'red' ? verdictRaw : 'green'
    const rawOpIndex = data['operationIndex']
    const operationIndex =
        typeof rawOpIndex === 'number' && Number.isFinite(rawOpIndex) ? Math.trunc(rawOpIndex) : null

    return {
        userId: String(data['userId'] || ''),
        productId: String(data['productId'] || ''),
        simulationId: String(data['simulationId'] || ''),
        versionId: typeof data['versionId'] === 'string' && data['versionId'] ? data['versionId'] : null,
        operationId: typeof data['operationId'] === 'string' && data['operationId'] ? data['operationId'] : null,
        operationIndex,
        operationLabel: typeof data['operationLabel'] === 'string' ? data['operationLabel'] : null,
        modelSignature: String(data['modelSignature'] || ''),
        title: String(data['title'] || ''),
        gravityPreset,
        pushLoadPreset,
        fixedPartIds: Array.isArray(data['fixedPartIds']) ? data['fixedPartIds'].map(String) : [],
        verdictLevel,
        headline: String(data['headline'] || ''),
        hints: Array.isArray(data['hints']) ? data['hints'].map(String) : [],
        summary: normalizeSimulationSummary(data['summary']),
        hasArtifact: Boolean(data['hasArtifact']),
        commentCount: toNonNegInt(data['commentCount']),
        created: Number(data['created'] || 0),
        updated: Number(data['updated'] || 0),
        deleted: (data['deleted'] as number) ?? null
    }
}

export function mapSimulationCommentDoc(data: Record<string, unknown>): SimulationCommentRead {
    return {
        userId: String(data['userId'] || ''),
        productId: String(data['productId'] || ''),
        simulationId: String(data['simulationId'] || ''),
        commentId: String(data['commentId'] || ''),
        text: String(data['text'] || ''),
        referencedPartId: typeof data['referencedPartId'] === 'string' && data['referencedPartId']
            ? data['referencedPartId']
            : null,
        referencedOperationId: typeof data['referencedOperationId'] === 'string' && data['referencedOperationId']
            ? data['referencedOperationId']
            : null,
        created: Number(data['created'] || 0),
        updated: Number(data['updated'] || 0),
        deleted: (data['deleted'] as number) ?? null
    }
}

export function registerFileProductHint(fileId: string, productId: string): void {
    if (fileId && productId) {
        FILE_PRODUCT_HINT[fileId] = productId
    }
}

export function getCachedVersionUvrSummary(versionId: string): UvrVersionSummary | undefined {
    return VERSION_UVR_CACHE[versionId]
}

export function setCachedVersionUvrSummary(versionId: string, summary: UvrVersionSummary): void {
    VERSION_UVR_CACHE[versionId] = summary
}

function inferProductIdFromLocation(): string | undefined {
    if (typeof window === 'undefined') {
        return undefined
    }
    const match = window.location.pathname.match(/\/products\/([^/]+)/)
    if (match && match[1] && match[1] !== 'new') {
        return match[1]
    }
    return undefined
}

export function resolveStoragePath(fileId: string, productIdHint?: string): string {
    if (fileId.startsWith('uploads/') || fileId.startsWith('ldraw-library/')) {
        return fileId
    }
    if (fileId.includes('/') && fileId.endsWith('.jpg')) {
        return `uploads/users/${fileId}`
    }
    const productId = productIdHint || FILE_PRODUCT_HINT[fileId] || inferProductIdFromLocation()
    if (productId) {
        if (fileId.includes('/')) {
            return `uploads/products/${productId}/attachments/${fileId}`
        }
        return `uploads/products/${productId}/versions/${fileId}`
    }
    return `uploads/${fileId}`
}

async function fetchStorageBytes(fileId: string, productIdHint?: string): Promise<ArrayBuffer> {
    const runtime = await ensureFirebase()
    const storagePath = resolveStoragePath(fileId, productIdHint)
    const fileRef = ref(runtime.storage, storagePath)
    let downloadUrl: string
    try {
        downloadUrl = await getDownloadURL(fileRef)
    } catch (error) {
        if (fileId.endsWith('-packed.ldr')) {
            // Fall back to unpacked .ldr if packed variant is not yet stored
            const baseName = fileId.replace(/-packed\.ldr$/i, '.ldr')
            const fallbackRef = ref(runtime.storage, resolveStoragePath(baseName, productIdHint))
            downloadUrl = await getDownloadURL(fallbackRef)
        } else {
            throw error
        }
    }
    const response = await fetch(downloadUrl)
    if (!response.ok) {
        throw new Error(`Storage download failed (${response.status}): ${storagePath}`)
    }
    return response.arrayBuffer()
}

function ensureUserSubscription(userId: string): void {
    if (USER_SUBSCRIPTIONS[userId]) {
        return
    }
    let active = true
    let innerUnsub: Unsubscribe | null = null
    USER_SUBSCRIPTIONS[userId] = () => {
        active = false
        if (innerUnsub) {
            innerUnsub()
            innerUnsub = null
        }
    }
    void ensureFirebase().then(async runtime => {
        if (!active) {
            return
        }
        const currentUid = runtime.auth.currentUser?.uid
        let isAdmin = false
        if (runtime.auth.currentUser) {
            const tokenRes = await runtime.auth.currentUser.getIdTokenResult().catch(() => null)
            isAdmin = Boolean(tokenRes?.claims['admin'])
        }
        if (!active) {
            return
        }
        const readPrivate = currentUid === userId || isAdmin
        const targetCol = readPrivate ? 'users' : 'users_public'
        innerUnsub = onSnapshot(doc(runtime.db, targetCol, userId), snap => {
            if (snap.exists()) {
                CacheAPI.putUser(mapUserDoc(snap.data() as Record<string, unknown>, readPrivate))
            }
        }, () => {
            // Ignore snapshot errors on logout/permission changes
        })
    })
}

function ensureProductSubSubscription(key: string, productId: string, subcollection?: string): void {
    const subKey = subcollection ? `${key}:${subcollection}` : key
    if (PRODUCT_SUBSCRIPTIONS[subKey]) {
        return
    }
    let active = true
    let innerUnsub: Unsubscribe | null = null
    PRODUCT_SUBSCRIPTIONS[subKey] = () => {
        active = false
        if (innerUnsub) {
            innerUnsub()
            innerUnsub = null
        }
    }
    void ensureFirebase().then(runtime => {
        if (!active) {
            return
        }
        if (!subcollection) {
            innerUnsub = onSnapshot(doc(runtime.db, 'products', productId), snap => {
                if (snap.exists()) {
                    CacheAPI.putProduct(mapProductDoc(snap.data() as Record<string, unknown>))
                }
            }, () => {
                // Ignore permission-denied on logout/revoked access
            })
            return
        }
        innerUnsub = onSnapshot(collection(runtime.db, 'products', productId, subcollection), snap => {
            const docs = snap.docs.map(d => d.data() as Record<string, unknown>)
            switch (subcollection) {
                case 'members':
                    putAll(docs.map(mapMemberDoc), CacheAPI.putMember)
                    break
                case 'versions':
                    putAll(docs.map(mapVersionDoc), CacheAPI.putVersion)
                    break
                case 'issues':
                    putAll(docs.map(mapIssueDoc), CacheAPI.putIssue)
                    break
                case 'attachments':
                    putAll(docs.map(mapAttachmentDoc), CacheAPI.putAttachment)
                    break
                case 'milestones':
                    putAll(docs.map(mapMilestoneDoc), CacheAPI.putMilestone)
                    break
                case 'simulations':
                    putAll(docs.map(mapSimulationDoc), CacheAPI.putSimulation)
                    break
            }
        }, () => {
            // Ignore permission-denied on logout/revoked access
        })
    })
}

function ensureCommentsSubscription(productId: string, issueId: string): void {
    const key = `${productId}-${issueId}`
    if (COMMENTS_SUBSCRIPTIONS[key]) {
        return
    }
    let active = true
    let innerUnsub: Unsubscribe | null = null
    COMMENTS_SUBSCRIPTIONS[key] = () => {
        active = false
        if (innerUnsub) {
            innerUnsub()
            innerUnsub = null
        }
    }
    void ensureFirebase().then(runtime => {
        if (!active) {
            return
        }
        innerUnsub = onSnapshot(collection(runtime.db, 'products', productId, 'issues', issueId, 'comments'), snap => {
            const comments = snap.docs.map(d => mapCommentDoc(d.data() as Record<string, unknown>))
            putAll(comments, CacheAPI.putComment)
        }, () => {
            // Ignore snapshot errors on logout
        })
    })
}

function ensureSimulationCommentsSubscription(productId: string, simulationId: string): void {
    const key = `${productId}-${simulationId}`
    if (SIMULATION_COMMENTS_SUBSCRIPTIONS[key]) {
        return
    }
    let active = true
    let innerUnsub: Unsubscribe | null = null
    SIMULATION_COMMENTS_SUBSCRIPTIONS[key] = () => {
        active = false
        if (innerUnsub) {
            innerUnsub()
            innerUnsub = null
        }
    }
    void ensureFirebase().then(runtime => {
        if (!active) {
            return
        }
        innerUnsub = onSnapshot(collection(runtime.db, 'products', productId, 'simulations', simulationId, 'comments'), snap => {
            const comments = snap.docs.map(d => mapSimulationCommentDoc(d.data() as Record<string, unknown>))
            putAll(comments, CacheAPI.putSimulationComment)
        }, () => {
            // Ignore snapshot errors on logout
        })
    })
}

function subscribeUserEntity(userId: string, callback: Callback<UserRead>, initial: UserRead | undefined): Unsubscribe {
    const unsub = subscribe(USER_CALLBACKS, userId, callback)
    ensureUserSubscription(userId)
    if (initial) {
        callback(initial)
    }
    return unsub
}

function subscribeProductSingle<T>(
    productId: string,
    subcollection: string | undefined,
    callbacks: Index<Callback<T>[]>,
    id: string,
    callback: Callback<T>,
    initial: T | undefined
): Unsubscribe {
    const unsub = subscribe(callbacks, id, callback)
    ensureProductSubSubscription(productId, productId, subcollection)
    if (initial) {
        callback(initial)
    }
    return unsub
}

function subscribeProductList<T>(
    productId: string,
    subcollection: string,
    callbacks: Index<Callback<T[]>[]>,
    id: string,
    callback: Callback<T[]>,
    initial: T[]
): Unsubscribe {
    const unsub = subscribe(callbacks, id, callback)
    ensureProductSubSubscription(productId, productId, subcollection)
    if (initial.length > 0) {
        callback(initial)
    }
    return unsub
}

export const CacheAPI = {
    async loadPublicJWK(): Promise<Record<string, unknown>> {
        return {}
    },

    async loadFile(fileId: string, productIdHint?: string): Promise<ArrayBuffer> {
        const key = productIdHint ? `${productIdHint}:${fileId}` : fileId
        if (!FILE_REQUEST[key]) {
            FILE_REQUEST[key] = fetchStorageBytes(fileId, productIdHint).catch(error => {
                delete FILE_REQUEST[key]
                throw error
            })
        }
        return FILE_REQUEST[key] as Promise<ArrayBuffer>
    },

    async loadFileUrl(storagePath: string): Promise<string> {
        if (!FILE_URL_REQUEST[storagePath]) {
            FILE_URL_REQUEST[storagePath] = ensureFirebase().then(async runtime => {
                const fileRef = ref(runtime.storage, storagePath)
                try {
                    await getMetadata(fileRef)
                    return await getDownloadURL(fileRef)
                } catch {
                    return buildStorageMediaUrl(storagePath, runtime)
                }
            }).catch(error => {
                delete FILE_URL_REQUEST[storagePath]
                throw error
            })
        }
        return FILE_URL_REQUEST[storagePath] as Promise<string>
    },

    getUser(userId: string): UserRead | undefined {
        return USER_CACHE[userId]
    },
    getProduct(productId: string): ProductRead | undefined {
        return PRODUCT_CACHE[productId]
    },
    getMember(productId: string, memberId: string): MemberRead | undefined {
        return MEMBER_CACHE[`${productId}-${memberId}`]
    },
    getIssue(productId: string, issueId: string): IssueRead | undefined {
        return ISSUE_CACHE[`${productId}-${issueId}`]
    },
    getComment(productId: string, issueId: string, commentId: string): CommentRead | undefined {
        return COMMENT_CACHE[`${productId}-${issueId}-${commentId}`]
    },
    getAttachment(productId: string, attachmentId: string): AttachmentRead | undefined {
        return ATTACHMENT_CACHE[`${productId}-${attachmentId}`]
    },
    getMilestone(productId: string, milestoneId: string): MilestoneRead | undefined {
        return MILESTONE_CACHE[`${productId}-${milestoneId}`]
    },
    getVersion(productId: string, versionId: string): VersionRead | undefined {
        return VERSION_CACHE[`${productId}-${versionId}`]
    },
    getSimulation(productId: string, simulationId: string): SimulationRead | undefined {
        return SIMULATION_CACHE[`${productId}-${simulationId}`]
    },
    getSimulationComment(productId: string, simulationId: string, commentId: string): SimulationCommentRead | undefined {
        return SIMULATION_COMMENT_CACHE[`${productId}-${simulationId}-${commentId}`]
    },

    getMembers(productId: string): MemberRead[] {
        return resolve(MEMBER_CACHE, MEMBERS_CACHE, productId)
    },
    getIssues(productId: string): IssueRead[] {
        return resolve(ISSUE_CACHE, ISSUES_CACHE, productId)
    },
    getComments(productId: string, issueId: string): CommentRead[] {
        return resolve(COMMENT_CACHE, COMMENTS_CACHE, `${productId}-${issueId}`)
    },
    getAttachments(productId: string): AttachmentRead[] {
        return resolve(ATTACHMENT_CACHE, ATTACHMENTS_CACHE, productId)
    },
    getMilestones(productId: string): MilestoneRead[] {
        return resolve(MILESTONE_CACHE, MILESTONES_CACHE, productId)
    },
    getVersions(productId: string): VersionRead[] {
        return resolve(VERSION_CACHE, VERSIONS_CACHE, productId)
    },
    getSimulations(productId: string): SimulationRead[] {
        return resolve(SIMULATION_CACHE, SIMULATIONS_CACHE, productId)
    },
    getSimulationComments(productId: string, simulationId: string): SimulationCommentRead[] {
        return resolve(SIMULATION_COMMENT_CACHE, SIMULATION_COMMENTS_CACHE, `${productId}-${simulationId}`)
    },

    subscribeUser(userId: string, callback: Callback<UserRead>): Unsubscribe {
        return subscribeUserEntity(userId, callback, CacheAPI.getUser(userId))
    },
    subscribeProduct(productId: string, callback: Callback<ProductRead>): Unsubscribe {
        return subscribeProductSingle(productId, undefined, PRODUCT_CALLBACKS, productId, callback, CacheAPI.getProduct(productId))
    },
    subscribeMember(productId: string, memberId: string, callback: Callback<MemberRead>): Unsubscribe {
        return subscribeProductSingle(productId, 'members', MEMBER_CALLBACKS, `${productId}-${memberId}`, callback, CacheAPI.getMember(productId, memberId))
    },
    subscribeIssue(productId: string, issueId: string, callback: Callback<IssueRead>): Unsubscribe {
        return subscribeProductSingle(productId, 'issues', ISSUE_CALLBACKS, `${productId}-${issueId}`, callback, CacheAPI.getIssue(productId, issueId))
    },
    subscribeComment(productId: string, issueId: string, commentId: string, callback: Callback<CommentRead>): Unsubscribe {
        const unsub = subscribe(COMMENT_CALLBACKS, `${productId}-${issueId}-${commentId}`, callback)
        ensureCommentsSubscription(productId, issueId)
        const value = CacheAPI.getComment(productId, issueId, commentId)
        if (value) {
            callback(value)
        }
        return unsub
    },
    subscribeAttachment(productId: string, attachmentId: string, callback: Callback<AttachmentRead>): Unsubscribe {
        return subscribeProductSingle(productId, 'attachments', ATTACHMENT_CALLBACKS, `${productId}-${attachmentId}`, callback, CacheAPI.getAttachment(productId, attachmentId))
    },
    subscribeMilestone(productId: string, milestoneId: string, callback: Callback<MilestoneRead>): Unsubscribe {
        return subscribeProductSingle(productId, 'milestones', MILESTONE_CALLBACKS, `${productId}-${milestoneId}`, callback, CacheAPI.getMilestone(productId, milestoneId))
    },
    subscribeVersion(productId: string, versionId: string, callback: Callback<VersionRead>): Unsubscribe {
        return subscribeProductSingle(productId, 'versions', VERSION_CALLBACKS, `${productId}-${versionId}`, callback, CacheAPI.getVersion(productId, versionId))
    },
    subscribeSimulation(productId: string, simulationId: string, callback: Callback<SimulationRead>): Unsubscribe {
        return subscribeProductSingle(productId, 'simulations', SIMULATION_CALLBACKS, `${productId}-${simulationId}`, callback, CacheAPI.getSimulation(productId, simulationId))
    },
    subscribeSimulationComment(productId: string, simulationId: string, commentId: string, callback: Callback<SimulationCommentRead>): Unsubscribe {
        const unsub = subscribe(SIMULATION_COMMENT_CALLBACKS, `${productId}-${simulationId}-${commentId}`, callback)
        ensureSimulationCommentsSubscription(productId, simulationId)
        const value = CacheAPI.getSimulationComment(productId, simulationId, commentId)
        if (value) {
            callback(value)
        }
        return unsub
    },

    subscribeMembers(productId: string, callback: Callback<MemberRead[]>): Unsubscribe {
        return subscribeProductList(productId, 'members', MEMBERS_CALLBACKS, productId, callback, CacheAPI.getMembers(productId))
    },
    subscribeIssues(productId: string, callback: Callback<IssueRead[]>): Unsubscribe {
        return subscribeProductList(productId, 'issues', ISSUES_CALLBACKS, productId, callback, CacheAPI.getIssues(productId))
    },
    subscribeComments(productId: string, issueId: string, callback: Callback<CommentRead[]>): Unsubscribe {
        const key = `${productId}-${issueId}`
        const unsub = subscribe(COMMENTS_CALLBACKS, key, callback)
        ensureCommentsSubscription(productId, issueId)
        const list = CacheAPI.getComments(productId, issueId)
        if (list.length > 0) {
            callback(list)
        }
        return unsub
    },
    subscribeAttachments(productId: string, callback: Callback<AttachmentRead[]>): Unsubscribe {
        return subscribeProductList(productId, 'attachments', ATTACHMENTS_CALLBACKS, productId, callback, CacheAPI.getAttachments(productId))
    },
    subscribeMilestones(productId: string, callback: Callback<MilestoneRead[]>): Unsubscribe {
        return subscribeProductList(productId, 'milestones', MILESTONES_CALLBACKS, productId, callback, CacheAPI.getMilestones(productId))
    },
    subscribeVersions(productId: string, callback: Callback<VersionRead[]>): Unsubscribe {
        return subscribeProductList(productId, 'versions', VERSIONS_CALLBACKS, productId, callback, CacheAPI.getVersions(productId))
    },
    subscribeSimulations(productId: string, callback: Callback<SimulationRead[]>): Unsubscribe {
        return subscribeProductList(productId, 'simulations', SIMULATIONS_CALLBACKS, productId, callback, CacheAPI.getSimulations(productId))
    },
    subscribeSimulationComments(productId: string, simulationId: string, callback: Callback<SimulationCommentRead[]>): Unsubscribe {
        const key = `${productId}-${simulationId}`
        const unsub = subscribe(SIMULATION_COMMENTS_CALLBACKS, key, callback)
        ensureSimulationCommentsSubscription(productId, simulationId)
        const list = CacheAPI.getSimulationComments(productId, simulationId)
        if (list.length > 0) {
            callback(list)
        }
        return unsub
    },

    putUser(user: UserRead): UserRead {
        return update(USER_CACHE, {}, USER_CALLBACKS, {}, user.userId, '', user)
    },
    putProduct(product: ProductRead): ProductRead {
        return update(PRODUCT_CACHE, {}, PRODUCT_CALLBACKS, {}, product.productId, '', product)
    },
    putMember(member: MemberRead): MemberRead {
        return update(MEMBER_CACHE, MEMBERS_CACHE, MEMBER_CALLBACKS, MEMBERS_CALLBACKS, `${member.productId}-${member.memberId}`, member.productId, member)
    },
    putIssue(issue: IssueRead): IssueRead {
        return update(ISSUE_CACHE, ISSUES_CACHE, ISSUE_CALLBACKS, ISSUES_CALLBACKS, `${issue.productId}-${issue.issueId}`, issue.productId, issue)
    },
    putComment(comment: CommentRead): CommentRead {
        return update(COMMENT_CACHE, COMMENTS_CACHE, COMMENT_CALLBACKS, COMMENTS_CALLBACKS, `${comment.productId}-${comment.issueId}-${comment.commentId}`, `${comment.productId}-${comment.issueId}`, comment)
    },
    putAttachment(attachment: AttachmentRead): AttachmentRead {
        registerFileProductHint(`${attachment.attachmentId}/${attachment.name}`, attachment.productId)
        return update(ATTACHMENT_CACHE, ATTACHMENTS_CACHE, ATTACHMENT_CALLBACKS, ATTACHMENTS_CALLBACKS, `${attachment.productId}-${attachment.attachmentId}`, attachment.productId, attachment)
    },
    putMilestone(milestone: MilestoneRead): MilestoneRead {
        return update(MILESTONE_CACHE, MILESTONES_CACHE, MILESTONE_CALLBACKS, MILESTONES_CALLBACKS, `${milestone.productId}-${milestone.milestoneId}`, milestone.productId, milestone)
    },
    putVersion(version: VersionRead): VersionRead {
        if (version.modelType) {
            registerFileProductHint(`${version.versionId}.${version.modelType}`, version.productId)
            if (version.modelType === 'ldr') {
                registerFileProductHint(`${version.versionId}-packed.ldr`, version.productId)
            }
        }
        if (version.deltaType) {
            registerFileProductHint(`${version.versionId}.${version.deltaType}`, version.productId)
        }
        if (version.imageType) {
            registerFileProductHint(`${version.versionId}.${version.imageType}`, version.productId)
        }
        return update(VERSION_CACHE, VERSIONS_CACHE, VERSION_CALLBACKS, VERSIONS_CALLBACKS, `${version.productId}-${version.versionId}`, version.productId, version)
    },
    putSimulation(simulation: SimulationRead): SimulationRead {
        return update(SIMULATION_CACHE, SIMULATIONS_CACHE, SIMULATION_CALLBACKS, SIMULATIONS_CALLBACKS, `${simulation.productId}-${simulation.simulationId}`, simulation.productId, simulation)
    },
    putSimulationComment(comment: SimulationCommentRead): SimulationCommentRead {
        return update(SIMULATION_COMMENT_CACHE, SIMULATION_COMMENTS_CACHE, SIMULATION_COMMENT_CALLBACKS, SIMULATION_COMMENTS_CALLBACKS, `${comment.productId}-${comment.simulationId}-${comment.commentId}`, `${comment.productId}-${comment.simulationId}`, comment)
    },

    clearFile(fileId: string): void {
        delete FILE_REQUEST[fileId]
        for (const key of Object.keys(FILE_REQUEST)) {
            if (key.endsWith(`:${fileId}`)) {
                delete FILE_REQUEST[key]
            }
        }
        for (const key of Object.keys(FILE_URL_REQUEST)) {
            if (key.endsWith(`/${fileId}`)) {
                delete FILE_URL_REQUEST[key]
            }
        }
    },

    clear(): void {
        for (const key of Object.keys(USER_SUBSCRIPTIONS)) {
            USER_SUBSCRIPTIONS[key]?.()
            delete USER_SUBSCRIPTIONS[key]
        }
        for (const key of Object.keys(PRODUCT_SUBSCRIPTIONS)) {
            PRODUCT_SUBSCRIPTIONS[key]?.()
            delete PRODUCT_SUBSCRIPTIONS[key]
        }
        for (const key of Object.keys(COMMENTS_SUBSCRIPTIONS)) {
            COMMENTS_SUBSCRIPTIONS[key]?.()
            delete COMMENTS_SUBSCRIPTIONS[key]
        }
        for (const key of Object.keys(SIMULATION_COMMENTS_SUBSCRIPTIONS)) {
            SIMULATION_COMMENTS_SUBSCRIPTIONS[key]?.()
            delete SIMULATION_COMMENTS_SUBSCRIPTIONS[key]
        }
        clearIndex(FILE_REQUEST)
        clearIndex(FILE_URL_REQUEST)
        clearIndex(USER_CACHE)
        clearIndex(PRODUCT_CACHE)
        clearIndex(MEMBER_CACHE)
        clearIndex(ISSUE_CACHE)
        clearIndex(COMMENT_CACHE)
        clearIndex(ATTACHMENT_CACHE)
        clearIndex(MILESTONE_CACHE)
        clearIndex(VERSION_CACHE)
        clearIndex(SIMULATION_CACHE)
        clearIndex(SIMULATION_COMMENT_CACHE)
        clearIndex(MEMBERS_CACHE)
        clearIndex(ISSUES_CACHE)
        clearIndex(COMMENTS_CACHE)
        clearIndex(ATTACHMENTS_CACHE)
        clearIndex(MILESTONES_CACHE)
        clearIndex(VERSIONS_CACHE)
        clearIndex(SIMULATIONS_CACHE)
        clearIndex(SIMULATION_COMMENTS_CACHE)
        clearIndex(VERSION_UVR_CACHE)
    }
}
