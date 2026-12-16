import { Box3, BoxHelper, Euler, EulerOrder, Group, LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshStandardMaterial, Object3D, Quaternion, Vector3 } from "three"
import type { LDrawLoader } from "three/examples/jsm/loaders/LDrawLoader"

import { CustomLDrawDocument, CustomLDrawModelPart, CustomLDrawSubmodel } from "./custom"
import { assignInstanceIds, buildInstanceId, toDocumentPartId } from "./instanceId"
import { applyEdgeMaterial, applyStandardMaterial, disposeObjectResources, findEditableObjectById, getEditableObjectColorCode, getOriginalMaterial, hasStandardMaterial, instantiateWrappedPart, isConditionalLineSegments, isEditableModelObject, isSharedLDrawMaterial, parseCustomLDrawModel, parseLDrawSnippet, selectbyId, unselectbyId, updateBox, updateHelper } from "./main"

export interface DeletedPartSnapshot {
    id: string
    name: string
    color: string
    position: { x: number, y: number, z: number }
    rotation: { x: number, y: number, z: number, order?: EulerOrder }
    scale?: { x: number, y: number, z: number }
    isSubmodel?: boolean
    submodel?: string
    parentId?: string
    children?: DeletedPartSnapshot[]
}

export abstract class AbstractOperation {
    constructor(public type: string, public operationId: string, public userId: string, public versionId: string, public timestamp: number) {
        // empty
    }
    abstract undo(model: Group, ldrawLoader: LDrawLoader): Promise<void>
    abstract redo(model: Group, ldrawLoader: LDrawLoader): Promise<void>
    abstract operatesWithId(id: string): boolean
    abstract getIds(): string[]
    abstract cloneWithMeta(overrides?: Partial<Pick<AbstractOperation, 'operationId' | 'userId' | 'versionId' | 'timestamp'>>): AbstractOperation
}

function getManipulator(model: Group): Group | undefined {
    return model.children.find(obj => obj.name === 'manipulator') as Group | undefined
}

function getBoxHelper(model: Group): BoxHelper | undefined {
    return model.children.find(obj => obj.name === 'box') as BoxHelper | undefined
}

function getObjectPositionInModel(model: Group, obj: Object3D): Vector3 {
    if (!obj.parent || obj.parent === model) {
        return obj.position.clone()
    }
    model.updateMatrixWorld(true)
    const worldPos = obj.getWorldPosition(new Vector3())
    return model.worldToLocal(worldPos)
}

function cloneDeletedSnapshot(snapshot: DeletedPartSnapshot | undefined): DeletedPartSnapshot | undefined {
    if (!snapshot) {
        return undefined
    }
    return {
        id: snapshot.id,
        name: snapshot.name,
        color: snapshot.color,
        position: { ...snapshot.position },
        rotation: { ...snapshot.rotation },
        ...(snapshot.scale ? { scale: { ...snapshot.scale } } : {}),
        ...(snapshot.isSubmodel !== undefined ? { isSubmodel: snapshot.isSubmodel } : {}),
        ...(snapshot.submodel !== undefined ? { submodel: snapshot.submodel } : {}),
        ...(snapshot.parentId !== undefined ? { parentId: snapshot.parentId } : {}),
        ...(snapshot.children ? { children: snapshot.children.map(child => cloneDeletedSnapshot(child)).filter((c): c is DeletedPartSnapshot => Boolean(c)) } : {})
    }
}

export function captureDeletedPartSnapshot(target: Object3D, model: Group, fallbackColor?: string): DeletedPartSnapshot {
    const isSubmodel = Boolean(target.userData?.['isSubmodel'])
    const parentId = target.parent && target.parent !== model && typeof target.parent.userData?.['id'] === 'string'
        ? String(target.parent.userData['id'])
        : undefined
    const id = typeof target.userData?.['id'] === 'string' ? target.userData['id'] : ''
    const resolvedColor = isSubmodel
        ? (fallbackColor || '16')
        : (() => {
            const detected = getEditableObjectColorCode(target)
            return detected !== '16' || !fallbackColor ? detected : fallbackColor
        })()
    const hasCustomScale = Math.abs(target.scale.x - 1) > 1e-6 || Math.abs(target.scale.y - 1) > 1e-6 || Math.abs(target.scale.z - 1) > 1e-6

    const snapshot: DeletedPartSnapshot = {
        id,
        name: target.name,
        color: resolvedColor,
        position: { x: target.position.x, y: target.position.y, z: target.position.z },
        rotation: { x: target.rotation.x, y: target.rotation.y, z: target.rotation.z, order: target.rotation.order },
        ...(hasCustomScale ? { scale: { x: target.scale.x, y: target.scale.y, z: target.scale.z } } : {}),
        ...(parentId ? { parentId } : {})
    }

    if (isSubmodel) {
        snapshot.isSubmodel = true
        snapshot.submodel = typeof target.userData?.['submodel'] === 'string' ? target.userData['submodel'] : target.name
        snapshot.children = target.children
            .filter(isEditableModelObject)
            .map(child => captureDeletedPartSnapshot(child, model))
    }

    return snapshot
}

function isObjectSelected(target: Object3D): boolean {
    let selected = false
    target.traverse(node => {
        if (selected || !(node instanceof Mesh)) {
            return
        }
        const original = getOriginalMaterial(node)
        const legacyOriginal = node.userData?.['originalMaterial'] as unknown
        const origMats = new Set<unknown>()
        for (const source of [original, legacyOriginal]) {
            if (!source) {
                continue
            }
            if (Array.isArray(source)) {
                source.forEach(item => item && origMats.add(item))
            } else {
                origMats.add(source)
            }
        }
        const mats = Array.isArray(node.material) ? node.material : [node.material]
        for (const mat of mats) {
            if (mat instanceof MeshStandardMaterial && mat.emissive.r > 0.01 && !origMats.has(mat) && !isSharedLDrawMaterial(mat)) {
                selected = true
                break
            }
        }
    })
    return selected
}

