import shortid from 'shortid'
import { Box3, BoxGeometry, BoxHelper, BufferGeometry, Euler, EulerOrder, GridHelper, Group, LineBasicMaterial, LineSegments, Material, Matrix4, Mesh, MeshStandardMaterial, Object3D, Vector3 } from 'three'
import type { LDrawLoader } from 'three/examples/jsm/loaders/LDrawLoader'

import { applyOrientationToObject, CustomLDrawDocument, CustomLDrawModel, CustomLDrawModelPart, CustomLDrawSubmodel, normalizeCustomLDrawModel } from './custom'
import { buildInstanceId, isEditableModelObject, isInstanceScopedId, matchesDocumentPartId, stripLeafInstanceSuffix, toDocumentPartId } from './instanceId'
import { AbstractOperation, ColorOperation, ConstraintOperation, DeleteOperation, DeletedPartSnapshot, DocumentPatchPayload, InsertOperation, MoveOperation, ReparentOperation, RotateOperation, SelectOperation, SubmodelOperation, VariantOperation } from './operation'

export * from './custom'
export * from './instanceId'
export * from './merge'
export * from './operation'
export * from './model'
export * from './parser'
export * from './uvr'

interface LDrawLoaderParseable {
    parse: (data: string, onLoad: (group: Group) => void, onError?: (error: unknown) => void) => void
    partsCache?: {
        parseModel?: (text: string, materialLibrary: { [code: string]: Material }) => Promise<Group>
    }
    materialLibrary?: { [code: string]: Material }
    applyMaterialsToMesh?: (group: Group, parentColorCode: string, materialHierarchy: { [code: string]: Material }, finalMaterialPass?: boolean) => void
    computeBuildingSteps?: (group: Group) => void
}

interface SerializedEuler {
    x?: number
    y?: number
    z?: number
    order?: EulerOrder
    _x?: number
    _y?: number
    _z?: number
    _order?: EulerOrder
}

function parseSerializedEuler(rot: SerializedEuler | unknown[] | null | undefined): Euler {
    if (Array.isArray(rot)) {
        const order = typeof rot[3] === 'string' ? rot[3] as EulerOrder : undefined
        return new Euler(Number(rot[0] ?? 0), Number(rot[1] ?? 0), Number(rot[2] ?? 0), order)
    }
    if (rot && typeof rot === 'object') {
        return new Euler(
            Number(rot.x ?? rot._x ?? 0),
            Number(rot.y ?? rot._y ?? 0),
            Number(rot.z ?? rot._z ?? 0),
            rot.order ?? rot._order
        )
    }
    return new Euler()
}

interface SerializedOperation {
    type: string
    operationId: string
    userId: string
    versionId: string
    timestamp: number
    id?: string[]
    part?: string[]
    color?: string[]
    position?: { x: number, y: number, z: number }[]
    rotation?: (SerializedEuler | unknown[])[] | number
    after?: string[]
    before?: string[]
    movement?: { x: number, y: number, z: number }
    selId?: string
    center?: { x: number, y: number, z: number }
    oldcolor?: string[]
    newcolor?: string
    snapshots?: (DeletedPartSnapshot | undefined)[]
    parentIds?: (string | undefined)[]
    oldParentIds?: (string | undefined)[]
    newParentIds?: (string | undefined)[]
    oldPositions?: { x: number, y: number, z: number }[]
    newPositions?: { x: number, y: number, z: number }[]
    oldRotations?: (SerializedEuler | unknown[])[]
    newRotations?: (SerializedEuler | unknown[])[]
    newIds?: string[]
    action?: string
    scope?: 'local' | 'global'
    patch?: DocumentPatchPayload
}

export interface ConditionalLineSegmentsLike extends LineSegments {
    isConditionalLine: true
}

const SCRATCH_BOX = new Box3()
const SCRATCH_BOX_MESH = new Mesh(new BoxGeometry(1, 1, 1))
const SCRATCH_INV_MATRIX = new Matrix4()
const SCRATCH_CENTER = new Vector3()
const SCRATCH_PARENT_SCALE = new Vector3()
const SCRATCH_VEC = new Vector3()

function expandBoxByVisibleSelection(targetBox: Box3, node: Object3D): void {
    if (!node.visible) {
        return
    }
    if (
        node instanceof BoxHelper
        || node instanceof GridHelper
        || node.name === 'manipulator'
        || node.name === 'box'
        || isConditionalLineSegments(node)
    ) {
        return
    }
    if (node instanceof Mesh && node.geometry) {
        const posAttr = node.geometry.getAttribute('position')
        if (posAttr && posAttr.count > 0) {
            for (let i = 0; i < posAttr.count; i++) {
                SCRATCH_VEC.fromBufferAttribute(posAttr, i).applyMatrix4(node.matrixWorld)
                targetBox.expandByPoint(SCRATCH_VEC)
            }
        }
    }
    for (const child of node.children) {
        expandBoxByVisibleSelection(targetBox, child)
    }
}

const ORIGINAL_MATERIALS = new WeakMap<Object3D, Material | Material[]>()
const SHARED_LDRAW_GEOMETRIES = new WeakSet<BufferGeometry>()
const SHARED_LDRAW_MATERIALS = new WeakSet<Material>()

export function getOriginalMaterial(obj: Object3D): Material | Material[] | undefined {
    return ORIGINAL_MATERIALS.get(obj)
}

