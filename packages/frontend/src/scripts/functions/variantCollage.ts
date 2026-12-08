import { Box3, Group, Object3D } from 'three'

import {
    CacheAPI,
    ensureFirebase,
    ensureLDrawIndex,
    getFirebaseRuntimeSync,
    hasLDrawIndexLoaded,
    UvrVersionSummary
} from 'productboard-client'
import { VersionRead } from 'productboard-common'
import {
    CustomLDrawDocument,
    CustomLDrawModel,
    CustomLDrawModelPart,
    CustomLDrawSubmodel,
    deriveUvrVariant,
    ldrawModelToCustomDocument,
    normalizeCustomLDrawModel,
    parseLDrawSnippet,
    Parser,
    parseUvrModel,
    parseUvrSubmodelName,
    populateCustomLDrawGroup
} from 'productboard-ldraw'

import { makeVariantModelCacheKey, VariantSelection } from './compareVariants'
import { disposeReplayGroup } from './editor'
import { renderVariantCollagePreview } from './render'
import {
    arrangeVariantCollageGroups,
    CollageGroupInput,
    deriveAllUvrVariantEntries,
    isVariantCollageGroup,
    VARIANT_COLLAGE_GROUP_FLAG,
    VariantCollageEntry
} from './variantCollageLayout'
import { getInitialResolvedTheme, ResolvedTheme } from '../contexts/Theme'
import { LDRAW_LOADER, loadMaterials } from '../loaders/ldraw'

export * from './variantCollageLayout'

export const VARIANT_CONFIGURED_GROUP_FLAG = 'isConfiguredVariant'

const MAX_LEAF_PROTOTYPE_CACHE_SIZE = 2000
const MAX_VARIANT_DOCUMENT_CACHE_SIZE = 32
const DEFAULT_VARIANT_MODEL_CACHE_SIZE = 16

const LEAF_PROTOTYPE_CACHE = new Map<string, Group>()
const LEAF_PROTOTYPE_INFLIGHT = new Map<string, Promise<Group | null>>()
let leafPrototypeGeneration = 0

const VARIANT_DOCUMENT_CACHE = new Map<string, CustomLDrawDocument | null>()
const VARIANT_DOCUMENT_INFLIGHT = new Map<string, Promise<CustomLDrawDocument | null>>()
const variantDocumentGenerations = new Map<string, number>()

const VARIANT_PREVIEW_CACHE_NAME = 'caddrive-variant-collage-single-v1'
const VARIANT_PREVIEW_CACHE_ORIGIN = 'https://caddrive.local/variant-collage-single/'
const VARIANT_PREVIEW_WIDTH = 480
const VARIANT_PREVIEW_HEIGHT = 480

const VARIANT_PREVIEW_DATA_CACHE = new Map<string, string>()
const VARIANT_PREVIEW_INFLIGHT = new Map<string, Promise<string | null>>()

export interface LeafPrototypeLoaderDeps {
    ensureEnvironment?: () => Promise<void>
    loadSnippet?: (snippet: string) => Promise<Group>
}

export interface BuildConfiguredVariantOptions {
    name?: string
    deps?: LeafPrototypeLoaderDeps
}

export function isConfiguredVariantGroup(object: Object3D | null | undefined): boolean {
    return Boolean(object?.userData?.[VARIANT_CONFIGURED_GROUP_FLAG])
}

export function isVariantBuiltGroup(object: Object3D | null | undefined): boolean {
    return isVariantCollageGroup(object) || isConfiguredVariantGroup(object)
}

export function getLeafPrototypeCacheSize(): number {
    return LEAF_PROTOTYPE_CACHE.size
}

export function clearLeafPrototypeCache(): void {
    leafPrototypeGeneration += 1
    LEAF_PROTOTYPE_CACHE.clear()
    LEAF_PROTOTYPE_INFLIGHT.clear()
}

