import {
    Box3,
    BufferAttribute,
    BufferGeometry,
    InstancedMesh,
    InterleavedBufferAttribute,
    Line,
    LineLoop,
    LineSegments,
    Material,
    Matrix4,
    Mesh,
    Object3D,
    Points
} from 'three'

import { isConditionalLineSegments } from 'productboard-ldraw'

import { isFiniteBox, isIgnoredFramingObject } from './modelFraming'

export const PROJECTION_SUBDIVISIONS = 8
export const MAX_PROJECTION_PIXELS = 1_048_576
export const PROJECTION_FAT_LINES = false

const MAX_CACHE_ENTRIES_PER_GEOMETRY = 16
const DEFAULT_CELL_SIZE = 20
const DEFAULT_SIMPLIFY_TOLERANCE_PX = 0.75
const MIN_LOOP_AREA_PX2 = 4

export interface ProjectedEdgeSegment {
    x1: number
    z1: number
    x2: number
    z2: number
}

export interface ProjectedLoop {
    points: Float64Array
    isHole: boolean
    area: number
}

export interface ProjectedOutlineStats {
    triangles: number
    cacheHits: number
    cacheMisses: number
    pixels: number
    degraded: boolean
}

export interface ProjectedOutlineOptions {
    cellSize: number
    contentBox: Box3
    subdivisions?: number
    maxPixels?: number
    simplifyTolerancePx?: number
    useCache?: boolean
}

export interface ProjectedOutline {
    loops: ProjectedLoop[]
    segments: ProjectedEdgeSegment[]
    pixelSize: number
    cols: number
    rows: number
    stats: ProjectedOutlineStats
}

interface LocalFootprint {
    loops: Float64Array[]
    triangles: number
    usedSupercover: boolean
}

interface MaskGrid {
    pixelSize: number
    originX: number
    originZ: number
    cols: number
    rows: number
    mask: Uint8Array
}

interface BoundaryEdge {
    u: number
    v: number
    ux: number
    uz: number
    dx: number
    dz: number
    used: boolean
}

let geometryFootprintCache = new WeakMap<BufferGeometry, Map<string, LocalFootprint>>()

function normalizePositiveFinite(value: number | undefined): number | undefined {
    if (typeof value === 'number' && Number.isFinite(value) && value > 1e-9) {
        return value
    }
    return undefined
}

function quantizeMatrixElement(value: number): string {
    const rounded = Math.round(value * 1e6) / 1e6
    return String(rounded === 0 ? 0 : rounded)
}

function asPositionAttribute(geometry: BufferGeometry | null | undefined): BufferAttribute | InterleavedBufferAttribute | null {
    const pos = geometry?.getAttribute('position')
    if (pos instanceof BufferAttribute || pos instanceof InterleavedBufferAttribute) {
        return pos
    }
    return null
}

function getPositionVersion(pos: BufferAttribute | InterleavedBufferAttribute): number {
    return pos instanceof InterleavedBufferAttribute ? pos.data.version : pos.version
}

function isMaterialCompletelyHidden(material: Material | Material[] | undefined): boolean {
    if (!material) {
        return false
    }
    const list = Array.isArray(material) ? material : [material]
    if (list.length === 0) {
        return false
    }
    for (const item of list) {
        if (!item) {
            continue
        }
        if (item.visible !== false && item.opacity > 0) {
            return false
        }
    }
    return true
}

function buildFootprintCacheKey(
    worldMatrix: Matrix4,
    pixelSize: number,
    pos: BufferAttribute | InterleavedBufferAttribute,
    index: BufferAttribute | null,
    drawStart: number,
    drawCount: number | string
): string {
    const e = worldMatrix.elements
    return [
        quantizeMatrixElement(e[0]),
        quantizeMatrixElement(e[1]),
        quantizeMatrixElement(e[2]),
        quantizeMatrixElement(e[4]),
        quantizeMatrixElement(e[5]),
        quantizeMatrixElement(e[6]),
        quantizeMatrixElement(e[8]),
        quantizeMatrixElement(e[9]),
        quantizeMatrixElement(e[10])
    ].join(',') + `|${pixelSize}|${getPositionVersion(pos)}|${index ? index.version : -1}|${drawStart}:${drawCount}`
}

function createMaskGrid(minX: number, maxX: number, minZ: number, maxZ: number, pixelSize: number): MaskGrid {
    const minPxX = Math.floor(minX / pixelSize) - 1
    const maxPxX = Math.ceil(maxX / pixelSize) + 1
    const minPxZ = Math.floor(minZ / pixelSize) - 1
    const maxPxZ = Math.ceil(maxZ / pixelSize) + 1
    const cols = Math.max(1, maxPxX - minPxX)
    const rows = Math.max(1, maxPxZ - minPxZ)
    return {
        pixelSize,
        originX: minPxX * pixelSize,
        originZ: minPxZ * pixelSize,
        cols,
        rows,
        mask: new Uint8Array(cols * rows)
    }
}

function markGridPixel(grid: MaskGrid, gx: number, gz: number): boolean {
    if (gx >= 0 && gx < grid.cols && gz >= 0 && gz < grid.rows) {
        grid.mask[gz * grid.cols + gx] = 1
        return true
    }
    return false
}

function nudgeCoordinate(value: number, center: number | undefined, amount: number): number {
    if (center === undefined) {
        return value
    }
    const delta = center - value
    if (delta === 0) {
        return value
    }
    return value + Math.sign(delta) * Math.min(amount, Math.abs(delta) * 0.5)
}

