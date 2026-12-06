import {
    BoxGeometry,
    BoxHelper,
    BufferAttribute,
    BufferGeometry,
    Color,
    EdgesGeometry,
    FrontSide,
    GridHelper,
    Group,
    InstancedMesh,
    InterleavedBufferAttribute,
    LineBasicMaterial,
    LineDashedMaterial,
    LineSegments,
    Material,
    Matrix4,
    Mesh,
    MeshBasicMaterial,
    MeshStandardMaterial,
    Object3D,
    SphereGeometry,
    Vector2
} from 'three'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'

import { FemSimulationResult, LEN_LDU } from 'productboard-fem'
import {
    getOriginalMaterial,
    isConditionalLineMaterial,
    isConditionalLineSegments,
    isEditableModelObject,
    isSharedLDrawMaterial,
    markSharedLDrawMaterial,
    setOriginalMaterial
} from 'productboard-ldraw'

import { isDynamicGridObject } from './modelFraming'
import { getInitialResolvedTheme, ResolvedTheme } from '../contexts/Theme'

export const FEM_OVERLAY_GROUP_NAME = '__fem_overlay__'
export const FEM_STUD_MARKERS_GROUP_NAME = '__fem_stud_markers__'
export const FEM_SUPPORT_HINT_GROUP_NAME = '__fem_support_hint__'
export const FEM_SURFACE_MESH_NAME = 'fem_surface_mesh'
export const FEM_SUBDIVISION_LINES_NAME = 'fem_subdivision_lines'
export const FEM_MAIN_GRID_LINES_NAME = 'fem_main_grid_lines'
export const DEFAULT_FEM_WARP_SCALE = 20
export const MAX_FEM_WARP_SCALE = 50

export type FemColorMode = 'displacement' | 'stress' | 'traffic'
export const DEFAULT_FEM_COLOR_MODE: FemColorMode = 'traffic'
export type TrafficLightLevel = 'green' | 'yellow' | 'red'

export interface FemOverlayOptions {
    warpScale?: number
    ghostMode?: boolean
    showOverlay?: boolean
    showSupportHint?: boolean
    colorMode?: FemColorMode
    theme?: ResolvedTheme
}

export interface FemOverlayHandle {
    readonly group: Group
    readonly hasSupportHint: boolean
    updateWarpScale: (warpScale: number) => void
    setGhostMode: (enabled: boolean) => void
    setVisible: (visible: boolean) => void
    setSupportHintVisible: (visible: boolean) => void
    setColorMode: (colorMode: FemColorMode) => void
    setTheme: (theme: ResolvedTheme) => void
    dispose: () => void
}

export interface SurfaceNormalAngleStats {
    angleAvg: Float32Array
    angleRelative: Float32Array
    angleMin: number
    angleMax: number
    quadNormals: Float32Array
}

export interface QuadEdgeTopology {
    subdivisionEdges: Uint32Array
    mainEdges: Uint32Array
}

const TRAFFIC_GREEN_SRGB = new Color(0x22c55e)
const TRAFFIC_YELLOW_SRGB = new Color(0xfacc15)
const TRAFFIC_RED_SRGB = new Color(0xef4444)

const TRAFFIC_GREEN = TRAFFIC_GREEN_SRGB.clone().convertSRGBToLinear()
const TRAFFIC_YELLOW = TRAFFIC_YELLOW_SRGB.clone().convertSRGBToLinear()
const TRAFFIC_RED = TRAFFIC_RED_SRGB.clone().convertSRGBToLinear()

const TRAFFIC_SUB_GREEN = TRAFFIC_GREEN_SRGB.clone().multiplyScalar(0.38).convertSRGBToLinear()
const TRAFFIC_SUB_YELLOW = TRAFFIC_YELLOW_SRGB.clone().multiplyScalar(0.38).convertSRGBToLinear()
const TRAFFIC_SUB_RED = TRAFFIC_RED_SRGB.clone().multiplyScalar(0.38).convertSRGBToLinear()
const TRAFFIC_MAIN_LINE_COLOR = new Color(0x0f172a).convertSRGBToLinear()

const MARKER_OUTER_COLOR = new Color(0xdc2626).convertSRGBToLinear()
const MARKER_INNER_COLOR = new Color(0xfef08a).convertSRGBToLinear()

const SUPPORT_HINT_PALETTE: Record<ResolvedTheme, { fillColor: number; fillOpacity: number; dashColor: number }> = {
    light: { fillColor: 0x3b82f6, fillOpacity: 0.22, dashColor: 0x1d4ed8 },
    dark: { fillColor: 0x60a5fa, fillOpacity: 0.24, dashColor: 0x93c5fd }
}

export function getFemSupportHintPalette(theme: ResolvedTheme = getInitialResolvedTheme()): {
    fillColor: number
    fillOpacity: number
    dashColor: number
} {
    return SUPPORT_HINT_PALETTE[theme]
}

export function syncFemOverlayTheme(
    root: Object3D | null | undefined,
    theme: ResolvedTheme = getInitialResolvedTheme()
): void {
    if (!root) {
        return
    }
    const palette = getFemSupportHintPalette(theme)
    root.traverse(node => {
        const role = node.userData?.['femSupportRole']
        if (role === 'fill' && node instanceof Mesh && node.material instanceof MeshBasicMaterial) {
            node.material.color.setHex(palette.fillColor)
            node.material.opacity = palette.fillOpacity
            node.material.needsUpdate = true
        } else if (role === 'dash' && node instanceof LineSegments && node.material instanceof LineDashedMaterial) {
            node.material.color.setHex(palette.dashColor)
            node.material.needsUpdate = true
        }
    })
}

const NOOP_RAYCAST = (): void => {
    // Overlay meshes must never block clicks or drags on real bricks underneath.
}

const GHOST_MESH_OPACITY = 0.1
const GHOST_LINE_OPACITY = 0.38
const STUD_HIGHLIGHT_RADIUS_MM = 11.5
const COPLANAR_NORMAL_DOT_THRESHOLD = 0.996
const SUBDIVISION_LINE_WIDTH_PX = 1.4
const MAIN_GRID_LINE_WIDTH_PX = 3.0
const NUMERIC_EDGE_KEY_STRIDE_LIMIT = 67_108_864

interface GhostMaterialEntry {
    prev: Material | Material[]
    ghost: Material | Material[]
}

const GHOST_MATERIALS = new WeakSet<Material>()
const ACTIVE_GHOST_ENTRIES = new WeakMap<Object3D, GhostMaterialEntry>()
const ACTIVE_MODEL_RESTORERS = new WeakMap<Object3D, () => void>()

interface OverloadedStudMarker {
    baseX: number
    baseY: number
    baseZ: number
    dispX: number
    dispY: number
    dispZ: number
}

interface GridLineLayer {
    mesh: LineSegments2
    geometry: LineSegmentsGeometry
    material: LineMaterial
    edges: Uint32Array
    posBuffer: Float32Array
    colorBuffer: Float32Array
}