export function clearVariantDocumentCache(path?: string): void {
    if (path) {
        variantDocumentGenerations.set(path, (variantDocumentGenerations.get(path) ?? 0) + 1)
        VARIANT_DOCUMENT_CACHE.delete(path)
        VARIANT_DOCUMENT_INFLIGHT.delete(path)
        return
    }
    for (const key of variantDocumentGenerations.keys()) {
        variantDocumentGenerations.set(key, (variantDocumentGenerations.get(key) ?? 0) + 1)
    }
    VARIANT_DOCUMENT_CACHE.clear()
    VARIANT_DOCUMENT_INFLIGHT.clear()
}

export function isLDrawCollagePath(path: string | undefined): boolean {
    if (!path) {
        return false
    }
    const lower = path.toLowerCase()
    return lower.endsWith('.ldraw-model') || lower.endsWith('.ldr') || lower.endsWith('.mpd')
}

async function ensureLDrawEnvironment(): Promise<void> {
    await loadMaterials()
    if (!getFirebaseRuntimeSync()) {
        await ensureFirebase()
    }
    if (!hasLDrawIndexLoaded()) {
        await ensureLDrawIndex().catch(() => null)
    }
}

function decodeDocumentFromPath(path: string, buffer: ArrayBuffer): CustomLDrawDocument | null {
    const lower = path.toLowerCase()
    const text = new TextDecoder().decode(buffer)
    if (lower.endsWith('.ldraw-model')) {
        const parsed = JSON.parse(text) as CustomLDrawModel
        return normalizeCustomLDrawModel(parsed)
    }
    if (lower.endsWith('.ldr') || lower.endsWith('.mpd')) {
        const parsedModel = new Parser().parse(text, path)
        return ldrawModelToCustomDocument(parsedModel)
    }
    return null
}

function setCachedDocument(path: string, doc: CustomLDrawDocument | null): void {
    if (VARIANT_DOCUMENT_CACHE.has(path)) {
        VARIANT_DOCUMENT_CACHE.delete(path)
    } else if (VARIANT_DOCUMENT_CACHE.size >= MAX_VARIANT_DOCUMENT_CACHE_SIZE) {
        const oldest = VARIANT_DOCUMENT_CACHE.keys().next().value
        if (oldest !== undefined) {
            VARIANT_DOCUMENT_CACHE.delete(oldest)
        }
    }
    VARIANT_DOCUMENT_CACHE.set(path, doc)
}

export async function loadLDrawDocumentFromPath(
    path: string,
    loadFile: (filePath: string) => Promise<ArrayBuffer> = CacheAPI.loadFile
): Promise<CustomLDrawDocument | null> {
    if (!isLDrawCollagePath(path)) {
        return null
    }
    if (VARIANT_DOCUMENT_CACHE.has(path)) {
        const hit = VARIANT_DOCUMENT_CACHE.get(path) ?? null
        VARIANT_DOCUMENT_CACHE.delete(path)
        VARIANT_DOCUMENT_CACHE.set(path, hit)
        return hit
    }
    const inflight = VARIANT_DOCUMENT_INFLIGHT.get(path)
    if (inflight) {
        return inflight
    }
    const startGen = variantDocumentGenerations.get(path) ?? 0
    const job = (async (): Promise<CustomLDrawDocument | null> => {
        const raw = await loadFile(path)
        const doc = decodeDocumentFromPath(path, raw)
        if ((variantDocumentGenerations.get(path) ?? 0) === startGen) {
            setCachedDocument(path, doc)
        }
        return doc
    })()
    VARIANT_DOCUMENT_INFLIGHT.set(path, job)
    try {
        return await job
    } finally {
        if (VARIANT_DOCUMENT_INFLIGHT.get(path) === job) {
            VARIANT_DOCUMENT_INFLIGHT.delete(path)
        }
    }
}

