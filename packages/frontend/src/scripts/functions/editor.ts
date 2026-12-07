import shortid from 'shortid'
import { BoxGeometry, BoxHelper, CircleGeometry, CylinderGeometry, GridHelper, Group, LineBasicMaterial, LineSegments, Material, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, TorusGeometry } from 'three'

import { CustomLDrawDocument, CustomLDrawModel, CustomLDrawModelPart, CustomLDrawSubmodel, extractLDrawOrientation, getOriginalMaterial, isConditionalLineMaterial, isEditableModelObject, isInstanceScopedId, isSharedLDrawGeometry, isSharedLDrawMaterial, matchesDocumentPartId, stripLeafInstanceSuffix, toDocumentPartId } from 'productboard-ldraw'

import { isDynamicGridObject } from './modelFraming'
import { getInitialResolvedTheme, ResolvedTheme } from '../contexts/Theme'
import { getObjectMaterialCode, LDRAW_LOADER } from '../loaders/ldraw'

const ARROW_BASE_RADIUS = 2
const ARROW_BASE_LENGTH = 24

const ARROW_HEAD_RADIUS = 4
const ARROW_HEAD_LENGTH = 8

const ARROW_OFFSET = ARROW_BASE_LENGTH / 2

export const COLOR_X = '#16a34a'
export const COLOR_Y = '#dc2626'
export const COLOR_Z = '#2563eb'
export const COLOR_S = '#facc15'

const EDITOR_BOX_COLORS: Record<ResolvedTheme, number> = {
    light: 0xd97706,
    dark: 0xfacc15
}

export function getEditorBoxColor(theme: ResolvedTheme = getInitialResolvedTheme()): number {
    return EDITOR_BOX_COLORS[theme]
}

export function syncEditorSceneTheme(
    root: Object3D | null | undefined,
    theme: ResolvedTheme = getInitialResolvedTheme()
): void {
    if (!root) {
        return
    }
    const boxColor = getEditorBoxColor(theme)
    root.traverse(node => {
        if (node instanceof BoxHelper && node.name === 'box') {
            const materials = Array.isArray(node.material) ? node.material : [node.material]
            for (const mat of materials) {
                if (mat instanceof LineBasicMaterial) {
                    mat.color.setHex(boxColor)
                    mat.needsUpdate = true
                }
            }
        }
    })
}

