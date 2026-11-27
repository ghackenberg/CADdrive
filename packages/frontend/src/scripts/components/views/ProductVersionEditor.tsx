import * as React from 'react'
import { useContext } from 'react'
import { useLocation, useParams } from 'react-router'
import { NavLink } from 'react-router-dom'

import shortid from 'shortid'
import { Box3, BoxHelper, Euler, Event, GridHelper, Group, Intersection, LineBasicMaterial, LineSegments, Material, Matrix4, Mesh, MeshStandardMaterial, Object3D, Quaternion, Vector3 } from 'three'

import { CacheAPI, VersionClient } from 'productboard-client'
import { VersionRead } from 'productboard-common'
import {
    AbstractOperation,
    applyEdgeMaterial,
    applyStandardMaterial,
    captureDeletedPartSnapshot,
    ColorOperation,
    CustomLDrawDocument,
    DeleteOperation,
    disposeObjectResources,
    findEditableObjectById,
    getOriginalMaterial,
    hasStandardMaterial,
    InsertOperation,
    instantiateWrappedPart,
    isConditionalLineMaterial,
    isConditionalLineSegments,
    isEditableModelObject,
    isSharedLDrawMaterial,
    ldrawModelToCustomDocument,
    markSharedLDrawMaterial,
    MoveOperation,
    parseCustomLDrawDelta,
    parseCustomLDrawModel,
    Parser,
    RotateOperation,
    SelectOperation,
    selectbyId,
    setOriginalMaterial,
    updateBox,
    updateGrid,
    updateHelper
} from 'productboard-ldraw'

import { LoadingView } from './Loading'
import { UserContext } from '../../contexts/User'
import { VersionContext } from '../../contexts/Version'
import { COLOR_S, COLOR_X, COLOR_Y, COLOR_Z, createScene, disposeReplayGroup, serializeCustomLDrawGroup } from '../../functions/editor'
import { FEM_OVERLAY_GROUP_NAME, getGhostBaseMaterial, isGhostMaterial, removeExistingFemOverlays, resolveNonGhostMaterial } from '../../functions/femOverlay'
import { renderCleanPreviewBlob } from '../../functions/render'
import { computeColor } from '../../functions/tree'
import { useVersion } from '../../hooks/entity'
import { useAsyncHistory } from '../../hooks/history'
import { useMembers, useVersions } from '../../hooks/list'
import { computeNextSemVer, EditorSelection, SemVerBump, useEditorOperations } from '../../hooks/useEditorOperations'
import { useFemSimulation } from '../../hooks/useFemSimulation'
import { getMaterials, getObjectMaterialCode, LDRAW_LOADER, loadMaterials, parseLDrawModel } from '../../loaders/ldraw'
import { ContextualSelectionBar } from '../editor/ContextualSelectionBar'
import { EditorSaveModal } from '../editor/EditorSaveModal'
import { EditorToolbar } from '../editor/EditorToolbar'
import { EditorDrawerTab, HistoryTreeDrawer } from '../editor/HistoryTreeDrawer'
import { PartPaletteDrawer } from '../editor/PartPaletteDrawer'
import { buildFemEditorSlotBundle } from '../editor/SimulationPanel'
import { ChevronDownIcon, ChevronUpIcon, CloseIcon, ConflictIcon, HistoryIcon, PartIcon, TreeIcon } from '../icons/EditorIcons'
import { ModelView3D } from '../widgets/ModelView3D'

export interface EditorSlotBridge {
    productId: string
    versionId: string
    model: Group | undefined
    revision: number
    modelRevision: number
    selection: EditorSelection
    availableMaterials: Material[] | undefined
    selectedMaterial: Material | undefined
    activeInspectorTab: string | null
    isInspectorOpen: boolean
    isCompactLayout: boolean
    isReadOnly: boolean
    applyDocument: (doc: CustomLDrawDocument, options?: { resetCamera?: boolean; markModified?: boolean }) => Promise<void>
    mutateModel: (mutator: (activeModel: Group) => boolean | void) => void
    clearSelection: () => void
    selectPartById: (partId: string) => void
    openInspectorTab: (tabId: string) => void
    toggleInspectorTab: (tabId: string) => void
    closeInspector: () => void
    resetCamera: () => void
}

export interface EditorSlotBundle {
    extraHistoryTabs?: EditorDrawerTab[]
    extraToolbarActions?: React.ReactNode
    extraSelectionActions?: React.ReactNode
    highlightedPaths?: string[]
    markedPaths?: string[]
    onPrepareSave?: () => void
    onDisposeOverlay?: () => void
}

export interface ProductVersionEditorProps {
    extraHistoryTabs?: EditorDrawerTab[]
    extraToolbarActions?: React.ReactNode
    extraSelectionActions?: React.ReactNode
    slotProvider?: (bridge: EditorSlotBridge) => EditorSlotBundle
    onModelStateChange?: (state: { model: Group | undefined; revision: number; modelRevision: number }) => void
}

type BottomSheetStage = 'peek' | 'half' | 'expanded'
type CompactSheetTab = string

const GRIDLOCK = new Vector3(20, 8, 20)
const COMPACT_MEDIA_QUERY = '(max-width: 64em), (max-height: 32em) and (orientation: landscape)'

const TRANSPARENT_DRAG_IMAGE = (() => {
    if (typeof Image === 'undefined') {
        return undefined
    }
    const img = new Image()
    img.src = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'
    return img
})()

function getEditableChildren(targetModel: Group | undefined): Object3D[] {
    if (!targetModel) {
        return []
    }
    const result: Object3D[] = []
    const visit = (node: Object3D) => {
        for (const child of node.children) {
            if (!isEditableModelObject(child)) {
                continue
            }
            if (child.userData['isSubmodel']) {
                visit(child)
            } else {
                result.push(child)
            }
        }
    }
    visit(targetModel)
    return result
}

function getObjectPositionInModel(model: Group | undefined, obj: Object3D): Vector3 {
    if (!model || !obj.parent || obj.parent === model) {
        return obj.position.clone()
    }
    model.updateMatrixWorld(true)
    const worldPos = obj.getWorldPosition(new Vector3())
    return model.worldToLocal(worldPos)
}

function getManipulatorPositionForParts(model: Group | undefined, parts: Object3D[]): Vector3 | null {
    if (parts.length === 0) {
        return null
    }
    if (parts.length === 1) {
        return getObjectPositionInModel(model, parts[0])
    }
    const groupBox = new Box3()
    for (const element of parts) {
        groupBox.expandByObject(element, true)
    }
    if (groupBox.isEmpty()) {
        return null
    }
    const center = groupBox.getCenter(new Vector3())
    return new Vector3(center.x, 4 - groupBox.max.y, -center.z)
}

interface CopiedPartMeta {
    parentId?: string
    modelPosition: Vector3
    modelQuaternion: Quaternion
    modelScale: Vector3
}

const COPIED_PART_META = new WeakMap<Object3D, CopiedPartMeta>()

function isFemOverlayNode(node: Object3D | null | undefined): boolean {
    return Boolean(node && (node.name === FEM_OVERLAY_GROUP_NAME || node.userData?.['isFemOverlay']))
}

function traversePartNodes(root: Object3D, fn: (node: Object3D) => void): void {
    if (isFemOverlayNode(root) || root instanceof GridHelper || root instanceof BoxHelper) {
        return
    }
    fn(root)
    for (const child of root.children) {
        traversePartNodes(child, fn)
    }
}

function isMaterialOrArray(value: unknown): value is Material | Material[] {
    return value instanceof Material || (Array.isArray(value) && value.length > 0 && value.every(item => item instanceof Material))
}

function collectMaterialsIntoSet(material: Material | Material[] | undefined | null, target = new Set<Material>()): Set<Material> {
    if (!material) {
        return target
    }
    const items = Array.isArray(material) ? material : [material]
    for (const item of items) {
        if (item) {
            target.add(item)
        }
    }
    return target
}

function isSelectionEmissiveSlot(material: Material | undefined): boolean {
    return Boolean(
        material instanceof MeshStandardMaterial &&
        !material.wireframe &&
        !isSharedLDrawMaterial(material) &&
        Math.abs(material.emissive.r - 0.1) < 0.01 &&
        Math.abs(material.emissive.g - 0.1) < 0.01 &&
        Math.abs(material.emissive.b - 0.1) < 0.01
    )
}

function isSelectionEmissiveMaterial(material: Material | Material[] | undefined): boolean {
    if (!material) {
        return false
    }
    const items = Array.isArray(material) ? material : [material]
    return items.some(isSelectionEmissiveSlot)
}

