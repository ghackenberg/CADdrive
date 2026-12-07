import shortid from 'shortid'
import { Object3D } from 'three'

export const INSTANCE_ID_SEPARATOR = '/'

const LEAF_DUPLICATE_SUFFIX_REGEX = /#\d+$/

export function isEditableModelObject(obj: Object3D): boolean {
    const name = typeof obj.name === 'string' ? obj.name.toLowerCase() : ''
    return Boolean(name.endsWith('.dat') || obj.userData?.['isSubmodel'])
}

export function isInstanceScopedId(id: string): boolean {
    return typeof id === 'string' && id.includes(INSTANCE_ID_SEPARATOR)
}

export function splitInstanceId(id: string): string[] {
    if (!id) {
        return []
    }
    return id.split(INSTANCE_ID_SEPARATOR).filter(Boolean)
}

export function stripLeafInstanceSuffix(id: string): string {
    if (!id) {
        return ''
    }
    const lastSlash = id.lastIndexOf(INSTANCE_ID_SEPARATOR)
    if (lastSlash === -1) {
        return id.replace(LEAF_DUPLICATE_SUFFIX_REGEX, '')
    }
    const prefix = id.slice(0, lastSlash + 1)
    const leaf = id.slice(lastSlash + 1)
    return `${prefix}${leaf.replace(LEAF_DUPLICATE_SUFFIX_REGEX, '')}`
}

export function toDocumentPartId(id: string): string {
    if (!id) {
        return ''
    }
    const segments = splitInstanceId(id)
    const last = segments.length > 0 ? segments[segments.length - 1] : undefined
    return last ? last.replace(LEAF_DUPLICATE_SUFFIX_REGEX, '') : ''
}

export function buildInstanceId(parentInstanceId: string | null | undefined, docId: string): string {
    const leaf = isInstanceScopedId(docId) ? (splitInstanceId(docId).pop() ?? '') : docId
    if (!leaf) {
        return ''
    }
    if (!parentInstanceId) {
        return leaf
    }
    return `${parentInstanceId}${INSTANCE_ID_SEPARATOR}${leaf}`
}

export function matchesDocumentPartId(objectId: string, docId: string): boolean {
    const cleanObjectDocId = toDocumentPartId(objectId)
    const cleanDocId = toDocumentPartId(docId)
    return cleanObjectDocId.length > 0 && cleanObjectDocId === cleanDocId
}

function assignInstanceIdsInContainer(container: Object3D, parentInstanceId: string | null): void {
    const usedLeafIds = new Set<string>()
    for (const child of container.children) {
        if (!isEditableModelObject(child)) {
            continue
        }
        const rawId = typeof child.userData?.['id'] === 'string' ? child.userData['id'].trim() : ''
        const rawLeaf = rawId
            ? (isInstanceScopedId(rawId) ? (splitInstanceId(rawId).pop() ?? '') : rawId)
            : ''
        const baseLeaf = rawLeaf || shortid()
        let uniqueLeaf = baseLeaf
        if (usedLeafIds.has(uniqueLeaf)) {
            const docBase = toDocumentPartId(baseLeaf) || baseLeaf
            let suffix = 2
            while (usedLeafIds.has(`${docBase}#${suffix}`)) {
                suffix++
            }
            uniqueLeaf = `${docBase}#${suffix}`
        }
        usedLeafIds.add(uniqueLeaf)

        const assignedId = buildInstanceId(parentInstanceId, uniqueLeaf)
        child.userData['id'] = assignedId

        if (child.userData?.['isSubmodel']) {
            assignInstanceIdsInContainer(child, assignedId)
        }
    }
}

export function assignInstanceIds(root: Object3D, parentInstanceId: string | null = null): void {
    if (root.userData?.['isSubmodel']) {
        const rawId = typeof root.userData?.['id'] === 'string' ? root.userData['id'].trim() : ''
        const rawLeaf = rawId
            ? (isInstanceScopedId(rawId) ? (splitInstanceId(rawId).pop() ?? '') : rawId)
            : ''
        const effectiveId = parentInstanceId !== null
            ? buildInstanceId(parentInstanceId, rawLeaf || shortid())
            : (rawId || shortid())
        root.userData['id'] = effectiveId
        assignInstanceIdsInContainer(root, effectiveId)
        return
    }
    assignInstanceIdsInContainer(root, parentInstanceId)
}