export class InsertOperation extends AbstractOperation {
    constructor(
        operationId: string,
        userId: string,
        versionId: string,
        timestamp: number,
        public id: string[],
        public part: string[],
        public color: string[],
        public position: Vector3[],
        public rotation: Euler[],
        public parentIds?: (string | undefined)[]
    ) {
        super('insert', operationId, userId, versionId, timestamp)
    }

    override async undo(model: Group): Promise<void> {
        unselectbyId(model, this.id)

        for (const element of this.id) {
            const target = findEditableObjectById(model, element)
            if (target) {
                (target.parent || model).remove(target)
                disposeObjectResources(target)
            }
        }
        const manipulator = getManipulator(model)
        if (manipulator) {
            manipulator.visible = false
        }
        model.userData['selectedIds'] = []
        updateHelper(model, [])
    }

    override async redo(model: Group, ldrawLoader: LDrawLoader): Promise<void> {
        unselectbyId(model, this.id)

        const parsedGroups = await Promise.all(
            this.id.map((_, index) =>
                parseLDrawSnippet(ldrawLoader, `1 ${this.color[index]} 0 0 0 1 0 0 0 1 0 0 0 1 ${this.part[index]}`)
            )
        )

        const insertedParts: Object3D[] = []
        for (let index = 0; index < this.id.length; index++) {
            const subgroup = parsedGroups[index]
            const partId = this.id[index]
            const partName = this.part[index]
            if (!subgroup || !partId) {
                continue
            }
            const copy = instantiateWrappedPart(subgroup, partId, partName)
            if (!copy) {
                continue
            }
            const pos = this.position[index]
            const rot = this.rotation[index]
            if (pos) {
                copy.position.set(pos.x, pos.y, pos.z)
            }
            if (rot) {
                copy.rotation.set(rot.x, rot.y, rot.z, rot.order)
            }
            const parentId = this.parentIds?.[index]
            const parentTarget = parentId ? findEditableObjectById(model, parentId) : undefined
            ;(parentTarget instanceof Group ? parentTarget : model).add(copy)
            insertedParts.push(copy)
        }
        selectbyId(model, this.id)
        model.userData['selectedIds'] = [...this.id]
        updateHelper(model, this.id)
        const manipulator = getManipulator(model)
        if (manipulator) {
            if (insertedParts.length > 0) {
                const lastPart = insertedParts[insertedParts.length - 1]
                if (lastPart) {
                    manipulator.position.copy(getObjectPositionInModel(model, lastPart))
                    manipulator.visible = true
                }
            } else if (this.position.length > 0) {
                const lastPos = this.position[this.position.length - 1]
                if (lastPos) {
                    manipulator.position.set(lastPos.x, lastPos.y, lastPos.z)
                    manipulator.visible = true
                }
            }
        }
    }

    override operatesWithId(id: string): boolean {
        return this.id.includes(id)
    }

    override getIds(): string[] {
        return this.id
    }

    override cloneWithMeta(overrides?: Partial<Pick<AbstractOperation, 'operationId' | 'userId' | 'versionId' | 'timestamp'>>): InsertOperation {
        return new InsertOperation(
            overrides?.operationId ?? this.operationId,
            overrides?.userId ?? this.userId,
            overrides?.versionId !== undefined ? overrides.versionId : this.versionId,
            overrides?.timestamp ?? this.timestamp,
            [...this.id],
            [...this.part],
            [...this.color],
            this.position.map(pos => pos.clone()),
            this.rotation.map(rot => rot.clone()),
            this.parentIds ? [...this.parentIds] : undefined
        )
    }
}

export class SelectOperation extends AbstractOperation {
    constructor(operationId: string, userId: string, versionId: string, timestamp: number, public after: string[], public before: string[]) {
        super('select', operationId, userId, versionId, timestamp)
    }

    private applySelection(model: Group, targetIds: string[], previousIds: string[]) {
        unselectbyId(model, previousIds)
        model.userData['selectedIds'] = [...targetIds]

        const parts = targetIds
            .map(id => findEditableObjectById(model, id))
            .filter((obj): obj is Object3D => Boolean(obj))

        const manipulator = getManipulator(model)
        if (parts.length > 0) {
            selectbyId(model, targetIds)
            if (manipulator) {
                if (parts.length === 1) {
                    manipulator.position.copy(getObjectPositionInModel(model, parts[0]))
                } else {
                    model.updateMatrixWorld(true)
                    const groupBox = new Box3()
                    for (const part of parts) {
                        groupBox.expandByObject(part, true)
                    }
                    if (!groupBox.isEmpty()) {
                        const center = groupBox.getCenter(new Vector3())
                        if (Math.abs(model.rotation.x - Math.PI) < 0.01) {
                            manipulator.position.set(center.x, 4 - groupBox.max.y, -center.z)
                        } else {
                            manipulator.position.copy(model.worldToLocal(center))
                        }
                    }
                }
                manipulator.visible = true
            }
        } else if (manipulator) {
            manipulator.visible = false
        }

        const box = getBoxHelper(model)
        if (box) {
            updateBox({ parts, part: parts.length === 1 ? parts[0] : undefined }, box)
        }
    }

