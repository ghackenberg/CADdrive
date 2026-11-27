import {
    BufferAttribute,
    BufferGeometry,
    Color,
    FrontSide,
    Group,
    InstancedMesh,
    LineBasicMaterial,
    LineSegments,
    Material,
    Matrix4,
    Mesh,
    MeshBasicMaterial,
    MeshPhongMaterial,
    Object3D,
    SphereGeometry
} from 'three'

import { FemSimulationResult, LEN_LDU } from 'productboard-fem'
import { isEditableModelObject } from 'productboard-ldraw'

export const FEM_OVERLAY_GROUP_NAME = '__fem_overlay__'
export const FEM_STUD_MARKERS_GROUP_NAME = '__fem_stud_markers__'
export const DEFAULT_FEM_WARP_SCALE = 20
export const MAX_FEM_WARP_SCALE = 50

export type TrafficLightLevel = 'green' | 'yellow' | 'red'

export interface FemOverlayOptions {
    warpScale?: number
    ghostMode?: boolean
    showOverlay?: boolean
}

export interface FemOverlayHandle {
    readonly group: Group
    updateWarpScale: (warpScale: number) => void
    setGhostMode: (enabled: boolean) => void
    setVisible: (visible: boolean) => void
    dispose: () => void
}

const TRAFFIC_GREEN = new Color(0x22c55e).convertSRGBToLinear()
const TRAFFIC_YELLOW = new Color(0xfacc15).convertSRGBToLinear()
const TRAFFIC_RED = new Color(0xef4444).convertSRGBToLinear()
const MARKER_OUTER_COLOR = new Color(0xdc2626).convertSRGBToLinear()
const MARKER_INNER_COLOR = new Color(0xfef08a).convertSRGBToLinear()

const NOOP_RAYCAST = (): void => {
    // Overlay meshes must never block clicks or drags on real bricks underneath.
}

const GHOST_MESH_OPACITY = 0.1
const GHOST_LINE_OPACITY = 0.38
const STUD_HIGHLIGHT_RADIUS_MM = 11.5

interface GhostMaterialEntry {
    prev: Material | Material[]
    ghost: Material | Material[]
}

interface OverloadedStudMarker {
    baseX: number
    baseY: number
    baseZ: number
    dispX: number
    dispY: number
    dispZ: number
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
    for (let i = targetModel.children.length - 1; i >= 0; i--) {
        const child = targetModel.children[i]
        if (child.name === FEM_OVERLAY_GROUP_NAME || child.userData?.['isFemOverlay']) {
            targetModel.remove(child)
            disposeOverlayObjectTree(child)
        }
    }
}

function disposeMaterialOrList(material: Material | Material[] | undefined): void {
    if (!material) {
        return
    }
    if (Array.isArray(material)) {
        for (const item of material) {
            item?.dispose()
        }
    } else {
        material.dispose()
    }
}

function disposeOverlayObjectTree(root: Object3D): void {
    root.traverse(obj => {
        if (obj instanceof Mesh || obj instanceof LineSegments) {
            obj.geometry?.dispose()
            disposeMaterialOrList(obj.material)
        }
    })
}

function cloneGhostMaterial(material: Material, isLine: boolean): Material {
    const cloned = material.clone()
    cloned.transparent = true
    cloned.opacity = isLine ? GHOST_LINE_OPACITY : GHOST_MESH_OPACITY
    cloned.depthWrite = false
    return cloned
}