function fillTriangleCenters(
    grid: MaskGrid,
    ax: number,
    az: number,
    bx: number,
    bz: number,
    cx: number,
    cz: number,
    areaEps: number
): boolean {
    if (
        !Number.isFinite(ax) || !Number.isFinite(az) ||
        !Number.isFinite(bx) || !Number.isFinite(bz) ||
        !Number.isFinite(cx) || !Number.isFinite(cz)
    ) {
        return false
    }

    const area2 = (bx - ax) * (cz - az) - (bz - az) * (cx - ax)
    if (Math.abs(area2) <= areaEps) {
        return false
    }

    const { pixelSize, originX, originZ, cols, rows, mask } = grid
    const eps = 1e-7 * pixelSize
    const triMinZ = Math.min(az, bz, cz)
    const triMaxZ = Math.max(az, bz, cz)

    const rzMin = Math.max(0, Math.ceil((triMinZ - eps - originZ) / pixelSize - 0.5))
    const rzMax = Math.min(rows - 1, Math.floor((triMaxZ + eps - originZ) / pixelSize - 0.5))
    if (rzMin > rzMax) {
        return false
    }

    let filledAny = false
    for (let rz = rzMin; rz <= rzMax; rz++) {
        const scanZ = originZ + (rz + 0.5) * pixelSize
        let xLeft = Infinity
        let xRight = -Infinity

        // Edge AB
        if ((az - eps <= scanZ && bz + eps >= scanZ) || (bz - eps <= scanZ && az + eps >= scanZ)) {
            const dz = bz - az
            if (Math.abs(dz) <= 1e-12 * pixelSize) {
                if (ax < xLeft) xLeft = ax
                if (ax > xRight) xRight = ax
                if (bx < xLeft) xLeft = bx
                if (bx > xRight) xRight = bx
            } else {
                const t = Math.max(0, Math.min(1, (scanZ - az) / dz))
                const ix = ax + t * (bx - ax)
                if (ix < xLeft) xLeft = ix
                if (ix > xRight) xRight = ix
            }
        }
        // Edge BC
        if ((bz - eps <= scanZ && cz + eps >= scanZ) || (cz - eps <= scanZ && bz + eps >= scanZ)) {
            const dz = cz - bz
            if (Math.abs(dz) <= 1e-12 * pixelSize) {
                if (bx < xLeft) xLeft = bx
                if (bx > xRight) xRight = bx
                if (cx < xLeft) xLeft = cx
                if (cx > xRight) xRight = cx
            } else {
                const t = Math.max(0, Math.min(1, (scanZ - bz) / dz))
                const ix = bx + t * (cx - bx)
                if (ix < xLeft) xLeft = ix
                if (ix > xRight) xRight = ix
            }
        }
        // Edge CA
        if ((cz - eps <= scanZ && az + eps >= scanZ) || (az - eps <= scanZ && cz + eps >= scanZ)) {
            const dz = az - cz
            if (Math.abs(dz) <= 1e-12 * pixelSize) {
                if (cx < xLeft) xLeft = cx
                if (cx > xRight) xRight = cx
                if (ax < xLeft) xLeft = ax
                if (ax > xRight) xRight = ax
            } else {
                const t = Math.max(0, Math.min(1, (scanZ - cz) / dz))
                const ix = cx + t * (ax - cx)
                if (ix < xLeft) xLeft = ix
                if (ix > xRight) xRight = ix
            }
        }

        if (xLeft > xRight) {
            continue
        }

        const gxMin = Math.max(0, Math.ceil((xLeft - eps - originX) / pixelSize - 0.5))
        const gxMax = Math.min(cols - 1, Math.floor((xRight + eps - originX) / pixelSize - 0.5))
        if (gxMin > gxMax) {
            continue
        }

        const rowOffset = rz * cols
        for (let gx = gxMin; gx <= gxMax; gx++) {
            mask[rowOffset + gx] = 1
        }
        filledAny = true
    }

    return filledAny
}

function strokeSupercover(
    grid: MaskGrid,
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    nudgeCenterX?: number,
    nudgeCenterZ?: number,
    nudgeAmount = 0
): boolean {
    if (!Number.isFinite(x0) || !Number.isFinite(z0) || !Number.isFinite(x1) || !Number.isFinite(z1)) {
        return false
    }

    const sx0 = nudgeCoordinate(x0, nudgeCenterX, nudgeAmount)
    const sz0 = nudgeCoordinate(z0, nudgeCenterZ, nudgeAmount)
    const sx1 = nudgeCoordinate(x1, nudgeCenterX, nudgeAmount)
    const sz1 = nudgeCoordinate(z1, nudgeCenterZ, nudgeAmount)

    const { pixelSize, originX, originZ } = grid
    let u0 = (sx0 - originX) / pixelSize
    let v0 = (sz0 - originZ) / pixelSize
    let u1 = (sx1 - originX) / pixelSize
    let v1 = (sz1 - originZ) / pixelSize

    const segDu = u1 - u0
    const segDv = v1 - v0
    const segLen = Math.hypot(segDu, segDv)
    if (segLen > 1e-4) {
        const inset = Math.min(1e-5, segLen * 0.01) / segLen
        u0 += segDu * inset
        v0 += segDv * inset
        u1 -= segDu * inset
        v1 -= segDv * inset
    }

    let ix = Math.floor(u0)
    let iz = Math.floor(v0)
    const ixEnd = Math.floor(u1)
    const izEnd = Math.floor(v1)
    let marked = markGridPixel(grid, ix, iz)

    const du = u1 - u0
    const dv = v1 - v0
    const stepX = du > 0 ? 1 : (du < 0 ? -1 : 0)
    const stepZ = dv > 0 ? 1 : (dv < 0 ? -1 : 0)
    const tDeltaX = stepX !== 0 ? Math.abs(1 / du) : Infinity
    const tDeltaZ = stepZ !== 0 ? Math.abs(1 / dv) : Infinity
    let tMaxX = stepX > 0
        ? (ix + 1 - u0) * tDeltaX
        : (stepX < 0 ? (u0 - ix) * tDeltaX : Infinity)
    let tMaxZ = stepZ > 0
        ? (iz + 1 - v0) * tDeltaZ
        : (stepZ < 0 ? (v0 - iz) * tDeltaZ : Infinity)

    const maxSteps = Math.abs(ixEnd - ix) + Math.abs(izEnd - iz) + 4
    for (let step = 0; step < maxSteps && (ix !== ixEnd || iz !== izEnd); step++) {
        if (Math.abs(tMaxX - tMaxZ) <= 1e-9 && stepX !== 0 && stepZ !== 0) {
            if (markGridPixel(grid, ix + stepX, iz)) marked = true
            if (markGridPixel(grid, ix, iz + stepZ)) marked = true
            ix += stepX
            iz += stepZ
            tMaxX += tDeltaX
            tMaxZ += tDeltaZ
            if (markGridPixel(grid, ix, iz)) marked = true
        } else if (tMaxX < tMaxZ) {
            ix += stepX
            tMaxX += tDeltaX
            if (markGridPixel(grid, ix, iz)) marked = true
        } else {
            iz += stepZ
            tMaxZ += tDeltaZ
            if (markGridPixel(grid, ix, iz)) marked = true
        }
    }

    return marked
}