    override async undo(model: Group): Promise<void> {
        this.applySelection(model, this.before, this.after)
    }

    override async redo(model: Group): Promise<void> {
        this.applySelection(model, this.after, this.before)
    }

    override operatesWithId(id: string): boolean {
        return this.after.includes(id) || this.before.includes(id)
    }

    override getIds(): string[] {
        return this.after
    }

    override cloneWithMeta(overrides?: Partial<Pick<AbstractOperation, 'operationId' | 'userId' | 'versionId' | 'timestamp'>>): SelectOperation {
        return new SelectOperation(
            overrides?.operationId ?? this.operationId,
            overrides?.userId ?? this.userId,
            overrides?.versionId !== undefined ? overrides.versionId : this.versionId,
            overrides?.timestamp ?? this.timestamp,
            [...this.after],
            [...this.before]
        )
    }
}

export class MoveOperation extends AbstractOperation {
    constructor(operationId: string, userId: string, versionId: string, timestamp: number, public id: string[], public movement: Vector3) {
        super('move', operationId, userId, versionId, timestamp)
    }

    private moveBy(model: Group, delta: Vector3): void {
        const hasNestedTarget = this.id.some(element => {
            const target = findEditableObjectById(model, element)
            return Boolean(target?.parent && target.parent !== model)
        })
        if (hasNestedTarget) {
            model.updateMatrixWorld(true)
        }
        for (const element of this.id) {
            const target = findEditableObjectById(model, element)
            if (!target) {
                continue
            }
            if (target.parent && target.parent !== model) {
                const worldDelta = model.localToWorld(delta.clone()).sub(model.localToWorld(new Vector3(0, 0, 0)))
                const parentOriginWorld = target.parent.localToWorld(new Vector3(0, 0, 0))
                const localDelta = target.parent.worldToLocal(parentOriginWorld.add(worldDelta))
                target.position.add(localDelta)
            } else {
                target.position.add(delta)
            }
        }
        updateHelper(model, this.id, delta)
    }

    override async undo(model: Group): Promise<void> {
        this.moveBy(model, this.movement.clone().negate())
    }

    override async redo(model: Group): Promise<void> {
        this.moveBy(model, this.movement)
    }

    override operatesWithId(id: string): boolean {
        return this.id.includes(id)
    }

    override getIds(): string[] {
        return this.id
    }

    override cloneWithMeta(overrides?: Partial<Pick<AbstractOperation, 'operationId' | 'userId' | 'versionId' | 'timestamp'>>): MoveOperation {
        return new MoveOperation(
            overrides?.operationId ?? this.operationId,
            overrides?.userId ?? this.userId,
            overrides?.versionId !== undefined ? overrides.versionId : this.versionId,
            overrides?.timestamp ?? this.timestamp,
            [...this.id],
            this.movement.clone()
        )
    }
}

export class RotateOperation extends AbstractOperation {
    constructor(
        operationId: string,
        userId: string,
        versionId: string,
        timestamp: number,
        public id: string[],
        public selId: string,
        public rotation: number,
        public center?: Vector3
    ) {
        super('rotate', operationId, userId, versionId, timestamp)
    }

    private resolveRotationCenter(model: Group): Vector3 | undefined {
        if (this.center) {
            const manipulator = getManipulator(model)
            if (manipulator) {
                manipulator.position.copy(this.center)
            }
            return this.center
        }
        if (this.selId) {
            const target = findEditableObjectById(model, this.selId)
            return target ? getObjectPositionInModel(model, target) : undefined
        }
        model.updateMatrixWorld(true)
        const box = new Box3()
        let hasPart = false
        for (const partId of this.id) {
            const part = findEditableObjectById(model, partId)
            if (part) {
                box.expandByObject(part, true)
                hasPart = true
            }
        }
        if (!hasPart) {
            return undefined
        }
        const center = box.getCenter(new Vector3())
        const resolved = Math.abs(model.rotation.x - Math.PI) < 0.01
            ? new Vector3(center.x, 4 - box.max.y, -center.z)
            : model.worldToLocal(center.clone())
        this.center = resolved.clone()
        const manipulator = getManipulator(model)
        if (manipulator) {
            manipulator.position.copy(resolved)
        }
        return this.center
    }

    private rotateBy(model: Group, angle: number) {
        const rotationCenter = this.resolveRotationCenter(model)
        if (!rotationCenter) {
            return
        }
        const yAxis = new Vector3(0, 1, 0)
        const qY = new Quaternion().setFromAxisAngle(yAxis, angle)
        for (const element of this.id) {
            const object = findEditableObjectById(model, element)
            if (!object) {
                continue
            }
            if (!object.parent || object.parent === model) {
                const rotationVec = object.position.clone().sub(rotationCenter)
                object.position.copy(rotationCenter).add(rotationVec.applyAxisAngle(yAxis, angle))
                object.quaternion.premultiply(qY)
            } else {
                model.updateMatrixWorld(true)
                const worldCenter = model.localToWorld(rotationCenter.clone())
                const localCenter = object.parent.worldToLocal(worldCenter)
                const worldY = yAxis.clone().transformDirection(model.matrixWorld)
                const parentInv = new Matrix4().copy(object.parent.matrixWorld).invert()
                const localY = worldY.transformDirection(parentInv).normalize()
                const rotationVec = object.position.clone().sub(localCenter)
                object.position.copy(localCenter).add(rotationVec.applyAxisAngle(localY, angle))
                object.quaternion.premultiply(new Quaternion().setFromAxisAngle(localY, angle))
            }
        }
        updateHelper(model, this.id)
    }

