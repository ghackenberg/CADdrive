import { useEffect, useMemo, useRef, useState } from 'react'

import { Group } from 'three'

import { CompareUvrInput, toCompareUvrModel } from '../functions/compareVariants'
import { buildVariantSelectionFromPath, isLDrawCollagePath } from '../functions/variantCollage'

export interface UseCompareTreeModelsOptions {
    pathA?: string
    pathB?: string
    uvrDocA?: CompareUvrInput
    uvrDocB?: CompareUvrInput
    loadedModels?: { model?: Group; compareModel?: Group }
    buildTreeModel?: (path: string) => Promise<Group | null>
}

export interface UseCompareTreeModelsResult {
    treeModelA: Group | undefined
    treeModelB: Group | undefined
    loading: boolean
}

const COMPARE_TREE_MODEL_PROMISES = new Map<string, Promise<Group | null>>()
const COMPARE_TREE_MODEL_RESULTS = new Map<string, Group | null>()
let compareTreeCacheGeneration = 0

export function clearCompareTreeModelCache(path?: string): void {
    if (path) {
        COMPARE_TREE_MODEL_PROMISES.delete(path)
        COMPARE_TREE_MODEL_RESULTS.delete(path)
        return
    }
    compareTreeCacheGeneration += 1
    COMPARE_TREE_MODEL_PROMISES.clear()
    COMPARE_TREE_MODEL_RESULTS.clear()
}

function defaultBuildTreeModel(path: string): Promise<Group | null> {
    return buildVariantSelectionFromPath(path, { mode: 'all' })
}

function loadCachedCompareTreeModel(
    path: string,
    builder: (targetPath: string) => Promise<Group | null>
): Promise<Group | null> {
    if (COMPARE_TREE_MODEL_RESULTS.has(path)) {
        return Promise.resolve(COMPARE_TREE_MODEL_RESULTS.get(path) ?? null)
    }
    const existing = COMPARE_TREE_MODEL_PROMISES.get(path)
    if (existing) {
        return existing
    }
    const startGen = compareTreeCacheGeneration
    const pending = builder(path)
        .then(group => {
            if (
                compareTreeCacheGeneration === startGen
                && COMPARE_TREE_MODEL_PROMISES.get(path) === pending
            ) {
                COMPARE_TREE_MODEL_RESULTS.set(path, group ?? null)
            }
            return group ?? null
        })
        .catch(() => {
            if (COMPARE_TREE_MODEL_PROMISES.get(path) === pending) {
                COMPARE_TREE_MODEL_PROMISES.delete(path)
            }
            return null
        })
    COMPARE_TREE_MODEL_PROMISES.set(path, pending)
    return pending
}

function useSideTreeModel(
    path: string | undefined,
    uvrDoc: CompareUvrInput,
    fallbackGroup: Group | undefined,
    buildTreeModel?: (targetPath: string) => Promise<Group | null>
): { treeModel: Group | undefined; loading: boolean } {
    const uvrModel = useMemo(() => toCompareUvrModel(uvrDoc), [uvrDoc])
    const needsBuild = Boolean(path && isLDrawCollagePath(path) && uvrModel?.isUvrModel)

    const buildRef = useRef(buildTreeModel)
    buildRef.current = buildTreeModel

    const [resolved, setResolved] = useState<{ path: string; group: Group | null } | null>(() => {
        if (!needsBuild || !path || !COMPARE_TREE_MODEL_RESULTS.has(path)) {
            return null
        }
        return { path, group: COMPARE_TREE_MODEL_RESULTS.get(path) ?? null }
    })

    useEffect(() => {
        if (!needsBuild || !path) {
            return undefined
        }
        if (COMPARE_TREE_MODEL_RESULTS.has(path)) {
            const cached = COMPARE_TREE_MODEL_RESULTS.get(path) ?? null
            setResolved(prev => (prev?.path === path && prev.group === cached ? prev : { path, group: cached }))
            return undefined
        }

        let cancelled = false
        const builder = buildRef.current ?? defaultBuildTreeModel
        void loadCachedCompareTreeModel(path, builder).then(group => {
            if (!cancelled) {
                setResolved({ path, group })
            }
        })
        return () => {
            cancelled = true
        }
    }, [needsBuild, path])

    if (!needsBuild) {
        return {
            treeModel: fallbackGroup,
            loading: false
        }
    }

    const cachedSync = path && COMPARE_TREE_MODEL_RESULTS.has(path)
        ? { path, group: COMPARE_TREE_MODEL_RESULTS.get(path) ?? null }
        : null
    const effective = cachedSync ?? (resolved && resolved.path === path ? resolved : null)

    if (!effective) {
        return {
            treeModel: undefined,
            loading: true
        }
    }

    return {
        treeModel: effective.group ?? fallbackGroup,
        loading: false
    }
}

export function useCompareTreeModels(
    options: UseCompareTreeModelsOptions
): UseCompareTreeModelsResult {
    const sideA = useSideTreeModel(
        options.pathA,
        options.uvrDocA,
        options.loadedModels?.model,
        options.buildTreeModel
    )
    const sideB = useSideTreeModel(
        options.pathB,
        options.uvrDocB,
        options.loadedModels?.compareModel,
        options.buildTreeModel
    )

    return {
        treeModelA: sideA.treeModel,
        treeModelB: sideB.treeModel,
        loading: sideA.loading || sideB.loading
    }
}
