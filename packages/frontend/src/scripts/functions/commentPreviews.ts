import { Object3D } from 'three'

import { Part } from './commentContent'

export interface CommentPreviewGroup {
    previewId: string
    versionId: string
    versionLabel?: string
    variantKey?: string
    variantLabel?: string
    objectPaths: string[]
}

export function makeCommentPreviewId(versionId: string, variantKey?: string): string {
    const raw = `${versionId}::${variantKey || 'default'}`
    let hash = 2166136261
    for (let i = 0; i < raw.length; i++) {
        hash ^= raw.charCodeAt(i)
        hash = Math.imul(hash, 16777619)
    }
    return `p-${(hash >>> 0).toString(36)}`
}

export function groupCommentPartsForPreview(parts: Part[], maxGroups = 4): CommentPreviewGroup[] {
    if (!Array.isArray(parts) || parts.length === 0 || maxGroups <= 0) {
        return []
    }
    const groups = new Map<string, CommentPreviewGroup>()
    for (const part of parts) {
        if (!part.versionId || !part.objectPath) {
            continue
        }
        const key = `${part.versionId}::${part.variantKey || ''}`
        let group = groups.get(key)
        if (!group) {
            if (groups.size >= maxGroups) {
                continue
            }
            group = {
                previewId: makeCommentPreviewId(part.versionId, part.variantKey),
                versionId: part.versionId,
                ...(part.versionLabel ? { versionLabel: part.versionLabel } : {}),
                ...(part.variantKey ? { variantKey: part.variantKey } : {}),
                ...(part.variantLabel ? { variantLabel: part.variantLabel } : {}),
                objectPaths: []
            }
            groups.set(key, group)
        } else {
            if (!group.versionLabel && part.versionLabel) {
                group.versionLabel = part.versionLabel
            }
            if (!group.variantLabel && part.variantLabel) {
                group.variantLabel = part.variantLabel
            }
        }
        if (!group.objectPaths.includes(part.objectPath)) {
            group.objectPaths.push(part.objectPath)
        }
    }
    return Array.from(groups.values())
}

export function resolveObjectByPath(root: Object3D | null | undefined, objectPath: string): Object3D | null {
    if (!root || !objectPath) {
        return null
    }
    const parts = objectPath.split('.').map(segment => Number(segment))
    if (parts.some(n => !Number.isInteger(n) || n < 0)) {
        return null
    }
    let current: Object3D = root
    const startIdx = parts[0] === 0 && parts.length > 1 ? 1 : 0
    for (let i = startIdx; i < parts.length; i++) {
        const child = current.children[parts[i]]
        if (!child) {
            return null
        }
        current = child
    }
    return current
}