export function collectLeafPartKeysForDocuments(
    docs: readonly CustomLDrawDocument[]
): Map<string, { color: string; name: string }> {
    const keys = new Map<string, { color: string; name: string }>()
    for (const doc of docs) {
        const submodelNames = new Set(doc.submodels.map(sub => sub.name))
        const collectFromParts = (parts: CustomLDrawModelPart[]) => {
            for (const part of parts) {
                const subName = part.submodel || (!part.name.toLowerCase().endsWith('.dat') && submodelNames.has(part.name) ? part.name : undefined)
                if (!subName) {
                    const key = `${part.color}::${part.name}`
                    if (!keys.has(key)) {
                        keys.set(key, { color: part.color, name: part.name })
                    }
                }
            }
        }
        collectFromParts(doc.parts)
        for (const submodel of doc.submodels) {
            collectFromParts(submodel.parts)
        }
    }
    return keys
}

function storeLeafPrototype(key: string, group: Group): void {
    if (LEAF_PROTOTYPE_CACHE.has(key)) {
        LEAF_PROTOTYPE_CACHE.delete(key)
    } else if (LEAF_PROTOTYPE_CACHE.size >= MAX_LEAF_PROTOTYPE_CACHE_SIZE) {
        const oldestKey = LEAF_PROTOTYPE_CACHE.keys().next().value
        if (oldestKey !== undefined) {
            LEAF_PROTOTYPE_CACHE.delete(oldestKey)
        }
    }
    LEAF_PROTOTYPE_CACHE.set(key, group)
}

export async function loadLeafPrototypesForDocuments(
    docs: readonly CustomLDrawDocument[],
    deps?: LeafPrototypeLoaderDeps
): Promise<Map<string, Group>> {
    const leafKeys = collectLeafPartKeysForDocuments(docs)
    const prototypes = new Map<string, Group>()
    const missing: Array<[string, { color: string; name: string }]> = []

    for (const [key, spec] of leafKeys.entries()) {
        const cached = LEAF_PROTOTYPE_CACHE.get(key)
        if (cached) {
            LEAF_PROTOTYPE_CACHE.delete(key)
            LEAF_PROTOTYPE_CACHE.set(key, cached)
            prototypes.set(key, cached)
        } else {
            missing.push([key, spec])
        }
    }

    if (missing.length === 0) {
        return prototypes
    }

    if (deps?.ensureEnvironment) {
        await deps.ensureEnvironment()
    } else if (!deps?.loadSnippet) {
        await ensureLDrawEnvironment()
    }

    const loadSnippet = deps?.loadSnippet ?? (snippet => parseLDrawSnippet(LDRAW_LOADER, snippet))

    await Promise.all(
        missing.map(async ([key, spec]) => {
            const rechecked = LEAF_PROTOTYPE_CACHE.get(key)
            if (rechecked) {
                LEAF_PROTOTYPE_CACHE.delete(key)
                LEAF_PROTOTYPE_CACHE.set(key, rechecked)
                prototypes.set(key, rechecked)
                return
            }

            let job = LEAF_PROTOTYPE_INFLIGHT.get(key)
            if (!job) {
                const startGen = leafPrototypeGeneration
                const snippet = `1 ${spec.color} 0 0 0 1 0 0 0 1 0 0 0 1 ${spec.name}`
                job = loadSnippet(snippet)
                    .then(loaded => {
                        if (leafPrototypeGeneration === startGen) {
                            storeLeafPrototype(key, loaded)
                        }
                        return loaded
                    })
                    .catch(() => null)
                LEAF_PROTOTYPE_INFLIGHT.set(key, job)
                void job.finally(() => {
                    if (LEAF_PROTOTYPE_INFLIGHT.get(key) === job) {
                        LEAF_PROTOTYPE_INFLIGHT.delete(key)
                    }
                })
            }

            const loaded = await job
            if (loaded) {
                prototypes.set(key, loaded)
            }
        })
    )

    return prototypes
}

