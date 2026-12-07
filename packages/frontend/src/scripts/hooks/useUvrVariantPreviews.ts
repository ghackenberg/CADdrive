import * as React from 'react'

import { Group, Material } from 'three'

import { deriveUvrVariant, parseCustomLDrawModel, UvrModel } from 'productboard-ldraw'

import { ResolvedTheme } from '../contexts/Theme'
import { disposeReplayGroup } from '../functions/editor'
import { renderCleanPreviewBlob } from '../functions/render'
import { LDRAW_LOADER, loadMaterials } from '../loaders/ldraw'

export interface UvrVariantPreviewRendererDeps {
    parseModel?: (docJson: string) => Promise<Group>
    renderPreviewBlob?: (group: Group, width: number, height: number, theme: ResolvedTheme) => Promise<Blob | null>
    disposeGroup?: (group: Group, sharedMaterials: Material[]) => void
    getSharedMaterials?: () => Material[]
    createObjectUrl?: (blob: Blob) => string
    revokeObjectUrl?: (url: string) => void
}

function shallowEqualPreviewUrls(
    a: Record<string, string | null>,
    b: Record<string, string | null>
): boolean {
    const keysA = Object.keys(a)
    const keysB = Object.keys(b)
    if (keysA.length !== keysB.length) {
        return false
    }
    for (const key of keysA) {
        if (a[key] !== b[key]) {
            return false
        }
    }
    return true
}

function resolveCreateObjectUrl(deps?: UvrVariantPreviewRendererDeps): ((blob: Blob) => string) | undefined {
    if (deps?.createObjectUrl) {
        return deps.createObjectUrl
    }
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        return (blob: Blob) => URL.createObjectURL(blob)
    }
    return undefined
}

function invokeRevokeObjectUrl(deps: UvrVariantPreviewRendererDeps | undefined, url: string): void {
    if (deps?.revokeObjectUrl) {
        deps.revokeObjectUrl(url)
    } else if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(url)
    }
}

export function useUvrVariantPreviews(
    uvrModel: UvrModel,
    resolvedTheme: ResolvedTheme,
    deps?: UvrVariantPreviewRendererDeps
): Record<string, string | null> {
    const previewCacheRef = React.useRef<Map<string, { signature: string; url: string | null }>>(new Map())
    const [previewUrls, setPreviewUrls] = React.useState<Record<string, string | null>>({})
    const depsRef = React.useRef<UvrVariantPreviewRendererDeps | undefined>(deps)
    depsRef.current = deps

    React.useEffect(() => {
        const currentDeps = depsRef.current
        const createObjectUrl = resolveCreateObjectUrl(currentDeps)
        const hasBrowserEnv = typeof window !== 'undefined' || Boolean(currentDeps?.createObjectUrl)

        if (
            !uvrModel.isUvrModel
            || uvrModel.configurations.length === 0
            || !hasBrowserEnv
            || !createObjectUrl
        ) {
            for (const cached of previewCacheRef.current.values()) {
                if (cached.url) {
                    invokeRevokeObjectUrl(currentDeps, cached.url)
                }
            }
            previewCacheRef.current.clear()
            setPreviewUrls(prev => (Object.keys(prev).length === 0 ? prev : {}))
            return undefined
        }

        let cancelled = false
        const nextEntries = uvrModel.configurations.map(cfg => {
            const derived = deriveUvrVariant(uvrModel, cfg.id, { allowInvalid: true })
            const hasGeometry = derived.derivedDocument.parts.length > 0
                || derived.derivedDocument.submodels.some(sub => sub.parts.length > 0)
            const docJson = JSON.stringify(derived.derivedDocument)
            const signature = `${cfg.id}::${resolvedTheme}::${docJson}`
            return { id: cfg.id, signature, hasGeometry, docJson }
        })

        const activeIds = new Set(nextEntries.map(entry => entry.id))
        for (const [cachedId, cached] of previewCacheRef.current.entries()) {
            if (!activeIds.has(cachedId)) {
                if (cached.url) {
                    invokeRevokeObjectUrl(currentDeps, cached.url)
                }
                previewCacheRef.current.delete(cachedId)
            }
        }

        const initialUrls: Record<string, string | null> = {}
        const missingEntries: typeof nextEntries = []
        for (const entry of nextEntries) {
            const cached = previewCacheRef.current.get(entry.id)
            if (cached && cached.signature === entry.signature) {
                initialUrls[entry.id] = cached.url
            } else {
                if (cached?.url) {
                    invokeRevokeObjectUrl(currentDeps, cached.url)
                }
                previewCacheRef.current.delete(entry.id)
                if (!entry.hasGeometry) {
                    previewCacheRef.current.set(entry.id, { signature: entry.signature, url: null })
                    initialUrls[entry.id] = null
                } else {
                    initialUrls[entry.id] = null
                    missingEntries.push(entry)
                }
            }
        }
        setPreviewUrls(prev => (shallowEqualPreviewUrls(prev, initialUrls) ? prev : initialUrls))

        if (missingEntries.length === 0) {
            return undefined
        }

        void (async () => {
            for (const entry of missingEntries) {
                if (cancelled) {
                    return
                }
                const activeDeps = depsRef.current
                const parseModel = activeDeps?.parseModel
                    ?? ((docJson: string) => parseCustomLDrawModel(LDRAW_LOADER, loadMaterials(), docJson))
                const renderPreviewBlob = activeDeps?.renderPreviewBlob
                    ?? ((group: Group, width: number, height: number, theme: ResolvedTheme) =>
                        renderCleanPreviewBlob(group, width, height, theme))
                const disposeGroup = activeDeps?.disposeGroup ?? disposeReplayGroup
                const getSharedMaterials = activeDeps?.getSharedMaterials
                    ?? (() => LDRAW_LOADER.materials || [])
                const activeCreateObjectUrl = resolveCreateObjectUrl(activeDeps)

                let objectUrl: string | null = null
                try {
                    const group = await parseModel(entry.docJson)
                    try {
                        group.rotation.x = Math.PI
                        const blob = await renderPreviewBlob(group, 320, 200, resolvedTheme)
                        if (blob && !cancelled && activeCreateObjectUrl) {
                            objectUrl = activeCreateObjectUrl(blob)
                        }
                    } finally {
                        disposeGroup(group, getSharedMaterials())
                    }
                } catch {
                    objectUrl = null
                }
                if (cancelled) {
                    if (objectUrl) {
                        invokeRevokeObjectUrl(depsRef.current, objectUrl)
                    }
                    return
                }
                previewCacheRef.current.set(entry.id, { signature: entry.signature, url: objectUrl })
                setPreviewUrls(prev => {
                    if (prev[entry.id] === objectUrl) {
                        return prev
                    }
                    return {
                        ...prev,
                        [entry.id]: objectUrl
                    }
                })
            }
        })()

        return () => {
            cancelled = true
        }
    }, [uvrModel, resolvedTheme])

    React.useEffect(() => () => {
        for (const cached of previewCacheRef.current.values()) {
            if (cached.url) {
                invokeRevokeObjectUrl(depsRef.current, cached.url)
            }
        }
        previewCacheRef.current.clear()
    }, [])

    return previewUrls
}
