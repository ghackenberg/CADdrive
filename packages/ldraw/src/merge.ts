import { Euler, Matrix4 } from 'three'

import { CustomLDrawDocument, CustomLDrawModelPart, orientationToRowMajorMatrix3 } from './custom'
import { toDocumentPartId } from './instanceId'
import { selectCleanup } from './main'
import {
    AbstractDocumentPatchOperation,
    AbstractOperation,
    applyDocumentPatchToDocument,
    ColorOperation,
    DeleteOperation,
    InsertOperation,
    MoveOperation,
    ReparentOperation,
    RotateOperation
} from './operation'

export interface VersionLike {
    versionId: string
    major: number
    minor: number
    patch: number
    modelType?: string
    deltaType?: string | null
}

export interface MergeStep {
    operation: AbstractOperation
    isBase: boolean
    isConflict: boolean
    conflictId: string | null
    disabled: boolean
    sourceVersionId: string
}

export interface MergeConflict {
    conflictId: string
    partIds: string[]
    types: string[]
    operations: AbstractOperation[]
    versionIds: string[]
}

export interface MergePlan {
    steps: MergeStep[]
    conflicts: MergeConflict[]
    baseCount: number
    compatibleCount: number
    versionIds: string[]
}

export function formatSemVer(version: Pick<VersionLike, 'major' | 'minor' | 'patch'>): string {
    return `${version.major}.${version.minor}.${version.patch}`
}

export function findVersionForOperation<T extends VersionLike>(operationVersionId: string | null | undefined, versions: T[] | undefined): T | undefined {
    if (!operationVersionId || !versions || versions.length === 0) {
        return undefined
    }
    const byId = versions.find(v => v.versionId === operationVersionId)
    if (byId) {
        return byId
    }
    const parts = operationVersionId.split('.')
    if (parts.length !== 3) {
        return undefined
    }
    const major = Number(parts[0])
    const minor = Number(parts[1])
    const patch = Number(parts[2])
    if (Number.isNaN(major) || Number.isNaN(minor) || Number.isNaN(patch)) {
        return undefined
    }
    return versions.find(v => v.major === major && v.minor === minor && v.patch === patch)
}

export function getVersionColorHSL(
    operationVersionId: string | null | undefined,
    colorMap: { [versionId: string]: number } | undefined,
    versions: VersionLike[] | undefined
): string {
    if (!operationVersionId || !colorMap || !versions) {
        return 'rgb(60, 60, 60)'
    }
    const matched = findVersionForOperation(operationVersionId, versions)
    if (!matched || !(matched.versionId in colorMap)) {
        return 'rgb(60, 60, 60)'
    }
    return `hsl(${colorMap[matched.versionId]}, 50%, 50%)`
}

export function validateVersionsForMerge(versions: VersionLike[]): { valid: boolean, reason?: string } {
    if (!versions || versions.length < 2) {
        return { valid: false, reason: 'Select at least two versions to merge.' }
    }
    const invalid = versions.filter(v => v.modelType !== 'ldraw-model' || v.deltaType !== 'ldraw-delta')
    if (invalid.length > 0) {
        const labels = invalid.map(v => `${formatSemVer(v)} (${v.modelType || 'unknown'})`).join(', ')
        return { valid: false, reason: `Only versions created with the 3D editor (ldraw-delta) can be merged. Incompatible: ${labels}` }
    }
    return { valid: true }
}

export function computeNextSemVer(
    versions: Pick<VersionLike, 'major' | 'minor' | 'patch'>[],
    relative: Pick<VersionLike, 'major' | 'minor' | 'patch'> | null | undefined,
    bump: 'major' | 'minor' | 'patch'
): { major: number, minor: number, patch: number } {
    let major = relative ? relative.major : 0
    let minor = relative && (bump === 'minor' || bump === 'patch') ? relative.minor : 0
    let patch = relative && bump === 'patch' ? relative.patch : 0

    for (const version of versions) {
        if (bump === 'major' && version.major === major) {
            major++
        } else if (bump === 'minor' && version.major === major && version.minor === minor) {
            minor++
        } else if (bump === 'patch' && version.major === major && version.minor === minor && version.patch === patch) {
            patch++
        }
    }

    return { major, minor, patch }
}