export async function buildConfiguredVariantGroup(
    doc: CustomLDrawDocument,
    options?: BuildConfiguredVariantOptions
): Promise<Group> {
    const submodelMap = new Map<string, CustomLDrawSubmodel>()
    for (const submodel of doc.submodels) {
        submodelMap.set(submodel.name, submodel)
    }

    const prototypes = await loadLeafPrototypesForDocuments([doc], options?.deps)
    const group = new Group()
    populateCustomLDrawGroup(group, doc.parts, submodelMap, prototypes, new Set<string>())
    group.name = options?.name || doc.rootName || 'Configured Variant'
    group.userData[VARIANT_CONFIGURED_GROUP_FLAG] = true
    group.rotation.x = Math.PI
    group.updateMatrixWorld(true)
    return group
}

function buildVariantGroupFromEntry(entry: VariantCollageEntry, prototypes: Map<string, Group>): Group {
    const doc = entry.derivedDocument
    const submodelMap = new Map<string, CustomLDrawSubmodel>()
    for (const submodel of doc.submodels) {
        submodelMap.set(submodel.name, submodel)
    }

    const variantGroup = new Group()
    variantGroup.name = entry.displayName
    variantGroup.userData['id'] = entry.id
    variantGroup.userData['variantId'] = entry.id
    variantGroup.userData['variantName'] = entry.name
    variantGroup.userData['submodel'] = entry.submodelName
    variantGroup.userData['isSubmodel'] = true

    populateCustomLDrawGroup(variantGroup, doc.parts, submodelMap, prototypes, new Set<string>(), entry.id)
    variantGroup.rotation.x = Math.PI
    variantGroup.updateMatrixWorld(true)

    return variantGroup
}

export async function buildVariantCollageGroupFromDocument(
    doc: CustomLDrawDocument,
    options?: { deps?: LeafPrototypeLoaderDeps }
): Promise<Group | null> {
    const entries = deriveAllUvrVariantEntries(doc)
    if (entries.length < 2) {
        return null
    }

    const prototypes = await loadLeafPrototypesForDocuments(
        entries.map(entry => entry.derivedDocument),
        options?.deps
    )
    const inputs: CollageGroupInput[] = entries.map(entry => ({
        id: entry.id,
        name: entry.name,
        displayName: entry.displayName,
        group: buildVariantGroupFromEntry(entry, prototypes)
    }))

    const layout = arrangeVariantCollageGroups(inputs)

    const collageGroup = new Group()
    collageGroup.name = doc.rootName || 'Variant Collage'
    collageGroup.userData[VARIANT_COLLAGE_GROUP_FLAG] = true
    collageGroup.userData['variantLayout'] = layout.placed

    for (const item of inputs) {
        collageGroup.add(item.group)
    }
    collageGroup.updateMatrixWorld(true)

    return collageGroup
}

export async function buildVariantCollageFromPath(path: string): Promise<Group | null> {
    const doc = await loadLDrawDocumentFromPath(path)
    if (!doc) {
        return null
    }
    return buildVariantCollageGroupFromDocument(doc)
}

function stripUvrProxySubmodels(doc: CustomLDrawDocument): CustomLDrawDocument {
    const submodelNames = new Set(doc.submodels.map(sub => sub.name))
    const isProxySubmodel = (subName: string): boolean => {
        const parsed = parseUvrSubmodelName(subName)
        return parsed.tier === 'configuration' || parsed.tier === 'constraint'
    }
    const filterNonProxyParts = (parts: readonly CustomLDrawModelPart[]): CustomLDrawModelPart[] =>
        parts
            .filter(part => {
                const subName = part.submodel || (!part.name.toLowerCase().endsWith('.dat') && submodelNames.has(part.name) ? part.name : undefined)
                return !subName || !isProxySubmodel(subName)
            })
            .map(part => ({
                ...part,
                position: { ...part.position },
                orientation: [...part.orientation]
            }))

    return {
        version: 2,
        rootName: doc.rootName,
        parts: filterNonProxyParts(doc.parts),
        submodels: doc.submodels
            .filter(sub => !isProxySubmodel(sub.name))
            .map(sub => ({
                name: sub.name,
                ...(sub.comments ? { comments: [...sub.comments] } : {}),
                parts: filterNonProxyParts(sub.parts)
            }))
    }
}