function clamp01(value: number): number {
    if (value <= 0) {
        return 0
    }
    if (value >= 1) {
        return 1
    }
    return value
}

function isLineSegments2Object(obj: Object3D): obj is LineSegments2 {
    return obj instanceof LineSegments2 || (obj as { isLineSegments2?: boolean }).isLineSegments2 === true
}

function isMaterialOrArray(value: unknown): value is Material | Material[] {
    return value instanceof Material || (Array.isArray(value) && value.length > 0 && value.every(item => item instanceof Material))
}

function materialsMatch(a: unknown, b: unknown): boolean {
    if (a === b) {
        return true
    }
    if (Array.isArray(a) && Array.isArray(b)) {
        return a.length === b.length && a.every((item, idx) => item === b[idx])
    }
    return false
}

function hasValidMaterialSlot(material: unknown): material is Material | Material[] {
    if (material instanceof Material) {
        return true
    }
    return Array.isArray(material) && material.length > 0 && material.some(item => item instanceof Material)
}

function collectMaterialsIntoSet(material: Material | Material[] | undefined | null, target = new Set<Material>()): Set<Material> {
    if (!material) {
        return target
    }
    const items = Array.isArray(material) ? material : [material]
    for (const item of items) {
        if (item instanceof Material) {
            target.add(item)
        }
    }
    return target
}

function hasLDrawMaterialCode(material: Material | Material[]): boolean {
    const items = Array.isArray(material) ? material : [material]
    return items.length > 0 && items.every(item => {
        const code = item?.userData?.['code']
        return code !== undefined && code !== null && String(code).length > 0
    })
}

function isSelectionEmissiveMaterial(material: Material | Material[]): boolean {
    const items = Array.isArray(material) ? material : [material]
    return items.some(
        item => item instanceof MeshStandardMaterial &&
            !isSharedLDrawMaterial(item) &&
            Math.abs(item.emissive.r - 0.1) < 0.01 &&
            Math.abs(item.emissive.g - 0.1) < 0.01 &&
            Math.abs(item.emissive.b - 0.1) < 0.01
    )
}

function hasGhostableLineMaterial(material: Material | Material[] | undefined): boolean {
    if (!material) {
        return false
    }
    const items = Array.isArray(material) ? material : [material]
    return items.length > 0 && items.some(item => item instanceof LineBasicMaterial || isConditionalLineMaterial(item))
}

function isGhostCloneMaterial(material: Material | Material[], expectedGhost: Material | Material[], prev: Material | Material[]): boolean {
    if (isGhostMaterial(material)) {
        return true
    }
    const items = Array.isArray(material) ? material : [material]
    const prevItems = Array.isArray(prev) ? prev : [prev]
    const ghostItems = Array.isArray(expectedGhost) ? expectedGhost : [expectedGhost]
    if (items.length !== ghostItems.length) {
        return false
    }
    return items.some((item, idx) => {
        const prevItem = prevItems[idx]
        const ghostItem = ghostItems[idx]
        if (!item || !ghostItem) {
            return false
        }
        return (
            item.transparent === true &&
            item.depthWrite === false &&
            Math.abs(item.opacity - ghostItem.opacity) < 1e-4 &&
            (!prevItem || Math.abs(prevItem.opacity - ghostItem.opacity) > 1e-4 || prevItem.depthWrite !== false)
        )
    })
}

export function markGhostMaterial(material: Material | Material[] | null | undefined): void {
    if (!material) {
        return
    }
    const items = Array.isArray(material) ? material : [material]
    for (const item of items) {
        if (item instanceof Material) {
            GHOST_MATERIALS.add(item)
        }
    }
}

export function isGhostMaterial(material: Material | Material[] | null | undefined): boolean {
    if (!material) {
        return false
    }
    if (Array.isArray(material)) {
        return material.some(item => Boolean(item && GHOST_MATERIALS.has(item)))
    }
    return GHOST_MATERIALS.has(material)
}

export function getGhostBaseMaterial(object: Object3D): Material | Material[] | undefined {
    const entry = ACTIVE_GHOST_ENTRIES.get(object)
    if (!entry) {
        return undefined
    }
    return !isGhostMaterial(entry.prev) ? entry.prev : undefined
}

export function resolveNonGhostMaterial(object: Object3D): Material | Material[] | undefined {
    const weakOrig = getOriginalMaterial(object)
    if (weakOrig && !isGhostMaterial(weakOrig)) {
        return weakOrig
    }
    const legacyOrig = object.userData?.['originalMaterial']
    if (isMaterialOrArray(legacyOrig) && !isGhostMaterial(legacyOrig)) {
        return legacyOrig
    }
    const entry = ACTIVE_GHOST_ENTRIES.get(object)
    if (entry && !isGhostMaterial(entry.prev)) {
        return entry.prev
    }
    if (object instanceof Mesh || object instanceof LineSegments) {
        return !isGhostMaterial(object.material) ? object.material : undefined
    }
    return undefined
}

export function restoreFemGhostMaterials(targetModel: Object3D | undefined): void {
    if (!targetModel) {
        return
    }
    ACTIVE_MODEL_RESTORERS.get(targetModel)?.()
}

export function femPositionToLdrawLdu(xMm: number, yMm: number, zMm: number): [number, number, number] {
    return [xMm / LEN_LDU, -zMm / LEN_LDU, yMm / LEN_LDU]
}

export function classifyStressLevel(stressValue: number, isDisconnected = false): TrafficLightLevel {
    if (stressValue >= 1.0) {
        return 'red'
    }
    if (isDisconnected || stressValue >= 0.6) {
        return 'yellow'
    }
    return 'green'
}

export function removeExistingFemOverlays(targetModel: Object3D | undefined): void {
    if (!targetModel) {
        return
    }
    restoreFemGhostMaterials(targetModel)
    for (let i = targetModel.children.length - 1; i >= 0; i--) {
        const child = targetModel.children[i]
        if (child && (child.name === FEM_OVERLAY_GROUP_NAME || child.userData?.['isFemOverlay'])) {
            targetModel.remove(child)
            disposeOverlayObjectTree(child)
        }
    }
}

function disposeMaterialOrList(material: Material | Material[] | undefined, protectedMaterials?: Set<Material>): void {
    if (!material) {
        return
    }
    const items = Array.isArray(material) ? material : [material]
    for (const item of items) {
        if (
            item &&
            !protectedMaterials?.has(item) &&
            !isSharedLDrawMaterial(item) &&
            typeof (item as { dispose?: unknown }).dispose === 'function'
        ) {
            item.dispose()
        }
    }
}

function disposeOverlayObjectTree(root: Object3D): void {
    root.traverse(obj => {
        if (isLineSegments2Object(obj)) {
            if (typeof (obj.geometry as { dispose?: unknown } | undefined)?.dispose === 'function') {
                obj.geometry.dispose()
            }
            disposeMaterialOrList(obj.material)
        } else if (obj instanceof Mesh || obj instanceof LineSegments) {
            if (typeof (obj.geometry as { dispose?: unknown } | undefined)?.dispose === 'function') {
                obj.geometry.dispose()
            }
            disposeMaterialOrList(obj.material)
        }
    })
}

