import {
    Box3,
    BufferAttribute,
    BufferGeometry,
    Color,
    DoubleSide,
    Group,
    InstancedMesh,
    InterleavedBufferAttribute,
    Line,
    LineBasicMaterial,
    LineLoop,
    LineSegments,
    Material,
    Matrix4,
    Mesh,
    MeshBasicMaterial,
    Object3D,
    Points,
    ShapeUtils,
    Vector2,
    Vector3
} from 'three'

import { isConditionalLineSegments, isEditableModelObject } from 'productboard-ldraw'

import {
    computeModelContentBox,
    DARK_EDITOR_GRID_OPACITY,
    DYNAMIC_GRID_GROUP_NAME,
    EDITOR_GRID_OPACITY,
    EDITOR_GRID_Y_OFFSET,
    isDynamicGridObject,
    isFiniteBox,
    isIgnoredFramingObject
} from './modelFraming'
import { computeProjectedOutline, ProjectedOutline } from './modelProjection'
import { isVariantCollageGroup } from './variantCollageLayout'
import { getInitialResolvedTheme, ResolvedTheme } from '../contexts/Theme'

export { DYNAMIC_GRID_GROUP_NAME, isDynamicGridObject }

export const DYNAMIC_GRID_PADDING_CELLS = 2
export const DEFAULT_LDRAW_CELL_SIZE = 20
export const DEFAULT_EMPTY_HALF_CELLS = 6
export const MAX_DYNAMIC_GRID_CELLS_PER_AXIS = 192

export const DYNAMIC_GRID_BBOX_CELLS_NAME = 'dynamic_grid_bbox_cells'
export const DYNAMIC_GRID_FOOTPRINT_INTERIOR_NAME = 'dynamic_grid_footprint_interior_cells'
export const DYNAMIC_GRID_FOOTPRINT_CONTOUR_NAME = 'dynamic_grid_footprint_contour_cells'
export const DYNAMIC_GRID_LINES_NAME = 'dynamic_grid_lines'
export const DYNAMIC_GRID_BBOX_OUTLINE_NAME = 'dynamic_grid_bbox_outline'
export const DYNAMIC_GRID_CONTOUR_OUTLINE_NAME = 'dynamic_grid_contour_outline'
export const DYNAMIC_GRID_PROJECTION_FILL_NAME = 'dynamic_grid_projection_fill'
export const PROJECTION_FILL_ENABLED = false

export const CELL_EMPTY = 0
export const CELL_BBOX = 1
export const CELL_FOOTPRINT_INTERIOR = 2
export const CELL_FOOTPRINT_CONTOUR = 3

const GRID_LINE_COLOR = 0x334155
const GRID_ORIGIN_LINE_COLOR = 0x0f172a
const BBOX_CELL_COLOR = 0x64748b
const BBOX_OUTLINE_COLOR = 0x475569
const FOOTPRINT_INTERIOR_COLOR = 0x3b82f6
const FOOTPRINT_CONTOUR_COLOR = 0x2563eb
const CONTOUR_OUTLINE_COLOR = 0x1d4ed8

export interface DynamicGridPalette {
    gridLine: number
    gridOriginLine: number
    bboxCell: number
    bboxOutline: number
    footprintInterior: number
    footprintContour: number
    contourOutline: number
}

const LIGHT_DYNAMIC_GRID_PALETTE: DynamicGridPalette = {
    gridLine: GRID_LINE_COLOR,
    gridOriginLine: GRID_ORIGIN_LINE_COLOR,
    bboxCell: BBOX_CELL_COLOR,
    bboxOutline: BBOX_OUTLINE_COLOR,
    footprintInterior: FOOTPRINT_INTERIOR_COLOR,
    footprintContour: FOOTPRINT_CONTOUR_COLOR,
    contourOutline: CONTOUR_OUTLINE_COLOR
}

const DARK_DYNAMIC_GRID_PALETTE: DynamicGridPalette = {
    gridLine: 0x1e293b,
    gridOriginLine: 0x64748b,
    bboxCell: 0x243247,
    bboxOutline: 0x243247,
    footprintInterior: 0x2563eb,
    footprintContour: 0x1d4ed8,
    contourOutline: 0x1e40af
}

export function getDynamicGridPalette(theme: ResolvedTheme = getInitialResolvedTheme()): DynamicGridPalette {
    return theme === 'dark' ? DARK_DYNAMIC_GRID_PALETTE : LIGHT_DYNAMIC_GRID_PALETTE
}

const BBOX_OUTLINE_OPACITY = 0.72
const CONTOUR_OUTLINE_OPACITY = 0.95
const PROJECTION_FILL_OPACITY = 0.10

const DARK_BBOX_OUTLINE_OPACITY = 0.22
const DARK_CONTOUR_OUTLINE_OPACITY = 0.36
const DARK_PROJECTION_FILL_OPACITY = 0.08

export interface DynamicGridOpacities {
    gridLine: number
    bboxOutline: number
    contourOutline: number
    projectionFill: number
}

const LIGHT_DYNAMIC_GRID_OPACITIES: DynamicGridOpacities = {
    gridLine: EDITOR_GRID_OPACITY,
    bboxOutline: BBOX_OUTLINE_OPACITY,
    contourOutline: CONTOUR_OUTLINE_OPACITY,
    projectionFill: PROJECTION_FILL_OPACITY
}

const DARK_DYNAMIC_GRID_OPACITIES: DynamicGridOpacities = {
    gridLine: DARK_EDITOR_GRID_OPACITY,
    bboxOutline: DARK_BBOX_OUTLINE_OPACITY,
    contourOutline: DARK_CONTOUR_OUTLINE_OPACITY,
    projectionFill: DARK_PROJECTION_FILL_OPACITY
}

export function getDynamicGridOpacities(theme: ResolvedTheme = getInitialResolvedTheme()): DynamicGridOpacities {
    return theme === 'dark' ? DARK_DYNAMIC_GRID_OPACITIES : LIGHT_DYNAMIC_GRID_OPACITIES
}

const SNAP_EPS = 1e-5
const SAT_INSET_RATIO = 1e-4

const NOOP_RAYCAST = (): void => {
    // Dynamic grid overlay must never intercept scene raycasts.
}

export interface DynamicGridCellCoord {
    cellX: number
    cellZ: number
    minX: number
    maxX: number
    minZ: number
    maxZ: number
}

export interface DynamicGridEdgeSegment {
    x1: number
    z1: number
    x2: number
    z2: number
}

export interface DynamicGridOptions {
    cellSize?: number
    paddingCells?: number
    gridWorldY?: number
    isLDraw?: boolean
    maxCellsPerAxis?: number
    projection?: boolean
}

