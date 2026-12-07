import shortid from 'shortid'
import { BoxHelper, GridHelper, LineSegments, Material, Mesh, MeshStandardMaterial, Object3D } from 'three'

import {
    assignInstanceIds,
    getOriginalMaterial,
    hasStandardMaterial,
    isConditionalLineMaterial,
    isSharedLDrawMaterial,
    markSharedLDrawGeometries,
    markSharedLDrawMaterial,
    setOriginalMaterial
} from 'productboard-ldraw'

import { FEM_OVERLAY_GROUP_NAME, getGhostBaseMaterial, isGhostMaterial, markGhostMaterial, resolveNonGhostMaterial } from './femOverlay'
import { isDynamicGridObject } from './modelFraming'

export function isFemOverlayNode(node: Object3D | null | undefined): boolean {
    return Boolean(node && (node.name === FEM_OVERLAY_GROUP_NAME || node.userData?.['isFemOverlay']))
}

export function traversePartNodes(root: Object3D, fn: (node: Object3D) => void): void {
    if (isFemOverlayNode(root) || isDynamicGridObject(root) || root instanceof GridHelper || root instanceof BoxHelper) {
        return
    }
    fn(root)
    for (const child of root.children) {
        traversePartNodes(child, fn)
    }
}

export function isMaterialOrArray(value: unknown): value is Material | Material[] {
    return value instanceof Material || (Array.isArray(value) && value.length > 0 && value.every(item => item instanceof Material))
}

function hasAnyMaterial(value: unknown): value is Material | Material[] {
    return value instanceof Material || (Array.isArray(value) && value.length > 0 && value.some(item => item instanceof Material))
}

function isUnmarkedGhostSlot(slot: Material): boolean {
    return (
        !isSharedLDrawMaterial(slot) &&
        !hasLDrawCodeOrSharedMaterial(slot) &&
        slot.transparent === true &&
        slot.depthWrite === false &&
        slot.opacity <= 0.15
    )
}

export function collectMaterialsIntoSet(
    material: Material | Material[] | undefined | null,
    target = new Set<Material>()
): Set<Material> {
    if (!material) {
        return target
    }
    const items = Array.isArray(material) ? material : [material]
    for (const item of items) {
        if (item instanceof Material) {
            target.add(item)
        }
    }
    return target
}

export function isSelectionEmissiveSlot(material: Material | undefined): boolean {
    return Boolean(
        material instanceof MeshStandardMaterial &&
        !material.wireframe &&
        !isSharedLDrawMaterial(material) &&
        Math.abs(material.emissive.r - 0.1) < 0.01 &&
        Math.abs(material.emissive.g - 0.1) < 0.01 &&
        Math.abs(material.emissive.b - 0.1) < 0.01
    )
}

export function isSelectionEmissiveMaterial(material: Material | Material[] | undefined): boolean {
    if (!material) {
        return false
    }
    const items = Array.isArray(material) ? material : [material]
    return items.some(isSelectionEmissiveSlot)
}

export function hasLDrawCodeOrSharedMaterial(material: Material | Material[] | undefined): boolean {
    if (!material) {
        return false
    }
    const items = Array.isArray(material) ? material : [material]
    return items.some(
        item => Boolean(
            item && (
                isSharedLDrawMaterial(item) ||
                (item.userData?.['code'] !== undefined && item.userData?.['code'] !== null && String(item.userData['code']).length > 0)
            )
        )
    )
}

export function disposeTransientMaterialSlots(
    material: Material | Material[] | undefined,
    protectedMaterials: Set<Material>
): void {
    if (!material) {
        return
    }
    const items = Array.isArray(material) ? material : [material]
    for (const item of items) {
        if (
            item &&
            !protectedMaterials.has(item) &&
            !isGhostMaterial(item) &&
            !isSharedLDrawMaterial(item) &&
            typeof (item as { dispose?: unknown }).dispose === 'function'
        ) {
            item.dispose()
        }
    }
}

