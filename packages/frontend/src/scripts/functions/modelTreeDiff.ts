import {
    Box3,
    BoxHelper,
    Color,
    Euler,
    GridHelper,
    LineSegments,
    Material,
    Matrix4,
    Mesh,
    Object3D,
    Quaternion,
    Vector3
} from 'three'

import { getOriginalMaterial } from 'productboard-ldraw'

import { FEM_OVERLAY_GROUP_NAME } from './femOverlay'
import { COMPARE_OUTLINE_GROUP_NAME, isCompareOutlineObject, isDynamicGridObject } from './modelFraming'
import { ModelGraphNodeKind, resolveModelGraphNodeKind } from './modelNodeKind'
import { formatModelGraphNodeName } from './plainLabels'
import { isVariantCollageOverlay, VARIANT_COLLAGE_OVERLAY_NAME } from './variantCollageLayout'

export { COMPARE_OUTLINE_GROUP_NAME, isCompareOutlineObject }

export type TreeDiffStatus = 'unchanged' | 'only-a' | 'only-b' | 'modified'
export type CompareDisplayMode = 'normal' | 'transparent' | 'outline'
export type CompareDiffPartRole = TreeDiffStatus

export interface CompareDiffModelRoles {
    roleMapA: Record<string, CompareDiffPartRole>
    roleMapB: Record<string, CompareDiffPartRole>
}

export type TreeDiffChangeKind =
    | 'moved'
    | 'rotated'
    | 'scaled'
    | 'color'
    | 'geometry'
    | 'renamed'
    | 'type'

export type TreeDiffFilterMode = 'all' | 'diff'

export interface Vec3Tuple {
    x: number
    y: number
    z: number
}

export interface TreeDiffNodeSnapshot {
    name: string
    displayName: string
    objectType: string
    nodeKind?: ModelGraphNodeKind
    path: string
    isSubmodel: boolean
    isLeafPart: boolean
    stableId?: string
    position: Vec3Tuple
    rotationDeg: Vec3Tuple
    quaternion: [number, number, number, number]
    scale: Vec3Tuple
    colorCode?: string
    colorHex?: string
    colorSignature: string
    meshCount: number
    vertexCount: number
    indexCount: number
    boundsMin?: Vec3Tuple
    boundsMax?: Vec3Tuple
}

export interface TreeDiffCounts {
    onlyA: number
    onlyB: number
    modified: number
    unchanged: number
    totalDiffs: number
}

export interface ModelTreeDiffNode {
    key: string
    status: TreeDiffStatus
    changes: TreeDiffChangeKind[]
    hasOwnChanges: boolean
    hasChildChanges: boolean
    diffCounts: TreeDiffCounts
    snapshotA?: TreeDiffNodeSnapshot
    snapshotB?: TreeDiffNodeSnapshot
    children: ModelTreeDiffNode[]
}

export interface ModelTreeDiffResult {
    root: ModelTreeDiffNode
    counts: TreeDiffCounts
    hasDifferences: boolean
}

interface ExtractedTreeNode {
    object: Object3D
    snapshot: TreeDiffNodeSnapshot
    normalizedName: string
    nodeKind: string
    children: ExtractedTreeNode[]
}

const POSITION_EPS = 1e-3
const ROTATION_EPS = 1e-3
const SCALE_EPS = 1e-3
const BOUNDS_EPS = 1e-3

const ZERO_COUNTS: TreeDiffCounts = {
    onlyA: 0,
    onlyB: 0,
    modified: 0,
    unchanged: 0,
    totalDiffs: 0
}

function cleanScalar(value: number): number {
    if (!Number.isFinite(value) || Math.abs(value) < 1e-7) {
        return 0
    }
    return Number(value.toFixed(6))
}

function toVec3Tuple(vec: Vector3): Vec3Tuple {
    return {
        x: cleanScalar(vec.x),
        y: cleanScalar(vec.y),
        z: cleanScalar(vec.z)
    }
}

function clampUnit(value: number): number {
    return Math.min(1, Math.max(-1, value))
}

function normalizeNodeMatchName(rawName: string): string {
    if (!rawName) {
        return ''
    }
    const stripped = rawName
        .replace(/\s*\((?:EXCL|REQ):[^)]*\)/gi, '')
        .trim()
    return (stripped || rawName.trim()).toLowerCase()
}