export function correctColorChanges(operationList: AbstractOperation[]): AbstractOperation[] {
    const partColorMap = new Map<string, string>()
    const result: AbstractOperation[] = []

    for (const operation of operationList) {
        if (operation.type === 'insert') {
            const insertOp = operation as AbstractOperation & { id: string[], color: string[] }
            for (let i = 0; i < insertOp.id.length; i++) {
                partColorMap.set(insertOp.id[i], insertOp.color[i])
            }
            result.push(operation.cloneWithMeta())
        } else if (operation.type === 'delete') {
            const deleteOp = operation as DeleteOperation
            const correctedColors = deleteOp.id.map((partId, i) => partColorMap.get(partId) ?? deleteOp.color[i])
            const correctedSnapshots = deleteOp.snapshots?.map((snap, i) => {
                if (!snap) {
                    return undefined
                }
                const correctedColor = correctedColors[i]
                return {
                    ...snap,
                    ...(correctedColor && !snap.isSubmodel ? { color: correctedColor } : {})
                }
            })
            result.push(new DeleteOperation(
                deleteOp.operationId,
                deleteOp.userId,
                deleteOp.versionId,
                deleteOp.timestamp,
                [...deleteOp.id],
                [...deleteOp.part],
                correctedColors,
                deleteOp.position.map(p => p.clone()),
                deleteOp.rotation.map(r => r.clone()),
                correctedSnapshots,
                deleteOp.parentIds ? [...deleteOp.parentIds] : undefined
            ))
        } else if (operation.type === 'color change') {
            const colorOp = operation as ColorOperation
            const correctedOldColors = colorOp.id.map((partId, i) => {
                const known = partColorMap.get(partId) ?? colorOp.oldcolor[i]
                partColorMap.set(partId, colorOp.newcolor)
                return known
            })
            result.push(new ColorOperation(
                colorOp.operationId,
                colorOp.userId,
                colorOp.versionId,
                colorOp.timestamp,
                [...colorOp.id],
                correctedOldColors,
                colorOp.newcolor
            ))
        } else {
            result.push(operation.cloneWithMeta())
        }
    }

    return result
}

function operationsConflict(a: AbstractOperation, b: AbstractOperation): boolean {
    if (a.type === 'reparent' && b.type === 'delete') {
        const rep = a as ReparentOperation
        const delIds = new Set(b.getIds().map(toDocumentPartId).filter(Boolean))
        if (rep.newParentIds.some(pid => pid && delIds.has(toDocumentPartId(pid)))) {
            return true
        }
    }
    if (b.type === 'reparent' && a.type === 'delete') {
        const rep = b as ReparentOperation
        const delIds = new Set(a.getIds().map(toDocumentPartId).filter(Boolean))
        if (rep.newParentIds.some(pid => pid && delIds.has(toDocumentPartId(pid)))) {
            return true
        }
    }
    const idsA = a.getIds()
    const idsB = b.getIds()
    const sharesPart = idsA.some(id => idsB.includes(id))
    if (!sharesPart) {
        return false
    }
    if (a.type === 'color change' || b.type === 'color change') {
        return a.type === b.type || a.type === 'delete' || b.type === 'delete'
    }
    return ['move', 'rotate', 'delete', 'insert', 'reparent', 'submodel', 'constraint', 'variant'].includes(a.type)
        && ['move', 'rotate', 'delete', 'insert', 'reparent', 'submodel', 'constraint', 'variant'].includes(b.type)
}

