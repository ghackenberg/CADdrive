import { Box3, BoxHelper, BufferAttribute, GridHelper, Group, LineBasicMaterial, LineSegments, Mesh, Object3D, PerspectiveCamera, Vector3 } from 'three'
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls'

import { isConditionalLineSegments, isEditableModelObject } from 'productboard-ldraw'

import { FEM_OVERLAY_GROUP_NAME } from './femOverlay'
import { isVariantCollageOverlay, VARIANT_COLLAGE_OVERLAY_NAME } from './variantCollageLayout'

export const EDITOR_GRID_Y_OFFSET = 0.08
export const EDITOR_GRID_OPACITY = 0.78
export const DEFAULT_EMPTY_GRID_SPEC = { size: 240, divisions: 12 } as const

export type CameraOrbitLike = Pick<OrbitControls, 'target0' | 'position0' | 'reset'>

export interface EditorGridSpec {
    size: number
    divisions: number
}

/**
 * Returns true for helper, gizmo, overlay, or hidden nodes that must not affect camera framing.
 */
export function isIgnoredFramingObject(node: Object3D): boolean {
    if (!node.visible) {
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
    return false
}

function accumulateContentBox(node: Object3D, targetBox: Box3, scratchBox: Box3): void {
    if (isIgnoredFramingObject(node)) {
        return
    }
    if ((node instanceof Mesh || (node instanceof LineSegments && !isConditionalLineSegments(node))) && node.geometry) {
        const geometry = node.geometry
        if (geometry.boundingBox === null) {
            geometry.computeBoundingBox()
        }
        if (geometry.boundingBox && !geometry.boundingBox.isEmpty()) {
            scratchBox.copy(geometry.boundingBox).applyMatrix4(node.matrixWorld)
            if (!scratchBox.isEmpty()) {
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
    return box
}

/**
 * Frames camera and orbit controls around a content bounding box, or uses the default empty-mat view when empty.
 */
export function applyCameraResetToBox(box: Box3, camera: PerspectiveCamera, orbit: CameraOrbitLike): void {
    if (box.isEmpty()) {
        camera.near = 1
        camera.far = 10000
        camera.updateProjectionMatrix()
        orbit.target0.set(0, 0, 0)
        orbit.position0.set(-230, 100, 200)
        orbit.reset()
        return
    }

    const center = box.getCenter(new Vector3())
    const size = box.getSize(new Vector3())
    const rawRadius = Math.max(size.x, size.y, size.z) * 0.75
    const radius = Number.isFinite(rawRadius) && rawRadius > 0 ? rawRadius : 1

    camera.near = radius * 0.01
    camera.far = radius * 100
    camera.updateProjectionMatrix()

    orbit.target0.copy(center)
    orbit.position0.set(-2.3, 1, 2).multiplyScalar(radius).add(center)
    orbit.reset()
}

/**
 * Offsets grid vertices slightly below resting bricks in LDraw-inverted models and disables depthWrite to prevent Z-fighting.
 */
export function stabilizeEditorGridHelper(grid: GridHelper | null | undefined): void {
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

    const materials = Array.isArray(grid.material) ? grid.material : [grid.material]
    for (const mat of materials) {
        if (mat instanceof LineBasicMaterial) {
            if (
                !mat.transparent ||
                mat.opacity !== EDITOR_GRID_OPACITY ||
                mat.depthWrite !== false ||
                mat.depthTest !== true
            ) {
                mat.transparent = true
                mat.opacity = EDITOR_GRID_OPACITY
                mat.depthWrite = false
                mat.depthTest = true
                mat.needsUpdate = true
            }
        }
    }
    grid.renderOrder = -1
}

/**
 * Stabilizes all GridHelper instances under a scene root.
 */
export function stabilizeModelGridHelpers(root: Object3D | null | undefined): void {
    if (!root) {
        return
    }
    root.traverse(node => {
        if (node instanceof GridHelper) {
            stabilizeEditorGridHelper(node)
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

    if (
        bboxModel.isEmpty() ||
        !Number.isFinite(bboxModel.min.x) ||
        !Number.isFinite(bboxModel.max.x) ||
        !Number.isFinite(bboxModel.min.z) ||
        !Number.isFinite(bboxModel.max.z)
    ) {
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