export interface DynamicGridSpec {
    isEmpty: boolean
    isLDraw: boolean
    cellSize: number
    paddingCells: number
    worldY: number
    yOffset: number
    contentBox: Box3
    snapMinCellX: number
    snapMaxCellX: number
    snapMinCellZ: number
    snapMaxCellZ: number
    snapMinX: number
    snapMaxX: number
    snapMinZ: number
    snapMaxZ: number
    gridMinCellX: number
    gridMaxCellX: number
    gridMinCellZ: number
    gridMaxCellZ: number
    gridMinX: number
    gridMaxX: number
    gridMinZ: number
    gridMaxZ: number
    cols: number
    rows: number
    cellStates: Uint8Array
    bboxCells: DynamicGridCellCoord[]
    bboxOnlyCells: DynamicGridCellCoord[]
    footprintCells: DynamicGridCellCoord[]
    footprintInteriorCells: DynamicGridCellCoord[]
    footprintContourCells: DynamicGridCellCoord[]
    contourEdges: DynamicGridEdgeSegment[]
    cellContourEdges: DynamicGridEdgeSegment[]
    projection: ProjectedOutline | null
}

function normalizePositiveFinite(value: number | undefined): number | undefined {
    if (typeof value === 'number' && Number.isFinite(value) && value > 1e-9) {
        return value
    }
    return undefined
}

export function computeScaleInvariantYOffset(cellSize: number): number {
    const safeCell = normalizePositiveFinite(cellSize) ?? DEFAULT_LDRAW_CELL_SIZE
    return Math.min(EDITOR_GRID_Y_OFFSET, safeCell * 0.004)
}

export function chooseNiceStep125(rawStep: number): number {
    const safe = normalizePositiveFinite(rawStep) ?? 1
    const exp = Math.floor(Math.log10(safe))
    const base = Math.pow(10, exp)
    const mantissa = safe / base
    let niceMantissa = 1
    if (mantissa <= 1.5) {
        niceMantissa = 1
    } else if (mantissa <= 3.5) {
        niceMantissa = 2
    } else if (mantissa <= 7.5) {
        niceMantissa = 5
    } else {
        niceMantissa = 10
    }
    return niceMantissa * base
}

function stepUpCellSize(current: number, baseUnit: number): number {
    const ratio = Math.max(1, current / baseUnit)
    const exp = Math.floor(Math.log10(ratio) + 1e-9)
    const pow = Math.pow(10, exp)
    const norm = ratio / pow
    let nextNorm: number
    if (norm < 1.9) {
        nextNorm = 2
    } else if (norm < 4.9) {
        nextNorm = 5
    } else {
        nextNorm = 10
    }
    return baseUnit * nextNorm * pow
}

function isLDrawSceneRoot(root: Object3D | null | undefined): boolean {
    if (!root) {
        return false
    }
    if (isVariantCollageGroup(root)) {
        return true
    }
    if (Math.abs(Math.abs(root.rotation.x) - Math.PI) < 1e-3) {
        return true
    }
    let found = false
    root.traverse(node => {
        if (found || isDynamicGridObject(node) || isIgnoredFramingObject(node)) {
            return
        }
        if (isEditableModelObject(node)) {
            found = true
        }
    })
    return found
}

function ceilSnappedSpanCells(minVal: number, maxVal: number, cellSize: number): number {
    const snapMin = Math.floor(minVal / cellSize + SNAP_EPS)
    const snapMax = Math.ceil(maxVal / cellSize - SNAP_EPS)
    return Math.max(0, snapMax - snapMin)
}

function makeCellCoord(cellX: number, cellZ: number, cellSize: number): DynamicGridCellCoord {
    return {
        cellX,
        cellZ,
        minX: cellX * cellSize,
        maxX: (cellX + 1) * cellSize,
        minZ: cellZ * cellSize,
        maxZ: (cellZ + 1) * cellSize
    }
}

interface RasterContext {
    cellSize: number
    gridMinCellX: number
    gridMinCellZ: number
    cols: number
    rows: number
    snapMinCellX: number
    snapMaxCellX: number
    snapMinCellZ: number
    snapMaxCellZ: number
    occupied: Uint8Array
}

function clampCellX(ctx: RasterContext, cellX: number): number {
    if (ctx.snapMaxCellX > ctx.snapMinCellX) {
        return Math.max(ctx.snapMinCellX, Math.min(ctx.snapMaxCellX - 1, cellX))
    }
    return Math.max(ctx.gridMinCellX, Math.min(ctx.gridMinCellX + ctx.cols - 1, cellX))
}

function clampCellZ(ctx: RasterContext, cellZ: number): number {
    if (ctx.snapMaxCellZ > ctx.snapMinCellZ) {
        return Math.max(ctx.snapMinCellZ, Math.min(ctx.snapMaxCellZ - 1, cellZ))
    }
    return Math.max(ctx.gridMinCellZ, Math.min(ctx.gridMinCellZ + ctx.rows - 1, cellZ))
}

function markCell(ctx: RasterContext, cellX: number, cellZ: number): void {
    const cx = clampCellX(ctx, cellX)
    const cz = clampCellZ(ctx, cellZ)
    const gx = cx - ctx.gridMinCellX
    const gz = cz - ctx.gridMinCellZ
    if (gx >= 0 && gx < ctx.cols && gz >= 0 && gz < ctx.rows) {
        ctx.occupied[gz * ctx.cols + gx] = 1
    }
}

function isRangeFullyOccupied(ctx: RasterContext, minCX: number, maxCX: number, minCZ: number, maxCZ: number): boolean {
    const c0 = clampCellX(ctx, minCX)
    const c1 = clampCellX(ctx, maxCX)
    const r0 = clampCellZ(ctx, minCZ)
    const r1 = clampCellZ(ctx, maxCZ)
    for (let cz = r0; cz <= r1; cz++) {
        const rowOffset = (cz - ctx.gridMinCellZ) * ctx.cols
        for (let cx = c0; cx <= c1; cx++) {
            if (ctx.occupied[rowOffset + (cx - ctx.gridMinCellX)] === 0) {
                return false
            }
        }
    }
    return true
}

function triangleIntersectsInsetCell(
    ax: number,
    az: number,
    bx: number,
    bz: number,
    cx: number,
    cz: number,
    area2: number,
    cellX: number,
    cellZ: number,
    cellSize: number,
    inset: number
): boolean {
    const bx0 = cellX * cellSize + inset
    const bx1 = (cellX + 1) * cellSize - inset
    const bz0 = cellZ * cellSize + inset
    const bz1 = (cellZ + 1) * cellSize - inset

    const triMinX = Math.min(ax, bx, cx)
    const triMaxX = Math.max(ax, bx, cx)
    const triMinZ = Math.min(az, bz, cz)
    const triMaxZ = Math.max(az, bz, cz)

    if (triMaxX <= bx0 || triMinX >= bx1 || triMaxZ <= bz0 || triMinZ >= bz1) {
        return false
    }

    // Ensure CCW winding in (x, z) so outward normals point outside the triangle.
    const sign = area2 >= 0 ? 1 : -1
    const edgeEps = cellSize * cellSize * 1e-10

    const edges: Array<[number, number, number, number]> = [
        [ax, az, bx, bz],
        [bx, bz, cx, cz],
        [cx, cz, ax, az]
    ]

    for (const [ux, uz, vx, vz] of edges) {
        const nx = (vz - uz) * sign
        const nz = -(vx - ux) * sign
        const qx = nx >= 0 ? bx0 : bx1
        const qz = nz >= 0 ? bz0 : bz1
        const dist = nx * (qx - ux) + nz * (qz - uz)
        if (dist >= -edgeEps) {
            return false
        }
    }

    return true
}