    override async undo(model: Group): Promise<void> {
        this.rotateBy(model, -this.rotation)
    }

    override async redo(model: Group): Promise<void> {
        this.rotateBy(model, this.rotation)
    }

    override operatesWithId(id: string): boolean {
        return this.id.includes(id)
    }

    override getIds(): string[] {
        return this.id
    }

    override cloneWithMeta(overrides?: Partial<Pick<AbstractOperation, 'operationId' | 'userId' | 'versionId' | 'timestamp'>>): RotateOperation {
        return new RotateOperation(
            overrides?.operationId ?? this.operationId,
            overrides?.userId ?? this.userId,
            overrides?.versionId !== undefined ? overrides.versionId : this.versionId,
            overrides?.timestamp ?? this.timestamp,
            [...this.id],
            this.selId,
            this.rotation,
            this.center?.clone()
        )
    }
}

export class DeleteOperation extends AbstractOperation {
    constructor(
        operationId: string,
        userId: string,
        versionId: string,
        timestamp: number,
        public id: string[],
        public part: string[],
        public color: string[],
        public position: Vector3[],
        public rotation: Euler[],
        public snapshots?: (DeletedPartSnapshot | undefined)[],
        public parentIds?: (string | undefined)[]
    ) {
        super('delete', operationId, userId, versionId, timestamp)
    }

    override async undo(model: Group, ldrawLoader: LDrawLoader): Promise<void> {
        const parsedSnippetCache = new Map<string, Promise<Group>>()
        const loadSnippetCached = (color: string, partName: string): Promise<Group> => {
            const key = `${color}::${partName}`
            let pending = parsedSnippetCache.get(key)
            if (!pending) {
                pending = parseLDrawSnippet(ldrawLoader, `1 ${color} 0 0 0 1 0 0 0 1 0 0 0 1 ${partName}`)
                parsedSnippetCache.set(key, pending)
            }
            return pending
        }

        const buildFromSnapshot = async (snapshot: DeletedPartSnapshot): Promise<Group | undefined> => {
            if (snapshot.isSubmodel) {
                const subGroup = new Group()
                subGroup.name = snapshot.name
                subGroup.userData['id'] = snapshot.id
                subGroup.userData['submodel'] = snapshot.submodel || snapshot.name
                subGroup.userData['isSubmodel'] = true
                subGroup.position.set(snapshot.position.x, snapshot.position.y, snapshot.position.z)
                subGroup.rotation.set(snapshot.rotation.x, snapshot.rotation.y, snapshot.rotation.z, snapshot.rotation.order)
                if (snapshot.scale) {
                    subGroup.scale.set(snapshot.scale.x, snapshot.scale.y, snapshot.scale.z)
                }
                const restoredChildren = await Promise.all(
                    (snapshot.children || []).map(child => buildFromSnapshot(child))
                )
                for (const childObj of restoredChildren) {
                    if (childObj) {
                        subGroup.add(childObj)
                    }
                }
                return subGroup
            }
            const parsedGroup = await loadSnippetCached(snapshot.color || '16', snapshot.name)
            const partObj = instantiateWrappedPart(parsedGroup, snapshot.id, snapshot.name)
            if (!partObj) {
                return undefined
            }
            partObj.position.set(snapshot.position.x, snapshot.position.y, snapshot.position.z)
            partObj.rotation.set(snapshot.rotation.x, snapshot.rotation.y, snapshot.rotation.z, snapshot.rotation.order)
            if (snapshot.scale) {
                partObj.scale.set(snapshot.scale.x, snapshot.scale.y, snapshot.scale.z)
            }
            return partObj
        }

        const pendingRestores = await Promise.all(
            this.id.map(async (partId, index) => {
                const snap = this.snapshots?.[index]
                const parentId = snap?.parentId ?? this.parentIds?.[index]
                if (snap) {
                    const obj = await buildFromSnapshot(snap)
                    if (obj) {
                        const pos = this.position[index]
                        const rot = this.rotation[index]
                        if (pos) {
                            obj.position.set(pos.x, pos.y, pos.z)
                        }
                        if (rot) {
                            obj.rotation.set(rot.x, rot.y, rot.z, rot.order)
                        }
                        if (!obj.userData['id'] && partId) {
                            obj.userData['id'] = partId
                        }
                    }
                    return { obj, parentId }
                }
                const color = this.color[index] || '16'
                const partName = this.part[index]
                if (!partName || !partId) {
                    return { obj: undefined, parentId }
                }
                const subgroup = await loadSnippetCached(color, partName)
                const copy = instantiateWrappedPart(subgroup, partId, partName)
                if (copy) {
                    const pos = this.position[index]
                    const rot = this.rotation[index]
                    if (pos) {
                        copy.position.set(pos.x, pos.y, pos.z)
                    }
                    if (rot) {
                        copy.rotation.set(rot.x, rot.y, rot.z, rot.order)
                    }
                }
                return { obj: copy, parentId }
            })
        )

        const restoredById = new Map<string, Object3D>()
        for (const item of pendingRestores) {
            const restoredId = item.obj?.userData?.['id']
            if (item.obj && typeof restoredId === 'string') {
                restoredById.set(restoredId, item.obj)
            }
        }

        const restoredParts: Object3D[] = []
        for (const item of pendingRestores) {
            if (!item.obj) {
                continue
            }
            const parentFromBatch = item.parentId ? restoredById.get(item.parentId) : undefined
            const parentInModel = item.parentId ? findEditableObjectById(model, item.parentId) : undefined
            const targetParent = parentFromBatch instanceof Group
                ? parentFromBatch
                : (parentInModel instanceof Group ? parentInModel : model)
            targetParent.add(item.obj)
            restoredParts.push(item.obj)
        }

        selectbyId(model, this.id)
        model.userData['selectedIds'] = [...this.id]
        updateHelper(model, this.id)
        const manipulator = getManipulator(model)
        if (manipulator) {
            if (restoredParts.length > 0) {
                const lastRestored = restoredParts[restoredParts.length - 1]
                if (lastRestored) {
                    manipulator.position.copy(getObjectPositionInModel(model, lastRestored))
                    manipulator.visible = true
                }
            } else if (this.position.length > 0) {
                const lastPos = this.position[this.position.length - 1]
                if (lastPos) {
                    manipulator.position.set(lastPos.x, lastPos.y, lastPos.z)
                    manipulator.visible = true
                }
            }
        }
    }