export function setOriginalMaterial(obj: Object3D, material: Material | Material[]): void {
    ORIGINAL_MATERIALS.set(obj, material)
}

export function clearOriginalMaterial(obj: Object3D): void {
    ORIGINAL_MATERIALS.delete(obj)
}

export function isSharedLDrawGeometry(geometry: BufferGeometry | null | undefined): boolean {
    return Boolean(geometry && SHARED_LDRAW_GEOMETRIES.has(geometry))
}

export function isSharedLDrawMaterial(material: Material | null | undefined): boolean {
    return Boolean(material && SHARED_LDRAW_MATERIALS.has(material))
}

export function isConditionalLineSegments(obj: Object3D): obj is ConditionalLineSegmentsLike {
    if (!(obj instanceof LineSegments)) {
        return false
    }
    if ((obj as { isConditionalLine?: boolean }).isConditionalLine) {
        return true
    }
    if (Array.isArray(obj.material)) {
        return obj.material.some(mat => isConditionalLineMaterial(mat))
    }
    return isConditionalLineMaterial(obj.material)
}

export function isConditionalLineMaterial(material: Material | null | undefined): boolean {
    return Boolean(material && (material as { isLDrawConditionalLineMaterial?: boolean }).isLDrawConditionalLineMaterial)
}

export function hasStandardMaterial(material: Material | Material[] | undefined): boolean {
    if (!material) {
        return false
    }
    return Array.isArray(material)
        ? material.length > 0 && material.some(item => item instanceof MeshStandardMaterial)
        : material instanceof MeshStandardMaterial
}

function safeDispose(resource: unknown): void {
    if (resource && typeof (resource as { dispose?: unknown }).dispose === 'function') {
        const disposable = resource as { dispose: () => void }
        disposable.dispose()
    }
}

function collectMaterialSet(mat: Material | Material[] | undefined, target = new Set<Material>()): Set<Material> {
    if (!mat) {
        return target
    }
    const items = Array.isArray(mat) ? mat : [mat]
    for (const item of items) {
        if (item instanceof Material) {
            target.add(item)
        }
    }
    return target
}

function addMaterialAndEdgesToTarget(mat: Material | Material[] | undefined, into?: Set<Material>): void {
    if (!mat) {
        return
    }
    const record = (item: Material | undefined) => {
        if (!item) {
            return
        }
        if (into) {
            into.add(item)
        } else {
            SHARED_LDRAW_MATERIALS.add(item)
        }
    }
    const items = Array.isArray(mat) ? mat : [mat]
    for (const item of items) {
        if (!(item instanceof Material)) {
            continue
        }
        record(item)
        const edge = item.userData?.['edgeMaterial'] as Material | undefined
        if (edge instanceof Material) {
            record(edge)
            const cond = edge.userData?.['conditionalEdgeMaterial'] as Material | undefined
            if (cond instanceof Material) {
                record(cond)
            }
        }
        const directCond = item.userData?.['conditionalEdgeMaterial'] as Material | undefined
        if (directCond instanceof Material) {
            record(directCond)
        }
    }
}

export function markSharedLDrawMaterial(material: Material | Material[] | undefined): void {
    addMaterialAndEdgesToTarget(material)
}

export function markSharedLDrawGeometries(root: Object3D): void {
    root.traverse(object => {
        if (object instanceof GridHelper || object instanceof BoxHelper) {
            return
        }
        if (object instanceof Mesh || object instanceof LineSegments) {
            const geometry = object.geometry
            if (geometry instanceof BufferGeometry) {
                SHARED_LDRAW_GEOMETRIES.add(geometry)
            }
        }
    })
}

function markSharedLDrawResources(root: Object3D): void {
    root.traverse(object => {
        if (object instanceof GridHelper || object instanceof BoxHelper) {
            return
        }
        if (object instanceof Mesh || object instanceof LineSegments) {
            const geometry = object.geometry
            if (geometry instanceof BufferGeometry) {
                SHARED_LDRAW_GEOMETRIES.add(geometry)
            }
            const original = getOriginalMaterial(object)
            if (original) {
                addMaterialAndEdgesToTarget(original)
            } else {
                addMaterialAndEdgesToTarget(object.material)
            }
        }
    })
}

function resolveConditionalEdgeMaterial(edgeOrMeshMaterial: Material | Material[] | undefined): Material | Material[] | undefined {
    if (!edgeOrMeshMaterial) {
        return undefined
    }
    const resolveSingle = (mat: Material): Material | undefined => {
        if (isConditionalLineMaterial(mat)) {
            return mat
        }
        const directCond = mat.userData?.['conditionalEdgeMaterial'] as Material | undefined
        if (directCond instanceof Material) {
            return directCond
        }
        const nestedEdge = mat.userData?.['edgeMaterial'] as Material | undefined
        const nestedCond = nestedEdge?.userData?.['conditionalEdgeMaterial'] as Material | undefined
        return nestedCond instanceof Material ? nestedCond : undefined
    }
    if (Array.isArray(edgeOrMeshMaterial)) {
        const resolved = edgeOrMeshMaterial
            .map(resolveSingle)
            .filter((item): item is Material => Boolean(item))
        return resolved.length > 0 ? resolved : undefined
    }
    return resolveSingle(edgeOrMeshMaterial)
}

