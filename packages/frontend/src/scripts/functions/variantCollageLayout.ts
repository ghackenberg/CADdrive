import { Box3, BoxGeometry, EdgesGeometry, Group, LineBasicMaterial, LineSegments, Material, Matrix4, Mesh, Object3D, PerspectiveCamera, Vector3 } from 'three'

import {
    CustomLDrawDocument,
    CustomLDrawModel,
    deriveUvrVariant,
    parseUvrModel
} from 'productboard-ldraw'

import { humanizeUvrIdentifier } from './plainLabels'
import { getInitialResolvedTheme, ResolvedTheme } from '../contexts/Theme'

export const VARIANT_COLLAGE_GROUP_FLAG = 'isVariantCollage'
export const VARIANT_COLLAGE_OVERLAY_FLAG = 'isVariantCollageOverlay'
export const VARIANT_COLLAGE_OVERLAY_NAME = '__variant_collage_overlay__'
export const VARIANT_COLLAGE_BOX_PRIMARY_COLOR = 0x2563eb
export const VARIANT_COLLAGE_BOX_COMPARE_COLOR = 0x16a34a
export const VARIANT_COLLAGE_BOX_DARK_PRIMARY_COLOR = 0x60a5fa
export const VARIANT_COLLAGE_BOX_DARK_COMPARE_COLOR = 0x4ade80

export function getVariantCollageOverlayColor(
    role: 'primary' | 'compare',
    theme: ResolvedTheme = getInitialResolvedTheme()
): number {
    if (theme === 'dark') {
        return role === 'compare' ? VARIANT_COLLAGE_BOX_DARK_COMPARE_COLOR : VARIANT_COLLAGE_BOX_DARK_PRIMARY_COLOR
    }
    return role === 'compare' ? VARIANT_COLLAGE_BOX_COMPARE_COLOR : VARIANT_COLLAGE_BOX_PRIMARY_COLOR
}

export function updateVariantCollageOverlayColor(
    overlay: Object3D | null | undefined,
    color: number
): boolean {
    if (!overlay) {
        return false
    }
    let updated = false
    const sharedMat = overlay.userData?.['sharedOverlayMaterial']
    const selectedMat = overlay.userData?.['selectedOverlayMaterial']
    if (sharedMat instanceof LineBasicMaterial) {
        sharedMat.color.setHex(color)
        sharedMat.needsUpdate = true
        updated = true
    }
    overlay.traverse(node => {
        if (node instanceof LineSegments && node.material instanceof LineBasicMaterial && node.material !== sharedMat && node.material !== selectedMat) {
            node.material.color.setHex(color)
            node.material.needsUpdate = true
            updated = true
        }
    })
    return updated
}

export interface VariantCollageBoxBounds extends PlacedVariantBounds {
    padMinX: number
    padMaxX: number
    padMinY: number
    padMaxY: number
    padMinZ: number
    padMaxZ: number
}

export interface CollageBoxBounds3D {
    minX: number
    maxX: number
    minY: number
    maxY: number
    minZ: number
    maxZ: number
}

export interface CollageCameraPlacement {
    target: [number, number, number]
    position: [number, number, number]
    near: number
    far: number
}

export interface ProjectedVariantLabelInput {
    index: number
    anchorX: number
    anchorY: number
    width: number
    height: number
}

export interface ResolvedVariantLabelPosition {
    index: number
    centerX: number
    centerY: number
    left: number
    top: number
    right: number
    bottom: number
}

export interface ResolveVariantLabelOptions {
    gapAboveAnchor?: number
    gapX?: number
    gapY?: number
    edgePadding?: number
    iterations?: number
}

export interface VariantCollageEntry {
    id: string
    name: string
    displayName: string
    submodelName: string
    requiredFeatures: string[]
    derivedDocument: CustomLDrawDocument
}

export interface CollageGroupInput {
    id: string
    name: string
    displayName: string
    group: Group
}

export interface PlacedVariantBounds {
    id: string
    name: string
    displayName: string
    minX: number
    maxX: number
    minY: number
    maxY: number
    minZ: number
    maxZ: number
    width: number
    height: number
    depth: number
}

export interface CollageLayoutResult {
    cols: number
    rows: number
    gap: number
    placed: PlacedVariantBounds[]
    totalBounds: {
        minX: number
        maxX: number
        minY: number
        maxY: number
        minZ: number
        maxZ: number
    }
}