function fillPolygonEvenOdd(
    grid: MaskGrid,
    loops: Float64Array[],
    tx: number,
    tz: number
): void {
    if (loops.length === 0) {
        return
    }
    const { pixelSize, originX, originZ, cols, rows, mask } = grid
    let minZ = Infinity
    let maxZ = -Infinity
    for (const loop of loops) {
        for (let i = 1; i < loop.length; i += 2) {
            const z = loop[i] + tz
            if (z < minZ) minZ = z
            if (z > maxZ) maxZ = z
        }
    }
    if (!Number.isFinite(minZ) || !Number.isFinite(maxZ)) {
        return
    }

    const rzMin = Math.max(0, Math.ceil((minZ - originZ) / pixelSize - 0.5))
    const rzMax = Math.min(rows - 1, Math.floor((maxZ - originZ) / pixelSize - 0.5))
    if (rzMin > rzMax) {
        return
    }

    const intersections: number[] = []
    for (let rz = rzMin; rz <= rzMax; rz++) {
        const scanZ = originZ + (rz + 0.5) * pixelSize
        intersections.length = 0

        for (const loop of loops) {
            const count = loop.length >> 1
            if (count < 3) {
                continue
            }
            let ax = loop[(count - 1) * 2] + tx
            let az = loop[(count - 1) * 2 + 1] + tz
            for (let i = 0; i < count; i++) {
                const bx = loop[i * 2] + tx
                const bz = loop[i * 2 + 1] + tz
                if ((az <= scanZ && bz > scanZ) || (bz <= scanZ && az > scanZ)) {
                    const ix = ax + ((scanZ - az) * (bx - ax)) / (bz - az)
                    intersections.push(ix)
                }
                ax = bx
                az = bz
            }
        }

        if (intersections.length < 2) {
            continue
        }
        intersections.sort((a, b) => a - b)

        const rowOffset = rz * cols
        for (let k = 0; k + 1 < intersections.length; k += 2) {
            const x0 = intersections[k]
            const x1 = intersections[k + 1]
            const gxStart = Math.max(0, Math.ceil((x0 - originX) / pixelSize - 0.5 - 1e-7))
            const gxEnd = Math.min(cols - 1, Math.ceil((x1 - originX) / pixelSize - 0.5 - 1e-7) - 1)
            for (let gx = gxStart; gx <= gxEnd; gx++) {
                mask[rowOffset + gx] = 1
            }
        }
    }
}

function signedArea(points: Float64Array): number {
    const count = points.length >> 1
    if (count < 3) {
        return 0
    }
    let sum = 0
    for (let i = 0; i < count; i++) {
        const j = (i + 1) % count
        sum += points[i * 2] * points[j * 2 + 1] - points[j * 2] * points[i * 2 + 1]
    }
    return sum * 0.5
}

function removeCollinear(points: Float64Array, pixelSize: number): Float64Array {
    const count = points.length >> 1
    if (count < 3) {
        return points
    }
    const pts: Array<[number, number]> = []
    for (let i = 0; i < count; i++) {
        pts.push([points[i * 2], points[i * 2 + 1]])
    }

    const tol = 1e-7 * pixelSize
    let changed = true
    while (changed && pts.length >= 3) {
        changed = false
        for (let i = 0; i < pts.length && pts.length >= 3; i++) {
            const prev = pts[(i - 1 + pts.length) % pts.length]
            const curr = pts[i]
            const next = pts[(i + 1) % pts.length]

            const dx1 = curr[0] - prev[0]
            const dz1 = curr[1] - prev[1]
            const dx2 = next[0] - curr[0]
            const dz2 = next[1] - curr[1]
            const lenAC = Math.hypot(next[0] - prev[0], next[1] - prev[1])

            if (Math.hypot(dx1, dz1) <= tol) {
                pts.splice(i, 1)
                changed = true
                break
            }
            if (lenAC <= tol) {
                continue
            }

            const cross = Math.abs((curr[0] - prev[0]) * (next[1] - prev[1]) - (curr[1] - prev[1]) * (next[0] - prev[0]))
            const dot = dx1 * dx2 + dz1 * dz2
            if (cross <= tol * lenAC && dot >= -tol * lenAC) {
                pts.splice(i, 1)
                changed = true
                break
            }
        }
    }

    const out = new Float64Array(pts.length * 2)
    for (let i = 0; i < pts.length; i++) {
        out[i * 2] = pts[i][0]
        out[i * 2 + 1] = pts[i][1]
    }
    return out
}

function pointToSegmentDistanceSq(
    px: number,
    pz: number,
    ax: number,
    az: number,
    bx: number,
    bz: number
): number {
    const abx = bx - ax
    const abz = bz - az
    const lenSq = abx * abx + abz * abz
    if (lenSq <= 1e-18) {
        const dx = px - ax
        const dz = pz - az
        return dx * dx + dz * dz
    }
    const t = Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / lenSq))
    const projX = ax + t * abx
    const projZ = az + t * abz
    const dx = px - projX
    const dz = pz - projZ
    return dx * dx + dz * dz
}

