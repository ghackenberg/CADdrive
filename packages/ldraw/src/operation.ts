import { Box3, BoxHelper, Euler, Group, LineBasicMaterial, LineSegments, Mesh, Object3D, Vector3 } from "three"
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

        const manipulator = getManipulator(model)
        if (targetIds.length > 0) {
            selectbyId(model, targetIds)
            const focusPart = findEditableObjectById(model, targetIds[targetIds.length - 1])
            if (manipulator) {
                if (focusPart) {
                    manipulator.visible = true
                    manipulator.position.set(focusPart.position.x, focusPart.position.y, focusPart.position.z)
                } else {
                    manipulator.visible = false
                }
            }
        } else if (manipulator) {
            manipulator.visible = false
        }

        const parts = targetIds
            .map(id => findEditableObjectById(model, id))
            .filter((obj): obj is Object3D => Boolean(obj))
        const box = getBoxHelper(model)
        if (box) {
            updateBox({ parts, part: parts[0] }, box)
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
    constructor(operationId: string, userId: string, versionId: string, timestamp: number, public id: string[], public selId: string, public rotation: number) {
        super('rotate', operationId, userId, versionId, timestamp)
    }

    private resolveRotationCenter(model: Group): Vector3 | undefined {
        if (this.selId) {
            return findEditableObjectById(model, this.selId)?.position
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
        const manipulator = getManipulator(model)
        if (manipulator) {
            manipulator.position.set(center.x, 4 - box.max.y, 0 - center.z)
            return manipulator.position
        }
        return center
    }

    private rotateBy(model: Group, angle: number) {
        const rotationCenter = this.resolveRotationCenter(model)
        if (!rotationCenter) {
            return
        }
        const yAxis = new Vector3(0, 1, 0)
        for (const element of this.id) {
            const object = findEditableObjectById(model, element)
            if (!object) {
                continue
            }
            const rotationVec = object.position.clone()
            object.position.sub(rotationVec.sub(rotationCenter))
            object.position.add(rotationVec.applyAxisAngle(yAxis, angle))
            object.rotateY(angle)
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
            this.rotation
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