function hasLDrawCodeOrSharedMaterial(material: Material | Material[] | undefined): boolean {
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

function disposeTransientMaterialSlots(
    material: Material | Material[] | undefined,
    protectedMaterials: Set<Material>
): void {
    if (!material) {
        return
    }
    const items = Array.isArray(material) ? material : [material]
    for (const item of items) {
        if (item && !protectedMaterials.has(item) && !isGhostMaterial(item) && !isSharedLDrawMaterial(item)) {
            item.dispose()
        }
    }
}

function computePartOffset(target: Object3D | Object3D[], out: Vector3): void {
    const bbox = new Box3()
    if (Array.isArray(target)) {
        for (const item of target) {
            item.parent?.updateWorldMatrix(true, false)
            item.updateMatrixWorld(true)
            bbox.expandByObject(item, true)
        }
    } else {
        target.parent?.updateWorldMatrix(true, false)
        target.updateMatrixWorld(true)
        bbox.setFromObject(target)
    }
    if (bbox.isEmpty()) {
        out.set(0, 0, 0)
        return
    }
    bbox.getSize(out)
    out.x = Math.round(100 * (out.x % 40) / 2) / 100
    out.z = Math.round(100 * (out.z % 40) / 2) / 100
    out.y = Math.round(100 * (out.y - 4 + ((out.y - 4) % 8) / 2)) / 100
}

function resolveBaseMaterial(object: Object3D): Material | undefined {
    let preferred: Material | undefined
    let fallback: Material | undefined
    traversePartNodes(object, child => {
        if (preferred || !(child instanceof Mesh)) {
            return
        }
        const resolved = resolveNonGhostMaterial(child)
        if (!resolved) {
            return
        }
        const items = Array.isArray(resolved) ? resolved : [resolved]
        for (const item of items) {
            if (!(item instanceof MeshStandardMaterial)) {
                continue
            }
            const code = item.userData?.['code']
            if (code !== undefined && code !== null && String(code).length > 0) {
                preferred = item
                return
            }
            if (!fallback) {
                fallback = item
            }
        }
    })
    return preferred ?? fallback
}

function setPartSelectionHighlight(part: Object3D, selected: boolean): void {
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
            if (candidate && !isGhostMaterial(candidate) && !isSelectionEmissiveMaterial(candidate)) {
                markSharedLDrawMaterial(candidate)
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
                    item => Boolean(item) && !protectedMats.has(item) && !isGhostMaterial(item) && !isSharedLDrawMaterial(item)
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
                if (slot instanceof MeshStandardMaterial && !slot.wireframe) {
                    const cloned = slot.clone()
                    cloned.emissive.setScalar(0.1)
                    if (inGhostMode) {
                        cloned.transparent = true
                        cloned.opacity = 0.1
                        cloned.depthWrite = false
                    }
                    cloned.needsUpdate = true
                    return cloned
                }
                if (inGhostMode) {
                    const cloned = slot.clone()
                    cloned.transparent = true
                    cloned.opacity = 0.1
                    cloned.depthWrite = false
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
                const cloned = slot.clone()
                if (cloned instanceof MeshStandardMaterial) {
                    cloned.emissive.setScalar(0)
                }
                cloned.transparent = true
                cloned.opacity = 0.1
                cloned.depthWrite = false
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

function hasSelectionHighlight(part: Object3D): boolean {
    let highlighted = false
    traversePartNodes(part, object => {
        if (highlighted || !(object instanceof Mesh)) {
            return
        }
        const items = Array.isArray(object.material) ? object.material : [object.material]
        if (items.some(isSelectionEmissiveSlot)) {
            highlighted = true
        }
    })
    return highlighted
}

function sanitizeCleanMaterial(
    src: Mesh | LineSegments,
    fallback: Material | Material[]
): Material | Material[] {
    const weakOrig = getOriginalMaterial(src)
    if (weakOrig && !isGhostMaterial(weakOrig) && !isSelectionEmissiveMaterial(weakOrig)) {
        return weakOrig
    }
    const nonGhost = resolveNonGhostMaterial(src)
    const candidate = (nonGhost && !isGhostMaterial(nonGhost)) ? nonGhost : fallback

    const sanitizeSingle = (slot: Material): Material => {
        if (isGhostMaterial(slot)) {
            const clean = slot.clone()
            clean.transparent = false
            clean.opacity = 1
            clean.depthWrite = true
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

function cloneCleanEditableObject(source: Object3D, regenerateIds: boolean): Object3D {
    const cloned = source.clone(true)

    const syncNode = (src: Object3D, dst: Object3D): void => {
        if (dst.userData && 'originalMaterial' in dst.userData) {
            delete dst.userData['originalMaterial']
        }
        if (regenerateIds && (dst === cloned || Boolean(src.userData?.['id']))) {
            dst.userData['id'] = shortid()
        }
        if (dst instanceof Mesh || dst instanceof LineSegments) {
            const srcNode = src as Mesh | LineSegments
            const cleanMat = sanitizeCleanMaterial(srcNode, dst.material)
            dst.material = cleanMat
            if (!isGhostMaterial(cleanMat) && hasLDrawCodeOrSharedMaterial(cleanMat)) {
                markSharedLDrawMaterial(cleanMat)
                setOriginalMaterial(dst, cleanMat)
            } else {
                const weakOrig = getOriginalMaterial(srcNode)
                if (weakOrig && !isGhostMaterial(weakOrig) && !isSelectionEmissiveMaterial(weakOrig)) {
                    markSharedLDrawMaterial(weakOrig)
                    setOriginalMaterial(dst, weakOrig)
                }
            }
        }
        for (let i = dst.children.length - 1; i >= 0; i--) {
            const dstChild = dst.children[i]
            const srcChild = src.children[i]
            if (!dstChild) {
                continue
            }
            if (isFemOverlayNode(dstChild)) {
                dst.remove(dstChild)
                continue
            }
            if (srcChild) {
                syncNode(srcChild, dstChild)
            }
        }
    }

    syncNode(source, cloned)
    return cloned
}

function buildGraphProxyTree(sourceModel: Group | undefined): Group | undefined {
    if (!sourceModel) {
        return undefined
    }
    const cloneProxyNode = (node: Object3D): Object3D => {
        const proxy = node instanceof Group ? new Group() : new Object3D()
        proxy.name = node.name
        proxy.userData = { id: node.userData['id'], isSubmodel: node.userData['isSubmodel'] }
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

function getSafeMaterialCode(material: Material | undefined): string {
    return String(material?.userData?.['code'] ?? '16')
}

function computeEditableModelSignature(targetModel: Group | undefined): string {
    if (!targetModel) {
        return ''
    }
    const tokens: string[] = []
    const visit = (node: Object3D) => {
        for (const child of node.children) {
            if (!isEditableModelObject(child)) {
                continue
            }
            const id = String(child.userData?.['id'] ?? '')
            const p = child.position
            const q = child.quaternion
            const s = child.scale
            tokens.push(
                `${id}:${child.name}:${child.visible ? 1 : 0}:` +
                `${p.x.toFixed(3)},${p.y.toFixed(3)},${p.z.toFixed(3)}:` +
                `${q.x.toFixed(4)},${q.y.toFixed(4)},${q.z.toFixed(4)},${q.w.toFixed(4)}:` +
                `${s.x.toFixed(3)},${s.y.toFixed(3)},${s.z.toFixed(3)}`
            )
            if (child.userData?.['isSubmodel']) {
                visit(child)
            }
        }
    }
    visit(targetModel)
    return tokens.join('|')
}

const ProductVersionEditorCore: React.FC<ProductVersionEditorProps> = ({
    extraHistoryTabs = [],
    extraToolbarActions,
    extraSelectionActions,
    slotProvider,
    onModelStateChange
}) => {
    const { goBack } = useAsyncHistory()
    const location = useLocation()
    const { productId, versionId } = useParams<{ productId: string; versionId: string }>()
    const { setContextVersion } = useContext(VersionContext)
    const { contextUser } = useContext(UserContext)

    const members = useMembers(productId)
    const versions = useVersions(productId)
    const rawVersion = useVersion(productId, versionId)
    const version: VersionRead | undefined = versionId !== 'new' ? rawVersion : undefined

    const hasEditPermission = Boolean(
        contextUser && (
            contextUser.admin ||
            members?.some(m => m.userId === contextUser.userId && (m.role === 'manager' || m.role === 'engineer'))
        )
    )
    const isPermissionResolved = !contextUser || Boolean(contextUser.admin) || members !== undefined
    const isReadOnly = !contextUser || (isPermissionResolved && !hasEditPermission)

    const viewRef = React.useRef<ModelView3D>(null)

    const versionColors = React.useMemo(() => computeColor(versions), [versions])

    const [availableMaterials, setAvailableMaterials] = React.useState<Material[]>()
    const [selectedMaterial, setSelectedMaterial] = React.useState<Material>()

    const [model, setModel] = React.useState<Group>()
    const [manipulator, setManipulator] = React.useState<Group>()
    const [arrowX, setArrowX] = React.useState<Group>()
    const [arrowY, setArrowY] = React.useState<Group>()
    const [arrowZ, setArrowZ] = React.useState<Group>()
    const [arrowRotY, setArrowRotY] = React.useState<Group>()
    const [box, setBox] = React.useState<BoxHelper>()

    const [loaded, setLoaded] = React.useState<number>()
    const [total, setTotal] = React.useState<number>()
    const [cameraResetKey, setCameraResetKey] = React.useState<number>(0)
    const [loadError, setLoadError] = React.useState<string>()

    const [selection, setSelection] = React.useState<EditorSelection>({ part: undefined, parts: [] })
    const [gridHeight, setGridHeight] = React.useState<number>(0)
    const [activePlacementBlock, setActivePlacementBlock] = React.useState<string>()
    const [isDraggingNewPart, setIsDraggingNewPart] = React.useState<boolean>(false)

    // Progressive Drawers (Desktop) & 3-Stage Bottom-Sheet (Tablet/Mobile)
    const [isCompactLayout, setIsCompactLayout] = React.useState<boolean>(() => {
        if (typeof window === 'undefined' || !window.matchMedia) {
            return false
        }
        return window.matchMedia(COMPACT_MEDIA_QUERY).matches
    })
    const [isPaletteOpen, setIsPaletteOpen] = React.useState<boolean>(false)
    const [isHistoryOpen, setIsHistoryOpen] = React.useState<boolean>(false)
    const [historyTab, setHistoryTab] = React.useState<string>('history')
    const [sheetStage, setSheetStage] = React.useState<BottomSheetStage>('peek')
    const [sheetTab, setSheetTab] = React.useState<CompactSheetTab>('parts')

    // Save Modal State
    const [saveOpen, setSaveOpen] = React.useState<boolean>(false)
    const [description, setDescription] = React.useState<string>('')
    const [bump, setBump] = React.useState<SemVerBump>('patch')
    const [isSaving, setIsSaving] = React.useState<boolean>(false)
    const [saveError, setSaveError] = React.useState<string>()
    const [externalEditCount, setExternalEditCount] = React.useState<number>(0)

    // Imperative 3D Interaction Refs
    const modelRef = React.useRef<Group | undefined>(undefined)
    const availableMaterialsRef = React.useRef<Material[] | undefined>(undefined)
    const manipulatorRef = React.useRef<Group | undefined>(undefined)
    const boxRef = React.useRef<BoxHelper | undefined>(undefined)
    const selectionRef = React.useRef<EditorSelection>({ part: undefined, parts: [] })
    const primaryPartIdRef = React.useRef<string | undefined>(undefined)
    const copiedPartsRef = React.useRef<Object3D[]>([])
    const offsetRef = React.useRef<Vector3>(new Vector3(0, 0, 0))
    const movementRef = React.useRef<Vector3>(new Vector3())
    const axisDragStartRef = React.useRef<Vector3 | undefined>(undefined)
    const rotationStartRef = React.useRef<Vector3 | undefined>(undefined)
    const rotationAngleRef = React.useRef<number>(0)
    const isPartCreateRef = React.useRef<boolean>(false)
    const isPartInsertedRef = React.useRef<boolean>(false)
    const dragCreateTokenRef = React.useRef<number>(0)
    const pendingNewDragRef = React.useRef<{
        token: number
        part?: Object3D
        latestPos?: Vector3
        entered: boolean
        dropped: boolean
    } | null>(null)
    const gridHeightRef = React.useRef<number>(0)
    const partErrorRef = React.useRef<boolean>(false)
    const partDragActiveRef = React.useRef<boolean>(false)
    const slotBundleRef = React.useRef<EditorSlotBundle | undefined>(undefined)
    const sheetDragStartYRef = React.useRef<number | null>(null)
    const sheetMovedRef = React.useRef<boolean>(false)

    modelRef.current = model
    availableMaterialsRef.current = availableMaterials
    manipulatorRef.current = manipulator
    boxRef.current = box
    gridHeightRef.current = gridHeight

    const disposeOverlaySync = React.useCallback((targetModel: Group | undefined = modelRef.current) => {
        slotBundleRef.current?.onDisposeOverlay?.()
        removeExistingFemOverlays(targetModel)
    }, [])

    const updateSelectionState = React.useCallback((nextPart: Object3D | undefined, nextParts: Object3D[]) => {
        const next: EditorSelection = { part: nextPart, parts: [...nextParts] }
        selectionRef.current = next
        primaryPartIdRef.current = nextPart?.userData?.['id'] ? String(nextPart.userData['id']) : undefined
        if (modelRef.current) {
            modelRef.current.userData['selectedIds'] = nextParts.map(item => String(item.userData['id']))
        }
        setSelection(next)
    }, [])

    const updateGridHeight = React.useCallback((updatingModel: Group | undefined = modelRef.current, height = gridHeightRef.current) => {
        if (!updatingModel) {
            return
        }
        const grid = updatingModel.children.find(child => child instanceof GridHelper)
        if (grid) {
            grid.position.y = -height * GRIDLOCK.y
        }
    }, [])

    const updateEditorGrid = React.useCallback((updatingModel: Group | undefined = modelRef.current) => {
        if (!updatingModel) {
            return
        }
        updateGrid(updatingModel)
        updateGridHeight(updatingModel)
    }, [updateGridHeight])

    const updateOffsetFromSelection = React.useCallback((sel: EditorSelection = selectionRef.current) => {
        if (sel.part) {
            computePartOffset(sel.part, offsetRef.current)
        } else if (sel.parts.length > 0) {
            computePartOffset(sel.parts, offsetRef.current)
        } else {
            offsetRef.current.set(0, 0, 0)
        }
    }, [])

    const syncSelectionFromModel = React.useCallback(() => {
        const activeModel = modelRef.current
        const activeManipulator = manipulatorRef.current
        const activeBox = boxRef.current
        if (!activeModel) {
            return
        }

        activeModel.updateMatrixWorld(true)

        const selectedParts: Object3D[] = []
        const seenIds = new Set<string>()
        const trackedIds = Array.isArray(activeModel.userData['selectedIds'])
            ? (activeModel.userData['selectedIds'] as string[])
            : null

        if (trackedIds) {
            for (const id of trackedIds) {
                const found = findEditableObjectById(activeModel, String(id))
                if (found && hasSelectionHighlight(found) && !seenIds.has(String(id))) {
                    selectedParts.push(found)
                    seenIds.add(String(id))
                }
            }
        }

        if (selectedParts.length === 0) {
            const visitFallback = (node: Object3D): boolean => {
                let anyChildSelected = false
                for (const child of node.children) {
                    if (!isEditableModelObject(child)) {
                        continue
                    }
                    const childId = child.userData?.['id'] ? String(child.userData['id']) : ''
                    if (child.userData?.['isSubmodel']) {
                        if (visitFallback(child)) {
                            anyChildSelected = true
                        } else if (hasSelectionHighlight(child)) {
                            if (!childId || !seenIds.has(childId)) {
                                selectedParts.push(child)
                                if (childId) {
                                    seenIds.add(childId)
                                }
                            }
                            anyChildSelected = true
                        }
                    } else if (hasSelectionHighlight(child)) {
                        if (!childId || !seenIds.has(childId)) {
                            selectedParts.push(child)
                            if (childId) {
                                seenIds.add(childId)
                            }
                        }
                        anyChildSelected = true
                    }
                }
                return anyChildSelected
            }
            visitFallback(activeModel)
        }

        let primaryPart: Object3D | undefined
        if (selectedParts.length === 1) {
            primaryPart = selectedParts[0]
        } else if (selectedParts.length > 1) {
            if (primaryPartIdRef.current) {
                primaryPart = selectedParts.find(part => String(part.userData['id']) === primaryPartIdRef.current)
            }
            if (!primaryPart && activeManipulator && activeManipulator.visible) {
                primaryPart = selectedParts.find(
                    part => getObjectPositionInModel(activeModel, part).distanceToSquared(activeManipulator.position) < 1e-4
                )
            }
        }

        updateSelectionState(primaryPart, selectedParts)
        if (activeManipulator && selectedParts.length === 0) {
            activeManipulator.visible = false
        }
        if (activeBox) {
            updateBox({ part: primaryPart, parts: selectedParts }, activeBox)
        }
        if (selectedParts.length > 0) {
            updateOffsetFromSelection({ part: primaryPart, parts: selectedParts })
            const mat = resolveBaseMaterial(primaryPart || selectedParts[0])
            if (mat) {
                setSelectedMaterial(mat)
            }
        } else {
            offsetRef.current.set(0, 0, 0)
        }
        updateGridHeight(activeModel)
    }, [updateGridHeight, updateOffsetFromSelection, updateSelectionState])

    const {
        operations,
        operationIndex,
        effectiveOperationIndex,
        thumbnails,
        thumbnailsGenerating,
        canUndo,
        canRedo,
        pendingOperationsCount,
        revision,
        initializeOperations,
        setBaseSnapshot,
        addOperations,
        undo,
        redo,
        jumpToOperation,
        setThumbnailsActive,
        buildDeltaPayload,
        bumpRevision
    } = useEditorOperations({
        model,
        availableMaterials,
        onSyncSelectionFromModel: syncSelectionFromModel
    })

    // Track responsive breakpoint for Desktop Progressive Drawers vs Tablet/Mobile Bottom-Sheet
    React.useEffect(() => {
        if (typeof window === 'undefined' || !window.matchMedia) {
            return undefined
        }
        const mql = window.matchMedia(COMPACT_MEDIA_QUERY)
        const handleChange = () => setIsCompactLayout(mql.matches)
        handleChange()
        if (mql.addEventListener) {
            mql.addEventListener('change', handleChange)
            return () => mql.removeEventListener('change', handleChange)
        }
        mql.addListener(handleChange)
        return () => mql.removeListener(handleChange)
    }, [])

    // Activate lazy thumbnails only while History tab is actually visible
    React.useEffect(() => {
        const historyVisible = isCompactLayout
            ? sheetStage !== 'peek' && sheetTab === 'history'
            : isHistoryOpen && historyTab === 'history'
        setThumbnailsActive(historyVisible)
    }, [isCompactLayout, isHistoryOpen, historyTab, sheetStage, sheetTab, setThumbnailsActive])

    // Load available materials and set default color
    React.useEffect(() => {
        let exec = true
        getMaterials().then(materials => {
            if (exec) {
                setAvailableMaterials(materials)
                setSelectedMaterial(prev => prev || materials[10] || materials[0])
            }
        }).catch(() => {
            // handled via UI empty material state
        })
        return () => {
            exec = false
        }
    }, [])

    // Check if version refers to plain or CADdrive LDraw model, else go back
    React.useEffect(() => {
        if (version && version.modelType !== 'ldr' && version.modelType !== 'mpd' && version.modelType !== 'ldraw-model') {
            void goBack()
        }
    }, [version, goBack])

    // Initialize 3D scene and load model / delta operations
    React.useEffect(() => {
        let exec = true
        partErrorRef.current = false
        setLoadError(undefined)
        setExternalEditCount(0)

        if (versionId === 'new' || (version && (version.modelType === 'ldr' || version.modelType === 'mpd' || version.modelType === 'ldraw-model'))) {
            const sceneObjects = createScene()
            const nextModel = sceneObjects.model
            const nextManipulator = sceneObjects.manipulator

            setModel(nextModel)
            setManipulator(nextManipulator)
            setArrowX(sceneObjects.arrowX)
            setArrowY(sceneObjects.arrowY)
            setArrowZ(sceneObjects.arrowZ)
            setArrowRotY(sceneObjects.arrowRotY)
            setBox(sceneObjects.box)

            modelRef.current = nextModel
            manipulatorRef.current = nextManipulator
            boxRef.current = sceneObjects.box

            updateSelectionState(undefined, [])
            for (const prevCopied of copiedPartsRef.current) {
                disposeObjectResources(prevCopied, availableMaterialsRef.current)
            }
            copiedPartsRef.current = []
            partDragActiveRef.current = false
            offsetRef.current.set(0, 0, 0)
            rotationStartRef.current = undefined
            rotationAngleRef.current = 0
            setActivePlacementBlock(undefined)
            setSaveOpen(false)
            setSaveError(undefined)
            setDescription('')
            setBump('patch')

            if (!version) {
                setLoaded(1)
                setTotal(1)
                setCameraResetKey(prev => prev + 1)
                initializeOperations([], -1)
            } else if (version.modelType === 'ldr' || version.modelType === 'mpd') {
                setLoaded(0)
                setTotal(1)
                initializeOperations([], -1)
                ;(async () => {
                    try {
                        const raw = await CacheAPI.loadFile(`${version.versionId}.${version.modelType}`)
                        if (!exec) {
                            return
                        }
                        const text = new TextDecoder().decode(raw)
                        const parsed = new Parser().parse(text, `${version.versionId}.${version.modelType}`)
                        if (parsed.files.length > 0) {
                            const doc = ldrawModelToCustomDocument(parsed)
                            const group = await parseCustomLDrawModel(LDRAW_LOADER, loadMaterials(), JSON.stringify(doc))
                            if (!exec) {
                                disposeReplayGroup(group, availableMaterialsRef.current || [])
                                return
                            }
                            setLoaded(1)
                            for (const child of [...group.children]) {
                                if (!child.userData['id']) {
                                    child.userData['id'] = shortid()
                                }
                                nextModel.add(child)
                            }
                            disposeReplayGroup(group, availableMaterialsRef.current || [])
                            nextModel.updateMatrixWorld(true)
                            updateEditorGrid(nextModel)
                            setBaseSnapshot(nextModel)
                            setCameraResetKey(prev => prev + 1)
                            bumpRevision()
                            return
                        }

                        let baseCaptured = false
                        const groupRef: { current?: Group } = {}
                        groupRef.current = await parseLDrawModel(`${version.versionId}.${version.modelType}`, text, (_part, nextLoaded, nextTotal) => {
                            const activeGroup = groupRef.current
                            if (!exec || !activeGroup) {
                                return
                            }
                            setLoaded(nextLoaded)
                            setTotal(nextTotal)
                            if (nextLoaded > 0) {
                                for (const child of [...activeGroup.children]) {
                                    if (!child.userData['id']) {
                                        child.userData['id'] = shortid()
                                    }
                                    nextModel.add(child)
                                }
                                nextModel.updateMatrixWorld(true)
                                updateEditorGrid(nextModel)
                                bumpRevision()
                                if (!baseCaptured && nextTotal > 0 && nextLoaded >= nextTotal) {
                                    baseCaptured = true
                                    setBaseSnapshot(nextModel)
                                    setCameraResetKey(prev => prev + 1)
                                }
                            }
                        })
                    } catch (err) {
                        if (exec) {
                            setLoadError(err instanceof Error ? err.message : 'Failed to load LDraw model')
                        }
                    }
                })()
            } else if (version.modelType === 'ldraw-model') {
                setLoaded(0)
                setTotal(1)
                ;(async () => {
                    try {
                        const data = await CacheAPI.loadFile(`${version.versionId}.ldraw-model`)
                        if (!exec) {
                            return
                        }
                        const text = new TextDecoder().decode(data)
                        const group = await parseCustomLDrawModel(LDRAW_LOADER, loadMaterials(), text)
                        if (!exec) {
                            disposeReplayGroup(group, availableMaterialsRef.current || [])
                            return
                        }
                        setLoaded(1)
                        for (const child of [...group.children]) {
                            nextModel.add(child)
                        }
                        disposeReplayGroup(group, availableMaterialsRef.current || [])
                        nextModel.updateMatrixWorld(true)
                        updateEditorGrid(nextModel)

                        const deltadata = await CacheAPI.loadFile(`${version.versionId}.ldraw-delta`)
                        if (!exec) {
                            return
                        }
                        const deltatext = new TextDecoder().decode(deltadata)
                        const ops = await parseCustomLDrawDelta(deltatext)
                        if (!exec) {
                            return
                        }

                        initializeOperations(ops, ops.length - 1)

                        let selectionPart: Object3D | undefined
                        const selectionParts: Object3D[] = []

                        for (let index = ops.length - 1; index >= 0; index--) {
                            if (ops[index].type === 'select') {
                                const selectOp = ops[index] as SelectOperation
                                await selectOp.redo(nextModel)
                                if (!exec) {
                                    return
                                }
                                if (selectOp.after.length > 0) {
                                    for (const id of selectOp.after) {
                                        const found = findEditableObjectById(nextModel, id)
                                        if (found) {
                                            selectionParts.push(found)
                                        }
                                    }
                                    selectionPart = selectionParts.length === 1 ? selectionParts[0] : undefined
                                }
                                break
                            } else if (ops[index].type === 'insert') {
                                const insertOp = ops[index] as InsertOperation
                                selectbyId(nextModel, insertOp.id)
                                nextModel.updateMatrixWorld(true)
                                const firstTarget = insertOp.id[0]
                                    ? findEditableObjectById(nextModel, insertOp.id[0])
                                    : undefined
                                const firstTargetPos = firstTarget ? getObjectPositionInModel(nextModel, firstTarget) : undefined
                                updateHelper(nextModel, insertOp.id, firstTargetPos)
                                updateGridHeight(nextModel)
                                if (insertOp.id.length > 0) {
                                    for (const id of insertOp.id) {
                                        const found = findEditableObjectById(nextModel, id)
                                        if (found) {
                                            selectionParts.push(found)
                                        }
                                    }
                                    selectionPart = selectionParts.length === 1 ? selectionParts[0] : undefined
                                }
                                nextManipulator.visible = selectionParts.length > 0
                                break
                            } else if (ops[index].type === 'delete') {
                                break
                            }
                        }

                        updateSelectionState(selectionPart, selectionParts)
                        if (selectionPart || selectionParts[0]) {
                            const mat = resolveBaseMaterial(selectionPart || selectionParts[0])
                            if (mat) {
                                setSelectedMaterial(mat)
                            }
                        }
                        updateOffsetFromSelection({ part: selectionPart, parts: selectionParts })
                        setCameraResetKey(prev => prev + 1)
                        bumpRevision()
                    } catch (err) {
                        if (exec) {
                            setLoadError(err instanceof Error ? err.message : 'Failed to load model version')
                        }
                    }
                })()
            }
        }

        return () => {
            exec = false
            dragCreateTokenRef.current += 1
            const pending = pendingNewDragRef.current
            pendingNewDragRef.current = null
            if (pending?.part && !isPartInsertedRef.current) {
                disposeObjectResources(pending.part, availableMaterialsRef.current)
            }
            isPartCreateRef.current = false
            isPartInsertedRef.current = false
            partDragActiveRef.current = false
            for (const prevCopied of copiedPartsRef.current) {
                disposeObjectResources(prevCopied, availableMaterialsRef.current)
            }
            copiedPartsRef.current = []
        }
    }, [versionId, version])

    React.useEffect(() => {
        const active = model
        return () => {
            if (!active) {
                return
            }
            removeExistingFemOverlays(active)
            disposeReplayGroup(active, availableMaterialsRef.current || [])
            active.clear()
        }
    }, [model])

    React.useEffect(() => {
        if (model) {
            updateEditorGrid(model)
        }
    }, [model, updateEditorGrid])

    React.useEffect(() => {
        updateGridHeight()
    }, [gridHeight, updateGridHeight])

    // Unselect helper (immutable state update + Three.js cleanup)
    const unselect = React.useCallback(() => {
        for (const part of selectionRef.current.parts) {
            setPartSelectionHighlight(part, false)
        }
        updateSelectionState(undefined, [])
        offsetRef.current.set(0, 0, 0)
        if (manipulatorRef.current) {
            manipulatorRef.current.visible = false
        }
        if (boxRef.current) {
            updateBox({ part: undefined, parts: [] }, boxRef.current)
        }
    }, [updateSelectionState])

    // Move helpers
    function moveBy(x: number, y: number, z: number) {
        const activeModel = modelRef.current
        for (const part of selectionRef.current.parts) {
            if (activeModel && part.parent && part.parent !== activeModel) {
                activeModel.updateMatrixWorld(true)
                const worldDelta = activeModel.localToWorld(new Vector3(x, y, z)).sub(activeModel.localToWorld(new Vector3(0, 0, 0)))
                const parentOriginWorld = part.parent.localToWorld(new Vector3(0, 0, 0))
                const localDelta = part.parent.worldToLocal(parentOriginWorld.add(worldDelta))
                part.position.add(localDelta)
            } else {
                part.position.set(part.position.x + x, part.position.y + y, part.position.z + z)
            }
        }
        if (manipulatorRef.current) {
            manipulatorRef.current.position.set(
                manipulatorRef.current.position.x + x,
                manipulatorRef.current.position.y + y,
                manipulatorRef.current.position.z + z
            )
        }
        movementRef.current.set(
            movementRef.current.x + x,
            movementRef.current.y + y,
            movementRef.current.z + z
        )
    }

    function moveTo(x: number, y: number, z: number) {
        const activeModel = modelRef.current
        for (const part of selectionRef.current.parts) {
            if (activeModel && part.parent && part.parent !== activeModel) {
                activeModel.updateMatrixWorld(true)
                const worldPos = activeModel.localToWorld(new Vector3(x, y, z))
                part.position.copy(part.parent.worldToLocal(worldPos))
            } else {
                part.position.set(x, y, z)
            }
        }
        if (manipulatorRef.current) {
            manipulatorRef.current.position.set(x, y, z)
        }
    }

    function moveByAxis(axis: string, pos: Vector3) {
        const currentParts = selectionRef.current.parts
        const activeManipulator = manipulatorRef.current
        const activeModel = modelRef.current
        if (currentParts.length === 0 || !activeManipulator) {
            return
        }
        switch (axis) {
            case 'x': {
                const start = axisDragStartRef.current
                if (!start) {
                    return
                }
                const targetDelta = Math.round((pos.x - start.x) / GRIDLOCK.x) * GRIDLOCK.x
                const step = targetDelta - movementRef.current.x
                if (step !== 0) {
                    moveBy(step, 0, 0)
                }
                break
            }
            case 'y': {
                const start = axisDragStartRef.current
                if (!start) {
                    return
                }
                const targetDelta = Math.round(-(pos.y - start.y) / GRIDLOCK.y) * GRIDLOCK.y
                const step = targetDelta - movementRef.current.y
                if (step !== 0) {
                    moveBy(0, step, 0)
                }
                break
            }
            case 'z': {
                const start = axisDragStartRef.current
                if (!start) {
                    return
                }
                const targetDelta = Math.round(-(pos.z - start.z) / GRIDLOCK.z) * GRIDLOCK.z
                const step = targetDelta - movementRef.current.z
                if (step !== 0) {
                    moveBy(0, 0, step)
                }
                break
            }
            case 'rotation y': {
                const start = rotationStartRef.current
                if (!start) {
                    return
                }
                const vecA = new Vector3(start.x, -start.y, -start.z)
                const vecB = new Vector3(pos.x, -pos.y, -pos.z)

                vecA.sub(activeManipulator.position)
                vecB.sub(activeManipulator.position)

                let angle = -Math.round(vecA.angleTo(vecB) * 8 / Math.PI) * Math.PI / 8
                if (vecA.cross(vecB).y > 0) {
                    angle *= -1
                }

                if (angle !== rotationAngleRef.current) {
                    const deltaAngle = angle - rotationAngleRef.current
                    const yAxis = new Vector3(0, 1, 0)
                    const qY = new Quaternion().setFromAxisAngle(yAxis, deltaAngle)
                    for (const element of currentParts) {
                        if (!activeModel || !element.parent || element.parent === activeModel) {
                            const rotationVec = element.position.clone().sub(activeManipulator.position)
                            element.position.copy(activeManipulator.position).add(rotationVec.applyAxisAngle(yAxis, deltaAngle))
                            element.quaternion.premultiply(qY)
                        } else {
                            activeModel.updateMatrixWorld(true)
                            const worldCenter = activeModel.localToWorld(activeManipulator.position.clone())
                            const localCenter = element.parent.worldToLocal(worldCenter)
                            const worldY = yAxis.clone().transformDirection(activeModel.matrixWorld)
                            const parentInv = new Matrix4().copy(element.parent.matrixWorld).invert()
                            const localY = worldY.transformDirection(parentInv).normalize()
                            const rotationVec = element.position.clone().sub(localCenter)
                            element.position.copy(localCenter).add(rotationVec.applyAxisAngle(localY, deltaAngle))
                            element.quaternion.premultiply(new Quaternion().setFromAxisAngle(localY, deltaAngle))
                        }
                    }
                    rotationAngleRef.current += deltaAngle
                }
                break
            }
        }
    }

    // Existing part drag & drop
    function onPartDragStart(part: Object3D) {
        if (!contextUser || !manipulatorRef.current || !boxRef.current || !isEditableModelObject(part) || !part.userData?.['id']) {
            partDragActiveRef.current = false
            return
        }

        partDragActiveRef.current = true
        isPartCreateRef.current = false
        isPartInsertedRef.current = true
        setIsDraggingNewPart(false)

        let nextParts = [...selectionRef.current.parts]
        if (nextParts.indexOf(part) === -1) {
            const idsBefore = nextParts.map(item => String(item.userData['id']))
            for (const existing of nextParts) {
                setPartSelectionHighlight(existing, false)
            }
            nextParts = [part]
            setPartSelectionHighlight(part, true)

            const partId = String(part.userData['id'])
            if (idsBefore.length !== 1 || idsBefore[0] !== partId) {
                addOperations([new SelectOperation(shortid(), contextUser.userId, null, Date.now(), [partId], idsBefore)])
            }
        }

        updateSelectionState(part, nextParts)

        const mat = resolveBaseMaterial(part)
        if (mat) {
            setSelectedMaterial(mat)
        }

        updateBox({ part, parts: nextParts }, boxRef.current)
        updateOffsetFromSelection({ part, parts: nextParts })
        movementRef.current.set(0, 0, 0)

        manipulatorRef.current.position.copy(getObjectPositionInModel(modelRef.current, part))
        manipulatorRef.current.visible = true

        updateEditorGrid()
    }

    function onPartDrag(pos: Vector3) {
        if (!partDragActiveRef.current) {
            return
        }
        const current = selectionRef.current
        const referencePart = current.part || current.parts[0]
        if (current.parts.length > 0 && referencePart) {
            const partPos = getObjectPositionInModel(modelRef.current, referencePart)
            const x = Math.round((pos.x - offsetRef.current.x) / GRIDLOCK.x) * GRIDLOCK.x + offsetRef.current.x - partPos.x
            const z = Math.round((-pos.z - offsetRef.current.z) / GRIDLOCK.z) * GRIDLOCK.z + offsetRef.current.z - partPos.z
            moveBy(x, 0, z)
            updateEditorGrid()
            if (boxRef.current) {
                updateBox(selectionRef.current, boxRef.current)
            }
        }
    }

    function onPartDrop(pos: Vector3) {
        if (!partDragActiveRef.current) {
            return
        }
        partDragActiveRef.current = false
        const current = selectionRef.current
        const referencePart = current.part || current.parts[0]
        if (current.parts.length > 0 && referencePart && contextUser) {
            const partPos = getObjectPositionInModel(modelRef.current, referencePart)
            const x = Math.round((pos.x - offsetRef.current.x) / GRIDLOCK.x) * GRIDLOCK.x + offsetRef.current.x - partPos.x
            const z = Math.round((-pos.z - offsetRef.current.z) / GRIDLOCK.z) * GRIDLOCK.z + offsetRef.current.z - partPos.z
            moveBy(x, 0, z)
            updateEditorGrid()
            if (boxRef.current) {
                updateBox(selectionRef.current, boxRef.current)
            }
            if (movementRef.current.length() !== 0) {
                disposeOverlaySync(modelRef.current)
                addOperations([
                    new MoveOperation(
                        shortid(),
                        contextUser.userId,
                        null,
                        Date.now(),
                        selectionRef.current.parts.map(part => String(part.userData['id'])),
                        movementRef.current.clone()
                    )
                ])
            }
        }
    }

    function onPartDragLeave() {
        partDragActiveRef.current = false
        if (isPartCreateRef.current) {
            dragCreateTokenRef.current += 1
            const pending = pendingNewDragRef.current
            pendingNewDragRef.current = null
            if (pending?.part && !isPartInsertedRef.current) {
                disposeObjectResources(pending.part, availableMaterialsRef.current)
            }
            if (isPartInsertedRef.current && modelRef.current) {
                for (const part of selectionRef.current.parts) {
                    (part.parent || modelRef.current).remove(part)
                    disposeObjectResources(part, availableMaterialsRef.current)
                }
            }
            isPartCreateRef.current = false
            isPartInsertedRef.current = false
            setIsDraggingNewPart(false)
            unselect()
            updateEditorGrid()
        }
    }

    // New part drag & drop (Desktop + Touch + Async-safe)
    function beginNewPartCreation(file: string) {
        if (!contextUser) {
            return
        }
        setActivePlacementBlock(undefined)
        const idsBefore = selectionRef.current.parts.map(element => String(element.userData['id']))
        if (idsBefore.length !== 0) {
            addOperations([new SelectOperation(shortid(), contextUser.userId, null, Date.now(), [], idsBefore)])
        }
        unselect()

        const previousPending = pendingNewDragRef.current
        if (previousPending?.part && !isPartInsertedRef.current) {
            disposeObjectResources(previousPending.part, availableMaterialsRef.current)
        }

        const token = ++dragCreateTokenRef.current
        if (partErrorRef.current) {
            partErrorRef.current = false
            setLoadError(undefined)
        }
        isPartCreateRef.current = true
        isPartInsertedRef.current = false
        setIsDraggingNewPart(true)
        pendingNewDragRef.current = {
            token,
            entered: false,
            dropped: false
        }

        const colorCode = getSafeMaterialCode(selectedMaterial)
        parseLDrawModel(file, `1 ${colorCode} 0 0 0 1 0 0 0 1 0 0 0 1 ${file}`, undefined, false).then(parsedGroup => {
            const activePending = pendingNewDragRef.current
            if (dragCreateTokenRef.current !== token || !isPartCreateRef.current || !activePending || activePending.token !== token) {
                disposeObjectResources(parsedGroup, availableMaterialsRef.current)
                return
            }
            const newPart = instantiateWrappedPart(parsedGroup, shortid(), file)
            disposeObjectResources(parsedGroup, availableMaterialsRef.current)
            if (!newPart) {
                isPartCreateRef.current = false
                isPartInsertedRef.current = false
                pendingNewDragRef.current = null
                setIsDraggingNewPart(false)
                partErrorRef.current = true
                setLoadError(`Failed to load part ${file}: Part geometry is empty`)
                return
            }
            activePending.part = newPart

            if (activePending.dropped && activePending.latestPos) {
                positionNewDraggedPart(activePending.latestPos, true)
            } else if (activePending.entered && activePending.latestPos) {
                positionNewDraggedPart(activePending.latestPos, false)
            }
        }).catch(err => {
            if (dragCreateTokenRef.current === token) {
                isPartCreateRef.current = false
                isPartInsertedRef.current = false
                pendingNewDragRef.current = null
                setIsDraggingNewPart(false)
                partErrorRef.current = true
                const message = err instanceof Error ? err.message : String(err)
                setLoadError(`Failed to load part ${file}: ${message}`)
            }
        })
    }

    function onNewPartDragStart(event: React.DragEvent, file: string) {
        if (!contextUser) {
            return
        }
        if (event.dataTransfer) {
            event.dataTransfer.effectAllowed = 'copy'
            event.dataTransfer.setData('text/plain', file)
            if (TRANSPARENT_DRAG_IMAGE && event.dataTransfer.setDragImage) {
                event.dataTransfer.setDragImage(TRANSPARENT_DRAG_IMAGE, 0, 0)
            }
        }
        beginNewPartCreation(file)
    }

    function onNewPartDragEnd() {
        if (isPartCreateRef.current && !pendingNewDragRef.current?.dropped) {
            onPartDragLeave()
        }
    }

    function positionNewDraggedPart(pos: Vector3, finalizeDrop: boolean) {
        const activeModel = modelRef.current
        const pending = pendingNewDragRef.current
        if (!isPartCreateRef.current || !activeModel) {
            return
        }

        if (pending) {
            pending.latestPos = pos.clone()
            if (finalizeDrop) {
                pending.dropped = true
            } else {
                pending.entered = true
            }
        }

        if (!isPartInsertedRef.current) {
            const candidate = pending?.part || selectionRef.current.parts[0]
            if (!candidate) {
                return
            }
            disposeOverlaySync(activeModel)
            setPartSelectionHighlight(candidate, true)
            activeModel.add(candidate)
            updateSelectionState(candidate, [candidate])
            updateOffsetFromSelection({ part: candidate, parts: [candidate] })
            isPartInsertedRef.current = true
            if (manipulatorRef.current) {
                manipulatorRef.current.visible = true
            }
        }

        const current = selectionRef.current
        if (current.parts.length === 0) {
            return
        }

        const x = Math.round((pos.x - offsetRef.current.x) / GRIDLOCK.x) * GRIDLOCK.x + offsetRef.current.x
        const y = -gridHeightRef.current * GRIDLOCK.y - offsetRef.current.y
        const z = Math.round((-pos.z - offsetRef.current.z) / GRIDLOCK.z) * GRIDLOCK.z + offsetRef.current.z

        moveTo(x, y, z)
        activeModel.updateMatrixWorld(true)
        updateEditorGrid(activeModel)
        if (boxRef.current) {
            updateBox(selectionRef.current, boxRef.current)
        }

        if (finalizeDrop && contextUser) {
            disposeOverlaySync(activeModel)
            isPartCreateRef.current = false
            pendingNewDragRef.current = null
            setIsDraggingNewPart(false)
            const ops: AbstractOperation[] = current.parts.map(part =>
                new InsertOperation(
                    shortid(),
                    contextUser.userId,
                    null,
                    Date.now(),
                    [String(part.userData['id'])],
                    [part.name],
                    [getObjectMaterialCode(part)],
                    [new Vector3(x, y, z)],
                    [new Euler(0, 0, 0)]
                )
            )
            addOperations(ops)
            viewRef.current?.focus()
        }
    }

    function onNewPartDragEnter(pos: Vector3) {
        positionNewDraggedPart(pos, false)
    }

    function onNewPartDrag(pos: Vector3) {
        positionNewDraggedPart(pos, false)
    }

    function onNewPartDrop(pos: Vector3) {
        positionNewDraggedPart(pos, true)
    }

    function onTouchPartDragStart(file: string) {
        beginNewPartCreation(file)
    }

    function onTouchPartDragMove(clientX: number, clientY: number) {
        const pos = viewRef.current?.getGridPositionAt(clientX, clientY)
        if (pos) {
            positionNewDraggedPart(pos, false)
        }
    }

    function onTouchPartDragEnd(clientX: number, clientY: number, committed: boolean) {
        const pos = committed ? viewRef.current?.getGridPositionAt(clientX, clientY) : null
        if (pos) {
            positionNewDraggedPart(pos, true)
        } else {
            onPartDragLeave()
        }
    }

    // Tap / Click-to-Place for Mobile & Desktop placement mode
    function onPlacementTap(pos: Vector3): boolean {
        const activeModel = modelRef.current
        if (!activePlacementBlock || !activeModel || !contextUser) {
            return false
        }

        const file = `${activePlacementBlock}.dat`
        const colorCode = getSafeMaterialCode(selectedMaterial)
        if (partErrorRef.current) {
            partErrorRef.current = false
            setLoadError(undefined)
        }

        void parseLDrawModel(file, `1 ${colorCode} 0 0 0 1 0 0 0 1 0 0 0 1 ${file}`, undefined, false).then(parsedGroup => {
            if (modelRef.current !== activeModel) {
                disposeObjectResources(parsedGroup, availableMaterialsRef.current)
                return
            }
            const newPart = instantiateWrappedPart(parsedGroup, shortid(), file)
            disposeObjectResources(parsedGroup, availableMaterialsRef.current)
            if (!newPart) {
                partErrorRef.current = true
                setLoadError(`Failed to place part ${file}: Part geometry is empty`)
                return
            }

            disposeOverlaySync(activeModel)

            const partOffset = new Vector3()
            computePartOffset(newPart, partOffset)

            const x = Math.round((pos.x - partOffset.x) / GRIDLOCK.x) * GRIDLOCK.x + partOffset.x
            const y = -gridHeightRef.current * GRIDLOCK.y - partOffset.y
            const z = Math.round((-pos.z - partOffset.z) / GRIDLOCK.z) * GRIDLOCK.z + partOffset.z

            const previousIds = selectionRef.current.parts.map(item => String(item.userData['id']))
            for (const existing of selectionRef.current.parts) {
                setPartSelectionHighlight(existing, false)
            }

            newPart.position.set(x, y, z)
            setPartSelectionHighlight(newPart, true)
            activeModel.add(newPart)
            activeModel.updateMatrixWorld(true)

            updateSelectionState(newPart, [newPart])
            offsetRef.current.copy(partOffset)

            if (manipulatorRef.current) {
                manipulatorRef.current.position.set(x, y, z)
                manipulatorRef.current.visible = true
            }
            if (boxRef.current) {
                updateBox({ part: newPart, parts: [newPart] }, boxRef.current)
            }
            updateEditorGrid(activeModel)

            const ops: AbstractOperation[] = []
            if (previousIds.length > 0) {
                ops.push(new SelectOperation(shortid(), contextUser.userId, null, Date.now(), [], previousIds))
            }
            ops.push(
                new InsertOperation(
                    shortid(),
                    contextUser.userId,
                    null,
                    Date.now(),
                    [String(newPart.userData['id'])],
                    [newPart.name],
                    [getObjectMaterialCode(newPart)],
                    [new Vector3(x, y, z)],
                    [new Euler(0, 0, 0)]
                )
            )
            addOperations(ops)
        }).catch(err => {
            partErrorRef.current = true
            const message = err instanceof Error ? err.message : String(err)
            setLoadError(`Failed to place part ${file}: ${message}`)
        })

        return true
    }

    // Axis manipulators
    function onAxisDragStart(pos: Vector3) {
        if (selectionRef.current.parts.length > 0) {
            movementRef.current.set(0, 0, 0)
            rotationAngleRef.current = 0
            rotationStartRef.current = pos.clone()
            axisDragStartRef.current = pos.clone()
            isPartCreateRef.current = false
            isPartInsertedRef.current = true
            updateEditorGrid()
            if (boxRef.current) {
                updateBox(selectionRef.current, boxRef.current)
            }
        }
    }

    function onAxisDrag(pos: Vector3, axis: string) {
        if (selectionRef.current.parts.length > 0) {
            moveByAxis(axis, pos)
            updateEditorGrid()
            if (boxRef.current) {
                updateBox(selectionRef.current, boxRef.current)
            }
        }
    }

    function onAxisDrop(pos: Vector3, axis: string) {
        if (selectionRef.current.parts.length > 0 && contextUser) {
            moveByAxis(axis, pos)
            if (axis === 'rotation y') {
                if (rotationAngleRef.current !== 0) {
                    disposeOverlaySync(modelRef.current)
                    addOperations([
                        new RotateOperation(
                            shortid(),
                            contextUser.userId,
                            null,
                            Date.now(),
                            selectionRef.current.parts.map(part => String(part.userData['id'])),
                            selectionRef.current.parts.length === 1 ? String(selectionRef.current.part?.userData['id']) : undefined,
                            rotationAngleRef.current,
                            manipulatorRef.current ? manipulatorRef.current.position.clone() : undefined
                        )
                    ])
                }
            } else if (movementRef.current.length() !== 0) {
                disposeOverlaySync(modelRef.current)
                addOperations([
                    new MoveOperation(
                        shortid(),
                        contextUser.userId,
                        null,
                        Date.now(),
                        selectionRef.current.parts.map(part => String(part.userData['id'])),
                        movementRef.current.clone()
                    )
                ])
            }
            rotationStartRef.current = undefined
            axisDragStartRef.current = undefined
            rotationAngleRef.current = 0
            updateEditorGrid()
            if (boxRef.current) {
                updateBox(selectionRef.current, boxRef.current)
            }
        }
    }

    // Mouse / Selection
    function onMouseOver(part: Object3D) {
        if (part === arrowX || part === arrowY || part === arrowZ || part === arrowRotY) {
            part.traverse(object => {
                if (object instanceof Mesh && object.material instanceof MeshStandardMaterial) {
                    object.material.color.set(COLOR_S)
                } else if (object instanceof Mesh && 'color' in object.material) {
                    (object.material as MeshStandardMaterial).color.set(COLOR_S)
                }
            })
        }
    }

    function onMouseOut(part: Object3D) {
        if (part === arrowX || part === arrowY || part === arrowZ || part === arrowRotY) {
            part.traverse(object => {
                if (object instanceof Mesh && 'color' in object.material) {
                    const targetColor = part === arrowX
                        ? COLOR_X
                        : part === arrowZ
                            ? COLOR_Z
                            : COLOR_Y
                    ;(object.material as MeshStandardMaterial).color.set(targetColor)
                }
            })
        }
    }

    function applyClickSelection(part: Object3D | null, isCtrlPressed: boolean) {
        if (!contextUser) {
            return
        }
        if (part != null && (!isEditableModelObject(part) || !part.userData?.['id'])) {
            return
        }

        const activeModel = modelRef.current
        const idsBefore = selectionRef.current.parts.map(item => String(item.userData['id']))
        const nextParts = isCtrlPressed ? [...selectionRef.current.parts] : []

        if (!isCtrlPressed) {
            for (const existing of selectionRef.current.parts) {
                setPartSelectionHighlight(existing, false)
            }
            if (manipulatorRef.current) {
                manipulatorRef.current.visible = false
            }
        }

        if (part != null && isEditableModelObject(part) && part.userData?.['id']) {
            const existingIndex = nextParts.indexOf(part)
            if (existingIndex === -1) {
                nextParts.push(part)
                setPartSelectionHighlight(part, true)

                const mat = resolveBaseMaterial(part)
                if (mat) {
                    setSelectedMaterial(mat)
                }
            } else {
                nextParts.splice(existingIndex, 1)
                setPartSelectionHighlight(part, false)
            }
        }

        if (activeModel) {
            activeModel.updateMatrixWorld(true)
        }

        const nextPart = nextParts.length === 1 ? nextParts[0] : undefined
        if (manipulatorRef.current) {
            const manipPos = getManipulatorPositionForParts(activeModel, nextParts)
            if (manipPos) {
                manipulatorRef.current.position.copy(manipPos)
                manipulatorRef.current.visible = true
            } else {
                manipulatorRef.current.visible = false
            }
        }

        updateSelectionState(nextPart, nextParts)
        updateOffsetFromSelection({ part: nextPart, parts: nextParts })
        if (boxRef.current) {
            updateBox({ part: nextPart, parts: nextParts }, boxRef.current)
        }

        const idsAfter = nextParts.map(item => String(item.userData['id']))
        const selectionChanged =
            (part != null || !isCtrlPressed) &&
            (idsBefore.length > 0 || idsAfter.length > 0) &&
            (idsBefore.length !== idsAfter.length || idsAfter.some((id, idx) => id !== idsBefore[idx]))

        if (selectionChanged) {
            addOperations([new SelectOperation(shortid(), contextUser.userId, null, Date.now(), idsAfter, idsBefore)])
        }
    }

    function onClick(part: Object3D, _intersections: Intersection<Object3D<Event>>[], isCtrlPressed: boolean) {
        applyClickSelection(part, isCtrlPressed)
    }

    function onSelectGraphObject(graphNode: Object3D) {
        const activeModel = modelRef.current
        if (!activeModel) {
            return
        }
        const targetId = graphNode.userData?.['id']
        if (!targetId) {
            return
        }
        const realPart = findEditableObjectById(activeModel, String(targetId))
        if (realPart) {
            applyClickSelection(realPart, false)
        }
    }

    // Color change
    function onColorChanged(material: Material, event: React.MouseEvent) {
        event.stopPropagation()
        setSelectedMaterial(material)

        const currentParts = selectionRef.current.parts
        if (currentParts.length === 0 || !contextUser) {
            return
        }

        if (!(material instanceof MeshStandardMaterial)) {
            throw new Error('Material type not supported')
        }

        markSharedLDrawMaterial(material)
        const edgeMaterial = material.userData?.['edgeMaterial'] as Material | undefined
        if (edgeMaterial) {
            markSharedLDrawMaterial(edgeMaterial)
        }
        const condMaterial = (
            edgeMaterial?.userData?.['conditionalEdgeMaterial'] ??
            material.userData?.['conditionalEdgeMaterial']
        ) as Material | undefined
        if (condMaterial) {
            markSharedLDrawMaterial(condMaterial)
        }

        const oldMaterial: string[] = []
        const ids: string[] = []

        for (const part of currentParts) {
            oldMaterial.push(getObjectMaterialCode(part))
            ids.push(String(part.userData['id']))
            traversePartNodes(part, object => {
                if (object.userData && 'originalMaterial' in object.userData) {
                    delete object.userData['originalMaterial']
                }
                if (object instanceof Mesh) {
                    const prevMat = object.material
                    const ghostBase = getGhostBaseMaterial(object)
                    if (!hasStandardMaterial(prevMat) && !hasStandardMaterial(getOriginalMaterial(object)) && !hasStandardMaterial(ghostBase)) {
                        return
                    }
                    const inGhostMode = isGhostMaterial(prevMat) || Boolean(ghostBase)
                    if (!inGhostMode) {
                        applyStandardMaterial(object, material, 0.1)
                        return
                    }

                    const protectedMats = collectMaterialsIntoSet(getOriginalMaterial(object))
                    collectMaterialsIntoSet(ghostBase, protectedMats)
                    protectedMats.add(material)

                    const createGhostMeshClone = (): MeshStandardMaterial => {
                        const cloned = material.clone()
                        cloned.emissive.setScalar(0.1)
                        cloned.transparent = true
                        cloned.opacity = 0.1
                        cloned.depthWrite = false
                        cloned.needsUpdate = true
                        return cloned
                    }

                    const arrayLen = Array.isArray(prevMat)
                        ? prevMat.length
                        : (Array.isArray(ghostBase) ? ghostBase.length : 0)
                    const nextMat: Material | Material[] = arrayLen > 0
                        ? Array.from({ length: arrayLen }, createGhostMeshClone)
                        : createGhostMeshClone()

                    disposeTransientMaterialSlots(prevMat, protectedMats)
                    setOriginalMaterial(object, material)
                    object.material = nextMat
                } else if (object instanceof LineSegments) {
                    const prevMat = object.material
                    const ghostBase = getGhostBaseMaterial(object)
                    const isCond = isConditionalLineSegments(object)
                    if (!isCond && !(prevMat instanceof LineBasicMaterial) && !Array.isArray(prevMat)) {
                        return
                    }
                    const inGhostMode = isGhostMaterial(prevMat) || Boolean(ghostBase)
                    if (!inGhostMode) {
                        applyEdgeMaterial(object, edgeMaterial)
                        return
                    }

                    const targetEdgeBase = isCond ? condMaterial : edgeMaterial
                    if (!targetEdgeBase) {
                        return
                    }
                    const protectedMats = collectMaterialsIntoSet(getOriginalMaterial(object))
                    collectMaterialsIntoSet(ghostBase, protectedMats)
                    protectedMats.add(targetEdgeBase)

                    const createGhostLineClone = (): Material => {
                        const cloned = targetEdgeBase.clone()
                        cloned.transparent = true
                        cloned.opacity = 0.38
                        cloned.depthWrite = false
                        if (isConditionalLineMaterial(cloned)) {
                            const uniforms = (cloned as unknown as { uniforms?: Record<string, { value?: unknown }> }).uniforms
                            if (uniforms?.['opacity']) {
                                uniforms['opacity'].value = 0.38
                            }
                        }
                        cloned.needsUpdate = true
                        return cloned
                    }

                    const arrayLen = Array.isArray(prevMat)
                        ? prevMat.length
                        : (Array.isArray(ghostBase) ? ghostBase.length : 0)
                    const nextMat: Material | Material[] = arrayLen > 0
                        ? Array.from({ length: arrayLen }, createGhostLineClone)
                        : createGhostLineClone()

                    disposeTransientMaterialSlots(prevMat, protectedMats)
                    setOriginalMaterial(object, targetEdgeBase)
                    object.material = nextMat
                }
            })
        }

        const nextCode = getSafeMaterialCode(material)
        if (!oldMaterial.every(colorCode => colorCode === nextCode)) {
            addOperations([new ColorOperation(shortid(), contextUser.userId, null, Date.now(), ids, oldMaterial, nextCode)])
        }
    }

    // Copy, Paste, Delete, JumpGrid
    function copySelection() {
        const currentParts = selectionRef.current.parts
        if (currentParts.length === 0) {
            return
        }
        const activeModel = modelRef.current
        if (activeModel) {
            activeModel.updateMatrixWorld(true)
        }
        const modelInv = activeModel ? new Matrix4().copy(activeModel.matrixWorld).invert() : null
        for (const prevCopied of copiedPartsRef.current) {
            disposeObjectResources(prevCopied, availableMaterialsRef.current)
        }

        const clones: Object3D[] = []
        for (const obj of currentParts) {
            const modelPosition = new Vector3()
            const modelQuaternion = new Quaternion()
            const modelScale = new Vector3(1, 1, 1)
            if (activeModel && modelInv) {
                obj.updateMatrixWorld(true)
                const relMatrix = new Matrix4().multiplyMatrices(modelInv, obj.matrixWorld)
                relMatrix.decompose(modelPosition, modelQuaternion, modelScale)
            } else {
                modelPosition.copy(obj.position)
                modelQuaternion.copy(obj.quaternion)
                modelScale.copy(obj.scale)
            }

            const parentId = activeModel && obj.parent && obj.parent !== activeModel && typeof obj.parent.userData?.['id'] === 'string'
                ? String(obj.parent.userData['id'])
                : undefined

            const clone = cloneCleanEditableObject(obj, true)
            COPIED_PART_META.set(clone, {
                parentId,
                modelPosition,
                modelQuaternion,
                modelScale
            })
            clones.push(clone)
        }
        copiedPartsRef.current = clones
    }

    function pasteSelection() {
        const activeModel = modelRef.current
        const copied = copiedPartsRef.current
        if (!activeModel || copied.length === 0 || !contextUser) {
            return
        }

        disposeOverlaySync(activeModel)

        const selectedBefore = selectionRef.current.parts.map(part => String(part.userData['id']))
        unselect()
        const unselectOp = new SelectOperation(shortid(), contextUser.userId, null, Date.now(), [], selectedBefore)

        const ids: string[] = []
        const partNames: string[] = []
        const colors: string[] = []
        const positions: Vector3[] = []
        const rotations: Euler[] = []
        const parentIds: (string | undefined)[] = []
        const pastedParts: Object3D[] = []

        activeModel.updateMatrixWorld(true)

        for (const obj of copied) {
            const meta = COPIED_PART_META.get(obj)
            const pasted = cloneCleanEditableObject(obj, true)
            const resolvedParent = meta?.parentId ? findEditableObjectById(activeModel, meta.parentId) : undefined
            if (resolvedParent instanceof Group) {
                resolvedParent.add(pasted)
                parentIds.push(meta?.parentId)
            } else {
                if (meta) {
                    pasted.position.copy(meta.modelPosition)
                    pasted.quaternion.copy(meta.modelQuaternion)
                    pasted.scale.copy(meta.modelScale)
                }
                activeModel.add(pasted)
                parentIds.push(undefined)
            }
            setPartSelectionHighlight(pasted, true)
            pastedParts.push(pasted)

            ids.push(String(pasted.userData['id']))
            partNames.push(pasted.name)
            colors.push(getObjectMaterialCode(pasted))
            positions.push(pasted.position.clone())
            rotations.push(pasted.rotation.clone())
        }

        activeModel.updateMatrixWorld(true)

        const primary = pastedParts[pastedParts.length - 1]
        updateSelectionState(primary, pastedParts)
        updateOffsetFromSelection({ part: primary, parts: pastedParts })

        const mat = primary ? resolveBaseMaterial(primary) : undefined
        if (mat) {
            setSelectedMaterial(mat)
        }

        if (manipulatorRef.current) {
            const manipPos = getManipulatorPositionForParts(activeModel, pastedParts)
            if (manipPos) {
                manipulatorRef.current.position.copy(manipPos)
                manipulatorRef.current.visible = true
            } else {
                manipulatorRef.current.visible = false
            }
        }
        if (boxRef.current) {
            updateBox({ part: primary, parts: pastedParts }, boxRef.current)
        }
        updateEditorGrid(activeModel)

        const hasParentIds = parentIds.some(id => id !== undefined)
        addOperations([
            unselectOp,
            new InsertOperation(
                shortid(),
                contextUser.userId,
                null,
                Date.now(),
                ids,
                partNames,
                colors,
                positions,
                rotations,
                hasParentIds ? parentIds : undefined
            )
        ])
    }

    function duplicateSelection() {
        copySelection()
        pasteSelection()
    }

    function deleteParts() {
        const activeModel = modelRef.current
        const currentParts = selectionRef.current.parts
        if (!activeModel || currentParts.length === 0 || !contextUser) {
            return
        }

        disposeOverlaySync(activeModel)

        const ids: string[] = []
        const partNames: string[] = []
        const colors: string[] = []
        const positions: Vector3[] = []
        const rotations: Euler[] = []
        const snapshots = []
        const parentIds: (string | undefined)[] = []

        for (const part of currentParts) {
            const color = getObjectMaterialCode(part)
            const snapshot = captureDeletedPartSnapshot(part, activeModel, color)
            ;(part.parent || activeModel).remove(part)
            ids.push(String(part.userData['id']))
            partNames.push(part.name)
            colors.push(color)
            positions.push(part.position.clone())
            rotations.push(part.rotation.clone())
            snapshots.push(snapshot)
            parentIds.push(snapshot.parentId)
            disposeObjectResources(part, availableMaterialsRef.current)
        }

        updateSelectionState(undefined, [])
        offsetRef.current.set(0, 0, 0)
        if (manipulatorRef.current) {
            manipulatorRef.current.visible = false
        }
        updateEditorGrid(activeModel)
        if (boxRef.current) {
            updateBox({ part: undefined, parts: [] }, boxRef.current)
        }

        const hasParentIds = parentIds.some(id => id !== undefined)
        addOperations([
            new DeleteOperation(
                shortid(),
                contextUser.userId,
                null,
                Date.now(),
                ids,
                partNames,
                colors,
                positions,
                rotations,
                snapshots,
                hasParentIds ? parentIds : undefined
            )
        ])
    }

    function jumpGrid(up: boolean) {
        const activeModel = modelRef.current
        if (!activeModel) {
            return
        }
        const partList = selectionRef.current.parts.length > 0
            ? selectionRef.current.parts
            : getEditableChildren(activeModel)

        if (partList.length === 0) {
            setGridHeight(0)
            return
        }

        let usedPart: Object3D = partList[0]
        let height = usedPart.position.y

        for (const part of partList) {
            if (up && part.position.y < height) {
                height = part.position.y
                usedPart = part
            } else if (!up && part.position.y > height) {
                height = part.position.y
                usedPart = part
            }
        }

        const bbox = new Box3().setFromObject(usedPart)
        const dimensions = new Vector3()
        bbox.getSize(dimensions)
        setGridHeight(-height / GRIDLOCK.y - (dimensions.y - 4) / GRIDLOCK.y)
    }

    const handleUndo = React.useCallback(() => {
        const startIdx = Math.min(operationIndex, operations.length - 1)
        for (let i = startIdx; i >= 0; i--) {
            const op = operations[i]
            if (op.type === 'select') {
                continue
            }
            if (op.type !== 'color change') {
                disposeOverlaySync()
            }
            break
        }
        return undo()
    }, [disposeOverlaySync, operationIndex, operations, undo])

    const handleRedo = React.useCallback(() => {
        for (let i = operationIndex + 1; i < operations.length; i++) {
            const op = operations[i]
            if (op.type === 'select') {
                continue
            }
            if (op.type !== 'color change') {
                disposeOverlaySync()
            }
            break
        }
        return redo()
    }, [disposeOverlaySync, operationIndex, operations, redo])

    const handleJumpToOperation = React.useCallback((targetIndex: number) => {
        if (operations.length > 0) {
            const clampedTarget = Math.max(-1, Math.min(targetIndex, operations.length - 1))
            if (operationIndex > clampedTarget) {
                for (let i = operationIndex; i > clampedTarget; i--) {
                    const op = operations[i]
                    if (op.type !== 'select' && op.type !== 'color change') {
                        disposeOverlaySync()
                        break
                    }
                }
            } else if (operationIndex < clampedTarget) {
                for (let i = operationIndex + 1; i <= clampedTarget; i++) {
                    const op = operations[i]
                    if (op.type !== 'select' && op.type !== 'color change') {
                        disposeOverlaySync()
                        break
                    }
                }
            }
        }
        return jumpToOperation(targetIndex)
    }, [disposeOverlaySync, jumpToOperation, operationIndex, operations])

    // Keyboard shortcuts
    function onKeyDown(event: React.KeyboardEvent) {
        const target = event.target as HTMLElement | null
        if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
            return
        }

        if (event.key === 'Delete' || event.key === 'Backspace') {
            if (selectionRef.current.parts.length > 0) {
                event.preventDefault()
                deleteParts()
            }
        } else if (event.ctrlKey && event.key.toLowerCase() === 'c') {
            if (selectionRef.current.parts.length > 0) {
                event.preventDefault()
                copySelection()
            }
        } else if (event.ctrlKey && event.key.toLowerCase() === 'v') {
            if (copiedPartsRef.current.length > 0) {
                event.preventDefault()
                pasteSelection()
            }
        } else if (event.ctrlKey && !event.shiftKey && event.key.toLowerCase() === 'z') {
            event.preventDefault()
            void handleUndo()
        } else if ((event.ctrlKey && event.key.toLowerCase() === 'y') || (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 'z')) {
            event.preventDefault()
            void handleRedo()
        } else if (event.key === 'Escape') {
            if (activePlacementBlock) {
                setActivePlacementBlock(undefined)
            } else if (selectionRef.current.parts.length > 0) {
                unselect()
            }
        }
    }

    const applyDocument = React.useCallback(async (
        doc: CustomLDrawDocument,
        options?: { resetCamera?: boolean; markModified?: boolean }
    ) => {
        const activeModel = modelRef.current
        if (!activeModel) {
            return
        }
        unselect()
        const materials = availableMaterialsRef.current || []
        const group = await parseCustomLDrawModel(LDRAW_LOADER, loadMaterials(), JSON.stringify(doc))
        if (modelRef.current !== activeModel) {
            disposeReplayGroup(group, materials)
            return
        }
        disposeOverlaySync(activeModel)
        unselect()
        for (const child of activeModel.children.filter(isEditableModelObject)) {
            activeModel.remove(child)
            disposeReplayGroup(child, materials)
        }
        for (const child of [...group.children]) {
            activeModel.add(child)
        }
        disposeReplayGroup(group, materials)
        activeModel.updateMatrixWorld(true)
        updateEditorGrid(activeModel)
        if (options?.resetCamera) {
            viewRef.current?.resetCamera()
        }
        if (options?.markModified !== false) {
            initializeOperations([], -1, activeModel)
            setExternalEditCount(prev => prev + 1)
        }
        bumpRevision()
    }, [bumpRevision, disposeOverlaySync, initializeOperations, unselect, updateEditorGrid])

    const mutateModel = React.useCallback((mutator: (activeModel: Group) => boolean | void) => {
        const activeModel = modelRef.current
        if (!activeModel) {
            return
        }
        disposeOverlaySync(activeModel)
        const changed = mutator(activeModel)
        activeModel.updateMatrixWorld(true)
        updateEditorGrid(activeModel)
        if (changed !== false) {
            initializeOperations([], -1, activeModel)
            setExternalEditCount(prev => prev + 1)
        }
        bumpRevision()
    }, [bumpRevision, disposeOverlaySync, initializeOperations, updateEditorGrid])

    const openInspectorTab = React.useCallback((tabId: string) => {
        if (isCompactLayout) {
            setSheetTab(tabId)
            setSheetStage(prev => (prev === 'peek' ? 'half' : prev))
        } else {
            setHistoryTab(tabId)
            setIsHistoryOpen(true)
        }
    }, [isCompactLayout])

    const closeInspector = React.useCallback(() => {
        if (isCompactLayout) {
            setSheetStage('peek')
        } else {
            setIsHistoryOpen(false)
        }
    }, [isCompactLayout])

    const toggleInspectorTab = React.useCallback((tabId: string) => {
        if (isCompactLayout) {
            if (sheetStage !== 'peek' && sheetTab === tabId) {
                setSheetStage('peek')
            } else {
                setSheetTab(tabId)
                if (sheetStage === 'peek') {
                    setSheetStage('half')
                }
            }
        } else {
            if (isHistoryOpen && historyTab === tabId) {
                setIsHistoryOpen(false)
            } else {
                setHistoryTab(tabId)
                setIsHistoryOpen(true)
            }
        }
    }, [historyTab, isCompactLayout, isHistoryOpen, sheetStage, sheetTab])

    const selectPartByIdRef = React.useRef<(partId: string) => void>(() => undefined)
    selectPartByIdRef.current = (partId: string) => {
        const activeModel = modelRef.current
        if (!activeModel) {
            return
        }
        const stripped = partId.split('#')[0]
        const leafCandidate = stripped.includes('/') ? stripped.split('/').pop() || stripped : stripped
        const found = findEditableObjectById(activeModel, partId)
            || findEditableObjectById(activeModel, stripped)
            || findEditableObjectById(activeModel, leafCandidate)
        if (found) {
            applyClickSelection(found, false)
        }
    }

    const selectPartById = React.useCallback((partId: string) => {
        selectPartByIdRef.current(partId)
    }, [])

    const resetEditorCamera = React.useCallback(() => {
        viewRef.current?.resetCamera()
    }, [])

    const modelSigStateRef = React.useRef<{
        model: Group | undefined
        sig: string
        effectiveIdx: number
        effectiveOpId: string | undefined
        extEdits: number
        modelRevision: number
    }>({
        model: undefined,
        sig: '',
        effectiveIdx: -1,
        effectiveOpId: undefined,
        extEdits: 0,
        modelRevision: 0
    })

    const modelRevision = React.useMemo(() => {
        void revision
        const sig = computeEditableModelSignature(model)
        const effectiveOpId = effectiveOperationIndex >= 0 ? operations[effectiveOperationIndex]?.operationId : undefined
        const prev = modelSigStateRef.current
        if (
            prev.model !== model
            || prev.sig !== sig
            || prev.effectiveIdx !== effectiveOperationIndex
            || prev.effectiveOpId !== effectiveOpId
            || prev.extEdits !== externalEditCount
        ) {
            const nextRev = prev.modelRevision + 1
            modelSigStateRef.current = {
                model,
                sig,
                effectiveIdx: effectiveOperationIndex,
                effectiveOpId,
                extEdits: externalEditCount,
                modelRevision: nextRev
            }
            return nextRev
        }
        return prev.modelRevision
    }, [effectiveOperationIndex, externalEditCount, model, operations, revision])

    React.useEffect(() => {
        onModelStateChange?.({ model, revision, modelRevision })
    }, [model, modelRevision, onModelStateChange, revision])

    const isInspectorOpen = isCompactLayout ? sheetStage !== 'peek' && sheetTab !== 'parts' : isHistoryOpen
    const activeInspectorTab = isInspectorOpen ? (isCompactLayout ? sheetTab : historyTab) : null

    const slotBridge = React.useMemo<EditorSlotBridge>(() => ({
        productId,
        versionId,
        model,
        revision,
        modelRevision,
        selection,
        availableMaterials,
        selectedMaterial,
        activeInspectorTab,
        isInspectorOpen,
        isCompactLayout,
        isReadOnly,
        applyDocument,
        mutateModel,
        clearSelection: unselect,
        selectPartById,
        openInspectorTab,
        toggleInspectorTab,
        closeInspector,
        resetCamera: resetEditorCamera
    }), [
        productId,
        versionId,
        model,
        revision,
        modelRevision,
        selection,
        availableMaterials,
        selectedMaterial,
        activeInspectorTab,
        isInspectorOpen,
        isCompactLayout,
        isReadOnly,
        applyDocument,
        mutateModel,
        unselect,
        selectPartById,
        openInspectorTab,
        toggleInspectorTab,
        closeInspector,
        resetEditorCamera
    ])

    const slotBundle = slotProvider ? slotProvider(slotBridge) : undefined
    slotBundleRef.current = slotBundle
    const resolvedHistoryTabs = React.useMemo(
        () => [...extraHistoryTabs, ...(slotBundle?.extraHistoryTabs || [])],
        [extraHistoryTabs, slotBundle?.extraHistoryTabs]
    )
    const resolvedToolbarActions = slotBundle?.extraToolbarActions ?? extraToolbarActions
    const resolvedSelectionActions = slotBundle?.extraSelectionActions ?? extraSelectionActions

    // Save handler using computeNextSemVer + immutable delta payload
    const nextSemVer = React.useMemo(
        () => computeNextSemVer(versions, version, bump),
        [versions, version, bump]
    )

    async function handleConfirmSave() {
        const activeModel = modelRef.current
        if (!activeModel) {
            return
        }
        setIsSaving(true)
        setSaveError(undefined)
        try {
            slotBundleRef.current?.onPrepareSave?.()
            disposeOverlaySync(activeModel)
            unselect()

            const baseVersionIds = versionId !== 'new' ? [versionId] : []
            const { major, minor, patch } = computeNextSemVer(versions, version, bump)
            const versionTag = `${major}.${minor}.${patch}`
            const data = { baseVersionIds, major, minor, patch, description }

            const ldrawModel = serializeCustomLDrawGroup(activeModel)
            const ldrawDelta = buildDeltaPayload(versionTag)

            const modelBlob = new Blob([JSON.stringify(ldrawModel)], { type: 'application/x-ldraw-model' })
            const deltaBlob = new Blob([JSON.stringify(ldrawDelta)], { type: 'application/x-ldraw-delta' })
            const imageBlob = await renderCleanPreviewBlob(activeModel)

            const newVers = await VersionClient.addVersion(productId, data, {
                model: modelBlob,
                delta: deltaBlob,
                image: imageBlob
            })
            setContextVersion(newVers)
            await goBack()
        } catch (err) {
            setSaveError(err instanceof Error ? err.message : 'Failed to save version')
            setIsSaving(false)
        }
    }

    // Memoized ModelGraph proxy tree + selected paths
    const graphModel = React.useMemo(() => buildGraphProxyTree(model), [model, revision])

    const selectedGraphPaths = React.useMemo(() => {
        if (!graphModel || selection.parts.length === 0) {
            return []
        }
        const selectedIds = new Set(selection.parts.map(part => String(part.userData['id'])))
        const paths: string[] = []
        const visit = (nodes: Object3D[], prefix: string) => {
            nodes.forEach((node, idx) => {
                const nodePath = `${prefix}-${idx}`
                if (node.userData['id'] && selectedIds.has(String(node.userData['id']))) {
                    paths.push(nodePath)
                }
                if (node.children.length > 0) {
                    visit(node.children, nodePath)
                }
            })
        }
        visit(graphModel.children, '0')
        return paths
    }, [graphModel, selection])

    // Drawer / Sheet toggles
    function handleTogglePalette() {
        if (isCompactLayout) {
            if (sheetStage !== 'peek' && sheetTab === 'parts') {
                setSheetStage('peek')
            } else {
                setSheetTab('parts')
                if (sheetStage === 'peek') {
                    setSheetStage('half')
                }
            }
        } else {
            setIsPaletteOpen(prev => !prev)
        }
    }

    function handleToggleHistory() {
        if (isCompactLayout) {
            if (sheetStage !== 'peek' && (sheetTab === 'history' || sheetTab === 'tree')) {
                setSheetStage('peek')
            } else {
                setSheetTab('history')
                if (sheetStage === 'peek') {
                    setSheetStage('half')
                }
            }
        } else {
            setIsHistoryOpen(prev => !prev)
        }
    }

    function handleTogglePlacement(block: string) {
        if (isReadOnly) {
            return
        }
        setActivePlacementBlock(prev => (prev === block ? undefined : block))
        if (isCompactLayout && sheetStage === 'expanded') {
            setSheetStage('half')
        }
    }

    function cycleSheetStage() {
        setSheetStage(prev => (prev === 'peek' ? 'half' : prev === 'half' ? 'expanded' : 'peek'))
    }

    function handleSheetHandlePointerDown(event: React.PointerEvent) {
        sheetDragStartYRef.current = event.clientY
        sheetMovedRef.current = false
        event.currentTarget.setPointerCapture?.(event.pointerId)
    }

    function handleSheetHandlePointerMove(event: React.PointerEvent) {
        if (sheetDragStartYRef.current === null) {
            return
        }
        if (Math.abs(event.clientY - sheetDragStartYRef.current) > 8) {
            sheetMovedRef.current = true
        }
    }

    function handleSheetHandlePointerUp(event: React.PointerEvent) {
        if (sheetDragStartYRef.current === null) {
            return
        }
        const dy = event.clientY - sheetDragStartYRef.current
        sheetDragStartYRef.current = null
        if (dy < -32) {
            setSheetStage(prev => (prev === 'peek' ? 'half' : 'expanded'))
        } else if (dy > 32) {
            setSheetStage(prev => (prev === 'expanded' ? 'half' : 'peek'))
        } else if (!sheetMovedRef.current) {
            cycleSheetStage()
        }
    }

    function handleSheetTabClick(tabId: CompactSheetTab) {
        if (sheetTab === tabId) {
            if (sheetStage === 'peek') {
                setSheetStage('half')
            } else {
                setSheetStage('peek')
            }
        } else {
            setSheetTab(tabId)
            if (sheetStage === 'peek') {
                setSheetStage('half')
            }
        }
    }

    const isAllowedModel = versionId === 'new' || (version && (version.modelType === 'ldr' || version.modelType === 'mpd' || version.modelType === 'ldraw-model'))
    if (!isAllowedModel) {
        return <LoadingView/>
    }

    const visibleOpsCount = operations.filter(op => op.type !== 'select').length
    const totalPendingCount = pendingOperationsCount + externalEditCount
    const baseVersionLabel = version ? `${version.major}.${version.minor}.${version.patch}` : undefined
    const selectedLabel = selection.part?.name ? selection.part.name.replace(/\.dat$/i, '') : undefined

    const activePaletteState = isCompactLayout ? sheetStage !== 'peek' && sheetTab === 'parts' : isPaletteOpen
    const activeHistoryState = isCompactLayout
        ? sheetStage !== 'peek' && (sheetTab === 'history' || sheetTab === 'tree')
        : isHistoryOpen && (historyTab === 'history' || historyTab === 'tree')

    return (
        <main className='view product-version-editor' onKeyDown={onKeyDown}>
            <div className={`editor-workbench ${isCompactLayout ? `compact sheet-${sheetStage}` : 'desktop'}`}>
                <EditorToolbar
                    canUndo={canUndo}
                    canRedo={canRedo}
                    canSave={!isReadOnly}
                    gridHeight={gridHeight}
                    pendingCount={totalPendingCount}
                    activePlacementBlock={activePlacementBlock}
                    isPaletteOpen={activePaletteState}
                    isHistoryOpen={activeHistoryState}
                    onSave={() => {
                        setSaveError(undefined)
                        setSaveOpen(true)
                    }}
                    onAbort={() => {
                        void goBack()
                    }}
                    onUndo={() => {
                        void handleUndo()
                    }}
                    onRedo={() => {
                        void handleRedo()
                    }}
                    onGridStepUp={() => setGridHeight(prev => prev + 1)}
                    onGridStepDown={() => setGridHeight(prev => prev - 1)}
                    onJumpGridUp={() => jumpGrid(true)}
                    onJumpGridDown={() => jumpGrid(false)}
                    onResetCamera={() => viewRef.current?.resetCamera()}
                    onTogglePalette={handleTogglePalette}
                    onToggleHistory={handleToggleHistory}
                    onCancelPlacement={() => setActivePlacementBlock(undefined)}
                    extraActions={resolvedToolbarActions}
                />

                <div className='editor-stage-area'>
                    {isReadOnly && (
                        <div className='editor-auth-banner' role='status'>
                            {!contextUser ? (
                                <>
                                    <span>Read-only preview — Sign in to edit parts, colors, and save changes.</span>
                                    <NavLink
                                        to='/auth/email'
                                        className='button fill green editor-auth-cta'
                                        onClick={() => sessionStorage.setItem('authReturnTo', `${location.pathname}${location.search}`)}
                                    >
                                        Sign in to edit
                                    </NavLink>
                                </>
                            ) : (
                                <span>Read-only preview — Manager or engineer membership is required to edit this product.</span>
                            )}
                        </div>
                    )}
                    <div className='model editor-stage'>
                        {model && (
                            <ModelView3D
                                ref={viewRef}
                                model={model}
                                update={cameraResetKey}
                                highlighted={slotBundle?.highlightedPaths}
                                marked={slotBundle?.markedPaths}
                                placementActive={Boolean(activePlacementBlock)}
                                onPlacementTap={onPlacementTap}
                                onMouseOver={onMouseOver}
                                onMouseOut={onMouseOut}
                                onClick={onClick}
                                onKeyDown={onKeyDown}
                                onPartDragStart={onPartDragStart}
                                onPartDrag={onPartDrag}
                                onPartDrop={onPartDrop}
                                onPartDropLeave={onPartDragLeave}
                                onAxisDragStart={onAxisDragStart}
                                onAxisDrag={onAxisDrag}
                                onAxisDrop={onAxisDrop}
                                onNewPartDrop={onNewPartDrop}
                                onNewPartDrag={onNewPartDrag}
                                onNewPartDragEnter={onNewPartDragEnter}
                                onNewPartDragLeave={onPartDragLeave}
                            />
                        )}

                        {loaded !== undefined && total !== undefined && loaded !== total && (
                            <div className='progress'>
                                <div className='bar' style={{ width: `${Math.floor((loaded / Math.max(total, 1)) * 100)}%` }}/>
                                <div className='text'>{loaded} / {total}</div>
                            </div>
                        )}

                        {loadError && (
                            <div className='editor-load-error' role='alert'>
                                <ConflictIcon/>
                                <span>{loadError}</span>
                                <button
                                    type='button'
                                    className='editor-load-error-dismiss'
                                    aria-label='Dismiss error'
                                    onClick={() => {
                                        partErrorRef.current = false
                                        setLoadError(undefined)
                                    }}
                                >
                                    <CloseIcon/>
                                </button>
                            </div>
                        )}

                        {!isDraggingNewPart && (
                            <ContextualSelectionBar
                                selectedCount={selection.parts.length}
                                selectedPartLabel={selectedLabel}
                                availableMaterials={availableMaterials}
                                selectedMaterial={selectedMaterial}
                                onSelectColor={onColorChanged}
                                onDuplicate={duplicateSelection}
                                onDelete={deleteParts}
                                onClearSelection={unselect}
                                extraActions={resolvedSelectionActions}
                            />
                        )}

                        {!isCompactLayout && (
                            <>
                                <HistoryTreeDrawer
                                    isOpen={isHistoryOpen}
                                    activeTab={historyTab}
                                    onTabChange={setHistoryTab}
                                    onClose={() => setIsHistoryOpen(false)}
                                    operations={operations}
                                    effectiveOperationIndex={effectiveOperationIndex}
                                    thumbnails={thumbnails}
                                    thumbnailsGenerating={thumbnailsGenerating}
                                    versions={versions}
                                    versionColors={versionColors}
                                    onSelectOperation={index => {
                                        void handleJumpToOperation(index)
                                    }}
                                    graphModel={graphModel}
                                    selectedGraphPaths={selectedGraphPaths}
                                    onSelectGraphObject={onSelectGraphObject}
                                    extraTabs={resolvedHistoryTabs}
                                />

                                <PartPaletteDrawer
                                    isOpen={isPaletteOpen}
                                    readOnly={isReadOnly}
                                    selectedPartName={selection.part?.name}
                                    activePlacementBlock={activePlacementBlock}
                                    availableMaterials={availableMaterials}
                                    selectedMaterial={selectedMaterial}
                                    onSelectColor={onColorChanged}
                                    onNewPartDragStart={onNewPartDragStart}
                                    onNewPartDragEnd={onNewPartDragEnd}
                                    onTouchPartDragStart={onTouchPartDragStart}
                                    onTouchPartDragMove={onTouchPartDragMove}
                                    onTouchPartDragEnd={onTouchPartDragEnd}
                                    onTogglePlacement={handleTogglePlacement}
                                    onClose={() => setIsPaletteOpen(false)}
                                />
                            </>
                        )}

                        {isCompactLayout && (
                            <section className={`editor-bottom-sheet stage-${sheetStage}`} aria-label='Editor workspace panels'>
                                <div
                                    className='editor-sheet-handle'
                                    role='button'
                                    tabIndex={0}
                                    aria-label={`Resize panel (current: ${sheetStage})`}
                                    onPointerDown={handleSheetHandlePointerDown}
                                    onPointerMove={handleSheetHandlePointerMove}
                                    onPointerUp={handleSheetHandlePointerUp}
                                    onKeyDown={event => {
                                        if (event.key === 'Enter' || event.key === ' ') {
                                            event.preventDefault()
                                            cycleSheetStage()
                                        }
                                    }}
                                >
                                    <span className='editor-sheet-pill' aria-hidden='true'/>
                                </div>

                                <div className='editor-sheet-bar'>
                                    <div className='editor-sheet-tabs' role='tablist' aria-label='Mobile workbench tabs'>
                                        <button
                                            type='button'
                                            role='tab'
                                            aria-selected={sheetStage !== 'peek' && sheetTab === 'parts'}
                                            className={`editor-sheet-tab ${sheetStage !== 'peek' && sheetTab === 'parts' ? 'active' : ''}`}
                                            onClick={() => handleSheetTabClick('parts')}
                                        >
                                            <PartIcon/>
                                            <span>Parts</span>
                                        </button>
                                        <button
                                            type='button'
                                            role='tab'
                                            aria-selected={sheetStage !== 'peek' && sheetTab === 'history'}
                                            className={`editor-sheet-tab ${sheetStage !== 'peek' && sheetTab === 'history' ? 'active' : ''}`}
                                            onClick={() => handleSheetTabClick('history')}
                                        >
                                            <HistoryIcon/>
                                            <span>History</span>
                                            {visibleOpsCount > 0 && (
                                                <span className='editor-tab-badge'>{visibleOpsCount}</span>
                                            )}
                                        </button>
                                        <button
                                            type='button'
                                            role='tab'
                                            aria-selected={sheetStage !== 'peek' && sheetTab === 'tree'}
                                            className={`editor-sheet-tab ${sheetStage !== 'peek' && sheetTab === 'tree' ? 'active' : ''}`}
                                            onClick={() => handleSheetTabClick('tree')}
                                        >
                                            <TreeIcon/>
                                            <span>Tree</span>
                                        </button>
                                        {resolvedHistoryTabs.map(tab => (
                                            <button
                                                key={tab.id}
                                                type='button'
                                                role='tab'
                                                aria-selected={sheetStage !== 'peek' && sheetTab === tab.id}
                                                className={`editor-sheet-tab ${sheetStage !== 'peek' && sheetTab === tab.id ? 'active' : ''}`}
                                                onClick={() => handleSheetTabClick(tab.id)}
                                            >
                                                {tab.icon}
                                                <span>{tab.label}</span>
                                                {tab.badge !== undefined && (
                                                    <span className='editor-tab-badge'>{tab.badge}</span>
                                                )}
                                            </button>
                                        ))}
                                    </div>

                                    <button
                                        type='button'
                                        className='editor-sheet-stage-btn'
                                        title={sheetStage === 'expanded' ? 'Collapse sheet' : 'Expand sheet'}
                                        aria-label={sheetStage === 'expanded' ? 'Collapse sheet' : 'Expand sheet'}
                                        onClick={cycleSheetStage}
                                    >
                                        {sheetStage === 'expanded' ? <ChevronDownIcon/> : <ChevronUpIcon/>}
                                    </button>
                                </div>

                                {sheetStage !== 'peek' && (
                                    <div className='editor-sheet-content'>
                                        {sheetTab === 'parts' ? (
                                            <PartPaletteDrawer
                                                isOpen={true}
                                                readOnly={isReadOnly}
                                                embeddedInSheet={true}
                                                selectedPartName={selection.part?.name}
                                                activePlacementBlock={activePlacementBlock}
                                                availableMaterials={availableMaterials}
                                                selectedMaterial={selectedMaterial}
                                                onSelectColor={onColorChanged}
                                                onNewPartDragStart={onNewPartDragStart}
                                                onNewPartDragEnd={onNewPartDragEnd}
                                                onTouchPartDragStart={onTouchPartDragStart}
                                                onTouchPartDragMove={onTouchPartDragMove}
                                                onTouchPartDragEnd={onTouchPartDragEnd}
                                                onTogglePlacement={handleTogglePlacement}
                                            />
                                        ) : (
                                            <HistoryTreeDrawer
                                                isOpen={true}
                                                embeddedInSheet={true}
                                                activeTab={sheetTab}
                                                onTabChange={setSheetTab}
                                                operations={operations}
                                                effectiveOperationIndex={effectiveOperationIndex}
                                                thumbnails={thumbnails}
                                                thumbnailsGenerating={thumbnailsGenerating}
                                                versions={versions}
                                                versionColors={versionColors}
                                                onSelectOperation={index => {
                                                    void handleJumpToOperation(index)
                                                }}
                                                graphModel={graphModel}
                                                selectedGraphPaths={selectedGraphPaths}
                                                onSelectGraphObject={onSelectGraphObject}
                                                extraTabs={resolvedHistoryTabs}
                                            />
                                        )}
                                    </div>
                                )}
                            </section>
                        )}
                    </div>
                </div>

                <EditorSaveModal
                    isOpen={saveOpen}
                    description={description}
                    bump={bump}
                    nextSemVer={nextSemVer}
                    baseVersionLabel={baseVersionLabel}
                    pendingOperationsCount={totalPendingCount}
                    isSaving={isSaving}
                    errorMessage={saveError}
                    onDescriptionChange={setDescription}
                    onBumpChange={setBump}
                    onConfirmSave={handleConfirmSave}
                    onCancel={() => setSaveOpen(false)}
                />
            </div>
        </main>
    )
}

const ProductVersionEditorWithDefaultFem: React.FC<ProductVersionEditorProps> = props => {
    const [editorState, setEditorState] = React.useState<{ model: Group | undefined; modelRevision: number }>({
        model: undefined,
        modelRevision: 0
    })

    const handleModelStateChange = React.useCallback((next: { model: Group | undefined; revision: number; modelRevision: number }) => {
        setEditorState(prev => (
            prev.model === next.model && prev.modelRevision === next.modelRevision
                ? prev
                : { model: next.model, modelRevision: next.modelRevision }
        ))
    }, [])

    const femSimulation = useFemSimulation({
        model: editorState.model,
        revision: editorState.modelRevision
    })

    const { extraToolbarActions, extraSelectionActions, onModelStateChange } = props

    const defaultSlotProvider = React.useCallback((bridge: EditorSlotBridge): EditorSlotBundle => {
        const femBundle = buildFemEditorSlotBundle(bridge, femSimulation)
        return {
            extraHistoryTabs: femBundle.extraHistoryTabs,
            extraToolbarActions: (
                <>
                    {femBundle.extraToolbarActions}
                    {extraToolbarActions}
                </>
            ),
            extraSelectionActions: (femBundle.extraSelectionActions || extraSelectionActions) ? (
                <>
                    {femBundle.extraSelectionActions}
                    {extraSelectionActions}
                </>
            ) : undefined,
            onPrepareSave: femBundle.onPrepareSave,
            onDisposeOverlay: femBundle.onDisposeOverlay
        }
    }, [extraSelectionActions, extraToolbarActions, femSimulation])

    const handleCombinedStateChange = React.useCallback((next: { model: Group | undefined; revision: number; modelRevision: number }) => {
        handleModelStateChange(next)
        onModelStateChange?.(next)
    }, [handleModelStateChange, onModelStateChange])

    return (
        <ProductVersionEditorCore
            {...props}
            slotProvider={defaultSlotProvider}
            onModelStateChange={handleCombinedStateChange}
        />
    )
}

export const ProductVersionEditorView: React.FC<ProductVersionEditorProps> = props => {
    if (props.slotProvider) {
        return <ProductVersionEditorCore {...props}/>
    }
    return <ProductVersionEditorWithDefaultFem {...props}/>
}