function extractPartNameFromSnippet(data: string): string | undefined {
    const lines = data.split(/\r?\n/)
    let candidate: string | undefined
    for (const rawLine of lines) {
        const line = rawLine.trim()
        if (!line || !line.startsWith('1 ')) {
            continue
        }
        const tokens = line.split(/\s+/)
        if (tokens.length >= 15) {
            if (candidate !== undefined) {
                return undefined
            }
            candidate = tokens.slice(14).join(' ')
        }
    }
    return candidate
}

export function getEditableObjectColorCode(obj: Object3D): string {
    const readCodeFromMaterial = (mat: Material | Material[] | undefined): string | undefined => {
        if (!mat) {
            return undefined
        }
        const list = Array.isArray(mat) ? mat : [mat]
        for (const item of list) {
            const code = item?.userData?.['code']
            if (code !== undefined && code !== null && String(code).length > 0) {
                return String(code)
            }
        }
        return undefined
    }

    let found: string | undefined
    obj.traverse(node => {
        if (found !== undefined) {
            return
        }
        if (node instanceof Mesh) {
            found = readCodeFromMaterial(getOriginalMaterial(node)) ?? readCodeFromMaterial(node.material)
        }
    })
    return found ?? '16'
}

function findEditableObjectExact(root: Object3D, targetId: string): Object3D | undefined {
    for (const child of root.children) {
        if (child.userData?.['id'] === targetId) {
            return child
        }
        if (child instanceof Group && child.userData?.['isSubmodel']) {
            const nested = findEditableObjectExact(child, targetId)
            if (nested) {
                return nested
            }
        }
    }
    return undefined
}

function findEditableObjectByLeafDocId(root: Object3D, docId: string): Object3D | undefined {
    for (const child of root.children) {
        const childId = typeof child.userData?.['id'] === 'string' ? child.userData['id'] : ''
        if (childId && matchesDocumentPartId(childId, docId)) {
            return child
        }
        if (child instanceof Group && child.userData?.['isSubmodel']) {
            const nested = findEditableObjectByLeafDocId(child, docId)
            if (nested) {
                return nested
            }
        }
    }
    return undefined
}

export function findEditableObjectById(root: Object3D, id: string): Object3D | undefined {
    if (!id) {
        return undefined
    }
    const exact = findEditableObjectExact(root, id)
    if (exact) {
        return exact
    }
    const withoutLeafHash = stripLeafInstanceSuffix(id)
    if (withoutLeafHash !== id) {
        const exactWithoutHash = findEditableObjectExact(root, withoutLeafHash)
        if (exactWithoutHash) {
            return exactWithoutHash
        }
    }
    if (!isInstanceScopedId(withoutLeafHash)) {
        return findEditableObjectByLeafDocId(root, withoutLeafHash)
    }
    return undefined
}

export function findEditableObjectsByDocumentPartId(root: Object3D, docId: string): Object3D[] {
    const cleanDocId = toDocumentPartId(docId)
    if (!cleanDocId) {
        return []
    }
    const matches: Object3D[] = []
    const walk = (node: Object3D) => {
        for (const child of node.children) {
            const childId = typeof child.userData?.['id'] === 'string' ? child.userData['id'] : ''
            if (childId && matchesDocumentPartId(childId, cleanDocId)) {
                matches.push(child)
            }
            if (child instanceof Group && child.userData?.['isSubmodel']) {
                walk(child)
            }
        }
    }
    walk(root)
    return matches
}

export function wrapPartGroup(group: Group, partName?: string, id?: string): Group {
    markSharedLDrawResources(group)
    if (group.children.length === 0) {
        return group
    }

    const resolveFallbackName = (): string => {
        const fromUserData = typeof group.userData?.['fileName'] === 'string' ? group.userData['fileName'] : ''
        return partName || group.name || fromUserData || ''
    }

    const resolveAssignedId = (): string => {
        if (id) {
            return id
        }
        const existing = group.userData?.['id']
        return typeof existing === 'string' && existing.length > 0 ? existing : shortid()
    }

    const looseGeometryChildren = group.children.filter(
        child => (child instanceof Mesh || child instanceof LineSegments) && !(child instanceof GridHelper || child instanceof BoxHelper)
    )

    if (looseGeometryChildren.length > 0) {
        const hasEditableGroupSibling = group.children.some(child => child instanceof Group && isEditableModelObject(child))
        const wrapAllChildren = Boolean(id || partName || !hasEditableGroupSibling)
        const childrenToWrap = wrapAllChildren ? [...group.children] : looseGeometryChildren

        const partGroup = new Group()
        partGroup.name = resolveFallbackName()
        partGroup.userData['id'] = resolveAssignedId()

        for (const child of childrenToWrap) {
            group.remove(child)
            partGroup.add(child)
        }
        group.add(partGroup)

        if (!wrapAllChildren) {
            for (const child of group.children) {
                if (child !== partGroup && child instanceof Group && !child.userData['id']) {
                    child.userData['id'] = shortid()
                }
            }
        }
        return group
    }

    if (group.children.length === 1 && group.children[0] instanceof Group) {
        const onlyChild = group.children[0]
        if (id) {
            onlyChild.userData['id'] = id
        } else if (!onlyChild.userData['id']) {
            onlyChild.userData['id'] = shortid()
        }
        if (partName && !onlyChild.name) {
            onlyChild.name = partName
        }
        return group
    }

    if (id || partName) {
        const partGroup = new Group()
        partGroup.name = resolveFallbackName()
        partGroup.userData['id'] = resolveAssignedId()
        for (const child of [...group.children]) {
            group.remove(child)
            partGroup.add(child)
        }
        group.add(partGroup)
        return group
    }

    for (const child of group.children) {
        if (child instanceof Group && !child.userData['id']) {
            child.userData['id'] = shortid()
        }
    }
    return group
}

