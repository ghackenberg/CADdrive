import { disposeObjectResources } from 'productboard-ldraw'

import { render } from './render'
import { parseLDrawModel } from '../loaders/ldraw'

const CACHE_NAME = 'caddrive-ldraw-thumbnails-v1'
const MEMORY_CACHE = new Map<string, string>()
const IN_FLIGHT = new Map<string, Promise<string | null>>()

function normalizeBlockKey(block: string): string {
    return block.replace(/\\/g, '/').replace(/^.*\//, '').replace(/\.(?:png|dat)$/i, '').toLowerCase()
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

export function getCachedPartThumbnailSync(block: string): string | undefined {
    return MEMORY_CACHE.get(normalizeBlockKey(block))
}

export function getOrRenderPartThumbnail(block: string): Promise<string | null> {
    const key = normalizeBlockKey(block)
    const cached = MEMORY_CACHE.get(key)
    if (cached) {
        return Promise.resolve(cached)
    }
    const pending = IN_FLIGHT.get(key)
    if (pending) {
        return pending
    }
    const task = (async (): Promise<string | null> => {
        const persisted = await readPersistentThumbnail(key)
        if (persisted) {
            MEMORY_CACHE.set(key, persisted)
            return persisted
        }
        const file = `${key}.dat`
        const parsed = await parseLDrawModel(file, `1 16 0 0 0 1 0 0 0 1 0 0 0 1 ${file}`, undefined, false)
        try {
            const result = await render(parsed, 160, 160)
            MEMORY_CACHE.set(key, result.dataUrl)
            await writePersistentThumbnail(key, result.blob)
            return result.dataUrl
        } finally {
            disposeObjectResources(parsed)
        }
    })().catch(() => null).finally(() => {
        IN_FLIGHT.delete(key)
    })
    IN_FLIGHT.set(key, task)
    return task
}