export function deriveAllUvrVariantEntries(input: CustomLDrawModel | string): VariantCollageEntry[] {
    const uvrModel = parseUvrModel(input)
    if (!uvrModel.isUvrModel || uvrModel.configurations.length < 2) {
        return []
    }

    const entries: VariantCollageEntry[] = []
    for (const cfg of uvrModel.configurations) {
        const rawName = (cfg.name || '').trim()
        if (!rawName) {
            continue
        }
        const displayName = humanizeUvrIdentifier(rawName) || rawName
        const derivation = deriveUvrVariant(uvrModel, cfg.id, { allowInvalid: true })
        entries.push({
            id: cfg.id,
            name: rawName,
            displayName,
            submodelName: cfg.submodelName,
            requiredFeatures: [...cfg.requiredFeatures],
            derivedDocument: derivation.derivedDocument
        })
    }

    return entries.length >= 2 ? entries : []
}

interface MeasuredVariantGroup {
    item: CollageGroupInput
    empty: boolean
    center: Vector3
    minY: number
    width: number
    height: number
    depth: number
    targetX: number
    targetZ: number
}

export function arrangeVariantCollageGroups(items: CollageGroupInput[]): CollageLayoutResult {
    const count = items.length
    if (count === 0) {
        return {
            cols: 0,
            rows: 0,
            gap: 0,
            placed: [],
            totalBounds: {
                minX: 0,
                maxX: 0,
                minY: 0,
                maxY: 0,
                minZ: 0,
                maxZ: 0
            }
        }
    }

    const measured: MeasuredVariantGroup[] = items.map(item => {
        item.group.position.set(0, 0, 0)
        item.group.updateMatrixWorld(true)
        const box = new Box3().setFromObject(item.group)
        if (box.isEmpty()) {
            return {
                item,
                empty: true,
                center: new Vector3(0, 10, 0),
                minY: 0,
                width: 40,
                height: 20,
                depth: 40,
                targetX: 0,
                targetZ: 0
            }
        }
        const size = box.getSize(new Vector3())
        const center = box.getCenter(new Vector3())
        return {
            item,
            empty: false,
            center,
            minY: box.min.y,
            width: Math.max(size.x, 1),
            height: Math.max(size.y, 1),
            depth: Math.max(size.z, 1),
            targetX: 0,
            targetZ: 0
        }
    })

    const cols = count <= 2 ? count : Math.ceil(Math.sqrt(count))
    const rows = Math.ceil(count / cols)
    const maxFootprint = measured.reduce((maxVal, entry) => Math.max(maxVal, entry.width, entry.depth), 40)
    const gap = Math.max(32, maxFootprint * 0.35)

    const colWidths = new Array<number>(cols).fill(0)
    const rowDepths = new Array<number>(rows).fill(0)

    measured.forEach((entry, index) => {
        const row = Math.floor(index / cols)
        const col = index % cols
        colWidths[col] = Math.max(colWidths[col], entry.width)
        rowDepths[row] = Math.max(rowDepths[row], entry.depth)
    })

    const totalColWidth = colWidths.reduce((sum, w) => sum + w, 0) + gap * Math.max(0, cols - 1)
    const totalRowDepth = rowDepths.reduce((sum, d) => sum + d, 0) + gap * Math.max(0, rows - 1)

    const colCenterX: number[] = []
    let cursorX = -totalColWidth / 2
    for (let col = 0; col < cols; col++) {
        colCenterX.push(cursorX + colWidths[col] / 2)
        cursorX += colWidths[col] + gap
    }

    const rowCenterZ: number[] = []
    let cursorZ = -totalRowDepth / 2
    for (let row = 0; row < rows; row++) {
        rowCenterZ.push(cursorZ + rowDepths[row] / 2)
        cursorZ += rowDepths[row] + gap
    }

    for (let row = 0; row < rows; row++) {
        const startIdx = row * cols
        const rowSlice = measured.slice(startIdx, startIdx + cols)
        if (rowSlice.length === cols) {
            rowSlice.forEach((entry, col) => {
                entry.targetX = colCenterX[col]
                entry.targetZ = rowCenterZ[row]
            })
        } else {
            const rowWidth = rowSlice.reduce((sum, entry) => sum + entry.width, 0) + gap * Math.max(0, rowSlice.length - 1)
            let rowCursorX = -rowWidth / 2
            for (const entry of rowSlice) {
                entry.targetX = rowCursorX + entry.width / 2
                entry.targetZ = rowCenterZ[row]
                rowCursorX += entry.width + gap
            }
        }
    }

    let overallMinX = Infinity
    let overallMaxX = -Infinity
    let overallMinZ = Infinity
    let overallMaxZ = -Infinity

    for (const entry of measured) {
        const halfW = entry.width / 2
        const halfD = entry.depth / 2
        overallMinX = Math.min(overallMinX, entry.targetX - halfW)
        overallMaxX = Math.max(overallMaxX, entry.targetX + halfW)
        overallMinZ = Math.min(overallMinZ, entry.targetZ - halfD)
        overallMaxZ = Math.max(overallMaxZ, entry.targetZ + halfD)
    }

    const shiftX = Number.isFinite(overallMinX) ? -(overallMinX + overallMaxX) / 2 : 0
    const shiftZ = Number.isFinite(overallMinZ) ? -(overallMinZ + overallMaxZ) / 2 : 0

    let totalMinX = Infinity
    let totalMaxX = -Infinity
    let totalMinY = Infinity
    let totalMaxY = -Infinity
    let totalMinZ = Infinity
    let totalMaxZ = -Infinity

    const placed: PlacedVariantBounds[] = measured.map(entry => {
        const finalTargetX = entry.targetX + shiftX
        const finalTargetZ = entry.targetZ + shiftZ
        entry.item.group.position.set(
            finalTargetX - entry.center.x,
            -entry.minY,
            finalTargetZ - entry.center.z
        )
        entry.item.group.updateMatrixWorld(true)

        let minX = finalTargetX - entry.width / 2
        let maxX = finalTargetX + entry.width / 2
        let minY = 0
        let maxY = entry.height
        let minZ = finalTargetZ - entry.depth / 2
        let maxZ = finalTargetZ + entry.depth / 2

        if (!entry.empty) {
            const finalBox = new Box3().setFromObject(entry.item.group)
            if (!finalBox.isEmpty()) {
                minX = finalBox.min.x
                maxX = finalBox.max.x
                minY = finalBox.min.y
                maxY = finalBox.max.y
                minZ = finalBox.min.z
                maxZ = finalBox.max.z
            }
        }

        totalMinX = Math.min(totalMinX, minX)
        totalMaxX = Math.max(totalMaxX, maxX)
        totalMinY = Math.min(totalMinY, minY)
        totalMaxY = Math.max(totalMaxY, maxY)
        totalMinZ = Math.min(totalMinZ, minZ)
        totalMaxZ = Math.max(totalMaxZ, maxZ)

        return {
            id: entry.item.id,
            name: entry.item.name,
            displayName: entry.item.displayName,
            minX,
            maxX,
            minY,
            maxY,
            minZ,
            maxZ,
            width: maxX - minX,
            height: maxY - minY,
            depth: maxZ - minZ
        }
    })

    return {
        cols,
        rows,
        gap,
        placed,
        totalBounds: {
            minX: totalMinX,
            maxX: totalMaxX,
            minY: totalMinY,
            maxY: totalMaxY,
            minZ: totalMinZ,
            maxZ: totalMaxZ
        }
    }
}