function hasValidMaterialSlot(material: unknown): material is Material | Material[] {
    if (material instanceof Material) {
        return true
    }
    return Array.isArray(material) && material.length > 0 && material.some(item => item instanceof Material)
}

function syncWrappedPartResources(src: Object3D, dst: Object3D): void {
    if (dst.userData && 'originalMaterial' in dst.userData) {
        delete dst.userData['originalMaterial']
    }
    if (dst instanceof Mesh || dst instanceof LineSegments) {
        const orig = getOriginalMaterial(src)
        if (orig) {
            setOriginalMaterial(dst, orig)
        } else if (hasValidMaterialSlot(dst.material)) {
            setOriginalMaterial(dst, dst.material)
        }
    }
    const count = Math.min(src.children.length, dst.children.length)
    for (let i = 0; i < count; i++) {
        const srcChild = src.children[i]
        const dstChild = dst.children[i]
        if (srcChild && dstChild) {
            syncWrappedPartResources(srcChild, dstChild)
        }
    }
}

export function instantiateWrappedPart(parsedGroup: Group, id: string, partName?: string): Group | undefined {
    wrapPartGroup(parsedGroup, partName)
    if (parsedGroup.children.length === 0) {
        return undefined
    }
    let copy: Group
    if (parsedGroup.children.length === 1) {
        const onlyChild = parsedGroup.children[0]
        if (onlyChild instanceof Group) {
            copy = onlyChild.clone(true)
            syncWrappedPartResources(onlyChild, copy)
        } else {
            copy = new Group()
            if (onlyChild) {
                const clonedChild = onlyChild.clone(true)
                syncWrappedPartResources(onlyChild, clonedChild)
                copy.add(clonedChild)
            }
        }
    } else {
        copy = new Group()
        for (const child of parsedGroup.children) {
            const clonedChild = child.clone(true)
            syncWrappedPartResources(child, clonedChild)
            copy.add(clonedChild)
        }
    }
    if (!copy.name && partName) {
        copy.name = partName
    }
    copy.userData['id'] = id
    markSharedLDrawResources(copy)
    return copy
}

export async function parseLDrawSnippet(ldrawLoader: LDrawLoader, data: string): Promise<Group> {
    const loader = ldrawLoader as unknown as LDrawLoaderParseable
    const partName = extractPartNameFromSnippet(data)
    if (loader.partsCache?.parseModel && loader.materialLibrary && loader.applyMaterialsToMesh && loader.computeBuildingSteps) {
        try {
            const group = await loader.partsCache.parseModel(data, loader.materialLibrary)
            loader.applyMaterialsToMesh(group, '16', loader.materialLibrary, true)
            loader.computeBuildingSteps(group)
            group.userData['fileName'] = ''
            return wrapPartGroup(group, partName)
        } catch (error) {
            throw error instanceof Error ? error : new Error(String(error))
        }
    }
    return new Promise<Group>((resolve, reject) => {
        try {
            loader.parse(
                data,
                group => resolve(wrapPartGroup(group, partName)),
                (error: unknown) => reject(error instanceof Error ? error : new Error(String(error)))
            )
        } catch (error) {
            reject(error instanceof Error ? error : new Error(String(error)))
        }
    })
}

export function applyStandardMaterial(mesh: Mesh, baseMaterial: Material | Material[], emissiveScalar = 0): void {
    const previous = mesh.material
    const previousOriginal = getOriginalMaterial(mesh)
    const protectedMaterials = collectMaterialSet(previousOriginal)
    collectMaterialSet(baseMaterial, protectedMaterials)
    markSharedLDrawMaterial(baseMaterial)

    const cloneSingle = (mat: Material): MeshStandardMaterial => {
        if (!(mat instanceof Material)) {
            throw new Error('Material type not supported')
        }
        const cloned = mat.clone()
        if (cloned instanceof MeshStandardMaterial) {
            cloned.emissive.setScalar(emissiveScalar)
            return cloned
        }
        safeDispose(cloned)
        throw new Error('Material type not supported')
    }

    let nextMaterial: Material | Material[]
    if (Array.isArray(baseMaterial)) {
        if (baseMaterial.length === 0) {
            throw new Error('Material type not supported')
        }
        const clonedList: MeshStandardMaterial[] = []
        try {
            for (const mat of baseMaterial) {
                clonedList.push(cloneSingle(mat))
            }
        } catch (error) {
            for (const created of clonedList) {
                safeDispose(created)
            }
            throw error
        }
        nextMaterial = clonedList
    } else {
        nextMaterial = cloneSingle(baseMaterial)
    }

    if (previous) {
        const previousList = Array.isArray(previous) ? previous : [previous]
        for (const item of previousList) {
            if (item && !protectedMaterials.has(item) && !isSharedLDrawMaterial(item)) {
                safeDispose(item)
            }
        }
    }

    setOriginalMaterial(mesh, baseMaterial)
    mesh.material = nextMaterial
}