export function createScene(theme: ResolvedTheme = getInitialResolvedTheme()) {
        // translation (x-axis)
        const cyXB = new CylinderGeometry(ARROW_BASE_RADIUS, ARROW_BASE_RADIUS, ARROW_BASE_LENGTH)
        const maXB = new MeshBasicMaterial({ color: COLOR_X, depthTest: false })
        const meXB = new Mesh(cyXB, maXB)
        meXB.renderOrder = 999
        meXB.rotateZ(-Math.PI / 2)
        meXB.position.set(ARROW_BASE_LENGTH / 2 + ARROW_BASE_RADIUS, 0, 0)

        const cyXA = new CylinderGeometry(ARROW_HEAD_RADIUS, 0, ARROW_HEAD_LENGTH)
        const maXA = new MeshBasicMaterial({ color: COLOR_X, depthTest: false })
        const meXA = new Mesh(cyXA, maXA)
        meXA.renderOrder = 999
        meXA.rotateZ(Math.PI/2)
        meXA.position.set(ARROW_HEAD_LENGTH / 2 + ARROW_BASE_LENGTH, 0, 0)

        const arrowX = new Group()
        arrowX.name = 'x'
        arrowX.add(meXA)
        arrowX.add(meXB)

        // translation (y-axis)
        const cyYB = new CylinderGeometry(ARROW_BASE_RADIUS, ARROW_BASE_RADIUS, ARROW_BASE_LENGTH)
        const maYB = new MeshBasicMaterial({ color: COLOR_Y, depthTest: false, depthWrite: false })
        const meYB = new Mesh(cyYB, maYB)
        meYB.renderOrder = 999
        meYB.position.set(0, -ARROW_BASE_LENGTH / 2 - ARROW_BASE_RADIUS, 0)

        const cyYA = new CylinderGeometry(ARROW_HEAD_RADIUS, 0, ARROW_HEAD_LENGTH)
        const maYA = new MeshBasicMaterial({ color: COLOR_Y, depthTest: false , depthWrite: false })
        const meYA = new Mesh(cyYA, maYA)
        meYA.renderOrder = 999
        meYA.position.set(0, -ARROW_HEAD_LENGTH / 2 - ARROW_BASE_LENGTH, 0)
        
        const arrowY = new Group()
        arrowY.name = 'y'
        arrowY.add(meYA)
        arrowY.add(meYB)

        // translation (z-axis)
        const cyZB = new CylinderGeometry(ARROW_BASE_RADIUS, ARROW_BASE_RADIUS, ARROW_BASE_LENGTH)
        const maZB = new MeshBasicMaterial({ color: COLOR_Z, depthTest: false, depthWrite: false })
        const meZB = new Mesh(cyZB, maZB)
        meZB.renderOrder = 999
        meZB.rotateX(Math.PI/2)
        meZB.position.set(0, 0, -ARROW_BASE_LENGTH / 2 - ARROW_BASE_RADIUS)

        const cyZA = new CylinderGeometry(ARROW_HEAD_RADIUS, 0, ARROW_HEAD_LENGTH)
        const maZA = new MeshBasicMaterial({ color: COLOR_Z, depthTest: false, depthWrite: false })
        const meZA = new Mesh(cyZA, maZA)
        meZA.renderOrder = 999
        meZA.rotateX(Math.PI/2)
        meZA.position.set(0, 0, -ARROW_HEAD_LENGTH / 2 - ARROW_BASE_LENGTH)

        const arrowZ = new Group()
        arrowZ.name = 'z'
        arrowZ.add(meZA)
        arrowZ.add(meZB)
        
        // rotation (y-axis)
        const trRYB = new TorusGeometry(ARROW_BASE_RADIUS + ARROW_BASE_LENGTH, ARROW_BASE_RADIUS, 16, 100, Math.PI/2)
        const maRYB = new MeshBasicMaterial({ color: COLOR_Y, depthTest: false, depthWrite: false })
        const meRYB = new Mesh(trRYB, maRYB)
        meRYB.renderOrder = 999
        meRYB.rotateX(-Math.PI/2)
        meRYB.position.set(ARROW_OFFSET, 0, -ARROW_OFFSET)

        const cyRYA = new CylinderGeometry(0, ARROW_HEAD_RADIUS, ARROW_HEAD_LENGTH)
        const maRYA = new MeshBasicMaterial({ color: COLOR_Y, depthTest: false, depthWrite: false })
        const meRYA = new Mesh(cyRYA, maRYA)
        meRYA.renderOrder = 999
        meRYA.rotateX(Math.PI/2)
        meRYA.position.set(ARROW_BASE_RADIUS + ARROW_BASE_LENGTH + ARROW_OFFSET, 0, -ARROW_OFFSET)

        const clRYE = new CircleGeometry(ARROW_BASE_RADIUS)
        const maRYE = new MeshBasicMaterial({ color: COLOR_Y, depthTest: false, depthWrite: false })
        const meRYE = new Mesh(clRYE, maRYE)
        meRYE.renderOrder = 999
        meRYE.rotateY(-Math.PI/2)
        meRYE.position.set(ARROW_OFFSET, 0, -ARROW_BASE_RADIUS - ARROW_BASE_LENGTH - ARROW_OFFSET)

        const arrowRotY = new Group()
        arrowRotY.name = 'rotation y'
        arrowRotY.add(meRYA)
        arrowRotY.add(meRYB)
        arrowRotY.add(meRYE)

        // Manipulator
        const manipulator = new Group()
        manipulator.name = 'manipulator'
        manipulator.visible = false
        manipulator.add(arrowX)
        manipulator.add(arrowY)
        manipulator.add(arrowZ)
        manipulator.add(arrowRotY)

        // Box
        const boxGeometry = new BoxGeometry()
        const boxMesh = new Mesh(boxGeometry)
        const box = new BoxHelper(boxMesh, getEditorBoxColor(theme))
        box.name = 'box'
        box.visible = false

        //Model
        const model = new Group()
        model.add(manipulator)
        model.add(box)
        model.rotation.x = Math.PI
        
        return { model, manipulator, arrowX, arrowY, arrowZ, arrowRotY, box }
}

