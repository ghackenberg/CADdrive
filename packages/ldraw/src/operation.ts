import { Box3, BoxHelper, Euler, Group, LineBasicMaterial, LineSegments, Matrix4, Mesh, Object3D, Quaternion, Vector3 } from "three"
import type { LDrawLoader } from "three/examples/jsm/loaders/LDrawLoader"

import { applyEdgeMaterial, applyStandardMaterial, disposeObjectResources, findEditableObjectById, parseLDrawSnippet, selectbyId, unselectbyId, updateBox, updateHelper } from "./main"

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

export class InsertOperation extends AbstractOperation {
    constructor(operationId: string, userId: string, versionId: string, timestamp: number, public id: string[], public part: string[], public color: string[], public position: Vector3[], public rotation: Euler[]) {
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

        for (let index = 0; index < this.id.length; index++) {
            const subgroup = parsedGroups[index]
            for (const part of subgroup.children) {
                const copy = part.clone(true)
                copy.userData['id'] = this.id[index]
                copy.position.set(this.position[index].x, this.position[index].y, this.position[index].z)
                copy.rotation.set(this.rotation[index].x, this.rotation[index].y, this.rotation[index].z, this.rotation[index].order)
                model.add(copy)
            }
        }
        selectbyId(model, this.id)
        model.userData['selectedIds'] = [...this.id]
        updateHelper(model, this.id)
        const manipulator = getManipulator(model)
        if (manipulator && this.position.length > 0) {
            const lastPos = this.position[this.position.length - 1]
            manipulator.position.set(lastPos.x, lastPos.y, lastPos.z)
            manipulator.visible = true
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
            this.rotation.map(rot => rot.clone())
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

    override async undo(model: Group): Promise<void> {
        const delta = this.movement.clone().negate()
        for (const element of this.id) {
            findEditableObjectById(model, element)?.position.add(delta)
        }
        updateHelper(model, this.id, delta)
    }

    override async redo(model: Group): Promise<void> {
        for (const element of this.id) {
            findEditableObjectById(model, element)?.position.add(this.movement)
        }
        updateHelper(model, this.id, this.movement)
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
    constructor(operationId: string, userId: string, versionId: string, timestamp: number, public id: string[], public part: string[], public color: string[], public position: Vector3[], public rotation: Euler[]) {
        super('delete', operationId, userId, versionId, timestamp)
    }

    override async undo(model: Group, ldrawLoader: LDrawLoader): Promise<void> {
        const parsedGroups = await Promise.all(
            this.id.map((_, index) =>
                parseLDrawSnippet(ldrawLoader, `1 ${this.color[index]} 0 0 0 1 0 0 0 1 0 0 0 1 ${this.part[index]}`)
            )
        )

        for (let index = 0; index < this.id.length; index++) {
            const subgroup = parsedGroups[index]
            for (const part of subgroup.children) {
                const copy = part.clone(true)
                copy.userData['id'] = this.id[index]
                copy.position.set(this.position[index].x, this.position[index].y, this.position[index].z)
                copy.rotation.set(this.rotation[index].x, this.rotation[index].y, this.rotation[index].z, this.rotation[index].order)
                model.add(copy)
            }
        }
        selectbyId(model, this.id)
        model.userData['selectedIds'] = [...this.id]
        updateHelper(model, this.id)
        const manipulator = getManipulator(model)
        if (manipulator && this.position.length > 0) {
            const lastPos = this.position[this.position.length - 1]
            manipulator.position.set(lastPos.x, lastPos.y, lastPos.z)
            manipulator.visible = true
        }
    }

    override async redo(model: Group): Promise<void> {
        unselectbyId(model, this.id)
        model.userData['selectedIds'] = []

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
            this.rotation.map(rot => rot.clone())
        )
    }
}

export class ColorOperation extends AbstractOperation {
    constructor(operationId: string, userId: string, versionId: string, timestamp: number, public id: string[], public oldcolor: string[], public newcolor: string) {
        super('color change', operationId, userId, versionId, timestamp)
    }

    private paintParts(model: Group, ldrawLoader: LDrawLoader, resolveColor: (index: number) => string) {
        for (let index = 0; index < this.id.length; index++) {
            const material = ldrawLoader.getMaterial(resolveColor(index))
            if (!material) {
                continue
            }
            const target = findEditableObjectById(model, this.id[index])
            target?.traverse(object => {
                if (object instanceof Mesh) {
                    applyStandardMaterial(object, material, 0.1)
                } else if (object instanceof LineSegments) {
                    if (object.material instanceof LineBasicMaterial) {
                        applyEdgeMaterial(object, material.userData['edgeMaterial'] as LineBasicMaterial)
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