    override async redo(model: Group): Promise<void> {
        unselectbyId(model, this.id)
        model.userData['selectedIds'] = []

        const targetsToRemove: Object3D[] = []
        for (let index = 0; index < this.id.length; index++) {
            const element = this.id[index]
            if (!element) {
                continue
            }
            const target = findEditableObjectById(model, element)
            if (target) {
                const snapshot = captureDeletedPartSnapshot(target, model, this.color[index])
                if (!this.snapshots) {
                    this.snapshots = []
                }
                this.snapshots[index] = snapshot
                if (snapshot.parentId) {
                    if (!this.parentIds) {
                        this.parentIds = []
                    }
                    this.parentIds[index] = snapshot.parentId
                }
                targetsToRemove.push(target)
            }
        }

        for (const target of targetsToRemove) {
            (target.parent || model).remove(target)
            disposeObjectResources(target)
        }

        const manipulator = getManipulator(model)
        if (manipulator) {
            manipulator.visible = false
        }
        updateHelper(model, [])
    }

    override operatesWithId(id: string): boolean {
        return this.id.includes(id)
    }

    override getIds(): string[] {
        return this.id
    }

    override cloneWithMeta(overrides?: Partial<Pick<AbstractOperation, 'operationId' | 'userId' | 'versionId' | 'timestamp'>>): DeleteOperation {
        return new DeleteOperation(
            overrides?.operationId ?? this.operationId,
            overrides?.userId ?? this.userId,
            overrides?.versionId !== undefined ? overrides.versionId : this.versionId,
            overrides?.timestamp ?? this.timestamp,
            [...this.id],
            [...this.part],
            [...this.color],
            this.position.map(pos => pos.clone()),
            this.rotation.map(rot => rot.clone()),
            this.snapshots ? this.snapshots.map(snap => cloneDeletedSnapshot(snap)) : undefined,
            this.parentIds ? [...this.parentIds] : undefined
        )
    }
}

export class ColorOperation extends AbstractOperation {
    constructor(operationId: string, userId: string, versionId: string, timestamp: number, public id: string[], public oldcolor: string[], public newcolor: string) {
        super('color change', operationId, userId, versionId, timestamp)
    }

    private paintParts(model: Group, ldrawLoader: LDrawLoader, resolveColor: (index: number) => string) {
        for (let index = 0; index < this.id.length; index++) {
            const partId = this.id[index]
            const colorCode = resolveColor(index)
            if (!partId || !colorCode) {
                continue
            }
            const material = ldrawLoader.getMaterial(colorCode)
            if (!material) {
                continue
            }
            const target = findEditableObjectById(model, partId)
            if (!target) {
                continue
            }
            const emissiveScalar = isObjectSelected(target) ? 0.1 : 0
            const edgeMaterial = material.userData?.['edgeMaterial'] as LineBasicMaterial | undefined
            target.traverse(object => {
                if (object instanceof Mesh) {
                    if (hasStandardMaterial(object.material)) {
                        applyStandardMaterial(object, material, emissiveScalar)
                    }
                } else if (object instanceof LineSegments) {
                    if (isConditionalLineSegments(object) || object.material instanceof LineBasicMaterial || Array.isArray(object.material)) {
                        applyEdgeMaterial(object, edgeMaterial)
                    }
                }
            })
        }
    }

    override async undo(model: Group, ldrawLoader: LDrawLoader): Promise<void> {
        this.paintParts(model, ldrawLoader, index => this.oldcolor[index])
    }

    override async redo(model: Group, ldrawLoader: LDrawLoader): Promise<void> {
        this.paintParts(model, ldrawLoader, () => this.newcolor)
    }

    override operatesWithId(id: string): boolean {
        return this.id.includes(id)
    }

    override getIds(): string[] {
        return this.id
    }

    override cloneWithMeta(overrides?: Partial<Pick<AbstractOperation, 'operationId' | 'userId' | 'versionId' | 'timestamp'>>): ColorOperation {
        return new ColorOperation(
            overrides?.operationId ?? this.operationId,
            overrides?.userId ?? this.userId,
            overrides?.versionId !== undefined ? overrides.versionId : this.versionId,
            overrides?.timestamp ?? this.timestamp,
            [...this.id],
            [...this.oldcolor],
            this.newcolor
        )
    }
}

function isDescendantOrSelf(node: Object3D, ancestor: Object3D): boolean {
    let cur: Object3D | null = node
    while (cur) {
        if (cur === ancestor) {
            return true
        }
        cur = cur.parent
    }
    return false
}

export class ReparentOperation extends AbstractOperation {
    constructor(
        operationId: string,
        userId: string,
        versionId: string,
        timestamp: number,
        public id: string[],
        public oldParentIds: (string | undefined)[],
        public newParentIds: (string | undefined)[],
        public oldPositions: Vector3[],
        public newPositions: Vector3[],
        public oldRotations: Euler[],
        public newRotations: Euler[],
        public newIds?: string[]
    ) {
        super('reparent', operationId, userId, versionId, timestamp)
    }