function rasterizeTriangleXZ(
    ctx: RasterContext,
    ax: number,
    az: number,
    bx: number,
    bz: number,
    cx: number,
    cz: number,
    inset: number,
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

    const triMinX = Math.min(ax, bx, cx)
    const triMaxX = Math.max(ax, bx, cx)
    const triMinZ = Math.min(az, bz, cz)
    const triMaxZ = Math.max(az, bz, cz)

    const cMinX = clampCellX(ctx, Math.floor(triMinX / ctx.cellSize + SNAP_EPS))
    const cMaxX = clampCellX(ctx, Math.ceil(triMaxX / ctx.cellSize - SNAP_EPS) - 1)
    const cMinZ = clampCellZ(ctx, Math.floor(triMinZ / ctx.cellSize + SNAP_EPS))
    const cMaxZ = clampCellZ(ctx, Math.ceil(triMaxZ / ctx.cellSize - SNAP_EPS) - 1)

    if (cMinX === cMaxX && cMinZ === cMaxZ) {
        markCell(ctx, cMinX, cMinZ)
        return true
    }

    let markedAny = false
    for (let cellZ = cMinZ; cellZ <= cMaxZ; cellZ++) {
        const rowOffset = (cellZ - ctx.gridMinCellZ) * ctx.cols
        for (let cellX = cMinX; cellX <= cMaxX; cellX++) {
            const idx = rowOffset + (cellX - ctx.gridMinCellX)
            if (ctx.occupied[idx] === 1) {
                markedAny = true
                continue
            }
            if (triangleIntersectsInsetCell(ax, az, bx, bz, cx, cz, area2, cellX, cellZ, ctx.cellSize, inset)) {
                ctx.occupied[idx] = 1
                markedAny = true
            }
        }
    }
    return markedAny
}

function rasterizeSegmentXZ(
    ctx: RasterContext,
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    nudgeCenterX: number | undefined,
    nudgeCenterZ: number | undefined,
    nudgeAmount: number
): void {
    if (!Number.isFinite(x0) || !Number.isFinite(z0) || !Number.isFinite(x1) || !Number.isFinite(z1)) {
        return
    }

    let sx0 = x0
    let sz0 = z0
    let sx1 = x1
    let sz1 = z1

    if (nudgeCenterX !== undefined) {
        sx0 += Math.sign(nudgeCenterX - sx0) * Math.min(nudgeAmount, Math.abs(nudgeCenterX - sx0) * 0.5)
        sx1 += Math.sign(nudgeCenterX - sx1) * Math.min(nudgeAmount, Math.abs(nudgeCenterX - sx1) * 0.5)
    }
    if (nudgeCenterZ !== undefined) {
        sz0 += Math.sign(nudgeCenterZ - sz0) * Math.min(nudgeAmount, Math.abs(nudgeCenterZ - sz0) * 0.5)
        sz1 += Math.sign(nudgeCenterZ - sz1) * Math.min(nudgeAmount, Math.abs(nudgeCenterZ - sz1) * 0.5)
    }

    const dx = sx1 - sx0
    const dz = sz1 - sz0
    const maxAxisDist = Math.max(Math.abs(dx), Math.abs(dz))
    const steps = Math.max(1, Math.min(4096, Math.ceil((maxAxisDist / ctx.cellSize) * 4)))
    for (let i = 0; i <= steps; i++) {
        const t = i / steps
        const px = sx0 + dx * t
        const pz = sz0 + dz * t
        markCell(ctx, Math.floor(px / ctx.cellSize), Math.floor(pz / ctx.cellSize))
    }
}

function computeTransformedBoundsXZ(
    localBox: Box3,
    worldMatrix: Matrix4,
    outVec: Vector3
): { minX: number; maxX: number; minZ: number; maxZ: number } {
    const xs = [localBox.min.x, localBox.max.x]
    const ys = [localBox.min.y, localBox.max.y]
    const zs = [localBox.min.z, localBox.max.z]
    let minX = Infinity
    let maxX = -Infinity
    let minZ = Infinity
    let maxZ = -Infinity
    for (const x of xs) {
        for (const y of ys) {
            for (const z of zs) {
                outVec.set(x, y, z).applyMatrix4(worldMatrix)
                if (outVec.x < minX) minX = outVec.x
                if (outVec.x > maxX) maxX = outVec.x
                if (outVec.z < minZ) minZ = outVec.z
                if (outVec.z > maxZ) maxZ = outVec.z
            }
        }
    }
    return { minX, maxX, minZ, maxZ }
}

function asPositionAttribute(geometry: BufferGeometry): BufferAttribute | InterleavedBufferAttribute | null {
    const pos = geometry?.getAttribute('position')
    if (pos instanceof BufferAttribute || pos instanceof InterleavedBufferAttribute) {
        return pos
    }
    return null
}