export function isIgnoredDiffObject(node: Object3D | null | undefined): boolean {
    if (!node) {
        return true
    }
    if (isDynamicGridObject(node) || node instanceof GridHelper || node instanceof BoxHelper) {
        return true
    }
    if (node.name === 'box' || node.name === 'manipulator') {
        return true
    }
    if (node.name === FEM_OVERLAY_GROUP_NAME || Boolean(node.userData?.['isFemOverlay'])) {
        return true
    }
    if (isVariantCollageOverlay(node) || node.name === VARIANT_COLLAGE_OVERLAY_NAME) {
        return true
    }
    if (isCompareOutlineObject(node)) {
        return true
    }
    return false
}

function isLeafDatPart(obj: Object3D, isRoot: boolean): boolean {
    if (isRoot || obj.userData?.['isSubmodel']) {
        return false
    }
    const clean = (obj.name || '')
        .replace(/\s*\((?:EXCL|REQ):[^)]*\)/gi, '')
        .trim()
        .toLowerCase()
    return clean.endsWith('.dat')
}

interface CollectedTreeChild {
    object: Object3D
    path: string
}

function collectTreeChildObjects(parent: Object3D, parentPath: string, isRoot: boolean): CollectedTreeChild[] {
    if (isLeafDatPart(parent, isRoot)) {
        return []
    }
    const collected: CollectedTreeChild[] = []
    for (let index = 0; index < parent.children.length; index++) {
        const child = parent.children[index]
        if (isIgnoredDiffObject(child)) {
            continue
        }
        const childPath = `${parentPath}-${index}`
        if (child.name) {
            collected.push({ object: child, path: childPath })
        } else if (!(child instanceof Mesh) && !(child instanceof LineSegments)) {
            collected.push(...collectTreeChildObjects(child, childPath, false))
        }
    }
    return collected
}

function readMaterialColors(material: Material | Material[] | null | undefined): {
    codes: string[]
    hexes: string[]
} {
    const codes: string[] = []
    const hexes: string[] = []
    if (!material) {
        return { codes, hexes }
    }
    const list = Array.isArray(material) ? material : [material]
    for (const item of list) {
        if (!item) {
            continue
        }
        const rawCode = (item as { userData?: Record<string, unknown> }).userData?.['code']
        if (rawCode !== undefined && rawCode !== null && String(rawCode).length > 0) {
            codes.push(String(rawCode))
        }
        if ('color' in item) {
            const colorVal = (item as { color?: unknown }).color
            if (colorVal instanceof Color) {
                hexes.push(`#${colorVal.getHexString()}`)
            }
        }
    }
    return { codes, hexes }
}

function isFiniteBox(box: Box3 | null | undefined): box is Box3 {
    if (!box || box.isEmpty()) {
        return false
    }
    return (
        Number.isFinite(box.min.x) &&
        Number.isFinite(box.min.y) &&
        Number.isFinite(box.min.z) &&
        Number.isFinite(box.max.x) &&
        Number.isFinite(box.max.y) &&
        Number.isFinite(box.max.z)
    )
}