/**
 * Serializes an editable Three.js scene group into a flat part list or v2 CustomLDrawDocument
 * preserving hierarchical submodels and LDraw orientation matrices.
 */
export function serializeCustomLDrawGroup(activeModel: Group): CustomLDrawModel {
        const submodelMap = new Map<string, CustomLDrawSubmodel>()

        const extractPartEntry = (child: Object3D): CustomLDrawModelPart => {
                const id = toDocumentPartId(String(child.userData['id'] || '')) || shortid()
                const orientation = extractLDrawOrientation(child)
                const position = { x: child.position.x, y: child.position.y, z: child.position.z }

                let color = '16'
                try {
                        color = getObjectMaterialCode(child)
                } catch {
                        // default LDraw color
                }

                if (child.userData['isSubmodel']) {
                        const subName = String(child.userData['submodel'] || child.name || id)
                        if (!submodelMap.has(subName)) {
                                const subParts = child.children.filter(isEditableModelObject).map(extractPartEntry)
                                submodelMap.set(subName, {
                                        name: subName,
                                        parts: subParts
                                })
                        }
                        return {
                                id,
                                name: child.name || subName,
                                color,
                                position,
                                orientation,
                                submodel: subName
                        }
                }

                return {
                        id,
                        name: child.name,
                        color,
                        position,
                        orientation
                }
        }

        const parts = activeModel.children.filter(isEditableModelObject).map(extractPartEntry)
        if (submodelMap.size > 0) {
                const doc: CustomLDrawDocument = {
                        version: 2,
                        parts,
                        submodels: Array.from(submodelMap.values())
                }
                return doc
        }
        return parts
}

/**
 * Collects unique LDraw material codes used by editable parts in a scene group,
 * ordered by frequency descending (tie-broken by first appearance).
 */
export function collectModelColorCodes(targetModel: Group | undefined): string[] {
    if (!targetModel) {
        return []
    }
    const counts = new Map<string, { count: number; firstIndex: number }>()
    let nextIndex = 0
    const visit = (node: Object3D): void => {
        for (const child of node.children) {
            if (!isEditableModelObject(child) || child.userData?.['isTransientNewPart']) {
                continue
            }
            if (child.userData?.['isSubmodel']) {
                visit(child)
                continue
            }
            let code = '16'
            try {
                code = getObjectMaterialCode(child)
            } catch {
                // default LDraw color
            }
            if (!code) {
                continue
            }
            const existing = counts.get(code)
            if (existing) {
                existing.count += 1
            } else {
                counts.set(code, { count: 1, firstIndex: nextIndex++ })
            }
        }
    }
    visit(targetModel)
    return Array.from(counts.entries())
        .sort((a, b) => b[1].count - a[1].count || a[1].firstIndex - b[1].firstIndex)
        .map(([code]) => code)
}

