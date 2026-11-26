import * as React from 'react'

import { CacheAPI, UvrVersionSummary, VersionClient } from 'productboard-client'
import { VersionRead } from 'productboard-common'
import {
    CustomLDrawDocument,
    CustomLDrawModel,
    ldrawModelToCustomDocument,
    normalizeCustomLDrawModel,
    Parser
} from 'productboard-ldraw'

export type { UvrVersionSummary }

const UVR_SUMMARY_CACHE = new Map<string, Record<string, UvrVersionSummary>>()

export function isLDrawVersionType(modelType: string | null | undefined): boolean {
    return modelType === 'ldraw-model' || modelType === 'ldr' || modelType === 'mpd'
}

export async function loadVersionAsCustomLDrawDocument(version: VersionRead): Promise<CustomLDrawDocument | null> {
    if (!isLDrawVersionType(version.modelType)) {
        return null
    }
    const raw = await CacheAPI.loadFile(`${version.versionId}.${version.modelType}`)
    const text = new TextDecoder().decode(raw)

    if (version.modelType === 'ldraw-model') {
        const parsed = JSON.parse(text) as CustomLDrawModel
        return normalizeCustomLDrawModel(parsed)
    }

    const parsedModel = new Parser().parse(text, `${version.versionId}.${version.modelType}`)
    return ldrawModelToCustomDocument(parsedModel)
}

export function useProductUvrSummaries(versions: VersionRead[] | undefined): Record<string, UvrVersionSummary> {
    const [summaries, setSummaries] = React.useState<Record<string, UvrVersionSummary>>({})

    const productId = versions && versions.length > 0 ? versions[0].productId : undefined
    const versionKey = React.useMemo(
        () => (versions || []).map(v => `${v.versionId}:${v.updated}:${v.modelType}`).join('|'),
        [versions]
    )

    React.useEffect(() => {
        if (!productId || !versions || versions.length === 0) {
            setSummaries({})
            return undefined
        }

        const hasLDraw = versions.some(v => isLDrawVersionType(v.modelType))
        if (!hasLDraw) {
            setSummaries({})
            return undefined
        }

        const cacheKey = `${productId}:${versionKey}`
        const cached = UVR_SUMMARY_CACHE.get(cacheKey)
        if (cached) {
            setSummaries(cached)
            return undefined
        }

        let cancelled = false
        VersionClient.getUvrSummaries(productId)
            .then(data => {
                if (cancelled) {
                    return
                }
                const resolved = data || {}
                UVR_SUMMARY_CACHE.set(cacheKey, resolved)
                setSummaries(resolved)
            })
            .catch(() => {
                if (!cancelled) {
                    setSummaries({})
                }
            })

        return () => {
            cancelled = true
        }
    }, [productId, versionKey, versions])

    return summaries
}