export function applyEdgeMaterial(lineSegments: LineSegments, edgeMaterial: Material | Material[] | undefined): void {
    if (!edgeMaterial || lineSegments instanceof GridHelper || lineSegments instanceof BoxHelper) {
        return
    }
    if (isConditionalLineSegments(lineSegments)) {
        const condMaterial = resolveConditionalEdgeMaterial(edgeMaterial)
        if (condMaterial) {
            markSharedLDrawMaterial(condMaterial)
            setOriginalMaterial(lineSegments, condMaterial)
            lineSegments.material = condMaterial
        }
        return
    }
    if (lineSegments.material instanceof LineBasicMaterial || Array.isArray(lineSegments.material)) {
        markSharedLDrawMaterial(edgeMaterial)
        setOriginalMaterial(lineSegments, edgeMaterial)
        lineSegments.material = edgeMaterial
    }
}

export function disposeObjectResources(root: Object3D, sharedMaterials?: Material[]): void {
    const globalProtected = new Set<Material>()
    if (sharedMaterials) {
        addMaterialAndEdgesToTarget(sharedMaterials, globalProtected)
    }

    root.traverse(object => {
        if (object instanceof Mesh || object instanceof LineSegments) {
            const geometry = object.geometry
            if (geometry && !isSharedLDrawGeometry(geometry)) {
                safeDispose(geometry)
            }

            const localProtected = new Set<Material>(globalProtected)
            addMaterialAndEdgesToTarget(getOriginalMaterial(object), localProtected)
            const legacyOrig = object.userData?.['originalMaterial']
            if (legacyOrig instanceof Material || (Array.isArray(legacyOrig) && legacyOrig.some(m => m instanceof Material))) {
                addMaterialAndEdgesToTarget(legacyOrig as Material | Material[], localProtected)
            }

            const mat = object.material
            const matList = Array.isArray(mat) ? mat : [mat]
            for (const item of matList) {
                if (item && !localProtected.has(item) && !isSharedLDrawMaterial(item)) {
                    safeDispose(item)
                }
            }
        }
    })
}

export function selectbyId(model: Group, id: string[]): void {
    for (const partId of id) {
        findEditableObjectById(model, partId)?.traverse(object => {
            if (!(object instanceof Mesh) || !hasStandardMaterial(object.material)) {
                return
            }
            let original = getOriginalMaterial(object)
            if (!original) {
                original = object.material
                markSharedLDrawMaterial(original)
                setOriginalMaterial(object, original)
            }

            if (Array.isArray(original)) {
                const originalList = original
                const current = Array.isArray(object.material) ? object.material : [object.material]
                const matchesOriginal = current.length === originalList.length && current.every((mat, idx) => mat === originalList[idx])
                if (matchesOriginal) {
                    object.material = originalList.map(mat => {
                        const cloned = mat.clone()
                        if (cloned instanceof MeshStandardMaterial) {
                            cloned.emissive.setScalar(0.1)
                        }
                        return cloned
                    })
                } else {
                    for (const mat of current) {
                        if (mat instanceof MeshStandardMaterial) {
                            mat.emissive.setScalar(0.1)
                        }
                    }
                }
            } else if (original instanceof MeshStandardMaterial) {
                if (object.material !== original && object.material instanceof MeshStandardMaterial) {
                    object.material.emissive.setScalar(0.1)
                } else {
                    const cloned = original.clone()
                    cloned.emissive.setScalar(0.1)
                    object.material = cloned
                }
            }
        })
    }
}

export function unselectbyId(model: Group, id: string[]): void {
    for (const partId of id) {
        findEditableObjectById(model, partId)?.traverse(object => {
            if (!(object instanceof Mesh)) {
                return
            }
            const original = getOriginalMaterial(object)
            if (original) {
                const originalSet = collectMaterialSet(original)
                const currentList = Array.isArray(object.material) ? object.material : [object.material]
                for (const mat of currentList) {
                    if (mat && !originalSet.has(mat) && !isSharedLDrawMaterial(mat)) {
                        safeDispose(mat)
                    }
                }
                object.material = original
                return
            }
            const currentList = Array.isArray(object.material) ? object.material : [object.material]
            for (const mat of currentList) {
                if (mat instanceof MeshStandardMaterial && !isSharedLDrawMaterial(mat)) {
                    mat.emissive.setScalar(0)
                }
            }
        })
    }
}

export function removeGridHelpers(root: Object3D | null | undefined): number {
    if (!root) {
        return 0
    }
    const grids: GridHelper[] = []
    root.traverse(node => {
        if (node instanceof GridHelper) {
            grids.push(node)
        }
    })
    for (const grid of grids) {
        if (grid.parent) {
            grid.parent.remove(grid)
        }
        safeDispose(grid.geometry)
        if (Array.isArray(grid.material)) {
            grid.material.forEach(mat => safeDispose(mat))
        } else {
            safeDispose(grid.material)
        }
    }
    return grids.length
}