export function isVariantCollageGroup(object: Object3D | null | undefined): boolean {
    return Boolean(object?.userData?.[VARIANT_COLLAGE_GROUP_FLAG])
}

export function isVariantCollageOverlay(object: Object3D | null | undefined): boolean {
    return Boolean(object && (object.name === VARIANT_COLLAGE_OVERLAY_NAME || object.userData?.[VARIANT_COLLAGE_OVERLAY_FLAG]))
}

export function computeVariantBoxBounds(bounds: PlacedVariantBounds): VariantCollageBoxBounds {
    const minSpan = Math.min(Math.max(bounds.width, 1), Math.max(bounds.depth, 1))
    const padXZ = Math.max(4, Math.min(10, minSpan * 0.08))
    const padTop = Math.max(4, Math.min(10, Math.max(bounds.height, 1) * 0.12))
    const padBottom = 1
    return {
        ...bounds,
        padMinX: bounds.minX - padXZ,
        padMaxX: bounds.maxX + padXZ,
        padMinY: bounds.minY - padBottom,
        padMaxY: bounds.maxY + padTop,
        padMinZ: bounds.minZ - padXZ,
        padMaxZ: bounds.maxZ + padXZ
    }
}

export function getVariantCollageLayout(object: Object3D | null | undefined): PlacedVariantBounds[] {
    if (!isVariantCollageGroup(object)) {
        return []
    }
    const raw = object?.userData?.['variantLayout']
    return Array.isArray(raw) ? (raw as PlacedVariantBounds[]) : []
}

