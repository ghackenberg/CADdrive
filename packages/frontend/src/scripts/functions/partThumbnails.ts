import { disposeObjectResources } from 'productboard-ldraw'

import { render } from './render'
import { getInitialResolvedTheme, ResolvedTheme } from '../contexts/Theme'
import { parseLDrawModel } from '../loaders/ldraw'

const CACHE_NAME = 'caddrive-ldraw-thumbnails-v1'
const MEMORY_CACHE = new Map<string, string>()
const IN_FLIGHT = new Map<string, Promise<string | null>>()

function normalizeBlockKey(block: string): string {
    return block.replace(/\\/g, '/').replace(/^.*\//, '').replace(/\.(?:png|dat)$/i, '').toLowerCase()
}

function makePartThumbnailCacheKey(block: string, theme: ResolvedTheme): string {
    return `${normalizeBlockKey(block)}:${theme}`
}

function getCacheStorage(): CacheStorage | null {
    if (typeof window === 'undefined' || typeof caches === 'undefined') {
        return null
    }
    return caches
}

async function readPersistentThumbnail(key: string): Promise<string | null> {
    const storage = getCacheStorage()
    if (!storage) {
        return null
    }
    try {
        const cache = await storage.open(CACHE_NAME)
        const match = await cache.match(`https://ldraw-thumb.local/${encodeURIComponent(key)}.png`)
        if (!match) {
            return null
        }
        const blob = await match.blob()
        return await new Promise<string | null>(resolve => {
            const reader = new FileReader()
            reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null)
            reader.onerror = () => resolve(null)
            reader.readAsDataURL(blob)
        })
    } catch {
        return null
    }
}

async function writePersistentThumbnail(key: string, blob: Blob): Promise<void> {
    const storage = getCacheStorage()
    if (!storage) {
        return
    }
    try {
        const cache = await storage.open(CACHE_NAME)
        await cache.put(
            `https://ldraw-thumb.local/${encodeURIComponent(key)}.png`,
            new Response(blob, { headers: { 'Content-Type': 'image/png' } })
        )
    } catch {
        // Cache persistence is best-effort only
    }
}

export function getCachedPartThumbnailSync(
    block: string,
    theme: ResolvedTheme = getInitialResolvedTheme()
): string | undefined {
    return MEMORY_CACHE.get(makePartThumbnailCacheKey(block, theme))
}

export function getOrRenderPartThumbnail(
    block: string,
    theme: ResolvedTheme = getInitialResolvedTheme()
): Promise<string | null> {
    const blockKey = normalizeBlockKey(block)
    const cacheKey = `${blockKey}:${theme}`
    const cached = MEMORY_CACHE.get(cacheKey)
    if (cached) {
        return Promise.resolve(cached)
    }
    const pending = IN_FLIGHT.get(cacheKey)
    if (pending) {
        return pending
    }
    const task = (async (): Promise<string | null> => {
        const persisted = await readPersistentThumbnail(cacheKey)
        if (persisted) {
            MEMORY_CACHE.set(cacheKey, persisted)
            return persisted
        }
        const file = `${blockKey}.dat`
        const parsed = await parseLDrawModel(file, `1 16 0 0 0 1 0 0 0 1 0 0 0 1 ${file}`, undefined, false)
        try {
            const result = await render(parsed, 160, 160, theme)
            MEMORY_CACHE.set(cacheKey, result.dataUrl)
            await writePersistentThumbnail(cacheKey, result.blob)
            return result.dataUrl
        } finally {
            disposeObjectResources(parsed)
        }
    })().catch(() => null).finally(() => {
        IN_FLIGHT.delete(cacheKey)
    })
    IN_FLIGHT.set(cacheKey, task)
    return task
}