export async function buildVariantSelectionFromPath(
    path: string,
    selection: VariantSelection,
    options?: {
        deps?: LeafPrototypeLoaderDeps
        loadFile?: (filePath: string) => Promise<ArrayBuffer>
    }
): Promise<Group | null> {
    if (!isLDrawCollagePath(path)) {
        return null
    }
    const doc = await loadLDrawDocumentFromPath(path, options?.loadFile)
    if (!doc) {
        return null
    }

    if (selection.mode === 'collage') {
        return buildVariantCollageGroupFromDocument(doc, { deps: options?.deps })
    }

    const uvr = parseUvrModel(doc)
    if (!uvr.isUvrModel) {
        return null
    }

    if (selection.mode === 'all') {
        const filteredDoc = stripUvrProxySubmodels(doc)
        return buildConfiguredVariantGroup(filteredDoc, {
            name: doc.rootName || 'All Parts',
            deps: options?.deps
        })
    }

    const derivation = deriveUvrVariant(uvr, selection.featureIds ?? [], { allowInvalid: true })
    return buildConfiguredVariantGroup(derivation.derivedDocument, {
        name: doc.rootName || 'Configured Variant',
        deps: options?.deps
    })
}

export function disposeVariantGroup(group: Group): void {
    if (group.parent) {
        group.parent.remove(group)
    }
    disposeReplayGroup(group, LDRAW_LOADER.materials || [])
    group.clear()
}

interface VariantModelCacheEntry {
    key: string
    path: string
    group: Group
    refCount: number
    pendingDisposal: boolean
    disposed: boolean
}

export interface VariantModelCacheOptions {
    maxEntries?: number
    disposeGroup?: (group: Group) => void
}

export class VariantModelCache {
    private readonly maxEntries: number
    private readonly disposeGroup: (group: Group) => void
    private readonly entries = new Map<string, VariantModelCacheEntry>()
    private readonly groupToEntry = new Map<Group, VariantModelCacheEntry>()
    private readonly pathGenerations = new Map<string, number>()
    private readonly inflight = new Map<string, { path: string; generation: number; promise: Promise<Group | null> }>()

    constructor(options: VariantModelCacheOptions = {}) {
        this.maxEntries = Math.max(1, options.maxEntries ?? DEFAULT_VARIANT_MODEL_CACHE_SIZE)
        this.disposeGroup = options.disposeGroup ?? disposeVariantGroup
    }

    get size(): number {
        return this.entries.size
    }

    keys(): string[] {
        return Array.from(this.entries.keys())
    }

    getGeneration(path: string): number {
        return this.pathGenerations.get(path) ?? 0
    }

    getEntryState(group: Group): {
        key: string
        path: string
        refCount: number
        pendingDisposal: boolean
        disposed: boolean
    } | undefined {
        const entry = this.groupToEntry.get(group)
        if (!entry) {
            return undefined
        }
        return {
            key: entry.key,
            path: entry.path,
            refCount: entry.refCount,
            pendingDisposal: entry.pendingDisposal,
            disposed: entry.disposed
        }
    }

    get(key: string): Group | undefined {
        const entry = this.entries.get(key)
        if (!entry || entry.disposed) {
            return undefined
        }
        this.entries.delete(key)
        this.entries.set(key, entry)
        return entry.group
    }

    getSelection(path: string, selection?: VariantSelection): Group | undefined {
        return this.get(makeVariantModelCacheKey(path, selection))
    }