function cloneGhostMaterialOrList(material: Material | Material[], isLine: boolean): Material | Material[] {
    if (Array.isArray(material)) {
        return material.map(item => cloneGhostMaterial(item, isLine))
    }
    return cloneGhostMaterial(material, isLine)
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

export function createFemOverlay(
    targetModel: Group,
    result: FemSimulationResult,
    options?: FemOverlayOptions
): FemOverlayHandle {
    removeExistingFemOverlays(targetModel)

    let currentWarpScale = Math.max(0, options?.warpScale ?? DEFAULT_FEM_WARP_SCALE)
    let isGhostEnabled = Boolean(options?.ghostMode)
    let isOverlayVisible = options?.showOverlay !== false
    let isDisposed = false

    const overlayGroup = new Group()
    overlayGroup.name = FEM_OVERLAY_GROUP_NAME
    overlayGroup.userData['isFemOverlay'] = true
    overlayGroup.visible = isOverlayVisible

    const { positions, displacements, stressValues, indices, vertexPartIndices } = result.surface
    const vertexCount = Math.floor(positions.length / 3)

    const basePosLdu = new Float32Array(vertexCount * 3)
    const dispLdu = new Float32Array(vertexCount * 3)
    const deformedPosLdu = new Float32Array(vertexCount * 3)
    const vertexColors = new Float32Array(vertexCount * 3)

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
        const [bx, by, bz] = femPositionToLdrawLdu(pxMm, pyMm, pzMm)
        const [dx, dy, dz] = femPositionToLdrawLdu(displacements[i3], displacements[i3 + 1], displacements[i3 + 2])

        basePosLdu[i3] = bx
        basePosLdu[i3 + 1] = by
        basePosLdu[i3 + 2] = bz

        dispLdu[i3] = dx
        dispLdu[i3 + 1] = dy
        dispLdu[i3 + 2] = dz

        deformedPosLdu[i3] = bx + currentWarpScale * dx
        deformedPosLdu[i3 + 1] = by + currentWarpScale * dy
        deformedPosLdu[i3 + 2] = bz + currentWarpScale * dz

        const partIdx = vertexPartIndices[v]
        const disconnected = partIdx !== undefined ? Boolean(partDisconnected[partIdx]) : false
        let effectiveStress = stressValues[v] ?? 0
        if (activeStudZones.length > 0 && effectiveStress < 1.0) {
            for (let s = 0; s < activeStudZones.length; s++) {
                const zone = activeStudZones[s]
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
        const level = classifyStressLevel(effectiveStress, disconnected)
        const color = level === 'red' ? TRAFFIC_RED : level === 'yellow' ? TRAFFIC_YELLOW : TRAFFIC_GREEN

        vertexColors[i3] = color.r
        vertexColors[i3 + 1] = color.g
        vertexColors[i3 + 2] = color.b
    }

    let surfaceGeometry: BufferGeometry | null = null
    let surfaceMesh: Mesh | null = null

    if (vertexCount > 0 && indices.length > 0) {
        surfaceGeometry = new BufferGeometry()
        surfaceGeometry.setAttribute('position', new BufferAttribute(deformedPosLdu, 3))
        surfaceGeometry.setAttribute('color', new BufferAttribute(vertexColors, 3))
        surfaceGeometry.setIndex(new BufferAttribute(new Uint32Array(indices), 1))
        surfaceGeometry.computeBoundingSphere()

        // MeshPhongMaterial preserves flat brick shading and avoids ModelView3D MeshStandardMaterial highlight overrides.
        const surfaceMaterial = new MeshPhongMaterial({
            vertexColors: true,
            flatShading: true,
            shininess: 14,
            specular: 0x161616,
            polygonOffset: true,
            polygonOffsetFactor: -2,
            polygonOffsetUnits: -2,
            side: FrontSide
        })

        surfaceMesh = new Mesh(surfaceGeometry, surfaceMaterial)
        surfaceMesh.name = 'fem_surface_mesh'
        surfaceMesh.raycast = NOOP_RAYCAST
        overlayGroup.add(surfaceMesh)
    }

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

        const outerGeo = new SphereGeometry(3.8, 14, 12)
        const outerMat = new MeshBasicMaterial({
            color: MARKER_OUTER_COLOR,
            transparent: true,
            opacity: 0.92,
            depthTest: false,
            depthWrite: false
        })
        outerMarkers = new InstancedMesh(outerGeo, outerMat, overloadedMarkers.length)
        outerMarkers.name = 'fem_stud_marker_outer'
        outerMarkers.renderOrder = 50
        outerMarkers.frustumCulled = false
        outerMarkers.raycast = NOOP_RAYCAST

        const innerGeo = new SphereGeometry(1.9, 12, 10)
        const innerMat = new MeshBasicMaterial({
            color: MARKER_INNER_COLOR,
            transparent: true,
            opacity: 1.0,
            depthTest: false,
            depthWrite: false
        })
        innerMarkers = new InstancedMesh(innerGeo, innerMat, overloadedMarkers.length)
        innerMarkers.name = 'fem_stud_marker_inner'
        innerMarkers.renderOrder = 51
        innerMarkers.frustumCulled = false
        innerMarkers.raycast = NOOP_RAYCAST

        updateMarkerTransforms(currentWarpScale)
        markersGroup.add(outerMarkers)
        markersGroup.add(innerMarkers)
        overlayGroup.add(markersGroup)
    }

    const ghostEntries = new Map<Mesh | LineSegments, GhostMaterialEntry>()

    const restoreGhostMaterials = () => {
        if (ghostEntries.size === 0) {
            return
        }
        for (const [obj, entry] of ghostEntries.entries()) {
            if (obj.material === entry.ghost) {
                obj.material = entry.prev
            } else if (obj instanceof Mesh && obj.userData?.['originalMaterial']) {
                const base = obj.userData['originalMaterial'] as Material
                if (obj.material instanceof Material && obj.material.opacity === GHOST_MESH_OPACITY && obj.material !== base) {
                    const restored = base.clone()
                    if ('emissive' in restored && obj.material && 'emissive' in obj.material) {
                        const srcEmissive = (obj.material as { emissive?: Color }).emissive
                        const dstEmissive = (restored as { emissive?: Color }).emissive
                        if (srcEmissive && dstEmissive) {
                            dstEmissive.copy(srcEmissive)
                        }
                    }
                    obj.material.dispose()
                    obj.material = restored
                }
            }
            disposeMaterialOrList(entry.ghost)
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
                if (node instanceof Mesh) {
                    const prev = node.material
                    const ghost = cloneGhostMaterialOrList(prev, false)
                    ghostEntries.set(node, { prev, ghost })
                    node.material = ghost
                } else if (node instanceof LineSegments && node.material instanceof LineBasicMaterial) {
                    const prev = node.material
                    const ghost = cloneGhostMaterial(prev, true)
                    ghostEntries.set(node, { prev, ghost })
                    node.material = ghost
                }
            })
        }
    }

    const syncEffectiveGhost = () => {
        applyGhostMaterials(!isDisposed && isOverlayVisible && isGhostEnabled)
    }

    targetModel.add(overlayGroup)
    syncEffectiveGhost()

    return {
        group: overlayGroup,
        updateWarpScale(warpScale: number) {
            if (isDisposed) {
                return
            }
            currentWarpScale = Math.max(0, warpScale)
            if (surfaceGeometry) {
                const posAttr = surfaceGeometry.getAttribute('position') as BufferAttribute | undefined
                if (posAttr) {
                    const arr = posAttr.array as Float32Array
                    for (let i = 0; i < arr.length; i++) {
                        arr[i] = basePosLdu[i] + currentWarpScale * dispLdu[i]
                    }
                    posAttr.needsUpdate = true
                    surfaceGeometry.computeBoundingSphere()
                }
            }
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
        dispose() {
            if (isDisposed) {
                return
            }
            isDisposed = true
            restoreGhostMaterials()
            if (overlayGroup.parent) {
                overlayGroup.parent.remove(overlayGroup)
            }
            disposeOverlayObjectTree(overlayGroup)
        }
    }
}