export function getVariantCollageBoxBounds(object: Object3D | null | undefined): VariantCollageBoxBounds[] {
    return getVariantCollageLayout(object).map(computeVariantBoxBounds)
}

const noopOverlayRaycast = () => {
    // Non-interactive variant collage bounding-box overlay
}

export function buildVariantCollageOverlay(
    model: Object3D | null | undefined,
    options?: { color?: number; opacity?: number; theme?: ResolvedTheme }
): Group | null {
    const boxes = getVariantCollageBoxBounds(model)
    if (boxes.length === 0) {
        return null
    }

    const color = options?.color ?? getVariantCollageOverlayColor('primary', options?.theme)
    const opacity = options?.opacity ?? 0.68

    const overlayGroup = new Group()
    overlayGroup.name = VARIANT_COLLAGE_OVERLAY_NAME
    overlayGroup.userData[VARIANT_COLLAGE_OVERLAY_FLAG] = true
    overlayGroup.raycast = noopOverlayRaycast

    const sharedLineMaterial = new LineBasicMaterial({
        color,
        transparent: true,
        opacity,
        depthWrite: false
    })
    overlayGroup.userData['sharedOverlayMaterial'] = sharedLineMaterial

    for (const bounds of boxes) {
        const width = Math.max(bounds.padMaxX - bounds.padMinX, 1)
        const height = Math.max(bounds.padMaxY - bounds.padMinY, 1)
        const depth = Math.max(bounds.padMaxZ - bounds.padMinZ, 1)
        const boxGeo = new BoxGeometry(width, height, depth)
        const edgesGeo = new EdgesGeometry(boxGeo)
        boxGeo.dispose()

        const wireframe = new LineSegments(edgesGeo, sharedLineMaterial)
        wireframe.name = ''
        wireframe.position.set(
            (bounds.padMinX + bounds.padMaxX) * 0.5,
            (bounds.padMinY + bounds.padMaxY) * 0.5,
            (bounds.padMinZ + bounds.padMaxZ) * 0.5
        )
        wireframe.userData[VARIANT_COLLAGE_OVERLAY_FLAG] = true
        wireframe.userData['variantId'] = bounds.id
        wireframe.userData['variantName'] = bounds.name
        wireframe.userData['variantDisplayName'] = bounds.displayName
        wireframe.raycast = noopOverlayRaycast
        overlayGroup.add(wireframe)
    }

    if (model) {
        model.updateMatrixWorld(true)
        overlayGroup.position.copy(model.position)
        overlayGroup.rotation.copy(model.rotation)
        overlayGroup.scale.copy(model.scale)
    }
    overlayGroup.updateMatrixWorld(true)
    return overlayGroup
}

export function disposeVariantCollageOverlay(overlay: Object3D | null | undefined): void {
    if (!overlay) {
        return
    }
    const materials = new Set<Material>()
    const sharedMat = overlay.userData?.['sharedOverlayMaterial']
    if (sharedMat instanceof Material) {
        materials.add(sharedMat)
    }
    const selectedMat = overlay.userData?.['selectedOverlayMaterial']
    if (selectedMat instanceof Material) {
        materials.add(selectedMat)
    }
    overlay.traverse(node => {
        if (node instanceof LineSegments || node instanceof Mesh) {
            node.geometry?.dispose()
            const mat = node.material
            if (Array.isArray(mat)) {
                for (const item of mat) {
                    if (item instanceof Material) {
                        materials.add(item)
                    }
                }
            } else if (mat instanceof Material) {
                materials.add(mat)
            }
        }
    })
    for (const mat of materials) {
        mat.dispose()
    }
    if (overlay.parent) {
        overlay.parent.remove(overlay)
    }
    overlay.clear()
}