function rdpOpenChain(
    coords: Float64Array,
    startIdx: number,
    endIdx: number,
    epsSq: number,
    keep: Uint8Array
): void {
    if (endIdx - startIdx <= 1) {
        return
    }
    const ax = coords[startIdx * 2]
    const az = coords[startIdx * 2 + 1]
    const bx = coords[endIdx * 2]
    const bz = coords[endIdx * 2 + 1]

    let maxDistSq = -1
    let maxIdx = -1
    for (let i = startIdx + 1; i < endIdx; i++) {
        const distSq = pointToSegmentDistanceSq(coords[i * 2], coords[i * 2 + 1], ax, az, bx, bz)
        if (distSq > maxDistSq) {
            maxDistSq = distSq
            maxIdx = i
        }
    }

    if (maxIdx >= 0 && maxDistSq > epsSq) {
        keep[maxIdx] = 1
        rdpOpenChain(coords, startIdx, maxIdx, epsSq, keep)
        rdpOpenChain(coords, maxIdx, endIdx, epsSq, keep)
    }
}

function simplifyClosedLoopRdp(points: Float64Array, epsilon: number, pixelSize: number): Float64Array {
    const count = points.length >> 1
    if (count <= 3 || epsilon <= 0) {
        return removeCollinear(points, pixelSize)
    }

    // Anchor 1: lexicographically smallest vertex (minX, then minZ).
    let anchorA = 0
    for (let i = 1; i < count; i++) {
        const x = points[i * 2]
        const z = points[i * 2 + 1]
        const ax = points[anchorA * 2]
        const az = points[anchorA * 2 + 1]
        if (x < ax || (x === ax && z < az)) {
            anchorA = i
        }
    }

    // Anchor 2: vertex farthest from Anchor 1.
    const ax0 = points[anchorA * 2]
    const az0 = points[anchorA * 2 + 1]
    let anchorB = (anchorA + 1) % count
    let bestDistSq = -1
    for (let i = 0; i < count; i++) {
        if (i === anchorA) continue
        const dx = points[i * 2] - ax0
        const dz = points[i * 2 + 1] - az0
        const dSq = dx * dx + dz * dz
        if (dSq > bestDistSq) {
            bestDistSq = dSq
            anchorB = i
        }
    }

    // Rotate so anchorA is index 0, duplicated at index count.
    const ring = new Float64Array((count + 1) * 2)
    let splitIdx = 0
    for (let k = 0; k < count; k++) {
        const src = (anchorA + k) % count
        if (src === anchorB) {
            splitIdx = k
        }
        ring[k * 2] = points[src * 2]
        ring[k * 2 + 1] = points[src * 2 + 1]
    }
    ring[count * 2] = ring[0]
    ring[count * 2 + 1] = ring[1]

    const keep = new Uint8Array(count + 1)
    keep[0] = 1
    keep[splitIdx] = 1
    keep[count] = 1

    const epsSq = epsilon * epsilon
    rdpOpenChain(ring, 0, splitIdx, epsSq, keep)
    rdpOpenChain(ring, splitIdx, count, epsSq, keep)

    const outCoords: number[] = []
    for (let k = 0; k < count; k++) {
        if (keep[k]) {
            outCoords.push(ring[k * 2], ring[k * 2 + 1])
        }
    }

    return removeCollinear(new Float64Array(outCoords), pixelSize)
}

function rotateLoopToLexMin(points: Float64Array): Float64Array {
    const count = points.length >> 1
    if (count <= 1) {
        return points
    }
    let minIdx = 0
    for (let i = 1; i < count; i++) {
        const x = points[i * 2]
        const z = points[i * 2 + 1]
        const bx = points[minIdx * 2]
        const bz = points[minIdx * 2 + 1]
        if (x < bx || (x === bx && z < bz)) {
            minIdx = i
        }
    }
    if (minIdx === 0) {
        return points
    }
    const rotated = new Float64Array(points.length)
    for (let i = 0; i < count; i++) {
        const src = (minIdx + i) % count
        rotated[i * 2] = points[src * 2]
        rotated[i * 2 + 1] = points[src * 2 + 1]
    }
    return rotated
}

function traceMaskLoops(grid: MaskGrid): Float64Array[] {
    const { pixelSize, originX, originZ, cols, rows, mask } = grid
    const stride = cols + 1
    const edges: BoundaryEdge[] = []
    const outgoing = new Map<number, number[]>()

    const addEdge = (ux: number, uz: number, vx: number, vz: number, dx: number, dz: number): void => {
        const u = uz * stride + ux
        const v = vz * stride + vx
        const idx = edges.length
        edges.push({ u, v, ux, uz, dx, dz, used: false })
        const list = outgoing.get(u)
        if (list) {
            list.push(idx)
        } else {
            outgoing.set(u, [idx])
        }
    }

    // Emit directed pixel boundary edges with the filled pixel strictly on the left in (x, z).
    for (let pz = 0; pz < rows; pz++) {
        const rowOffset = pz * cols
        for (let px = 0; px < cols; px++) {
            if (mask[rowOffset + px] !== 1) {
                continue
            }
            if (pz === 0 || mask[rowOffset - cols + px] === 0) {
                addEdge(px, pz, px + 1, pz, 1, 0)
            }
            if (px + 1 >= cols || mask[rowOffset + px + 1] === 0) {
                addEdge(px + 1, pz, px + 1, pz + 1, 0, 1)
            }
            if (pz + 1 >= rows || mask[rowOffset + cols + px] === 0) {
                addEdge(px + 1, pz + 1, px, pz + 1, -1, 0)
            }
            if (px === 0 || mask[rowOffset + px - 1] === 0) {
                addEdge(px, pz + 1, px, pz, 0, -1)
            }
        }
    }

    const rawLoops: Float64Array[] = []
    for (let startIdx = 0; startIdx < edges.length; startIdx++) {
        if (edges[startIdx].used) {
            continue
        }
        const gridVerts: Array<[number, number]> = []
        let edgeIdx = startIdx
        const startVertex = edges[startIdx].u

        while (edgeIdx >= 0 && !edges[edgeIdx].used) {
            const edge = edges[edgeIdx]
            edge.used = true
            gridVerts.push([edge.ux, edge.uz])

            if (edge.v === startVertex) {
                break
            }

            const candidates = outgoing.get(edge.v)
            let nextIdx = -1
            if (candidates) {
                let firstUnused = -1
                for (const candIdx of candidates) {
                    const cand = edges[candIdx]
                    if (cand.used) {
                        continue
                    }
                    if (firstUnused < 0) {
                        firstUnused = candIdx
                    }
                    // At saddle vertices (two outgoing edges), hug the filled pixel on the left
                    // (d_in x d_out > 0 in right-handed XZ) to avoid figure-8 loops.
                    if (edge.dx * cand.dz - edge.dz * cand.dx > 0) {
                        nextIdx = candIdx
                        break
                    }
                }
                if (nextIdx < 0) {
                    nextIdx = firstUnused
                }
            }
            edgeIdx = nextIdx
        }

        if (gridVerts.length < 3) {
            continue
        }

        // Collapse strictly collinear integer grid runs before world conversion.
        const reduced: Array<[number, number]> = []
        for (let i = 0; i < gridVerts.length; i++) {
            const prev = gridVerts[(i - 1 + gridVerts.length) % gridVerts.length]
            const curr = gridVerts[i]
            const next = gridVerts[(i + 1) % gridVerts.length]
            const cross = (curr[0] - prev[0]) * (next[1] - prev[1]) - (curr[1] - prev[1]) * (next[0] - prev[0])
            if (cross !== 0) {
                reduced.push(curr)
            }
        }

        if (reduced.length < 3) {
            continue
        }

        const worldPts = new Float64Array(reduced.length * 2)
        for (let i = 0; i < reduced.length; i++) {
            worldPts[i * 2] = originX + reduced[i][0] * pixelSize
            worldPts[i * 2 + 1] = originZ + reduced[i][1] * pixelSize
        }
        rawLoops.push(worldPts)
    }

    return rawLoops
}