function extractOwnGeometryAndColors(
    rootObj: Object3D,
    treeChildSet: Set<Object3D>
): {
    meshCount: number
    vertexCount: number
    indexCount: number
    boundsMin?: Vec3Tuple
    boundsMax?: Vec3Tuple
    colorCode?: string
    colorHex?: string
    colorSignature: string
} {
    let meshCount = 0
    let vertexCount = 0
    let indexCount = 0
    const ownBounds = new Box3()
    const scratchBox = new Box3()
    const meshColorCodes: string[] = []
    const meshColorHexes: string[] = []
    const lineColorCodes: string[] = []

    const pushUnique = (list: string[], value: string) => {
        if (!list.includes(value)) {
            list.push(value)
        }
    }

    const inspectRenderable = (node: Object3D, relMatrix: Matrix4) => {
        if (node instanceof Mesh) {
            meshCount += 1
            const geometry = node.geometry
            if (geometry) {
                const posAttr = geometry.getAttribute?.('position')
                if (posAttr && typeof posAttr.count === 'number') {
                    vertexCount += posAttr.count
                }
                if (geometry.index && typeof geometry.index.count === 'number') {
                    indexCount += geometry.index.count
                }
                if (geometry.boundingBox === null && typeof geometry.computeBoundingBox === 'function') {
                    geometry.computeBoundingBox()
                }
                if (isFiniteBox(geometry.boundingBox)) {
                    scratchBox.copy(geometry.boundingBox).applyMatrix4(relMatrix)
                    if (isFiniteBox(scratchBox)) {
                        ownBounds.union(scratchBox)
                    }
                }
            }

            const resolvedMat =
                getOriginalMaterial(node) ??
                (node.userData?.['originalMaterial'] as Material | Material[] | undefined) ??
                node.material
            const { codes, hexes } = readMaterialColors(resolvedMat)
            for (const code of codes) {
                pushUnique(meshColorCodes, code)
            }
            for (const hex of hexes) {
                pushUnique(meshColorHexes, hex)
            }
        } else if (node instanceof LineSegments && !(node instanceof GridHelper || node instanceof BoxHelper || isDynamicGridObject(node))) {
            const resolvedMat = getOriginalMaterial(node) ?? node.material
            const { codes } = readMaterialColors(resolvedMat)
            for (const code of codes) {
                pushUnique(lineColorCodes, code)
            }
        }
    }

    const walk = (node: Object3D, relMatrix: Matrix4, isStart: boolean) => {
        if (!isStart) {
            if (treeChildSet.has(node) || isIgnoredDiffObject(node)) {
                return
            }
            inspectRenderable(node, relMatrix)
        } else if (node instanceof Mesh || node instanceof LineSegments) {
            inspectRenderable(node, relMatrix)
        }

        for (const child of node.children) {
            if (treeChildSet.has(child) || isIgnoredDiffObject(child)) {
                continue
            }
            if (typeof child.updateMatrix === 'function') {
                child.updateMatrix()
            }
            const nextMatrix = relMatrix.clone().multiply(child.matrix)
            walk(child, nextMatrix, false)
        }
    }

    walk(rootObj, new Matrix4(), true)

    const effectiveCodes = meshColorCodes.length > 0 ? meshColorCodes : lineColorCodes
    const sortedCodes = [...effectiveCodes].sort()
    const sortedHexes = [...meshColorHexes].sort()
    const colorSignature = sortedCodes.length > 0 || sortedHexes.length > 0
        ? `${sortedCodes.join(',')}|${sortedHexes.join(',')}`
        : ''

    return {
        meshCount,
        vertexCount,
        indexCount,
        boundsMin: isFiniteBox(ownBounds) ? toVec3Tuple(ownBounds.min) : undefined,
        boundsMax: isFiniteBox(ownBounds) ? toVec3Tuple(ownBounds.max) : undefined,
        colorCode: effectiveCodes[0],
        colorHex: meshColorHexes[0],
        colorSignature
    }
}

function readStableId(obj: Object3D): string | undefined {
    const variantId = obj.userData?.['variantId']
    if (typeof variantId === 'string' && variantId.trim().length > 0) {
        return `variant:${variantId.trim()}`
    }
    const id = obj.userData?.['id']
    if (typeof id === 'string' && id.trim().length > 0) {
        return `id:${id.trim()}`
    }
    return undefined
}

function extractSubtree(obj: Object3D, path: string, isRoot: boolean): ExtractedTreeNode {
    const childEntries = collectTreeChildObjects(obj, path, isRoot)
    const childSet = new Set<Object3D>(childEntries.map(entry => entry.object))
    const ownMetrics = extractOwnGeometryAndColors(obj, childSet)

    const q = new Quaternion(obj.quaternion.x, obj.quaternion.y, obj.quaternion.z, obj.quaternion.w)
    if (q.lengthSq() === 0) {
        q.set(0, 0, 0, 1)
    } else {
        q.normalize()
    }
    const euler = new Euler().setFromQuaternion(q, 'XYZ')
    const radToDeg = 180 / Math.PI
    const isSubmodel = Boolean(obj.userData?.['isSubmodel'])
    const isLeafPart = isLeafDatPart(obj, isRoot)
    const nodeKind = resolveModelGraphNodeKind(obj, isRoot)

    const displayName = isRoot
        ? (obj.name ? formatModelGraphNodeName(obj.name) : 'Model')
        : (obj.name ? formatModelGraphNodeName(obj.name) : 'Unnamed Part')

    const snapshot: TreeDiffNodeSnapshot = {
        name: obj.name || '',
        displayName,
        objectType: obj.type || 'Object3D',
        nodeKind,
        path,
        isSubmodel,
        isLeafPart,
        stableId: readStableId(obj),
        position: toVec3Tuple(obj.position),
        rotationDeg: {
            x: cleanScalar(euler.x * radToDeg),
            y: cleanScalar(euler.y * radToDeg),
            z: cleanScalar(euler.z * radToDeg)
        },
        quaternion: [cleanScalar(q.x), cleanScalar(q.y), cleanScalar(q.z), cleanScalar(q.w)],
        scale: toVec3Tuple(obj.scale),
        colorCode: ownMetrics.colorCode,
        colorHex: ownMetrics.colorHex,
        colorSignature: ownMetrics.colorSignature,
        meshCount: ownMetrics.meshCount,
        vertexCount: ownMetrics.vertexCount,
        indexCount: ownMetrics.indexCount,
        boundsMin: ownMetrics.boundsMin,
        boundsMax: ownMetrics.boundsMax
    }

    const children = childEntries.map(entry =>
        extractSubtree(entry.object, entry.path, false)
    )

    return {
        object: obj,
        snapshot,
        normalizedName: normalizeNodeMatchName(snapshot.name),
        nodeKind: isSubmodel ? 'submodel' : snapshot.objectType,
        children
    }
}

