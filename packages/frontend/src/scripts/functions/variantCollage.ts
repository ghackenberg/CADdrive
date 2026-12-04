import { Group, Object3D } from 'three'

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
    applyOrientationToObject,
    canonicalizeUvrId,
    CustomLDrawDocument,
    CustomLDrawModel,
    CustomLDrawModelPart,
    CustomLDrawSubmodel,
    instantiateWrappedPart,
    ldrawModelToCustomDocument,
    normalizeCustomLDrawModel,
    parseLDrawSnippet,
    Parser
} from 'productboard-ldraw'

import { disposeReplayGroup, yieldToMainThread } from './editor'
import { render } from './render'
import {
    arrangeVariantCollageGroups,
    CollageGroupInput,
    deriveAllUvrVariantEntries,
    VariantCollageEntry
} from './variantCollageLayout'
import { LDRAW_LOADER, loadMaterials } from '../loaders/ldraw'

export * from './variantCollageLayout'

export const VARIANT_COLLAGE_GROUP_FLAG = 'isVariantCollage'
const VARIANT_THUMB_CACHE_NAME = 'caddrive-variant-collage-v1'
const VARIANT_THUMB_CACHE_ORIGIN = 'https://caddrive.local/variant-collage/'
const VARIANT_THUMB_WIDTH = 160
const VARIANT_THUMB_HEIGHT = 160

export interface VariantCollageTile {
    id: string
    name: string
    displayName: string
    dataUrl?: string
}

const VARIANT_THUMB_DATA_CACHE = new Map<string, string>()
const VARIANT_TILES_INFLIGHT = new Map<string, Promise<VariantCollageTile[]>>()