function simplifyLoopsForExport(
    rawLoops: Float64Array[],
    pixelSize: number,
    simplifyTolerancePx: number,
    allowSmallOuter: boolean
): ProjectedLoop[] {
    const epsilon = Math.max(0, simplifyTolerancePx) * pixelSize
    const minArea = MIN_LOOP_AREA_PX2 * pixelSize * pixelSize
    const result: ProjectedLoop[] = []

    for (const raw of rawLoops) {
        const rawArea = signedArea(raw)
        const targetEps = allowSmallOuter ? Math.min(epsilon, 0.4 * pixelSize) : epsilon
        let simplified = simplifyClosedLoopRdp(raw, targetEps, pixelSize)
        let area = signedArea(simplified)

        // Guard thin fallback strips against collapsing completely under RDP.
        if ((simplified.length >> 1) < 3 || Math.abs(area) <= 1e-9) {
            if ((raw.length >> 1) >= 3 && Math.abs(rawArea) > 1e-9) {
                simplified = raw
                area = rawArea
            } else {
                continue
            }
        }

        const isHole = area < 0
        if (isHole) {
            if (Math.abs(area) < minArea) {
                continue
            }
        } else if (!allowSmallOuter && Math.abs(area) < minArea) {
            continue
        }

        const canonical = rotateLoopToLexMin(simplified)
        result.push({
            points: canonical,
            isHole,
            area
        })
    }

    result.sort((a, b) => {
        const areaDiff = Math.abs(b.area) - Math.abs(a.area)
        if (Math.abs(areaDiff) > 1e-9) {
            return areaDiff
        }
        if (a.isHole !== b.isHole) {
            return a.isHole ? 1 : -1
        }
        const xDiff = a.points[0] - b.points[0]
        if (Math.abs(xDiff) > 1e-9) {
            return xDiff
        }
        return a.points[1] - b.points[1]
    })

    return result
}

function rasterizeGeometryTrianglesIntoGrid(
    grid: MaskGrid,
    pos: BufferAttribute | InterleavedBufferAttribute,
    index: BufferAttribute | null,
    start: number,
    triLimit: number,
    matrix: Matrix4
): { triCount: number; usedSupercover: boolean } {
    const e = matrix.elements
    const e0 = e[0], e4 = e[4], e8 = e[8], e12 = e[12]
    const e2 = e[2], e6 = e[6], e10 = e[10], e14 = e[14]
    const areaEps = grid.pixelSize * grid.pixelSize * 1e-8

    let minX = Infinity
    let maxX = -Infinity
    let minZ = Infinity
    let maxZ = -Infinity
    let filledAny = false
    let triCount = 0

    for (let i = start; i + 2 < triLimit; i += 3) {
        const i0 = index ? index.getX(i) : i
        const i1 = index ? index.getX(i + 1) : i + 1
        const i2 = index ? index.getX(i + 2) : i + 2
        if (i0 >= pos.count || i1 >= pos.count || i2 >= pos.count) {
            continue
        }
        triCount++

        const ax = e0 * pos.getX(i0) + e4 * pos.getY(i0) + e8 * pos.getZ(i0) + e12
        const az = e2 * pos.getX(i0) + e6 * pos.getY(i0) + e10 * pos.getZ(i0) + e14
        const bx = e0 * pos.getX(i1) + e4 * pos.getY(i1) + e8 * pos.getZ(i1) + e12
        const bz = e2 * pos.getX(i1) + e6 * pos.getY(i1) + e10 * pos.getZ(i1) + e14
        const cx = e0 * pos.getX(i2) + e4 * pos.getY(i2) + e8 * pos.getZ(i2) + e12
        const cz = e2 * pos.getX(i2) + e6 * pos.getY(i2) + e10 * pos.getZ(i2) + e14

        if (ax < minX) minX = ax
        if (ax > maxX) maxX = ax
        if (bx < minX) minX = bx
        if (bx > maxX) maxX = bx
        if (cx < minX) minX = cx
        if (cx > maxX) maxX = cx

        if (az < minZ) minZ = az
        if (az > maxZ) maxZ = az
        if (bz < minZ) minZ = bz
        if (bz > maxZ) maxZ = bz
        if (cz < minZ) minZ = cz
        if (cz > maxZ) maxZ = cz

        if (fillTriangleCenters(grid, ax, az, bx, bz, cx, cz, areaEps)) {
            filledAny = true
        }
    }

    if (triCount > 0 && !filledAny && Number.isFinite(minX) && Number.isFinite(maxX)) {
        const nudge = grid.pixelSize * 1e-4
        const cx = (maxX - minX > nudge * 2) ? (minX + maxX) * 0.5 : undefined
        const cz = (maxZ - minZ > nudge * 2) ? (minZ + maxZ) * 0.5 : undefined
        for (let i = start; i + 2 < triLimit; i += 3) {
            const i0 = index ? index.getX(i) : i
            const i1 = index ? index.getX(i + 1) : i + 1
            const i2 = index ? index.getX(i + 2) : i + 2
            if (i0 >= pos.count || i1 >= pos.count || i2 >= pos.count) {
                continue
            }
            const ax = e0 * pos.getX(i0) + e4 * pos.getY(i0) + e8 * pos.getZ(i0) + e12
            const az = e2 * pos.getX(i0) + e6 * pos.getY(i0) + e10 * pos.getZ(i0) + e14
            const bx = e0 * pos.getX(i1) + e4 * pos.getY(i1) + e8 * pos.getZ(i1) + e12
            const bz = e2 * pos.getX(i1) + e6 * pos.getY(i1) + e10 * pos.getZ(i1) + e14
            const cxv = e0 * pos.getX(i2) + e4 * pos.getY(i2) + e8 * pos.getZ(i2) + e12
            const czv = e2 * pos.getX(i2) + e6 * pos.getY(i2) + e10 * pos.getZ(i2) + e14
            strokeSupercover(grid, ax, az, bx, bz, cx, cz, nudge)
            strokeSupercover(grid, bx, bz, cxv, czv, cx, cz, nudge)
            strokeSupercover(grid, cxv, czv, ax, az, cx, cz, nudge)
        }
        return { triCount, usedSupercover: true }
    }

    return { triCount, usedSupercover: false }
}

