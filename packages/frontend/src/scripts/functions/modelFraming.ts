import {
    Box3,
    BoxHelper,
    BufferAttribute,
    GridHelper,
    Group,
    InstancedMesh,
    Line,
    LineBasicMaterial,
    Matrix4,
    Mesh,
    Object3D,
    PerspectiveCamera,
    Points,
    Vector3
} from 'three'
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls'

import { isConditionalLineSegments, isEditableModelObject, removeGridHelpers } from 'productboard-ldraw'

import { FEM_OVERLAY_GROUP_NAME } from './femOverlay'
import { isVariantCollageOverlay, VARIANT_COLLAGE_OVERLAY_NAME } from './variantCollageLayout'
import { getInitialResolvedTheme, ResolvedTheme } from '../contexts/Theme'

export const EDITOR_GRID_Y_OFFSET = 0.08
export const EDITOR_GRID_OPACITY = 0.78
export const DARK_EDITOR_GRID_OPACITY = 0.30
export const DEFAULT_EMPTY_GRID_SPEC = { size: 240, divisions: 12 } as const

export function getEditorGridOpacity(theme: ResolvedTheme = getInitialResolvedTheme()): number {
    return theme === 'dark' ? DARK_EDITOR_GRID_OPACITY : EDITOR_GRID_OPACITY
}
export const DYNAMIC_GRID_GROUP_NAME = '__dynamic_grid__'
export const COMPARE_OUTLINE_GROUP_NAME = '__compare_outline__'

export const DEFAULT_CAMERA_VIEW_DIRECTION = new Vector3(-2.3, 1, 2).normalize()
export const DEFAULT_EMPTY_CAMERA_TARGET: [number, number, number] = [0, 0, 0]
export const DEFAULT_EMPTY_CAMERA_POSITION: [number, number, number] = [-230, 100, 200]
export const DEFAULT_CAMERA_FILL_X = 0.80
export const DEFAULT_CAMERA_FILL_Y = 0.80
export const DEFAULT_DEGENERATE_CAMERA_DISTANCE = Math.hypot(-2.3, 1, 2)

export type CameraOrbitLike = Pick<OrbitControls, 'target0' | 'position0' | 'reset'> & Partial<Pick<OrbitControls, 'enableDamping'>>

export interface BoxCameraPlacementOptions {
    aspect?: number
    fovDeg?: number
    fillX?: number
    fillY?: number
    direction?: Vector3
    minDistance?: number
}

export interface BoxCameraPlacement {
    target: [number, number, number]
    position: [number, number, number]
    near: number
    far: number
    distance: number
}

export interface EditorGridSpec {
    size: number
    divisions: number
}

type InstancedMeshWithBounds = InstancedMesh & {
    boundingBox?: Box3 | null
    computeBoundingBox?: () => void
}

/**
 * Returns true if all three coordinates of the vector are finite numbers.
 */
export function isFiniteVector3(vector: Pick<Vector3, 'x' | 'y' | 'z'> | null | undefined): boolean {
    return Boolean(
        vector &&
        Number.isFinite(vector.x) &&
        Number.isFinite(vector.y) &&
        Number.isFinite(vector.z)
    )
}

/**
 * Returns true for non-empty bounding boxes whose min and max corners are strictly finite.
 */
export function isFiniteBox(box: Box3 | null | undefined): box is Box3 {
    return Boolean(
        box &&
        !box.isEmpty() &&
        isFiniteVector3(box.min) &&
        isFiniteVector3(box.max)
    )
}

/**
 * Returns true for dynamic background grid containers and their child fill/line meshes.
 */
export function isDynamicGridObject(node: Object3D | null | undefined): boolean {
    return Boolean(
        node && (
            node.name === DYNAMIC_GRID_GROUP_NAME ||
            node.userData?.['isDynamicGrid'] ||
            node.userData?.['isBackgroundGrid']
        )
    )
}

/**
 * Returns true for Compare outline helper groups generated for unchanged meshes.
 */
export function isCompareOutlineObject(node: Object3D | null | undefined): boolean {
    return Boolean(
        node && (
            node.name === COMPARE_OUTLINE_GROUP_NAME ||
            node.userData?.['isCompareOutline']
        )
    )
}

/**
 * Returns true for helper, gizmo, overlay, or hidden nodes that must not affect camera framing.
 */