export function isVariantCollageGroup(object: Object3D | null | undefined): boolean {
    return Boolean(object?.userData?.[VARIANT_COLLAGE_GROUP_FLAG])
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

function collectLeafPartKeysForDocuments(
    entries: VariantCollageEntry[]
): Map<string, { color: string; name: string }> {
    const keys = new Map<string, { color: string; name: string }>()
    for (const entry of entries) {
        const doc = entry.derivedDocument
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

async function loadLeafPrototypesForEntries(entries: VariantCollageEntry[]): Promise<Map<string, Group>> {
    await ensureLDrawEnvironment()
    const leafKeys = collectLeafPartKeysForDocuments(entries)
    const prototypes = new Map<string, Group>()
    await Promise.all(
        Array.from(leafKeys.entries()).map(async ([key, spec]) => {
            const snippet = `1 ${spec.color} 0 0 0 1 0 0 0 1 0 0 0 1 ${spec.name}`
            const loaded = await parseLDrawSnippet(LDRAW_LOADER, snippet)
            prototypes.set(key, loaded)
        })
    )
    return prototypes
}

function populateCustomGroupFromPrototypes(
    targetGroup: Group,
    parts: CustomLDrawModelPart[],
    submodelMap: Map<string, CustomLDrawSubmodel>,
    prototypes: Map<string, Group>,
    stack: Set<string>
): void {
    for (const part of parts) {
        const subName = part.submodel || (!part.name.toLowerCase().endsWith('.dat') && submodelMap.has(part.name) ? part.name : undefined)
        if (subName && submodelMap.has(subName)) {
            if (stack.has(subName)) {
                continue
            }
            const submodel = submodelMap.get(subName)
            if (!submodel) {
                continue
            }
            const subGroup = new Group()
            subGroup.name = submodel.name
            subGroup.userData['id'] = part.id
            subGroup.userData['submodel'] = submodel.name
            subGroup.userData['isSubmodel'] = true
            applyOrientationToObject(subGroup, part.position, part.orientation)
            stack.add(subName)
            populateCustomGroupFromPrototypes(subGroup, submodel.parts, submodelMap, prototypes, stack)
            stack.delete(subName)
            targetGroup.add(subGroup)
        } else {
            const prototype = prototypes.get(`${part.color}::${part.name}`)
            if (!prototype) {
                continue
            }
            const copy = instantiateWrappedPart(prototype, part.id, part.name)
            if (!copy) {
                continue
            }
            applyOrientationToObject(copy, part.position, part.orientation)
            targetGroup.add(copy)
        }
    }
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

    populateCustomGroupFromPrototypes(variantGroup, doc.parts, submodelMap, prototypes, new Set<string>())
    variantGroup.rotation.x = Math.PI
    variantGroup.updateMatrixWorld(true)

    return variantGroup
}

export async function buildVariantCollageGroupFromDocument(doc: CustomLDrawDocument): Promise<Group | null> {
    const entries = deriveAllUvrVariantEntries(doc)
    if (entries.length < 2) {
        return null
    }

    const prototypes = await loadLeafPrototypesForEntries(entries)
    const inputs: CollageGroupInput[] = entries.map(entry => ({
        id: entry.id,
        name: entry.name,
        displayName: entry.displayName,
        group: buildVariantGroupFromEntry(entry, prototypes)
    }))
    prototypes.clear()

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
    if (!isLDrawCollagePath(path)) {
        return null
    }
    const raw = await CacheAPI.loadFile(path)
    const doc = decodeDocumentFromPath(path, raw)
    if (!doc) {
        return null
    }
    return buildVariantCollageGroupFromDocument(doc)
}

function makeVariantThumbCacheKey(version: VersionRead, cfgId: string): string {
    return `${version.versionId}:${version.updated}:${cfgId}`
}

async function readCachedVariantThumbDataUrl(cacheKey: string): Promise<string | undefined> {
    const memHit = VARIANT_THUMB_DATA_CACHE.get(cacheKey)
    if (memHit) {
        return memHit
    }
    if (typeof caches === 'undefined') {
        return undefined
    }
    try {
        const cache = await caches.open(VARIANT_THUMB_CACHE_NAME)
        const match = await cache.match(VARIANT_THUMB_CACHE_ORIGIN + encodeURIComponent(cacheKey))
        if (!match) {
            return undefined
        }
        const text = await match.text()
        if (text.startsWith('data:image/')) {
            VARIANT_THUMB_DATA_CACHE.set(cacheKey, text)
            return text
        }
    } catch {
        // Ignore CacheStorage availability errors in restricted contexts
    }
    return undefined
}

async function writeCachedVariantThumbDataUrl(cacheKey: string, dataUrl: string): Promise<void> {
    VARIANT_THUMB_DATA_CACHE.set(cacheKey, dataUrl)
    if (typeof caches === 'undefined') {
        return
    }
    try {
        const cache = await caches.open(VARIANT_THUMB_CACHE_NAME)
        await cache.put(
            VARIANT_THUMB_CACHE_ORIGIN + encodeURIComponent(cacheKey),
            new Response(dataUrl, {
                headers: { 'Content-Type': 'text/plain; charset=utf-8' }
            })
        )
    } catch {
        // Ignore CacheStorage quota or security errors
    }
}

export function getCachedVariantCollageTile(
    tiles: VariantCollageTile[] | undefined,
    variantName: string
): VariantCollageTile | undefined {
    if (!tiles || tiles.length === 0) {
        return undefined
    }
    const exact = tiles.find(tile => tile.name === variantName)
    if (exact) {
        return exact
    }
    const target = canonicalizeUvrId(variantName)
    return tiles.find(tile => canonicalizeUvrId(tile.name) === target || canonicalizeUvrId(tile.id) === target)
}

export async function buildVersionVariantCollageTiles(
    version: VersionRead,
    summary?: UvrVersionSummary,
    onProgress?: (tiles: VariantCollageTile[]) => void
): Promise<VariantCollageTile[]> {
    if (summary && (!summary.isUvr || summary.variantNames.length < 2)) {
        return []
    }
    if (!version.modelType || !isLDrawCollagePath(`${version.versionId}.${version.modelType}`)) {
        return []
    }

    const versionBatchKey = `${version.versionId}:${version.updated}`
    const existingInflight = VARIANT_TILES_INFLIGHT.get(versionBatchKey)
    if (existingInflight) {
        const result = await existingInflight
        onProgress?.(result)
        return result
    }

    const job = (async (): Promise<VariantCollageTile[]> => {
        const path = `${version.versionId}.${version.modelType}`
        const raw = await CacheAPI.loadFile(path)
        const doc = decodeDocumentFromPath(path, raw)
        if (!doc) {
            return []
        }
        const entries = deriveAllUvrVariantEntries(doc)
        if (entries.length < 2) {
            return []
        }

        const tiles: VariantCollageTile[] = await Promise.all(
            entries.map(async entry => {
                const cacheKey = makeVariantThumbCacheKey(version, entry.id)
                const dataUrl = await readCachedVariantThumbDataUrl(cacheKey)
                return {
                    id: entry.id,
                    name: entry.name,
                    displayName: entry.displayName,
                    dataUrl
                }
            })
        )

        const uncachedIndexes: number[] = []
        tiles.forEach((tile, idx) => {
            if (!tile.dataUrl) {
                uncachedIndexes.push(idx)
            }
        })

        if (uncachedIndexes.length === 0) {
            onProgress?.(tiles.map(t => ({ ...t })))
            return tiles
        }

        if (tiles.some(tile => Boolean(tile.dataUrl))) {
            onProgress?.(tiles.map(t => ({ ...t })))
        }

        const uncachedEntries = uncachedIndexes.map(idx => entries[idx])
        const prototypes = await loadLeafPrototypesForEntries(uncachedEntries)

        try {
            for (let i = 0; i < uncachedIndexes.length; i++) {
                const targetIndex = uncachedIndexes[i]
                const entry = entries[targetIndex]
                const cacheKey = makeVariantThumbCacheKey(version, entry.id)
                const tempGroup = buildVariantGroupFromEntry(entry, prototypes)
                try {
                    const rendered = await render(tempGroup, VARIANT_THUMB_WIDTH, VARIANT_THUMB_HEIGHT)
                    tiles[targetIndex] = {
                        ...tiles[targetIndex],
                        dataUrl: rendered.dataUrl
                    }
                    await writeCachedVariantThumbDataUrl(cacheKey, rendered.dataUrl)
                    onProgress?.(tiles.map(t => ({ ...t })))
                } finally {
                    if (tempGroup.parent) {
                        tempGroup.parent.remove(tempGroup)
                    }
                    disposeReplayGroup(tempGroup, LDRAW_LOADER.materials || [])
                    tempGroup.clear()
                }
                if (i + 1 < uncachedIndexes.length) {
                    await yieldToMainThread()
                }
            }
        } finally {
            prototypes.clear()
        }

        return tiles
    })()

    VARIANT_TILES_INFLIGHT.set(versionBatchKey, job)
    try {
        return await job
    } finally {
        VARIANT_TILES_INFLIGHT.delete(versionBatchKey)
    }
}
