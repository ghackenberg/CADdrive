import shortid from 'shortid'
import { Box3, BoxGeometry, BoxHelper, Euler, EulerOrder, GridHelper, Group, LineBasicMaterial, LineSegments, Material, Mesh, MeshStandardMaterial, Object3D, Vector3 } from 'three'
import type { LDrawLoader } from 'three/examples/jsm/loaders/LDrawLoader'

import { applyOrientationToObject, CustomLDrawDocument, CustomLDrawModel, CustomLDrawModelPart, CustomLDrawSubmodel, normalizeCustomLDrawModel } from './custom'
import { AbstractOperation, ColorOperation, DeleteOperation, InsertOperation, MoveOperation, RotateOperation, SelectOperation } from './operation'

export * from './custom'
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
    rotation?: { x: number, y: number, z: number, order?: EulerOrder }[] | number
    after?: string[]
    before?: string[]
    movement?: { x: number, y: number, z: number }
    selId?: string
    center?: { x: number, y: number, z: number }
    oldcolor?: string[]
    newcolor?: string
}

const SCRATCH_BOX = new Box3()
const SCRATCH_BOX_MESH = new Mesh(new BoxGeometry(1, 1, 1))

export function isEditableModelObject(obj: Object3D): boolean {
    return Boolean(obj.name?.endsWith('.dat') || obj.userData['isSubmodel'])
}

export function findEditableObjectById(root: Object3D, id: string): Object3D | undefined {
    for (const child of root.children) {
        if (child.userData['id'] === id) {
            return child
        }
        if (child instanceof Group && child.userData['isSubmodel']) {
            const nested = findEditableObjectById(child, id)
            if (nested) {
                return nested
            }
        }
    }
    return undefined
}

export async function parseLDrawSnippet(ldrawLoader: LDrawLoader, data: string): Promise<Group> {
    const loader = ldrawLoader as unknown as LDrawLoaderParseable
    if (loader.partsCache?.parseModel && loader.materialLibrary && loader.applyMaterialsToMesh && loader.computeBuildingSteps) {
        try {
            const group = await loader.partsCache.parseModel(data, loader.materialLibrary)
            loader.applyMaterialsToMesh(group, '16', loader.materialLibrary, true)
            loader.computeBuildingSteps(group)
            group.userData['fileName'] = ''
            return group
        } catch (error) {
            throw error instanceof Error ? error : new Error(String(error))
        }
    }
    return new Promise<Group>((resolve, reject) => {
        try {
            loader.parse(
                data,
                resolve,
                (error: unknown) => reject(error instanceof Error ? error : new Error(String(error)))
            )
        } catch (error) {
            reject(error instanceof Error ? error : new Error(String(error)))
        }
    })
}

export function applyStandardMaterial(mesh: Mesh, baseMaterial: Material, emissiveScalar = 0): void {
    const previous = mesh.material
    const cloned = baseMaterial.clone()
    if (cloned instanceof MeshStandardMaterial) {
        cloned.emissive.setScalar(emissiveScalar)
    } else {
        cloned.dispose()
        throw new Error('Material type not supported')
    }
    if (previous && !Array.isArray(previous) && previous !== mesh.userData['originalMaterial'] && previous !== baseMaterial) {
        previous.dispose()
    }
    mesh.userData['originalMaterial'] = baseMaterial
    mesh.material = cloned
}

export function applyEdgeMaterial(lineSegments: LineSegments, edgeMaterial: LineBasicMaterial | undefined): void {
    if (edgeMaterial && lineSegments.material instanceof LineBasicMaterial) {
        lineSegments.material = edgeMaterial
    }
}

export function disposeObjectResources(root: Object3D): void {
    root.traverse(object => {
        if (object instanceof Mesh || object instanceof LineSegments) {
            object.geometry?.dispose()
            const mat = object.material
            if (Array.isArray(mat)) {
                for (const item of mat) {
                    if (item !== object.userData['originalMaterial']) {
                        item.dispose()
                    }
                }
            } else if (mat && mat !== object.userData['originalMaterial']) {
                mat.dispose()
            }
        }
    })
}

