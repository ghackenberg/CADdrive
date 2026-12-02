import * as React from 'react'

import { Group, LineSegments, Material, Mesh, MeshStandardMaterial, Object3D } from 'three'

import { VersionRead } from 'productboard-common'
import { AbstractOperation, getOriginalMaterial, isEditableModelObject, isSharedLDrawMaterial, renderPreparation, setOriginalMaterial } from 'productboard-ldraw'

import { createScene, disposeReplayGroup, disposeTransientMaterials, yieldToMainThread } from '../functions/editor'
import { isGhostMaterial, resolveNonGhostMaterial } from '../functions/femOverlay'
import { render } from '../functions/render'
import {
    branchTimelineBeforeEdit,
    buildBranchLabel,
    computeCommonTimelineIndex,
    MAX_TIME_TRAVEL_BRANCHES,
    TimeTravelBranch
} from '../functions/timeTravel'
import { LDRAW_LOADER } from '../loaders/ldraw'

export type { TimeTravelBranch }
export { branchTimelineBeforeEdit, computeCommonTimelineIndex }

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
    branchedTimelines: TimeTravelBranch<AbstractOperation>[]
    initializeOperations: (ops: AbstractOperation[], initialIndex?: number, baseSnapshot?: Group) => void
    setBaseSnapshot: (baseSnapshot: Group | undefined) => void
    addOperations: (newOperations: AbstractOperation[]) => void
    undo: () => Promise<void>
    redo: () => Promise<void>
    jumpToOperation: (targetIndex: number) => Promise<void>
    restoreBranchedTimeline: (branchId: string) => Promise<void>
    dismissBranchedTimeline: (branchId: string) => void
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

function isSelectionEmissiveClone(material: Material): boolean {
    return (
        material instanceof MeshStandardMaterial &&
        !isSharedLDrawMaterial(material) &&
        Math.abs(material.emissive.r - 0.1) < 0.01 &&
        Math.abs(material.emissive.g - 0.1) < 0.01 &&
        Math.abs(material.emissive.b - 0.1) < 0.01
    )
}

function sanitizeSnapshotMeshMaterial(candidate: Material | Material[]): Material | Material[] {
    const sanitizeSingle = (mat: Material): Material => {
        if (isGhostMaterial(mat)) {
            const clean = mat.clone()
            clean.transparent = false
            clean.opacity = 1
            clean.depthWrite = true
            return clean
        }
        if (isSelectionEmissiveClone(mat)) {
            const clean = mat.clone()
            if (clean instanceof MeshStandardMaterial) {
                clean.emissive.setScalar(0)
            }
            return clean
        }
        return mat
    }
    if (Array.isArray(candidate)) {
        return candidate.map(sanitizeSingle)
    }
    return sanitizeSingle(candidate)
}

function hasLDrawCodeOrShared(material: Material | Material[] | undefined): boolean {
    if (!material) {
        return false
    }
    const list = Array.isArray(material) ? material : [material]
    return list.some(
        item => Boolean(
            item && (
                isSharedLDrawMaterial(item) ||
                (item.userData?.['code'] !== undefined && item.userData?.['code'] !== null)
            )
        )
    )
}

function syncCleanSnapshotTree(src: Object3D, dst: Object3D): void {
    if (dst.userData && 'originalMaterial' in dst.userData) {
        delete dst.userData['originalMaterial']
    }
    if (dst instanceof Mesh) {
        const nonGhost = resolveNonGhostMaterial(src)
        const cleanMat = sanitizeSnapshotMeshMaterial(nonGhost ?? dst.material)
        dst.material = cleanMat
        if (!isGhostMaterial(cleanMat) && hasLDrawCodeOrShared(cleanMat)) {
            setOriginalMaterial(dst, cleanMat)
        } else {
            const orig = getOriginalMaterial(src)
            if (orig && !isGhostMaterial(orig)) {
                setOriginalMaterial(dst, orig)
            }
        }
    } else if (dst instanceof LineSegments) {
        const nonGhost = resolveNonGhostMaterial(src)
        if (nonGhost && !isGhostMaterial(nonGhost)) {
            dst.material = nonGhost
            if (hasLDrawCodeOrShared(nonGhost)) {
                setOriginalMaterial(dst, nonGhost)
            }
        } else {
            const orig = getOriginalMaterial(src)
            if (orig && !isGhostMaterial(orig)) {
                setOriginalMaterial(dst, orig)
            }
        }
    }
    for (let i = dst.children.length - 1; i >= 0; i--) {
        const dstChild = dst.children[i]
        const srcChild = src.children[i]
        if (!dstChild || !srcChild) {
            continue
        }
        syncCleanSnapshotTree(srcChild, dstChild)
    }
}