function canonicalQuaternionKey(q: [number, number, number, number]): string {
    const ordered = [q[3], q[0], q[1], q[2]]
    let sign = 1
    for (const component of ordered) {
        if (Math.abs(component) >= 0.4) {
            sign = component < 0 ? -1 : 1
            break
        }
    }
    return q.map(c => Math.round(c * sign * 1000)).join(',')
}

function buildExactSignature(node: ExtractedTreeNode): string {
    const s = node.snapshot
    const pos = `${Math.round(s.position.x * 1000)},${Math.round(s.position.y * 1000)},${Math.round(s.position.z * 1000)}`
    const rot = canonicalQuaternionKey(s.quaternion)
    const scl = `${Math.round(s.scale.x * 1000)},${Math.round(s.scale.y * 1000)},${Math.round(s.scale.z * 1000)}`
    const bMin = s.boundsMin
        ? `${Math.round(s.boundsMin.x * 1000)},${Math.round(s.boundsMin.y * 1000)},${Math.round(s.boundsMin.z * 1000)}`
        : ''
    const bMax = s.boundsMax
        ? `${Math.round(s.boundsMax.x * 1000)},${Math.round(s.boundsMax.y * 1000)},${Math.round(s.boundsMax.z * 1000)}`
        : ''
    return [
        node.normalizedName,
        node.nodeKind,
        pos,
        rot,
        scl,
        s.colorSignature,
        `${s.meshCount}:${s.vertexCount}:${s.indexCount}`,
        bMin,
        bMax
    ].join('|')
}

function vec3Distance(a: Vec3Tuple, b: Vec3Tuple): number {
    return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
}

function quaternionAngle(
    qa: [number, number, number, number],
    qb: [number, number, number, number]
): number {
    const dot = Math.abs(qa[0] * qb[0] + qa[1] * qb[1] + qa[2] * qb[2] + qa[3] * qb[3])
    return 2 * Math.acos(clampUnit(dot))
}

function boundsDiffer(a: TreeDiffNodeSnapshot, b: TreeDiffNodeSnapshot): boolean {
    if (Boolean(a.boundsMin) !== Boolean(b.boundsMin) || Boolean(a.boundsMax) !== Boolean(b.boundsMax)) {
        return true
    }
    if (a.boundsMin && b.boundsMin && vec3Distance(a.boundsMin, b.boundsMin) > BOUNDS_EPS) {
        return true
    }
    if (a.boundsMax && b.boundsMax && vec3Distance(a.boundsMax, b.boundsMax) > BOUNDS_EPS) {
        return true
    }
    return false
}

function geometryDiffers(a: TreeDiffNodeSnapshot, b: TreeDiffNodeSnapshot): boolean {
    if (a.meshCount !== b.meshCount || a.vertexCount !== b.vertexCount || a.indexCount !== b.indexCount) {
        return true
    }
    return boundsDiffer(a, b)
}

function computeChildNameOverlap(a: ExtractedTreeNode, b: ExtractedTreeNode): number {
    if (a.children.length === 0 && b.children.length === 0) {
        return 1
    }
    if (a.children.length === 0 || b.children.length === 0) {
        return 0
    }
    const countsA = new Map<string, number>()
    for (const child of a.children) {
        const key = `${child.normalizedName}::${child.nodeKind}`
        countsA.set(key, (countsA.get(key) ?? 0) + 1)
    }
    let intersection = 0
    for (const child of b.children) {
        const key = `${child.normalizedName}::${child.nodeKind}`
        const rem = countsA.get(key) ?? 0
        if (rem > 0) {
            intersection += 1
            countsA.set(key, rem - 1)
        }
    }
    const union = a.children.length + b.children.length - intersection
    return union > 0 ? intersection / union : 1
}