export function updateHelper(model: Group, id: string[], movement: Vector3 = new Vector3(0, 0, 0)): void {
    model.children.find(obj => obj.name == 'manipulator')?.position.add(movement)
    const parts = id
        .map(partId => findEditableObjectById(model, partId))
        .filter((obj): obj is Object3D => Boolean(obj))
    const box = model.children.find(obj => obj.name == 'box') as BoxHelper | undefined
    if (box) {
        updateBox({ part: parts[0], parts }, box)
    }
    removeGridHelpers(model)
}

export function updateBox(selection: { part: Object3D, parts: Object3D[] }, box: BoxHelper): void {
    if (!box) {
        return
    }
    if (selection.parts.length > 0) {
        SCRATCH_BOX.makeEmpty()
        for (const part of selection.parts) {
            if (part) {
                if (part.parent) {
                    part.parent.updateWorldMatrix(true, false)
                }
                part.updateMatrixWorld(true)
                expandBoxByVisibleSelection(SCRATCH_BOX, part)
            }
        }
        if (SCRATCH_BOX.isEmpty()) {
            box.visible = false
            return
        }

        if (SCRATCH_BOX.max.y - SCRATCH_BOX.min.y > 4) {
            SCRATCH_BOX.max.y -= 4
        }

        const pad = 4
        SCRATCH_BOX.min.x -= pad
        SCRATCH_BOX.min.y -= pad
        SCRATCH_BOX.min.z -= pad
        SCRATCH_BOX.max.x += pad
        SCRATCH_BOX.max.y += pad
        SCRATCH_BOX.max.z += pad

        let sx = SCRATCH_BOX.max.x - SCRATCH_BOX.min.x
        let sy = SCRATCH_BOX.max.y - SCRATCH_BOX.min.y
        let sz = SCRATCH_BOX.max.z - SCRATCH_BOX.min.z

        SCRATCH_CENTER.set(
            (SCRATCH_BOX.min.x + SCRATCH_BOX.max.x) / 2,
            (SCRATCH_BOX.min.y + SCRATCH_BOX.max.y) / 2,
            (SCRATCH_BOX.min.z + SCRATCH_BOX.max.z) / 2
        )

        if (box.parent) {
            box.parent.updateWorldMatrix(true, false)
            SCRATCH_INV_MATRIX.copy(box.parent.matrixWorld).invert()
            SCRATCH_CENTER.applyMatrix4(SCRATCH_INV_MATRIX)
            SCRATCH_PARENT_SCALE.setFromMatrixScale(box.parent.matrixWorld)
            if (SCRATCH_PARENT_SCALE.x > 0) sx /= SCRATCH_PARENT_SCALE.x
            if (SCRATCH_PARENT_SCALE.y > 0) sy /= SCRATCH_PARENT_SCALE.y
            if (SCRATCH_PARENT_SCALE.z > 0) sz /= SCRATCH_PARENT_SCALE.z
        }

        SCRATCH_BOX_MESH.scale.set(sx, sy, sz)
        SCRATCH_BOX_MESH.position.copy(SCRATCH_CENTER)
        SCRATCH_BOX_MESH.updateMatrixWorld()

        box.setFromObject(SCRATCH_BOX_MESH)
        box.visible = true
    } else {
        box.visible = false
    }
}

export function updateGrid(model: Group): void {
    removeGridHelpers(model)
}

export function selectCleanup(operationlist: AbstractOperation[], userId: string, versionId: string = null): AbstractOperation[] {
    const result: AbstractOperation[] = []
    let usedIds: string[] = []
    for (const operation of operationlist) {
        const currentIds = operation.getIds()
        switch (operation.type) {
            case 'select':
                continue
            case 'move':
            case 'rotate':
            case 'color change':
            case 'reparent':
            case 'submodel':
            case 'constraint':
            case 'variant':
                if (currentIds.length != usedIds.length || !currentIds.every(id => usedIds.includes(id))) {
                    result.push(new SelectOperation(shortid(), userId, versionId, Date.now(), currentIds, usedIds))
                    usedIds = currentIds
                }
                break
            case 'delete':
                if (currentIds.length != usedIds.length || !currentIds.every(id => usedIds.includes(id))) {
                    result.push(new SelectOperation(shortid(), userId, versionId, Date.now(), currentIds, usedIds))
                }
                usedIds = []
                break
            case 'insert':
                if (usedIds.length != 0) {
                    result.push(new SelectOperation(shortid(), userId, versionId, Date.now(), [], usedIds))
                }
                usedIds = currentIds
                break
            default:
                throw new Error(`Unknown operation detected: ${operation.type}`)
        }
        result.push(operation)
    }
    return result
}