function rasterizeGeometryTriangles(
    ctx: RasterContext,
    geometry: BufferGeometry,
    worldMatrix: Matrix4,
    scratch: { a: Vector3; b: Vector3; c: Vector3 }
): void {
    const pos = asPositionAttribute(geometry)
    if (!pos || pos.count < 3) {
        return
    }
    if (geometry.boundingBox === null) {
        geometry.computeBoundingBox()
    }
    const inset = ctx.cellSize * SAT_INSET_RATIO
    const areaEps = ctx.cellSize * ctx.cellSize * 1e-8

    let objBoundsXZ: { minX: number; maxX: number; minZ: number; maxZ: number } | undefined
    if (isFiniteBox(geometry.boundingBox)) {
        objBoundsXZ = computeTransformedBoundsXZ(geometry.boundingBox, worldMatrix, scratch.a)
        const minCX = clampCellX(ctx, Math.floor(objBoundsXZ.minX / ctx.cellSize + SNAP_EPS))
        const maxCX = clampCellX(ctx, Math.ceil(objBoundsXZ.maxX / ctx.cellSize - SNAP_EPS) - 1)
        const minCZ = clampCellZ(ctx, Math.floor(objBoundsXZ.minZ / ctx.cellSize + SNAP_EPS))
        const maxCZ = clampCellZ(ctx, Math.ceil(objBoundsXZ.maxZ / ctx.cellSize - SNAP_EPS) - 1)
        if (minCX === maxCX && minCZ === maxCZ) {
            markCell(ctx, minCX, minCZ)
            return
        }
        if (isRangeFullyOccupied(ctx, minCX, maxCX, minCZ, maxCZ)) {
            return
        }
    }

    const index = geometry.index
    const totalCount = index ? index.count : pos.count
    const start = Math.max(0, geometry.drawRange?.start ?? 0)
    const rawCount = geometry.drawRange?.count ?? Infinity
    const end = Math.min(totalCount, Number.isFinite(rawCount) ? start + rawCount : totalCount)
    const triLimit = end - ((end - start) % 3)

    let markedByArea = false
    for (let i = start; i + 2 < triLimit; i += 3) {
        const i0 = index ? index.getX(i) : i
        const i1 = index ? index.getX(i + 1) : i + 1
        const i2 = index ? index.getX(i + 2) : i + 2
        if (i0 >= pos.count || i1 >= pos.count || i2 >= pos.count) {
            continue
        }
        scratch.a.fromBufferAttribute(pos, i0).applyMatrix4(worldMatrix)
        scratch.b.fromBufferAttribute(pos, i1).applyMatrix4(worldMatrix)
        scratch.c.fromBufferAttribute(pos, i2).applyMatrix4(worldMatrix)
        if (
            rasterizeTriangleXZ(
                ctx,
                scratch.a.x,
                scratch.a.z,
                scratch.b.x,
                scratch.b.z,
                scratch.c.x,
                scratch.c.z,
                inset,
                areaEps
            )
        ) {
            markedByArea = true
        }
    }

    // Fallback for infinitely thin vertical planar meshes whose triangles project to zero XZ area.
    if (!markedByArea) {
        const nudge = ctx.cellSize * SAT_INSET_RATIO
        const cx = objBoundsXZ && (objBoundsXZ.maxX - objBoundsXZ.minX > nudge * 2)
            ? (objBoundsXZ.minX + objBoundsXZ.maxX) * 0.5
            : undefined
        const cz = objBoundsXZ && (objBoundsXZ.maxZ - objBoundsXZ.minZ > nudge * 2)
            ? (objBoundsXZ.minZ + objBoundsXZ.maxZ) * 0.5
            : undefined

        for (let i = start; i + 2 < triLimit; i += 3) {
            const i0 = index ? index.getX(i) : i
            const i1 = index ? index.getX(i + 1) : i + 1
            const i2 = index ? index.getX(i + 2) : i + 2
            if (i0 >= pos.count || i1 >= pos.count || i2 >= pos.count) {
                continue
            }
            scratch.a.fromBufferAttribute(pos, i0).applyMatrix4(worldMatrix)
            scratch.b.fromBufferAttribute(pos, i1).applyMatrix4(worldMatrix)
            scratch.c.fromBufferAttribute(pos, i2).applyMatrix4(worldMatrix)
            rasterizeSegmentXZ(ctx, scratch.a.x, scratch.a.z, scratch.b.x, scratch.b.z, cx, cz, nudge)
            rasterizeSegmentXZ(ctx, scratch.b.x, scratch.b.z, scratch.c.x, scratch.c.z, cx, cz, nudge)
            rasterizeSegmentXZ(ctx, scratch.c.x, scratch.c.z, scratch.a.x, scratch.a.z, cx, cz, nudge)
        }
    }
}

function rasterizeLineObject(
    ctx: RasterContext,
    node: Line,
    scratch: { a: Vector3; b: Vector3 }
): void {
    const geometry = node.geometry
    const pos = asPositionAttribute(geometry)
    if (!geometry || !pos || pos.count < 2) {
        return
    }
    if (geometry.boundingBox === null) {
        geometry.computeBoundingBox()
    }
    const nudge = ctx.cellSize * SAT_INSET_RATIO
    let nudgeCX: number | undefined
    let nudgeCZ: number | undefined
    if (isFiniteBox(geometry.boundingBox)) {
        const boundsXZ = computeTransformedBoundsXZ(geometry.boundingBox, node.matrixWorld, scratch.a)
        const minCX = clampCellX(ctx, Math.floor(boundsXZ.minX / ctx.cellSize + SNAP_EPS))
        const maxCX = clampCellX(ctx, Math.ceil(boundsXZ.maxX / ctx.cellSize - SNAP_EPS) - 1)
        const minCZ = clampCellZ(ctx, Math.floor(boundsXZ.minZ / ctx.cellSize + SNAP_EPS))
        const maxCZ = clampCellZ(ctx, Math.ceil(boundsXZ.maxZ / ctx.cellSize - SNAP_EPS) - 1)
        if (isRangeFullyOccupied(ctx, minCX, maxCX, minCZ, maxCZ)) {
            return
        }
        if (boundsXZ.maxX - boundsXZ.minX > nudge * 2) {
            nudgeCX = (boundsXZ.minX + boundsXZ.maxX) * 0.5
        }
        if (boundsXZ.maxZ - boundsXZ.minZ > nudge * 2) {
            nudgeCZ = (boundsXZ.minZ + boundsXZ.maxZ) * 0.5
        }
    }

    const index = geometry.index
    const totalCount = index ? index.count : pos.count
    const start = Math.max(0, geometry.drawRange?.start ?? 0)
    const rawCount = geometry.drawRange?.count ?? Infinity
    const end = Math.min(totalCount, Number.isFinite(rawCount) ? start + rawCount : totalCount)
    const getIdx = (k: number): number => (index ? index.getX(k) : k)

    if (node instanceof LineSegments) {
        for (let i = start; i + 1 < end; i += 2) {
            const i0 = getIdx(i)
            const i1 = getIdx(i + 1)
            if (i0 >= pos.count || i1 >= pos.count) continue
            scratch.a.fromBufferAttribute(pos, i0).applyMatrix4(node.matrixWorld)
            scratch.b.fromBufferAttribute(pos, i1).applyMatrix4(node.matrixWorld)
            rasterizeSegmentXZ(ctx, scratch.a.x, scratch.a.z, scratch.b.x, scratch.b.z, nudgeCX, nudgeCZ, nudge)
        }
        return
    }

    for (let i = start; i + 1 < end; i++) {
        const i0 = getIdx(i)
        const i1 = getIdx(i + 1)
        if (i0 >= pos.count || i1 >= pos.count) continue
        scratch.a.fromBufferAttribute(pos, i0).applyMatrix4(node.matrixWorld)
        scratch.b.fromBufferAttribute(pos, i1).applyMatrix4(node.matrixWorld)
        rasterizeSegmentXZ(ctx, scratch.a.x, scratch.a.z, scratch.b.x, scratch.b.z, nudgeCX, nudgeCZ, nudge)
    }
    if (node instanceof LineLoop && end - start >= 2) {
        const iLast = getIdx(end - 1)
        const iFirst = getIdx(start)
        if (iLast < pos.count && iFirst < pos.count) {
            scratch.a.fromBufferAttribute(pos, iLast).applyMatrix4(node.matrixWorld)
            scratch.b.fromBufferAttribute(pos, iFirst).applyMatrix4(node.matrixWorld)
            rasterizeSegmentXZ(ctx, scratch.a.x, scratch.a.z, scratch.b.x, scratch.b.z, nudgeCX, nudgeCZ, nudge)
        }
    }
}