function computeMatchCost(
    a: ExtractedTreeNode,
    b: ExtractedTreeNode,
    idxA: number,
    idxB: number,
    lenA: number,
    lenB: number
): number {
    const posDist = vec3Distance(a.snapshot.position, b.snapshot.position)
    const rotAngle = quaternionAngle(a.snapshot.quaternion, b.snapshot.quaternion)
    const scaleDist = vec3Distance(a.snapshot.scale, b.snapshot.scale)
    const colorPenalty = a.snapshot.colorSignature !== b.snapshot.colorSignature ? 1.5 : 0
    const geomPenalty = geometryDiffers(a.snapshot, b.snapshot) ? 3.0 : 0
    const childOverlap = computeChildNameOverlap(a, b)
    const childPenalty = (1 - childOverlap) * 4.0
    const relIdxDiff = Math.abs(
        idxA / Math.max(1, lenA) - idxB / Math.max(1, lenB)
    )
    return posDist * 0.1 + rotAngle * 2.0 + scaleDist * 2.0 + colorPenalty + geomPenalty + childPenalty + relIdxDiff * 0.5
}

function detectOwnChanges(
    snapA: TreeDiffNodeSnapshot,
    snapB: TreeDiffNodeSnapshot,
    isRoot: boolean
): TreeDiffChangeKind[] {
    const changes: TreeDiffChangeKind[] = []

    if (!isRoot && snapA.name.trim() !== snapB.name.trim()) {
        changes.push('renamed')
    }
    if (
        snapA.objectType !== snapB.objectType
        || snapA.isSubmodel !== snapB.isSubmodel
        || (snapA.nodeKind && snapB.nodeKind && snapA.nodeKind !== snapB.nodeKind)
    ) {
        changes.push('type')
    }
    if (vec3Distance(snapA.position, snapB.position) > POSITION_EPS) {
        changes.push('moved')
    }
    if (quaternionAngle(snapA.quaternion, snapB.quaternion) > ROTATION_EPS) {
        changes.push('rotated')
    }
    if (
        Math.abs(snapA.scale.x - snapB.scale.x) > SCALE_EPS ||
        Math.abs(snapA.scale.y - snapB.scale.y) > SCALE_EPS ||
        Math.abs(snapA.scale.z - snapB.scale.z) > SCALE_EPS
    ) {
        changes.push('scaled')
    }
    if (snapA.colorSignature !== snapB.colorSignature) {
        changes.push('color')
    }
    if (geometryDiffers(snapA, snapB)) {
        changes.push('geometry')
    }

    return changes
}

function accumulateCounts(children: ModelTreeDiffNode[]): TreeDiffCounts {
    let onlyA = 0
    let onlyB = 0
    let modified = 0
    let unchanged = 0
    for (const child of children) {
        onlyA += child.diffCounts.onlyA
        onlyB += child.diffCounts.onlyB
        modified += child.diffCounts.modified
        unchanged += child.diffCounts.unchanged
    }
    return {
        onlyA,
        onlyB,
        modified,
        unchanged,
        totalDiffs: onlyA + onlyB + modified
    }
}

function buildUnmatchedNode(
    node: ExtractedTreeNode,
    side: 'only-a' | 'only-b',
    key: string,
    isRoot: boolean
): ModelTreeDiffNode {
    const occurrences = new Map<string, number>()
    const children = node.children.map(child => {
        const rawSlug = child.snapshot.stableId || child.normalizedName || 'node'
        const occ = occurrences.get(rawSlug) ?? 0
        occurrences.set(rawSlug, occ + 1)
        const childKey = `${key}/${side === 'only-a' ? 'a' : 'b'}:${rawSlug}#${occ}`
        return buildUnmatchedNode(child, side, childKey, false)
    })

    const counts = accumulateCounts(children)
    if (!isRoot || children.length === 0) {
        if (side === 'only-a') {
            counts.onlyA += 1
        } else {
            counts.onlyB += 1
        }
        counts.totalDiffs = counts.onlyA + counts.onlyB + counts.modified
    }

    return {
        key,
        status: side,
        changes: [],
        hasOwnChanges: false,
        hasChildChanges: children.length > 0,
        diffCounts: counts,
        ...(side === 'only-a' ? { snapshotA: node.snapshot } : { snapshotB: node.snapshot }),
        children
    }
}