function cloneGhostMaterial(material: Material, isLine: boolean): Material {
    if (!(material instanceof Material)) {
        return material
    }
    const cloned = material.clone()
    const targetOpacity = isLine ? GHOST_LINE_OPACITY : GHOST_MESH_OPACITY
    cloned.transparent = true
    cloned.opacity = targetOpacity
    cloned.depthWrite = false
    if (isConditionalLineMaterial(cloned)) {
        const uniforms = (cloned as unknown as { uniforms?: Record<string, { value?: unknown }> }).uniforms
        if (uniforms?.['opacity']) {
            uniforms['opacity'].value = targetOpacity
        }
    }
    cloned.needsUpdate = true
    GHOST_MATERIALS.add(cloned)
    return cloned
}

function cloneGhostMaterialOrList(material: Material | Material[], isLine: boolean): Material | Material[] {
    if (Array.isArray(material)) {
        return material.map(item => cloneGhostMaterial(item, isLine))
    }
    return cloneGhostMaterial(material, isLine)
}

export function computeSurfaceNormalAngles(positions: Float32Array, quads: Uint32Array): SurfaceNormalAngleStats {
    const vertexCount = Math.floor(positions.length / 3)
    const quadCount = Math.floor(quads.length / 4)
    const angleAvg = new Float32Array(vertexCount)
    const angleRelative = new Float32Array(vertexCount)
    const quadNormals = new Float32Array(quadCount * 3)

    if (vertexCount === 0 || quadCount === 0) {
        return { angleAvg, angleRelative, angleMin: 0, angleMax: 0, quadNormals }
    }

    const vertexNormals: number[][] = Array.from({ length: vertexCount }, () => [])

    const pushCornerNormal = (vertex: number, n1: number, n2: number): void => {
        const v3 = vertex * 3
        const a3 = n1 * 3
        const b3 = n2 * 3
        const abx = positions[a3] - positions[v3]
        const aby = positions[a3 + 1] - positions[v3 + 1]
        const abz = positions[a3 + 2] - positions[v3 + 2]
        const acx = positions[b3] - positions[v3]
        const acy = positions[b3 + 1] - positions[v3 + 1]
        const acz = positions[b3 + 2] - positions[v3 + 2]
        const nx = aby * acz - abz * acy
        const ny = abz * acx - abx * acz
        const nz = abx * acy - aby * acx
        const len = Math.hypot(nx, ny, nz)
        if (len > 1e-12) {
            const list = vertexNormals[vertex]
            if (list) {
                list.push(nx / len, ny / len, nz / len)
            }
        }
    }

    for (let q = 0; q < quadCount; q++) {
        const q4 = q * 4
        const v0 = quads[q4]
        const v1 = quads[q4 + 1]
        const v2 = quads[q4 + 2]
        const v3 = quads[q4 + 3]
        if (v0 >= vertexCount || v1 >= vertexCount || v2 >= vertexCount || v3 >= vertexCount) {
            continue
        }

        pushCornerNormal(v0, v1, v3)
        pushCornerNormal(v1, v2, v0)
        pushCornerNormal(v2, v3, v1)
        pushCornerNormal(v3, v0, v2)

        const p0x = positions[v0 * 3]
        const p0y = positions[v0 * 3 + 1]
        const p0z = positions[v0 * 3 + 2]
        const p1x = positions[v1 * 3]
        const p1y = positions[v1 * 3 + 1]
        const p1z = positions[v1 * 3 + 2]
        const p2x = positions[v2 * 3]
        const p2y = positions[v2 * 3 + 1]
        const p2z = positions[v2 * 3 + 2]
        const p3x = positions[v3 * 3]
        const p3y = positions[v3 * 3 + 1]
        const p3z = positions[v3 * 3 + 2]

        const d1x = p2x - p0x
        const d1y = p2y - p0y
        const d1z = p2z - p0z
        const d2x = p3x - p1x
        const d2y = p3y - p1y
        const d2z = p3z - p1z

        const qnx = d1y * d2z - d1z * d2y
        const qny = d1z * d2x - d1x * d2z
        const qnz = d1x * d2y - d1y * d2x
        const qLen = Math.hypot(qnx, qny, qnz)
        if (qLen > 1e-12) {
            const q3 = q * 3
            quadNormals[q3] = qnx / qLen
            quadNormals[q3 + 1] = qny / qLen
            quadNormals[q3 + 2] = qnz / qLen
        }
    }

    let angleMin = Infinity
    let angleMax = -Infinity

    for (let v = 0; v < vertexCount; v++) {
        const list = vertexNormals[v]
        const normalCount = list ? Math.floor(list.length / 3) : 0
        if (normalCount >= 2 && list) {
            let sum = 0
            let pairs = 0
            for (let i = 0; i < normalCount - 1; i++) {
                const i3 = i * 3
                const n1x = list[i3] ?? 0
                const n1y = list[i3 + 1] ?? 0
                const n1z = list[i3 + 2] ?? 0
                for (let j = i + 1; j < normalCount; j++) {
                    const j3 = j * 3
                    const dot = n1x * (list[j3] ?? 0) + n1y * (list[j3 + 1] ?? 0) + n1z * (list[j3 + 2] ?? 0)
                    const clamped = dot <= -1 ? -1 : dot >= 1 ? 1 : dot
                    sum += Math.acos(clamped)
                    pairs++
                }
            }
            angleAvg[v] = pairs > 0 ? sum / pairs : 0
        } else {
            angleAvg[v] = 0
        }
        const val = angleAvg[v]
        if (val < angleMin) {
            angleMin = val
        }
        if (val > angleMax) {
            angleMax = val
        }
    }

    if (!Number.isFinite(angleMin) || !Number.isFinite(angleMax)) {
        angleMin = 0
        angleMax = 0
    }

    const angleSpread = angleMax - angleMin
    if (angleSpread > 1e-6) {
        for (let v = 0; v < vertexCount; v++) {
            angleRelative[v] = clamp01((angleAvg[v] - angleMin) / angleSpread)
        }
    }

    return { angleAvg, angleRelative, angleMin, angleMax, quadNormals }
}

interface EdgeAccumulator {
    a: number
    b: number
    count: number
    hasN0: boolean
    nx0: number
    ny0: number
    nz0: number
    hasN1: boolean
    nx1: number
    ny1: number
    nz1: number
}