function collectMaterialWithEdges(material: Material | Material[] | undefined | null, target: Set<Material>): void {
        if (!material) {
                return
        }
        const items = Array.isArray(material) ? material : [material]
        for (const item of items) {
                if (!(item instanceof Material)) {
                        continue
                }
                target.add(item)
                const edge = item.userData?.['edgeMaterial'] as unknown
                if (edge instanceof Material) {
                        target.add(edge)
                        const cond = edge.userData?.['conditionalEdgeMaterial'] as unknown
                        if (cond instanceof Material) {
                                target.add(cond)
                        }
                }
                const directCond = item.userData?.['conditionalEdgeMaterial'] as unknown
                if (directCond instanceof Material) {
                        target.add(directCond)
                }
        }
}

function buildSharedMaterialSet(sharedMaterials: Material[]): Set<Material> {
        const sharedSet = new Set<Material>()
        collectMaterialWithEdges(sharedMaterials, sharedSet)
        collectMaterialWithEdges(LDRAW_LOADER.materials || [], sharedSet)
        const loaderExtra = LDRAW_LOADER as unknown as {
                materialLibrary?: Record<string, Material>
                missingColorMaterial?: Material
                missingEdgeColorMaterial?: Material
                missingConditionalEdgeColorMaterial?: Material
        }
        if (loaderExtra.materialLibrary) {
                collectMaterialWithEdges(Object.values(loaderExtra.materialLibrary), sharedSet)
        }
        collectMaterialWithEdges(loaderExtra.missingColorMaterial, sharedSet)
        collectMaterialWithEdges(loaderExtra.missingEdgeColorMaterial, sharedSet)
        collectMaterialWithEdges(loaderExtra.missingConditionalEdgeColorMaterial, sharedSet)
        return sharedSet
}

function collectLocalProtectedMaterials(object: Object3D, globalShared: Set<Material>): Set<Material> {
        const local = new Set<Material>(globalShared)
        collectMaterialWithEdges(getOriginalMaterial(object), local)
        const legacy = object.userData?.['originalMaterial']
        if (legacy instanceof Material || Array.isArray(legacy)) {
                collectMaterialWithEdges(legacy as Material | Material[], local)
        }
        return local
}

/**
 * Disposes transient cloned materials while sparing shared LDraw palette, edge, and conditional edge materials.
 */
export function disposeTransientMaterials(root: Object3D, sharedMaterials: Material[]): void {
        const sharedSet = buildSharedMaterialSet(sharedMaterials)
        root.traverse(object => {
                if (isDynamicGridObject(object) || object instanceof GridHelper || object instanceof BoxHelper) {
                        return
                }
                if (object instanceof Mesh || object instanceof LineSegments) {
                        const localProtected = collectLocalProtectedMaterials(object, sharedSet)
                        const material = object.material
                        const items = Array.isArray(material) ? material : [material]
                        for (const item of items) {
                                if (!item || localProtected.has(item) || isSharedLDrawMaterial(item)) {
                                        continue
                                }
                                if (object instanceof Mesh) {
                                        if (item instanceof MeshStandardMaterial && typeof item.dispose === 'function') {
                                                item.dispose()
                                        }
                                } else if ((item instanceof LineBasicMaterial || isConditionalLineMaterial(item)) && typeof item.dispose === 'function') {
                                        item.dispose()
                                }
                        }
                }
        })
}

/**
 * Disposes helper geometries and transient materials of an offscreen Three.js replay scene
 * without destroying shared LDraw geometries or palette/edge/conditionalEdge materials.
 */