function rasterizePointsObject(ctx: RasterContext, node: Points, scratchVec: Vector3): void {
    const geometry = node.geometry
    const pos = asPositionAttribute(geometry)
    if (!geometry || !pos || pos.count === 0) {
        return
    }
    if (geometry.boundingBox === null) {
        geometry.computeBoundingBox()
    }
    const nudge = ctx.cellSize * SAT_INSET_RATIO
    let nudgeCX: number | undefined
    let nudgeCZ: number | undefined
    if (isFiniteBox(geometry.boundingBox)) {
        const boundsXZ = computeTransformedBoundsXZ(geometry.boundingBox, node.matrixWorld, scratchVec)
        if (boundsXZ.maxX - boundsXZ.minX > nudge * 2) {
            nudgeCX = (boundsXZ.minX + boundsXZ.maxX) * 0.5
        }
        if (boundsXZ.maxZ - boundsXZ.minZ > nudge * 2) {
            nudgeCZ = (boundsXZ.minZ + boundsXZ.maxZ) * 0.5
        }
    }
    const start = Math.max(0, geometry.drawRange?.start ?? 0)
    const rawCount = geometry.drawRange?.count ?? Infinity
    const end = Math.min(pos.count, Number.isFinite(rawCount) ? start + rawCount : pos.count)
    for (let i = start; i < end; i++) {
        scratchVec.fromBufferAttribute(pos, i).applyMatrix4(node.matrixWorld)
        if (!Number.isFinite(scratchVec.x) || !Number.isFinite(scratchVec.z)) {
            continue
        }
        let px = scratchVec.x
        let pz = scratchVec.z
        if (nudgeCX !== undefined) {
            px += Math.sign(nudgeCX - px) * Math.min(nudge, Math.abs(nudgeCX - px) * 0.5)
        }
        if (nudgeCZ !== undefined) {
            pz += Math.sign(nudgeCZ - pz) * Math.min(nudge, Math.abs(nudgeCZ - pz) * 0.5)
        }
        markCell(ctx, Math.floor(px / ctx.cellSize), Math.floor(pz / ctx.cellSize))
    }
}

function rasterizeSceneObject(
    ctx: RasterContext,
    root: Object3D,
    scratch: { a: Vector3; b: Vector3; c: Vector3; instMat: Matrix4; worldMat: Matrix4 }
): void {
    const lineNodes: Line[] = []
    const pointNodes: Points[] = []

    const walkMeshes = (node: Object3D): void => {
        if (isIgnoredFramingObject(node)) {
            return
        }
        if (node instanceof InstancedMesh && node.geometry && node.count > 0) {
            for (let i = 0; i < node.count; i++) {
                node.getMatrixAt(i, scratch.instMat)
                scratch.worldMat.multiplyMatrices(node.matrixWorld, scratch.instMat)
                rasterizeGeometryTriangles(ctx, node.geometry, scratch.worldMat, scratch)
            }
        } else if (node instanceof Mesh && node.geometry) {
            rasterizeGeometryTriangles(ctx, node.geometry, node.matrixWorld, scratch)
        } else if (node instanceof Points && node.geometry) {
            pointNodes.push(node)
        } else if (node instanceof Line && !isConditionalLineSegments(node) && node.geometry) {
            lineNodes.push(node)
        }
        for (const child of node.children) {
            walkMeshes(child)
        }
    }

    // Rasterize Mesh/InstancedMesh geometry before lines/points so bounding-box short-circuits work cleanly.
    walkMeshes(root)

    for (const line of lineNodes) {
        rasterizeLineObject(ctx, line, scratch)
    }
    for (const pts of pointNodes) {
        rasterizePointsObject(ctx, pts, scratch.a)
    }
}

function buildContourEdges(
    occupied: Uint8Array,
    cols: number,
    rows: number,
    gridMinCellX: number,
    gridMinCellZ: number,
    cellSize: number
): DynamicGridEdgeSegment[] {
    const segments: DynamicGridEdgeSegment[] = []

    // Merge contiguous horizontal contour segments along each z-boundary row.
    for (let rz = 0; rz <= rows; rz++) {
        const zWorld = (gridMinCellZ + rz) * cellSize
        for (let topSide = 0; topSide < 2; topSide++) {
            let runStart = -1
            for (let gx = 0; gx <= cols; gx++) {
                let hasBoundary = false
                if (gx < cols) {
                    const upperOccupied = rz > 0 && occupied[(rz - 1) * cols + gx] === 1
                    const lowerOccupied = rz < rows && occupied[rz * cols + gx] === 1
                    hasBoundary = topSide === 0
                        ? lowerOccupied && !upperOccupied
                        : upperOccupied && !lowerOccupied
                }
                if (hasBoundary) {
                    if (runStart < 0) {
                        runStart = gx
                    }
                } else if (runStart >= 0) {
                    segments.push({
                        x1: (gridMinCellX + runStart) * cellSize,
                        z1: zWorld,
                        x2: (gridMinCellX + gx) * cellSize,
                        z2: zWorld
                    })
                    runStart = -1
                }
            }
        }
    }

    // Merge contiguous vertical contour segments along each x-boundary column.
    for (let cx = 0; cx <= cols; cx++) {
        const xWorld = (gridMinCellX + cx) * cellSize
        for (let leftSide = 0; leftSide < 2; leftSide++) {
            let runStart = -1
            for (let gz = 0; gz <= rows; gz++) {
                let hasBoundary = false
                if (gz < rows) {
                    const leftOccupied = cx > 0 && occupied[gz * cols + (cx - 1)] === 1
                    const rightOccupied = cx < cols && occupied[gz * cols + cx] === 1
                    hasBoundary = leftSide === 0
                        ? rightOccupied && !leftOccupied
                        : leftOccupied && !rightOccupied
                }
                if (hasBoundary) {
                    if (runStart < 0) {
                        runStart = gz
                    }
                } else if (runStart >= 0) {
                    segments.push({
                        x1: xWorld,
                        z1: (gridMinCellZ + runStart) * cellSize,
                        x2: xWorld,
                        z2: (gridMinCellZ + gz) * cellSize
                    })
                    runStart = -1
                }
            }
        }
    }

    return segments
}