    set(key: string, path: string, group: Group): void {
        const existing = this.entries.get(key)
        if (existing) {
            if (existing.group === group) {
                existing.pendingDisposal = false
                this.entries.delete(key)
                this.entries.set(key, existing)
                return
            }
            this.entries.delete(key)
            this.scheduleOrDisposeEntry(existing)
        }

        while (this.entries.size >= this.maxEntries) {
            const oldestKey = this.entries.keys().next().value
            if (oldestKey === undefined) {
                break
            }
            const oldest = this.entries.get(oldestKey)
            this.entries.delete(oldestKey)
            if (oldest) {
                this.scheduleOrDisposeEntry(oldest)
            }
        }

        const entry: VariantModelCacheEntry = {
            key,
            path,
            group,
            refCount: 0,
            pendingDisposal: false,
            disposed: false
        }
        this.entries.set(key, entry)
        this.groupToEntry.set(group, entry)
    }

    setSelection(path: string, selection: VariantSelection | undefined, group: Group): void {
        this.set(makeVariantModelCacheKey(path, selection), path, group)
    }

    async getOrBuild(
        key: string,
        path: string,
        build: () => Promise<Group | null>
    ): Promise<Group | null> {
        const cached = this.get(key)
        if (cached) {
            return cached
        }
        const existingInflight = this.inflight.get(key)
        if (existingInflight) {
            return existingInflight.promise
        }

        const startGen = this.getGeneration(path)
        const promise = (async (): Promise<Group | null> => {
            const built = await build()
            if (!built) {
                return null
            }
            if (this.getGeneration(path) !== startGen) {
                this.disposeGroup(built)
                return null
            }
            this.set(key, path, built)
            return built
        })()

        this.inflight.set(key, { path, generation: startGen, promise })
        try {
            return await promise
        } finally {
            if (this.inflight.get(key)?.promise === promise) {
                this.inflight.delete(key)
            }
        }
    }

    async getOrBuildSelection(
        path: string,
        selection: VariantSelection | undefined,
        build: () => Promise<Group | null>
    ): Promise<Group | null> {
        return this.getOrBuild(makeVariantModelCacheKey(path, selection), path, build)
    }

    acquire(group: Group | null | undefined): number {
        if (!group) {
            return 0
        }
        const entry = this.groupToEntry.get(group)
        if (!entry || entry.disposed) {
            return 0
        }
        entry.refCount += 1
        return entry.refCount
    }

    release(group: Group | null | undefined): number {
        if (!group) {
            return 0
        }
        const entry = this.groupToEntry.get(group)
        if (!entry) {
            return 0
        }
        if (entry.refCount > 0) {
            entry.refCount -= 1
        }
        if (entry.refCount === 0 && entry.pendingDisposal && !entry.disposed) {
            this.finalizeDisposal(entry)
        }
        return entry.refCount
    }

    clearPath(path: string): void {
        if (!path) {
            return
        }
        this.pathGenerations.set(path, this.getGeneration(path) + 1)

        for (const [key, item] of Array.from(this.inflight.entries())) {
            if (item.path === path) {
                this.inflight.delete(key)
            }
        }

        for (const [key, entry] of Array.from(this.entries.entries())) {
            if (entry.path === path) {
                this.entries.delete(key)
                this.scheduleOrDisposeEntry(entry)
            }
        }
    }

    clearAll(): void {
        for (const path of this.pathGenerations.keys()) {
            this.pathGenerations.set(path, this.getGeneration(path) + 1)
        }
        this.inflight.clear()
        for (const [key, entry] of Array.from(this.entries.entries())) {
            this.entries.delete(key)
            this.scheduleOrDisposeEntry(entry)
        }
    }

    private scheduleOrDisposeEntry(entry: VariantModelCacheEntry): void {
        if (entry.disposed) {
            return
        }
        entry.pendingDisposal = true
        if (entry.refCount === 0) {
            this.finalizeDisposal(entry)
        }
    }

    private finalizeDisposal(entry: VariantModelCacheEntry): void {
        if (entry.disposed) {
            return
        }
        entry.disposed = true
        this.groupToEntry.delete(entry.group)
        this.disposeGroup(entry.group)
    }
}