export async function renderPreparation(currentOperation: AbstractOperation, renderModel: Group, availableMaterials: Material[], ldrawLoader: LDrawLoader): Promise<Group> {
    if (currentOperation instanceof InsertOperation && !currentOperation.id.every(id => Boolean(findEditableObjectById(renderModel, id)))) {
        await currentOperation.redo(renderModel, ldrawLoader)
    }

    renderModel.remove(...renderModel.children.filter(child => !isEditableModelObject(child)))

    let brickMaterial: Material
    const transparentMaterial = availableMaterials.find(mat => mat.name == ' Trans_Clear')
    const coloredParts = currentOperation.getIds()
    if (currentOperation instanceof InsertOperation) {
        brickMaterial = availableMaterials.find(mat => mat.name == ' Green')
    } else if (currentOperation instanceof DeleteOperation) {
        brickMaterial = availableMaterials.find(mat => mat.name == ' Red')
        const box = new BoxHelper(new Mesh(new BoxGeometry()))
        box.name = 'box'
        renderModel.add(box)

        await currentOperation.undo(renderModel, ldrawLoader)
        renderModel.remove(...renderModel.children.filter(child => !isEditableModelObject(child)))
        disposeObjectResources(box)
    } else {
        brickMaterial = availableMaterials.find(mat => mat.name == ' Blue')
    }

    const coloredObjects = new Set<Object3D>(
        coloredParts
            .map(id => findEditableObjectById(renderModel, id))
            .filter((obj): obj is Object3D => Boolean(obj))
    )

    const applyRenderState = (node: Object3D, inheritedSelected: boolean) => {
        const nodeId = typeof node.userData?.['id'] === 'string' ? node.userData['id'] : undefined
        const isColorPart = inheritedSelected || Boolean((nodeId && coloredParts.includes(nodeId)) || coloredObjects.has(node))

        if (node instanceof Mesh) {
            if (hasStandardMaterial(node.material)) {
                if (isColorPart && brickMaterial) {
                    node.material = brickMaterial
                } else if (transparentMaterial) {
                    const cloned = transparentMaterial.clone()
                    if (cloned instanceof MeshStandardMaterial) {
                        cloned.emissive.setScalar(0.1)
                    }
                    node.material = cloned
                }
            } else {
                throw new Error('Material type not supported')
            }
        } else if (node instanceof LineSegments && !(node instanceof GridHelper || node instanceof BoxHelper)) {
            if (isConditionalLineSegments(node)) {
                const targetSource = isColorPart ? brickMaterial : transparentMaterial
                const targetCond = resolveConditionalEdgeMaterial(targetSource)
                if (targetCond) {
                    node.material = targetCond
                }
            } else if (node.material instanceof LineBasicMaterial || Array.isArray(node.material)) {
                if (isColorPart && brickMaterial?.userData?.['edgeMaterial']) {
                    node.material = brickMaterial.userData['edgeMaterial'] as LineBasicMaterial
                } else if (transparentMaterial?.userData?.['edgeMaterial']) {
                    node.material = transparentMaterial.userData['edgeMaterial'] as LineBasicMaterial
                }
            }
        }

        for (const child of node.children) {
            applyRenderState(child, isColorPart)
        }
    }

    for (const child of renderModel.children) {
        applyRenderState(child, false)
    }
    return renderModel
}

export const renderPreperation = renderPreparation

function collectLeafPartKeys(doc: CustomLDrawDocument, submodelMap: Map<string, CustomLDrawSubmodel>, keys: Map<string, { color: string, name: string }>): void {
    const collectFromParts = (parts: CustomLDrawModelPart[]) => {
        for (const part of parts) {
            const subName = part.submodel || (!part.name.toLowerCase().endsWith('.dat') && submodelMap.has(part.name) ? part.name : undefined)
            if (!subName) {
                const key = `${part.color}::${part.name}`
                if (!keys.has(key)) {
                    keys.set(key, { color: part.color, name: part.name })
                }
            }
        }
    }
    collectFromParts(doc.parts)
    for (const submodel of doc.submodels) {
        collectFromParts(submodel.parts)
    }
}

export function populateCustomLDrawGroup(
    targetGroup: Group,
    parts: CustomLDrawModelPart[],
    submodelMap: Map<string, CustomLDrawSubmodel>,
    prototypes: Map<string, Group>,
    stack: Set<string>,
    parentInstanceId: string | null = null
): void {
    const usedIds = new Set<string>()
    for (const part of parts) {
        const baseDocId = toDocumentPartId(part.id) || part.id || shortid()
        let uniqueDocId = baseDocId
        if (usedIds.has(uniqueDocId)) {
            let suffix = 2
            while (usedIds.has(`${baseDocId}#${suffix}`)) {
                suffix++
            }
            uniqueDocId = `${baseDocId}#${suffix}`
        }
        usedIds.add(uniqueDocId)
        const instanceId = buildInstanceId(parentInstanceId, uniqueDocId)

        const subName = part.submodel || (!part.name.toLowerCase().endsWith('.dat') && submodelMap.has(part.name) ? part.name : undefined)
        if (subName && submodelMap.has(subName)) {
            if (stack.has(subName)) {
                continue
            }
            const submodel = submodelMap.get(subName)
            const subGroup = new Group()
            subGroup.name = submodel.name
            subGroup.userData['id'] = instanceId
            subGroup.userData['submodel'] = submodel.name
            subGroup.userData['isSubmodel'] = true
            applyOrientationToObject(subGroup, part.position, part.orientation)
            stack.add(subName)
            populateCustomLDrawGroup(subGroup, submodel.parts, submodelMap, prototypes, stack, instanceId)
            stack.delete(subName)
            targetGroup.add(subGroup)
        } else {
            const prototype = prototypes.get(`${part.color}::${part.name}`)
            if (!prototype) {
                continue
            }
            const copy = instantiateWrappedPart(prototype, instanceId, part.name)
            if (!copy) {
                continue
            }
            applyOrientationToObject(copy, part.position, part.orientation)
            targetGroup.add(copy)
        }
    }
}