export function setPartSelectionHighlight(part: Object3D, selected: boolean): void {
    traversePartNodes(part, object => {
        if (!(object instanceof Mesh)) {
            return
        }
        const legacyRaw = object.userData?.['originalMaterial']
        if (object.userData && 'originalMaterial' in object.userData) {
            if (!getOriginalMaterial(object) && isMaterialOrArray(legacyRaw) && !isGhostMaterial(legacyRaw)) {
                if (!isSelectionEmissiveMaterial(legacyRaw)) {
                    markSharedLDrawMaterial(legacyRaw)
                    setOriginalMaterial(object, legacyRaw)
                }
            }
            delete object.userData['originalMaterial']
        }

        const currentMaterial = object.material
        const ghostBase = getGhostBaseMaterial(object)
        const inGhostMode = isGhostMaterial(currentMaterial) || Boolean(ghostBase)

        if (!hasStandardMaterial(currentMaterial) && !hasStandardMaterial(getOriginalMaterial(object)) && !hasStandardMaterial(ghostBase)) {
            return
        }

        let original = getOriginalMaterial(object)
        if (!original || isGhostMaterial(original)) {
            const candidate = resolveNonGhostMaterial(object)
            if (candidate && !isGhostMaterial(candidate) && !isSelectionEmissiveMaterial(candidate) && hasAnyMaterial(candidate)) {
                if (hasLDrawCodeOrSharedMaterial(candidate)) {
                    markSharedLDrawMaterial(candidate)
                }
                setOriginalMaterial(object, candidate)
                original = candidate
            }
        }

        const base = (original && !isGhostMaterial(original)) ? original : resolveNonGhostMaterial(object)
        if (selected) {
            if (!base) {
                return
            }
            const protectedMats = collectMaterialsIntoSet(original)
            collectMaterialsIntoSet(ghostBase, protectedMats)
            collectMaterialsIntoSet(base, protectedMats)

            const currentItems = Array.isArray(currentMaterial) ? currentMaterial : [currentMaterial]
            const canMutateInPlace =
                !inGhostMode &&
                currentItems.length > 0 &&
                currentItems.every(
                    item => item instanceof Material && !protectedMats.has(item) && !isGhostMaterial(item) && !isSharedLDrawMaterial(item)
                )

            if (canMutateInPlace) {
                for (const item of currentItems) {
                    if (item instanceof MeshStandardMaterial && !item.wireframe) {
                        item.emissive.setScalar(0.1)
                    }
                }
                return
            }

            const cloneForSelection = (slot: Material): Material => {
                if (!(slot instanceof Material)) {
                    return slot
                }
                if (slot instanceof MeshStandardMaterial && !slot.wireframe) {
                    const cloned = slot.clone()
                    cloned.emissive.setScalar(0.1)
                    if (inGhostMode) {
                        cloned.transparent = true
                        cloned.opacity = 0.1
                        cloned.depthWrite = false
                        markGhostMaterial(cloned)
                    }
                    cloned.needsUpdate = true
                    return cloned
                }
                if (inGhostMode) {
                    const cloned = slot.clone()
                    cloned.transparent = true
                    cloned.opacity = 0.1
                    cloned.depthWrite = false
                    markGhostMaterial(cloned)
                    cloned.needsUpdate = true
                    return cloned
                }
                return slot
            }

            const expectedGhostLen = inGhostMode
                ? (Array.isArray(currentMaterial) ? currentMaterial.length : (Array.isArray(ghostBase) ? ghostBase.length : 0))
                : 0
            const nextMaterial = Array.isArray(base)
                ? base.map(cloneForSelection)
                : expectedGhostLen > 0
                    ? Array.from({ length: expectedGhostLen }, () => cloneForSelection(base))
                    : cloneForSelection(base)
            const keepProtected = collectMaterialsIntoSet(nextMaterial, new Set(protectedMats))
            disposeTransientMaterialSlots(currentMaterial, keepProtected)
            object.material = nextMaterial
        } else if (inGhostMode) {
            if (isGhostMaterial(currentMaterial) && !isSelectionEmissiveMaterial(currentMaterial)) {
                return
            }
            if (!base) {
                return
            }
            const cloneNonEmissiveGhost = (slot: Material): Material => {
                if (!(slot instanceof Material)) {
                    return slot
                }
                const cloned = slot.clone()
                if (cloned instanceof MeshStandardMaterial) {
                    cloned.emissive.setScalar(0)
                }
                cloned.transparent = true
                cloned.opacity = 0.1
                cloned.depthWrite = false
                markGhostMaterial(cloned)
                cloned.needsUpdate = true
                return cloned
            }
            const expectedGhostLen = Array.isArray(currentMaterial)
                ? currentMaterial.length
                : (Array.isArray(ghostBase) ? ghostBase.length : 0)
            const nextMaterial = Array.isArray(base)
                ? base.map(cloneNonEmissiveGhost)
                : expectedGhostLen > 0
                    ? Array.from({ length: expectedGhostLen }, () => cloneNonEmissiveGhost(base))
                    : cloneNonEmissiveGhost(base)
            const protectedMats = collectMaterialsIntoSet(original)
            collectMaterialsIntoSet(ghostBase, protectedMats)
            collectMaterialsIntoSet(base, protectedMats)
            collectMaterialsIntoSet(nextMaterial, protectedMats)
            disposeTransientMaterialSlots(currentMaterial, protectedMats)
            object.material = nextMaterial
        } else if (original && !isGhostMaterial(original)) {
            if (currentMaterial !== original) {
                const protectedMats = collectMaterialsIntoSet(original)
                collectMaterialsIntoSet(ghostBase, protectedMats)
                disposeTransientMaterialSlots(currentMaterial, protectedMats)
                object.material = original
            }
        } else {
            const currentItems = Array.isArray(currentMaterial) ? currentMaterial : [currentMaterial]
            for (const item of currentItems) {
                if (item instanceof MeshStandardMaterial && !isSharedLDrawMaterial(item)) {
                    item.emissive.setScalar(0)
                }
            }
        }
    })
}

