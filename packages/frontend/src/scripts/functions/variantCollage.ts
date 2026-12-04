import { Box3, Group } from 'three'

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

import { disposeReplayGroup } from './editor'
import { renderVariantCollagePreview } from './render'
import {
    arrangeVariantCollageGroups,
    CollageGroupInput,
    deriveAllUvrVariantEntries,
    VARIANT_COLLAGE_GROUP_FLAG,
    VariantCollageEntry
} from './variantCollageLayout'
import { LDRAW_LOADER, loadMaterials } from '../loaders/ldraw'

export * from './variantCollageLayout'

const VARIANT_PREVIEW_CACHE_NAME = 'caddrive-variant-collage-single-v1'
const VARIANT_PREVIEW_CACHE_ORIGIN = 'https://caddrive.local/variant-collage-single/'
const VARIANT_PREVIEW_WIDTH = 480
const VARIANT_PREVIEW_HEIGHT = 480

const VARIANT_PREVIEW_DATA_CACHE = new Map<string, string>()
const VARIANT_PREVIEW_INFLIGHT = new Map<string, Promise<string | null>>()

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
            try {
                const loaded = await parseLDrawSnippet(LDRAW_LOADER, snippet)
                prototypes.set(key, loaded)
            } catch {
                // Skip individual missing/unparseable parts so remaining geometry still renders
            }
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

function makeVariantPreviewCacheKey(version: VersionRead): string {
    return `${version.versionId}:${version.updated}`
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
    summary?: UvrVersionSummary
): Promise<string | null> {
    if (summary && (!summary.isUvr || summary.variantNames.length < 2)) {
        return null
    }
    if (!version.modelType || !isLDrawCollagePath(`${version.versionId}.${version.modelType}`)) {
        return null
    }

    const cacheKey = makeVariantPreviewCacheKey(version)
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
                VARIANT_PREVIEW_HEIGHT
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