    private applyReparent(model: Group, reverse: boolean): void {
        for (let i = 0; i < this.id.length; i++) {
            const oldId = this.id[i]
            if (!oldId) {
                continue
            }
            const explicitNewId = this.newIds?.[i]
            const primaryLookup = reverse ? (explicitNewId || oldId) : oldId
            const fallbackLookup = reverse ? oldId : explicitNewId
            const target = findEditableObjectById(model, primaryLookup)
                ?? (fallbackLookup ? findEditableObjectById(model, fallbackLookup) : undefined)
            if (!target) {
                continue
            }

            const targetParentId = reverse ? this.oldParentIds[i] : this.newParentIds[i]
            const resolvedParent = targetParentId ? findEditableObjectById(model, targetParentId) : model
            const targetParent = resolvedParent instanceof Group ? resolvedParent : model
            if (isDescendantOrSelf(targetParent, target)) {
                continue
            }

            const targetPos = reverse ? this.oldPositions[i] : this.newPositions[i]
            const targetRot = reverse ? this.oldRotations[i] : this.newRotations[i]

            if (target.parent !== targetParent) {
                targetParent.add(target)
            }
            if (targetPos) {
                target.position.copy(targetPos)
            }
            if (targetRot) {
                target.rotation.copy(targetRot)
            }

            const docId = toDocumentPartId(oldId) || oldId
            const nextParentId = targetParent !== model && typeof targetParent.userData?.['id'] === 'string'
                ? String(targetParent.userData['id'])
                : undefined
            const computedId = reverse
                ? oldId
                : (explicitNewId || (nextParentId ? buildInstanceId(nextParentId, docId) : docId))

            if (target.userData?.['isSubmodel']) {
                target.userData['id'] = computedId
                assignInstanceIds(target, nextParentId ?? null)
            } else {
                target.userData['id'] = computedId
            }
        }
        model.updateMatrixWorld(true)
        updateHelper(model, reverse ? this.id : (this.newIds ?? this.id))
    }

    override async undo(model: Group): Promise<void> {
        this.applyReparent(model, true)
    }

    override async redo(model: Group): Promise<void> {
        this.applyReparent(model, false)
    }

    override operatesWithId(id: string): boolean {
        if (this.id.includes(id) || Boolean(this.newIds?.includes(id))) {
            return true
        }
        const docId = toDocumentPartId(id)
        if (!docId) {
            return false
        }
        return this.id.some(entry => toDocumentPartId(entry) === docId)
            || Boolean(this.newIds?.some(entry => toDocumentPartId(entry) === docId))
    }

    override getIds(): string[] {
        const merged = new Set<string>(this.id)
        for (const entry of this.newIds ?? []) {
            if (entry) {
                merged.add(entry)
            }
        }
        return Array.from(merged)
    }

    override cloneWithMeta(overrides?: Partial<Pick<AbstractOperation, 'operationId' | 'userId' | 'versionId' | 'timestamp'>>): ReparentOperation {
        return new ReparentOperation(
            overrides?.operationId ?? this.operationId,
            overrides?.userId ?? this.userId,
            overrides?.versionId !== undefined ? overrides.versionId : this.versionId,
            overrides?.timestamp ?? this.timestamp,
            [...this.id],
            [...this.oldParentIds],
            [...this.newParentIds],
            this.oldPositions.map(pos => pos.clone()),
            this.newPositions.map(pos => pos.clone()),
            this.oldRotations.map(rot => rot.clone()),
            this.newRotations.map(rot => rot.clone()),
            this.newIds ? [...this.newIds] : undefined
        )
    }
}

export interface SubmodelLinkSnapshot {
    parentSubmodel?: string
    part: CustomLDrawModelPart
}

export interface DocumentPatchPayload {
    targetIds: string[]
    beforeSubmodels: CustomLDrawSubmodel[]
    afterSubmodels: CustomLDrawSubmodel[]
    beforeParentLinks: SubmodelLinkSnapshot[]
    afterParentLinks: SubmodelLinkSnapshot[]
}

function cloneModelPart(part: CustomLDrawModelPart): CustomLDrawModelPart {
    return {
        ...part,
        position: { ...part.position },
        orientation: [...part.orientation]
    }
}

function cloneSubmodel(sub: CustomLDrawSubmodel): CustomLDrawSubmodel {
    return {
        name: sub.name,
        ...(sub.comments ? { comments: [...sub.comments] } : {}),
        parts: sub.parts.map(cloneModelPart)
    }
}

function cloneLinkSnapshot(link: SubmodelLinkSnapshot): SubmodelLinkSnapshot {
    return {
        ...(link.parentSubmodel !== undefined ? { parentSubmodel: link.parentSubmodel } : {}),
        part: cloneModelPart(link.part)
    }
}

export function cloneDocumentPatchPayload(patch: DocumentPatchPayload): DocumentPatchPayload {
    return {
        targetIds: [...patch.targetIds],
        beforeSubmodels: patch.beforeSubmodels.map(cloneSubmodel),
        afterSubmodels: patch.afterSubmodels.map(cloneSubmodel),
        beforeParentLinks: patch.beforeParentLinks.map(cloneLinkSnapshot),
        afterParentLinks: patch.afterParentLinks.map(cloneLinkSnapshot)
    }
}