function clampValue(value: number, min: number, max: number): number {
    return value < min ? min : (value > max ? max : value)
}

export function computeCollageCameraPlacement(
    bounds: CollageBoxBounds3D,
    aspect: number,
    fovDeg = 45
): CollageCameraPlacement {
    const cx = (bounds.minX + bounds.maxX) * 0.5
    const cy = (bounds.minY + bounds.maxY) * 0.5
    const cz = (bounds.minZ + bounds.maxZ) * 0.5

    // Steeper 3/4 view separates multi-row collage bounds cleanly on screen while preserving 3D depth.
    const dir = new Vector3(-0.65, 1.25, 1.55).normalize()
    const forward = dir.clone().negate()
    const right = new Vector3().crossVectors(forward, new Vector3(0, 1, 0)).normalize()
    const camUp = new Vector3().crossVectors(right, forward).normalize()

    const safeAspect = Number.isFinite(aspect) && aspect > 0.05 ? aspect : 1
    const safeFov = Number.isFinite(fovDeg) && fovDeg > 1 && fovDeg < 179 ? fovDeg : 45
    const tanHalfV = Math.tan((safeFov * Math.PI) / 360)
    const tanHalfH = tanHalfV * safeAspect

    const fillX = 0.78
    const fillY = 0.64

    const xs = [bounds.minX, bounds.maxX]
    const ys = [bounds.minY, bounds.maxY]
    const zs = [bounds.minZ, bounds.maxZ]

    let dist = 80
    for (const x of xs) {
        for (const y of ys) {
            for (const z of zs) {
                const rx = x - cx
                const ry = y - cy
                const rz = z - cz
                const px = rx * right.x + ry * right.y + rz * right.z
                const py = rx * camUp.x + ry * camUp.y + rz * camUp.z
                const pz = rx * dir.x + ry * dir.y + rz * dir.z
                const needX = pz + Math.abs(px) / (fillX * tanHalfH)
                const needY = pz + Math.abs(py) / (fillY * tanHalfV)
                if (Number.isFinite(needX) && needX > dist) {
                    dist = needX
                }
                if (Number.isFinite(needY) && needY > dist) {
                    dist = needY
                }
            }
        }
    }

    const finalDist = Number.isFinite(dist) && dist > 10 ? dist : 120
    const near = Math.max(0.5, finalDist * 0.01)
    const far = Math.max(10000, finalDist * 20)

    return {
        target: [cx, cy, cz],
        position: [cx + dir.x * finalDist, cy + dir.y * finalDist, cz + dir.z * finalDist],
        near,
        far
    }
}

interface LabelSolveNode {
    index: number
    w: number
    h: number
    idealCx: number
    idealCy: number
    minCx: number
    maxCx: number
    minCy: number
    maxCy: number
    cx: number
    cy: number
}

function pushNodesAlongAxis(
    a: LabelSolveNode,
    b: LabelSolveNode,
    axis: 'x' | 'y',
    dir: number,
    push: number
): void {
    const half = push * 0.5
    if (axis === 'y') {
        const nextA = clampValue(a.cy - dir * half, a.minCy, a.maxCy)
        const nextB = clampValue(b.cy + dir * half, b.minCy, b.maxCy)
        const shortfallA = half - Math.abs(nextA - a.cy)
        const shortfallB = half - Math.abs(nextB - b.cy)
        a.cy = clampValue(nextA - dir * shortfallB, a.minCy, a.maxCy)
        b.cy = clampValue(nextB + dir * shortfallA, b.minCy, b.maxCy)
    } else {
        const nextA = clampValue(a.cx - dir * half, a.minCx, a.maxCx)
        const nextB = clampValue(b.cx + dir * half, b.minCx, b.maxCx)
        const shortfallA = half - Math.abs(nextA - a.cx)
        const shortfallB = half - Math.abs(nextB - b.cx)
        a.cx = clampValue(nextA - dir * shortfallB, a.minCx, a.maxCx)
        b.cx = clampValue(nextB + dir * shortfallA, b.minCx, b.maxCx)
    }
}

