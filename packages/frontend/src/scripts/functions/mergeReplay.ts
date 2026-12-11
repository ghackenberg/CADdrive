import { Group, LineSegments, Material, Mesh } from 'three'

import {
    disposeObjectResources,
    findEditableObjectById,
    isEditableModelObject,
    markSharedLDrawMaterial,
    MergeStep,
    toDocumentPartId
} from 'productboard-ldraw'

import { createScene, disposeReplayGroup } from './editor'
import { buildMergeReferenceSteps, MergeReferenceKey, MergeReferenceOptions } from './mergeHelpers'
import { LDRAW_LOADER } from '../loaders/ldraw'

export function clearSceneEditableChildren(model: Group): void {
    const editable = model.children.filter(isEditableModelObject)
    for (const child of editable) {
        model.remove(child)
        disposeObjectResources(child)
    }
    const manipulator = model.children.find(child => child.name === 'manipulator')
    if (manipulator) {
        manipulator.visible = false
    }
    const box = model.children.find(child => child.name === 'box')
    if (box) {
        box.visible = false
    }
}

export async function replayMergePlanIntoGroup(
    targetModel: Group,
    steps: readonly MergeStep[],
    baseModel?: Group
): Promise<void> {
    clearSceneEditableChildren(targetModel)
    if (baseModel) {
        for (const child of baseModel.children) {
            if (isEditableModelObject(child)) {
                child.traverse(node => {
                    if ((node instanceof Mesh || node instanceof LineSegments) && node.material) {
                        markSharedLDrawMaterial(node.material)
                    }
                })
                targetModel.add(child.clone(true))
            }
        }
    }
    const insertedFallbackBaseIds = new Set<string>()
    for (const step of steps) {
        if (step.disabled) {
            continue
        }
        if (baseModel && step.isBase) {
            if (step.operation.type === 'insert') {
                const ids = step.operation.getIds()
                const anyMissing = ids.some(id => !findEditableObjectById(targetModel, id))
                if (!anyMissing) {
                    continue
                }
                for (const id of ids) {
                    const docId = toDocumentPartId(id) || id
                    if (docId) {
                        insertedFallbackBaseIds.add(docId)
                    }
                }
            } else {
                const touchesFallback = step.operation
                    .getIds()
                    .some(id => insertedFallbackBaseIds.has(toDocumentPartId(id) || id))
                if (!touchesFallback) {
                    continue
                }
            }
        }
        await step.operation.redo(targetModel, LDRAW_LOADER)
    }
    const manipulator = targetModel.children.find(child => child.name === 'manipulator')
    if (manipulator) {
        manipulator.visible = false
    }
    const box = targetModel.children.find(child => child.name === 'box')
    if (box) {
        box.visible = false
    }
}

export async function buildMergeReferenceGroup(
    initialSteps: readonly MergeStep[],
    key: MergeReferenceKey,
    options?: MergeReferenceOptions & { sharedMaterials?: Material[] }
): Promise<Group> {
    const referenceSteps = buildMergeReferenceSteps(initialSteps, key, options)
    const group = createScene().model
    try {
        await replayMergePlanIntoGroup(group, referenceSteps)
        return group
    } catch (err) {
        disposeReplayGroup(group, options?.sharedMaterials ?? [])
        throw err
    }
}
