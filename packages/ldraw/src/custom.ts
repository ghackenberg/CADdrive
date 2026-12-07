import { Matrix4, Object3D, Quaternion, Vector3 } from 'three'

import { isInstanceScopedId, toDocumentPartId } from './instanceId'
import { Command, Matrix, Model, Reference, Vector } from './model'

export const CADDRIVE_ID_COMMAND_PREFIX = 'CADDRIVE_ID '

export interface CustomLDrawModelPart {
    id: string
    name: string
    color: string
    position: { x: number, y: number, z: number }
    orientation: number[]
    submodel?: string
}

export interface CustomLDrawSubmodel {
    name: string
    comments?: string[]
    parts: CustomLDrawModelPart[]
}

export interface CustomLDrawDocument {
    version: 2
    rootName?: string
    parts: CustomLDrawModelPart[]
    submodels: CustomLDrawSubmodel[]
}

export type CustomLDrawModel = CustomLDrawModelPart[] | CustomLDrawDocument

export function isCustomLDrawDocument(data: CustomLDrawModel): data is CustomLDrawDocument {
    return !Array.isArray(data) && typeof data === 'object' && data !== null && data.version === 2 && Array.isArray(data.parts)
}

export function normalizeCustomLDrawModel(data: CustomLDrawModel): CustomLDrawDocument {
    if (isCustomLDrawDocument(data)) {
        return {
            version: 2,
            rootName: data.rootName,
            parts: data.parts || [],
            submodels: data.submodels || []
        }
    }
    return {
        version: 2,
        parts: Array.isArray(data) ? data : [],
        submodels: []
    }
}

function normalizeDocumentPartIds(parts: CustomLDrawModelPart[]): CustomLDrawModelPart[] {
    if (!parts.some(part => isInstanceScopedId(part.id))) {
        return parts
    }
    return parts.map(part => (
        isInstanceScopedId(part.id)
            ? { ...part, id: toDocumentPartId(part.id) || part.id }
            : part
    ))
}

export function serializeCustomLDrawModel(doc: CustomLDrawDocument): string {
    const normalizedParts = normalizeDocumentPartIds(doc.parts)
    if ((!doc.submodels || doc.submodels.length === 0) && !doc.rootName) {
        return JSON.stringify(normalizedParts)
    }
    const hasScopedSubmodelPart = doc.submodels?.some(sub => sub.parts.some(part => isInstanceScopedId(part.id)))
    if (normalizedParts === doc.parts && !hasScopedSubmodelPart) {
        return JSON.stringify(doc)
    }
    const normalizedDoc: CustomLDrawDocument = {
        ...doc,
        parts: normalizedParts,
        submodels: (doc.submodels || []).map(sub => ({
            ...sub,
            parts: normalizeDocumentPartIds(sub.parts)
        }))
    }
    return JSON.stringify(normalizedDoc)
}

export function getCustomLDrawRootParts(data: CustomLDrawModel): CustomLDrawModelPart[] {
    return isCustomLDrawDocument(data) ? data.parts : data
}

export function listCustomLDrawSubmodelNames(data: CustomLDrawModel): string[] {
    if (!isCustomLDrawDocument(data)) {
        return []
    }
    return data.submodels.map(submodel => submodel.name)
}

export function orientationToRowMajorMatrix3(orientation: number[]): [number, number, number, number, number, number, number, number, number] {
    if (!orientation || orientation.length < 11) {
        return [1, 0, 0, 0, 1, 0, 0, 0, 1]
    }
    return [
        orientation[0], orientation[1], orientation[2],
        orientation[4], orientation[5], orientation[6],
        orientation[8], orientation[9], orientation[10]
    ]
}

export function applyOrientationToObject(object: Object3D, position: { x: number, y: number, z: number }, orientation: number[]): void {
    const [a, b, c, d, e, f, g, h, i] = orientationToRowMajorMatrix3(orientation)
    const matrix = new Matrix4().set(
        a, b, c, position.x,
        d, e, f, position.y,
        g, h, i, position.z,
        0, 0, 0, 1
    )
    const pos = new Vector3()
    const quat = new Quaternion()
    const scale = new Vector3()
    matrix.decompose(pos, quat, scale)
    object.position.copy(pos)
    object.quaternion.copy(quat)
    object.scale.copy(scale)
}