export async function parseCustomLDrawModel(ldrawLoader: LDrawLoader, materialLoading: Promise<void>, data: string): Promise<Group> {
    await materialLoading

    const group = new Group()
    const parsed = JSON.parse(data) as CustomLDrawModel
    const doc = normalizeCustomLDrawModel(parsed)

    const submodelMap = new Map<string, CustomLDrawSubmodel>()
    for (const submodel of doc.submodels) {
        submodelMap.set(submodel.name, submodel)
    }

    const leafKeys = new Map<string, { color: string, name: string }>()
    collectLeafPartKeys(doc, submodelMap, leafKeys)

    const prototypes = new Map<string, Group>()
    await Promise.all(
        Array.from(leafKeys.entries()).map(async ([key, spec]) => {
            const snippet = `1 ${spec.color} 0 0 0 1 0 0 0 1 0 0 0 1 ${spec.name}`
            const loaded = await parseLDrawSnippet(ldrawLoader, snippet)
            prototypes.set(key, loaded)
        })
    )

    populateCustomLDrawGroup(group, doc.parts, submodelMap, prototypes, new Set<string>())
    group.rotation.x = Math.PI

    return group
}

export async function parseCustomLDrawDelta(data: string): Promise<AbstractOperation[]> {
    const parsedData = JSON.parse(data) as SerializedOperation[]
    if (!Array.isArray(parsedData)) {
        throw new Error('Invalid custom LDraw delta format: expected array')
    }

    return parsedData.map(obj => {
        switch (obj.type) {
            case "insert":
                return new InsertOperation(
                    obj.operationId,
                    obj.userId,
                    obj.versionId,
                    obj.timestamp,
                    obj.id || [],
                    obj.part || [],
                    obj.color || [],
                    (obj.position || []).map(pos => new Vector3(pos.x, pos.y, pos.z)),
                    (Array.isArray(obj.rotation) ? obj.rotation : []).map(rot => parseSerializedEuler(rot)),
                    obj.parentIds
                )
            case "select":
                return new SelectOperation(obj.operationId, obj.userId, obj.versionId, obj.timestamp, obj.after || [], obj.before || [])
            case "move":
                return new MoveOperation(
                    obj.operationId,
                    obj.userId,
                    obj.versionId,
                    obj.timestamp,
                    obj.id || [],
                    new Vector3(obj.movement?.x ?? 0, obj.movement?.y ?? 0, obj.movement?.z ?? 0)
                )
            case "rotate":
                return new RotateOperation(
                    obj.operationId,
                    obj.userId,
                    obj.versionId,
                    obj.timestamp,
                    obj.id || [],
                    obj.selId,
                    Number(obj.rotation ?? 0),
                    obj.center ? new Vector3(obj.center.x, obj.center.y, obj.center.z) : undefined
                )
            case "delete":
                return new DeleteOperation(
                    obj.operationId,
                    obj.userId,
                    obj.versionId,
                    obj.timestamp,
                    obj.id || [],
                    obj.part || [],
                    obj.color || [],
                    (obj.position || []).map(pos => new Vector3(pos.x, pos.y, pos.z)),
                    (Array.isArray(obj.rotation) ? obj.rotation : []).map(rot => parseSerializedEuler(rot)),
                    obj.snapshots,
                    obj.parentIds
                )
            case "color change":
                return new ColorOperation(obj.operationId, obj.userId, obj.versionId, obj.timestamp, obj.id || [], obj.oldcolor || [], obj.newcolor || '')
            case "reparent":
                return new ReparentOperation(
                    obj.operationId,
                    obj.userId,
                    obj.versionId,
                    obj.timestamp,
                    obj.id || [],
                    obj.oldParentIds || [],
                    obj.newParentIds || [],
                    (obj.oldPositions || []).map(pos => new Vector3(pos.x, pos.y, pos.z)),
                    (obj.newPositions || []).map(pos => new Vector3(pos.x, pos.y, pos.z)),
                    (Array.isArray(obj.oldRotations) ? obj.oldRotations : []).map(rot => parseSerializedEuler(rot)),
                    (Array.isArray(obj.newRotations) ? obj.newRotations : []).map(rot => parseSerializedEuler(rot)),
                    obj.newIds
                )
            case "submodel":
                return new SubmodelOperation(
                    obj.operationId,
                    obj.userId,
                    obj.versionId,
                    obj.timestamp,
                    (obj.action as 'insert' | 'delete' | 'rename' | 'update') || 'update',
                    obj.patch ?? { targetIds: [], beforeSubmodels: [], afterSubmodels: [], beforeParentLinks: [], afterParentLinks: [] }
                )
            case "constraint":
                return new ConstraintOperation(
                    obj.operationId,
                    obj.userId,
                    obj.versionId,
                    obj.timestamp,
                    obj.scope ?? 'local',
                    obj.patch ?? { targetIds: [], beforeSubmodels: [], afterSubmodels: [], beforeParentLinks: [], afterParentLinks: [] }
                )
            case "variant":
                return new VariantOperation(
                    obj.operationId,
                    obj.userId,
                    obj.versionId,
                    obj.timestamp,
                    (obj.action as 'upsert' | 'delete') || 'upsert',
                    obj.patch ?? { targetIds: [], beforeSubmodels: [], afterSubmodels: [], beforeParentLinks: [], afterParentLinks: [] }
                )
            default:
                throw new Error(`Unsupported delta operation type: ${obj.type}`)
        }
    })
}
