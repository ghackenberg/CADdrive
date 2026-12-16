import * as React from 'react'
import { useContext } from 'react'
import { createPortal, unstable_batchedUpdates } from 'react-dom'
import { useLocation, useParams } from 'react-router'
import { NavLink } from 'react-router-dom'

import shortid from 'shortid'
import { Box3, BoxHelper, Euler, Event, Group, Intersection, LineBasicMaterial, LineSegments, Material, Matrix4, Mesh, MeshStandardMaterial, Object3D, Quaternion, Vector3 } from 'three'

import { CacheAPI, VersionClient } from 'productboard-client'
import { VersionRead } from 'productboard-common'
import {
    AbstractOperation,
    applyEdgeMaterial,
    applyStandardMaterial,
    assignInstanceIds,
    buildInstanceId,
    captureDeletedPartSnapshot,
    ColorOperation,
    computeDocumentPatch,
    CustomLDrawDocument,
    CustomLDrawModel,
    DeleteOperation,
    disposeObjectResources,
    findEditableObjectById,
    getOriginalMaterial,
    hasStandardMaterial,
    InsertOperation,
    insertUvrHierarchyNode,
    instantiateWrappedPart,
    isConditionalLineMaterial,
    isConditionalLineSegments,
    isEditableModelObject,
    ldrawModelToCustomDocument,
    markSharedLDrawMaterial,
    MoveOperation,
    parseCustomLDrawDelta,
    parseCustomLDrawModel,
    Parser,
    ReparentOperation,
    RotateOperation,
    SelectOperation,
    selectbyId,
    setOriginalMaterial,
    SubmodelOperation,
    toDocumentPartId,
    updateBox,
    UvrConstraintViolation
} from 'productboard-ldraw'

import { LoadingView } from './Loading'
import { useOptionalHeaderWorkbench } from '../../contexts/HeaderWorkbench'
import { UserContext } from '../../contexts/User'
import { VersionContext } from '../../contexts/Version'
import { COLOR_S, COLOR_X, COLOR_Y, COLOR_Z, collectModelColorCodes, createScene, disposeReplayGroup, serializeCustomLDrawGroup } from '../../functions/editor'
import { getGhostBaseMaterial, isGhostMaterial, markGhostMaterial, removeExistingFemOverlays, resolveNonGhostMaterial } from '../../functions/femOverlay'
import { buildGraphProxyTree, computeSelectedGraphPaths } from '../../functions/instanceSelection'
import { buildPartNameIndex, collectScenePartNameIndex } from '../../functions/operationSummary'
import {
    cloneCleanEditableObject,
    collectMaterialsIntoSet,
    disposeTransientMaterialSlots,
    isSelectionEmissiveSlot,
    setPartSelectionHighlight,
    traversePartNodes
} from '../../functions/partClone'
import { getPlainPartLabel } from '../../functions/plainLabels'
import { renderCleanPreviewBlob } from '../../functions/render'
import { buildModalLinkState } from '../../functions/routes'
import { computeColor } from '../../functions/tree'
import { FormulaFeatureOption } from '../../functions/uvrFormulaBuilder'
import { DropInsertTargetResult, isValidBrickInsertSubmodelGroup, resolveCommonInsertGroupForSelection, resolveDropInsertTarget } from '../../functions/uvrStudioHelpers'
import { useVersion } from '../../hooks/entity'
import { useAsyncHistory } from '../../hooks/history'
import { useMembers, useVersions } from '../../hooks/list'
import { computeNextSemVer, EditorSelection, SemVerBump, useEditorOperations } from '../../hooks/useEditorOperations'
import { useFemSimulation } from '../../hooks/useFemSimulation'
import { SimulationListItem, useModelSimulations } from '../../hooks/useModelSimulations'
import { getMaterials, getObjectMaterialCode, LDRAW_LOADER, loadMaterials, parseLDrawModel, pauseLoadLDrawPath } from '../../loaders/ldraw'
import { ContextualSelectionBar } from '../editor/ContextualSelectionBar'
import { EditorSaveModal } from '../editor/EditorSaveModal'
import { EditorAutoSaveStatus, EditorBottomToolbar, EditorToolbar } from '../editor/EditorToolbar'
import { EditorDrawerTab, HistoryTreeDrawer, NamedVariantOption } from '../editor/HistoryTreeDrawer'
import { PartPaletteDrawer } from '../editor/PartPaletteDrawer'
import { buildFemEditorSlotBundle, FEM_SIMULATION_TAB_ID } from '../editor/SimulationPanel'
import { CloseIcon, ConflictIcon } from '../icons/EditorIcons'
import { BorderLayout, useCompactLayout } from '../layout/BorderLayout'
import { ConfirmDialog } from '../modal/ConfirmDialog'
import {
    applyModelGraphNodeUpdate,
    ModelGraphConstraintRequest,
    ModelGraphConstraintRowModel,
    ModelGraphInsertNodeRequest,
    ModelGraphRevealTarget,
    ModelGraphUpdateConstraintRequest,
    ModelGraphUpdateNodeRequest
} from '../widgets/ModelGraph'
import { ModelView3D } from '../widgets/ModelView3D'

import LoadIcon from '/src/images/load.png'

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
    activePaletteTab?: string | null
    isPaletteOpen?: boolean
    isCompactLayout: boolean
    isReadOnly: boolean
    versions?: VersionRead[]
    operations?: AbstractOperation[]
    effectiveOperationIndex?: number
    hasUnsavedChanges?: boolean
    canCreateSimulation?: boolean
    canComment?: boolean
    canModerateComments?: boolean
    currentUserId?: string
    commitDocumentOperation: (doc: CustomLDrawDocument, operation: AbstractOperation, options?: { resetCamera?: boolean }) => Promise<void>
    applyDisplayVisibility: (mutator: (activeModel: Group) => void) => void
    reparentParts: (partIds: string[], targetSubmodelName: string | null) => void
    clearSelection: () => void
    selectPartById: (partId: string) => void
    openInspectorTab: (tabId: string) => void
    revealInsertedNode?: (target: Omit<ModelGraphRevealTarget, 'nonce'>) => void
    toggleInspectorTab: (tabId: string) => void
    closeInspector: () => void
    openPaletteTab?: (tabId: string) => void
    togglePaletteTab?: (tabId: string) => void
    closePalette?: () => void
    resetCamera: () => void
    onSelectOperation?: (index: number) => void
    onOpenSnapshot?: (versionId: string) => void
    requestedSimulation?: { simulationId: string; nonce: number } | null
    requestedTab?: string | null
    requestedVariantPreset?: string | null
    requestedVariantView?: string | null
}

export interface EditorModelState {
    productId: string
    versionId: string
    model: Group | undefined
    revision: number
    modelRevision: number
    hasUnsavedChanges: boolean
    canCreateSimulation: boolean
    versions?: VersionRead[]
    requestedVariantPreset?: string | null
    requestedVariantView?: string | null
}

export interface EditorSlotBundle {
    extraHistoryTabs?: EditorDrawerTab[]
    extraPaletteTabs?: EditorDrawerTab[]
    extraToolbarActions?: React.ReactNode
    extraSelectionActions?: React.ReactNode
    stageStatusPill?: React.ReactNode
    highlightedPaths?: string[]
    markedPaths?: string[]
    preserveOriginalOnMarked?: boolean
    compareModel?: Group
    splitRatio?: number
    resolveInsertParent?: (hoveredObject?: Object3D | null, activeModel?: Group) => DropInsertTargetResult | null
    onPartInsertedIntoSubmodel?: (details: {
        part: Object3D
        parentGroup: Group
        submodelName?: string
        resolvedTarget?: DropInsertTargetResult
    }) => void
    isDrawerExpanded?: boolean
    onToggleDrawerExpanded?: () => void
    onReparentParts?: (partIds: string[], targetSubmodelName: string | null) => void
    onInsertNode?: (request: ModelGraphInsertNodeRequest) => Promise<void> | void
    onUpdateNode?: (request: ModelGraphUpdateNodeRequest) => Promise<void> | void
    focusedPartModuleId?: string | null
    onInspectUvrFeature?: (featureId: string) => void
    uvrVariantSelectionEnabled?: boolean
    namedVariants?: ReadonlyArray<NamedVariantOption>
    selectedVariantId?: string | null
    onSelectNamedVariant?: (variantId: string) => void
    selectedFeatureIds?: string[]
    activeFeatureIds?: string[]
    onToggleFeatureSelection?: (featureId: string) => void
    onActivateFeatureSelection?: (featureIds: readonly string[]) => void
    canSaveCurrentVariant?: boolean
    onSaveCurrentVariant?: (name: string) => Promise<void> | void
    onDeleteNamedVariant?: (variantId: string) => Promise<void> | void
    uvrFeatureOptions?: FormulaFeatureOption[]
    constraintViolations?: UvrConstraintViolation[]
    onInsertConstraint?: (request: ModelGraphConstraintRequest) => Promise<void> | void
    onUpdateConstraint?: (request: ModelGraphUpdateConstraintRequest) => Promise<void> | void
    onRemoveConstraint?: (row: ModelGraphConstraintRowModel) => Promise<void> | void
    onFocusFeature?: (featureId: string) => void
    simulations?: SimulationListItem[]
    onSelectSimulation?: (item: SimulationListItem) => void
    onPrepareSave?: () => void
    onVersionSaved?: (version: VersionRead) => Promise<void> | void
    onDisposeOverlay?: () => void
}

export interface ProductVersionEditorProps {
    extraHistoryTabs?: EditorDrawerTab[]
    extraPaletteTabs?: EditorDrawerTab[]
    extraToolbarActions?: React.ReactNode
    extraSelectionActions?: React.ReactNode
    slotProvider?: (bridge: EditorSlotBridge) => EditorSlotBundle
    onModelStateChange?: (state: EditorModelState) => void
}

const GRIDLOCK = new Vector3(20, 8, 20)

interface EditorDraftRecord {
    savedAt: number
    description: string
    model: CustomLDrawModel
    pendingCount: number
    operations: unknown[]
}

const TRANSPARENT_DRAG_IMAGE = (() => {
    if (typeof Image === 'undefined') {
        return undefined
    }
    const img = new Image()
    img.src = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'
    return img
})()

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