export function extractQuadEdgeTopology(
    quads: Uint32Array,
    quadNormals: Float32Array,
    vertexCount: number
): QuadEdgeTopology {
    const quadCount = Math.floor(quads.length / 4)
    if (quadCount === 0 || vertexCount === 0) {
        return {
            subdivisionEdges: new Uint32Array(0),
            mainEdges: new Uint32Array(0)
        }
    }

    const stride = vertexCount + 1
    const useNumericKey = stride <= NUMERIC_EDGE_KEY_STRIDE_LIMIT
    const edgeMap = new Map<number | string, EdgeAccumulator>()

    const recordEdge = (u: number, w: number, hasNormal: boolean, qnx: number, qny: number, qnz: number): void => {
        if (u === w || u >= vertexCount || w >= vertexCount) {
            return
        }
        const a = u < w ? u : w
        const b = u < w ? w : u
        const key: number | string = useNumericKey ? a * stride + b : `${a}:${b}`
        let entry = edgeMap.get(key)
        if (!entry) {
            entry = {
                a,
                b,
                count: 1,
                hasN0: hasNormal,
                nx0: qnx,
                ny0: qny,
                nz0: qnz,
                hasN1: false,
                nx1: 0,
                ny1: 0,
                nz1: 0
            }
            edgeMap.set(key, entry)
            return
        }
        entry.count += 1
        if (entry.count === 2 && hasNormal) {
            entry.hasN1 = true
            entry.nx1 = qnx
            entry.ny1 = qny
            entry.nz1 = qnz
        }
    }

    for (let q = 0; q < quadCount; q++) {
        const q4 = q * 4
        const v0 = quads[q4]
        const v1 = quads[q4 + 1]
        const v2 = quads[q4 + 2]
        const v3 = quads[q4 + 3]

        const q3 = q * 3
        const qnx = quadNormals[q3] ?? 0
        const qny = quadNormals[q3 + 1] ?? 0
        const qnz = quadNormals[q3 + 2] ?? 0
        const hasNormal = qnx * qnx + qny * qny + qnz * qnz > 1e-12

        recordEdge(v0, v1, hasNormal, qnx, qny, qnz)
        recordEdge(v1, v2, hasNormal, qnx, qny, qnz)
        recordEdge(v2, v3, hasNormal, qnx, qny, qnz)
        recordEdge(v3, v0, hasNormal, qnx, qny, qnz)
    }

    const subdivisionList: number[] = []
    const mainList: number[] = []

    for (const entry of edgeMap.values()) {
        let isMain = entry.count !== 2
        if (!isMain && entry.hasN0 && entry.hasN1) {
            const dot = entry.nx0 * entry.nx1 + entry.ny0 * entry.ny1 + entry.nz0 * entry.nz1
            if (dot < COPLANAR_NORMAL_DOT_THRESHOLD) {
                isMain = true
            }
        }
        if (isMain) {
            mainList.push(entry.a, entry.b)
        } else {
            subdivisionList.push(entry.a, entry.b)
        }
    }

    return {
        subdivisionEdges: Uint32Array.from(subdivisionList),
        mainEdges: Uint32Array.from(mainList)
    }
}

export function normalizeScalarField(values: Float32Array): Float32Array {
    const out = new Float32Array(values.length)
    if (values.length === 0) {
        return out
    }
    let minVal = Infinity
    let maxVal = -Infinity
    for (let i = 0; i < values.length; i++) {
        const v = values[i]
        if (v < minVal) {
            minVal = v
        }
        if (v > maxVal) {
            maxVal = v
        }
    }
    const spread = maxVal - minVal
    if (spread > 1e-12) {
        for (let i = 0; i < values.length; i++) {
            out[i] = clamp01((values[i] - minVal) / spread)
        }
    }
    return out
}

function collectOverloadedStudMarkers(
    result: FemSimulationResult,
    basePosLdu: Float32Array,
    dispLdu: Float32Array
): OverloadedStudMarker[] {
    const { studMarkers } = result.surface
    const { studForces } = result.fields
    const studCount = Math.floor(studMarkers.length / 6)
    const vertexCount = Math.floor(basePosLdu.length / 3)
    const markers: OverloadedStudMarker[] = []

    for (let i = 0; i < studCount; i++) {
        const off = i * 6
        const ratio = studMarkers[off + 5]
        const overloaded = Boolean(studForces[i]?.overloaded) || ratio >= 1.0
        if (!overloaded) {
            continue
        }

        const [bx, by, bz] = femPositionToLdrawLdu(studMarkers[off], studMarkers[off + 1], studMarkers[off + 2])
        let dispX = 0
        let dispY = 0
        let dispZ = 0

        if (vertexCount > 0) {
            let bestDistSq = Infinity
            let bestIdx = 0
            for (let v = 0; v < vertexCount; v++) {
                const vx = basePosLdu[v * 3] - bx
                const vy = basePosLdu[v * 3 + 1] - by
                const vz = basePosLdu[v * 3 + 2] - bz
                const distSq = vx * vx + vy * vy + vz * vz
                if (distSq < bestDistSq) {
                    bestDistSq = distSq
                    bestIdx = v
                    if (distSq < 1e-4) {
                        break
                    }
                }
            }
            dispX = dispLdu[bestIdx * 3]
            dispY = dispLdu[bestIdx * 3 + 1]
            dispZ = dispLdu[bestIdx * 3 + 2]
        }

        markers.push({
            baseX: bx,
            baseY: by,
            baseZ: bz,
            dispX,
            dispY,
            dispZ
        })
    }

    return markers
}

function syncLineLayerPositions(layer: GridLineLayer | null, deformedPosLdu: Float32Array): void {
    if (!layer) {
        return
    }
    const { edges, posBuffer, geometry } = layer
    const edgeCount = Math.floor(edges.length / 2)
    for (let e = 0; e < edgeCount; e++) {
        const a3 = edges[e * 2] * 3
        const b3 = edges[e * 2 + 1] * 3
        const e6 = e * 6
        posBuffer[e6] = deformedPosLdu[a3]
        posBuffer[e6 + 1] = deformedPosLdu[a3 + 1]
        posBuffer[e6 + 2] = deformedPosLdu[a3 + 2]
        posBuffer[e6 + 3] = deformedPosLdu[b3]
        posBuffer[e6 + 4] = deformedPosLdu[b3 + 1]
        posBuffer[e6 + 5] = deformedPosLdu[b3 + 2]
    }
    const startAttr = geometry.getAttribute('instanceStart') as InterleavedBufferAttribute | undefined
    if (startAttr?.data) {
        startAttr.data.needsUpdate = true
    }
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()
}