export function isIgnoredFramingObject(node: Object3D): boolean {
    if (!node.visible) {
        return true
    }
    if (isDynamicGridObject(node)) {
        return true
    }
    if (node instanceof GridHelper || node instanceof BoxHelper) {
        return true
    }
    if (node.name === 'manipulator' || node.name === 'box') {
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

function accumulateContentBox(node: Object3D, targetBox: Box3, scratchBox: Box3): void {
    if (isIgnoredFramingObject(node)) {
        return
    }
    if (node instanceof InstancedMesh && node.geometry) {
        if (node.count > 0) {
            const instanced = node as InstancedMeshWithBounds
            if (instanced.boundingBox == null && typeof instanced.computeBoundingBox === 'function') {
                instanced.computeBoundingBox()
            }
            const localBox = instanced.boundingBox
            if (isFiniteBox(localBox)) {
                scratchBox.copy(localBox).applyMatrix4(node.matrixWorld)
                if (isFiniteBox(scratchBox)) {
                    targetBox.union(scratchBox)
                }
            } else {
                const geometry = node.geometry
                if (geometry.boundingBox === null) {
                    geometry.computeBoundingBox()
                }
                if (isFiniteBox(geometry.boundingBox)) {
                    const instanceMatrix = new Matrix4()
                    const worldInstanceMatrix = new Matrix4()
                    for (let i = 0; i < node.count; i++) {
                        node.getMatrixAt(i, instanceMatrix)
                        worldInstanceMatrix.multiplyMatrices(node.matrixWorld, instanceMatrix)
                        scratchBox.copy(geometry.boundingBox).applyMatrix4(worldInstanceMatrix)
                        if (isFiniteBox(scratchBox)) {
                            targetBox.union(scratchBox)
                        }
                    }
                }
            }
        }
    } else if ((node instanceof Mesh || node instanceof Points || (node instanceof Line && !isConditionalLineSegments(node))) && node.geometry) {
        const geometry = node.geometry
        if (geometry.boundingBox === null) {
            geometry.computeBoundingBox()
        }
        if (isFiniteBox(geometry.boundingBox)) {
            scratchBox.copy(geometry.boundingBox).applyMatrix4(node.matrixWorld)
            if (isFiniteBox(scratchBox)) {
                targetBox.union(scratchBox)
            }
        }
    }
    for (const child of node.children) {
        accumulateContentBox(child, targetBox, scratchBox)
    }
}

/**
 * Computes the world-space bounding box of visible model content, excluding grids, gizmos, overlays, and conditional lines.
 */
export function computeModelContentBox(root: Object3D | null | undefined): Box3 {
    const box = new Box3()
    if (!root) {
        return box
    }
    if (root.parent) {
        root.parent.updateWorldMatrix(true, false)
    }
    root.updateMatrixWorld(true)
    const scratchBox = new Box3()
    accumulateContentBox(root, box, scratchBox)
    if (!isFiniteBox(box)) {
        return new Box3()
    }
    return box
}

/**
 * Computes perspective camera placement (target, position, near, far) so all 8 bounding-box corners
 * fit within the configured horizontal and vertical viewport fill fractions.
 */
export function computeBoxCameraPlacement(
    box: Box3 | null | undefined,
    options?: BoxCameraPlacementOptions
): BoxCameraPlacement {
    if (!isFiniteBox(box)) {
        return {
            target: [...DEFAULT_EMPTY_CAMERA_TARGET],
            position: [...DEFAULT_EMPTY_CAMERA_POSITION],
            near: 1,
            far: 10000,
            distance: Math.hypot(...DEFAULT_EMPTY_CAMERA_POSITION)
        }
    }

    const center = box.getCenter(new Vector3())
    const size = box.getSize(new Vector3())
    if (!isFiniteVector3(center) || !isFiniteVector3(size)) {
        return {
            target: [...DEFAULT_EMPTY_CAMERA_TARGET],
            position: [...DEFAULT_EMPTY_CAMERA_POSITION],
            near: 1,
            far: 10000,
            distance: Math.hypot(...DEFAULT_EMPTY_CAMERA_POSITION)
        }
    }

    const rawAspect = options?.aspect
    const safeAspect = typeof rawAspect === 'number' && Number.isFinite(rawAspect) && rawAspect > 0
        ? Math.max(0.05, rawAspect)
        : 1
    const rawFov = options?.fovDeg
    const safeFov = typeof rawFov === 'number' && Number.isFinite(rawFov) && rawFov > 1 && rawFov < 179
        ? rawFov
        : 45
    const rawFillX = options?.fillX
    const safeFillX = typeof rawFillX === 'number' && Number.isFinite(rawFillX) && rawFillX > 0.05 && rawFillX <= 1
        ? rawFillX
        : DEFAULT_CAMERA_FILL_X
    const rawFillY = options?.fillY
    const safeFillY = typeof rawFillY === 'number' && Number.isFinite(rawFillY) && rawFillY > 0.05 && rawFillY <= 1
        ? rawFillY
        : DEFAULT_CAMERA_FILL_Y

    const dir = new Vector3()
    if (options?.direction && isFiniteVector3(options.direction) && options.direction.lengthSq() > 1e-12) {
        dir.copy(options.direction).normalize()
    } else {
        dir.copy(DEFAULT_CAMERA_VIEW_DIRECTION)
    }

    const forward = dir.clone().negate()
    const worldUp = Math.abs(forward.y) > 0.999 ? new Vector3(0, 0, 1) : new Vector3(0, 1, 0)
    const right = new Vector3().crossVectors(forward, worldUp).normalize()
    const camUp = new Vector3().crossVectors(right, forward).normalize()

    const tanHalfV = Math.tan((safeFov * Math.PI) / 360)
    const tanHalfH = tanHalfV * safeAspect

    const xs = [box.min.x, box.max.x]
    const ys = [box.min.y, box.max.y]
    const zs = [box.min.z, box.max.z]

    let dist = -Infinity
    let maxPz = -Infinity
    let minPz = Infinity

    for (const x of xs) {
        for (const y of ys) {
            for (const z of zs) {
                const rx = x - center.x
                const ry = y - center.y
                const rz = z - center.z
                const px = rx * right.x + ry * right.y + rz * right.z
                const py = rx * camUp.x + ry * camUp.y + rz * camUp.z
                const pz = rx * dir.x + ry * dir.y + rz * dir.z

                if (pz > maxPz) maxPz = pz
                if (pz < minPz) minPz = pz

                const needX = pz + Math.abs(px) / (safeFillX * tanHalfH)
                const needY = pz + Math.abs(py) / (safeFillY * tanHalfV)

                if (Number.isFinite(needX) && needX > dist) {
                    dist = needX
                }
                if (Number.isFinite(needY) && needY > dist) {
                    dist = needY
                }
            }
        }
    }

    const diag = size.length()
    if (diag <= 1e-6) {
        dist = Math.max(Number.isFinite(dist) ? dist : 0, DEFAULT_DEGENERATE_CAMERA_DISTANCE)
    } else {
        const minFrontClearance = Math.max(diag * 0.05, 1e-4)
        if (!Number.isFinite(dist) || dist < maxPz + minFrontClearance) {
            dist = maxPz + minFrontClearance
        }
    }

    if (typeof options?.minDistance === 'number' && Number.isFinite(options.minDistance) && options.minDistance > 0) {
        dist = Math.max(dist, options.minDistance)
    }

    const minCornerDepth = Math.max(1e-4, dist - maxPz)
    const maxCornerDepth = Math.max(minCornerDepth + 1e-3, dist - minPz)
    const near = Math.max(1e-4, Math.min(dist * 0.01, minCornerDepth * 0.25))
    const far = Math.max(maxCornerDepth * 25, dist * 100, near * 1000)

    return {
        target: [center.x, center.y, center.z],
        position: [center.x + dir.x * dist, center.y + dir.y * dist, center.z + dir.z * dist],
        near,
        far,
        distance: dist
    }
}

/**
 * Resets orbit controls to `target0`/`position0` without applying residual damping deltas.
 */
export function resetOrbitControls(orbit: CameraOrbitLike): void {
    if ('enableDamping' in orbit && orbit.enableDamping === true) {
        orbit.enableDamping = false
        try {
            orbit.reset()
            orbit.reset()
        } finally {
            orbit.enableDamping = true
        }
        return
    }
    orbit.reset()
}

/**
 * Frames camera and orbit controls around a content bounding box, or uses the default empty-mat view when empty.
 */
export function applyCameraResetToBox(
    box: Box3 | null | undefined,
    camera: PerspectiveCamera,
    orbit: CameraOrbitLike,
    options?: Omit<BoxCameraPlacementOptions, 'aspect' | 'fovDeg'>
): BoxCameraPlacement {
    const placement = computeBoxCameraPlacement(box, {
        ...options,
        aspect: camera.aspect,
        fovDeg: camera.fov
    })

    camera.near = placement.near
    camera.far = placement.far
    camera.updateProjectionMatrix()

    orbit.target0.set(...placement.target)
    orbit.position0.set(...placement.position)
    resetOrbitControls(orbit)

    return placement
}

/**
 * Offsets grid vertices slightly below resting bricks in LDraw-inverted models and disables depthWrite to prevent Z-fighting.
 */
export function stabilizeEditorGridHelper(
    grid: GridHelper | null | undefined,
    theme: ResolvedTheme = getInitialResolvedTheme()
): void {
    if (!grid) {
        return
    }
    if (!grid.userData['isGridStabilized']) {
        const positionAttr = grid.geometry?.getAttribute('position')
        if (
            positionAttr instanceof BufferAttribute ||
            (positionAttr &&
                typeof (positionAttr as unknown as { getY?: unknown }).getY === 'function' &&
                typeof (positionAttr as unknown as { setY?: unknown }).setY === 'function')
        ) {
            const attr = positionAttr as BufferAttribute
            for (let i = 0; i < attr.count; i++) {
                attr.setY(i, attr.getY(i) + EDITOR_GRID_Y_OFFSET)
            }
            attr.needsUpdate = true
            grid.geometry.computeBoundingBox()
            grid.geometry.computeBoundingSphere()
        }
        grid.userData['isGridStabilized'] = true
    }

    const targetOpacity = getEditorGridOpacity(theme)
    const materials = Array.isArray(grid.material) ? grid.material : [grid.material]
    for (const mat of materials) {
        if (mat instanceof LineBasicMaterial) {
            if (
                !mat.transparent ||
                mat.opacity !== targetOpacity ||
                mat.depthWrite !== false ||
                mat.depthTest !== true
            ) {
                mat.transparent = true
                mat.opacity = targetOpacity
                mat.depthWrite = false
                mat.depthTest = true
                mat.needsUpdate = true
            }
        }
    }
    grid.renderOrder = -1
}

/**
 * Removes and disposes any legacy GridHelper instances under a scene root so only the dynamic grid remains.
 */
export function removeLegacyGridHelpers(root: Object3D | null | undefined): number {
    return removeGridHelpers(root)
}

/**
 * Stabilizes all GridHelper instances under a scene root.
 */
export function stabilizeModelGridHelpers(
    root: Object3D | null | undefined,
    theme: ResolvedTheme = getInitialResolvedTheme()
): void {
    if (!root) {
        return
    }
    root.traverse(node => {
        if (node instanceof GridHelper) {
            stabilizeEditorGridHelper(node, theme)
        }
    })
}

/**
 * Computes the expected GridHelper size and divisions solely from editable model children.
 */
export function computeExpectedEditorGridSpec(model: Group | null | undefined): EditorGridSpec {
    if (!model) {
        return { size: DEFAULT_EMPTY_GRID_SPEC.size, divisions: DEFAULT_EMPTY_GRID_SPEC.divisions }
    }
    if (model.parent) {
        model.parent.updateWorldMatrix(true, false)
    }
    model.updateMatrixWorld(true)

    const bboxModel = new Box3()
    const scratchBox = new Box3()
    for (const child of model.children) {
        if (!isEditableModelObject(child)) {
            continue
        }
        accumulateContentBox(child, bboxModel, scratchBox)
    }

    if (!isFiniteBox(bboxModel)) {
        return { size: DEFAULT_EMPTY_GRID_SPEC.size, divisions: DEFAULT_EMPTY_GRID_SPEC.divisions }
    }

    const x = Math.max(Math.abs(bboxModel.min.x), Math.abs(bboxModel.max.x))
    const z = Math.max(Math.abs(bboxModel.min.z), Math.abs(bboxModel.max.z))
    const s = Math.min(Math.max(x, z) * 2, 20000)
    const cells = Math.ceil(s / 20)
    const size = (cells + (cells % 2 ? 1 : 0) + 2) * 20
    const divisions = Math.max(1, size / 20)
    return { size, divisions }
}