export function createMergePlan(versionOperations: AbstractOperation[][]): MergePlan {
    if (!versionOperations || versionOperations.length === 0) {
        return { steps: [], conflicts: [], baseCount: 0, compatibleCount: 0, versionIds: [] }
    }

    let commonOperations = versionOperations[0].filter(op => op.type !== 'select').map(op => op.cloneWithMeta())
    for (let index = 1; index < versionOperations.length; index++) {
        const nextList = versionOperations[index]
        const nextCommon: AbstractOperation[] = []
        for (const op of nextList) {
            if (op.type === 'select') {
                continue
            }
            const found = commonOperations.find(candidate => candidate.operationId === op.operationId)
            if (found) {
                nextCommon.push((found.versionId || '') < (op.versionId || '') ? found : op.cloneWithMeta())
            }
        }
        commonOperations = nextCommon
    }

    const steps: MergeStep[] = commonOperations.map(op => ({
        operation: op,
        isBase: true,
        isConflict: false,
        conflictId: null,
        disabled: false,
        sourceVersionId: op.versionId
    }))

    const seenOpIds = new Set<string>(commonOperations.map(op => op.operationId))
    const branchOpsByBranch: AbstractOperation[][] = versionOperations.map(ops =>
        ops.filter(op => op.type !== 'select' && !seenOpIds.has(op.operationId)).map(op => op.cloneWithMeta())
    )

    const conflicts: MergeConflict[] = []
    const conflictMap = new Map<string, string>()

    for (let i = 0; i < branchOpsByBranch.length; i++) {
        for (const opA of branchOpsByBranch[i]) {
            for (let j = i + 1; j < branchOpsByBranch.length; j++) {
                for (const opB of branchOpsByBranch[j]) {
                    if (operationsConflict(opA, opB)) {
                        const existingId = conflictMap.get(opA.operationId) || conflictMap.get(opB.operationId)
                        const conflictId = existingId || `conflict-${conflicts.length + 1}`
                        let conflict = conflicts.find(c => c.conflictId === conflictId)
                        if (!conflict) {
                            conflict = { conflictId, partIds: [], types: [], operations: [], versionIds: [] }
                            conflicts.push(conflict)
                        }
                        for (const op of [opA, opB]) {
                            if (!conflict.operations.some(existing => existing.operationId === op.operationId)) {
                                conflict.operations.push(op)
                            }
                            for (const pid of op.getIds()) {
                                if (!conflict.partIds.includes(pid)) {
                                    conflict.partIds.push(pid)
                                }
                            }
                            if (!conflict.types.includes(op.type)) {
                                conflict.types.push(op.type)
                            }
                            if (op.versionId && !conflict.versionIds.includes(op.versionId)) {
                                conflict.versionIds.push(op.versionId)
                            }
                            conflictMap.set(op.operationId, conflictId)
                        }
                    }
                }
            }
        }
    }

    const versionOrder: string[] = []
    for (const ops of branchOpsByBranch) {
        for (const op of ops) {
            if (seenOpIds.has(op.operationId)) {
                continue
            }
            seenOpIds.add(op.operationId)
            if (op.versionId && !versionOrder.includes(op.versionId)) {
                versionOrder.push(op.versionId)
            }
            const conflictId = conflictMap.get(op.operationId) ?? null
            const conflict = conflictId ? conflicts.find(c => c.conflictId === conflictId) : undefined
            const isPrimaryChoice = !conflict || conflict.operations[0]?.operationId === op.operationId
            steps.push({
                operation: op,
                isBase: false,
                isConflict: Boolean(conflictId),
                conflictId,
                disabled: conflictId ? !isPrimaryChoice : false,
                sourceVersionId: op.versionId
            })
        }
    }

    const baseCount = commonOperations.length
    const compatibleCount = steps.filter(step => !step.isConflict).length

    return {
        steps,
        conflicts,
        baseCount,
        compatibleCount,
        versionIds: versionOrder
    }
}

export function resolveMergeConflict(plan: MergePlan, conflictId: string, keepOperationIds: string[]): MergePlan {
    const keepSet = new Set(keepOperationIds)
    const steps = plan.steps.map(step => {
        if (step.conflictId !== conflictId || step.isBase) {
            return step
        }
        return {
            ...step,
            disabled: !keepSet.has(step.operation.operationId)
        }
    })
    return { ...plan, steps }
}

export function toggleMergeStep(plan: MergePlan, operationId: string, enabled: boolean): MergePlan {
    const steps = plan.steps.map(step => {
        if (step.operation.operationId !== operationId || step.isBase) {
            return step
        }
        return { ...step, disabled: !enabled }
    })
    return { ...plan, steps }
}

export function moveMergeStep(plan: MergePlan, fromIndex: number, toIndex: number, allowMoveInsideVersions = false): MergePlan {
    if (fromIndex < 0 || toIndex < 0 || fromIndex >= plan.steps.length || toIndex >= plan.steps.length || fromIndex === toIndex) {
        return plan
    }
    const moving = plan.steps[fromIndex]
    const target = plan.steps[toIndex]
    if (moving.isBase || target.isBase) {
        return plan
    }
    if (!allowMoveInsideVersions && moving.sourceVersionId === target.sourceVersionId) {
        return plan
    }
    const nextSteps = [...plan.steps]
    const [removed] = nextSteps.splice(fromIndex, 1)
    nextSteps.splice(toIndex, 0, removed)
    return { ...plan, steps: nextSteps }
}

