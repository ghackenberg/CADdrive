import { Group, Object3D } from 'three'

import { isEditableModelObject, isInstanceScopedId, matchesDocumentPartId, stripLeafInstanceSuffix } from 'productboard-ldraw'

export function buildGraphProxyTree(sourceModel: Group | undefined): Group | undefined {
    if (!sourceModel) {
        return undefined
    }
    const cloneProxyNode = (node: Object3D): Object3D => {
        const proxy = node instanceof Group ? new Group() : new Object3D()
        proxy.name = node.name
        proxy.userData = {
            id: node.userData['id'],
            isSubmodel: node.userData['isSubmodel'],
            submodel: node.userData['submodel']
        }
        if (node.userData['isSubmodel']) {
            for (const child of node.children) {
                if (isEditableModelObject(child)) {
                    proxy.add(cloneProxyNode(child))
                }
            }
        }
        return proxy
    }

    const root = new Group()
    root.name = sourceModel.name
    for (const child of sourceModel.children) {
        if (isEditableModelObject(child)) {
            root.add(cloneProxyNode(child))
        }
    }
    return root
}

export function computeSelectedGraphPaths(
    graphModel: Object3D | undefined,
    selectedIds: string[]
): string[] {
    if (!graphModel || selectedIds.length === 0) {
        return []
    }

    const allNodes: Array<{ id: string; path: string }> = []
    const visit = (nodes: Object3D[], prefix: string) => {
        nodes.forEach((node, idx) => {
            const nodePath = `${prefix}-${idx}`
            const nodeId = typeof node.userData?.['id'] === 'string' ? node.userData['id'] : ''
            if (nodeId) {
                allNodes.push({ id: nodeId, path: nodePath })
            }
            if (node.children.length > 0) {
                visit(node.children, nodePath)
            }
        })
    }
    visit(graphModel.children, '0')

    const result: string[] = []
    const seenPaths = new Set<string>()
    const addPath = (path: string) => {
        if (!seenPaths.has(path)) {
            seenPaths.add(path)
            result.push(path)
        }
    }

    for (const rawId of selectedIds) {
        if (!rawId) {
            continue
        }
        const exactMatches = allNodes.filter(entry => entry.id === rawId)
        if (exactMatches.length > 0) {
            for (const match of exactMatches) {
                addPath(match.path)
            }
            continue
        }
        const withoutLeafHash = stripLeafInstanceSuffix(rawId)
        if (withoutLeafHash !== rawId) {
            const strippedMatches = allNodes.filter(entry => entry.id === withoutLeafHash)
            if (strippedMatches.length > 0) {
                for (const match of strippedMatches) {
                    addPath(match.path)
                }
                continue
            }
        }
        if (!isInstanceScopedId(withoutLeafHash)) {
            const legacyFirst = allNodes.find(entry => matchesDocumentPartId(entry.id, withoutLeafHash))
            if (legacyFirst) {
                addPath(legacyFirst.path)
            }
        }
    }

    return result
}