function syncLineLayerColors(
    layer: GridLineLayer | null,
    vertexRgb: Float32Array,
    constantColor?: Color
): void {
    if (!layer) {
        return
    }
    const { edges, colorBuffer, geometry } = layer
    const edgeCount = Math.floor(edges.length / 2)
    if (constantColor) {
        for (let e = 0; e < edgeCount; e++) {
            const e6 = e * 6
            colorBuffer[e6] = constantColor.r
            colorBuffer[e6 + 1] = constantColor.g
            colorBuffer[e6 + 2] = constantColor.b
            colorBuffer[e6 + 3] = constantColor.r
            colorBuffer[e6 + 4] = constantColor.g
            colorBuffer[e6 + 5] = constantColor.b
        }
    } else {
        for (let e = 0; e < edgeCount; e++) {
            const a3 = edges[e * 2] * 3
            const b3 = edges[e * 2 + 1] * 3
            const e6 = e * 6
            colorBuffer[e6] = vertexRgb[a3]
            colorBuffer[e6 + 1] = vertexRgb[a3 + 1]
            colorBuffer[e6 + 2] = vertexRgb[a3 + 2]
            colorBuffer[e6 + 3] = vertexRgb[b3]
            colorBuffer[e6 + 4] = vertexRgb[b3 + 1]
            colorBuffer[e6 + 5] = vertexRgb[b3 + 2]
        }
    }
    const colorStartAttr = geometry.getAttribute('instanceColorStart') as InterleavedBufferAttribute | undefined
    if (colorStartAttr?.data) {
        colorStartAttr.data.needsUpdate = true
    }
}

function createGridLineLayer(
    edges: Uint32Array,
    deformedPosLdu: Float32Array,
    options: {
        name: string
        linewidth: number
        polygonOffsetFactor: number
        polygonOffsetUnits: number
        renderOrder: number
    }
): GridLineLayer | null {
    const edgeCount = Math.floor(edges.length / 2)
    if (edgeCount === 0) {
        return null
    }
    const posBuffer = new Float32Array(edgeCount * 6)
    const colorBuffer = new Float32Array(edgeCount * 6)

    const geometry = new LineSegmentsGeometry()
    geometry.setPositions(posBuffer)
    geometry.setColors(colorBuffer)

    const material = new LineMaterial({
        vertexColors: true,
        linewidth: options.linewidth,
        toneMapped: false,
        polygonOffset: true,
        polygonOffsetFactor: options.polygonOffsetFactor,
        polygonOffsetUnits: options.polygonOffsetUnits,
        resolution: new Vector2(1280, 720)
    })

    const mesh = new LineSegments2(geometry, material)
    mesh.name = options.name
    mesh.renderOrder = options.renderOrder
    mesh.userData['isFemOverlay'] = true
    mesh.raycast = NOOP_RAYCAST

    const sizeScratch = new Vector2()
    mesh.onBeforeRender = renderer => {
        if (renderer && typeof renderer.getSize === 'function') {
            renderer.getSize(sizeScratch)
            if (sizeScratch.x > 0 && sizeScratch.y > 0) {
                material.resolution.copy(sizeScratch)
            }
        }
    }

    const layer: GridLineLayer = {
        mesh,
        geometry,
        material,
        edges,
        posBuffer,
        colorBuffer
    }
    syncLineLayerPositions(layer, deformedPosLdu)
    return layer
}