export function finalizeMergedOperations(plan: MergePlan, userId: string, targetSemVer: string): AbstractOperation[] {
    const activeOps = plan.steps
        .filter(step => !step.disabled)
        .map(step => step.operation.cloneWithMeta())

    const cleaned = selectCleanup(correctColorChanges(activeOps), userId)

    let useNewVersion = false
    let lastMajor = 0
    let lastMinor = 0
    let lastPatch = 0

    return cleaned.map(op => {
        const cloned = op.cloneWithMeta()
        if (!cloned.versionId || useNewVersion) {
            cloned.versionId = targetSemVer
            return cloned
        }
        const parts = cloned.versionId.split('.')
        const currentMajor = Number(parts[0])
        const currentMinor = Number(parts[1])
        const currentPatch = Number(parts[2])
        if (Number.isNaN(currentMajor) || Number.isNaN(currentMinor) || Number.isNaN(currentPatch)) {
            cloned.versionId = targetSemVer
            return cloned
        }
        if (
            currentMajor < lastMajor ||
            (currentMajor === lastMajor && currentMinor < lastMinor) ||
            (currentMajor === lastMajor && currentMinor === lastMinor && currentPatch < lastPatch)
        ) {
            useNewVersion = true
            cloned.versionId = targetSemVer
        }
        lastMajor = currentMajor
        lastMinor = currentMinor
        lastPatch = currentPatch
        return cloned
    })
}

function eulerToLDrawOrientation(rot: Euler): number[] {
    const mat = new Matrix4().makeRotationFromEuler(rot)
    mat.transpose()
    return mat.elements.slice()
}

function rotateOrientationY(orientation: number[], angle: number): number[] {
    const [a, b, c, d, e, f, g, h, i] = orientationToRowMajorMatrix3(orientation)
    const current = new Matrix4().set(
        a, b, c, 0,
        d, e, f, 0,
        g, h, i, 0,
        0, 0, 0, 1
    )
    const rotY = new Matrix4().makeRotationY(angle)
    current.premultiply(rotY)
    current.transpose()
    return current.elements.slice()
}

function visitDocumentParts(
    doc: CustomLDrawDocument,
    visitor: (part: CustomLDrawModelPart, container: CustomLDrawModelPart[], index: number) => boolean | void
): void {
    const walk = (arr: CustomLDrawModelPart[]) => {
        for (let idx = 0; idx < arr.length; idx++) {
            const keepGoing = visitor(arr[idx], arr, idx)
            if (keepGoing === false) {
                return
            }
        }
    }
    walk(doc.parts)
    for (const sub of doc.submodels) {
        walk(sub.parts)
    }
}