/**
 * Computes world-aligned dynamic grid bounds (+2 cell padding per side), cell classifications,
 * and the sub-cell 2D contour projection (`spec.projection`) when enabled.
 */
export function computeDynamicGridSpec(
    root: Object3D | null | undefined,
    options?: DynamicGridOptions
): DynamicGridSpec {
    const paddingCells = Math.max(0, Math.floor(options?.paddingCells ?? DYNAMIC_GRID_PADDING_CELLS))
    const maxCellsPerAxis = Math.max(8, Math.floor(options?.maxCellsPerAxis ?? MAX_DYNAMIC_GRID_CELLS_PER_AXIS))
    const isLDraw = options?.isLDraw ?? isLDrawSceneRoot(root)
    const contentBox = computeModelContentBox(root)

    const optWorldY = options?.gridWorldY
    if (!root || !isFiniteBox(contentBox)) {
        const cellSize = normalizePositiveFinite(options?.cellSize) ?? DEFAULT_LDRAW_CELL_SIZE
        const worldY = typeof optWorldY === 'number' && Number.isFinite(optWorldY)
            ? optWorldY
            : 0
        const yOffset = computeScaleInvariantYOffset(cellSize)
        const halfCells = paddingCells === DYNAMIC_GRID_PADDING_CELLS
            ? DEFAULT_EMPTY_HALF_CELLS
            : Math.max(2, 4 + paddingCells)
        const gridMinCellX = -halfCells
        const gridMaxCellX = halfCells
        const gridMinCellZ = -halfCells
        const gridMaxCellZ = halfCells
        const cols = gridMaxCellX - gridMinCellX
        const rows = gridMaxCellZ - gridMinCellZ
        return {
            isEmpty: true,
            isLDraw,
            cellSize,
            paddingCells,
            worldY,
            yOffset,
            contentBox: new Box3(),
            snapMinCellX: 0,
            snapMaxCellX: 0,
            snapMinCellZ: 0,
            snapMaxCellZ: 0,
            snapMinX: 0,
            snapMaxX: 0,
            snapMinZ: 0,
            snapMaxZ: 0,
            gridMinCellX,
            gridMaxCellX,
            gridMinCellZ,
            gridMaxCellZ,
            gridMinX: gridMinCellX * cellSize,
            gridMaxX: gridMaxCellX * cellSize,
            gridMinZ: gridMinCellZ * cellSize,
            gridMaxZ: gridMaxCellZ * cellSize,
            cols,
            rows,
            cellStates: new Uint8Array(cols * rows),
            bboxCells: [],
            bboxOnlyCells: [],
            footprintCells: [],
            footprintInteriorCells: [],
            footprintContourCells: [],
            contourEdges: [],
            cellContourEdges: [],
            projection: null
        }
    }

    const spanX = Math.max(0, contentBox.max.x - contentBox.min.x)
    const spanY = Math.max(0, contentBox.max.y - contentBox.min.y)
    const spanZ = Math.max(0, contentBox.max.z - contentBox.min.z)
    const maxSpanXZ = Math.max(spanX, spanZ)

    let cellSize = normalizePositiveFinite(options?.cellSize)
    if (cellSize === undefined) {
        if (isLDraw) {
            cellSize = DEFAULT_LDRAW_CELL_SIZE
        } else {
            const refSpan = maxSpanXZ > 1e-9 ? maxSpanXZ : (spanY > 1e-9 ? spanY : DEFAULT_LDRAW_CELL_SIZE)
            cellSize = chooseNiceStep125(refSpan / 12)
        }
    }

    const maxModelCells = Math.max(4, maxCellsPerAxis - paddingCells * 2)
    const baseUnit = isLDraw ? DEFAULT_LDRAW_CELL_SIZE : cellSize
    let guard = 0
    while (
        guard < 32 &&
        (
            ceilSnappedSpanCells(contentBox.min.x, contentBox.max.x, cellSize) > maxModelCells ||
            ceilSnappedSpanCells(contentBox.min.z, contentBox.max.z, cellSize) > maxModelCells
        )
    ) {
        cellSize = stepUpCellSize(cellSize, baseUnit)
        guard++
    }

    const worldY = typeof optWorldY === 'number' && Number.isFinite(optWorldY)
        ? optWorldY
        : contentBox.min.y
    const yOffset = computeScaleInvariantYOffset(cellSize)

    const snapMinCellX = Math.floor(contentBox.min.x / cellSize + SNAP_EPS)
    const snapMaxCellX = Math.ceil(contentBox.max.x / cellSize - SNAP_EPS)
    const snapMinCellZ = Math.floor(contentBox.min.z / cellSize + SNAP_EPS)
    const snapMaxCellZ = Math.ceil(contentBox.max.z / cellSize - SNAP_EPS)

    const gridMinCellX = snapMinCellX - paddingCells
    const gridMaxCellX = snapMaxCellX + paddingCells
    const gridMinCellZ = snapMinCellZ - paddingCells
    const gridMaxCellZ = snapMaxCellZ + paddingCells

    const cols = Math.max(1, gridMaxCellX - gridMinCellX)
    const rows = Math.max(1, gridMaxCellZ - gridMinCellZ)
    const occupied = new Uint8Array(cols * rows)

    const rasterCtx: RasterContext = {
        cellSize,
        gridMinCellX,
        gridMinCellZ,
        cols,
        rows,
        snapMinCellX,
        snapMaxCellX,
        snapMinCellZ,
        snapMaxCellZ,
        occupied
    }

    rasterizeSceneObject(rasterCtx, root, {
        a: new Vector3(),
        b: new Vector3(),
        c: new Vector3(),
        instMat: new Matrix4(),
        worldMat: new Matrix4()
    })

    const cellStates = new Uint8Array(cols * rows)
    const bboxCells: DynamicGridCellCoord[] = []
    const bboxOnlyCells: DynamicGridCellCoord[] = []
    const footprintCells: DynamicGridCellCoord[] = []
    const footprintInteriorCells: DynamicGridCellCoord[] = []
    const footprintContourCells: DynamicGridCellCoord[] = []

    for (let gz = 0; gz < rows; gz++) {
        const cellZ = gridMinCellZ + gz
        const inBBoxZ = cellZ >= snapMinCellZ && cellZ < snapMaxCellZ
        for (let gx = 0; gx < cols; gx++) {
            const cellX = gridMinCellX + gx
            const inBBoxX = cellX >= snapMinCellX && cellX < snapMaxCellX
            const idx = gz * cols + gx
            const isOccupied = occupied[idx] === 1
            const inBBox = inBBoxX && inBBoxZ

            if (isOccupied) {
                const coord = makeCellCoord(cellX, cellZ, cellSize)
                const leftEmpty = gx === 0 || occupied[idx - 1] === 0
                const rightEmpty = gx + 1 >= cols || occupied[idx + 1] === 0
                const topEmpty = gz === 0 || occupied[idx - cols] === 0
                const bottomEmpty = gz + 1 >= rows || occupied[idx + cols] === 0
                const isContour = leftEmpty || rightEmpty || topEmpty || bottomEmpty

                cellStates[idx] = isContour ? CELL_FOOTPRINT_CONTOUR : CELL_FOOTPRINT_INTERIOR
                if (inBBox) {
                    bboxCells.push(coord)
                }
                footprintCells.push(coord)
                if (isContour) {
                    footprintContourCells.push(coord)
                } else {
                    footprintInteriorCells.push(coord)
                }
            } else if (inBBox) {
                const coord = makeCellCoord(cellX, cellZ, cellSize)
                cellStates[idx] = CELL_BBOX
                bboxCells.push(coord)
                bboxOnlyCells.push(coord)
            }
        }
    }

    const cellContourEdges = buildContourEdges(occupied, cols, rows, gridMinCellX, gridMinCellZ, cellSize)
    const projection = options?.projection !== false
        ? computeProjectedOutline(root, { cellSize, contentBox })
        : null
    const contourEdges = projection ? projection.segments : cellContourEdges

    return {
        isEmpty: false,
        isLDraw,
        cellSize,
        paddingCells,
        worldY,
        yOffset,
        contentBox,
        snapMinCellX,
        snapMaxCellX,
        snapMinCellZ,
        snapMaxCellZ,
        snapMinX: snapMinCellX * cellSize,
        snapMaxX: snapMaxCellX * cellSize,
        snapMinZ: snapMinCellZ * cellSize,
        snapMaxZ: snapMaxCellZ * cellSize,
        gridMinCellX,
        gridMaxCellX,
        gridMinCellZ,
        gridMaxCellZ,
        gridMinX: gridMinCellX * cellSize,
        gridMaxX: gridMaxCellX * cellSize,
        gridMinZ: gridMinCellZ * cellSize,
        gridMaxZ: gridMaxCellZ * cellSize,
        cols,
        rows,
        cellStates,
        bboxCells,
        bboxOnlyCells,
        footprintCells,
        footprintInteriorCells,
        footprintContourCells,
        contourEdges,
        cellContourEdges,
        projection
    }
}

