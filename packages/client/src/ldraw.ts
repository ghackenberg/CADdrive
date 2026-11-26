import { buildStorageMediaUrl, ensureFirebase, getFirebaseRuntimeSync } from './firebase'

export interface LDrawIndexManifest {
    version: number
    generatedAt: string
    files: { [name: string]: string }
    lowerFiles: { [lowerName: string]: string }
}

const INDEX_STORAGE_PATH = 'ldraw-library/ldraw-index.json'

let manifestPromise: Promise<LDrawIndexManifest | null> | null = null
let cachedManifest: LDrawIndexManifest | null = null
let manifestMissing = false
const PART_TEXT_CACHE = new Map<string, Promise<string>>()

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
            const files = raw.files || {}
            const lowerFiles: { [lowerName: string]: string } = raw.lowerFiles || {}
            if (!raw.lowerFiles) {
                for (const [key, value] of Object.entries(files)) {
                    lowerFiles[key.toLowerCase()] = value
                }
            }
            cachedManifest = {
                version: raw.version || 1,
                generatedAt: raw.generatedAt || '',
                files,
                lowerFiles
            }
            return cachedManifest
        })().catch(error => {
            manifestPromise = null
            throw error
        })
    }
    return manifestPromise
}

function normalizeCandidateNames(nameOrUrl: string): string[] {
    const clean = nameOrUrl.replace(/^\/rest\/parts\//i, '').replace(/\\/g, '/').trim()
    const base = clean.includes('/') ? clean.substring(clean.lastIndexOf('/') + 1) : clean
    const candidates = [clean, base]
    return candidates.filter((entry, idx) => Boolean(entry) && candidates.indexOf(entry) === idx)
}

export function resolveLDrawStoragePathSync(nameOrUrl: string): string | null {
    if (!cachedManifest) {
        return null
    }
    for (const candidate of normalizeCandidateNames(nameOrUrl)) {
        const direct = cachedManifest.files[candidate]
        if (direct) {
            return direct
        }
        const lowered = cachedManifest.lowerFiles[candidate.toLowerCase()]
        if (lowered) {
            return lowered
        }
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
    const clean = nameOrUrl.replace(/^\/rest\/parts\//i, '').replace(/^\/+/, '')
    if (runtime) {
        const fallbackPath = clean.toLowerCase() === 'ldconfig.ldr'
            ? 'ldraw-library/assets/LDConfig.ldr'
            : clean.toLowerCase().endsWith('.png')
                ? `ldraw-library/assets/parts/${clean}`
                : `ldraw-library/assets/parts/${clean}`
        return buildStorageMediaUrl(fallbackPath, runtime)
    }
    return `/rest/parts/${clean}`
}

export async function resolveLDrawPartUrl(nameOrUrl: string): Promise<string> {
    const runtime = await ensureFirebase()
    await ensureLDrawIndex()
    const storagePath = resolveLDrawStoragePathSync(nameOrUrl)
    if (storagePath) {
        return buildStorageMediaUrl(storagePath, runtime)
    }
    const clean = nameOrUrl.replace(/^\/rest\/parts\//i, '').replace(/^\/+/, '')
    return buildStorageMediaUrl(`ldraw-library/assets/parts/${clean}`, runtime)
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