export function applyOperationsToCustomDocument(
    baseDoc: CustomLDrawDocument,
    operations: AbstractOperation[],
    targetSubmodel?: string
): CustomLDrawDocument {
    let doc: CustomLDrawDocument = {
        version: 2,
        ...(baseDoc.rootName ? { rootName: baseDoc.rootName } : {}),
        parts: baseDoc.parts.map(p => ({ ...p, position: { ...p.position }, orientation: [...p.orientation] })),
        submodels: baseDoc.submodels.map(sub => ({
            name: sub.name,
            ...(sub.comments ? { comments: [...sub.comments] } : {}),
            parts: sub.parts.map(p => ({ ...p, position: { ...p.position }, orientation: [...p.orientation] }))
        }))
    }
    const submodelNames = new Set(doc.submodels.map(s => s.name))
    const insertTarget = targetSubmodel
        ? doc.submodels.find(s => s.name === targetSubmodel)?.parts || doc.parts
        : doc.parts

    for (const op of operations) {
        if (op.type === 'insert') {
            const ins = op as InsertOperation
            for (let i = 0; i < ins.id.length; i++) {
                const rawPartId = ins.id[i] || ''
                const partId = toDocumentPartId(rawPartId) || rawPartId
                const partName = ins.part[i]
                const pos = ins.position[i]
                const rot = ins.rotation[i]
                const isSub = submodelNames.has(partName)
                const entry: CustomLDrawModelPart = {
                    id: partId,
                    name: partName,
                    color: ins.color[i] || '16',
                    position: { x: pos?.x ?? 0, y: pos?.y ?? 0, z: pos?.z ?? 0 },
                    orientation: rot ? eulerToLDrawOrientation(rot) : [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
                    ...(isSub ? { submodel: partName } : {})
                }
                let replaced = false
                visitDocumentParts(doc, (part, container, idx) => {
                    if (part.id === partId) {
                        container[idx] = entry
                        replaced = true
                        return false
                    }
                    return true
                })
                if (!replaced) {
                    insertTarget.push(entry)
                }
            }
        } else if (op.type === 'move') {
            const mov = op as MoveOperation
            const idSet = new Set(mov.id.map(toDocumentPartId).filter(Boolean))
            visitDocumentParts(doc, part => {
                if (idSet.has(part.id)) {
                    part.position = {
                        x: part.position.x + mov.movement.x,
                        y: part.position.y + mov.movement.y,
                        z: part.position.z + mov.movement.z
                    }
                }
            })
        } else if (op.type === 'rotate') {
            const rot = op as RotateOperation
            const idSet = new Set(rot.id.map(toDocumentPartId).filter(Boolean))
            visitDocumentParts(doc, part => {
                if (idSet.has(part.id)) {
                    part.orientation = rotateOrientationY(part.orientation, rot.rotation)
                }
            })
        } else if (op.type === 'color change') {
            const col = op as ColorOperation
            const idSet = new Set(col.id.map(toDocumentPartId).filter(Boolean))
            visitDocumentParts(doc, part => {
                if (idSet.has(part.id)) {
                    part.color = col.newcolor
                }
            })
        } else if (op.type === 'delete') {
            const del = op as DeleteOperation
            const idSet = new Set(del.id.map(toDocumentPartId).filter(Boolean))
            doc.parts = doc.parts.filter(p => !idSet.has(p.id))
            for (const sub of doc.submodels) {
                sub.parts = sub.parts.filter(p => !idSet.has(p.id))
            }
        } else if (op.type === 'reparent') {
            const rep = op as ReparentOperation
            for (let i = 0; i < rep.id.length; i++) {
                const rawId = rep.id[i]
                if (!rawId) {
                    continue
                }
                const docId = toDocumentPartId(rawId) || rawId
                const nextParentId = rep.newParentIds[i]
                const nextParentDocId = nextParentId ? (toDocumentPartId(nextParentId) || nextParentId) : undefined

                let movedPart: CustomLDrawModelPart | undefined
                let sourceContainer: CustomLDrawModelPart[] | undefined
                let sourceIdx = -1
                visitDocumentParts(doc, (part, container, idx) => {
                    if (part.id === docId) {
                        movedPart = part
                        sourceContainer = container
                        sourceIdx = idx
                        return false
                    }
                    return true
                })
                if (!movedPart || !sourceContainer || sourceIdx < 0) {
                    continue
                }

                let targetContainer = doc.parts
                if (nextParentDocId) {
                    let targetSubName: string | undefined
                    visitDocumentParts(doc, part => {
                        if (part.id === nextParentDocId && part.submodel) {
                            targetSubName = part.submodel
                            return false
                        }
                        return true
                    })
                    const matchedSub = targetSubName
                        ? doc.submodels.find(sub => sub.name === targetSubName)
                        : doc.submodels.find(sub => sub.name === nextParentId)
                    if (matchedSub) {
                        targetContainer = matchedSub.parts
                    }
                }

                if (sourceContainer !== targetContainer) {
                    sourceContainer.splice(sourceIdx, 1)
                    targetContainer.push(movedPart)
                }

                const newPos = rep.newPositions[i]
                const newRot = rep.newRotations[i]
                if (newPos) {
                    movedPart.position = { x: newPos.x, y: newPos.y, z: newPos.z }
                }
                if (newRot) {
                    movedPart.orientation = eulerToLDrawOrientation(newRot)
                }
            }
        } else if (op.type === 'submodel' || op.type === 'constraint' || op.type === 'variant') {
            doc = applyDocumentPatchToDocument(doc, (op as AbstractDocumentPatchOperation).patch, false)
        }
    }

    return doc
}