function tagDynamicGridNode<T extends Object3D>(node: T, name: string, renderOrder: number): T {
    node.name = name
    node.renderOrder = renderOrder
    node.userData['isDynamicGrid'] = true
    node.userData['isBackgroundGrid'] = true
    node.raycast = NOOP_RAYCAST
    return node
}

function buildProjectionFillMesh(
    projection: ProjectedOutline,
    y: number,
    colorHex: number,
    opacity = PROJECTION_FILL_OPACITY
): Mesh | null {
    const outerLoops = projection.loops.filter(loop => !loop.isHole)
    if (outerLoops.length === 0) {
        return null
    }
    const holeLoops = projection.loops.filter(loop => loop.isHole).map(loop => {
        const pts: Vector2[] = []
        for (let i = 0; i + 1 < loop.points.length; i += 2) {
            pts.push(new Vector2(loop.points[i], loop.points[i + 1]))
        }
        return pts
    })

    const positions: number[] = []
    const indices: number[] = []
    let vertexOffset = 0

    for (const outer of outerLoops) {
        const contour: Vector2[] = []
        for (let i = 0; i + 1 < outer.points.length; i += 2) {
            contour.push(new Vector2(outer.points[i], outer.points[i + 1]))
        }
        if (contour.length < 3) {
            continue
        }
        try {
            const faces = ShapeUtils.triangulateShape(contour, holeLoops)
            const combined = [...contour]
            for (const hole of holeLoops) {
                combined.push(...hole)
            }
            for (const v of combined) {
                positions.push(v.x, y, v.y)
            }
            for (const tri of faces) {
                if (tri.length === 3) {
                    indices.push(vertexOffset + tri[0], vertexOffset + tri[1], vertexOffset + tri[2])
                }
            }
            vertexOffset += combined.length
        } catch {
            // Skip projection fill if triangulation fails on degenerate loops.
        }
    }

    if (indices.length === 0) {
        return null
    }

    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
    geometry.setIndex(indices)
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()

    const material = new MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity,
        depthWrite: false,
        depthTest: true,
        side: DoubleSide
    })

    return tagDynamicGridNode(new Mesh(geometry, material), DYNAMIC_GRID_PROJECTION_FILL_NAME, -2)
}

function buildGridLines(
    spec: DynamicGridSpec,
    palette: DynamicGridPalette,
    opacity = EDITOR_GRID_OPACITY
): LineSegments {
    const xLineCount = spec.cols + 1
    const zLineCount = spec.rows + 1
    const totalLines = xLineCount + zLineCount
    const positions = new Float32Array(totalLines * 6)
    const colors = new Float32Array(totalLines * 6)

    const y = spec.worldY - spec.yOffset
    const regularColor = new Color(palette.gridLine)
    const originColor = new Color(palette.gridOriginLine)

    let offset = 0
    for (let cx = spec.gridMinCellX; cx <= spec.gridMaxCellX; cx++) {
        const x = cx * spec.cellSize
        const color = cx === 0 ? originColor : regularColor
        positions[offset] = x
        positions[offset + 1] = y
        positions[offset + 2] = spec.gridMinZ
        positions[offset + 3] = x
        positions[offset + 4] = y
        positions[offset + 5] = spec.gridMaxZ

        colors[offset] = color.r
        colors[offset + 1] = color.g
        colors[offset + 2] = color.b
        colors[offset + 3] = color.r
        colors[offset + 4] = color.g
        colors[offset + 5] = color.b
        offset += 6
    }

    for (let cz = spec.gridMinCellZ; cz <= spec.gridMaxCellZ; cz++) {
        const z = cz * spec.cellSize
        const color = cz === 0 ? originColor : regularColor
        positions[offset] = spec.gridMinX
        positions[offset + 1] = y
        positions[offset + 2] = z
        positions[offset + 3] = spec.gridMaxX
        positions[offset + 4] = y
        positions[offset + 5] = z

        colors[offset] = color.r
        colors[offset + 1] = color.g
        colors[offset + 2] = color.b
        colors[offset + 3] = color.r
        colors[offset + 4] = color.g
        colors[offset + 5] = color.b
        offset += 6
    }

    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(positions, 3))
    geometry.setAttribute('color', new BufferAttribute(colors, 3))
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()

    const material = new LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity,
        depthWrite: false,
        depthTest: true
    })

    return tagDynamicGridNode(new LineSegments(geometry, material), DYNAMIC_GRID_LINES_NAME, -1)
}