export function resolveVariantLabelPositions(
    items: ProjectedVariantLabelInput[],
    containerWidth: number,
    containerHeight: number,
    options?: ResolveVariantLabelOptions
): ResolvedVariantLabelPosition[] {
    if (items.length === 0 || containerWidth <= 0 || containerHeight <= 0) {
        return []
    }

    const gapAboveAnchor = options?.gapAboveAnchor ?? 8
    const gapX = options?.gapX ?? 6
    const gapY = options?.gapY ?? 4
    const edgePadding = options?.edgePadding ?? 6
    const iterations = options?.iterations ?? 32

    const nodes: LabelSolveNode[] = items.map(item => {
        const w = Math.max(1, item.width)
        const h = Math.max(1, item.height)
        const minCx = Math.min(containerWidth * 0.5, edgePadding + w * 0.5)
        const maxCx = Math.max(minCx, containerWidth - edgePadding - w * 0.5)
        const minCy = Math.min(containerHeight * 0.5, edgePadding + h * 0.5)
        const maxCy = Math.max(minCy, containerHeight - edgePadding - h * 0.5)
        const idealCx = clampValue(item.anchorX, minCx, maxCx)
        const idealCy = clampValue(item.anchorY - gapAboveAnchor - h * 0.5, minCy, maxCy)
        return {
            index: item.index,
            w,
            h,
            idealCx,
            idealCy,
            minCx,
            maxCx,
            minCy,
            maxCy,
            cx: idealCx,
            cy: idealCy
        }
    })

    nodes.sort((a, b) => (a.idealCy - b.idealCy) || (a.idealCx - b.idealCx) || (a.index - b.index))

    for (let iter = 0; iter < iterations; iter++) {
        if (iter > 0 && iter < 8) {
            const spring = 0.14
            for (const node of nodes) {
                node.cx = clampValue(node.cx + (node.idealCx - node.cx) * spring, node.minCx, node.maxCx)
                node.cy = clampValue(node.cy + (node.idealCy - node.cy) * spring, node.minCy, node.maxCy)
            }
        }

        for (let i = 0; i < nodes.length; i++) {
            const a = nodes[i]
            for (let j = i + 1; j < nodes.length; j++) {
                const b = nodes[j]
                const reqDx = (a.w + b.w) * 0.5 + gapX
                const reqDy = (a.h + b.h) * 0.5 + gapY
                const dx = b.cx - a.cx
                const dy = b.cy - a.cy
                const overlapX = reqDx - Math.abs(dx)
                const overlapY = reqDy - Math.abs(dy)
                if (overlapX <= 0 || overlapY <= 0) {
                    continue
                }

                const dirY = dy > 0.01
                    ? 1
                    : dy < -0.01
                        ? -1
                        : (b.idealCy > a.idealCy + 0.01 ? 1 : (b.idealCy < a.idealCy - 0.01 ? -1 : (b.index >= a.index ? 1 : -1)))
                const dirX = dx > 0.01
                    ? 1
                    : dx < -0.01
                        ? -1
                        : (b.idealCx > a.idealCx + 0.01 ? 1 : (b.idealCx < a.idealCx - 0.01 ? -1 : (b.index >= a.index ? 1 : -1)))

                if (overlapY <= overlapX) {
                    pushNodesAlongAxis(a, b, 'y', dirY, overlapY + 0.5)
                    if (Math.abs(b.cy - a.cy) < reqDy - 0.1) {
                        const remX = reqDx - Math.abs(b.cx - a.cx)
                        if (remX > 0) {
                            pushNodesAlongAxis(a, b, 'x', dirX, remX + 0.5)
                        }
                    }
                } else {
                    pushNodesAlongAxis(a, b, 'x', dirX, overlapX + 0.5)
                    if (Math.abs(b.cx - a.cx) < reqDx - 0.1) {
                        const remY = reqDy - Math.abs(b.cy - a.cy)
                        if (remY > 0) {
                            pushNodesAlongAxis(a, b, 'y', dirY, remY + 0.5)
                        }
                    }
                }
            }
        }
    }

    return nodes
        .map(node => ({
            index: node.index,
            centerX: node.cx,
            centerY: node.cy,
            left: node.cx - node.w * 0.5,
            top: node.cy - node.h * 0.5,
            right: node.cx + node.w * 0.5,
            bottom: node.cy + node.h * 0.5
        }))
        .sort((a, b) => a.index - b.index)
}