export function extractLDrawOrientation(object: Object3D): number[] {
    const rotationMatrix = new Matrix4().makeRotationFromQuaternion(object.quaternion)
    rotationMatrix.transpose()
    return rotationMatrix.elements.slice()
}

export function createLDrawMatrix4(part: CustomLDrawModelPart): Matrix4 {
    const [a, b, c, d, e, f, g, h, i] = orientationToRowMajorMatrix3(part.orientation)
    return new Matrix4().set(
        a, b, c, part.position.x,
        d, e, f, part.position.y,
        g, h, i, part.position.z,
        0, 0, 0, 1
    )
}

export function matrix4ToLDrawOrientation(matrix: Matrix4): number[] {
    // Preserve linear 3x3 entries in row-major slots expected by orientationToRowMajorMatrix3
    const e = matrix.elements
    return [
        e[0], e[4], e[8], 0,
        e[1], e[5], e[9], 0,
        e[2], e[6], e[10], 0,
        0, 0, 0, 1
    ]
}

export function flattenCustomLDrawModel(data: CustomLDrawModel): CustomLDrawModelPart[] {
    const doc = normalizeCustomLDrawModel(data)
    if (doc.submodels.length === 0) {
        return doc.parts
    }

    const submodelMap = new Map<string, CustomLDrawSubmodel>()
    for (const sub of doc.submodels) {
        submodelMap.set(sub.name, sub)
    }

    const flattened: CustomLDrawModelPart[] = []

    const visit = (parts: CustomLDrawModelPart[], parentMatrix: Matrix4, idPrefix: string, stack: Set<string>) => {
        for (const part of parts) {
            const localMatrix = createLDrawMatrix4(part)
            const worldMatrix = new Matrix4().multiplyMatrices(parentMatrix, localMatrix)
            const submodelName = part.submodel || (!part.name.toLowerCase().endsWith('.dat') && submodelMap.has(part.name) ? part.name : undefined)
            if (submodelName && submodelMap.has(submodelName)) {
                if (stack.has(submodelName)) {
                    continue
                }
                stack.add(submodelName)
                const sub = submodelMap.get(submodelName)
                visit(sub.parts, worldMatrix, `${idPrefix}${part.id}/`, stack)
                stack.delete(submodelName)
            } else {
                const e = worldMatrix.elements
                flattened.push({
                    id: idPrefix ? `${idPrefix}${part.id}` : part.id,
                    name: part.name,
                    color: part.color,
                    position: { x: e[12], y: e[13], z: e[14] },
                    orientation: matrix4ToLDrawOrientation(worldMatrix)
                })
            }
        }
    }

    visit(doc.parts, new Matrix4(), '', new Set<string>())
    return flattened
}

function ldrawMatrixToCustomOrientation(m: Matrix): number[] {
    return [
        m.a, m.b, m.c, 0,
        m.d, m.e, m.f, 0,
        m.g, m.h, m.i, 0,
        0, 0, 0, 1
    ]
}

function convertLDrawModelParts(
    model: Model,
    submodelNames: Set<string>,
    generateId: () => string
): { comments: string[], parts: CustomLDrawModelPart[] } {
    const comments: string[] = []
    const parts: CustomLDrawModelPart[] = []
    let pendingId: string | undefined

    for (const entry of model.entries) {
        if (entry instanceof Command) {
            if (entry.text.startsWith(CADDRIVE_ID_COMMAND_PREFIX)) {
                pendingId = entry.text.substring(CADDRIVE_ID_COMMAND_PREFIX.length).trim()
            } else {
                comments.push(entry.line)
            }
        } else if (entry instanceof Reference) {
            const id = pendingId || generateId()
            pendingId = undefined
            const isSubmodel = submodelNames.has(entry.file)
            parts.push({
                id,
                name: entry.file,
                color: String(entry.color),
                position: {
                    x: entry.position.x,
                    y: entry.position.y,
                    z: entry.position.z
                },
                orientation: ldrawMatrixToCustomOrientation(entry.orientation),
                ...(isSubmodel ? { submodel: entry.file } : {})
            })
        } else {
            pendingId = undefined
            if (entry.line.startsWith('0 ') && !entry.line.startsWith('0 FILE ') && !entry.line.startsWith('0 NOFILE')) {
                comments.push(entry.line)
            }
        }
    }

    return { comments, parts }
}