export function createFemOverlay(
    targetModel: Group,
    result: FemSimulationResult,
    options?: FemOverlayOptions
): FemOverlayHandle {
    removeExistingFemOverlays(targetModel)

    let currentWarpScale = Math.max(0, options?.warpScale ?? DEFAULT_FEM_WARP_SCALE)
    let isGhostEnabled = Boolean(options?.ghostMode)
    let isOverlayVisible = options?.showOverlay !== false
    let currentColorMode: FemColorMode = options?.colorMode ?? DEFAULT_FEM_COLOR_MODE
    let currentTheme: ResolvedTheme = options?.theme ?? getInitialResolvedTheme()
    let isDisposed = false

    const overlayGroup = new Group()
    overlayGroup.name = FEM_OVERLAY_GROUP_NAME
    overlayGroup.userData['isFemOverlay'] = true
    overlayGroup.visible = isOverlayVisible

    const { positions, displacements, stressValues, vonMisesMpa, indices, quads, vertexPartIndices } = result.surface
    const vertexCount = Math.floor(positions.length / 3)

    const basePosLdu = new Float32Array(vertexCount * 3)
    const dispLdu = new Float32Array(vertexCount * 3)
    const deformedPosLdu = new Float32Array(vertexCount * 3)
    const dispMagnitudes = new Float32Array(vertexCount)
    const vmValues = new Float32Array(vertexCount)

    const surfaceColorBuffer = new Float32Array(vertexCount * 3)
    const lineVertexColorBuffer = new Float32Array(vertexCount * 3)
    const trafficLevels: TrafficLightLevel[] = new Array(vertexCount)

    const partDisconnected = result.summary.partSummaries.map(part => part.disconnected)
    const activeStudZones: Array<{ x: number; y: number; z: number; ratio: number }> = []
    const rawStudMarkers = result.surface.studMarkers
    const rawStudCount = Math.floor(rawStudMarkers.length / 6)
    for (let i = 0; i < rawStudCount; i++) {
        const off = i * 6
        const ratio = rawStudMarkers[off + 5]
        if (ratio >= 0.6) {
            activeStudZones.push({
                x: rawStudMarkers[off],
                y: rawStudMarkers[off + 1],
                z: rawStudMarkers[off + 2],
                ratio
            })
        }
    }

    for (let v = 0; v < vertexCount; v++) {
        const i3 = v * 3
        const pxMm = positions[i3]
        const pyMm = positions[i3 + 1]
        const pzMm = positions[i3 + 2]
        const uxMm = displacements[i3]
        const uyMm = displacements[i3 + 1]
        const uzMm = displacements[i3 + 2]

        const [bx, by, bz] = femPositionToLdrawLdu(pxMm, pyMm, pzMm)
        const [dx, dy, dz] = femPositionToLdrawLdu(uxMm, uyMm, uzMm)

        basePosLdu[i3] = bx
        basePosLdu[i3 + 1] = by
        basePosLdu[i3 + 2] = bz

        dispLdu[i3] = dx
        dispLdu[i3 + 1] = dy
        dispLdu[i3 + 2] = dz

        deformedPosLdu[i3] = bx + currentWarpScale * dx
        deformedPosLdu[i3 + 1] = by + currentWarpScale * dy
        deformedPosLdu[i3 + 2] = bz + currentWarpScale * dz

        dispMagnitudes[v] = Math.hypot(uxMm, uyMm, uzMm)
        vmValues[v] = vonMisesMpa[v] ?? 0

        const partIdx = vertexPartIndices[v]
        const disconnected = partIdx !== undefined ? Boolean(partDisconnected[partIdx]) : false
        let effectiveStress = stressValues[v] ?? 0
        if (activeStudZones.length > 0 && effectiveStress < 1.0) {
            for (let s = 0; s < activeStudZones.length; s++) {
                const zone = activeStudZones[s]
                if (!zone) {
                    continue
                }
                const ddx = pxMm - zone.x
                const ddy = pyMm - zone.y
                const ddz = pzMm - zone.z
                const distSq = ddx * ddx + ddy * ddy + ddz * ddz
                if (distSq < STUD_HIGHLIGHT_RADIUS_MM * STUD_HIGHLIGHT_RADIUS_MM) {
                    const falloff = 1 - 0.35 * (Math.sqrt(distSq) / STUD_HIGHLIGHT_RADIUS_MM)
                    const projected = zone.ratio * falloff
                    if (projected > effectiveStress) {
                        effectiveStress = projected
                    }
                }
            }
        }
        trafficLevels[v] = classifyStressLevel(effectiveStress, disconnected)
    }

    const dispRelative = normalizeScalarField(dispMagnitudes)
    const stressRelative = normalizeScalarField(vmValues)
    const { angleRelative, quadNormals } = computeSurfaceNormalAngles(positions, quads)
    const { subdivisionEdges, mainEdges } = extractQuadEdgeTopology(quads, quadNormals, vertexCount)

    let surfaceGeometry: BufferGeometry | null = null
    let surfaceMesh: Mesh | null = null

    if (vertexCount > 0 && indices.length > 0) {
        surfaceGeometry = new BufferGeometry()
        surfaceGeometry.setAttribute('position', new BufferAttribute(deformedPosLdu, 3))
        surfaceGeometry.setAttribute('color', new BufferAttribute(surfaceColorBuffer, 3))
        surfaceGeometry.setIndex(new BufferAttribute(new Uint32Array(indices), 1))
        surfaceGeometry.computeBoundingBox()
        surfaceGeometry.computeBoundingSphere()

        // Unlit MeshBasicMaterial with toneMapped=false preserves exact Python quad shading without diagonal triangle shadows.
        const surfaceMaterial = new MeshBasicMaterial({
            vertexColors: true,
            toneMapped: false,
            polygonOffset: true,
            polygonOffsetFactor: -1,
            polygonOffsetUnits: -1,
            side: FrontSide
        })

        surfaceMesh = new Mesh(surfaceGeometry, surfaceMaterial)
        surfaceMesh.name = FEM_SURFACE_MESH_NAME
        surfaceMesh.renderOrder = 10
        surfaceMesh.userData['isFemOverlay'] = true
        surfaceMesh.raycast = NOOP_RAYCAST
        overlayGroup.add(surfaceMesh)
    }

    const subdivisionLayer = createGridLineLayer(subdivisionEdges, deformedPosLdu, {
        name: FEM_SUBDIVISION_LINES_NAME,
        linewidth: SUBDIVISION_LINE_WIDTH_PX,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        renderOrder: 11
    })
    if (subdivisionLayer) {
        overlayGroup.add(subdivisionLayer.mesh)
    }

    const mainGridLayer = createGridLineLayer(mainEdges, deformedPosLdu, {
        name: FEM_MAIN_GRID_LINES_NAME,
        linewidth: MAIN_GRID_LINE_WIDTH_PX,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
        renderOrder: 12
    })
    if (mainGridLayer) {
        overlayGroup.add(mainGridLayer.mesh)
    }

    const scratchColor = new Color()
    const applyColorMode = (mode: FemColorMode): void => {
        if (mode === 'traffic') {
            for (let v = 0; v < vertexCount; v++) {
                const i3 = v * 3
                const level = trafficLevels[v] ?? 'green'
                const surfCol = level === 'red' ? TRAFFIC_RED : level === 'yellow' ? TRAFFIC_YELLOW : TRAFFIC_GREEN
                surfaceColorBuffer[i3] = surfCol.r
                surfaceColorBuffer[i3 + 1] = surfCol.g
                surfaceColorBuffer[i3 + 2] = surfCol.b

                const subCol = level === 'red' ? TRAFFIC_SUB_RED : level === 'yellow' ? TRAFFIC_SUB_YELLOW : TRAFFIC_SUB_GREEN
                lineVertexColorBuffer[i3] = subCol.r
                lineVertexColorBuffer[i3 + 1] = subCol.g
                lineVertexColorBuffer[i3 + 2] = subCol.b
            }
            syncLineLayerColors(subdivisionLayer, lineVertexColorBuffer)
            syncLineLayerColors(mainGridLayer, lineVertexColorBuffer, TRAFFIC_MAIN_LINE_COLOR)
        } else {
            const scalars = mode === 'stress' ? stressRelative : dispRelative
            for (let v = 0; v < vertexCount; v++) {
                const i3 = v * 3
                const t = scalars[v] ?? 0
                scratchColor.setRGB(t * 0.5, 0, (1 - t) * 0.5).convertSRGBToLinear()
                surfaceColorBuffer[i3] = scratchColor.r
                surfaceColorBuffer[i3 + 1] = scratchColor.g
                surfaceColorBuffer[i3 + 2] = scratchColor.b

                scratchColor.setRGB(t, angleRelative[v] ?? 0, 1 - t).convertSRGBToLinear()
                lineVertexColorBuffer[i3] = scratchColor.r
                lineVertexColorBuffer[i3 + 1] = scratchColor.g
                lineVertexColorBuffer[i3 + 2] = scratchColor.b
            }
            syncLineLayerColors(subdivisionLayer, lineVertexColorBuffer)
            syncLineLayerColors(mainGridLayer, lineVertexColorBuffer)
        }

        if (surfaceGeometry) {
            const colorAttr = surfaceGeometry.getAttribute('color') as BufferAttribute | undefined
            if (colorAttr) {
                colorAttr.needsUpdate = true
            }
        }
    }

    applyColorMode(currentColorMode)

    const overloadedMarkers = collectOverloadedStudMarkers(result, basePosLdu, dispLdu)
    let outerMarkers: InstancedMesh | null = null
    let innerMarkers: InstancedMesh | null = null
    const markerMatrix = new Matrix4()

    const updateMarkerTransforms = (warpScale: number) => {
        if (!outerMarkers || !innerMarkers) {
            return
        }
        for (let i = 0; i < overloadedMarkers.length; i++) {
            const m = overloadedMarkers[i]
            if (!m) {
                continue
            }
            markerMatrix.makeTranslation(
                m.baseX + warpScale * m.dispX,
                m.baseY + warpScale * m.dispY,
                m.baseZ + warpScale * m.dispZ
            )
            outerMarkers.setMatrixAt(i, markerMatrix)
            innerMarkers.setMatrixAt(i, markerMatrix)
        }
        outerMarkers.instanceMatrix.needsUpdate = true
        innerMarkers.instanceMatrix.needsUpdate = true
    }

    if (overloadedMarkers.length > 0) {
        const markersGroup = new Group()
        markersGroup.name = FEM_STUD_MARKERS_GROUP_NAME
        markersGroup.userData['isFemOverlay'] = true

        const outerGeo = new SphereGeometry(3.8, 14, 12)
        const outerMat = new MeshBasicMaterial({
            color: MARKER_OUTER_COLOR,
            toneMapped: false,
            transparent: true,
            opacity: 0.92,
            depthTest: false,
            depthWrite: false
        })
        outerMarkers = new InstancedMesh(outerGeo, outerMat, overloadedMarkers.length)
        outerMarkers.name = 'fem_stud_marker_outer'
        outerMarkers.renderOrder = 50
        outerMarkers.frustumCulled = false
        outerMarkers.userData['isFemOverlay'] = true
        outerMarkers.raycast = NOOP_RAYCAST

        const innerGeo = new SphereGeometry(1.9, 12, 10)
        const innerMat = new MeshBasicMaterial({
            color: MARKER_INNER_COLOR,
            toneMapped: false,
            transparent: true,
            opacity: 1.0,
            depthTest: false,
            depthWrite: false
        })
        innerMarkers = new InstancedMesh(innerGeo, innerMat, overloadedMarkers.length)
        innerMarkers.name = 'fem_stud_marker_inner'
        innerMarkers.renderOrder = 51
        innerMarkers.frustumCulled = false
        innerMarkers.userData['isFemOverlay'] = true
        innerMarkers.raycast = NOOP_RAYCAST

        updateMarkerTransforms(currentWarpScale)
        markersGroup.add(outerMarkers)
        markersGroup.add(innerMarkers)
        overlayGroup.add(markersGroup)
    }

    // Build optional dashed blue 3D support pillar preview under the weakest elevated span/hotspot.
    let supportHintGroup: Group | null = null
    if (vertexCount > 0) {
        let minZMm = Infinity
        for (let v = 0; v < vertexCount; v++) {
            const zMm = positions[v * 3 + 2] ?? 0
            if (zMm < minZMm) {
                minZMm = zMm
            }
        }
        let targetIdx = -1
        let bestScore = -1
        for (let v = 0; v < vertexCount; v++) {
            const zMm = positions[v * 3 + 2] ?? 0
            if (zMm <= minZMm + 4.0) {
                continue
            }
            const dispNormScore = dispRelative[v] ?? 0
            const stressScore = stressValues[v] ?? 0
            const score = stressScore * 1.4 + dispNormScore
            if (score > bestScore) {
                bestScore = score
                targetIdx = v
            }
        }
        if (targetIdx >= 0) {
            const pxMm = positions[targetIdx * 3] ?? 0
            const pyMm = positions[targetIdx * 3 + 1] ?? 0
            const pzMm = positions[targetIdx * 3 + 2] ?? 0
            const [hx, hy, hz] = femPositionToLdrawLdu(pxMm, pyMm, pzMm)
            const floorY = -minZMm / LEN_LDU
            const heightLdu = Math.max(20, floorY - hy)
            const centerY = hy + heightLdu * 0.5

            const supportPalette = getFemSupportHintPalette(currentTheme)

            supportHintGroup = new Group()
            supportHintGroup.name = FEM_SUPPORT_HINT_GROUP_NAME
            supportHintGroup.userData['isFemOverlay'] = true
            supportHintGroup.visible = Boolean(options?.showSupportHint)

            const boxGeo = new BoxGeometry(18, heightLdu, 18)
            const fillMat = new MeshBasicMaterial({
                color: supportPalette.fillColor,
                transparent: true,
                opacity: supportPalette.fillOpacity,
                depthWrite: false,
                toneMapped: false
            })
            const pillarMesh = new Mesh(boxGeo, fillMat)
            pillarMesh.position.set(hx, centerY, hz)
            pillarMesh.renderOrder = 35
            pillarMesh.userData['isFemOverlay'] = true
            pillarMesh.userData['femSupportRole'] = 'fill'
            pillarMesh.raycast = NOOP_RAYCAST

            const edgeGeo = new EdgesGeometry(boxGeo)
            const dashMat = new LineDashedMaterial({
                color: supportPalette.dashColor,
                dashSize: 6,
                gapSize: 4,
                toneMapped: false
            })
            const dashedEdges = new LineSegments(edgeGeo, dashMat)
            dashedEdges.computeLineDistances()
            dashedEdges.position.set(hx, centerY, hz)
            dashedEdges.renderOrder = 36
            dashedEdges.userData['isFemOverlay'] = true
            dashedEdges.userData['femSupportRole'] = 'dash'
            dashedEdges.raycast = NOOP_RAYCAST

            supportHintGroup.add(pillarMesh)
            supportHintGroup.add(dashedEdges)
            overlayGroup.add(supportHintGroup)
        }
    }

    const ghostEntries = new Map<Mesh | LineSegments, GhostMaterialEntry>()

    const resolveTrueBaseMaterial = (obj: Mesh | LineSegments, entryPrev: Material | Material[]): Material | Material[] => {
        const weakOrig = getOriginalMaterial(obj)
        if (weakOrig && !isGhostMaterial(weakOrig)) {
            return weakOrig
        }
        const legacyOrig = obj.userData?.['originalMaterial']
        if (isMaterialOrArray(legacyOrig) && !isGhostMaterial(legacyOrig)) {
            return legacyOrig
        }
        return !isGhostMaterial(entryPrev) ? entryPrev : obj.material
    }

    const restoreGhostMaterials = () => {
        if (ghostEntries.size === 0) {
            return
        }
        for (const [obj, entry] of ghostEntries.entries()) {
            if (ACTIVE_GHOST_ENTRIES.get(obj) === entry) {
                ACTIVE_GHOST_ENTRIES.delete(obj)
            }
            const legacyOrig = obj.userData?.['originalMaterial']
            const legacyMatchesGhost = materialsMatch(legacyOrig, entry.ghost) || (isMaterialOrArray(legacyOrig) && isGhostMaterial(legacyOrig))
            const trueBase = resolveTrueBaseMaterial(obj, entry.prev)

            if (materialsMatch(obj.material, entry.ghost)) {
                obj.material = !isGhostMaterial(entry.prev) ? entry.prev : trueBase
                if (legacyMatchesGhost && obj.userData) {
                    delete obj.userData['originalMaterial']
                }
            } else if (isGhostCloneMaterial(obj.material, entry.ghost, entry.prev) || legacyMatchesGhost) {
                const ghostDerivedMat = obj.material
                const ghostDerivedSet = collectMaterialsIntoSet(ghostDerivedMat)
                if (obj instanceof Mesh) {
                    const currentMats = Array.isArray(ghostDerivedMat) ? ghostDerivedMat : [ghostDerivedMat]
                    const hasEmissive = isSelectionEmissiveMaterial(ghostDerivedMat)
                    const restoreSingle = (baseItem: Material, idx: number): Material => {
                        if (!(baseItem instanceof Material)) {
                            return baseItem
                        }
                        if (!hasEmissive) {
                            return baseItem
                        }
                        const cloned = baseItem.clone()
                        const srcItem = currentMats[idx] ?? currentMats[0]
                        if (cloned instanceof MeshStandardMaterial && srcItem instanceof MeshStandardMaterial) {
                            cloned.emissive.copy(srcItem.emissive)
                        }
                        return cloned
                    }
                    const restored = Array.isArray(trueBase)
                        ? trueBase.map((item, idx) => restoreSingle(item, idx))
                        : restoreSingle(trueBase, 0)

                    setOriginalMaterial(obj, trueBase)
                    if (obj.userData && 'originalMaterial' in obj.userData) {
                        delete obj.userData['originalMaterial']
                    }
                    obj.material = restored
                } else {
                    obj.material = trueBase
                    if (obj.userData && 'originalMaterial' in obj.userData) {
                        delete obj.userData['originalMaterial']
                    }
                }
                const protectedSet = collectMaterialsIntoSet(trueBase)
                collectMaterialsIntoSet(obj.material, protectedSet)
                collectMaterialsIntoSet(getOriginalMaterial(obj), protectedSet)
                for (const item of ghostDerivedSet) {
                    if (!protectedSet.has(item)) {
                        disposeMaterialOrList(item, protectedSet)
                    }
                }
            } else {
                if (isMaterialOrArray(legacyOrig) && !isGhostMaterial(legacyOrig)) {
                    const weakOrig = getOriginalMaterial(obj)
                    if (weakOrig !== legacyOrig) {
                        markSharedLDrawMaterial(legacyOrig)
                        setOriginalMaterial(obj, legacyOrig)
                    }
                }
                if (obj.userData && 'originalMaterial' in obj.userData) {
                    delete obj.userData['originalMaterial']
                }
            }

            const stillActiveProtected = collectMaterialsIntoSet(obj.material)
            collectMaterialsIntoSet(getOriginalMaterial(obj), stillActiveProtected)
            if (isMaterialOrArray(obj.userData?.['originalMaterial'])) {
                collectMaterialsIntoSet(obj.userData['originalMaterial'] as Material | Material[], stillActiveProtected)
            }
            disposeMaterialOrList(entry.ghost, stillActiveProtected)
        }
        ghostEntries.clear()
    }

    const applyGhostMaterials = (active: boolean) => {
        if (!active) {
            restoreGhostMaterials()
            return
        }
        if (ghostEntries.size > 0) {
            return
        }
        for (const child of targetModel.children) {
            if (!isEditableModelObject(child)) {
                continue
            }
            child.traverse(node => {
                if (node.name === FEM_OVERLAY_GROUP_NAME || node.userData?.['isFemOverlay'] || isDynamicGridObject(node)) {
                    return
                }
                if (node instanceof Mesh) {
                    const current = node.material
                    const prev = isGhostMaterial(current) ? (resolveNonGhostMaterial(node) ?? current) : current
                    if (!getOriginalMaterial(node)) {
                        const legacyOrig = node.userData?.['originalMaterial']
                        if (isMaterialOrArray(legacyOrig) && !isGhostMaterial(legacyOrig)) {
                            markSharedLDrawMaterial(legacyOrig)
                            setOriginalMaterial(node, legacyOrig)
                        } else if (!isGhostMaterial(prev) && !isSelectionEmissiveMaterial(prev) && hasValidMaterialSlot(prev)) {
                            if (hasLDrawMaterialCode(prev)) {
                                markSharedLDrawMaterial(prev)
                            }
                            setOriginalMaterial(node, prev)
                        }
                    }
                    const ghost = cloneGhostMaterialOrList(prev, false)
                    const entry: GhostMaterialEntry = { prev, ghost }
                    ghostEntries.set(node, entry)
                    ACTIVE_GHOST_ENTRIES.set(node, entry)
                    node.material = ghost
                } else if (node instanceof LineSegments && !(node instanceof GridHelper || node instanceof BoxHelper || isDynamicGridObject(node))) {
                    const current = node.material
                    if (isConditionalLineSegments(node) || hasGhostableLineMaterial(current)) {
                        const prev = isGhostMaterial(current) ? (resolveNonGhostMaterial(node) ?? current) : current
                        if (!getOriginalMaterial(node) && !isGhostMaterial(prev) && hasValidMaterialSlot(prev)) {
                            if (hasLDrawMaterialCode(prev)) {
                                markSharedLDrawMaterial(prev)
                            }
                            setOriginalMaterial(node, prev)
                        }
                        const ghost = cloneGhostMaterialOrList(prev, true)
                        const entry: GhostMaterialEntry = { prev, ghost }
                        ghostEntries.set(node, entry)
                        ACTIVE_GHOST_ENTRIES.set(node, entry)
                        node.material = ghost
                    }
                }
            })
        }
    }

    const syncEffectiveGhost = () => {
        applyGhostMaterials(!isDisposed && isOverlayVisible && isGhostEnabled)
    }

    ACTIVE_MODEL_RESTORERS.set(targetModel, restoreGhostMaterials)
    targetModel.add(overlayGroup)
    syncEffectiveGhost()

    return {
        group: overlayGroup,
        hasSupportHint: Boolean(supportHintGroup),
        updateWarpScale(warpScale: number) {
            if (isDisposed) {
                return
            }
            currentWarpScale = Math.max(0, warpScale)
            for (let i = 0; i < deformedPosLdu.length; i++) {
                deformedPosLdu[i] = basePosLdu[i] + currentWarpScale * dispLdu[i]
            }
            if (surfaceGeometry) {
                const posAttr = surfaceGeometry.getAttribute('position') as BufferAttribute | undefined
                if (posAttr) {
                    posAttr.needsUpdate = true
                    surfaceGeometry.computeBoundingBox()
                    surfaceGeometry.computeBoundingSphere()
                }
            }
            syncLineLayerPositions(subdivisionLayer, deformedPosLdu)
            syncLineLayerPositions(mainGridLayer, deformedPosLdu)
            updateMarkerTransforms(currentWarpScale)
        },
        setGhostMode(enabled: boolean) {
            if (isDisposed) {
                return
            }
            isGhostEnabled = enabled
            syncEffectiveGhost()
        },
        setVisible(visible: boolean) {
            if (isDisposed) {
                return
            }
            isOverlayVisible = visible
            overlayGroup.visible = visible
            syncEffectiveGhost()
        },
        setSupportHintVisible(visible: boolean) {
            if (isDisposed || !supportHintGroup) {
                return
            }
            supportHintGroup.visible = visible
        },
        setColorMode(colorMode: FemColorMode) {
            if (isDisposed || currentColorMode === colorMode) {
                return
            }
            currentColorMode = colorMode
            applyColorMode(colorMode)
        },
        setTheme(theme: ResolvedTheme) {
            if (isDisposed || currentTheme === theme) {
                return
            }
            currentTheme = theme
            syncFemOverlayTheme(overlayGroup, theme)
        },
        dispose() {
            if (isDisposed) {
                return
            }
            isDisposed = true
            restoreGhostMaterials()
            if (ACTIVE_MODEL_RESTORERS.get(targetModel) === restoreGhostMaterials) {
                ACTIVE_MODEL_RESTORERS.delete(targetModel)
            }
            if (overlayGroup.parent) {
                overlayGroup.parent.remove(overlayGroup)
            }
            disposeOverlayObjectTree(overlayGroup)
        }
    }
}