export function sanitizeCleanMaterial(
    src: Mesh | LineSegments,
    fallback: Material | Material[]
): Material | Material[] {
    const weakOrig = getOriginalMaterial(src)
    if (weakOrig && !isGhostMaterial(weakOrig) && !isSelectionEmissiveMaterial(weakOrig) && hasAnyMaterial(weakOrig)) {
        const slots = Array.isArray(weakOrig) ? weakOrig : [weakOrig]
        if (!slots.some(slot => slot instanceof Material && isUnmarkedGhostSlot(slot))) {
            return weakOrig
        }
    }
    const nonGhost = resolveNonGhostMaterial(src)
    const candidate = (nonGhost && !isGhostMaterial(nonGhost) && hasAnyMaterial(nonGhost)) ? nonGhost : fallback

    const sanitizeSingle = (slot: Material): Material => {
        if (!(slot instanceof Material)) {
            return slot
        }
        if (isGhostMaterial(slot) || isUnmarkedGhostSlot(slot)) {
            const clean = slot.clone()
            clean.transparent = false
            clean.opacity = 1
            clean.depthWrite = true
            if (clean instanceof MeshStandardMaterial) {
                clean.emissive.setScalar(0)
            }
            if (isConditionalLineMaterial(clean)) {
                const uniforms = (clean as unknown as { uniforms?: Record<string, { value?: unknown }> }).uniforms
                if (uniforms?.['opacity']) {
                    uniforms['opacity'].value = 1
                }
            }
            clean.needsUpdate = true
            return clean
        }
        if (src instanceof Mesh && isSelectionEmissiveSlot(slot)) {
            const clean = slot.clone()
            if (clean instanceof MeshStandardMaterial) {
                clean.emissive.setScalar(0)
            }
            return clean
        }
        return slot
    }

    return Array.isArray(candidate) ? candidate.map(sanitizeSingle) : sanitizeSingle(candidate)
}

export function cloneCleanEditableObject(source: Object3D, regenerateIds: boolean): Object3D {
    const cloned = source.clone(true)

    const syncNode = (src: Object3D, dst: Object3D): void => {
        if (dst.userData && 'originalMaterial' in dst.userData) {
            delete dst.userData['originalMaterial']
        }
        if (regenerateIds) {
            if (dst === cloned) {
                dst.userData['id'] = shortid()
            } else if (!cloned.userData?.['isSubmodel'] && Boolean(src.userData?.['id'])) {
                dst.userData['id'] = shortid()
            }
        }
        if (dst instanceof Mesh || dst instanceof LineSegments) {
            const srcNode = src as Mesh | LineSegments
            const cleanMat = sanitizeCleanMaterial(srcNode, dst.material)
            dst.material = cleanMat
            const weakOrig = getOriginalMaterial(srcNode)
            if (!isGhostMaterial(cleanMat) && hasLDrawCodeOrSharedMaterial(cleanMat)) {
                markSharedLDrawMaterial(cleanMat)
                setOriginalMaterial(dst, cleanMat)
            } else if (weakOrig && !isGhostMaterial(weakOrig) && !isSelectionEmissiveMaterial(weakOrig) && hasAnyMaterial(weakOrig)) {
                markSharedLDrawMaterial(weakOrig)
                setOriginalMaterial(dst, weakOrig)
            } else if (!isGhostMaterial(cleanMat) && !isSelectionEmissiveMaterial(cleanMat) && hasAnyMaterial(cleanMat)) {
                setOriginalMaterial(dst, cleanMat)
            }
        }
        for (let i = dst.children.length - 1; i >= 0; i--) {
            const dstChild = dst.children[i]
            const srcChild = src.children[i]
            if (!dstChild) {
                continue
            }
            if (isFemOverlayNode(dstChild) || isDynamicGridObject(dstChild)) {
                dst.remove(dstChild)
                continue
            }
            if (srcChild) {
                syncNode(srcChild, dstChild)
            }
        }
    }

    syncNode(source, cloned)
    if (regenerateIds && cloned.userData?.['isSubmodel']) {
        assignInstanceIds(cloned)
    }
    markSharedLDrawGeometries(cloned)
    return cloned
}