function matchSiblingLevels(
    nodesA: ExtractedTreeNode[],
    nodesB: ExtractedTreeNode[]
): { matchedBForA: number[]; matchedAForB: number[] } {
    const matchedBForA = new Array<number>(nodesA.length).fill(-1)
    const matchedAForB = new Array<number>(nodesB.length).fill(-1)

    // Tier 1: Exact unique persistent stableId (userData.variantId or userData.id)
    const countIdA = new Map<string, number>()
    const countIdB = new Map<string, number>()
    const indexIdB = new Map<string, number>()

    for (let i = 0; i < nodesA.length; i++) {
        const sid = nodesA[i].snapshot.stableId
        if (sid) {
            countIdA.set(sid, (countIdA.get(sid) ?? 0) + 1)
        }
    }
    for (let j = 0; j < nodesB.length; j++) {
        const sid = nodesB[j].snapshot.stableId
        if (sid) {
            countIdB.set(sid, (countIdB.get(sid) ?? 0) + 1)
            indexIdB.set(sid, j)
        }
    }
    for (let i = 0; i < nodesA.length; i++) {
        const sid = nodesA[i].snapshot.stableId
        if (!sid) {
            continue
        }
        if (countIdA.get(sid) === 1 && countIdB.get(sid) === 1) {
            const j = indexIdB.get(sid)
            if (j !== undefined && matchedAForB[j] === -1) {
                matchedBForA[i] = j
                matchedAForB[j] = i
            }
        }
    }

    // Tier 2: Exact semantic signature (for .ldr/.mpd/.glb/.stp without persistent IDs)
    const sigQueuesB = new Map<string, number[]>()
    for (let j = 0; j < nodesB.length; j++) {
        if (matchedAForB[j] !== -1) {
            continue
        }
        const sig = buildExactSignature(nodesB[j])
        const queue = sigQueuesB.get(sig)
        if (queue) {
            queue.push(j)
        } else {
            sigQueuesB.set(sig, [j])
        }
    }
    for (let i = 0; i < nodesA.length; i++) {
        if (matchedBForA[i] !== -1) {
            continue
        }
        const sig = buildExactSignature(nodesA[i])
        const queue = sigQueuesB.get(sig)
        if (queue && queue.length > 0) {
            const j = queue.shift()
            if (j !== undefined && matchedAForB[j] === -1) {
                matchedBForA[i] = j
                matchedAForB[j] = i
            }
        }
    }

    // Tier 3: Best-Match within compatible (normalizedName, nodeKind) buckets
    const bucketA = new Map<string, number[]>()
    const bucketB = new Map<string, number[]>()
    for (let i = 0; i < nodesA.length; i++) {
        if (matchedBForA[i] !== -1) {
            continue
        }
        const bucketKey = `${nodesA[i].normalizedName}::${nodesA[i].nodeKind}`
        const list = bucketA.get(bucketKey)
        if (list) {
            list.push(i)
        } else {
            bucketA.set(bucketKey, [i])
        }
    }
    for (let j = 0; j < nodesB.length; j++) {
        if (matchedAForB[j] !== -1) {
            continue
        }
        const bucketKey = `${nodesB[j].normalizedName}::${nodesB[j].nodeKind}`
        const list = bucketB.get(bucketKey)
        if (list) {
            list.push(j)
        } else {
            bucketB.set(bucketKey, [j])
        }
    }

    interface CandidatePair {
        i: number
        j: number
        cost: number
    }

    const candidates: CandidatePair[] = []
    for (const [bucketKey, listA] of bucketA.entries()) {
        const listB = bucketB.get(bucketKey)
        if (!listB || listB.length === 0) {
            continue
        }
        for (const i of listA) {
            for (const j of listB) {
                candidates.push({
                    i,
                    j,
                    cost: computeMatchCost(nodesA[i], nodesB[j], i, j, nodesA.length, nodesB.length)
                })
            }
        }
    }

    candidates.sort((p1, p2) => {
        if (Math.abs(p1.cost - p2.cost) > 1e-6) {
            return p1.cost - p2.cost
        }
        const d1 = Math.abs(p1.i - p1.j)
        const d2 = Math.abs(p2.i - p2.j)
        if (d1 !== d2) {
            return d1 - d2
        }
        if (p1.i !== p2.i) {
            return p1.i - p2.i
        }
        return p1.j - p2.j
    })

    for (const pair of candidates) {
        if (matchedBForA[pair.i] === -1 && matchedAForB[pair.j] === -1) {
            matchedBForA[pair.i] = pair.j
            matchedAForB[pair.j] = pair.i
        }
    }

    return { matchedBForA, matchedAForB }
}