function computeLocalBoundsXZ(
    pos: BufferAttribute | InterleavedBufferAttribute,
    index: BufferAttribute | null,
    start: number,
    triLimit: number,
    linearMatrix: Matrix4
): { minX: number; maxX: number; minZ: number; maxZ: number } | null {
    const e = linearMatrix.elements
    const e0 = e[0], e4 = e[4], e8 = e[8]
    const e2 = e[2], e6 = e[6], e10 = e[10]
    let minX = Infinity
    let maxX = -Infinity
    let minZ = Infinity
    let maxZ = -Infinity

    for (let i = start; i + 2 < triLimit; i += 3) {
        const i0 = index ? index.getX(i) : i
        const i1 = index ? index.getX(i + 1) : i + 1
        const i2 = index ? index.getX(i + 2) : i + 2
        if (i0 >= pos.count || i1 >= pos.count || i2 >= pos.count) {
            continue
        }
        const indices = [i0, i1, i2]
        for (const vi of indices) {
            const x = e0 * pos.getX(vi) + e4 * pos.getY(vi) + e8 * pos.getZ(vi)
            const z = e2 * pos.getX(vi) + e6 * pos.getY(vi) + e10 * pos.getZ(vi)
            if (x < minX) minX = x
            if (x > maxX) maxX = x
            if (z < minZ) minZ = z
            if (z > maxZ) maxZ = z
        }
    }

    if (!Number.isFinite(minX) || !Number.isFinite(maxX) || !Number.isFinite(minZ) || !Number.isFinite(maxZ)) {
        return null
    }
    return { minX, maxX, minZ, maxZ }
}

function getOrComputeLocalFootprint(
    geometry: BufferGeometry,
    worldMatrix: Matrix4,
    pixelSize: number,
    simplifyTolerancePx: number,
    maxPixels: number
): { footprint: LocalFootprint | null; hit: boolean } {
    const pos = asPositionAttribute(geometry)
    if (!pos || pos.count < 3) {
        return { footprint: null, hit: false }
    }

    const index = geometry.index
    const totalCount = index ? index.count : pos.count
    const start = Math.max(0, geometry.drawRange?.start ?? 0)
    const rawCount = geometry.drawRange?.count ?? Infinity
    const drawCountKey = Number.isFinite(rawCount) ? rawCount : 'inf'
    const end = Math.min(totalCount, Number.isFinite(rawCount) ? start + rawCount : totalCount)
    const triLimit = end - ((end - start) % 3)
    if (triLimit - start < 3) {
        return { footprint: null, hit: false }
    }

    const key = buildFootprintCacheKey(worldMatrix, pixelSize, pos, index, start, drawCountKey)
    let byKey = geometryFootprintCache.get(geometry)
    if (byKey) {
        const cached = byKey.get(key)
        if (cached) {
            // Refresh LRU order.
            byKey.delete(key)
            byKey.set(key, cached)
            return { footprint: cached, hit: true }
        }
    }

    const e = worldMatrix.elements
    const linearMat = new Matrix4().set(
        e[0], e[4], e[8], 0,
        e[1], e[5], e[9], 0,
        e[2], e[6], e[10], 0,
        0, 0, 0, 1
    )

    const localBounds = computeLocalBoundsXZ(pos, index, start, triLimit, linearMat)
    if (!localBounds) {
        return { footprint: null, hit: false }
    }

    const localGrid = createMaskGrid(localBounds.minX, localBounds.maxX, localBounds.minZ, localBounds.maxZ, pixelSize)
    if (localGrid.cols * localGrid.rows > maxPixels) {
        return { footprint: null, hit: false }
    }

    const { triCount, usedSupercover } = rasterizeGeometryTrianglesIntoGrid(
        localGrid,
        pos,
        index,
        start,
        triLimit,
        linearMat
    )

    const rawLoops = traceMaskLoops(localGrid)
    const simplified = simplifyLoopsForExport(rawLoops, pixelSize, simplifyTolerancePx, usedSupercover)
    const footprint: LocalFootprint = {
        loops: simplified.map(loop => loop.points),
        triangles: triCount,
        usedSupercover
    }

    if (!byKey) {
        byKey = new Map()
        geometryFootprintCache.set(geometry, byKey)
    } else if (byKey.size >= MAX_CACHE_ENTRIES_PER_GEOMETRY) {
        const oldestKey = byKey.keys().next().value
        if (oldestKey !== undefined) {
            byKey.delete(oldestKey)
        }
    }
    byKey.set(key, footprint)

    return { footprint, hit: false }
}