function buildEdgeSegmentsLine(
    edges: DynamicGridEdgeSegment[],
    y: number,
    colorHex: number,
    opacity: number,
    name: string,
    renderOrder: number
): LineSegments | null {
    if (edges.length === 0) {
        return null
    }
    const positions = new Float32Array(edges.length * 6)
    for (let i = 0; i < edges.length; i++) {
        const edge = edges[i]
        const base = i * 6
        positions[base] = edge.x1
        positions[base + 1] = y
        positions[base + 2] = edge.z1
        positions[base + 3] = edge.x2
        positions[base + 4] = y
        positions[base + 5] = edge.z2
    }

    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(positions, 3))
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()

    const material = new LineBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity,
        depthWrite: false,
        depthTest: true
    })

    return tagDynamicGridNode(new LineSegments(geometry, material), name, renderOrder)
}

/**
 * Builds a self-contained world-space Three.js Group containing rectangular padded grid lines,
 * the snapped bounding-box outline, and the exact projected 2D silhouette/hole contour outline.
 */
export function buildDynamicGridGroup(spec: DynamicGridSpec, options?: { theme?: ResolvedTheme }): Group {
    const resolvedTheme = options?.theme ?? getInitialResolvedTheme()
    const palette = getDynamicGridPalette(resolvedTheme)
    const opacities = getDynamicGridOpacities(resolvedTheme)
    const group = tagDynamicGridNode(new Group(), DYNAMIC_GRID_GROUP_NAME, -1)
    group.userData['theme'] = resolvedTheme
    group.userData['gridSpecSummary'] = {
        isEmpty: spec.isEmpty,
        isLDraw: spec.isLDraw,
        cellSize: spec.cellSize,
        paddingCells: spec.paddingCells,
        worldY: spec.worldY,
        cols: spec.cols,
        rows: spec.rows,
        bboxCellCount: spec.bboxCells.length,
        bboxOnlyCellCount: spec.bboxOnlyCells.length,
        footprintCellCount: spec.footprintCells.length,
        footprintInteriorCellCount: spec.footprintInteriorCells.length,
        footprintContourCellCount: spec.footprintContourCells.length,
        projectionLoopCount: spec.projection ? spec.projection.loops.length : 0,
        projectionHoleCount: spec.projection ? spec.projection.loops.filter(loop => loop.isHole).length : 0,
        projectionPixelSize: spec.projection ? spec.projection.pixelSize : null,
        projectionDegraded: spec.projection ? spec.projection.stats.degraded : false
    }

    if (PROJECTION_FILL_ENABLED && spec.projection) {
        const fillMesh = buildProjectionFillMesh(
            spec.projection,
            spec.worldY - spec.yOffset * 1.1,
            palette.footprintContour,
            opacities.projectionFill
        )
        if (fillMesh) {
            group.add(fillMesh)
        }
    }

    group.add(buildGridLines(spec, palette, opacities.gridLine))

    if (!spec.isEmpty && (spec.snapMaxX > spec.snapMinX || spec.snapMaxZ > spec.snapMinZ)) {
        const bboxEdges: DynamicGridEdgeSegment[] = [
            { x1: spec.snapMinX, z1: spec.snapMinZ, x2: spec.snapMaxX, z2: spec.snapMinZ },
            { x1: spec.snapMaxX, z1: spec.snapMinZ, x2: spec.snapMaxX, z2: spec.snapMaxZ },
            { x1: spec.snapMaxX, z1: spec.snapMaxZ, x2: spec.snapMinX, z2: spec.snapMaxZ },
            { x1: spec.snapMinX, z1: spec.snapMaxZ, x2: spec.snapMinX, z2: spec.snapMinZ }
        ]
        const bboxOutline = buildEdgeSegmentsLine(
            bboxEdges,
            spec.worldY - spec.yOffset * 0.9,
            palette.bboxOutline,
            opacities.bboxOutline,
            DYNAMIC_GRID_BBOX_OUTLINE_NAME,
            -1
        )
        if (bboxOutline) {
            group.add(bboxOutline)
        }
    }

    const contourOutline = buildEdgeSegmentsLine(
        spec.contourEdges,
        spec.worldY - spec.yOffset * 0.75,
        palette.contourOutline,
        opacities.contourOutline,
        DYNAMIC_GRID_CONTOUR_OUTLINE_NAME,
        -1
    )
    if (contourOutline) {
        contourOutline.userData['loopCount'] = spec.projection ? spec.projection.loops.length : 0
        contourOutline.userData['holeCount'] = spec.projection ? spec.projection.loops.filter(loop => loop.isHole).length : 0
        contourOutline.userData['pixelSize'] = spec.projection ? spec.projection.pixelSize : spec.cellSize
        group.add(contourOutline)
    }

    return group
}

function disposeMaterialSlot(mat: Material | Material[] | undefined): void {
    if (!mat) {
        return
    }
    const list = Array.isArray(mat) ? mat : [mat]
    for (const item of list) {
        if (item && typeof (item as { dispose?: unknown }).dispose === 'function') {
            item.dispose()
        }
    }
}

/**
 * Detaches and disposes all geometries and materials owned by a dynamic grid group.
 */
export function disposeDynamicGridGroup(group: Group | null | undefined): void {
    if (!group) {
        return
    }
    if (group.parent) {
        group.parent.remove(group)
    }
    group.traverse(node => {
        if (node instanceof Mesh || node instanceof LineSegments || node instanceof Line || node instanceof Points) {
            if (node.geometry && typeof (node.geometry as { dispose?: unknown }).dispose === 'function') {
                node.geometry.dispose()
            }
            disposeMaterialSlot(node.material)
        }
    })
    group.clear()
}

/**
 * Computes the editor grid level (in gridStepY increments) corresponding to the
 * resting floor (world min.y) of the highest (`up = true`) or lowest (`up = false`)
 * candidate object, handling both root parts and nested submodel descendants.
 */
export function computeJumpGridHeight(
    activeModel: Group | null | undefined,
    partList: Object3D[],
    up: boolean,
    gridStepY = 8
): number {
    if (!activeModel || partList.length === 0 || !Number.isFinite(gridStepY) || gridStepY <= 0) {
        return 0
    }
    if (activeModel.parent) {
        activeModel.parent.updateWorldMatrix(true, false)
    }
    activeModel.updateMatrixWorld(true)

    let targetWorldY: number | undefined
    const scratchWorldPos = new Vector3()
    for (const part of partList) {
        const partBox = computeModelContentBox(part)
        const candidateY = isFiniteBox(partBox)
            ? partBox.min.y
            : part.getWorldPosition(scratchWorldPos).y
        if (targetWorldY === undefined) {
            targetWorldY = candidateY
        } else if (up ? candidateY > targetWorldY : candidateY < targetWorldY) {
            targetWorldY = candidateY
        }
    }

    if (targetWorldY === undefined || !Number.isFinite(targetWorldY)) {
        return 0
    }
    const level = targetWorldY / gridStepY
    return Math.abs(level) < 1e-9 ? 0 : level
}