export function ldrawModelToCustomDocument(model: Model, generateId: () => string = (() => {
    let counter = 0
    return () => `part-${++counter}`
})()): CustomLDrawDocument {
    const submodelNames = new Set<string>(model.files.map(file => file.url).filter(Boolean))

    if (model.files.length === 0) {
        const converted = convertLDrawModelParts(model, submodelNames, generateId)
        return {
            version: 2,
            rootName: model.url,
            parts: converted.parts,
            submodels: []
        }
    }

    const useFirstFileAsRoot = model.references.length === 0
    const rootModel = useFirstFileAsRoot ? model.files[0] : model
    const submodelList = useFirstFileAsRoot ? model.files.slice(1) : model.files

    const rootConverted = convertLDrawModelParts(rootModel, submodelNames, generateId)
    const submodels: CustomLDrawSubmodel[] = submodelList.map(sub => {
        const converted = convertLDrawModelParts(sub, submodelNames, generateId)
        return {
            name: sub.url,
            ...(converted.comments.length > 0 ? { comments: converted.comments } : {}),
            parts: converted.parts
        }
    })

    return {
        version: 2,
        rootName: rootModel.url || model.url,
        parts: rootConverted.parts,
        submodels
    }
}

function formatPartReferenceLine(part: CustomLDrawModelPart): string {
    const [a, b, c, d, e, f, g, h, i] = orientationToRowMajorMatrix3(part.orientation)
    const target = part.submodel || part.name
    return `1 ${part.color} ${part.position.x} ${part.position.y} ${part.position.z} ${a} ${b} ${c} ${d} ${e} ${f} ${g} ${h} ${i} ${target}`
}

export function customDocumentToLDrawText(data: CustomLDrawModel): string {
    const doc = normalizeCustomLDrawModel(data)
    const lines: string[] = []

    const appendParts = (parts: CustomLDrawModelPart[]) => {
        for (const part of parts) {
            if (part.id) {
                lines.push(`0 !${CADDRIVE_ID_COMMAND_PREFIX}${part.id}`)
            }
            lines.push(formatPartReferenceLine(part))
        }
    }

    if (doc.submodels.length === 0) {
        if (doc.rootName) {
            lines.push(`0 FILE ${doc.rootName}`)
        }
        appendParts(doc.parts)
        if (doc.rootName) {
            lines.push('0 NOFILE')
        }
        return lines.join('\n')
    }

    lines.push(`0 FILE ${doc.rootName || 'main.ldr'}`)
    appendParts(doc.parts)
    lines.push('0 NOFILE')

    for (const submodel of doc.submodels) {
        lines.push(`0 FILE ${submodel.name}`)
        if (submodel.comments) {
            for (const comment of submodel.comments) {
                lines.push(comment)
            }
        }
        appendParts(submodel.parts)
        lines.push('0 NOFILE')
    }

    return lines.join('\n')
}

export function customLDrawPartToLDrawReference(part: CustomLDrawModelPart): Reference {
    const [a, b, c, d, e, f, g, h, i] = orientationToRowMajorMatrix3(part.orientation)
    const target = part.submodel || part.name
    return new Reference(
        formatPartReferenceLine(part),
        Number(part.color) || 0,
        new Vector(part.position.x, part.position.y, part.position.z),
        new Matrix(a, b, c, d, e, f, g, h, i),
        target
    )
}