export function selectbyId(model: Group, id: string[]): void {
    for (const partId of id) {
        findEditableObjectById(model, partId)?.traverse(object => {
            if (object instanceof Mesh && object.material instanceof MeshStandardMaterial) {
                if (!object.userData['originalMaterial']) {
                    object.userData['originalMaterial'] = object.material
                }
                const original = object.userData['originalMaterial'] as Material
                if (object.material !== original) {
                    object.material.emissive.setScalar(0.1)
                } else {
                    const cloned = object.material.clone()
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
            if (object instanceof Mesh && object.material instanceof MeshStandardMaterial) {
                const original = object.userData['originalMaterial'] as Material | undefined
                if (original && object.material !== original) {
                    object.material.dispose()
                    object.material = original
                } else {
                    object.material.emissive.setScalar(0)
                }
            }
        })
    }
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
    updateGrid(model)
}

export function updateBox(selection: { part: Object3D, parts: Object3D[] }, box: BoxHelper): void {
    if (!box) {
        return
    }
    if (selection.parts.length > 0) {
        SCRATCH_BOX.makeEmpty()
        for (const part of selection.parts) {
            if (part) {
                SCRATCH_BOX.expandByObject(part, true)
            }
        }
        if (SCRATCH_BOX.isEmpty()) {
            box.visible = false
            return
        }

        SCRATCH_BOX.max.y -= 4

        const pad = 4
        SCRATCH_BOX.min.x -= pad
        SCRATCH_BOX.min.y -= pad
        SCRATCH_BOX.min.z -= pad
        SCRATCH_BOX.max.x += pad
        SCRATCH_BOX.max.y += pad
        SCRATCH_BOX.max.z += pad

        const sx = SCRATCH_BOX.max.x - SCRATCH_BOX.min.x
        const sy = SCRATCH_BOX.max.y - SCRATCH_BOX.min.y
        const sz = SCRATCH_BOX.max.z - SCRATCH_BOX.min.z

        const cx = (SCRATCH_BOX.min.x + SCRATCH_BOX.max.x) / 2
        const cy = (SCRATCH_BOX.min.y + SCRATCH_BOX.max.y) / 2
        const cz = (SCRATCH_BOX.min.z + SCRATCH_BOX.max.z) / 2

        SCRATCH_BOX_MESH.scale.set(sx, sy, sz)
        SCRATCH_BOX_MESH.position.set(cx, -cy, -cz)
        SCRATCH_BOX_MESH.updateMatrixWorld()

        box.setFromObject(SCRATCH_BOX_MESH)
        box.visible = true
    } else {
        box.visible = false
    }
}

export function updateGrid(model: Group): void {
    for (let i = model.children.length - 1; i >= 0; i--) {
        const child = model.children[i]
        if (child instanceof GridHelper) {
            model.remove(child)
            child.geometry?.dispose()
            if (Array.isArray(child.material)) {
                child.material.forEach(mat => mat.dispose())
            } else {
                child.material?.dispose()
            }
        }
    }

    const bboxModel = new Box3()
    const editableChildren = model.children.filter(isEditableModelObject)
    if (editableChildren.length > 0) {
        for (const child of editableChildren) {
            bboxModel.expandByObject(child, true)
        }
    } else {
        bboxModel.expandByObject(model)
    }

    if (bboxModel.isEmpty() || !Number.isFinite(bboxModel.min.x) || !Number.isFinite(bboxModel.max.x) || !Number.isFinite(bboxModel.min.z) || !Number.isFinite(bboxModel.max.z)) {
        const size = 240
        const divisions = size / 20
        const grid = new GridHelper(size, divisions, '#000', '#333')
        model.add(grid)
        return
    }

    const x = Math.max(Math.abs(bboxModel.min.x), Math.abs(bboxModel.max.x))
    const z = Math.max(Math.abs(bboxModel.min.z), Math.abs(bboxModel.max.z))
    const s = Math.min(Math.max(x, z) * 2, 20000)
    const size = (Math.ceil(s / 20) + (Math.ceil(s / 20) % 2 ? 1 : 0) + 2) * 20
    const divisions = Math.max(1, size / 20)
    const grid = new GridHelper(size, divisions, '#000', '#333')
    model.add(grid)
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
    } else {
        brickMaterial = availableMaterials.find(mat => mat.name == ' Blue')
    }

    for (const child of renderModel.children) {
        const isColorPart = coloredParts.includes(child.userData['id'])
        child.traverse(object => {
            if (object instanceof Mesh) {
                if (object.material instanceof MeshStandardMaterial) {
                    if (isColorPart) {
                        object.material = brickMaterial
                    } else if (transparentMaterial) {
                        const cloned = transparentMaterial.clone()
                        if (cloned instanceof MeshStandardMaterial) {
                            cloned.emissive.setScalar(0.1)
                        }
                        object.material = cloned
                    }
                } else {
                    throw new Error('Material type not supported')
                }
            } else if (object instanceof LineSegments) {
                if (object.material instanceof LineBasicMaterial) {
                    if (isColorPart) {
                        object.material = brickMaterial.userData['edgeMaterial'] as LineBasicMaterial
                    } else if (transparentMaterial) {
                        object.material = transparentMaterial.userData['edgeMaterial'] as LineBasicMaterial
                    }
                }
            }
        })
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

function populateCustomLDrawGroup(
    targetGroup: Group,
    parts: CustomLDrawModelPart[],
    submodelMap: Map<string, CustomLDrawSubmodel>,
    prototypes: Map<string, Group>,
    stack: Set<string>
): void {
    for (const part of parts) {
        const subName = part.submodel || (!part.name.toLowerCase().endsWith('.dat') && submodelMap.has(part.name) ? part.name : undefined)
        if (subName && submodelMap.has(subName)) {
            if (stack.has(subName)) {
                continue
            }
            const submodel = submodelMap.get(subName)
            const subGroup = new Group()
            subGroup.name = submodel.name
            subGroup.userData['id'] = part.id
            subGroup.userData['submodel'] = submodel.name
            subGroup.userData['isSubmodel'] = true
            applyOrientationToObject(subGroup, part.position, part.orientation)
            stack.add(subName)
            populateCustomLDrawGroup(subGroup, submodel.parts, submodelMap, prototypes, stack)
            stack.delete(subName)
            targetGroup.add(subGroup)
        } else {
            const prototype = prototypes.get(`${part.color}::${part.name}`)
            if (!prototype) {
                continue
            }
            for (const protoChild of prototype.children) {
                const copy = protoChild.clone(true)
                copy.userData['id'] = part.id
                applyOrientationToObject(copy, part.position, part.orientation)
                targetGroup.add(copy)
            }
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
                    (Array.isArray(obj.rotation) ? obj.rotation : []).map(rot => new Euler(rot.x, rot.y, rot.z, rot.order))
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
                    (Array.isArray(obj.rotation) ? obj.rotation : []).map(rot => new Euler(rot.x, rot.y, rot.z, rot.order))
                )
            case "color change":
                return new ColorOperation(obj.operationId, obj.userId, obj.versionId, obj.timestamp, obj.id || [], obj.oldcolor || [], obj.newcolor || '')
            default:
                throw new Error(`Unsupported delta operation type: ${obj.type}`)
        }
    })
}