function serializeGroupToCustomDocument(activeModel: Group): CustomLDrawDocument {
    const submodelMap = new Map<string, CustomLDrawSubmodel>()

    const extractOrientation = (obj: Object3D): number[] => {
        const mat = new Matrix4().makeRotationFromEuler(obj.rotation)
        mat.transpose()
        return mat.elements.slice()
    }

    const extractPartEntry = (child: Object3D): CustomLDrawModelPart => {
        const id = toDocumentPartId(String(child.userData?.['id'] || '')) || String(child.userData?.['id'] || '')
        const orientation = extractOrientation(child)
        const position = { x: child.position.x, y: child.position.y, z: child.position.z }
        let color = '16'
        try {
            color = getEditableObjectColorCode(child)
        } catch {
            // default LDraw color
        }

        if (child.userData?.['isSubmodel']) {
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
    return {
        version: 2,
        parts,
        submodels: Array.from(submodelMap.values())
    }
}

export function computeDocumentPatch(
    beforeDoc: CustomLDrawDocument,
    afterDoc: CustomLDrawDocument,
    extraTargetIds: string[] = []
): DocumentPatchPayload {
    const beforeSubMap = new Map<string, CustomLDrawSubmodel>()
    for (const sub of beforeDoc.submodels) {
        beforeSubMap.set(sub.name, sub)
    }
    const afterSubMap = new Map<string, CustomLDrawSubmodel>()
    for (const sub of afterDoc.submodels) {
        afterSubMap.set(sub.name, sub)
    }

    const beforeSubmodels: CustomLDrawSubmodel[] = []
    const afterSubmodels: CustomLDrawSubmodel[] = []
    const beforeParentLinks: SubmodelLinkSnapshot[] = []
    const afterParentLinks: SubmodelLinkSnapshot[] = []
    const targetIdSet = new Set<string>(extraTargetIds.filter(Boolean))

    const allSubNames = Array.from(new Set<string>([...Array.from(beforeSubMap.keys()), ...Array.from(afterSubMap.keys())]))
    for (const subName of allSubNames) {
        const prev = beforeSubMap.get(subName)
        const next = afterSubMap.get(subName)
        if (!prev && next) {
            afterSubmodels.push(cloneSubmodel(next))
            targetIdSet.add(subName)
        } else if (prev && !next) {
            beforeSubmodels.push(cloneSubmodel(prev))
            targetIdSet.add(subName)
        } else if (prev && next && JSON.stringify(prev) !== JSON.stringify(next)) {
            beforeSubmodels.push(cloneSubmodel(prev))
            afterSubmodels.push(cloneSubmodel(next))
            targetIdSet.add(subName)
        }
    }

    const diffPartsList = (
        prevParts: CustomLDrawModelPart[],
        nextParts: CustomLDrawModelPart[],
        parentSubmodel?: string
    ) => {
        const prevById = new Map<string, CustomLDrawModelPart>()
        for (const p of prevParts) {
            prevById.set(p.id, p)
        }
        const nextById = new Map<string, CustomLDrawModelPart>()
        for (const p of nextParts) {
            nextById.set(p.id, p)
        }
        for (const prev of prevParts) {
            const next = nextById.get(prev.id)
            if (!next || JSON.stringify(prev) !== JSON.stringify(next)) {
                beforeParentLinks.push({ ...(parentSubmodel ? { parentSubmodel } : {}), part: cloneModelPart(prev) })
                targetIdSet.add(prev.id)
                if (prev.submodel) {
                    targetIdSet.add(prev.submodel)
                }
            }
        }
        for (const next of nextParts) {
            const prev = prevById.get(next.id)
            if (!prev || JSON.stringify(prev) !== JSON.stringify(next)) {
                afterParentLinks.push({ ...(parentSubmodel ? { parentSubmodel } : {}), part: cloneModelPart(next) })
                targetIdSet.add(next.id)
                if (next.submodel) {
                    targetIdSet.add(next.submodel)
                }
            }
        }
    }

    diffPartsList(beforeDoc.parts, afterDoc.parts)

    return {
        targetIds: Array.from(targetIdSet),
        beforeSubmodels,
        afterSubmodels,
        beforeParentLinks,
        afterParentLinks
    }
}

export function applyDocumentPatchToDocument(
    baseDoc: CustomLDrawDocument,
    patch: DocumentPatchPayload,
    reverse: boolean
): CustomLDrawDocument {
    const doc: CustomLDrawDocument = {
        version: 2,
        ...(baseDoc.rootName ? { rootName: baseDoc.rootName } : {}),
        parts: baseDoc.parts.map(cloneModelPart),
        submodels: baseDoc.submodels.map(cloneSubmodel)
    }

    const removeSubs = reverse ? patch.afterSubmodels : patch.beforeSubmodels
    const addSubs = reverse ? patch.beforeSubmodels : patch.afterSubmodels
    const removeLinks = reverse ? patch.afterParentLinks : patch.beforeParentLinks
    const addLinks = reverse ? patch.beforeParentLinks : patch.afterParentLinks

    const removeSubNames = new Set(removeSubs.map(s => s.name))
    const addSubNames = new Set(addSubs.map(s => s.name))
    doc.submodels = doc.submodels.filter(s => !removeSubNames.has(s.name) && !addSubNames.has(s.name))
    for (const sub of addSubs) {
        doc.submodels.push(cloneSubmodel(sub))
    }

    const removeLinkIdsByParent = new Map<string, Set<string>>()
    for (const link of removeLinks) {
        const key = link.parentSubmodel || '__root__'
        const set = removeLinkIdsByParent.get(key) ?? new Set<string>()
        set.add(link.part.id)
        removeLinkIdsByParent.set(key, set)
    }
    const addLinkIdsByParent = new Map<string, Set<string>>()
    for (const link of addLinks) {
        const key = link.parentSubmodel || '__root__'
        const set = addLinkIdsByParent.get(key) ?? new Set<string>()
        set.add(link.part.id)
        addLinkIdsByParent.set(key, set)
    }

    const rootRemovals = removeLinkIdsByParent.get('__root__')
    const rootAdds = addLinkIdsByParent.get('__root__')
    if (rootRemovals || rootAdds) {
        doc.parts = doc.parts.filter(p => !rootRemovals?.has(p.id) && !rootAdds?.has(p.id))
    }
    for (const link of addLinks) {
        if (!link.parentSubmodel) {
            doc.parts.push(cloneModelPart(link.part))
        } else {
            const targetSub = doc.submodels.find(s => s.name === link.parentSubmodel)
            if (targetSub) {
                const subRemovals = removeLinkIdsByParent.get(link.parentSubmodel)
                const subAdds = addLinkIdsByParent.get(link.parentSubmodel)
                targetSub.parts = targetSub.parts.filter(p => !subRemovals?.has(p.id) && !subAdds?.has(p.id))
                targetSub.parts.push(cloneModelPart(link.part))
            }
        }
    }

    return doc
}

export abstract class AbstractDocumentPatchOperation extends AbstractOperation {
    constructor(
        type: string,
        operationId: string,
        userId: string,
        versionId: string,
        timestamp: number,
        public patch: DocumentPatchPayload
    ) {
        super(type, operationId, userId, versionId, timestamp)
    }

    private async applyPatch(model: Group, ldrawLoader: LDrawLoader, reverse: boolean): Promise<void> {
        const currentDoc = serializeGroupToCustomDocument(model)
        const nextDoc = applyDocumentPatchToDocument(currentDoc, this.patch, reverse)
        const rebuilt = await parseCustomLDrawModel(ldrawLoader, Promise.resolve(), JSON.stringify(nextDoc))
        for (const child of model.children.filter(isEditableModelObject)) {
            model.remove(child)
            disposeObjectResources(child)
        }
        for (const child of [...rebuilt.children]) {
            model.add(child)
        }
        model.updateMatrixWorld(true)
        updateHelper(model, [])
    }

    override async undo(model: Group, ldrawLoader: LDrawLoader): Promise<void> {
        await this.applyPatch(model, ldrawLoader, true)
    }

    override async redo(model: Group, ldrawLoader: LDrawLoader): Promise<void> {
        await this.applyPatch(model, ldrawLoader, false)
    }

    override operatesWithId(id: string): boolean {
        if (this.patch.targetIds.includes(id)) {
            return true
        }
        const docId = toDocumentPartId(id)
        if (!docId) {
            return false
        }
        return this.patch.targetIds.some(entry => toDocumentPartId(entry) === docId || entry.toLowerCase() === id.toLowerCase())
    }

    override getIds(): string[] {
        return [...this.patch.targetIds]
    }
}

export class SubmodelOperation extends AbstractDocumentPatchOperation {
    constructor(
        operationId: string,
        userId: string,
        versionId: string,
        timestamp: number,
        public action: 'insert' | 'delete' | 'rename' | 'update',
        patch: DocumentPatchPayload
    ) {
        super('submodel', operationId, userId, versionId, timestamp, patch)
    }

    override cloneWithMeta(overrides?: Partial<Pick<AbstractOperation, 'operationId' | 'userId' | 'versionId' | 'timestamp'>>): SubmodelOperation {
        return new SubmodelOperation(
            overrides?.operationId ?? this.operationId,
            overrides?.userId ?? this.userId,
            overrides?.versionId !== undefined ? overrides.versionId : this.versionId,
            overrides?.timestamp ?? this.timestamp,
            this.action,
            cloneDocumentPatchPayload(this.patch)
        )
    }
}

export class ConstraintOperation extends AbstractDocumentPatchOperation {
    constructor(
        operationId: string,
        userId: string,
        versionId: string,
        timestamp: number,
        public scope: 'local' | 'global',
        patch: DocumentPatchPayload
    ) {
        super('constraint', operationId, userId, versionId, timestamp, patch)
    }

    override cloneWithMeta(overrides?: Partial<Pick<AbstractOperation, 'operationId' | 'userId' | 'versionId' | 'timestamp'>>): ConstraintOperation {
        return new ConstraintOperation(
            overrides?.operationId ?? this.operationId,
            overrides?.userId ?? this.userId,
            overrides?.versionId !== undefined ? overrides.versionId : this.versionId,
            overrides?.timestamp ?? this.timestamp,
            this.scope,
            cloneDocumentPatchPayload(this.patch)
        )
    }
}

export class VariantOperation extends AbstractDocumentPatchOperation {
    constructor(
        operationId: string,
        userId: string,
        versionId: string,
        timestamp: number,
        public action: 'upsert' | 'delete',
        patch: DocumentPatchPayload
    ) {
        super('variant', operationId, userId, versionId, timestamp, patch)
    }

    override cloneWithMeta(overrides?: Partial<Pick<AbstractOperation, 'operationId' | 'userId' | 'versionId' | 'timestamp'>>): VariantOperation {
        return new VariantOperation(
            overrides?.operationId ?? this.operationId,
            overrides?.userId ?? this.userId,
            overrides?.versionId !== undefined ? overrides.versionId : this.versionId,
            overrides?.timestamp ?? this.timestamp,
            this.action,
            cloneDocumentPatchPayload(this.patch)
        )
    }
}
