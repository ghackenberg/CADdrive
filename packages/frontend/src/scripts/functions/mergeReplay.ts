import { Group, Material } from 'three'

import { disposeObjectResources, isEditableModelObject, MergeStep } from 'productboard-ldraw'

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
    steps: readonly MergeStep[]
): Promise<void> {
    clearSceneEditableChildren(targetModel)
    for (const step of steps) {
        if (!step.disabled) {
            await step.operation.redo(targetModel, LDRAW_LOADER)
        }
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
