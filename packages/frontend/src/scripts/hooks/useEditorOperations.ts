import * as React from 'react'

import { Group, Material, Object3D } from 'three'

import { VersionRead } from 'productboard-common'
import { AbstractOperation, renderPreparation } from 'productboard-ldraw'

import { createScene, disposeReplayGroup, disposeTransientMaterials, yieldToMainThread } from '../functions/editor'
import { render } from '../functions/render'
import { LDRAW_LOADER } from '../loaders/ldraw'

export type SemVerBump = 'major' | 'minor' | 'patch'

export interface SemVer {
    major: number
    minor: number
    patch: number
}

export interface EditorSelection {
    part: Object3D | undefined
    parts: Object3D[]
}

export type OperationThumbnailMap = { [operationId: string]: string }

export interface UseEditorOperationsOptions {
    model: Group | undefined
    availableMaterials: Material[] | undefined
    onSyncSelectionFromModel: () => void
}

export interface UseEditorOperationsResult {
    operations: AbstractOperation[]
    operationIndex: number
    effectiveOperationIndex: number
    thumbnails: OperationThumbnailMap
    thumbnailsGenerating: boolean
    canUndo: boolean
    canRedo: boolean
    pendingOperationsCount: number
    revision: number
    initializeOperations: (ops: AbstractOperation[], initialIndex?: number, baseSnapshot?: Group) => void
    setBaseSnapshot: (baseSnapshot: Group | undefined) => void
    addOperations: (newOperations: AbstractOperation[]) => void
    undo: () => Promise<void>
    redo: () => Promise<void>
    jumpToOperation: (targetIndex: number) => Promise<void>
    setThumbnailsActive: (active: boolean) => void
    buildDeltaPayload: (versionTag: string) => AbstractOperation[]
    bumpRevision: () => void
}

export function computeNextSemVer(
    versions: VersionRead[] | undefined,
    baseVersion: VersionRead | null | undefined,
    bump: SemVerBump
): SemVer {
    const safeVersions = versions || []
    const relative = baseVersion || (safeVersions.length > 0 ? safeVersions[safeVersions.length - 1] : null)

    if (!relative && safeVersions.length === 0) {
        if (bump === 'major') {
            return { major: 1, minor: 0, patch: 0 }
        }
        if (bump === 'minor') {
            return { major: 0, minor: 1, patch: 0 }
        }
        return { major: 0, minor: 0, patch: 1 }
    }

    if (bump === 'major') {
        let major = relative ? relative.major + 1 : 1
        while (safeVersions.some(version => version.major === major)) {
            major++
        }
        return { major, minor: 0, patch: 0 }
    }

    if (bump === 'minor') {
        const major = relative ? relative.major : 0
        let minor = relative ? relative.minor + 1 : 1
        while (safeVersions.some(version => version.major === major && version.minor === minor)) {
            minor++
        }
        return { major, minor, patch: 0 }
    }

    const major = relative ? relative.major : 0
    const minor = relative ? relative.minor : 0
    let patch = relative ? relative.patch + 1 : 1
    while (safeVersions.some(version => version.major === major && version.minor === minor && version.patch === patch)) {
        patch++
    }
    return { major, minor, patch }
}

export function formatSemVer(semver: SemVer): string {
    return `${semver.major}.${semver.minor}.${semver.patch}`
}

export function getVersionHSL(
    versionId: string | null | undefined,
    color: { [versionId: string]: number },
    versions: VersionRead[] | undefined
): string {
    if (versionId == null) {
        return 'black'
    }
    const parts = versionId.split('.')
    if (parts.length !== 3) {
        return 'gray'
    }
    const major = Number(parts[0])
    const minor = Number(parts[1])
    const patch = Number(parts[2])
    const matched = (versions || []).find(
        version => version.major === major && version.minor === minor && version.patch === patch
    )
    const hue = matched ? color[matched.versionId] : undefined
    return hue !== undefined ? `hsl(${hue}, 50%, 50%)` : 'gray'
}