export interface ProjectedVariantBoxAnchor {
    index: number
    bounds: VariantCollageBoxBounds
    anchorX: number
    anchorY: number
}

export interface CompactVariantLabelMetrics {
    fontSize: number
    pillHeight: number
    maxPillWidth: number
    paddingX: number
    gapAboveAnchor: number
    gapX: number
    gapY: number
    edgePadding: number
}

export function projectVariantBoxAnchors(
    boundsList: VariantCollageBoxBounds[],
    matrixWorld: Matrix4,
    camera: PerspectiveCamera,
    width: number,
    height: number
): ProjectedVariantBoxAnchor[] {
    if (boundsList.length === 0 || width <= 0 || height <= 0) {
        return []
    }

    const vec = new Vector3()
    const projected: ProjectedVariantBoxAnchor[] = []

    for (let i = 0; i < boundsList.length; i++) {
        const b = boundsList[i]
        const xs = [b.padMinX, b.padMaxX]
        const ys = [b.padMinY, b.padMaxY]
        const zs = [b.padMinZ, b.padMaxZ]

        let minNdcX = Infinity
        let maxNdcX = -Infinity
        let minNdcY = Infinity
        let maxNdcY = -Infinity
        let anyInFront = false

        for (const x of xs) {
            for (const y of ys) {
                for (const z of zs) {
                    vec.set(x, y, z).applyMatrix4(matrixWorld).project(camera)
                    if (Number.isFinite(vec.x) && Number.isFinite(vec.y) && Number.isFinite(vec.z)) {
                        if (vec.z >= -1 && vec.z <= 1) {
                            anyInFront = true
                        }
                        if (vec.x < minNdcX) minNdcX = vec.x
                        if (vec.x > maxNdcX) maxNdcX = vec.x
                        if (vec.y < minNdcY) minNdcY = vec.y
                        if (vec.y > maxNdcY) maxNdcY = vec.y
                    }
                }
            }
        }

        const inViewport =
            anyInFront &&
            Number.isFinite(minNdcX) &&
            maxNdcX >= -1.2 &&
            minNdcX <= 1.2 &&
            maxNdcY >= -1.2 &&
            minNdcY <= 1.2

        if (!inViewport) {
            continue
        }

        const avgNdcX = (minNdcX + maxNdcX) * 0.5
        const anchorX = ((avgNdcX + 1) * 0.5) * width
        const anchorY = ((1 - maxNdcY) * 0.5) * height

        projected.push({
            index: i,
            bounds: b,
            anchorX,
            anchorY
        })
    }

    return projected
}

export function getCompactVariantLabelMetrics(
    variantCount: number,
    canvasWidth = 480
): CompactVariantLabelMetrics {
    const scale = Number.isFinite(canvasWidth) && canvasWidth > 0 ? canvasWidth / 480 : 1
    let baseFontSize = 34
    let basePillHeight = 46
    let baseMaxPillWidth = 220

    if (variantCount === 3) {
        baseFontSize = 30
        basePillHeight = 42
        baseMaxPillWidth = 204
    } else if (variantCount === 4) {
        baseFontSize = 28
        basePillHeight = 40
        baseMaxPillWidth = 196
    } else if (variantCount >= 5 && variantCount <= 6) {
        baseFontSize = 25
        basePillHeight = 36
        baseMaxPillWidth = 152
    } else if (variantCount >= 7 && variantCount <= 9) {
        baseFontSize = 22
        basePillHeight = 32
        baseMaxPillWidth = 144
    } else if (variantCount > 9) {
        baseFontSize = 18
        basePillHeight = 28
        baseMaxPillWidth = 112
    }

    const fontSize = Math.max(10, Math.round(baseFontSize * scale))
    const pillHeight = Math.max(14, Math.round(basePillHeight * scale))
    const maxPillWidth = Math.max(pillHeight, Math.round(baseMaxPillWidth * scale))
    const paddingX = Math.max(6, Math.round(fontSize * 0.44))

    return {
        fontSize,
        pillHeight,
        maxPillWidth,
        paddingX,
        gapAboveAnchor: Math.max(3, Math.round(8 * scale)),
        gapX: Math.max(2, Math.round(6 * scale)),
        gapY: Math.max(2, Math.round(6 * scale)),
        edgePadding: Math.max(3, Math.round(6 * scale))
    }
}