function cloneCleanEditableSnapshot(source: Group): Group {
    const snapshot = new Group()
    snapshot.name = source.name
    snapshot.position.copy(source.position)
    snapshot.rotation.copy(source.rotation)
    snapshot.scale.copy(source.scale)

    for (const child of source.children) {
        if (isEditableModelObject(child)) {
            const cloned = child.clone(true)
            syncCleanSnapshotTree(child, cloned)
            snapshot.add(cloned)
        }
    }
    return snapshot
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
    const [branchedTimelines, setBranchedTimelines] = React.useState<TimeTravelBranch<AbstractOperation>[]>([])

    const operationsRef = React.useRef<AbstractOperation[]>([])
    const operationIndexRef = React.useRef<number>(-1)
    const branchedTimelinesRef = React.useRef<TimeTravelBranch<AbstractOperation>[]>([])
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
            if (baseSnapshotRef.current) {
                disposeReplayGroup(baseSnapshotRef.current, materialsRef.current || [])
                baseSnapshotRef.current.clear()
                baseSnapshotRef.current = undefined
            }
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

        const replayModel = createScene().model
        if (baseSnapshotRef.current) {
            replayModel.position.copy(baseSnapshotRef.current.position)
            replayModel.rotation.copy(baseSnapshotRef.current.rotation)
            replayModel.scale.copy(baseSnapshotRef.current.scale)
            const clonedSnapshot = cloneCleanEditableSnapshot(baseSnapshotRef.current)
            for (const child of [...clonedSnapshot.children]) {
                replayModel.add(child)
            }
        }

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
                    prepared.clear()
                }

                await yieldToMainThread()
            }
        } finally {
            disposeReplayGroup(replayModel, materials)
            replayModel.clear()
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

    const enqueueMutation = React.useCallback((task: () => Promise<void>): Promise<void> => {
        const next = mutationQueueRef.current.then(task, task)
        mutationQueueRef.current = next.catch(() => undefined)
        return next
    }, [])

    const initializeOperations = React.useCallback((
        ops: AbstractOperation[],
        initialIndex?: number,
        baseSnapshot?: Group
    ) => {
        activeThumbnailRunRef.current += 1
        const clonedOps = [...ops]
        const resolvedIndex = initialIndex !== undefined ? initialIndex : clonedOps.length - 1
        const capturedSnapshot = baseSnapshot ? cloneCleanEditableSnapshot(baseSnapshot) : undefined

        void enqueueMutation(async () => {
            if (!mountedRef.current) {
                if (capturedSnapshot) {
                    disposeReplayGroup(capturedSnapshot, materialsRef.current || [])
                    capturedSnapshot.clear()
                }
                return
            }
            if (baseSnapshotRef.current) {
                disposeReplayGroup(baseSnapshotRef.current, materialsRef.current || [])
                baseSnapshotRef.current.clear()
            }
            baseSnapshotRef.current = capturedSnapshot
            operationsRef.current = clonedOps
            operationIndexRef.current = resolvedIndex
            branchedTimelinesRef.current = []
            thumbnailsRef.current = {}
            setOperations(clonedOps)
            setOperationIndex(resolvedIndex)
            setBranchedTimelines([])
            setThumbnails({})
            setThumbnailsGenerating(false)
            setRevision(prev => prev + 1)
        })
    }, [enqueueMutation])

    const setBaseSnapshot = React.useCallback((baseSnapshot: Group | undefined) => {
        activeThumbnailRunRef.current += 1
        const capturedSnapshot = baseSnapshot ? cloneCleanEditableSnapshot(baseSnapshot) : undefined

        void enqueueMutation(async () => {
            if (!mountedRef.current) {
                if (capturedSnapshot) {
                    disposeReplayGroup(capturedSnapshot, materialsRef.current || [])
                    capturedSnapshot.clear()
                }
                return
            }
            if (baseSnapshotRef.current) {
                disposeReplayGroup(baseSnapshotRef.current, materialsRef.current || [])
                baseSnapshotRef.current.clear()
            }
            baseSnapshotRef.current = capturedSnapshot
            if (thumbnailsActiveRef.current && operationsRef.current.length > 0) {
                void runLazyThumbnailGeneration()
            }
        })
    }, [enqueueMutation, runLazyThumbnailGeneration])

    const addOperations = React.useCallback((newOperations: AbstractOperation[]) => {
        if (newOperations.length === 0) {
            return
        }
        const capturedNewOps = [...newOperations]
        activeThumbnailRunRef.current += 1

        void enqueueMutation(async () => {
            if (!mountedRef.current) {
                return
            }
            const currentOps = operationsRef.current
            const currentIdx = operationIndexRef.current
            const result = branchTimelineBeforeEdit(
                currentOps,
                currentIdx,
                capturedNewOps,
                branchedTimelinesRef.current
            )

            const retainedIds = new Set(result.nextOps.map(op => op.operationId))
            const nextThumbs: OperationThumbnailMap = {}
            for (const key of Object.keys(thumbnailsRef.current)) {
                if (retainedIds.has(key)) {
                    const thumb = thumbnailsRef.current[key]
                    if (thumb !== undefined) {
                        nextThumbs[key] = thumb
                    }
                }
            }

            operationsRef.current = result.nextOps
            operationIndexRef.current = result.nextIdx
            branchedTimelinesRef.current = result.branches
            thumbnailsRef.current = nextThumbs

            setOperations(result.nextOps)
            setOperationIndex(result.nextIdx)
            setBranchedTimelines(result.branches)
            setThumbnails(nextThumbs)
            setRevision(prev => prev + 1)
        })
    }, [enqueueMutation])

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

    const restoreBranchedTimeline = React.useCallback((branchId: string) => {
        activeThumbnailRunRef.current += 1
        return enqueueMutation(async () => {
            const activeModel = modelRef.current
            if (!activeModel || !mountedRef.current) {
                return
            }
            const targetBranch = branchedTimelinesRef.current.find(b => b.id === branchId)
            if (!targetBranch) {
                return
            }
            const currentOps = operationsRef.current
            const currentIdx = operationIndexRef.current
            const commonIdx = computeCommonTimelineIndex(currentOps, targetBranch.operations)
            const replayFrom = currentIdx > commonIdx ? commonIdx : currentIdx

            for (let i = currentIdx; i > replayFrom; i--) {
                await currentOps[i].undo(activeModel, LDRAW_LOADER)
            }
            for (let i = replayFrom + 1; i < targetBranch.operations.length; i++) {
                await targetBranch.operations[i].redo(activeModel, LDRAW_LOADER)
            }

            const remainingBranches = branchedTimelinesRef.current.filter(b => b.id !== branchId)
            const hasDivergingCurrent = currentOps.slice(commonIdx + 1).some(op => op.type !== 'select')
            const nextBranches = hasDivergingCurrent
                ? [
                    {
                        id: `branch-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                        createdAt: Date.now(),
                        branchAtIndex: commonIdx,
                        label: buildBranchLabel(currentOps.slice(commonIdx + 1)),
                        operations: [...currentOps]
                    },
                    ...remainingBranches
                ].slice(0, MAX_TIME_TRAVEL_BRANCHES)
                : remainingBranches

            const nextOps = [...targetBranch.operations]
            const nextIdx = nextOps.length - 1
            const retainedIds = new Set(nextOps.map(op => op.operationId))
            const nextThumbs: OperationThumbnailMap = {}
            for (const key of Object.keys(thumbnailsRef.current)) {
                if (retainedIds.has(key)) {
                    const thumb = thumbnailsRef.current[key]
                    if (thumb !== undefined) {
                        nextThumbs[key] = thumb
                    }
                }
            }

            operationsRef.current = nextOps
            operationIndexRef.current = nextIdx
            branchedTimelinesRef.current = nextBranches
            thumbnailsRef.current = nextThumbs

            if (mountedRef.current) {
                setOperations(nextOps)
                setOperationIndex(nextIdx)
                setBranchedTimelines(nextBranches)
                setThumbnails(nextThumbs)
                syncSelectionRef.current()
                setRevision(prev => prev + 1)
            }
        })
    }, [enqueueMutation])

    const dismissBranchedTimeline = React.useCallback((branchId: string) => {
        const next = branchedTimelinesRef.current.filter(b => b.id !== branchId)
        branchedTimelinesRef.current = next
        if (mountedRef.current) {
            setBranchedTimelines(next)
        }
    }, [])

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
        branchedTimelines,
        initializeOperations,
        setBaseSnapshot,
        addOperations,
        undo,
        redo,
        jumpToOperation,
        restoreBranchedTimeline,
        dismissBranchedTimeline,
        setThumbnailsActive,
        buildDeltaPayload,
        bumpRevision
    }
}