export function makeVariantPreviewCacheKey(
    version: Pick<VersionRead, 'versionId' | 'updated'>,
    theme: ResolvedTheme = getInitialResolvedTheme()
): string {
    return `${version.versionId}:${version.updated}:${theme}`
}

async function readCachedVariantPreviewDataUrl(cacheKey: string): Promise<string | undefined> {
    const memHit = VARIANT_PREVIEW_DATA_CACHE.get(cacheKey)
    if (memHit) {
        return memHit
    }
    if (typeof caches === 'undefined') {
        return undefined
    }
    try {
        const cache = await caches.open(VARIANT_PREVIEW_CACHE_NAME)
        const match = await cache.match(VARIANT_PREVIEW_CACHE_ORIGIN + encodeURIComponent(cacheKey))
        if (!match) {
            return undefined
        }
        const text = await match.text()
        if (text.startsWith('data:image/')) {
            VARIANT_PREVIEW_DATA_CACHE.set(cacheKey, text)
            return text
        }
    } catch {
        // Ignore CacheStorage availability errors in restricted contexts
    }
    return undefined
}

async function writeCachedVariantPreviewDataUrl(cacheKey: string, dataUrl: string): Promise<void> {
    VARIANT_PREVIEW_DATA_CACHE.set(cacheKey, dataUrl)
    if (typeof caches === 'undefined') {
        return
    }
    try {
        const cache = await caches.open(VARIANT_PREVIEW_CACHE_NAME)
        await cache.put(
            VARIANT_PREVIEW_CACHE_ORIGIN + encodeURIComponent(cacheKey),
            new Response(dataUrl, {
                headers: { 'Content-Type': 'text/plain; charset=utf-8' }
            })
        )
    } catch {
        // Ignore CacheStorage quota or security errors
    }
}

export async function buildVersionVariantCollagePreview(
    version: VersionRead,
    summary?: UvrVersionSummary,
    theme: ResolvedTheme = getInitialResolvedTheme()
): Promise<string | null> {
    if (summary && (!summary.isUvr || summary.variantNames.length < 2)) {
        return null
    }
    if (!version.modelType || !isLDrawCollagePath(`${version.versionId}.${version.modelType}`)) {
        return null
    }

    const cacheKey = makeVariantPreviewCacheKey(version, theme)
    const existingInflight = VARIANT_PREVIEW_INFLIGHT.get(cacheKey)
    if (existingInflight) {
        return existingInflight
    }

    const job = (async (): Promise<string | null> => {
        const cached = await readCachedVariantPreviewDataUrl(cacheKey)
        if (cached) {
            return cached
        }

        const path = `${version.versionId}.${version.modelType}`
        const raw = await CacheAPI.loadFile(path)
        const doc = decodeDocumentFromPath(path, raw)
        if (!doc) {
            return null
        }

        const collageGroup = await buildVariantCollageGroupFromDocument(doc)
        if (!collageGroup) {
            return null
        }

        try {
            const contentBox = new Box3().setFromObject(collageGroup)
            if (contentBox.isEmpty()) {
                return null
            }
            const rendered = await renderVariantCollagePreview(
                collageGroup,
                VARIANT_PREVIEW_WIDTH,
                VARIANT_PREVIEW_HEIGHT,
                theme
            )
            await writeCachedVariantPreviewDataUrl(cacheKey, rendered.dataUrl)
            return rendered.dataUrl
        } finally {
            if (collageGroup.parent) {
                collageGroup.parent.remove(collageGroup)
            }
            disposeReplayGroup(collageGroup, LDRAW_LOADER.materials || [])
            collageGroup.clear()
        }
    })()

    VARIANT_PREVIEW_INFLIGHT.set(cacheKey, job)
    try {
        return await job
    } finally {
        VARIANT_PREVIEW_INFLIGHT.delete(cacheKey)
    }
}