function collectProtectedEditorMaterials(availableMaterials: Material[] | undefined): Material[] {
    const protectedSet = new Set<Material>()
    const addMaterial = (mat: Material | Material[] | undefined | null) => {
        if (!mat) {
            return
        }
        const list = Array.isArray(mat) ? mat : [mat]
        for (const item of list) {
            if (item instanceof Material) {
                protectedSet.add(item)
            }
        }
    }
    addMaterial(availableMaterials)
    const loader = LDRAW_LOADER as unknown as {
        materials?: Material[]
        materialLibrary?: Record<string, Material>
        missingColorMaterial?: Material
        missingEdgeColorMaterial?: Material
        missingConditionalEdgeColorMaterial?: Material
    }
    addMaterial(loader.materials)
    if (loader.materialLibrary) {
        addMaterial(Object.values(loader.materialLibrary))
    }
    addMaterial(loader.missingColorMaterial)
    addMaterial(loader.missingEdgeColorMaterial)
    addMaterial(loader.missingConditionalEdgeColorMaterial)
    return Array.from(protectedSet)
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

export { buildGraphProxyTree } from '../../functions/instanceSelection'

function getSafeMaterialCode(material: Material | undefined): string {
    return String(material?.userData?.['code'] ?? '16')
}

function isObjectDescendantOrSelf(node: Object3D | null | undefined, ancestor: Object3D | null | undefined): boolean {
    if (!node || !ancestor) {
        return false
    }
    let cur: Object3D | null = node
    while (cur) {
        if (cur === ancestor) {
            return true
        }
        cur = cur.parent
    }
    return false
}

function alignPartOrientationToModel(part: Object3D, parentGroup: Group, activeModel: Group): void {
    if (parentGroup === activeModel) {
        part.quaternion.set(0, 0, 0, 1)
        return
    }
    activeModel.updateMatrixWorld(true)
    const modelWorldQuat = activeModel.getWorldQuaternion(new Quaternion())
    const parentWorldQuat = parentGroup.getWorldQuaternion(new Quaternion())
    part.quaternion.copy(parentWorldQuat.invert().multiply(modelWorldQuat))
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
    extraPaletteTabs = [],
    extraToolbarActions,
    extraSelectionActions,
    slotProvider,
    onModelStateChange
}) => {
    const { goBack, push } = useAsyncHistory()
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
    const canModerateComments = Boolean(
        contextUser && (
            contextUser.admin ||
            members?.some(m => m.userId === contextUser.userId && m.role === 'manager')
        )
    )
    const canComment = Boolean(
        contextUser && (
            contextUser.admin ||
            members?.some(m => m.userId === contextUser.userId && (
                m.role === 'manager' || m.role === 'engineer' || m.role === 'customer'
            ))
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
    const [isModelReady, setIsModelReady] = React.useState<boolean>(false)
    const [cameraResetKey, setCameraResetKey] = React.useState<number>(0)
    const [gridRevision, setGridRevision] = React.useState<number>(0)
    const [loadError, setLoadError] = React.useState<string>()

    const [selection, setSelection] = React.useState<EditorSelection>({ part: undefined, parts: [] })
    const [gridHeight, setGridHeight] = React.useState<number>(0)
    const [activePlacementBlock, setActivePlacementBlock] = React.useState<string>()
    const [isDraggingNewPart, setIsDraggingNewPart] = React.useState<boolean>(false)

    const urlQuery = React.useMemo(() => {
        const params = new URLSearchParams(location.search || '')
        const rawTab = params.get('tab')?.trim() || null
        return {
            tab: rawTab === 'variants' ? 'tree' : rawTab,
            preset: params.get('preset')?.trim() || null,
            view: params.get('view')?.trim() || null
        }
    }, [location.search])

    // Collapsible Sidebars (Desktop open by default, Compact/Mobile closed by default)
    const isCompactLayout = useCompactLayout()
    const isPaletteQueryTab = urlQuery.tab === FEM_SIMULATION_TAB_ID
    const isHistoryQueryTab = Boolean(urlQuery.tab) && !isPaletteQueryTab
    const [isPaletteOpen, setIsPaletteOpen] = React.useState<boolean>(() => !isCompactLayout || isPaletteQueryTab)
    const [isHistoryOpen, setIsHistoryOpen] = React.useState<boolean>(() => !isCompactLayout || isHistoryQueryTab)
    const [localHistoryExpanded, setLocalHistoryExpanded] = React.useState<boolean>(false)
    const [isPaletteExpanded, setIsPaletteExpanded] = React.useState<boolean>(false)
    const [historyTab, setHistoryTab] = React.useState<string>(() => (isHistoryQueryTab && urlQuery.tab ? urlQuery.tab : 'tree'))
    const [paletteTab, setPaletteTab] = React.useState<string>(() => (isPaletteQueryTab ? FEM_SIMULATION_TAB_ID : 'bricks'))
    const [requestedSimulation, setRequestedSimulation] = React.useState<{ simulationId: string; nonce: number } | null>(null)
    const simulationRequestNonceRef = React.useRef<number>(0)
    const [revealedInsertedNode, setRevealedInsertedNode] = React.useState<ModelGraphRevealTarget | null>(null)
    const revealNodeNonceRef = React.useRef<number>(0)
    const activePlacementBlockRef = React.useRef<string | undefined>(activePlacementBlock)
    activePlacementBlockRef.current = activePlacementBlock
    const isHistoryOpenRef = React.useRef<boolean>(isHistoryOpen)
    isHistoryOpenRef.current = isHistoryOpen

    // Save Modal State
    const [saveOpen, setSaveOpen] = React.useState<boolean>(false)
    const [confirmLeaveOpen, setConfirmLeaveOpen] = React.useState<boolean>(false)
    const [description, setDescription] = React.useState<string>('')
    const [bump, setBump] = React.useState<SemVerBump>('patch')
    const [isSaving, setIsSaving] = React.useState<boolean>(false)
    const [saveError, setSaveError] = React.useState<string>()
    const [autoSaveStatus, setAutoSaveStatus] = React.useState<EditorAutoSaveStatus>('idle')
    const [draftRecord, setDraftRecord] = React.useState<EditorDraftRecord | null>(null)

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
        latestHoveredObject?: Object3D
        preferredTargetGroup?: Group | null
        entered: boolean
        dropped: boolean
    } | null>(null)
    const gridHeightRef = React.useRef<number>(0)
    const partErrorRef = React.useRef<boolean>(false)
    const partDragActiveRef = React.useRef<boolean>(false)
    const slotBundleRef = React.useRef<EditorSlotBundle | undefined>(undefined)

    modelRef.current = model
    availableMaterialsRef.current = availableMaterials
    manipulatorRef.current = manipulator
    boxRef.current = box
    gridHeightRef.current = gridHeight

    const disposeOverlaySync = React.useCallback((targetModel: Group | undefined = modelRef.current) => {
        slotBundleRef.current?.onDisposeOverlay?.()
        removeExistingFemOverlays(targetModel)
    }, [])

    const [isRootSelected, setIsRootSelected] = React.useState<boolean>(false)
    const isRootSelectedRef = React.useRef<boolean>(false)

    const updateSelectionState = React.useCallback((nextPart: Object3D | undefined, nextParts: Object3D[]) => {
        const next: EditorSelection = { part: nextPart, parts: [...nextParts] }
        selectionRef.current = next
        primaryPartIdRef.current = nextPart?.userData?.['id'] ? String(nextPart.userData['id']) : undefined
        if (nextParts.length > 0) {
            isRootSelectedRef.current = false
            setIsRootSelected(false)
        }
        if (modelRef.current) {
            modelRef.current.userData['selectedIds'] = nextParts.map(item => String(item.userData['id']))
        }
        setSelection(next)
    }, [])

    const updateEditorGrid = React.useCallback((updatingModel: Group | undefined = modelRef.current) => {
        if (!updatingModel) {
            return
        }
        if (viewRef.current) {
            viewRef.current.refreshBackgroundGrid()
        } else {
            setGridRevision(prev => prev + 1)
        }
    }, [])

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
        updateEditorGrid(activeModel)
    }, [updateEditorGrid, updateOffsetFromSelection, updateSelectionState])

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
        branchedTimelines,
        initializeOperations,
        setBaseSnapshot,
        addOperations,
        undo,
        redo,
        jumpToOperation,
        restoreBranchedTimeline,
        dismissBranchedTimeline,
        setThumbnailsActive,
        buildDeltaPayload,
        bumpRevision
    } = useEditorOperations({
        model,
        availableMaterials,
        onSyncSelectionFromModel: syncSelectionFromModel
    })

    const prevCompactLayoutRef = React.useRef<boolean>(isCompactLayout)
    // Sync default sidebar openness when crossing desktop/compact breakpoint
    React.useEffect(() => {
        const compactChanged = prevCompactLayoutRef.current !== isCompactLayout
        prevCompactLayoutRef.current = isCompactLayout
        if (!compactChanged) {
            return
        }
        if (!isCompactLayout || !isPaletteQueryTab) {
            setIsPaletteOpen(!isCompactLayout)
        }
        if (!isCompactLayout || !isHistoryQueryTab) {
            setIsHistoryOpen(!isCompactLayout)
        }
        if (isCompactLayout) {
            setLocalHistoryExpanded(false)
            setIsPaletteExpanded(false)
        }
    }, [isCompactLayout, isHistoryQueryTab, isPaletteQueryTab])

    const handleToggleHistoryExpanded = React.useCallback(() => {
        if (slotBundleRef.current?.onToggleDrawerExpanded) {
            slotBundleRef.current.onToggleDrawerExpanded()
            return
        }
        setLocalHistoryExpanded(prev => !prev)
    }, [])

    const lastAppliedSearchRef = React.useRef<string>(location.search || '')
    React.useEffect(() => {
        const currentSearch = location.search || ''
        if (lastAppliedSearchRef.current === currentSearch) {
            return
        }
        lastAppliedSearchRef.current = currentSearch
        if (urlQuery.tab) {
            if (urlQuery.tab === FEM_SIMULATION_TAB_ID) {
                setPaletteTab(FEM_SIMULATION_TAB_ID)
                setIsPaletteOpen(true)
                if (isCompactLayout) {
                    setIsHistoryOpen(false)
                }
            } else {
                setHistoryTab(urlQuery.tab)
                setIsHistoryOpen(true)
                if (isCompactLayout) {
                    setIsPaletteOpen(false)
                }
            }
        }
    }, [isCompactLayout, location.search, urlQuery.tab])

    // Activate lazy thumbnails only while History tab is actually visible
    React.useEffect(() => {
        const historyVisible = isHistoryOpen && historyTab === 'history'
        setThumbnailsActive(historyVisible)
    }, [isHistoryOpen, historyTab, setThumbnailsActive])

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

    const updateEditorGridRef = React.useRef(updateEditorGrid)
    updateEditorGridRef.current = updateEditorGrid

    const versionLoadKey = versionId === 'new'
        ? 'new'
        : version
            ? `${version.versionId}:${version.updated}:${version.modelType}`
            : ''
    const latestVersionRef = React.useRef<VersionRead | undefined>(version)
    latestVersionRef.current = version

    // Initialize 3D scene and load model / delta operations
    React.useEffect(() => {
        const activeVersion = latestVersionRef.current
        partErrorRef.current = false
        dragCreateTokenRef.current += 1

        const clearTransientEditorRefs = () => {
            for (const prevCopied of copiedPartsRef.current) {
                disposeObjectResources(prevCopied, collectProtectedEditorMaterials(availableMaterialsRef.current))
            }
            copiedPartsRef.current = []
            partDragActiveRef.current = false
            offsetRef.current.set(0, 0, 0)
            rotationStartRef.current = undefined
            rotationAngleRef.current = 0
        }

        if (versionId !== 'new' && (!activeVersion || !['ldr', 'mpd', 'ldraw-model'].includes(activeVersion.modelType))) {
            modelRef.current = undefined
            manipulatorRef.current = undefined
            boxRef.current = undefined
            clearTransientEditorRefs()
            unstable_batchedUpdates(() => {
                setLoadError(undefined)
                setIsModelReady(false)
                setModel(undefined)
                setManipulator(undefined)
                setArrowX(undefined)
                setArrowY(undefined)
                setArrowZ(undefined)
                setArrowRotY(undefined)
                setBox(undefined)
                setLoaded(undefined)
                setTotal(undefined)
                updateSelectionState(undefined, [])
                setActivePlacementBlock(undefined)
                setSaveOpen(false)
                setSaveError(undefined)
                setDescription('')
                setBump('patch')
            })
            return undefined
        }

        let exec = true
        let committed = false
        let activeStreamPath: string | undefined
        let activeStreamGroup: Group | undefined
        let streamFinalized = false

        const sceneObjects = createScene()
        const nextModel = sceneObjects.model
        const nextManipulator = sceneObjects.manipulator

        const ensureEditableIds = (node: Object3D) => {
            assignInstanceIds(node)
        }

        if (!activeVersion) {
            updateEditorGridRef.current(nextModel)
            modelRef.current = nextModel
            manipulatorRef.current = nextManipulator
            boxRef.current = sceneObjects.box
            clearTransientEditorRefs()
            committed = true
            unstable_batchedUpdates(() => {
                setLoadError(undefined)
                setModel(nextModel)
                setManipulator(nextManipulator)
                setArrowX(sceneObjects.arrowX)
                setArrowY(sceneObjects.arrowY)
                setArrowZ(sceneObjects.arrowZ)
                setArrowRotY(sceneObjects.arrowRotY)
                setBox(sceneObjects.box)
                setLoaded(1)
                setTotal(1)
                updateSelectionState(undefined, [])
                setActivePlacementBlock(undefined)
                setSaveOpen(false)
                setSaveError(undefined)
                setDescription('')
                setBump('patch')
                setIsModelReady(true)
                setCameraResetKey(prev => prev + 1)
                initializeOperations([], -1)
            })
        } else {
            modelRef.current = undefined
            manipulatorRef.current = undefined
            boxRef.current = undefined
            clearTransientEditorRefs()
            unstable_batchedUpdates(() => {
                setLoadError(undefined)
                setIsModelReady(false)
                setModel(undefined)
                setManipulator(undefined)
                setArrowX(undefined)
                setArrowY(undefined)
                setArrowZ(undefined)
                setArrowRotY(undefined)
                setBox(undefined)
                setLoaded(0)
                setTotal(1)
                updateSelectionState(undefined, [])
                setActivePlacementBlock(undefined)
                setSaveOpen(false)
                setSaveError(undefined)
                setDescription('')
                setBump('patch')
                initializeOperations([], -1)
            })

            if (activeVersion.modelType === 'ldr' || activeVersion.modelType === 'mpd') {
                void (async () => {
                    try {
                        const filePath = `${activeVersion.versionId}.${activeVersion.modelType}`
                        const raw = await CacheAPI.loadFile(filePath)
                        if (!exec) {
                            return
                        }
                        const text = new TextDecoder().decode(raw)
                        const parsed = new Parser().parse(text, filePath)
                        if (parsed.files.length > 0) {
                            const doc = ldrawModelToCustomDocument(parsed)
                            const group = await parseCustomLDrawModel(LDRAW_LOADER, loadMaterials(), JSON.stringify(doc))
                            if (!exec) {
                                disposeReplayGroup(group, availableMaterialsRef.current || [])
                                return
                            }
                            ensureEditableIds(group)
                            for (const child of [...group.children]) {
                                nextModel.add(child)
                            }
                            disposeReplayGroup(group, availableMaterialsRef.current || [])
                            nextModel.updateMatrixWorld(true)
                            updateEditorGridRef.current(nextModel)
                            modelRef.current = nextModel
                            manipulatorRef.current = nextManipulator
                            boxRef.current = sceneObjects.box
                            committed = true
                            unstable_batchedUpdates(() => {
                                setModel(nextModel)
                                setManipulator(nextManipulator)
                                setArrowX(sceneObjects.arrowX)
                                setArrowY(sceneObjects.arrowY)
                                setArrowZ(sceneObjects.arrowZ)
                                setArrowRotY(sceneObjects.arrowRotY)
                                setBox(sceneObjects.box)
                                setLoaded(1)
                                setTotal(1)
                                setBaseSnapshot(nextModel)
                                setIsModelReady(true)
                                setCameraResetKey(prev => prev + 1)
                                bumpRevision()
                            })
                            return
                        }

                        activeStreamPath = filePath
                        let pendingCompletion: { loaded: number; total: number } | undefined
                        const groupRef: { current?: Group } = {}

                        const finalizeStreamingGroup = (activeGroup: Group, finalLoaded: number, finalTotal: number) => {
                            if (!exec || streamFinalized) {
                                return
                            }
                            streamFinalized = true
                            ensureEditableIds(activeGroup)
                            for (const child of [...activeGroup.children]) {
                                nextModel.add(child)
                            }
                            disposeReplayGroup(activeGroup, availableMaterialsRef.current || [])
                            activeGroup.clear()
                            activeStreamGroup = undefined
                            nextModel.updateMatrixWorld(true)
                            updateEditorGridRef.current(nextModel)
                            modelRef.current = nextModel
                            manipulatorRef.current = nextManipulator
                            boxRef.current = sceneObjects.box
                            committed = true
                            unstable_batchedUpdates(() => {
                                setModel(nextModel)
                                setManipulator(nextManipulator)
                                setArrowX(sceneObjects.arrowX)
                                setArrowY(sceneObjects.arrowY)
                                setArrowZ(sceneObjects.arrowZ)
                                setArrowRotY(sceneObjects.arrowRotY)
                                setBox(sceneObjects.box)
                                setLoaded(finalLoaded)
                                setTotal(finalTotal)
                                setBaseSnapshot(nextModel)
                                setIsModelReady(true)
                                setCameraResetKey(prev => prev + 1)
                                bumpRevision()
                            })
                        }

                        const parsedGroup = await parseLDrawModel(filePath, text, (_part, nextLoaded, nextTotal) => {
                            if (!exec || streamFinalized) {
                                return
                            }
                            const activeGroup = groupRef.current
                            if (nextTotal > 0 && nextLoaded >= nextTotal) {
                                if (activeGroup) {
                                    finalizeStreamingGroup(activeGroup, nextLoaded, nextTotal)
                                } else {
                                    pendingCompletion = { loaded: nextLoaded, total: nextTotal }
                                    unstable_batchedUpdates(() => {
                                        setLoaded(nextLoaded)
                                        setTotal(nextTotal)
                                    })
                                }
                                return
                            }
                            unstable_batchedUpdates(() => {
                                setLoaded(nextLoaded)
                                setTotal(nextTotal)
                            })
                        })

                        groupRef.current = parsedGroup
                        activeStreamGroup = parsedGroup
                        if (!exec) {
                            pauseLoadLDrawPath(filePath)
                            if (!streamFinalized) {
                                disposeReplayGroup(parsedGroup, availableMaterialsRef.current || [])
                                parsedGroup.clear()
                                activeStreamGroup = undefined
                            }
                            return
                        }
                        if (pendingCompletion && !streamFinalized) {
                            finalizeStreamingGroup(parsedGroup, pendingCompletion.loaded, pendingCompletion.total)
                        }
                    } catch (err) {
                        if (exec) {
                            setLoadError(err instanceof Error ? err.message : 'Failed to load LDraw model')
                        }
                    }
                })()
            } else if (activeVersion.modelType === 'ldraw-model') {
                void (async () => {
                    try {
                        const data = await CacheAPI.loadFile(`${activeVersion.versionId}.ldraw-model`)
                        if (!exec) {
                            return
                        }
                        const text = new TextDecoder().decode(data)
                        const group = await parseCustomLDrawModel(LDRAW_LOADER, loadMaterials(), text)
                        if (!exec) {
                            disposeReplayGroup(group, availableMaterialsRef.current || [])
                            return
                        }
                        for (const child of [...group.children]) {
                            nextModel.add(child)
                        }
                        disposeReplayGroup(group, availableMaterialsRef.current || [])
                        nextModel.updateMatrixWorld(true)
                        updateEditorGridRef.current(nextModel)

                        const deltadata = await CacheAPI.loadFile(`${activeVersion.versionId}.ldraw-delta`)
                        if (!exec) {
                            return
                        }
                        const deltatext = new TextDecoder().decode(deltadata)
                        const ops = await parseCustomLDrawDelta(deltatext)
                        if (!exec) {
                            return
                        }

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
                                if (firstTargetPos) {
                                    nextManipulator.position.add(firstTargetPos)
                                }
                                if (insertOp.id.length > 0) {
                                    for (const id of insertOp.id) {
                                        const found = findEditableObjectById(nextModel, id)
                                        if (found) {
                                            selectionParts.push(found)
                                        }
                                    }
                                    selectionPart = selectionParts.length === 1 ? selectionParts[0] : undefined
                                }
                                updateBox({ part: selectionParts[0], parts: selectionParts }, sceneObjects.box)
                                updateEditorGridRef.current(nextModel)
                                nextManipulator.visible = selectionParts.length > 0
                                break
                            } else if (ops[index].type === 'delete') {
                                break
                            }
                        }

                        let nextSelectedMaterial: Material | undefined
                        if (selectionPart || selectionParts[0]) {
                            nextSelectedMaterial = resolveBaseMaterial(selectionPart || selectionParts[0])
                        }

                        modelRef.current = nextModel
                        manipulatorRef.current = nextManipulator
                        boxRef.current = sceneObjects.box
                        committed = true
                        unstable_batchedUpdates(() => {
                            initializeOperations(ops, ops.length - 1)
                            setModel(nextModel)
                            setManipulator(nextManipulator)
                            setArrowX(sceneObjects.arrowX)
                            setArrowY(sceneObjects.arrowY)
                            setArrowZ(sceneObjects.arrowZ)
                            setArrowRotY(sceneObjects.arrowRotY)
                            setBox(sceneObjects.box)
                            setLoaded(1)
                            setTotal(1)
                            updateSelectionState(selectionPart, selectionParts)
                            if (nextSelectedMaterial) {
                                setSelectedMaterial(nextSelectedMaterial)
                            }
                            updateOffsetFromSelection({ part: selectionPart, parts: selectionParts })
                            setIsModelReady(true)
                            setCameraResetKey(prev => prev + 1)
                            bumpRevision()
                        })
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
            if (activeStreamPath && !streamFinalized) {
                pauseLoadLDrawPath(activeStreamPath)
            }
            if (!committed) {
                const mats = availableMaterialsRef.current || []
                if (activeStreamGroup) {
                    disposeReplayGroup(activeStreamGroup, mats)
                    activeStreamGroup.clear()
                    activeStreamGroup = undefined
                }
                removeExistingFemOverlays(nextModel)
                disposeReplayGroup(nextModel, mats)
                nextModel.clear()
            }
            dragCreateTokenRef.current += 1
            const pending = pendingNewDragRef.current
            pendingNewDragRef.current = null
            if (pending?.part && !isPartInsertedRef.current) {
                disposeObjectResources(pending.part, collectProtectedEditorMaterials(availableMaterialsRef.current))
            }
            isPartCreateRef.current = false
            isPartInsertedRef.current = false
            partDragActiveRef.current = false
            clearTransientEditorRefs()
        }
    }, [versionId, versionLoadKey])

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

    // Unselect helper (immutable state update + Three.js cleanup)
    const unselect = React.useCallback(() => {
        for (const part of selectionRef.current.parts) {
            setPartSelectionHighlight(part, false)
        }
        updateSelectionState(undefined, [])
        setRevealedInsertedNode(null)
        isRootSelectedRef.current = false
        setIsRootSelected(false)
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
            if (viewRef.current) {
                viewRef.current.scheduleBackgroundGridRefresh()
            } else {
                updateEditorGrid()
            }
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
                delete pending.part.userData['isTransientNewPart']
                disposeObjectResources(pending.part, collectProtectedEditorMaterials(availableMaterialsRef.current))
            }
            if (isPartInsertedRef.current && modelRef.current) {
                for (const part of selectionRef.current.parts) {
                    delete part.userData['isTransientNewPart']
                    ;(part.parent || modelRef.current).remove(part)
                    disposeObjectResources(part, collectProtectedEditorMaterials(availableMaterialsRef.current))
                }
            }
            isPartCreateRef.current = false
            isPartInsertedRef.current = false
            setIsDraggingNewPart(false)
            unselect()
            updateEditorGrid()
        }
    }

    function resolveSelectedInsertGroup(activeModel: Group, selection: EditorSelection): Group | null {
        const selectedObjects = selection.parts.length > 0
            ? selection.parts
            : (selection.part ? [selection.part] : [])
        return resolveCommonInsertGroupForSelection(activeModel, selectedObjects)
    }

    // New part drag & drop (Desktop + Touch + Async-safe)
    function beginNewPartCreation(file: string) {
        if (!contextUser) {
            return
        }
        setActivePlacementBlock(undefined)
        const activeModel = modelRef.current
        const preferredTargetGroup = activeModel
            ? (
                isRootSelectedRef.current
                    ? activeModel
                    : (
                        selectionRef.current.parts.length > 0
                            ? (resolveSelectedInsertGroup(activeModel, selectionRef.current) ?? activeModel)
                            : null
                    )
            )
            : null
        const idsBefore = selectionRef.current.parts.map(element => String(element.userData['id']))
        if (idsBefore.length !== 0) {
            addOperations([new SelectOperation(shortid(), contextUser.userId, null, Date.now(), [], idsBefore)])
        }
        unselect()

        const previousPending = pendingNewDragRef.current
        if (previousPending?.part && !isPartInsertedRef.current) {
            delete previousPending.part.userData['isTransientNewPart']
            disposeObjectResources(previousPending.part, collectProtectedEditorMaterials(availableMaterialsRef.current))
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
            preferredTargetGroup,
            entered: false,
            dropped: false
        }

        const colorCode = getSafeMaterialCode(selectedMaterial)
        parseLDrawModel(file, `1 ${colorCode} 0 0 0 1 0 0 0 1 0 0 0 1 ${file}`, undefined, false).then(parsedGroup => {
            const activePending = pendingNewDragRef.current
            if (dragCreateTokenRef.current !== token || !isPartCreateRef.current || !activePending || activePending.token !== token) {
                disposeObjectResources(parsedGroup, collectProtectedEditorMaterials(availableMaterialsRef.current))
                return
            }
            const newPart = instantiateWrappedPart(parsedGroup, shortid(), file)
            disposeObjectResources(parsedGroup, collectProtectedEditorMaterials(availableMaterialsRef.current))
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
                positionNewDraggedPart(activePending.latestPos, true, activePending.latestHoveredObject)
            } else if (activePending.entered && activePending.latestPos) {
                positionNewDraggedPart(activePending.latestPos, false, activePending.latestHoveredObject)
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

    function resolveTargetGroupForDrop(
        activeModel: Group,
        hoveredObject?: Object3D | null,
        preferredTargetGroup?: Group | null
    ): { targetGroup: Group; submodelName?: string; resolvedTarget?: DropInsertTargetResult } {
        const validHovered = hoveredObject && isObjectDescendantOrSelf(hoveredObject, activeModel)
            ? hoveredObject
            : null
        const validPreferred = preferredTargetGroup
            && preferredTargetGroup !== activeModel
            && isObjectDescendantOrSelf(preferredTargetGroup, activeModel)
            ? preferredTargetGroup
            : null
        const hoveredResolved = slotBundleRef.current?.resolveInsertParent?.(validHovered, activeModel)
            ?? resolveDropInsertTarget({ activeModel, hoveredObject: validHovered })
        if (preferredTargetGroup === activeModel) {
            return { targetGroup: activeModel, submodelName: undefined, resolvedTarget: hoveredResolved ?? undefined }
        }
        const resolved = validPreferred
            ? (
                slotBundleRef.current?.resolveInsertParent?.(validPreferred, activeModel)
                ?? resolveDropInsertTarget({ activeModel, hoveredObject: validPreferred })
            )
            : hoveredResolved
        let candidateGroup = resolved?.targetGroup
        if (!candidateGroup && resolved?.parentId) {
            const foundById = findEditableObjectById(activeModel, resolved.parentId)
            if (foundById instanceof Group) {
                candidateGroup = foundById
            }
        }
        if (!candidateGroup && validPreferred && isValidBrickInsertSubmodelGroup(validPreferred)) {
            candidateGroup = validPreferred
        }
        if (candidateGroup && candidateGroup !== activeModel && isObjectDescendantOrSelf(candidateGroup, activeModel)) {
            const rawSub = candidateGroup.userData?.['submodel']
            const submodelName = resolved?.submodelName
                || (typeof rawSub === 'string' && rawSub.trim().length > 0 ? rawSub.trim() : undefined)
                || (candidateGroup.name || undefined)
            return { targetGroup: candidateGroup, submodelName, resolvedTarget: resolved ?? undefined }
        }
        return { targetGroup: activeModel, submodelName: undefined, resolvedTarget: resolved ?? undefined }
    }

    function positionNewDraggedPart(pos: Vector3, finalizeDrop: boolean, hoveredObject?: Object3D) {
        const activeModel = modelRef.current
        const pending = pendingNewDragRef.current
        if (!isPartCreateRef.current || !activeModel) {
            return
        }

        if (pending) {
            pending.latestPos = pos.clone()
            pending.latestHoveredObject = hoveredObject
            if (finalizeDrop) {
                pending.dropped = true
            } else {
                pending.entered = true
            }
        }

        const resolvedTarget = resolveTargetGroupForDrop(activeModel, hoveredObject, pending?.preferredTargetGroup)

        if (!isPartInsertedRef.current) {
            const candidate = pending?.part || selectionRef.current.parts[0]
            if (!candidate) {
                return
            }
            candidate.userData['isTransientNewPart'] = true
            const targetGroup = !isObjectDescendantOrSelf(resolvedTarget.targetGroup, candidate)
                ? resolvedTarget.targetGroup
                : activeModel
            disposeOverlaySync(activeModel)
            setPartSelectionHighlight(candidate, true)
            targetGroup.add(candidate)
            alignPartOrientationToModel(candidate, targetGroup, activeModel)
            candidate.updateMatrixWorld(true)
            updateSelectionState(candidate, [candidate])
            updateOffsetFromSelection({ part: candidate, parts: [candidate] })
            isPartInsertedRef.current = true
            if (manipulatorRef.current) {
                manipulatorRef.current.visible = true
            }
        } else {
            for (const part of selectionRef.current.parts) {
                part.userData['isTransientNewPart'] = true
                const targetGroup = !isObjectDescendantOrSelf(resolvedTarget.targetGroup, part)
                    ? resolvedTarget.targetGroup
                    : activeModel
                if (part.parent !== targetGroup) {
                    activeModel.updateMatrixWorld(true)
                    targetGroup.add(part)
                    alignPartOrientationToModel(part, targetGroup, activeModel)
                    part.updateMatrixWorld(true)
                }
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
        if (!finalizeDrop && viewRef.current) {
            viewRef.current.scheduleBackgroundGridRefresh()
        } else {
            updateEditorGrid(activeModel)
        }
        if (boxRef.current) {
            updateBox(selectionRef.current, boxRef.current)
        }

        if (finalizeDrop && contextUser) {
            disposeOverlaySync(activeModel)
            isPartCreateRef.current = false
            pendingNewDragRef.current = null
            setIsDraggingNewPart(false)
            activeModel.updateMatrixWorld(true)
            for (const part of current.parts) {
                delete part.userData['isTransientNewPart']
                const pid = part.parent && part.parent !== activeModel && part.parent.userData?.['id']
                    ? String(part.parent.userData['id'])
                    : undefined
                if (pid) {
                    const docPartId = toDocumentPartId(String(part.userData['id'] || '')) || shortid()
                    part.userData['id'] = buildInstanceId(pid, docPartId)
                }
            }
            updateSelectionState(current.part, current.parts)
            const ops: AbstractOperation[] = current.parts.map(part => {
                const pid = part.parent && part.parent !== activeModel && part.parent.userData?.['id']
                    ? String(part.parent.userData['id'])
                    : undefined
                return new InsertOperation(
                    shortid(),
                    contextUser.userId,
                    null,
                    Date.now(),
                    [String(part.userData['id'])],
                    [part.name],
                    [getObjectMaterialCode(part)],
                    [part.position.clone()],
                    [part.rotation.clone()],
                    pid ? [pid] : undefined
                )
            })
            addOperations(ops)
            for (const part of current.parts) {
                const isSubmodelParent = Boolean(part.parent && part.parent !== activeModel)
                if (isSubmodelParent) {
                    const parentGroup = isSubmodelParent ? (part.parent as Group) : activeModel
                    const rawSub = isSubmodelParent ? parentGroup.userData?.['submodel'] : undefined
                    const submodelName = (typeof rawSub === 'string' && rawSub.trim().length > 0 ? rawSub.trim() : undefined)
                        || resolvedTarget.submodelName
                        || resolvedTarget.resolvedTarget?.submodelName
                        || (isSubmodelParent ? (parentGroup.name || undefined) : undefined)
                    slotBundleRef.current?.onPartInsertedIntoSubmodel?.({
                        part,
                        parentGroup,
                        submodelName,
                        resolvedTarget: resolvedTarget.resolvedTarget
                    })
                }
            }
            const primaryInserted = current.parts[current.parts.length - 1]
            const primaryInsertedId = primaryInserted ? String(primaryInserted.userData?.['id'] || '') : ''
            if (primaryInsertedId) {
                revealInsertedNode({ partId: primaryInsertedId })
            } else {
                openInspectorTab('tree')
            }
            viewRef.current?.focus()
        }
    }

    function onNewPartDragEnter(pos: Vector3, object?: Object3D) {
        positionNewDraggedPart(pos, false, object)
    }

    function onNewPartDrag(pos: Vector3, object?: Object3D) {
        positionNewDraggedPart(pos, false, object)
    }

    function onNewPartDrop(pos: Vector3, object?: Object3D) {
        positionNewDraggedPart(pos, true, object)
    }

    function onTouchPartDragStart(file: string) {
        beginNewPartCreation(file)
    }

    function onTouchPartDragMove(clientX: number, clientY: number) {
        const hit = viewRef.current?.getGridPositionAndHitAt(clientX, clientY)
        if (hit) {
            positionNewDraggedPart(hit.pos, false, hit.object)
        }
    }

    function onTouchPartDragEnd(clientX: number, clientY: number, committed: boolean) {
        const hit = committed ? viewRef.current?.getGridPositionAndHitAt(clientX, clientY) : null
        if (hit) {
            positionNewDraggedPart(hit.pos, true, hit.object)
        } else {
            onPartDragLeave()
        }
    }

    // Tap / Click-to-Place for Mobile & Desktop placement mode
    function onPlacementTap(pos: Vector3, hoveredObject?: Object3D): boolean {
        const activeModel = modelRef.current
        if (!activePlacementBlock || !activeModel || !contextUser) {
            return false
        }

        const preferredTargetGroup = resolveSelectedInsertGroup(activeModel, selectionRef.current)
        const file = `${activePlacementBlock}.dat`
        const colorCode = getSafeMaterialCode(selectedMaterial)
        if (partErrorRef.current) {
            partErrorRef.current = false
            setLoadError(undefined)
        }

        void parseLDrawModel(file, `1 ${colorCode} 0 0 0 1 0 0 0 1 0 0 0 1 ${file}`, undefined, false).then(parsedGroup => {
            if (modelRef.current !== activeModel) {
                disposeObjectResources(parsedGroup, collectProtectedEditorMaterials(availableMaterialsRef.current))
                return
            }
            const newPart = instantiateWrappedPart(parsedGroup, shortid(), file)
            disposeObjectResources(parsedGroup, collectProtectedEditorMaterials(availableMaterialsRef.current))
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

            const resolvedTarget = resolveTargetGroupForDrop(activeModel, hoveredObject, preferredTargetGroup)
            const targetGroup = resolvedTarget.targetGroup

            setPartSelectionHighlight(newPart, true)
            targetGroup.add(newPart)
            const pid = targetGroup !== activeModel && targetGroup.userData?.['id']
                ? String(targetGroup.userData['id'])
                : undefined
            if (pid) {
                const docPartId = toDocumentPartId(String(newPart.userData?.['id'] || '')) || shortid()
                newPart.userData['id'] = buildInstanceId(pid, docPartId)
            }
            if (targetGroup !== activeModel) {
                activeModel.updateMatrixWorld(true)
                const worldPos = activeModel.localToWorld(new Vector3(x, y, z))
                newPart.position.copy(targetGroup.worldToLocal(worldPos))
                alignPartOrientationToModel(newPart, targetGroup, activeModel)
            } else {
                newPart.position.set(x, y, z)
            }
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
                    [newPart.position.clone()],
                    [newPart.rotation.clone()],
                    pid ? [pid] : undefined
                )
            )
            addOperations(ops)
            const isSubmodelParent = targetGroup !== activeModel
            if (isSubmodelParent) {
                const rawSub = isSubmodelParent ? targetGroup.userData?.['submodel'] : undefined
                const submodelName = (typeof rawSub === 'string' && rawSub.trim().length > 0 ? rawSub.trim() : undefined)
                    || resolvedTarget.submodelName
                    || resolvedTarget.resolvedTarget?.submodelName
                    || (isSubmodelParent ? (targetGroup.name || undefined) : undefined)
                slotBundleRef.current?.onPartInsertedIntoSubmodel?.({
                    part: newPart,
                    parentGroup: targetGroup,
                    submodelName,
                    resolvedTarget: resolvedTarget.resolvedTarget
                })
            }
            const insertedTapPartId = String(newPart.userData?.['id'] || '')
            if (insertedTapPartId) {
                revealInsertedNode({ partId: insertedTapPartId }, { keepStageFocusOnCompact: true })
            } else if (!isCompactLayout || isHistoryOpenRef.current) {
                openInspectorTab('tree')
            } else {
                setHistoryTab('tree')
            }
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
            if (viewRef.current) {
                viewRef.current.scheduleBackgroundGridRefresh()
            } else {
                updateEditorGrid()
            }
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

    function applyClickSelection(
        part: Object3D | null,
        isCtrlPressed: boolean,
        options?: { revealInPartsTree?: boolean }
    ) {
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

        let addedSelectedPart: Object3D | null = null
        let removedSelectedPart = false

        if (part != null && isEditableModelObject(part) && part.userData?.['id']) {
            const existingIndex = nextParts.indexOf(part)
            if (existingIndex === -1) {
                nextParts.push(part)
                setPartSelectionHighlight(part, true)
                addedSelectedPart = part

                const mat = resolveBaseMaterial(part)
                if (mat) {
                    setSelectedMaterial(mat)
                }
            } else {
                nextParts.splice(existingIndex, 1)
                setPartSelectionHighlight(part, false)
                removedSelectedPart = true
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

        if (options?.revealInPartsTree && addedSelectedPart) {
            const selectedPartId = String(addedSelectedPart.userData['id'])
            const submodelName = addedSelectedPart.userData?.['isSubmodel']
                && typeof addedSelectedPart.userData?.['submodel'] === 'string'
                && addedSelectedPart.userData['submodel'].trim()
                ? addedSelectedPart.userData['submodel'].trim()
                : undefined
            revealInsertedNode(
                {
                    partId: selectedPartId,
                    ...(submodelName ? { submodelName } : {})
                },
                { keepStageFocusOnCompact: true }
            )
        } else if (part == null || removedSelectedPart || nextParts.length === 0) {
            setRevealedInsertedNode(null)
        }
    }

    function onClick(part: Object3D | null, _intersections: Intersection<Object3D<Event>>[], isCtrlPressed: boolean) {
        applyClickSelection(part, isCtrlPressed, { revealInPartsTree: true })
    }

    function onSelectGraphObject(graphNode: Object3D) {
        const activeModel = modelRef.current
        if (!activeModel) {
            return
        }
        if (graphNode === graphModel || graphNode === activeModel) {
            const idsBefore = selectionRef.current.parts.map(item => String(item.userData['id']))
            if (idsBefore.length !== 0 && contextUser) {
                addOperations([new SelectOperation(shortid(), contextUser.userId, null, Date.now(), [], idsBefore)])
            }
            unselect()
            isRootSelectedRef.current = true
            setIsRootSelected(true)
            return
        }
        const targetId = graphNode.userData?.['id']
        if (!targetId) {
            return
        }
        const realPart = findEditableObjectById(activeModel, String(targetId))
        if (realPart) {
            applyClickSelection(realPart, false)
            setRevealedInsertedNode(null)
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
                        markGhostMaterial(cloned)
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
                        markGhostMaterial(cloned)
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

    // Copy, Paste, Delete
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
            disposeObjectResources(prevCopied, collectProtectedEditorMaterials(availableMaterialsRef.current))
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
                const resolvedParentId = typeof resolvedParent.userData?.['id'] === 'string' && resolvedParent.userData['id']
                    ? String(resolvedParent.userData['id'])
                    : undefined
                if (resolvedParentId) {
                    const docPartId = toDocumentPartId(String(pasted.userData?.['id'] || '')) || shortid()
                    pasted.userData['id'] = buildInstanceId(resolvedParentId, docPartId)
                    if (pasted.userData?.['isSubmodel']) {
                        assignInstanceIds(pasted)
                    }
                }
                parentIds.push(resolvedParentId ?? meta?.parentId)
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

        const primaryId = primary ? String(primary.userData?.['id'] || '') : ''
        if (primaryId) {
            revealInsertedNode({ partId: primaryId })
        } else {
            openInspectorTab('tree')
        }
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
            disposeObjectResources(part, collectProtectedEditorMaterials(availableMaterialsRef.current))
        }

        updateSelectionState(undefined, [])
        setRevealedInsertedNode(null)
        isRootSelectedRef.current = false
        setIsRootSelected(false)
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
        if (saveOpen || confirmLeaveOpen) {
            return
        }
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
            if (isCompactLayout && (isHistoryOpen || isPaletteOpen)) {
                return
            }
            if (activePlacementBlock) {
                setActivePlacementBlock(undefined)
            } else if (selectionRef.current.parts.length > 0) {
                unselect()
            }
        }
    }

    const loadSceneDocument = React.useCallback(async (
        doc: CustomLDrawDocument,
        options?: { resetCamera?: boolean }
    ): Promise<boolean> => {
        const activeModel = modelRef.current
        if (!activeModel) {
            return false
        }
        unselect()
        const materials = availableMaterialsRef.current || []
        const group = await parseCustomLDrawModel(LDRAW_LOADER, loadMaterials(), JSON.stringify(doc))
        if (modelRef.current !== activeModel) {
            disposeReplayGroup(group, materials)
            return false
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
        return true
    }, [disposeOverlaySync, unselect, updateEditorGrid])

    const commitDocumentOperation = React.useCallback(async (
        doc: CustomLDrawDocument,
        operation: AbstractOperation,
        options?: { resetCamera?: boolean }
    ) => {
        if (isReadOnly) {
            return
        }
        const applied = await loadSceneDocument(doc, options)
        if (!applied) {
            return
        }
        addOperations([operation])
        bumpRevision()
    }, [addOperations, bumpRevision, isReadOnly, loadSceneDocument])

    const applyDisplayVisibility = React.useCallback((mutator: (activeModel: Group) => void) => {
        const activeModel = modelRef.current
        if (!activeModel) {
            return
        }
        disposeOverlaySync(activeModel)
        mutator(activeModel)
        activeModel.updateMatrixWorld(true)
        if (manipulatorRef.current) {
            const manipPos = getManipulatorPositionForParts(activeModel, selectionRef.current.parts)
            if (manipPos) {
                manipulatorRef.current.position.copy(manipPos)
                manipulatorRef.current.visible = true
            } else {
                manipulatorRef.current.visible = false
            }
        }
        if (boxRef.current) {
            updateBox(selectionRef.current, boxRef.current)
        }
        updateEditorGrid(activeModel)
        bumpRevision()
    }, [bumpRevision, disposeOverlaySync, updateEditorGrid])

    const openInspectorTab = React.useCallback((tabId: string) => {
        setHistoryTab(tabId)
        if (tabId !== 'tree') {
            setRevealedInsertedNode(null)
        }
        setIsHistoryOpen(true)
        if (isCompactLayout) {
            setIsPaletteOpen(false)
        }
    }, [isCompactLayout])

    const revealInsertedNode = React.useCallback((
        target: Omit<ModelGraphRevealTarget, 'nonce'>,
        options?: { keepStageFocusOnCompact?: boolean }
    ) => {
        revealNodeNonceRef.current += 1
        setRevealedInsertedNode({
            partId: target.partId ?? null,
            submodelName: target.submodelName ?? null,
            canonicalId: target.canonicalId ?? null,
            nonce: revealNodeNonceRef.current
        })
        const stayHiddenOnCompact = Boolean(
            isCompactLayout
            && !isHistoryOpenRef.current
            && (options?.keepStageFocusOnCompact ?? Boolean(activePlacementBlockRef.current))
        )
        if (stayHiddenOnCompact) {
            setHistoryTab('tree')
        } else {
            openInspectorTab('tree')
        }
    }, [isCompactLayout, openInspectorTab])

    const revealInsertedNodeFromBridge = React.useCallback((target: Omit<ModelGraphRevealTarget, 'nonce'>) => {
        revealInsertedNode(target)
    }, [revealInsertedNode])

    const handleHistoryTabChange = React.useCallback((tabId: string) => {
        setHistoryTab(tabId)
        if (tabId !== 'tree') {
            setRevealedInsertedNode(null)
        }
    }, [])

    const closeInspector = React.useCallback(() => {
        setIsHistoryOpen(false)
    }, [])

    const toggleInspectorTab = React.useCallback((tabId: string) => {
        if (isHistoryOpen && historyTab === tabId) {
            setIsHistoryOpen(false)
        } else {
            setHistoryTab(tabId)
            if (tabId !== 'tree') {
                setRevealedInsertedNode(null)
            }
            setIsHistoryOpen(true)
            if (isCompactLayout) {
                setIsPaletteOpen(false)
            }
        }
    }, [historyTab, isCompactLayout, isHistoryOpen])

    const openPaletteTab = React.useCallback((tabId: string) => {
        setPaletteTab(tabId)
        setIsPaletteOpen(true)
        if (isCompactLayout) {
            setIsHistoryOpen(false)
        }
    }, [isCompactLayout])

    const closePalette = React.useCallback(() => {
        setIsPaletteOpen(false)
    }, [])

    const togglePaletteTab = React.useCallback((tabId: string) => {
        if (isPaletteOpen && paletteTab === tabId) {
            setIsPaletteOpen(false)
        } else {
            setPaletteTab(tabId)
            setIsPaletteOpen(true)
            if (isCompactLayout) {
                setIsHistoryOpen(false)
            }
        }
    }, [isCompactLayout, isPaletteOpen, paletteTab])

    const selectPartByIdRef = React.useRef<(partId: string) => void>(() => undefined)
    selectPartByIdRef.current = (partId: string) => {
        const activeModel = modelRef.current
        if (!activeModel) {
            return
        }
        const found = findEditableObjectById(activeModel, partId)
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
        modelRevision: number
    }>({
        model: undefined,
        sig: '',
        effectiveIdx: -1,
        effectiveOpId: undefined,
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
        ) {
            const nextRev = prev.modelRevision + 1
            modelSigStateRef.current = {
                model,
                sig,
                effectiveIdx: effectiveOperationIndex,
                effectiveOpId,
                modelRevision: nextRev
            }
            return nextRev
        }
        return prev.modelRevision
    }, [effectiveOperationIndex, model, operations, revision])

    const modelColorCodes = React.useMemo(() => {
        void revision
        void modelRevision
        return collectModelColorCodes(model)
    }, [model, modelRevision, revision])

    const totalPendingCount = pendingOperationsCount
    const hasUnsavedChanges = !isReadOnly && totalPendingCount > 0

    const pendingLeaveProceedRef = React.useRef<(() => void) | null>(null)
    const leaveGuardRef = React.useRef<(proceed: () => void) => void>(proceed => {
        proceed()
    })

    React.useEffect(() => {
        onModelStateChange?.({
            productId,
            versionId,
            model,
            revision,
            modelRevision,
            hasUnsavedChanges,
            canCreateSimulation: hasEditPermission,
            versions,
            requestedVariantPreset: urlQuery.preset,
            requestedVariantView: urlQuery.view
        })
    }, [
        hasEditPermission,
        hasUnsavedChanges,
        model,
        modelRevision,
        onModelStateChange,
        productId,
        revision,
        urlQuery.preset,
        urlQuery.view,
        versionId,
        versions
    ])

    const handleSelectOperationFromBridge = React.useCallback((index: number) => {
        void handleJumpToOperation(index)
    }, [handleJumpToOperation])

    const handleOpenSnapshot = React.useCallback((targetVersionId: string) => {
        if (!targetVersionId || targetVersionId === versionId) {
            return
        }
        leaveGuardRef.current(() => {
            void push(`/products/${productId}/versions/${targetVersionId}/editor`)
        })
    }, [productId, push, versionId])

    const handleSelectSimulationFromDrawer = React.useCallback((item: SimulationListItem) => {
        simulationRequestNonceRef.current += 1
        setRequestedSimulation({ simulationId: item.id, nonce: simulationRequestNonceRef.current })
        openPaletteTab(FEM_SIMULATION_TAB_ID)
        slotBundleRef.current?.onSelectSimulation?.(item)
    }, [openPaletteTab])

    React.useEffect(() => {
        setRequestedSimulation(null)
    }, [productId])

    React.useEffect(() => {
        setRevealedInsertedNode(null)
    }, [productId, versionId])

    const handleDefaultReparentParts = React.useCallback((partIds: string[], targetSubmodelName: string | null) => {
        const activeModel = modelRef.current
        if (isReadOnly || !activeModel || !contextUser) {
            return
        }
        const normalizedIds = Array.from(new Set(partIds.filter(Boolean)))
        if (normalizedIds.length === 0) {
            return
        }

        let targetGroup: Group | null = activeModel
        if (targetSubmodelName !== null) {
            targetGroup = null
            const targetNorm = targetSubmodelName.trim().toLowerCase()
            activeModel.traverse(node => {
                if (targetGroup || !(node instanceof Group) || node === activeModel) {
                    return
                }
                const rawSub = typeof node.userData?.['submodel'] === 'string'
                    ? node.userData['submodel'].trim().toLowerCase()
                    : ''
                const rawName = node.name.trim().toLowerCase()
                if (rawSub === targetNorm || rawName === targetNorm) {
                    targetGroup = node
                }
            })
            if (!targetGroup) {
                return
            }
        }

        const ids: string[] = []
        const oldParentIds: (string | undefined)[] = []
        const newParentIds: (string | undefined)[] = []
        const oldPositions: Vector3[] = []
        const newPositions: Vector3[] = []
        const oldRotations: Euler[] = []
        const newRotations: Euler[] = []
        const newIds: string[] = []

        const resolvedTargetGroup = targetGroup
        const targetParentId = resolvedTargetGroup !== activeModel && typeof resolvedTargetGroup.userData?.['id'] === 'string'
            ? String(resolvedTargetGroup.userData['id'])
            : undefined

        disposeOverlaySync(activeModel)
        activeModel.updateMatrixWorld(true)

        for (const rawId of normalizedIds) {
            const obj = findEditableObjectById(activeModel, rawId)
            if (!obj || obj === activeModel) {
                continue
            }
            if (isObjectDescendantOrSelf(resolvedTargetGroup, obj) || obj.parent === resolvedTargetGroup) {
                continue
            }

            const oldId = typeof obj.userData?.['id'] === 'string' ? String(obj.userData['id']) : rawId
            const oldParentId = obj.parent && obj.parent !== activeModel && typeof obj.parent.userData?.['id'] === 'string'
                ? String(obj.parent.userData['id'])
                : undefined
            const oldPos = obj.position.clone()
            const oldRot = obj.rotation.clone()

            const worldMatrix = obj.matrixWorld.clone()
            resolvedTargetGroup.add(obj)
            resolvedTargetGroup.updateMatrixWorld(true)
            const localMatrix = resolvedTargetGroup.matrixWorld.clone().invert().multiply(worldMatrix)
            const newPos = new Vector3()
            const newQuat = new Quaternion()
            const newScale = new Vector3()
            localMatrix.decompose(newPos, newQuat, newScale)
            const newRot = new Euler().setFromQuaternion(newQuat, obj.rotation.order)

            obj.position.copy(newPos)
            obj.rotation.copy(newRot)

            const docId = toDocumentPartId(oldId) || oldId
            const computedNewId = targetParentId ? buildInstanceId(targetParentId, docId) : docId
            if (obj.userData?.['isSubmodel']) {
                obj.userData['id'] = computedNewId
                assignInstanceIds(obj, targetParentId ?? null)
            } else {
                obj.userData['id'] = computedNewId
            }

            ids.push(oldId)
            oldParentIds.push(oldParentId)
            newParentIds.push(targetParentId)
            oldPositions.push(oldPos)
            newPositions.push(newPos)
            oldRotations.push(oldRot)
            newRotations.push(newRot)
            newIds.push(computedNewId)
        }

        if (ids.length === 0) {
            return
        }

        activeModel.updateMatrixWorld(true)
        updateEditorGrid(activeModel)
        addOperations([
            new ReparentOperation(
                shortid(),
                contextUser.userId,
                null,
                Date.now(),
                ids,
                oldParentIds,
                newParentIds,
                oldPositions,
                newPositions,
                oldRotations,
                newRotations,
                newIds
            )
        ])
        if (newIds[0]) {
            revealInsertedNode({ partId: newIds[0] }, { keepStageFocusOnCompact: true })
        }
        bumpRevision()
    }, [addOperations, bumpRevision, contextUser, disposeOverlaySync, isReadOnly, revealInsertedNode, updateEditorGrid])

    React.useEffect(() => {
        if (paletteTab !== FEM_SIMULATION_TAB_ID) {
            setRequestedSimulation(null)
        }
    }, [paletteTab])

    const isInspectorOpen = isHistoryOpen
    const activeInspectorTab = isInspectorOpen ? historyTab : null
    const activePaletteTab = isPaletteOpen ? paletteTab : null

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
        activePaletteTab,
        isPaletteOpen,
        isCompactLayout,
        isReadOnly,
        versions,
        operations,
        effectiveOperationIndex,
        hasUnsavedChanges,
        canCreateSimulation: hasEditPermission,
        canComment,
        canModerateComments,
        currentUserId: contextUser?.userId,
        commitDocumentOperation,
        applyDisplayVisibility,
        reparentParts: handleDefaultReparentParts,
        clearSelection: unselect,
        selectPartById,
        openInspectorTab,
        revealInsertedNode: revealInsertedNodeFromBridge,
        toggleInspectorTab,
        closeInspector,
        openPaletteTab,
        togglePaletteTab,
        closePalette,
        resetCamera: resetEditorCamera,
        onSelectOperation: handleSelectOperationFromBridge,
        onOpenSnapshot: handleOpenSnapshot,
        requestedSimulation,
        requestedTab: urlQuery.tab,
        requestedVariantPreset: urlQuery.preset,
        requestedVariantView: urlQuery.view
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
        activePaletteTab,
        isPaletteOpen,
        isCompactLayout,
        isReadOnly,
        versions,
        operations,
        effectiveOperationIndex,
        hasUnsavedChanges,
        hasEditPermission,
        canComment,
        canModerateComments,
        contextUser?.userId,
        commitDocumentOperation,
        applyDisplayVisibility,
        handleDefaultReparentParts,
        unselect,
        selectPartById,
        openInspectorTab,
        revealInsertedNodeFromBridge,
        toggleInspectorTab,
        closeInspector,
        openPaletteTab,
        togglePaletteTab,
        closePalette,
        resetEditorCamera,
        handleSelectOperationFromBridge,
        handleOpenSnapshot,
        requestedSimulation,
        urlQuery.tab,
        urlQuery.preset,
        urlQuery.view
    ])

    const slotBundle = slotProvider ? slotProvider(slotBridge) : undefined
    slotBundleRef.current = slotBundle
    const resolvedHistoryTabs = React.useMemo(
        () => [...extraHistoryTabs, ...(slotBundle?.extraHistoryTabs || [])],
        [extraHistoryTabs, slotBundle?.extraHistoryTabs]
    )
    const resolvedPaletteTabs = React.useMemo(
        () => [...extraPaletteTabs, ...(slotBundle?.extraPaletteTabs || [])],
        [extraPaletteTabs, slotBundle?.extraPaletteTabs]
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
            const finalDescription = description.trim() || 'Build snapshot'
            const data = { baseVersionIds, major, minor, patch, description: finalDescription }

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
            try {
                await slotBundleRef.current?.onVersionSaved?.(newVers)
            } catch {
                // version snapshot already saved; keep simulation draft sync non-fatal
            }
            try {
                localStorage.removeItem(draftKey)
            } catch {
                // ignore storage cleanup errors
            }
            setDraftRecord(null)
            setAutoSaveStatus('idle')
            setContextVersion(newVers)
            await goBack()
        } catch (err) {
            setSaveError(err instanceof Error ? err.message : 'Failed to save version')
            setIsSaving(false)
        }
    }

    // Memoized ModelGraph proxy tree + selected paths + part name index
    const graphModel = React.useMemo(() => buildGraphProxyTree(model), [model, revision])

    const partNameIndex = React.useMemo(
        () => collectScenePartNameIndex(graphModel, buildPartNameIndex(operations)),
        [graphModel, operations]
    )

    const selectedGraphPaths = React.useMemo(() => {
        if (!graphModel) {
            return []
        }
        if (selection.parts.length === 0) {
            return isRootSelected ? ['0'] : []
        }
        return computeSelectedGraphPaths(
            graphModel,
            selection.parts.map(part => String(part.userData['id'] || '')).filter(Boolean)
        )
    }, [graphModel, isRootSelected, selection])

    const insertParentGraphPaths = React.useMemo(() => {
        if (!graphModel) {
            return []
        }
        const activeModel = modelRef.current
        if (isRootSelected) {
            return ['0']
        }
        if (activeModel && selection.parts.length > 0) {
            const insertGroup = resolveSelectedInsertGroup(activeModel, selection)
            if (insertGroup) {
                const groupId = String(insertGroup.userData?.['id'] || '')
                if (groupId) {
                    const paths = computeSelectedGraphPaths(graphModel, [groupId])
                    if (paths.length > 0) {
                        return paths
                    }
                }
            }
            return ['0']
        }
        if (slotBundle?.resolveInsertParent && activeModel) {
            const resolved = slotBundle.resolveInsertParent(null, activeModel)
            if (resolved?.parentId) {
                const paths = computeSelectedGraphPaths(graphModel, [resolved.parentId])
                if (paths.length > 0) {
                    return paths
                }
            }
            if (resolved?.priority === 'root' || resolved?.targetGroup === activeModel) {
                return ['0']
            }
        }
        return ['0']
    }, [graphModel, isRootSelected, selection, slotBundle])

    // Collapsible Sidebar Toggles
    function handleTogglePalette() {
        setIsPaletteOpen(prev => {
            const next = !prev
            if (isCompactLayout && next) {
                setIsHistoryOpen(false)
            }
            return next
        })
    }

    function handleToggleHistory() {
        setIsHistoryOpen(prev => {
            const next = !prev
            if (isCompactLayout && next) {
                setIsPaletteOpen(false)
            }
            return next
        })
    }

    function handleTogglePlacement(block: string) {
        if (isReadOnly) {
            return
        }
        setActivePlacementBlock(prev => {
            const next = prev === block ? undefined : block
            if (isCompactLayout && next) {
                setIsPaletteOpen(false)
            }
            return next
        })
    }

    const isAllowedModel = versionId === 'new' || (version && (version.modelType === 'ldr' || version.modelType === 'mpd' || version.modelType === 'ldraw-model'))

    const visibleOpsCount = operations.filter(op => op.type !== 'select').length
    const draftKey = `caddrive_editor_draft_${productId}_${versionId}`

    React.useEffect(() => {
        if (!isAllowedModel || isReadOnly) {
            setDraftRecord(null)
            return
        }
        try {
            const raw = localStorage.getItem(draftKey)
            if (!raw) {
                setDraftRecord(null)
                return
            }
            const parsed = JSON.parse(raw) as Partial<EditorDraftRecord>
            if (
                parsed
                && parsed.model
                && typeof parsed.savedAt === 'number'
                && Array.isArray(parsed.operations)
                && parsed.operations.length > 0
            ) {
                setDraftRecord(parsed as EditorDraftRecord)
            } else {
                localStorage.removeItem(draftKey)
                setDraftRecord(null)
            }
        } catch {
            setDraftRecord(null)
        }
    }, [draftKey, isAllowedModel, isReadOnly])

    React.useEffect(() => {
        if (!isAllowedModel || isReadOnly || !model || totalPendingCount <= 0) {
            return undefined
        }
        const pendingOps = operations.filter(
            (op, idx) => idx <= effectiveOperationIndex && op.versionId == null && op.type !== 'select'
        )
        if (pendingOps.length === 0) {
            return undefined
        }
        setAutoSaveStatus('saving')
        const timerId = window.setTimeout(() => {
            try {
                const serialized = serializeCustomLDrawGroup(model)
                const payload: EditorDraftRecord = {
                    savedAt: Date.now(),
                    description,
                    model: serialized,
                    pendingCount: pendingOps.length,
                    operations: pendingOps
                }
                localStorage.setItem(draftKey, JSON.stringify(payload))
                setDraftRecord(null)
                setAutoSaveStatus('saved')
            } catch {
                setAutoSaveStatus('idle')
            }
        }, 800)
        return () => window.clearTimeout(timerId)
    }, [description, draftKey, effectiveOperationIndex, isAllowedModel, isReadOnly, model, modelRevision, operations, totalPendingCount])

    React.useEffect(() => {
        if (!isAllowedModel || isReadOnly || totalPendingCount <= 0) {
            return undefined
        }
        const handleBeforeUnload = (event: BeforeUnloadEvent) => {
            event.preventDefault()
            event.returnValue = ''
        }
        window.addEventListener('beforeunload', handleBeforeUnload)
        return () => window.removeEventListener('beforeunload', handleBeforeUnload)
    }, [isAllowedModel, isReadOnly, totalPendingCount])

    const handleRestoreDraft = React.useCallback(async () => {
        if (!draftRecord || !modelRef.current || !contextUser) {
            return
        }
        const restoredOps = (await parseCustomLDrawDelta(JSON.stringify(draftRecord.operations)))
            .filter(op => op.type !== 'select')
        if (restoredOps.length === 0) {
            setDraftRecord(null)
            try {
                localStorage.removeItem(draftKey)
            } catch {
                // ignore storage errors
            }
            return
        }
        const doc: CustomLDrawDocument = Array.isArray(draftRecord.model)
            ? { version: 2, parts: draftRecord.model, submodels: [] }
            : draftRecord.model
        const applied = await loadSceneDocument(doc)
        if (!applied) {
            return
        }
        addOperations(restoredOps)
        bumpRevision()
        if (draftRecord.description && !description.trim()) {
            setDescription(draftRecord.description)
        }
        setDraftRecord(null)
        setAutoSaveStatus('restored')
    }, [addOperations, bumpRevision, contextUser, description, draftKey, draftRecord, loadSceneDocument])

    const handleDismissDraft = React.useCallback(() => {
        setDraftRecord(null)
        try {
            localStorage.removeItem(draftKey)
        } catch {
            // ignore storage errors
        }
    }, [draftKey])

    const navigateAway = React.useCallback(() => {
        if (typeof window !== 'undefined' && window.history.length <= 1) {
            void push(`/products/${productId}/versions`)
            return
        }
        void goBack()
    }, [goBack, productId, push])

    const workbench = useOptionalHeaderWorkbench()
    const setHasCenterContent = workbench?.setHasCenterContent
    const registerLeaveGuard = workbench?.registerLeaveGuard
    const centerSlotEl = workbench?.centerSlotEl ?? null

    leaveGuardRef.current = (proceed: () => void) => {
        if (!isReadOnly && totalPendingCount > 0) {
            pendingLeaveProceedRef.current = proceed
            setConfirmLeaveOpen(true)
            return
        }
        pendingLeaveProceedRef.current = null
        proceed()
    }

    React.useEffect(() => {
        setHasCenterContent?.(isAllowedModel)
        return () => {
            setHasCenterContent?.(false)
        }
    }, [setHasCenterContent, isAllowedModel])

    React.useEffect(() => {
        registerLeaveGuard?.(proceed => leaveGuardRef.current(proceed))
        return () => {
            registerLeaveGuard?.(null)
            pendingLeaveProceedRef.current = null
        }
    }, [registerLeaveGuard])

    const handleConfirmLeave = React.useCallback(() => {
        setConfirmLeaveOpen(false)
        const proceed = pendingLeaveProceedRef.current
        pendingLeaveProceedRef.current = null
        if (proceed) {
            proceed()
            return
        }
        navigateAway()
    }, [navigateAway])

    const handleDefaultInsertHierarchyNode = React.useCallback(async (request: ModelGraphInsertNodeRequest) => {
        const activeModel = modelRef.current
        if (isReadOnly || !activeModel || !contextUser) {
            return
        }
        const serialized = serializeCustomLDrawGroup(activeModel)
        const doc: CustomLDrawDocument = Array.isArray(serialized)
            ? { version: 2, parts: serialized, submodels: [] }
            : serialized
        const result = insertUvrHierarchyNode(doc, request)
        const patch = computeDocumentPatch(doc, result.document, [result.canonicalId, result.submodelName])
        await commitDocumentOperation(
            result.document,
            new SubmodelOperation(shortid(), contextUser.userId, null, Date.now(), 'insert', patch)
        )
        revealInsertedNode({
            partId: result.partId,
            submodelName: result.submodelName,
            canonicalId: result.canonicalId
        })
    }, [commitDocumentOperation, contextUser, isReadOnly, revealInsertedNode])

    const handleDefaultUpdateHierarchyNode = React.useCallback(async (request: ModelGraphUpdateNodeRequest) => {
        const activeModel = modelRef.current
        if (isReadOnly || !activeModel || !contextUser) {
            return
        }
        const serialized = serializeCustomLDrawGroup(activeModel)
        const doc: CustomLDrawDocument = Array.isArray(serialized)
            ? { version: 2, parts: serialized, submodels: [] }
            : serialized
        const result = applyModelGraphNodeUpdate(doc, request)
        if (result.changed) {
            const action = result.previousCanonicalId && result.canonicalId && result.previousCanonicalId !== result.canonicalId
                ? 'rename'
                : 'update'
            const patch = computeDocumentPatch(doc, result.document, [result.canonicalId, result.submodelName])
            await commitDocumentOperation(
                result.document,
                new SubmodelOperation(shortid(), contextUser.userId, null, Date.now(), action, patch)
            )
        }
    }, [commitDocumentOperation, contextUser, isReadOnly])

    if (!isAllowedModel) {
        return <LoadingView/>
    }

    const baseVersionLabel = version ? `${version.major}.${version.minor}.${version.patch}` : undefined
    const selectedLabel = selection.part?.name ? getPlainPartLabel(selection.part.name) : undefined
    const displayLevel = Math.abs(gridHeight) < 1e-6 ? 0 : Math.round(gridHeight * 100) / 100

    const headerToolbar = (
        <EditorToolbar
            embedded={true}
            className='editor-header-toolbar'
            canUndo={canUndo}
            canRedo={canRedo}
            canSave={!isReadOnly}
            pendingCount={totalPendingCount}
            autoSaveStatus={autoSaveStatus}
            onSave={() => {
                setSaveError(undefined)
                setSaveOpen(true)
            }}
            onUndo={() => {
                void handleUndo()
            }}
            onRedo={() => {
                void handleRedo()
            }}
            extraActions={resolvedToolbarActions}
        />
    )

    const leftSidebar = (
        <HistoryTreeDrawer
            isOpen={isHistoryOpen}
            docked={true}
            activeTab={historyTab}
            onTabChange={handleHistoryTabChange}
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
            insertParentGraphPaths={insertParentGraphPaths}
            onSelectGraphObject={onSelectGraphObject}
            extraTabs={resolvedHistoryTabs}
            branchedTimelines={branchedTimelines}
            onRestoreBranch={id => {
                void restoreBranchedTimeline(id)
            }}
            onDismissBranch={dismissBranchedTimeline}
            simulations={slotBundle?.simulations}
            currentVersionId={versionId}
            productId={productId}
            partNameIndex={partNameIndex}
            onSelectSimulation={handleSelectSimulationFromDrawer}
            isDrawerExpanded={slotBundle?.isDrawerExpanded}
            expandedFallback={localHistoryExpanded}
            onToggleDrawerExpanded={handleToggleHistoryExpanded}
            readOnly={isReadOnly}
            onReparentParts={slotBundle?.onReparentParts ?? (!isReadOnly ? handleDefaultReparentParts : undefined)}
            onInsertNode={slotBundle?.onInsertNode ?? (!isReadOnly ? handleDefaultInsertHierarchyNode : undefined)}
            onUpdateNode={slotBundle?.onUpdateNode ?? (!isReadOnly ? handleDefaultUpdateHierarchyNode : undefined)}
            focusedPartModuleId={slotBundle?.focusedPartModuleId}
            revealInsertedNode={revealedInsertedNode}
            onInspectUvrFeature={slotBundle?.onInspectUvrFeature}
            uvrVariantSelectionEnabled={slotBundle?.uvrVariantSelectionEnabled}
            namedVariants={slotBundle?.namedVariants}
            selectedVariantId={slotBundle?.selectedVariantId}
            onSelectNamedVariant={slotBundle?.onSelectNamedVariant}
            selectedFeatureIds={slotBundle?.selectedFeatureIds}
            activeFeatureIds={slotBundle?.activeFeatureIds}
            onToggleFeatureSelection={slotBundle?.onToggleFeatureSelection}
            onActivateFeatureSelection={slotBundle?.onActivateFeatureSelection}
            canSaveCurrentVariant={slotBundle?.canSaveCurrentVariant}
            onSaveCurrentVariant={slotBundle?.onSaveCurrentVariant}
            onDeleteNamedVariant={slotBundle?.onDeleteNamedVariant}
            uvrFeatureOptions={slotBundle?.uvrFeatureOptions}
            constraintViolations={slotBundle?.constraintViolations}
            onInsertConstraint={slotBundle?.onInsertConstraint}
            onUpdateConstraint={slotBundle?.onUpdateConstraint}
            onRemoveConstraint={slotBundle?.onRemoveConstraint}
            onFocusFeature={slotBundle?.onFocusFeature}
        />
    )

    const rightSidebar = (
        <PartPaletteDrawer
            isOpen={isPaletteOpen}
            docked={true}
            activeTab={paletteTab}
            onTabChange={setPaletteTab}
            extraTabs={resolvedPaletteTabs}
            readOnly={isReadOnly}
            selectedPartName={selection.part?.name}
            activePlacementBlock={activePlacementBlock}
            availableMaterials={availableMaterials}
            modelColorCodes={modelColorCodes}
            selectedMaterial={selectedMaterial}
            onSelectColor={onColorChanged}
            onNewPartDragStart={onNewPartDragStart}
            onNewPartDragEnd={onNewPartDragEnd}
            onTouchPartDragStart={onTouchPartDragStart}
            onTouchPartDragMove={onTouchPartDragMove}
            onTouchPartDragEnd={onTouchPartDragEnd}
            onTogglePlacement={handleTogglePlacement}
            isExpanded={isPaletteExpanded}
            onToggleExpanded={() => setIsPaletteExpanded(prev => !prev)}
            onClose={() => setIsPaletteOpen(false)}
        />
    )

    const bottomBar = (
        <EditorBottomToolbar
            embedded={true}
            isHistoryOpen={isHistoryOpen}
            isPaletteOpen={isPaletteOpen}
            visibleOpsCount={visibleOpsCount}
            displayLevel={displayLevel}
            activePlacementBlock={activePlacementBlock}
            onToggleHistory={handleToggleHistory}
            onTogglePalette={handleTogglePalette}
            onGridUp={() => setGridHeight(prev => prev + 1)}
            onGridDown={() => setGridHeight(prev => prev - 1)}
            onResetGrid={() => setGridHeight(0)}
            onResetCamera={() => viewRef.current?.resetCamera()}
            onCancelPlacement={() => setActivePlacementBlock(undefined)}
        />
    )

    const overlay = (
        <>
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
            <ConfirmDialog
                open={confirmLeaveOpen}
                onClose={() => {
                    pendingLeaveProceedRef.current = null
                    setConfirmLeaveOpen(false)
                }}
                onConfirm={handleConfirmLeave}
                tone='danger'
                title='Leave 3D editor?'
                message='You have unsaved changes. Leave the 3D editor anyway?'
                confirmLabel='Leave anyway'
                cancelLabel='Stay'
            />
            {centerSlotEl ? createPortal(headerToolbar, centerSlotEl) : null}
        </>
    )

    const draftBannerMessage = draftRecord
        ? `Unsaved local draft found (${draftRecord.pendingCount} change${draftRecord.pendingCount === 1 ? '' : 's'}).`
        : ''

    return (
        <BorderLayout
            className='product-version-editor'
            bottomClassName='editor-bottom-bar'
            bottomAriaLabel='Model editor bottom toolbar'
            leftAriaLabel='Steps and parts sidebar'
            rightAriaLabel={resolvedPaletteTabs.length > 0 ? 'Bricks and simulations sidebar' : 'Bricks palette sidebar'}
            centerAriaLabel='3D model editor viewport'
            isCompact={isCompactLayout}
            leftOpen={isHistoryOpen}
            rightOpen={isPaletteOpen}
            leftExpanded={Boolean(slotBundle?.isDrawerExpanded ?? localHistoryExpanded)}
            rightExpanded={isPaletteExpanded}
            leftSize='standard'
            rightSize='standard'
            rightPassthrough={isDraggingNewPart}
            onBackdropClick={() => {
                setIsHistoryOpen(false)
                setIsPaletteOpen(false)
            }}
            onKeyDown={onKeyDown}
            leftSidebar={leftSidebar}
            rightSidebar={rightSidebar}
            bottomBar={bottomBar}
            overlay={overlay}
        >
            <div className='editor-stage-area'>
                {isReadOnly && (
                    <div className='editor-auth-banner' role='status'>
                        {!contextUser ? (
                            <>
                                <span
                                    className='editor-auth-message'
                                    title='Read-only preview — Sign in to edit parts, colors, and save changes.'
                                >
                                    Read-only preview — Sign in to edit parts, colors, and save changes.
                                </span>
                                <NavLink
                                    to={{ pathname: '/auth/email', state: buildModalLinkState(location) }}
                                    className='button fill green editor-auth-cta'
                                >
                                    Sign in to edit
                                </NavLink>
                            </>
                        ) : (
                            <span
                                className='editor-auth-message'
                                title='Read-only preview — Manager or engineer membership is required to edit this product.'
                            >
                                Read-only preview — Manager or engineer membership is required to edit this product.
                            </span>
                        )}
                    </div>
                )}
                {!isReadOnly && draftRecord && (
                    <div className='editor-draft-banner' role='status'>
                        <span
                            className='editor-draft-message'
                            title={draftBannerMessage}
                        >
                            {draftBannerMessage}
                        </span>
                        <div className='editor-draft-actions'>
                            <button
                                type='button'
                                className='button fill blue editor-draft-btn'
                                onClick={() => {
                                    void handleRestoreDraft()
                                }}
                            >
                                Restore Draft
                            </button>
                            <button
                                type='button'
                                className='button stroke gray editor-draft-btn'
                                onClick={handleDismissDraft}
                            >
                                Dismiss
                            </button>
                        </div>
                    </div>
                )}
                <div className='model editor-stage'>
                    {model && isModelReady && slotBundle?.stageStatusPill}
                    {model && isModelReady ? (
                        <ModelView3D
                            ref={viewRef}
                            model={model}
                            compareModel={slotBundle?.compareModel}
                            splitRatio={slotBundle?.splitRatio}
                            update={cameraResetKey}
                            gridRevision={gridRevision}
                            gridWorldY={gridHeight * GRIDLOCK.y}
                            highlighted={slotBundle?.highlightedPaths}
                            marked={slotBundle?.markedPaths}
                            preserveOriginalOnMarked={slotBundle?.preserveOriginalOnMarked}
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
                    ) : !loadError ? (
                        <div className='editor-stage-loading' role='status' aria-live='polite'>
                            <img src={LoadIcon} className='icon medium animation spin' alt=''/>
                            <span>Loading 3D workspace...</span>
                        </div>
                    ) : null}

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
                </div>
            </div>
        </BorderLayout>
    )
}

const ProductVersionEditorWithDefaultFem: React.FC<ProductVersionEditorProps> = props => {
    const [editorState, setEditorState] = React.useState<{
        productId: string
        versionId: string
        model: Group | undefined
        modelRevision: number
        hasUnsavedChanges: boolean
        canCreateSimulation: boolean
    }>({
        productId: '',
        versionId: '',
        model: undefined,
        modelRevision: 0,
        hasUnsavedChanges: false,
        canCreateSimulation: false
    })

    const handleModelStateChange = React.useCallback((next: EditorModelState) => {
        setEditorState(prev => (
            prev.productId === next.productId
            && prev.versionId === next.versionId
            && prev.model === next.model
            && prev.modelRevision === next.modelRevision
            && prev.hasUnsavedChanges === next.hasUnsavedChanges
            && prev.canCreateSimulation === next.canCreateSimulation
                ? prev
                : {
                    productId: next.productId,
                    versionId: next.versionId,
                    model: next.model,
                    modelRevision: next.modelRevision,
                    hasUnsavedChanges: next.hasUnsavedChanges,
                    canCreateSimulation: next.canCreateSimulation
                }
        ))
    }, [])

    const femSimulation = useFemSimulation({
        model: editorState.model,
        revision: editorState.modelRevision
    })

    const modelSimulations = useModelSimulations(editorState.productId, editorState.versionId, {
        hasUnsavedModelChanges: editorState.hasUnsavedChanges,
        canCreateSimulation: editorState.canCreateSimulation
    })

    const { extraToolbarActions, extraSelectionActions, onModelStateChange } = props

    const defaultSlotProvider = React.useCallback((bridge: EditorSlotBridge): EditorSlotBundle => {
        const femBundle = buildFemEditorSlotBundle(bridge, femSimulation, modelSimulations)
        return {
            extraPaletteTabs: femBundle.extraPaletteTabs,
            extraToolbarActions,
            extraSelectionActions: (femBundle.extraSelectionActions || extraSelectionActions) ? (
                <>
                    {femBundle.extraSelectionActions}
                    {extraSelectionActions}
                </>
            ) : undefined,
            highlightedPaths: femBundle.highlightedPaths,
            simulations: femBundle.simulations,
            onSelectSimulation: femBundle.onSelectSimulation,
            onPrepareSave: femBundle.onPrepareSave,
            onVersionSaved: femBundle.onVersionSaved,
            onDisposeOverlay: femBundle.onDisposeOverlay
        }
    }, [extraSelectionActions, extraToolbarActions, femSimulation, modelSimulations])

    const handleCombinedStateChange = React.useCallback((next: EditorModelState) => {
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