function diffMatchedNodes(
    nodeA: ExtractedTreeNode,
    nodeB: ExtractedTreeNode,
    key: string,
    isRoot: boolean
): ModelTreeDiffNode {
    const changes = detectOwnChanges(nodeA.snapshot, nodeB.snapshot, isRoot)
    const hasOwnChanges = changes.length > 0

    const { matchedBForA, matchedAForB } = matchSiblingLevels(nodeA.children, nodeB.children)
    const occurrences = new Map<string, number>()
    const nextChildKey = (sideTag: string, slug: string): string => {
        const base = `${sideTag}:${slug || 'node'}`
        const occ = occurrences.get(base) ?? 0
        occurrences.set(base, occ + 1)
        return `${key}/${base}#${occ}`
    }

    const children: ModelTreeDiffNode[] = []
    let nextB = 0

    for (let i = 0; i < nodeA.children.length; i++) {
        const childA = nodeA.children[i]
        const j = matchedBForA[i]
        if (j === -1) {
            const slug = childA.snapshot.stableId || childA.normalizedName || `a-${i}`
            children.push(buildUnmatchedNode(childA, 'only-a', nextChildKey('a', slug), false))
            continue
        }

        while (nextB < j) {
            if (matchedAForB[nextB] === -1) {
                const childB = nodeB.children[nextB]
                const slug = childB.snapshot.stableId || childB.normalizedName || `b-${nextB}`
                children.push(buildUnmatchedNode(childB, 'only-b', nextChildKey('b', slug), false))
            }
            nextB += 1
        }

        const childB = nodeB.children[j]
        const slug = childA.snapshot.stableId || childB.snapshot.stableId || childA.normalizedName || childB.normalizedName || `ab-${i}`
        children.push(diffMatchedNodes(childA, childB, nextChildKey('ab', slug), false))

        if (nextB === j) {
            nextB += 1
        }
    }

    while (nextB < nodeB.children.length) {
        if (matchedAForB[nextB] === -1) {
            const childB = nodeB.children[nextB]
            const slug = childB.snapshot.stableId || childB.normalizedName || `b-${nextB}`
            children.push(buildUnmatchedNode(childB, 'only-b', nextChildKey('b', slug), false))
        }
        nextB += 1
    }

    const hasChildChanges = children.some(c => c.status !== 'unchanged')
    const status: TreeDiffStatus = (hasOwnChanges || hasChildChanges) ? 'modified' : 'unchanged'
    const counts = accumulateCounts(children)

    if (isRoot) {
        if (children.length === 0) {
            if (status === 'modified') {
                counts.modified += 1
            } else {
                counts.unchanged += 1
            }
        } else if (hasOwnChanges) {
            counts.modified += 1
        }
    } else if (status === 'unchanged') {
        counts.unchanged += 1
    } else if (hasOwnChanges) {
        counts.modified += 1
    }

    counts.totalDiffs = counts.onlyA + counts.onlyB + counts.modified

    return {
        key,
        status,
        changes,
        hasOwnChanges,
        hasChildChanges,
        diffCounts: counts,
        snapshotA: nodeA.snapshot,
        snapshotB: nodeB.snapshot,
        children
    }
}

export function computeModelTreeDiff(
    modelA: Object3D | undefined,
    modelB: Object3D | undefined
): ModelTreeDiffResult {
    if (!modelA && !modelB) {
        return {
            root: {
                key: 'root',
                status: 'unchanged',
                changes: [],
                hasOwnChanges: false,
                hasChildChanges: false,
                diffCounts: { ...ZERO_COUNTS },
                children: []
            },
            counts: { ...ZERO_COUNTS },
            hasDifferences: false
        }
    }

    if (modelA && !modelB) {
        const extractedA = extractSubtree(modelA, '0', true)
        const root = buildUnmatchedNode(extractedA, 'only-a', 'root', true)
        return {
            root,
            counts: root.diffCounts,
            hasDifferences: true
        }
    }

    if (!modelA && modelB) {
        const extractedB = extractSubtree(modelB, '0', true)
        const root = buildUnmatchedNode(extractedB, 'only-b', 'root', true)
        return {
            root,
            counts: root.diffCounts,
            hasDifferences: true
        }
    }

    const extractedA = extractSubtree(modelA as Object3D, '0', true)
    const extractedB = extractSubtree(modelB as Object3D, '0', true)
    const root = diffMatchedNodes(extractedA, extractedB, 'root', true)

    return {
        root,
        counts: root.diffCounts,
        hasDifferences: root.status !== 'unchanged' || root.diffCounts.totalDiffs > 0
    }
}