function rasterizeLineNode(grid: MaskGrid, node: Line): void {
    const geometry = node.geometry
    const pos = asPositionAttribute(geometry)
    if (!geometry || !pos || pos.count < 2) {
        return
    }
    const index = geometry.index
    const totalCount = index ? index.count : pos.count
    const start = Math.max(0, geometry.drawRange?.start ?? 0)
    const rawCount = geometry.drawRange?.count ?? Infinity
    const end = Math.min(totalCount, Number.isFinite(rawCount) ? start + rawCount : totalCount)
    const getIdx = (k: number): number => (index ? index.getX(k) : k)

    const e = node.matrixWorld.elements
    const e0 = e[0], e4 = e[4], e8 = e[8], e12 = e[12]
    const e2 = e[2], e6 = e[6], e10 = e[10], e14 = e[14]

    let minX = Infinity
    let maxX = -Infinity
    let minZ = Infinity
    let maxZ = -Infinity
    for (let i = start; i < end; i++) {
        const vi = getIdx(i)
        if (vi >= pos.count) continue
        const x = e0 * pos.getX(vi) + e4 * pos.getY(vi) + e8 * pos.getZ(vi) + e12
        const z = e2 * pos.getX(vi) + e6 * pos.getY(vi) + e10 * pos.getZ(vi) + e14
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (z < minZ) minZ = z
        if (z > maxZ) maxZ = z
    }
    const nudge = grid.pixelSize * 1e-4
    const cx = Number.isFinite(minX) && (maxX - minX > nudge * 2) ? (minX + maxX) * 0.5 : undefined
    const cz = Number.isFinite(minZ) && (maxZ - minZ > nudge * 2) ? (minZ + maxZ) * 0.5 : undefined

    const drawPair = (i0: number, i1: number): void => {
        if (i0 >= pos.count || i1 >= pos.count) return
        const x0 = e0 * pos.getX(i0) + e4 * pos.getY(i0) + e8 * pos.getZ(i0) + e12
        const z0 = e2 * pos.getX(i0) + e6 * pos.getY(i0) + e10 * pos.getZ(i0) + e14
        const x1 = e0 * pos.getX(i1) + e4 * pos.getY(i1) + e8 * pos.getZ(i1) + e12
        const z1 = e2 * pos.getX(i1) + e6 * pos.getY(i1) + e10 * pos.getZ(i1) + e14
        strokeSupercover(grid, x0, z0, x1, z1, cx, cz, nudge)
    }

    if (node instanceof LineSegments) {
        for (let i = start; i + 1 < end; i += 2) {
            drawPair(getIdx(i), getIdx(i + 1))
        }
        return
    }

    for (let i = start; i + 1 < end; i++) {
        drawPair(getIdx(i), getIdx(i + 1))
    }
    if (node instanceof LineLoop && end - start >= 2) {
        drawPair(getIdx(end - 1), getIdx(start))
    }
}

function rasterizePointsNode(grid: MaskGrid, node: Points): void {
    const geometry = node.geometry
    const pos = asPositionAttribute(geometry)
    if (!geometry || !pos || pos.count === 0) {
        return
    }
    const start = Math.max(0, geometry.drawRange?.start ?? 0)
    const rawCount = geometry.drawRange?.count ?? Infinity
    const end = Math.min(pos.count, Number.isFinite(rawCount) ? start + rawCount : pos.count)

    const e = node.matrixWorld.elements
    const e0 = e[0], e4 = e[4], e8 = e[8], e12 = e[12]
    const e2 = e[2], e6 = e[6], e10 = e[10], e14 = e[14]

    for (let i = start; i < end; i++) {
        const px = e0 * pos.getX(i) + e4 * pos.getY(i) + e8 * pos.getZ(i) + e12
        const pz = e2 * pos.getX(i) + e6 * pos.getY(i) + e10 * pos.getZ(i) + e14
        if (!Number.isFinite(px) || !Number.isFinite(pz)) {
            continue
        }
        const gx = Math.floor((px - grid.originX) / grid.pixelSize)
        const gz = Math.floor((pz - grid.originZ) / grid.pixelSize)
        markGridPixel(grid, gx, gz)
    }
}

/**
 * Clears cached per-geometry projection footprints (for tests or manual memory reset).
 */
export function clearProjectionCache(geometry?: BufferGeometry): void {
    if (geometry) {
        geometryFootprintCache.delete(geometry)
    } else {
        geometryFootprintCache = new WeakMap<BufferGeometry, Map<string, LocalFootprint>>()
    }
}

/**
 * Computes deterministic 2D XZ silhouette/hole outline loops and segments via sub-cell rasterization,
 * per-geometry rotation-keyed footprint caching, pixel-edge tracing, and closed-loop RDP simplification.
 */
