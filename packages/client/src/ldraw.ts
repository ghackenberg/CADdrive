import { buildStorageMediaUrl, ensureFirebase, getFirebaseRuntimeSync } from './firebase'

export interface LDrawIndexManifest {
    version: number
    generatedAt: string
    mode?: string
    layout?: 'lowercase' | 'mixed'
    assetPrefix?: string
    ldConfigPath?: string
    p?: string[]
    models?: string[]
    thumbnails?: string[]
    files?: { [name: string]: string }
    lowerFiles?: { [lowerName: string]: string }
}

const INDEX_STORAGE_PATH = 'ldraw-library/ldraw-index.json'
const DEFAULT_ASSET_PREFIX = 'ldraw-library/assets'

let manifestPromise: Promise<LDrawIndexManifest | null> | null = null
let cachedManifest: LDrawIndexManifest | null = null
let manifestMissing = false
let cachedPSet = new Set<string>()
let cachedModelsSet = new Set<string>()
let cachedThumbnailsSet: Set<string> | null = null
const PART_TEXT_CACHE = new Map<string, Promise<string>>()

function applyLDrawManifest(raw: Partial<LDrawIndexManifest> | null): LDrawIndexManifest | null {
    if (!raw) {
        cachedManifest = null
        cachedPSet = new Set()
        cachedModelsSet = new Set()
        cachedThumbnailsSet = null
        return null
    }
    const files = raw.files || {}
    const lowerFiles: { [lowerName: string]: string } = raw.lowerFiles ? { ...raw.lowerFiles } : {}
    if (!raw.lowerFiles && raw.files) {
        for (const [key, value] of Object.entries(files)) {
            lowerFiles[key.toLowerCase()] = value
        }
    }
    const pList = Array.isArray(raw.p) ? raw.p.map(item => String(item).replace(/\\/g, '/').toLowerCase()) : []
    const modelsList = Array.isArray(raw.models) ? raw.models.map(item => String(item).replace(/\\/g, '/').toLowerCase()) : []
    const thumbnailsList = Array.isArray(raw.thumbnails)
        ? raw.thumbnails.map(item => String(item).replace(/\\/g, '/').replace(/^.*\//, '').replace(/\.(?:png|dat)$/i, '').toLowerCase())
        : undefined

    cachedPSet = new Set(pList)
    cachedModelsSet = new Set(modelsList)
    cachedThumbnailsSet = thumbnailsList ? new Set(thumbnailsList) : null
    cachedManifest = {
        version: raw.version || 1,
        generatedAt: raw.generatedAt || '',
        ...(raw.mode ? { mode: raw.mode } : {}),
        ...(raw.layout ? { layout: raw.layout } : {}),
        ...(raw.assetPrefix ? { assetPrefix: raw.assetPrefix } : {}),
        ...(raw.ldConfigPath ? { ldConfigPath: raw.ldConfigPath } : {}),
        ...(pList.length > 0 ? { p: pList } : {}),
        ...(modelsList.length > 0 ? { models: modelsList } : {}),
        ...(thumbnailsList ? { thumbnails: thumbnailsList } : {}),
        files,
        lowerFiles
    }
    manifestMissing = false
    return cachedManifest
}

export function setLDrawIndexManifestForTesting(manifest: Partial<LDrawIndexManifest> | null): void {
    manifestPromise = null
    manifestMissing = false
    applyLDrawManifest(manifest)
}

export async function ensureLDrawIndex(): Promise<LDrawIndexManifest | null> {
    if (cachedManifest) {
        return cachedManifest
    }
    if (manifestMissing) {
        return null
    }
    if (!manifestPromise) {
        manifestPromise = (async () => {
            const runtime = await ensureFirebase()
            const indexUrl = buildStorageMediaUrl(INDEX_STORAGE_PATH, runtime)
            const response = await fetch(indexUrl)
            if (response.status === 404) {
                manifestMissing = true
                return null
            }
            if (!response.ok) {
                throw new Error(`Failed to load LDraw index (${response.status})`)
            }
            const raw = (await response.json()) as Partial<LDrawIndexManifest>
            return applyLDrawManifest(raw)
        })().catch(error => {
            manifestPromise = null
            throw error
        })
    }
    return manifestPromise
}

export function hasLDrawIndexLoaded(): boolean {
    return Boolean(cachedManifest)
}

function normalizeLDrawRelativeInput(nameOrUrl: string): string {
    let clean = nameOrUrl
        .replace(/^\/rest\/parts\//i, '')
        .replace(/\\/g, '/')
        .replace(/\/{2,}/g, '/')
        .trim()
        .replace(/^\/+/, '')
    clean = clean.replace(/^(?:\.\/)+/, '').replace(/\/\.\//g, '/')
    const activePrefix = (cachedManifest?.assetPrefix || DEFAULT_ASSET_PREFIX).replace(/\/+$/, '').toLowerCase()
    if (activePrefix && clean.toLowerCase().startsWith(`${activePrefix}/`)) {
        clean = clean.slice(`${activePrefix}/`.length)
    } else if (clean.toLowerCase().startsWith(`${DEFAULT_ASSET_PREFIX}/`)) {
        clean = clean.slice(`${DEFAULT_ASSET_PREFIX}/`.length)
    }
    let lowered = clean.toLowerCase()
    while (/^(?:parts|p|models)\/(?:parts|p|models)\//.test(lowered)) {
        clean = clean.replace(/^[^/]+\//, '')
        lowered = clean.toLowerCase()
    }
    return clean
}

function normalizeCandidateNames(nameOrUrl: string): string[] {
    const clean = normalizeLDrawRelativeInput(nameOrUrl)
    const unprefixed = clean.replace(/^(?:parts|p|models)\//i, '')
    const base = unprefixed.includes('/') ? unprefixed.substring(unprefixed.lastIndexOf('/') + 1) : unprefixed
    const candidates = [clean, unprefixed, base]
    return candidates.filter((entry, idx) => Boolean(entry) && candidates.indexOf(entry) === idx)
}

function resolveLDrawFallbackStoragePath(nameOrUrl: string): string {
    const clean = normalizeLDrawRelativeInput(nameOrUrl).toLowerCase()
    if (!clean) {
        return `${DEFAULT_ASSET_PREFIX}/parts/`
    }
    if (clean === 'ldconfig.ldr') {
        return `${DEFAULT_ASSET_PREFIX}/ldconfig.ldr`
    }
    if (clean.startsWith('parts/') || clean.startsWith('p/') || clean.startsWith('models/')) {
        return `${DEFAULT_ASSET_PREFIX}/${clean}`
    }
    if (clean.startsWith('s/')) {
        return `${DEFAULT_ASSET_PREFIX}/parts/${clean}`
    }
    if (clean.startsWith('48/') || clean.startsWith('8/')) {
        return `${DEFAULT_ASSET_PREFIX}/p/${clean}`
    }
    return `${DEFAULT_ASSET_PREFIX}/parts/${clean}`
}

export function hasLDrawPartThumbnailSync(partName: string): boolean | null {
    if (!cachedThumbnailsSet) {
        return null
    }
    const key = normalizeLDrawRelativeInput(partName)
        .replace(/^.*\//, '')
        .replace(/\.(?:png|dat)$/i, '')
        .toLowerCase()
    return cachedThumbnailsSet.has(key)
}

export function resolveLDrawStoragePathSync(nameOrUrl: string): string | null {
    if (!cachedManifest) {
        return null
    }
    const clean = normalizeLDrawRelativeInput(nameOrUrl)
    const files = cachedManifest.files || {}
    const lowerFiles = cachedManifest.lowerFiles || {}
    for (const candidate of normalizeCandidateNames(clean)) {
        const direct = files[candidate]
        if (direct) {
            return direct
        }
        const lowered = lowerFiles[candidate.toLowerCase()]
        if (lowered) {
            return lowered
        }
    }
    if (cachedManifest.layout === 'lowercase' || cachedPSet.size > 0 || cachedModelsSet.size > 0 || Boolean(cachedManifest.ldConfigPath)) {
        const prefix = (cachedManifest.assetPrefix || DEFAULT_ASSET_PREFIX).replace(/\/+$/, '')
        const lower = clean.toLowerCase()
        if (!lower) {
            return `${prefix}/parts/`
        }
        if (lower === 'ldconfig.ldr') {
            return cachedManifest.ldConfigPath || `${prefix}/ldconfig.ldr`
        }
        const unprefixed = lower.replace(/^(?:parts|p|models)\//, '')
        if (cachedPSet.has(unprefixed)) {
            return `${prefix}/p/${unprefixed}`
        }
        if (cachedModelsSet.has(unprefixed)) {
            return `${prefix}/models/${unprefixed}`
        }
        if (lower.startsWith('parts/') || lower.startsWith('p/') || lower.startsWith('models/')) {
            return `${prefix}/${lower}`
        }
        if (lower.startsWith('s/')) {
            return `${prefix}/parts/${lower}`
        }
        if (lower.startsWith('48/') || lower.startsWith('8/')) {
            return `${prefix}/p/${lower}`
        }
        return `${prefix}/parts/${lower}`
    }
    return null
}

export function resolveLDrawPartUrlSync(nameOrUrl: string): string {
    if (/^(?:https?:|blob:|data:)/i.test(nameOrUrl)) {
        return nameOrUrl
    }
    const runtime = getFirebaseRuntimeSync()
    const storagePath = resolveLDrawStoragePathSync(nameOrUrl)
    if (runtime && storagePath) {
        return buildStorageMediaUrl(storagePath, runtime)
    }
    const clean = normalizeLDrawRelativeInput(nameOrUrl)
    if (runtime) {
        return buildStorageMediaUrl(resolveLDrawFallbackStoragePath(clean), runtime)
    }
    return `/rest/parts/${clean}`
}

export async function resolveLDrawPartUrl(nameOrUrl: string): Promise<string> {
    if (/^(?:https?:|blob:|data:)/i.test(nameOrUrl)) {
        return nameOrUrl
    }
    const runtime = await ensureFirebase()
    await ensureLDrawIndex().catch(() => null)
    const storagePath = resolveLDrawStoragePathSync(nameOrUrl)
    if (storagePath) {
        return buildStorageMediaUrl(storagePath, runtime)
    }
    return buildStorageMediaUrl(resolveLDrawFallbackStoragePath(nameOrUrl), runtime)
}

async function fetchLDrawText(name: string): Promise<string> {
    const key = name.toLowerCase()
    const existing = PART_TEXT_CACHE.get(key)
    if (existing) {
        return existing
    }
    const loadPromise = (async () => {
        const url = await resolveLDrawPartUrl(name)
        const response = await fetch(url)
        if (!response.ok) {
            throw new Error(`LDraw part not found: ${name} (${response.status})`)
        }
        return response.text()
    })().catch(error => {
        PART_TEXT_CACHE.delete(key)
        throw error
    })
    PART_TEXT_CACHE.set(key, loadPromise)
    return loadPromise
}

export async function packLDrawTextClient(rootText: string): Promise<string> {
    await ensureLDrawIndex()
    const materials = await fetchLDrawText('LDConfig.ldr')

    const seen = new Set<string>()
    const resolvedBlocks: string[] = []
    const embeddedNames = new Set<string>()

    for (const rawLine of rootText.split(/\r?\n/)) {
        const trimmed = rawLine.trim()
        if (trimmed.toUpperCase().startsWith('0 FILE ')) {
            embeddedNames.add(trimmed.substring(7).trim().toLowerCase())
        }
    }

    async function collectObject(content: string): Promise<void> {
        for (const rawLine of content.split(/\r?\n/)) {
            const line = rawLine.trim()
            if (!line.startsWith('1 ')) {
                continue
            }
            const parts = line.split(/\s+/)
            if (parts.length < 15) {
                continue
            }
            const refName = parts.slice(14).join(' ').replace(/\\/g, '/')
            const key = refName.toLowerCase()
            if (embeddedNames.has(key) || seen.has(key)) {
                continue
            }
            seen.add(key)
            const subContent = await fetchLDrawText(refName)
            await collectObject(subContent)
            resolvedBlocks.push(`0 FILE ${refName}\n${subContent}`)
        }
    }

    await collectObject(rootText)

    const blocks = [materials, ...resolvedBlocks.reverse(), rootText]
    return blocks.join('\n')
}