export function filterModelTreeDiff(
    root: ModelTreeDiffNode,
    mode: TreeDiffFilterMode
): ModelTreeDiffNode | null {
    if (mode === 'all') {
        return root
    }
    if (root.status === 'unchanged') {
        return null
    }
    const filteredChildren = root.children
        .map(child => filterModelTreeDiff(child, 'diff'))
        .filter((child): child is ModelTreeDiffNode => child !== null)

    return {
        ...root,
        children: filteredChildren
    }
}

/**
 * Compresses subtrees that exist exclusively in version A or version B (`only-a` / `only-b`)
 * down to their topmost node so the Compare Changes tree omits redundant descendants.
 */
export function collapseOneSidedSubtrees(
    root: ModelTreeDiffNode,
    isRoot = true
): ModelTreeDiffNode {
    if (!isRoot && (root.status === 'only-a' || root.status === 'only-b')) {
        if (root.children.length === 0) {
            return root
        }
        return {
            ...root,
            hasChildChanges: false,
            diffCounts: {
                onlyA: root.status === 'only-a' ? 1 : 0,
                onlyB: root.status === 'only-b' ? 1 : 0,
                modified: 0,
                unchanged: 0,
                totalDiffs: 1
            },
            children: []
        }
    }

    if (root.children.length === 0) {
        return root
    }

    const nextChildren = root.children.map(child => collapseOneSidedSubtrees(child, false))
    if (nextChildren.every((child, index) => child === root.children[index])) {
        return root
    }

    const counts = accumulateCounts(nextChildren)
    if (isRoot) {
        if (root.hasOwnChanges) {
            counts.modified += 1
        }
    } else if (root.status === 'unchanged') {
        counts.unchanged += 1
    } else if (root.hasOwnChanges) {
        counts.modified += 1
    }
    counts.totalDiffs = counts.onlyA + counts.onlyB + counts.modified

    return {
        ...root,
        hasChildChanges: nextChildren.some(child => child.status !== 'unchanged'),
        diffCounts: counts,
        children: nextChildren
    }
}

const SPATIAL_DIFF_CHANGES = new Set<TreeDiffChangeKind>(['moved', 'rotated', 'scaled'])

/**
 * Derives per-scene-path 3D diff roles for model A and model B from a `ModelTreeDiffResult`.
 * Container nodes with only child changes preserve inherited roles so unchanged siblings are not miscolored,
 * whereas rigid-body spatial transforms (`moved`/`rotated`/`scaled`) propagate `'modified'` to unchanged descendants.
 */
export function buildCompareDiffRoleMaps(
    diffResult: ModelTreeDiffResult | undefined
): CompareDiffModelRoles {
    const roleMapA: Record<string, CompareDiffPartRole> = {}
    const roleMapB: Record<string, CompareDiffPartRole> = {}
    if (!diffResult) {
        return { roleMapA, roleMapB }
    }

    const visit = (
        node: ModelTreeDiffNode,
        inheritedA: CompareDiffPartRole,
        inheritedB: CompareDiffPartRole
    ): void => {
        let roleA: CompareDiffPartRole = inheritedA
        let roleB: CompareDiffPartRole = inheritedB
        let nextInheritedA: CompareDiffPartRole = inheritedA
        let nextInheritedB: CompareDiffPartRole = inheritedB

        if (node.status === 'only-a') {
            roleA = 'only-a'
            nextInheritedA = 'only-a'
        } else if (node.status === 'only-b') {
            roleB = 'only-b'
            nextInheritedB = 'only-b'
        } else if (node.status === 'unchanged') {
            roleA = inheritedA
            roleB = inheritedB
            nextInheritedA = inheritedA
            nextInheritedB = inheritedB
        } else if (node.hasOwnChanges) {
            roleA = 'modified'
            roleB = 'modified'
            const hasSpatialChange = node.changes.some(change => SPATIAL_DIFF_CHANGES.has(change))
            nextInheritedA = hasSpatialChange ? 'modified' : inheritedA
            nextInheritedB = hasSpatialChange ? 'modified' : inheritedB
        } else {
            roleA = inheritedA
            roleB = inheritedB
            nextInheritedA = inheritedA
            nextInheritedB = inheritedB
        }

        if (node.snapshotA?.path) {
            roleMapA[node.snapshotA.path] = roleA
        }
        if (node.snapshotB?.path) {
            roleMapB[node.snapshotB.path] = roleB
        }

        for (const child of node.children) {
            visit(child, nextInheritedA, nextInheritedB)
        }
    }

    visit(diffResult.root, 'unchanged', 'unchanged')
    return { roleMapA, roleMapB }
}