export function computeProjectedOutline(
    root: Object3D | null | undefined,
    options: ProjectedOutlineOptions
): ProjectedOutline {
    const cellSize = normalizePositiveFinite(options?.cellSize) ?? DEFAULT_CELL_SIZE
    const requestedSubdiv = Math.max(1, Math.floor(options?.subdivisions ?? PROJECTION_SUBDIVISIONS))
    const maxPixels = Math.max(16, Math.floor(options?.maxPixels ?? MAX_PROJECTION_PIXELS))
    const simplifyTolerancePx = options?.simplifyTolerancePx ?? DEFAULT_SIMPLIFY_TOLERANCE_PX
    const useCache = options?.useCache ?? true

    const initialPixelSize = cellSize / requestedSubdiv
    if (!root || !isFiniteBox(options?.contentBox)) {
        return {
            loops: [],
            segments: [],
            pixelSize: initialPixelSize,
            cols: 0,
            rows: 0,
            stats: {
                triangles: 0,
                cacheHits: 0,
                cacheMisses: 0,
                pixels: 0,
                degraded: false
            }
        }
    }

    if (root.parent) {
        root.parent.updateWorldMatrix(true, false)
    }
    root.updateMatrixWorld(true)

    let subdiv = requestedSubdiv
    let pixelSize = cellSize / subdiv
    let degraded = false
    let minPxX = Math.floor(options.contentBox.min.x / pixelSize) - 1
    let maxPxX = Math.ceil(options.contentBox.max.x / pixelSize) + 1
    let minPxZ = Math.floor(options.contentBox.min.z / pixelSize) - 1
    let maxPxZ = Math.ceil(options.contentBox.max.z / pixelSize) + 1
    let cols = Math.max(1, maxPxX - minPxX)
    let rows = Math.max(1, maxPxZ - minPxZ)

    let budgetGuard = 0
    while (cols * rows > maxPixels && budgetGuard < 32) {
        if (subdiv > 1) {
            subdiv = Math.max(1, Math.floor(subdiv / 2))
            pixelSize = cellSize / subdiv
        } else {
            pixelSize *= 2
            degraded = true
        }
        minPxX = Math.floor(options.contentBox.min.x / pixelSize) - 1
        maxPxX = Math.ceil(options.contentBox.max.x / pixelSize) + 1
        minPxZ = Math.floor(options.contentBox.min.z / pixelSize) - 1
        maxPxZ = Math.ceil(options.contentBox.max.z / pixelSize) + 1
        cols = Math.max(1, maxPxX - minPxX)
        rows = Math.max(1, maxPxZ - minPxZ)
        budgetGuard++
    }

    const globalGrid: MaskGrid = {
        pixelSize,
        originX: minPxX * pixelSize,
        originZ: minPxZ * pixelSize,
        cols,
        rows,
        mask: new Uint8Array(cols * rows)
    }

    const stats: ProjectedOutlineStats = {
        triangles: 0,
        cacheHits: 0,
        cacheMisses: 0,
        pixels: 0,
        degraded
    }

    let usedFallback = false
    const lineNodes: Line[] = []
    const pointNodes: Points[] = []
    const scratchInstMat = new Matrix4()
    const scratchWorldMat = new Matrix4()

    const processMeshGeometry = (geometry: BufferGeometry, worldMatrix: Matrix4): void => {
        const pos = asPositionAttribute(geometry)
        if (!pos || pos.count < 3) {
            return
        }
        const index = geometry.index
        const totalCount = index ? index.count : pos.count
        const start = Math.max(0, geometry.drawRange?.start ?? 0)
        const rawCount = geometry.drawRange?.count ?? Infinity
        const end = Math.min(totalCount, Number.isFinite(rawCount) ? start + rawCount : totalCount)
        const triLimit = end - ((end - start) % 3)
        if (triLimit - start < 3) {
            return
        }

        if (useCache) {
            const { footprint, hit } = getOrComputeLocalFootprint(
                geometry,
                worldMatrix,
                pixelSize,
                simplifyTolerancePx,
                maxPixels
            )
            if (footprint) {
                stats.triangles += footprint.triangles
                if (hit) {
                    stats.cacheHits++
                } else {
                    stats.cacheMisses++
                }
                if (footprint.usedSupercover) {
                    usedFallback = true
                }
                const e = worldMatrix.elements
                fillPolygonEvenOdd(globalGrid, footprint.loops, e[12], e[14])
                return
            }
        }

        stats.cacheMisses++
        const { triCount, usedSupercover } = rasterizeGeometryTrianglesIntoGrid(
            globalGrid,
            pos,
            index,
            start,
            triLimit,
            worldMatrix
        )
        stats.triangles += triCount
        if (usedSupercover) {
            usedFallback = true
        }
    }

    const walkScene = (node: Object3D): void => {
        if (isIgnoredFramingObject(node)) {
            return
        }
        if (node instanceof InstancedMesh && node.geometry && node.count > 0) {
            if (!isMaterialCompletelyHidden(node.material)) {
                for (let i = 0; i < node.count; i++) {
                    node.getMatrixAt(i, scratchInstMat)
                    scratchWorldMat.multiplyMatrices(node.matrixWorld, scratchInstMat)
                    processMeshGeometry(node.geometry, scratchWorldMat)
                }
            }
        } else if (node instanceof Mesh && node.geometry) {
            if (!isMaterialCompletelyHidden(node.material)) {
                processMeshGeometry(node.geometry, node.matrixWorld)
            }
        } else if (node instanceof Points && node.geometry) {
            if (!isMaterialCompletelyHidden(node.material)) {
                pointNodes.push(node)
            }
        } else if (node instanceof Line && !isConditionalLineSegments(node) && node.geometry) {
            if (!isMaterialCompletelyHidden(node.material)) {
                lineNodes.push(node)
            }
        }
        for (const child of node.children) {
            walkScene(child)
        }
    }

    walkScene(root)

    // Wireframe / Point-cloud fallback only when the scene contains zero triangles.
    if (stats.triangles === 0) {
        if (lineNodes.length > 0 || pointNodes.length > 0) {
            usedFallback = true
        }
        for (const line of lineNodes) {
            rasterizeLineNode(globalGrid, line)
        }
        for (const pts of pointNodes) {
            rasterizePointsNode(globalGrid, pts)
        }
    }

    let filledPixels = 0
    for (let i = 0; i < globalGrid.mask.length; i++) {
        if (globalGrid.mask[i] === 1) {
            filledPixels++
        }
    }
    stats.pixels = filledPixels

    if (filledPixels === 0) {
        return {
            loops: [],
            segments: [],
            pixelSize,
            cols,
            rows,
            stats
        }
    }

    const rawLoops = traceMaskLoops(globalGrid)
    const allowSmallOuter = stats.triangles === 0 || usedFallback
    const loops = simplifyLoopsForExport(rawLoops, pixelSize, simplifyTolerancePx, allowSmallOuter)

    const segments: ProjectedEdgeSegment[] = []
    for (const loop of loops) {
        const count = loop.points.length >> 1
        for (let i = 0; i < count; i++) {
            const j = (i + 1) % count
            segments.push({
                x1: loop.points[i * 2],
                z1: loop.points[i * 2 + 1],
                x2: loop.points[j * 2],
                z2: loop.points[j * 2 + 1]
            })
        }
    }

    return {
        loops,
        segments,
        pixelSize,
        cols,
        rows,
        stats
    }
}