export function disposeReplayGroup(root: Object3D, sharedMaterials: Material[]): void {
        const sharedSet = buildSharedMaterialSet(sharedMaterials)
        disposeTransientMaterials(root, sharedMaterials)
        root.traverse(object => {
                if (object instanceof Mesh || object instanceof LineSegments) {
                        const geometry = object.geometry
                        if (geometry && !isSharedLDrawGeometry(geometry) && typeof (geometry as { dispose?: unknown }).dispose === 'function') {
                                geometry.dispose()
                        }
                        if (isDynamicGridObject(object) || object instanceof GridHelper || object instanceof BoxHelper) {
                                const mat = object.material
                                if (Array.isArray(mat)) {
                                        mat.forEach(item => {
                                                if (item && typeof (item as { dispose?: unknown }).dispose === 'function') {
                                                        item.dispose()
                                                }
                                        })
                                } else if (mat && typeof (mat as { dispose?: unknown }).dispose === 'function') {
                                        mat.dispose()
                                }
                        } else if (object instanceof Mesh) {
                                const localProtected = collectLocalProtectedMaterials(object, sharedSet)
                                const mat = object.material
                                const items = Array.isArray(mat) ? mat : [mat]
                                for (const item of items) {
                                        if (
                                                item &&
                                                !localProtected.has(item) &&
                                                !isSharedLDrawMaterial(item) &&
                                                typeof (item as { dispose?: unknown }).dispose === 'function'
                                        ) {
                                                item.dispose()
                                        }
                                }
                        }
                }
        })
}

/**
 * Yields back to the browser event loop so background WebGL thumbnail generation never freezes the UI.
 */
export function yieldToMainThread(): Promise<void> {
        return new Promise(resolve => {
                setTimeout(resolve, 0)
        })
}

/**
 * Collects ModelView3D scene paths (e.g. "0-2") matching any of the provided part IDs.
 * - 'instance': exact instance ID match (with leaf-#n and legacy un-scoped fallback when 0 exact hits and target has no '/').
 * - 'document': all instances whose document part ID matches any target ID.
 */
export function collectObjectPathsByIds(
        root: Object3D | undefined,
        targetIds: string[],
        mode: 'instance' | 'document' = 'instance'
): string[] {
        if (!root || targetIds.length === 0) {
                return []
        }
        if (mode === 'document') {
                const docIdSet = new Set(targetIds.map(toDocumentPartId).filter(Boolean))
                if (docIdSet.size === 0) {
                        return []
                }
                const paths: string[] = []
                const visit = (node: Object3D, path: string) => {
                        const nodeId = typeof node.userData?.['id'] === 'string' ? node.userData['id'] : ''
                        if (nodeId && docIdSet.has(toDocumentPartId(nodeId))) {
                                paths.push(path)
                                return
                        }
                        for (let index = 0; index < node.children.length; index++) {
                                visit(node.children[index], `${path}-${index}`)
                        }
                }
                visit(root, '0')
                return paths
        }

        const idSet = new Set(targetIds.filter(Boolean))
        const exactPaths: string[] = []
        const matchedIds = new Set<string>()
        const nodePaths: Array<{ id: string; path: string }> = []

        const visit = (node: Object3D, path: string) => {
                const nodeId = typeof node.userData?.['id'] === 'string' ? node.userData['id'] : ''
                if (nodeId) {
                        nodePaths.push({ id: nodeId, path })
                        if (idSet.has(nodeId)) {
                                exactPaths.push(path)
                                matchedIds.add(nodeId)
                                return
                        }
                }
                for (let index = 0; index < node.children.length; index++) {
                        visit(node.children[index], `${path}-${index}`)
                }
        }
        visit(root, '0')

        const result = [...exactPaths]
        const seen = new Set(exactPaths)
        for (const targetId of targetIds) {
                if (!targetId || matchedIds.has(targetId)) {
                        continue
                }
                const withoutLeafHash = stripLeafInstanceSuffix(targetId)
                let fallbackMatch: { id: string; path: string } | undefined
                if (withoutLeafHash !== targetId) {
                        fallbackMatch = nodePaths.find(entry => entry.id === withoutLeafHash)
                }
                if (!fallbackMatch && !isInstanceScopedId(withoutLeafHash)) {
                        fallbackMatch = nodePaths.find(entry => matchesDocumentPartId(entry.id, withoutLeafHash))
                }
                if (fallbackMatch && !seen.has(fallbackMatch.path)) {
                        seen.add(fallbackMatch.path)
                        result.push(fallbackMatch.path)
                }
        }
        return result
}