export function useEditorOperations({
    model,
    availableMaterials,
    onSyncSelectionFromModel
}: UseEditorOperationsOptions): UseEditorOperationsResult {
    const [operations, setOperations] = React.useState<AbstractOperation[]>([])
    const [operationIndex, setOperationIndex] = React.useState<number>(-1)
    const [thumbnails, setThumbnails] = React.useState<OperationThumbnailMap>({})
    const [thumbnailsGenerating, setThumbnailsGenerating] = React.useState<boolean>(false)
    const [revision, setRevision] = React.useState<number>(0)

    const operationsRef = React.useRef<AbstractOperation[]>([])
    const operationIndexRef = React.useRef<number>(-1)
    const thumbnailsRef = React.useRef<OperationThumbnailMap>({})
    const thumbnailsActiveRef = React.useRef<boolean>(false)
    const baseSnapshotRef = React.useRef<Group | undefined>(undefined)
    const activeThumbnailRunRef = React.useRef<number>(0)
    const mutationQueueRef = React.useRef<Promise<void>>(Promise.resolve())
    const mountedRef = React.useRef<boolean>(true)

    const modelRef = React.useRef<Group | undefined>(model)
    modelRef.current = model

    const materialsRef = React.useRef<Material[] | undefined>(availableMaterials)
    materialsRef.current = availableMaterials

    const syncSelectionRef = React.useRef(onSyncSelectionFromModel)
    syncSelectionRef.current = onSyncSelectionFromModel

    React.useEffect(() => {
        mountedRef.current = true
        return () => {
            mountedRef.current = false
            activeThumbnailRunRef.current += 1
        }
    }, [])

    const bumpRevision = React.useCallback(() => {
        if (mountedRef.current) {
            setRevision(prev => prev + 1)
        }
    }, [])

    const runLazyThumbnailGeneration = React.useCallback(async () => {
        const materials = materialsRef.current
        const currentOps = operationsRef.current
        if (!thumbnailsActiveRef.current || !modelRef.current || !materials || currentOps.length === 0) {
            return
        }

        const missingOps = currentOps.some(
            op => op.type !== 'select' && !thumbnailsRef.current[op.operationId]
        )
        if (!missingOps) {
            return
        }

        const runId = ++activeThumbnailRunRef.current
        if (mountedRef.current) {
            setThumbnailsGenerating(true)
        }

        const replayModel = baseSnapshotRef.current
            ? baseSnapshotRef.current.clone(true)
            : createScene().model

        try {
            for (const operation of currentOps) {
                if (!mountedRef.current || activeThumbnailRunRef.current !== runId || !thumbnailsActiveRef.current) {
                    break
                }

                await operation.redo(replayModel, LDRAW_LOADER)

                if (operation.type === 'select' || thumbnailsRef.current[operation.operationId]) {
                    continue
                }

                if (!mountedRef.current || activeThumbnailRunRef.current !== runId || !thumbnailsActiveRef.current) {
                    break
                }

                const prepared = await renderPreparation(
                    operation,
                    replayModel.clone(),
                    materials,
                    LDRAW_LOADER
                )

                try {
                    const result = await render(prepared, 150, 150)
                    if (!mountedRef.current || activeThumbnailRunRef.current !== runId) {
                        break
                    }
                    const nextThumbnails: OperationThumbnailMap = {
                        ...thumbnailsRef.current,
                        [operation.operationId]: result.dataUrl
                    }
                    thumbnailsRef.current = nextThumbnails
                    setThumbnails(nextThumbnails)
                } finally {
                    disposeTransientMaterials(prepared, materials)
                }

                await yieldToMainThread()
            }
        } finally {
            disposeReplayGroup(replayModel, materials)
            if (mountedRef.current && activeThumbnailRunRef.current === runId) {
                setThumbnailsGenerating(false)
            }
        }
    }, [])

    React.useEffect(() => {
        if (thumbnailsActiveRef.current && model && availableMaterials && operations.length > 0) {
            void runLazyThumbnailGeneration()
        }
    }, [model, availableMaterials, operations, runLazyThumbnailGeneration])

    const setThumbnailsActive = React.useCallback((active: boolean) => {
        if (thumbnailsActiveRef.current === active) {
            return
        }
        thumbnailsActiveRef.current = active
        if (active) {
            void runLazyThumbnailGeneration()
        } else {
            activeThumbnailRunRef.current += 1
            if (mountedRef.current) {
                setThumbnailsGenerating(false)
            }
        }
    }, [runLazyThumbnailGeneration])

    const initializeOperations = React.useCallback((
        ops: AbstractOperation[],
        initialIndex?: number,
        baseSnapshot?: Group
    ) => {
        const clonedOps = [...ops]
        const resolvedIndex = initialIndex !== undefined ? initialIndex : clonedOps.length - 1
        activeThumbnailRunRef.current += 1
        baseSnapshotRef.current = baseSnapshot ? baseSnapshot.clone(true) : undefined
        operationsRef.current = clonedOps
        operationIndexRef.current = resolvedIndex
        thumbnailsRef.current = {}
        setOperations(clonedOps)
        setOperationIndex(resolvedIndex)
        setThumbnails({})
        setThumbnailsGenerating(false)
        setRevision(prev => prev + 1)
    }, [])

    const setBaseSnapshot = React.useCallback((baseSnapshot: Group | undefined) => {
        baseSnapshotRef.current = baseSnapshot ? baseSnapshot.clone(true) : undefined
        if (thumbnailsActiveRef.current && operationsRef.current.length > 0) {
            void runLazyThumbnailGeneration()
        }
    }, [runLazyThumbnailGeneration])

    const addOperations = React.useCallback((newOperations: AbstractOperation[]) => {
        if (newOperations.length === 0) {
            return
        }
        const currentOps = operationsRef.current
        const currentIdx = operationIndexRef.current
        const base = currentIdx >= 0 ? currentOps.slice(0, currentIdx + 1) : []
        const nextOps = [...base, ...newOperations]
        const nextIdx = nextOps.length - 1

        const retainedIds = new Set(base.map(op => op.operationId))
        const nextThumbs: OperationThumbnailMap = {}
        for (const key of Object.keys(thumbnailsRef.current)) {
            if (retainedIds.has(key)) {
                nextThumbs[key] = thumbnailsRef.current[key]
            }
        }

        activeThumbnailRunRef.current += 1
        operationsRef.current = nextOps
        operationIndexRef.current = nextIdx
        thumbnailsRef.current = nextThumbs

        setOperations(nextOps)
        setOperationIndex(nextIdx)
        setThumbnails(nextThumbs)
        setRevision(prev => prev + 1)
    }, [])

    const enqueueMutation = React.useCallback((task: () => Promise<void>): Promise<void> => {
        const next = mutationQueueRef.current.then(task, task)
        mutationQueueRef.current = next.catch(() => undefined)
        return next
    }, [])

    const undo = React.useCallback(() => {
        return enqueueMutation(async () => {
            const activeModel = modelRef.current
            const ops = operationsRef.current
            const currentIdx = operationIndexRef.current
            if (!activeModel || currentIdx < 0 || currentIdx >= ops.length) {
                return
            }

            let hasVisibleOp = false
            for (let i = currentIdx; i >= 0; i--) {
                if (ops[i].type !== 'select') {
                    hasVisibleOp = true
                    break
                }
            }
            if (!hasVisibleOp) {
                return
            }

            let nextIdx = currentIdx
            while (nextIdx >= 0 && ops[nextIdx].type === 'select') {
                await ops[nextIdx].undo(activeModel, LDRAW_LOADER)
                nextIdx -= 1
            }
            if (nextIdx >= 0) {
                await ops[nextIdx].undo(activeModel, LDRAW_LOADER)
                nextIdx -= 1
            }

            operationIndexRef.current = nextIdx
            if (mountedRef.current) {
                setOperationIndex(nextIdx)
                syncSelectionRef.current()
                setRevision(prev => prev + 1)
            }
        })
    }, [enqueueMutation])

    const redo = React.useCallback(() => {
        return enqueueMutation(async () => {
            const activeModel = modelRef.current
            const ops = operationsRef.current
            const currentIdx = operationIndexRef.current
            if (!activeModel || currentIdx >= ops.length - 1) {
                return
            }

            let hasVisibleOp = false
            for (let i = currentIdx + 1; i < ops.length; i++) {
                if (ops[i].type !== 'select') {
                    hasVisibleOp = true
                    break
                }
            }
            if (!hasVisibleOp) {
                return
            }

            let nextIdx = currentIdx + 1
            while (nextIdx < ops.length && ops[nextIdx].type === 'select') {
                await ops[nextIdx].redo(activeModel, LDRAW_LOADER)
                nextIdx += 1
            }

            if (nextIdx < ops.length) {
                await ops[nextIdx].redo(activeModel, LDRAW_LOADER)
            } else {
                nextIdx = ops.length - 1
            }

            operationIndexRef.current = nextIdx
            if (mountedRef.current) {
                setOperationIndex(nextIdx)
                syncSelectionRef.current()
                setRevision(prev => prev + 1)
            }
        })
    }, [enqueueMutation])

    const jumpToOperation = React.useCallback((targetIndex: number) => {
        return enqueueMutation(async () => {
            const activeModel = modelRef.current
            const ops = operationsRef.current
            if (!activeModel || ops.length === 0) {
                return
            }

            const clampedTarget = Math.max(-1, Math.min(targetIndex, ops.length - 1))
            const currentIdx = operationIndexRef.current

            if (currentIdx > clampedTarget) {
                for (let i = currentIdx; i > clampedTarget; i--) {
                    await ops[i].undo(activeModel, LDRAW_LOADER)
                }
            } else if (currentIdx < clampedTarget) {
                for (let i = currentIdx + 1; i <= clampedTarget; i++) {
                    await ops[i].redo(activeModel, LDRAW_LOADER)
                }
            } else {
                return
            }

            operationIndexRef.current = clampedTarget
            if (mountedRef.current) {
                setOperationIndex(clampedTarget)
                syncSelectionRef.current()
                setRevision(prev => prev + 1)
            }
        })
    }, [enqueueMutation])

    const buildDeltaPayload = React.useCallback((versionTag: string): AbstractOperation[] => {
        const ops = operationsRef.current
        const end = operationIndexRef.current
        if (end < 0 || ops.length === 0) {
            return []
        }
        return ops.slice(0, end + 1).map(op =>
            op.cloneWithMeta({
                versionId: op.versionId == null ? versionTag : op.versionId
            })
        )
    }, [])

    const effectiveOperationIndex = React.useMemo(() => {
        for (let i = Math.min(operationIndex, operations.length - 1); i >= 0; i--) {
            if (operations[i].type !== 'select') {
                return i
            }
        }
        return -1
    }, [operations, operationIndex])

    const pendingOperationsCount = React.useMemo(() => {
        if (operationIndex < 0) {
            return 0
        }
        let count = 0
        for (let i = 0; i <= Math.min(operationIndex, operations.length - 1); i++) {
            const op = operations[i]
            if (op.versionId == null && op.type !== 'select') {
                count += 1
            }
        }
        return count
    }, [operations, operationIndex])

    const canUndo = effectiveOperationIndex >= 0
    const canRedo = React.useMemo(() => {
        for (let i = operationIndex + 1; i < operations.length; i++) {
            if (operations[i].type !== 'select') {
                return true
            }
        }
        return false
    }, [operations, operationIndex])

    return {
        operations,
        operationIndex,
        effectiveOperationIndex,
        thumbnails,
        thumbnailsGenerating,
        canUndo,
        canRedo,
        pendingOperationsCount,
        revision,
        initializeOperations,
        setBaseSnapshot,
        addOperations,
        undo,
        redo,
        jumpToOperation,
        setThumbnailsActive,
        buildDeltaPayload,
        bumpRevision
    }
}
