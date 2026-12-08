import * as React from 'react'

import { Box3, BoxGeometry, BoxHelper, BufferGeometry, EdgesGeometry, Event, GridHelper, Group, InstancedMesh, Intersection, LineBasicMaterial, LineSegments, Material, Matrix4, Mesh, MeshStandardMaterial, Object3D, PerspectiveCamera, Raycaster, Scene, Vector2, Vector3, WebGLRenderer } from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls'

import { getOriginalMaterial, isConditionalLineMaterial, isConditionalLineSegments, isEditableModelObject, isSharedLDrawMaterial, setOriginalMaterial } from 'productboard-ldraw'

import { getInitialResolvedTheme, ResolvedTheme } from '../../contexts/Theme'
import { getEditorBoxColor, syncEditorSceneTheme } from '../../functions/editor'
import { FEM_OVERLAY_GROUP_NAME, getGhostBaseMaterial, isGhostMaterial, resolveNonGhostMaterial, syncFemOverlayTheme } from '../../functions/femOverlay'
import {
    applyCameraResetToBox,
    COMPARE_OUTLINE_GROUP_NAME,
    computeModelContentBox,
    isCompareOutlineObject,
    isDynamicGridObject,
    isFiniteBox,
    removeLegacyGridHelpers,
    resetOrbitControls
} from '../../functions/modelFraming'
import { buildDynamicGridGroup, computeDynamicGridSpec, disposeDynamicGridGroup, DynamicGridSpec } from '../../functions/modelGrid'
import { CompareDiffPartRole, CompareDisplayMode } from '../../functions/modelTreeDiff'
import { comparePath } from '../../functions/path'
import { initializeCamera, initializeOrbit, initializeRenderer, initializeScene, syncSceneLightingTheme } from '../../functions/render'
import {
    buildVariantCollageOverlay,
    computeCollageCameraPlacement,
    disposeVariantCollageOverlay,
    getVariantCollageBoxBounds,
    getVariantCollageOverlayColor,
    isVariantCollageGroup,
    isVariantCollageOverlay,
    ProjectedVariantLabelInput,
    resolveVariantLabelPositions,
    updateVariantCollageOverlayColor,
    VariantCollageBoxBounds
} from '../../functions/variantCollage'
import { syncLoaderTheme } from '../../loaders/loaderTheme'

const THRESHOLD = 3

const noopSelectionBoxRaycast = () => {
    // Non-interactive selection bounding-box overlay
}

function resolveObjectByScenePath(root: Object3D | undefined, path: string): Object3D | null {
    if (!root || !path) {
        return null
    }
    const parts = path.split('-')
    if (parts[0] !== '0') {
        return null
    }
    let current: Object3D = root
    for (let i = 1; i < parts.length; i++) {
        const idx = Number(parts[i])
        if (!Number.isInteger(idx) || idx < 0 || idx >= current.children.length) {
            return null
        }
        current = current.children[idx]
    }
    return current
}

function resolveObjectsByScenePaths(root: Object3D | undefined, paths: string[] | undefined): Object3D[] {
    if (!root || !paths || paths.length === 0) {
        return []
    }
    const result: Object3D[] = []
    const seen = new Set<Object3D>()
    for (const path of paths) {
        const obj = resolveObjectByScenePath(root, path)
        if (obj && !seen.has(obj)) {
            seen.add(obj)
            result.push(obj)
        }
    }
    return result
}

type HighlightRole = 'both' | 'highlighted' | 'marked' | 'ghost'

const HIGHLIGHT_COLORS: Record<ResolvedTheme, Record<HighlightRole, number>> = {
    light: {
        both: 0x2563eb,
        highlighted: 0xef4444,
        marked: 0x16a34a,
        ghost: 0xe2e8f0
    },
    dark: {
        both: 0x60a5fa,
        highlighted: 0xf87171,
        marked: 0x4ade80,
        ghost: 0x94a3b8
    }
}

const COMPARE_TRANSPARENT_MESH_OPACITY = 0.16
const COMPARE_TRANSPARENT_LINE_OPACITY = 0.35
const COMPARE_OUTLINE_EDGE_THRESHOLD_DEG = 35

type CompareDiffAccentRole = Exclude<CompareDiffPartRole, 'unchanged'>

const COMPARE_DIFF_COLORS: Record<ResolvedTheme, Record<CompareDiffAccentRole, number> & { outline: number }> = {
    light: {
        'only-a': 0x2563eb,
        'only-b': 0x16a34a,
        modified: 0xd97706,
        outline: 0x475569
    },
    dark: {
        'only-a': 0x60a5fa,
        'only-b': 0x4ade80,
        modified: 0xf59e0b,
        outline: 0x94a3b8
    }
}

interface ClientPoint {
    clientX: number
    clientY: number
}

interface Props {
    model: Group
    compareModel?: Group
    splitRatio?: number
    update?: number
    gridRevision?: number
    gridWorldY?: number
    showBackgroundGrid?: boolean
    highlighted?: string[]
    marked?: string[]
    selected?: string[]
    compareSelected?: string[]
    preserveOriginalOnMarked?: boolean
    compareDisplayMode?: CompareDisplayMode
    compareRoleMap?: Record<string, CompareDiffPartRole>
    compareCompareRoleMap?: Record<string, CompareDiffPartRole>
    /** Merge: Rollenfarben auch im Modus 'normal' anwenden (Default false → Compare unverändert). */
    compareColorInNormal?: boolean
    /** Merge „Real colors“: geänderte Teile behalten Originalmaterial; nur unveränderte werden transparent/outline. */
    compareKeepChangedColors?: boolean

    onMouseOver?: (object: Object3D, intersections: Intersection<Object3D<Event>>[]) => void
    onMouseOut?: (object: Object3D, intersections: Intersection<Object3D<Event>>[]) => void

    onClick?: (object: Object3D, intersections: Intersection<Object3D<Event>>[], isCtrlPressed: boolean) => void

    onKeyDown?: (event: React.KeyboardEvent) => void

    onPartDragStart?: (object: Object3D, intersections: Intersection<Object3D<Event>>[], pos: Vector3) => void
    onPartDrag?: (pos: Vector3) => void
    onPartDrop?: (pos: Vector3) => void
    onPartDropLeave?: () => void

    onAxisDragStart?: (pos: Vector3, axis: string) => void
    onAxisDrag?: (pos: Vector3, axis: string) => void
    onAxisDrop?: (pos: Vector3, axis: string) => void

    onNewPartDragEnter?: (pos: Vector3, object?: Object3D, intersections?: Intersection<Object3D<Event>>[]) => void
    onNewPartDrag?: (pos: Vector3, object?: Object3D, intersections?: Intersection<Object3D<Event>>[]) => void
    onNewPartDrop?: (pos: Vector3, object?: Object3D, intersections?: Intersection<Object3D<Event>>[]) => void
    onNewPartDragLeave?: () => void

    placementActive?: boolean
    onPlacementHover?: (pos: Vector3, object?: Object3D, intersections?: Intersection<Object3D<Event>>[]) => void
    onPlacementTap?: (pos: Vector3, object?: Object3D, intersections?: Intersection<Object3D<Event>>[]) => boolean | void

    partReferenceDragEnabled?: boolean
    partReferenceDragMode?: boolean
    onPartReferenceDragStart?: (object: Object3D, point: { clientX: number; clientY: number }) => void
    onPartReferenceDragMove?: (object: Object3D, point: { clientX: number; clientY: number }) => void
    onPartReferenceDragEnd?: (object: Object3D, point: { clientX: number; clientY: number }, cancelled: boolean) => void
}

export class ModelView3D extends React.Component<Props> {

    // Fields

    private div: React.RefObject<HTMLDivElement>

    private update: number
    private scene: Scene
    private camera: PerspectiveCamera
    private renderer: WebGLRenderer
    private orbit: OrbitControls
    private raycaster: Raycaster
    private resizeObserver?: ResizeObserver
    private themeObserver?: MutationObserver
    private currentTheme: ResolvedTheme = getInitialResolvedTheme()
    private modelAnchor?: Group
    private mountedModel?: Group
    private modelVariantOverlay?: Group
    private modelSelectionBox?: BoxHelper
    private modelGridGroup?: Group
    private modelGridSpec?: DynamicGridSpec
    private compareAnchor?: Group
    private mountedCompareModel?: Group
    private compareVariantOverlay?: Group
    private compareSelectionBox?: BoxHelper
    private compareGridGroup?: Group
    private compareGridSpec?: DynamicGridSpec
    private scratchSelectionMesh?: Mesh
    private pendingGridFrame?: number
    private pendingGridUsesTimeout = false
    private modelGridWorldY = 0
    private lastGridRevision?: number
    private lastGridWorldY?: number
    private lastShowBackgroundGrid?: boolean
    private ownedMaterials = new WeakSet<Material>()

    private modelLabelsLayerRef = React.createRef<HTMLDivElement>()
    private compareLabelsLayerRef = React.createRef<HTMLDivElement>()
    private modelLabelEls: Array<HTMLSpanElement | null> = []
    private compareLabelEls: Array<HTMLSpanElement | null> = []
    private modelVariantBounds: VariantCollageBoxBounds[] = []
    private compareVariantBounds: VariantCollageBoxBounds[] = []
    private labelProjectionVec = new Vector3()
    private hasUserInteractedWithCamera = false
    private lastCanvasWidth = 0
    private lastCanvasHeight = 0
    private lastPixelRatio = 0
    private lastSplitRatio: number | undefined
    private modelCompareOutlineGroup?: Group
    private compareCompareOutlineGroup?: Group
    private lastCompareDisplayMode?: CompareDisplayMode
    private lastCompareColorFlags?: string
    private lastCompareRoleMap?: Record<string, CompareDiffPartRole>
    private lastCompareCompareRoleMap?: Record<string, CompareDiffPartRole>
    private needsOriginalThemeSyncOnCompareRevert = false

    private handleOrbitStart = () => {
        this.hasUserInteractedWithCamera = true
    }

    private position_start: ClientPoint
    private position_end: ClientPoint
    private multiTouch = false
    private activePointerId: number | null = null
    private activePointers = new Map<number, ClientPoint>()
    private activeTouchPointerIds = new Set<number>()

    private intersections: Intersection<Object3D<Event>>[] = []
    private hovered: Object3D
    private referenceDragCandidate: Object3D | null = null
    private referenceDragActive = false

    // Constructor

    constructor(props: Props) {
        super(props)
        // Create
        this.div = React.createRef()
        // Bind
        this.resize = this.resize.bind(this)

        this.handleKeyDown = this.handleKeyDown.bind(this)

        this.handlePointerMove = this.handlePointerMove.bind(this)
        this.handlePointerLeave = this.handlePointerLeave.bind(this)
        this.handleTouchEndPrevent = this.handleTouchEndPrevent.bind(this)

        this.handlePointerDownCapture = this.handlePointerDownCapture.bind(this)
        this.handlePointerMoveWindow = this.handlePointerMoveWindow.bind(this)
        this.handlePointerEndWindow = this.handlePointerEndWindow.bind(this)
        this.handlePointerCancelWindow = this.handlePointerCancelWindow.bind(this)

        this.handleDragEnter = this.handleDragEnter.bind(this)
        this.handleDragOver = this.handleDragOver.bind(this)
        this.handleDragLeave = this.handleDragLeave.bind(this)
        this.handleDrop = this.handleDrop.bind(this)

        this.paint = this.paint.bind(this)
    }

    // Override

    override componentDidMount() {
        const container = this.div.current
        const width = container.offsetWidth
        const height = container.offsetHeight
        const aspect = width > 0 && height > 0 ? width / height : 1

        // Scene
        this.currentTheme = getInitialResolvedTheme()
        this.scene = initializeScene(this.currentTheme)
        if (this.scene.children.length > 0) {
            const placeholder = this.scene.children[this.scene.children.length - 1]
            if (placeholder && placeholder.type === 'Object3D' && !(placeholder instanceof Mesh) && !placeholder.name) {
                this.scene.remove(placeholder)
            }
        }
        this.modelAnchor = new Group()
        this.modelAnchor.name = '__model_anchor__'
        this.modelAnchor.userData['isModelAnchor'] = true
        this.scene.add(this.modelAnchor)
        this.compareAnchor = new Group()
        this.compareAnchor.name = '__compare_anchor__'
        this.compareAnchor.userData['isModelAnchor'] = true
        this.compareAnchor.visible = false
        this.scene.add(this.compareAnchor)
        // Camera
        this.camera = initializeCamera(aspect)
        // Renderer
        this.renderer = initializeRenderer(width > 0 ? width : 1, height > 0 ? height : 1, this.paint)
        // Orbit
        this.orbit = initializeOrbit(this.camera, this.renderer)
        this.orbit.addEventListener('start', this.handleOrbitStart)
        this.lastCanvasWidth = width > 0 ? width : 0
        this.lastCanvasHeight = height > 0 ? height : 0
        this.lastPixelRatio = typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1
        // Raycaster
        this.raycaster = new Raycaster()
        // Append
        container.appendChild(this.renderer.domElement)
        // Listen
        window.addEventListener('resize', this.resize)
        window.addEventListener('pointermove', this.handlePointerMoveWindow)
        window.addEventListener('pointerup', this.handlePointerEndWindow)
        window.addEventListener('pointercancel', this.handlePointerCancelWindow)
        container.addEventListener('pointerdown', this.handlePointerDownCapture, { capture: true })
        if (typeof ResizeObserver !== 'undefined') {
            this.resizeObserver = new ResizeObserver(() => this.resize())
            this.resizeObserver.observe(container)
        }
        if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined' && document.documentElement) {
            this.themeObserver = new MutationObserver(() => {
                const nextTheme = getInitialResolvedTheme()
                if (nextTheme !== this.currentTheme) {
                    this.applyThemeUpdate(nextTheme)
                }
            })
            this.themeObserver.observe(document.documentElement, {
                attributes: true,
                attributeFilter: ['data-theme']
            })
        }
        // Reload
        const didPaint = this.reload()
        if (!didPaint) {
            this.paint()
        }
    }

    override componentDidUpdate() {
        this.reload()
    }

    override componentWillUnmount() {
        const activeModel = this.mountedModel || this.props.model
        const activeCompareModel = this.mountedCompareModel || this.props.compareModel

        // Revert material (LIFO: select -> compareDiff -> highlight)
        if (this.select_cache) {
            if (activeModel) {
                this.revertSelect(activeModel)
            }
            if (activeCompareModel) {
                this.revertSelect(activeCompareModel)
            }
            this.select_cache = undefined
        }
        if (this.compareDiff_cache) {
            if (activeModel) {
                this.revertCompareDiff(activeModel)
            }
            if (activeCompareModel) {
                this.revertCompareDiff(activeCompareModel)
            }
            this.compareDiff_cache = undefined
        }
        this.disposeCompareOutlineGroup(this.modelCompareOutlineGroup)
        this.modelCompareOutlineGroup = undefined
        this.disposeCompareOutlineGroup(this.compareCompareOutlineGroup)
        this.compareCompareOutlineGroup = undefined
        if (this.highlight_cache && activeModel) {
            this.revertHighlight(activeModel)
            this.highlight_cache = undefined
        }
        if (this.modelSelectionBox) {
            this.modelSelectionBox.parent?.remove(this.modelSelectionBox)
            this.modelSelectionBox.dispose()
            this.modelSelectionBox = undefined
        }
        if (this.compareSelectionBox) {
            this.compareSelectionBox.parent?.remove(this.compareSelectionBox)
            this.compareSelectionBox.dispose()
            this.compareSelectionBox = undefined
        }
        if (this.scratchSelectionMesh) {
            this.scratchSelectionMesh.geometry?.dispose()
            const scratchMat = this.scratchSelectionMesh.material
            if (Array.isArray(scratchMat)) {
                scratchMat.forEach(mat => mat.dispose())
            } else {
                scratchMat?.dispose()
            }
            this.scratchSelectionMesh = undefined
        }
        if (this.modelVariantOverlay) {
            disposeVariantCollageOverlay(this.modelVariantOverlay)
            this.modelVariantOverlay = undefined
        }
        if (this.modelGridGroup) {
            disposeDynamicGridGroup(this.modelGridGroup)
            this.modelGridGroup = undefined
        }
        this.cancelPendingBackgroundGridRefresh()
        this.modelGridSpec = undefined
        if (this.mountedModel && this.modelAnchor) {
            this.modelAnchor.remove(this.mountedModel)
        }
        this.mountedModel = undefined
        if (this.compareVariantOverlay) {
            disposeVariantCollageOverlay(this.compareVariantOverlay)
            this.compareVariantOverlay = undefined
        }
        if (this.compareGridGroup) {
            disposeDynamicGridGroup(this.compareGridGroup)
            this.compareGridGroup = undefined
        }
        this.compareGridSpec = undefined
        if (this.mountedCompareModel && this.compareAnchor) {
            this.compareAnchor.remove(this.mountedCompareModel)
        }
        this.mountedCompareModel = undefined

        // Resize & pointer listeners
        window.removeEventListener('resize', this.resize)
        window.removeEventListener('pointermove', this.handlePointerMoveWindow)
        window.removeEventListener('pointerup', this.handlePointerEndWindow)
        window.removeEventListener('pointercancel', this.handlePointerCancelWindow)
        if (this.div.current) {
            this.div.current.removeEventListener('pointerdown', this.handlePointerDownCapture, { capture: true })
        }
        if (this.resizeObserver) {
            this.resizeObserver.disconnect()
            this.resizeObserver = undefined
        }
        if (this.themeObserver) {
            this.themeObserver.disconnect()
            this.themeObserver = undefined
        }
        this.activePointers.clear()
        this.activeTouchPointerIds.clear()
        this.activePointerId = null

        // Orbit & Renderer
        if (this.orbit) {
            this.orbit.removeEventListener('start', this.handleOrbitStart)
            this.orbit.dispose()
        }
        if (this.renderer) {
            this.renderer.setAnimationLoop(null)
            this.renderer.dispose()
            this.renderer.forceContextLoss()
        }

        // Remove all active WebGL DOM elements
        if (this.div.current) {
            while (this.div.current.childElementCount > 0) {
                this.div.current.removeChild(this.div.current.lastChild)
            }
        }
    }

    override render() {
        this.modelVariantBounds = getVariantCollageBoxBounds(this.props.model)
        this.compareVariantBounds = getVariantCollageBoxBounds(this.props.compareModel)
        this.modelLabelEls.length = this.modelVariantBounds.length
        this.compareLabelEls.length = this.compareVariantBounds.length
        const isCompareActive = Boolean(this.props.compareModel)

        return (
            <div className="widget model_view_3d" tabIndex={0} onKeyDown={this.handleKeyDown} onPointerMove={this.handlePointerMove} onPointerLeave={this.handlePointerLeave} onTouchEnd={this.handleTouchEndPrevent} onDragEnter={this.handleDragEnter} onDragOver={this.handleDragOver} onDragLeave={this.handleDragLeave} onDrop={this.handleDrop} ref={this.div}>
                {this.modelVariantBounds.length > 0 && (
                    <div
                        className={`model-variant-labels${isCompareActive ? ' compare-a' : ''}`}
                        ref={this.modelLabelsLayerRef}
                        aria-hidden="true"
                    >
                        {this.modelVariantBounds.map((bounds, idx) => (
                            <span
                                key={`${bounds.id}:${bounds.name}:${idx}`}
                                className="model-variant-label"
                                data-variant-name={bounds.name}
                                ref={el => { this.modelLabelEls[idx] = el }}
                            >
                                {bounds.displayName}
                            </span>
                        ))}
                    </div>
                )}
                {this.compareVariantBounds.length > 0 && (
                    <div
                        className="model-variant-labels compare-b"
                        ref={this.compareLabelsLayerRef}
                        aria-hidden="true"
                    >
                        {this.compareVariantBounds.map((bounds, idx) => (
                            <span
                                key={`${bounds.id}:${bounds.name}:${idx}`}
                                className="model-variant-label"
                                data-variant-name={bounds.name}
                                ref={el => { this.compareLabelEls[idx] = el }}
                            >
                                {bounds.displayName}
                            </span>
                        ))}
                    </div>
                )}
            </div>
        )
    }

    // Public

    focus() {
        this.div.current?.focus()
    }

    refreshBackgroundGrid() {
        this.cancelPendingBackgroundGridRefresh()
        this.rebuildBackgroundGrids({ recompute: true })
        this.paint()
    }

    scheduleBackgroundGridRefresh() {
        if (this.pendingGridFrame !== undefined) {
            return
        }
        const run = () => {
            this.pendingGridFrame = undefined
            this.pendingGridUsesTimeout = false
            this.rebuildBackgroundGrids({ recompute: true })
            this.paint()
        }
        if (typeof requestAnimationFrame === 'function') {
            this.pendingGridUsesTimeout = false
            this.pendingGridFrame = requestAnimationFrame(run)
        } else {
            this.pendingGridUsesTimeout = true
            this.pendingGridFrame = setTimeout(run, 0) as unknown as number
        }
    }

    private cancelPendingBackgroundGridRefresh() {
        if (this.pendingGridFrame !== undefined) {
            if (this.pendingGridUsesTimeout) {
                clearTimeout(this.pendingGridFrame)
            } else if (typeof cancelAnimationFrame === 'function') {
                cancelAnimationFrame(this.pendingGridFrame)
            } else {
                clearTimeout(this.pendingGridFrame)
            }
            this.pendingGridFrame = undefined
            this.pendingGridUsesTimeout = false
        }
    }

    getGridPositionAt(clientX: number, clientY: number): Vector3 | null {
        const container = this.div.current
        if (!container) {
            return null
        }
        const rect = container.getBoundingClientRect()
        if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) {
            return null
        }
        return this.getGridPosition(clientX, clientY)
    }

    findHitObjectAt(clientX: number, clientY: number): Object3D | null {
        return this.resolveRayHitAt({ clientX, clientY }, { ignoreAxes: true }).object
    }

    getGridPositionAndHitAt(
        clientX: number,
        clientY: number
    ): { pos: Vector3; object?: Object3D; intersections: Intersection<Object3D<Event>>[] } | null {
        const pos = this.getGridPositionAt(clientX, clientY)
        if (!pos) {
            return null
        }
        const hit = this.resolveRayHitAt({ clientX, clientY }, { ignoreAxes: true })
        return {
            pos,
            object: hit.object || undefined,
            intersections: hit.intersections
        }
    }

    resetCamera() {
        if (!this.props.model || !this.camera || !this.orbit) {
            return
        }
        this.hasUserInteractedWithCamera = false
        const container = this.div.current
        if (container && container.offsetWidth > 0 && container.offsetHeight > 0) {
            const liveAspect = container.offsetWidth / container.offsetHeight
            if (Number.isFinite(liveAspect) && liveAspect > 0 && Math.abs(this.camera.aspect - liveAspect) > 1e-6) {
                this.camera.aspect = liveAspect
                this.camera.updateProjectionMatrix()
            }
        }
        const box = computeModelContentBox(this.props.model)
        if (this.modelVariantOverlay) {
            const overlayBox = new Box3().setFromObject(this.modelVariantOverlay)
            if (isFiniteBox(overlayBox)) {
                box.union(overlayBox)
            }
        }
        if (this.props.compareModel) {
            const compareBox = computeModelContentBox(this.props.compareModel)
            if (isFiniteBox(compareBox)) {
                box.union(compareBox)
            }
            if (this.compareVariantOverlay) {
                const compareOverlayBox = new Box3().setFromObject(this.compareVariantOverlay)
                if (isFiniteBox(compareOverlayBox)) {
                    box.union(compareOverlayBox)
                }
            }
        }
        if (!isFiniteBox(box)) {
            applyCameraResetToBox(new Box3(), this.camera, this.orbit)
            return
        }
        if (isVariantCollageGroup(this.props.model) || isVariantCollageGroup(this.props.compareModel)) {
            const prevVis = this.compareAnchor?.visible
            if (this.props.compareModel && this.compareAnchor) {
                this.compareAnchor.visible = true
            }
            const aspect = this.camera.aspect > 0 ? this.camera.aspect : 1
            const placement = computeCollageCameraPlacement(
                {
                    minX: box.min.x,
                    maxX: box.max.x,
                    minY: box.min.y,
                    maxY: box.max.y,
                    minZ: box.min.z,
                    maxZ: box.max.z
                },
                aspect,
                this.camera.fov
            )
            this.camera.near = placement.near
            this.camera.far = placement.far
            this.camera.updateProjectionMatrix()
            this.orbit.target0.set(...placement.target)
            this.orbit.position0.set(...placement.position)
            resetOrbitControls(this.orbit)
            if (this.props.compareModel && this.compareAnchor && prevVis !== undefined) {
                this.compareAnchor.visible = prevVis
            }
            return
        }
        applyCameraResetToBox(box, this.camera, this.orbit)
    }

    // Core

    private reload(): boolean {
        const latestTheme = getInitialResolvedTheme()
        const themeChanged = latestTheme !== this.currentTheme
        if (themeChanged) {
            this.currentTheme = latestTheme
            if (this.scene) {
                syncSceneLightingTheme(this.scene, latestTheme)
            }
        }
        const prevModel = this.mountedModel
        const prevCompareModel = this.mountedCompareModel
        const hadSelect = Boolean(this.select_cache && (prevModel || prevCompareModel))
        const hadSelectionBox = Boolean(this.modelSelectionBox?.visible || this.compareSelectionBox?.visible)
        const hadCompareDiff = Boolean(this.compareDiff_cache && (prevModel || prevCompareModel))
        const hadCompareOutline = Boolean(this.modelCompareOutlineGroup || this.compareCompareOutlineGroup)
        const hadHighlight = Boolean(this.highlight_cache && prevModel)
        // Reverting overlays in strict LIFO order: select -> compareDiff -> highlight
        if (this.select_cache) {
            if (prevModel) {
                this.revertSelect(prevModel)
            }
            if (prevCompareModel) {
                this.revertSelect(prevCompareModel)
            }
            this.select_cache = undefined
        }
        if (this.compareDiff_cache) {
            if (prevModel) {
                this.revertCompareDiff(prevModel)
            }
            if (prevCompareModel) {
                this.revertCompareDiff(prevCompareModel)
            }
            this.compareDiff_cache = undefined
        }
        this.disposeCompareOutlineGroup(this.modelCompareOutlineGroup)
        this.modelCompareOutlineGroup = undefined
        this.disposeCompareOutlineGroup(this.compareCompareOutlineGroup)
        this.compareCompareOutlineGroup = undefined
        if (this.highlight_cache && prevModel) {
            this.revertHighlight(prevModel)
            this.highlight_cache = undefined
        }
        // Updating scene
        const hasModelChanged = this.mountedModel !== this.props.model
        const hasCompareChanged = this.mountedCompareModel !== this.props.compareModel
        const sceneChanged = hasModelChanged || hasCompareChanged || this.update !== this.props.update
        const gridGeometryPropsChanged =
            sceneChanged ||
            this.lastGridRevision !== this.props.gridRevision ||
            this.lastGridWorldY !== this.props.gridWorldY ||
            this.lastShowBackgroundGrid !== this.props.showBackgroundGrid
        const gridChanged = gridGeometryPropsChanged || themeChanged
        if (sceneChanged) {
            // Update
            this.update = this.props.update
            // Scene
            if (hasModelChanged) {
                if (this.modelVariantOverlay) {
                    disposeVariantCollageOverlay(this.modelVariantOverlay)
                    this.modelVariantOverlay = undefined
                }
                if (this.mountedModel) {
                    this.modelAnchor?.remove(this.mountedModel)
                    this.mountedModel = undefined
                }
                if (this.props.model) {
                    if (this.modelAnchor) {
                        this.modelAnchor.add(this.props.model)
                    } else {
                        this.scene.add(this.props.model)
                    }
                    this.mountedModel = this.props.model
                    const overlay = buildVariantCollageOverlay(this.props.model, {
                        color: getVariantCollageOverlayColor('primary', this.currentTheme)
                    })
                    if (overlay) {
                        if (this.modelAnchor) {
                            this.modelAnchor.add(overlay)
                        } else {
                            this.scene.add(overlay)
                        }
                        this.modelVariantOverlay = overlay
                    }
                }
            }
            if (hasCompareChanged) {
                if (this.compareVariantOverlay) {
                    disposeVariantCollageOverlay(this.compareVariantOverlay)
                    this.compareVariantOverlay = undefined
                }
                if (this.mountedCompareModel) {
                    this.compareAnchor?.remove(this.mountedCompareModel)
                    this.mountedCompareModel = undefined
                }
                if (this.props.compareModel && this.compareAnchor) {
                    this.compareAnchor.add(this.props.compareModel)
                    this.mountedCompareModel = this.props.compareModel
                    const compareOverlay = buildVariantCollageOverlay(this.props.compareModel, {
                        color: getVariantCollageOverlayColor('compare', this.currentTheme)
                    })
                    if (compareOverlay) {
                        this.compareAnchor.add(compareOverlay)
                        this.compareVariantOverlay = compareOverlay
                    }
                }
            }
            removeLegacyGridHelpers(this.mountedModel)
            removeLegacyGridHelpers(this.mountedCompareModel)
            this.syncModelTreeTheme(this.mountedModel, this.currentTheme)
            this.syncModelTreeTheme(this.mountedCompareModel, this.currentTheme)
            // Orbit
            this.hasUserInteractedWithCamera = false
            this.resetCamera()
        }
        if (themeChanged) {
            if (!hasModelChanged && this.modelVariantOverlay) {
                updateVariantCollageOverlayColor(
                    this.modelVariantOverlay,
                    getVariantCollageOverlayColor('primary', this.currentTheme)
                )
            }
            if (!hasCompareChanged && this.compareVariantOverlay) {
                updateVariantCollageOverlayColor(
                    this.compareVariantOverlay,
                    getVariantCollageOverlayColor('compare', this.currentTheme)
                )
            }
            if (!sceneChanged) {
                removeLegacyGridHelpers(this.mountedModel)
                removeLegacyGridHelpers(this.mountedCompareModel)
                this.syncModelTreeTheme(this.mountedModel, this.currentTheme)
                this.syncModelTreeTheme(this.mountedCompareModel, this.currentTheme)
            }
        } else if (this.needsOriginalThemeSyncOnCompareRevert && !sceneChanged) {
            this.syncBaseTreeTheme(this.mountedModel, this.currentTheme)
            this.syncBaseTreeTheme(this.mountedCompareModel, this.currentTheme)
            this.needsOriginalThemeSyncOnCompareRevert = false
        }
        if (gridChanged) {
            this.lastGridRevision = this.props.gridRevision
            this.lastGridWorldY = this.props.gridWorldY
            this.lastShowBackgroundGrid = this.props.showBackgroundGrid
            this.rebuildBackgroundGrids({ recompute: gridGeometryPropsChanged })
        }
        // Setting highlight, compare diff mode, and select
        if (this.props.model && ((this.props.highlighted && this.props.highlighted.length > 0) || (this.props.marked && this.props.marked.length > 0))) {
            this.highlight_cache = {}
            this.setHighlight(this.props.model)
        }
        const nextCompareDisplayMode: CompareDisplayMode = this.props.compareDisplayMode ?? 'normal'
        if ((nextCompareDisplayMode !== 'normal' || this.props.compareColorInNormal) && (this.props.model || this.props.compareModel)) {
            this.compareDiff_cache = {}
            if (this.props.model) {
                this.modelCompareOutlineGroup = this.applyCompareDiff(
                    this.props.model,
                    this.modelAnchor,
                    this.props.compareRoleMap ?? {},
                    nextCompareDisplayMode
                )
            }
            if (this.props.compareModel) {
                this.compareCompareOutlineGroup = this.applyCompareDiff(
                    this.props.compareModel,
                    this.compareAnchor,
                    this.props.compareCompareRoleMap ?? {},
                    nextCompareDisplayMode
                )
            }
        }
        const hasModelSelection = Boolean(this.props.model && this.props.selected && this.props.selected.length > 0)
        const hasCompareSelection = Boolean(this.props.compareModel && this.props.compareSelected && this.props.compareSelected.length > 0)
        if (hasModelSelection || hasCompareSelection) {
            this.select_cache = {}
            if (hasModelSelection && this.props.model) {
                this.setSelect(this.props.model, '0', this.props.selected)
            }
            if (hasCompareSelection && this.props.compareModel) {
                this.setSelect(this.props.compareModel, '0', this.props.compareSelected)
            }
        }
        this.modelSelectionBox = this.updateSelectionBox(
            this.modelAnchor,
            this.modelSelectionBox,
            this.props.model,
            this.props.selected
        )
        this.compareSelectionBox = this.updateSelectionBox(
            this.compareAnchor,
            this.compareSelectionBox,
            this.props.compareModel,
            this.props.compareSelected
        )
        this.updateVariantOverlaySelection(this.modelVariantOverlay, this.props.model, this.props.selected)
        this.updateVariantOverlaySelection(this.compareVariantOverlay, this.props.compareModel, this.props.compareSelected)
        const hasHighlight = Boolean(this.highlight_cache)
        const hasCompareDiff = Boolean(this.compareDiff_cache)
        const hasCompareOutline = Boolean(this.modelCompareOutlineGroup || this.compareCompareOutlineGroup)
        const colorFlags = `${Boolean(this.props.compareColorInNormal)}:${Boolean(this.props.compareKeepChangedColors)}`
        const roleMapsChanged =
            (nextCompareDisplayMode !== 'normal' || Boolean(this.props.compareColorInNormal)) &&
            (this.lastCompareRoleMap !== this.props.compareRoleMap ||
                this.lastCompareCompareRoleMap !== this.props.compareCompareRoleMap)
        const compareDiffChanged =
            this.lastCompareDisplayMode !== nextCompareDisplayMode ||
            this.lastCompareColorFlags !== colorFlags ||
            hadCompareDiff !== hasCompareDiff ||
            hadCompareOutline !== hasCompareOutline ||
            roleMapsChanged
        this.lastCompareDisplayMode = nextCompareDisplayMode
        this.lastCompareColorFlags = colorFlags
        this.lastCompareRoleMap = this.props.compareRoleMap
        this.lastCompareCompareRoleMap = this.props.compareCompareRoleMap
        const hasSelect = Boolean(this.select_cache)
        const hasSelectionBox = Boolean(this.modelSelectionBox?.visible || this.compareSelectionBox?.visible)
        const hasSplitChanged = this.props.splitRatio !== this.lastSplitRatio
        this.lastSplitRatio = this.props.splitRatio
        // Resize
        const resized = this.resize()
        if (!resized && (sceneChanged || themeChanged || gridChanged || hadHighlight || hasHighlight || compareDiffChanged || hadSelect || hasSelect || hadSelectionBox || hasSelectionBox || hasSplitChanged)) {
            this.paint()
            return true
        }
        return resized
    }

    private rebuildBackgroundGrids(options?: { recompute?: boolean }) {
        const recompute = options?.recompute ?? true
        if (recompute) {
            this.cancelPendingBackgroundGridRefresh()
        }
        if (this.modelGridGroup) {
            disposeDynamicGridGroup(this.modelGridGroup)
            this.modelGridGroup = undefined
        }
        if (this.compareGridGroup) {
            disposeDynamicGridGroup(this.compareGridGroup)
            this.compareGridGroup = undefined
        }
        if (this.props.showBackgroundGrid === false) {
            if (recompute) {
                this.modelGridSpec = undefined
                this.compareGridSpec = undefined
            }
            this.modelGridWorldY = typeof this.props.gridWorldY === 'number' && Number.isFinite(this.props.gridWorldY)
                ? this.props.gridWorldY
                : 0
            return
        }
        if (this.mountedModel) {
            let spec = !recompute ? this.modelGridSpec : undefined
            if (!spec) {
                spec = computeDynamicGridSpec(this.mountedModel, {
                    gridWorldY: this.props.gridWorldY
                })
            }
            this.modelGridSpec = spec
            this.modelGridWorldY = spec.worldY
            const gridGroup = buildDynamicGridGroup(spec, { theme: this.currentTheme })
            if (this.modelAnchor) {
                this.modelAnchor.add(gridGroup)
            } else {
                this.scene.add(gridGroup)
            }
            this.modelGridGroup = gridGroup
        } else {
            this.modelGridSpec = undefined
            this.modelGridWorldY = typeof this.props.gridWorldY === 'number' && Number.isFinite(this.props.gridWorldY)
                ? this.props.gridWorldY
                : 0
        }
        if (this.mountedCompareModel && this.compareAnchor) {
            let compareSpec = !recompute ? this.compareGridSpec : undefined
            if (!compareSpec) {
                compareSpec = computeDynamicGridSpec(this.mountedCompareModel, {
                    gridWorldY: this.props.gridWorldY
                })
            }
            this.compareGridSpec = compareSpec
            const compareGrid = buildDynamicGridGroup(compareSpec, { theme: this.currentTheme })
            this.compareAnchor.add(compareGrid)
            this.compareGridGroup = compareGrid
        } else {
            this.compareGridSpec = undefined
        }
    }

    private syncHighlightMaterialsTheme(root: Object3D | undefined, theme: ResolvedTheme) {
        if (!root) {
            return
        }
        const palette = HIGHLIGHT_COLORS[theme]
        root.traverse(node => {
            if (!(node instanceof Mesh)) {
                return
            }
            const mats = Array.isArray(node.material) ? node.material : [node.material]
            for (const mat of mats) {
                if (mat instanceof MeshStandardMaterial && this.ownedMaterials.has(mat)) {
                    const role = mat.userData?.['highlightRole'] as HighlightRole | undefined
                    if (role && role in palette) {
                        mat.color.setHex(palette[role])
                        mat.needsUpdate = true
                    }
                }
            }
        })
    }

    private syncBaseTreeTheme(root: Object3D | undefined, theme: ResolvedTheme) {
        if (!root) {
            return
        }
        syncFemOverlayTheme(root, theme)
        syncEditorSceneTheme(root, theme)
        syncLoaderTheme(root, theme)
    }

    private syncCompareDiffMaterialsTheme(root: Object3D | undefined, theme: ResolvedTheme) {
        if (!root) {
            return
        }
        const palette = COMPARE_DIFF_COLORS[theme]
        root.traverse(node => {
            if (node instanceof Mesh) {
                const mats = Array.isArray(node.material) ? node.material : [node.material]
                for (const mat of mats) {
                    if (mat instanceof MeshStandardMaterial && this.ownedMaterials.has(mat)) {
                        const role = mat.userData?.['compareDiffRole'] as CompareDiffAccentRole | undefined
                        if (role && role in palette) {
                            mat.color.setHex(palette[role])
                            mat.needsUpdate = true
                        }
                    }
                }
            } else if (node instanceof LineSegments) {
                const mats = Array.isArray(node.material) ? node.material : [node.material]
                for (const mat of mats) {
                    if (mat instanceof LineBasicMaterial && this.ownedMaterials.has(mat)) {
                        if (mat.userData?.['compareDiffOutlineLine']) {
                            mat.color.setHex(palette.outline)
                            mat.needsUpdate = true
                        }
                    }
                }
            }
        })
    }

    private syncCompareOutlineGroupTheme(group: Group | undefined, theme: ResolvedTheme) {
        const sharedMat = group?.userData?.['sharedOutlineMaterial']
        if (sharedMat instanceof LineBasicMaterial) {
            sharedMat.color.setHex(COMPARE_DIFF_COLORS[theme].outline)
            sharedMat.needsUpdate = true
        }
    }

    private syncModelTreeTheme(root: Object3D | undefined, theme: ResolvedTheme) {
        if (!root) {
            return
        }
        this.syncBaseTreeTheme(root, theme)
        this.syncHighlightMaterialsTheme(root, theme)
        this.syncCompareDiffMaterialsTheme(root, theme)
        if (!this.compareDiff_cache) {
            this.needsOriginalThemeSyncOnCompareRevert = false
        }
    }

    private applyThemeUpdate(nextTheme: ResolvedTheme) {
        this.currentTheme = nextTheme
        if (this.scene) {
            syncSceneLightingTheme(this.scene, nextTheme)
        }
        if (this.compareDiff_cache) {
            this.needsOriginalThemeSyncOnCompareRevert = true
        }
        this.rebuildBackgroundGrids({ recompute: false })
        updateVariantCollageOverlayColor(
            this.modelVariantOverlay,
            getVariantCollageOverlayColor('primary', nextTheme)
        )
        updateVariantCollageOverlayColor(
            this.compareVariantOverlay,
            getVariantCollageOverlayColor('compare', nextTheme)
        )
        this.syncCompareOutlineGroupTheme(this.modelCompareOutlineGroup, nextTheme)
        this.syncCompareOutlineGroupTheme(this.compareCompareOutlineGroup, nextTheme)
        this.syncSelectionBoxColor(this.modelSelectionBox, nextTheme)
        this.syncSelectionBoxColor(this.compareSelectionBox, nextTheme)
        this.updateVariantOverlaySelection(this.modelVariantOverlay, this.props.model, this.props.selected)
        this.updateVariantOverlaySelection(this.compareVariantOverlay, this.props.compareModel, this.props.compareSelected)
        removeLegacyGridHelpers(this.mountedModel)
        removeLegacyGridHelpers(this.mountedCompareModel)
        this.syncModelTreeTheme(this.mountedModel, nextTheme)
        this.syncModelTreeTheme(this.mountedCompareModel, nextTheme)
        if (this.renderer && this.scene && this.camera && this.orbit) {
            this.paint()
        }
    }

    private resize(): boolean {
        if (!this.div.current || !this.camera || !this.renderer) {
            return false
        }
        // Size
        const width = this.div.current.offsetWidth
        const height = this.div.current.offsetHeight
        if (width <= 0 || height <= 0) {
            return false
        }
        const dpr = typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1
        const dimensionsChanged = width !== this.lastCanvasWidth || height !== this.lastCanvasHeight
        const styleChanged = dimensionsChanged || dpr !== this.lastPixelRatio
        const canvas = this.renderer.domElement
        const expectedBufferWidth = Math.max(1, Math.floor(width * dpr))
        const expectedBufferHeight = Math.max(1, Math.floor(height * dpr))
        const bufferChanged = canvas.width !== expectedBufferWidth || canvas.height !== expectedBufferHeight

        if (!styleChanged && !bufferChanged) {
            return false
        }

        this.lastCanvasWidth = width
        this.lastCanvasHeight = height
        this.lastPixelRatio = dpr
        // Camera
        this.camera.aspect = width / height
        this.camera.updateProjectionMatrix()
        // Renderer
        this.renderer.setPixelRatio(dpr)
        this.renderer.setSize(width, height)
        if (dimensionsChanged && !this.hasUserInteractedWithCamera) {
            this.resetCamera()
        }
        this.paint()
        return true
    }

    private paint() {
        if (this.orbit.enabled) {
            this.orbit.update()
        }
        const container = this.div.current
        if (this.mountedCompareModel && this.compareAnchor && this.modelAnchor && container && container.offsetWidth > 0 && container.offsetHeight > 0) {
            const width = container.offsetWidth
            const height = container.offsetHeight
            const ratio = Math.max(0.05, Math.min(0.95, this.props.splitRatio ?? 0.5))
            const splitX = Math.round(width * ratio)
            this.renderer.setScissorTest(true)

            this.modelAnchor.visible = true
            this.compareAnchor.visible = false
            this.renderer.setViewport(0, 0, width, height)
            this.renderer.setScissor(0, 0, splitX, height)
            this.renderer.render(this.scene, this.camera)

            this.modelAnchor.visible = false
            this.compareAnchor.visible = true
            this.renderer.setViewport(0, 0, width, height)
            this.renderer.setScissor(splitX, 0, width - splitX, height)
            this.renderer.render(this.scene, this.camera)

            this.modelAnchor.visible = true
            this.compareAnchor.visible = false
            this.renderer.setScissorTest(false)
            this.updateVariantLabels(true, width, height, splitX)
            return
        }
        if (this.modelAnchor) {
            this.modelAnchor.visible = true
        }
        if (this.compareAnchor) {
            this.compareAnchor.visible = false
        }
        this.renderer.setScissorTest(false)
        if (container && container.offsetWidth > 0 && container.offsetHeight > 0) {
            this.renderer.setViewport(0, 0, container.offsetWidth, container.offsetHeight)
        }
        this.renderer.render(this.scene, this.camera)
        this.updateVariantLabels(false, container?.offsetWidth || 0, container?.offsetHeight || 0, 0)
    }

    private updateVariantLabelSet(
        model: Group | undefined,
        boundsList: VariantCollageBoxBounds[],
        elements: Array<HTMLSpanElement | null>,
        width: number,
        height: number,
        isCompact: boolean
    ) {
        if (!model || boundsList.length === 0 || !this.camera || width <= 0 || height <= 0) {
            for (const el of elements) {
                if (el) {
                    el.style.visibility = 'hidden'
                }
            }
            return
        }
        const vec = this.labelProjectionVec
        const matrixWorld = model.matrixWorld
        const visibleInputs: ProjectedVariantLabelInput[] = []

        for (let i = 0; i < boundsList.length; i++) {
            const el = elements[i]
            if (!el) {
                continue
            }
            const b = boundsList[i]
            const xs = [b.padMinX, b.padMaxX]
            const ys = [b.padMinY, b.padMaxY]
            const zs = [b.padMinZ, b.padMaxZ]

            let minNdcX = Infinity
            let maxNdcX = -Infinity
            let minNdcY = Infinity
            let maxNdcY = -Infinity
            let anyInFront = false

            for (const x of xs) {
                for (const y of ys) {
                    for (const z of zs) {
                        vec.set(x, y, z).applyMatrix4(matrixWorld).project(this.camera)
                        if (Number.isFinite(vec.x) && Number.isFinite(vec.y) && Number.isFinite(vec.z)) {
                            if (vec.z >= -1 && vec.z <= 1) {
                                anyInFront = true
                            }
                            if (vec.x < minNdcX) minNdcX = vec.x
                            if (vec.x > maxNdcX) maxNdcX = vec.x
                            if (vec.y < minNdcY) minNdcY = vec.y
                            if (vec.y > maxNdcY) maxNdcY = vec.y
                        }
                    }
                }
            }

            const inViewport =
                anyInFront &&
                Number.isFinite(minNdcX) &&
                maxNdcX >= -1.2 &&
                minNdcX <= 1.2 &&
                maxNdcY >= -1.2 &&
                minNdcY <= 1.2

            if (!inViewport) {
                continue
            }

            const avgNdcX = (minNdcX + maxNdcX) * 0.5
            const anchorX = ((avgNdcX + 1) * 0.5) * width
            const anchorY = ((1 - maxNdcY) * 0.5) * height

            visibleInputs.push({
                index: i,
                anchorX,
                anchorY,
                width: el.offsetWidth || 80,
                height: el.offsetHeight || 20
            })
        }

        const resolved = resolveVariantLabelPositions(visibleInputs, width, height, {
            gapAboveAnchor: isCompact ? 4 : 8,
            gapX: isCompact ? 4 : 6,
            gapY: isCompact ? 3 : 4,
            edgePadding: isCompact ? 4 : 6
        })
        const resolvedByIndex = new Map(resolved.map(pos => [pos.index, pos]))

        for (let i = 0; i < boundsList.length; i++) {
            const el = elements[i]
            if (!el) {
                continue
            }
            const pos = resolvedByIndex.get(i)
            if (!pos) {
                el.style.visibility = 'hidden'
                continue
            }
            el.style.visibility = 'visible'
            el.style.left = `${((pos.centerX / width) * 100).toFixed(2)}%`
            el.style.top = `${((pos.centerY / height) * 100).toFixed(2)}%`
        }
    }

    private updateVariantLabels(isComparing: boolean, width: number, height: number, splitX: number) {
        const modelLayer = this.modelLabelsLayerRef.current
        const compareLayer = this.compareLabelsLayerRef.current
        const isCompact = height > 0 && height < 180

        if (modelLayer) {
            modelLayer.classList.toggle('compact', isCompact)
            if (isComparing && width > 0 && height > 0) {
                const rightInset = Math.max(0, width - splitX)
                modelLayer.style.clipPath = `inset(0 ${rightInset}px 0 0)`
            } else {
                modelLayer.style.clipPath = ''
            }
        }
        if (compareLayer) {
            compareLayer.classList.toggle('compact', isCompact)
            if (isComparing && width > 0 && height > 0) {
                const leftInset = Math.max(0, splitX)
                compareLayer.style.clipPath = `inset(0 0 0 ${leftInset}px)`
            } else {
                compareLayer.style.clipPath = ''
            }
        }

        this.updateVariantLabelSet(this.mountedModel, this.modelVariantBounds, this.modelLabelEls, width, height, isCompact)
        if (isComparing) {
            this.updateVariantLabelSet(this.mountedCompareModel, this.compareVariantBounds, this.compareLabelEls, width, height, isCompact)
        }
    }

    // Highlight

    private highlight_cache: {[uuid: string]: Material | Material[]}

    private isFemOverlayObject(object: Object3D | null | undefined): boolean {
        return Boolean(object && (object.name === FEM_OVERLAY_GROUP_NAME || object.userData?.['isFemOverlay']))
    }

    private isProtectedOverlayObject(object: Object3D | null | undefined): boolean {
        return (
            this.isFemOverlayObject(object) ||
            isVariantCollageOverlay(object) ||
            isDynamicGridObject(object) ||
            isCompareOutlineObject(object)
        )
    }

    private trackOwnedMaterial(material: Material | Material[] | undefined) {
        if (!material) {
            return
        }
        const items = Array.isArray(material) ? material : [material]
        for (const item of items) {
            if (item && !isGhostMaterial(item) && !isSharedLDrawMaterial(item)) {
                this.ownedMaterials.add(item)
            }
        }
    }

    private isOwnedMaterialOrList(material: Material | Material[] | undefined): boolean {
        if (!material) {
            return false
        }
        const items = Array.isArray(material) ? material : [material]
        return items.some(item => Boolean(item && this.ownedMaterials.has(item)))
    }

    private ensureOriginalMaterialRecorded(mesh: Mesh, base: Material | Material[]) {
        if (getOriginalMaterial(mesh) || isGhostMaterial(base)) {
            return
        }
        const list = Array.isArray(base) ? base : [base]
        const hasLDrawOrShared = list.some(
            item => Boolean(item && (isSharedLDrawMaterial(item) || (item.userData?.['code'] !== undefined && item.userData?.['code'] !== null && !this.ownedMaterials.has(item))))
        )
        if (hasLDrawOrShared) {
            setOriginalMaterial(mesh, base)
        }
    }

    private disposeMaterial(material: Material | Material[] | undefined) {
        if (!material) {
            return
        }
        const items = Array.isArray(material) ? material : [material]
        for (const item of items) {
            if (item && this.ownedMaterials.has(item)) {
                if (!isGhostMaterial(item) && !isSharedLDrawMaterial(item) && typeof (item as { dispose?: unknown }).dispose === 'function') {
                    item.dispose()
                }
                this.ownedMaterials.delete(item)
            }
        }
    }

    private setHighlight(object: Object3D, path = '0') {
        if (this.isProtectedOverlayObject(object) || object instanceof GridHelper || object instanceof BoxHelper) {
            return
        }
        // Process object
        if (object instanceof Mesh) {
            const mesh = object
            const highlightedList = this.props.highlighted || []
            const markedList = this.props.marked || []
            const highlighted = highlightedList.filter(prefix => comparePath(prefix, path)).length > 0
            const marked = markedList.filter(prefix => comparePath(prefix, path)).length > 0
            const currentlyGhost = isGhostMaterial(mesh.material)

            if (currentlyGhost && !highlighted && !marked) {
                return
            }

            const cacheBase = currentlyGhost ? resolveNonGhostMaterial(mesh) : mesh.material
            if (cacheBase) {
                const baseList = Array.isArray(cacheBase) ? cacheBase : [cacheBase]
                const hasHighlightable = baseList.some(item => item instanceof MeshStandardMaterial && !item.wireframe)
                if (hasHighlightable) {
                    if (this.props.preserveOriginalOnMarked && marked && !highlighted) {
                        // Preserve original LDraw colors on active parts while ghosting inactive parts.
                    } else {
                        const createHighlightMaterial = (): MeshStandardMaterial => {
                            const palette = HIGHLIGHT_COLORS[this.currentTheme]
                            let role: HighlightRole
                            let mat: MeshStandardMaterial
                            if (highlighted && marked) {
                                role = 'both'
                                mat = new MeshStandardMaterial({ color: palette.both })
                            } else if (highlighted) {
                                role = 'highlighted'
                                mat = new MeshStandardMaterial({ color: palette.highlighted })
                            } else if (marked) {
                                role = 'marked'
                                mat = new MeshStandardMaterial({ color: palette.marked })
                            } else {
                                role = 'ghost'
                                mat = new MeshStandardMaterial({ color: palette.ghost, transparent: true, opacity: 0.22, depthWrite: false })
                            }
                            mat.userData['highlightRole'] = role
                            this.trackOwnedMaterial(mat)
                            return mat
                        }

                        this.highlight_cache[mesh.uuid] = cacheBase
                        this.ensureOriginalMaterialRecorded(mesh, cacheBase)
                        mesh.material = Array.isArray(cacheBase)
                            ? baseList.map(item => (item instanceof MeshStandardMaterial && !item.wireframe ? createHighlightMaterial() : item))
                            : createHighlightMaterial()
                    }
                }
            }
        }
        // Process children
        for (let index = 0; index < object.children.length; index++) {
            const child = object.children[index]
            this.setHighlight(child, `${path}-${index}`)
        }
    }

    private revertHighlight(object: Object3D) {
        if (!object || !this.highlight_cache || this.isProtectedOverlayObject(object) || object instanceof GridHelper || object instanceof BoxHelper) {
            return
        }
        // Process object
        if (object instanceof Mesh) {
            const mesh = object
            if (mesh.uuid in this.highlight_cache) {
                const original = this.highlight_cache[mesh.uuid]
                if (isGhostMaterial(mesh.material)) {
                    const ghostBase = getGhostBaseMaterial(mesh)
                    if (this.isOwnedMaterialOrList(ghostBase)) {
                        this.disposeMaterial(ghostBase)
                        mesh.material = original
                    }
                } else {
                    if (mesh.material && mesh.material !== original) {
                        this.disposeMaterial(mesh.material)
                    }
                    mesh.material = original
                }
            }
        }
        // Process children
        for (const child of object.children) {
            this.revertHighlight(child)
        }
    }

    // Compare Display Modes (Transparent / Outline + Diff Accents)

    private compareDiff_cache?: {[uuid: string]: Material | Material[]}

    private isRegularEdgeLineSegments(object: Object3D): object is LineSegments {
        return (
            object instanceof LineSegments &&
            !(object instanceof GridHelper) &&
            !(object instanceof BoxHelper) &&
            !this.isProtectedOverlayObject(object) &&
            !isConditionalLineSegments(object)
        )
    }

    private hasOwnOrSiblingEdgeLines(mesh: Mesh): boolean {
        for (const child of mesh.children) {
            if (this.isRegularEdgeLineSegments(child)) {
                return true
            }
        }
        if (mesh.parent) {
            for (const sibling of mesh.parent.children) {
                if (sibling !== mesh && this.isRegularEdgeLineSegments(sibling)) {
                    return true
                }
            }
        }
        return false
    }

    private disposeCompareOutlineGroup(group: Group | undefined) {
        if (!group) {
            return
        }
        const disposedGeometries = new Set<BufferGeometry>()
        const disposedMaterials = new Set<Material>()
        group.traverse(node => {
            if (node instanceof LineSegments) {
                if (node.geometry && !disposedGeometries.has(node.geometry)) {
                    disposedGeometries.add(node.geometry)
                    node.geometry.dispose()
                }
                const mats = Array.isArray(node.material) ? node.material : [node.material]
                for (const mat of mats) {
                    if (mat && !disposedMaterials.has(mat)) {
                        disposedMaterials.add(mat)
                        mat.dispose()
                    }
                }
            }
        })
        const sharedMat = group.userData?.['sharedOutlineMaterial'] as Material | undefined
        if (sharedMat && !disposedMaterials.has(sharedMat)) {
            disposedMaterials.add(sharedMat)
            sharedMat.dispose()
        }
        group.clear()
        group.parent?.remove(group)
    }

    private applyCompareDiff(
        root: Group,
        targetAnchor: Group | undefined,
        roleMap: Record<string, CompareDiffPartRole>,
        mode: CompareDisplayMode
    ): Group | undefined {
        if ((mode === 'normal' && !this.props.compareColorInNormal) || !this.compareDiff_cache) {
            return undefined
        }

        let outlineGroup: Group | undefined
        let sharedOutlineMaterial: LineBasicMaterial | undefined
        const anchorInv = new Matrix4()

        if (mode === 'outline') {
            if (targetAnchor) {
                targetAnchor.updateMatrixWorld(true)
                anchorInv.copy(targetAnchor.matrixWorld).invert()
            } else {
                root.updateMatrixWorld(true)
            }
            outlineGroup = new Group()
            outlineGroup.name = COMPARE_OUTLINE_GROUP_NAME
            outlineGroup.userData['isCompareOutline'] = true
            outlineGroup.raycast = noopSelectionBoxRaycast
            sharedOutlineMaterial = new LineBasicMaterial({
                color: COMPARE_DIFF_COLORS[this.currentTheme].outline
            })
            sharedOutlineMaterial.userData['compareDiffOutlineLine'] = true
            outlineGroup.userData['sharedOutlineMaterial'] = sharedOutlineMaterial
        }

        this.setCompareDiff(
            root,
            '0',
            roleMap,
            mode,
            'unchanged',
            true,
            outlineGroup,
            sharedOutlineMaterial,
            targetAnchor ? anchorInv : undefined
        )

        if (outlineGroup) {
            if (outlineGroup.children.length > 0) {
                if (targetAnchor) {
                    targetAnchor.add(outlineGroup)
                } else if (this.scene) {
                    this.scene.add(outlineGroup)
                }
                return outlineGroup
            }
            sharedOutlineMaterial?.dispose()
            outlineGroup.clear()
        }

        return undefined
    }

    private cloneMaterialForCompareOpacity(material: Material, opacity: number): Material {
        const copy = material.clone()
        copy.transparent = true
        copy.opacity = opacity
        copy.depthWrite = false
        if (isConditionalLineMaterial(material) || isConditionalLineMaterial(copy)) {
            if (isConditionalLineMaterial(material)) {
                (copy as unknown as { isLDrawConditionalLineMaterial?: boolean }).isLDrawConditionalLineMaterial = true
            }
            const uniforms = (copy as unknown as { uniforms?: Record<string, { value?: unknown }> }).uniforms
            if (uniforms?.['opacity']) {
                uniforms['opacity'].value = opacity
            }
        }
        copy.needsUpdate = true
        this.trackOwnedMaterial(copy)
        return copy
    }

    private cloneHiddenMaterialForOutline(material: Material): Material {
        const copy = material.clone()
        if (isConditionalLineMaterial(material)) {
            (copy as unknown as { isLDrawConditionalLineMaterial?: boolean }).isLDrawConditionalLineMaterial = true
        }
        copy.visible = false
        copy.needsUpdate = true
        this.trackOwnedMaterial(copy)
        return copy
    }

    private setCompareDiff(
        object: Object3D,
        path: string,
        roleMap: Record<string, CompareDiffPartRole>,
        mode: CompareDisplayMode,
        inheritedRole: CompareDiffPartRole,
        parentVisible: boolean,
        outlineGroup: Group | undefined,
        sharedOutlineMaterial: LineBasicMaterial | undefined,
        anchorInv: Matrix4 | undefined
    ) {
        if (!this.compareDiff_cache || this.isProtectedOverlayObject(object) || object instanceof GridHelper || object instanceof BoxHelper) {
            return
        }

        const role: CompareDiffPartRole = roleMap[path] ?? inheritedRole
        const isEffectivelyVisible = parentVisible && object.visible

        if (object instanceof Mesh) {
            const mesh = object
            const currentMaterial = mesh.material
            const currentlyGhost = isGhostMaterial(currentMaterial)
            const originalBase = currentlyGhost ? resolveNonGhostMaterial(mesh) : currentMaterial

            if (role !== 'unchanged' && !this.props.compareKeepChangedColors) {
                if (currentMaterial && originalBase) {
                    const baseList = Array.isArray(originalBase) ? originalBase : [originalBase]
                    const hasSurfaceSlot = baseList.some(item => Boolean(item && !(item as { wireframe?: boolean }).wireframe))
                    if (hasSurfaceSlot) {
                        const createAccentMaterial = (source: Material): MeshStandardMaterial => {
                            const mat = new MeshStandardMaterial({
                                color: COMPARE_DIFF_COLORS[this.currentTheme][role],
                                side: source.side
                            })
                            mat.userData['compareDiffRole'] = role
                            this.trackOwnedMaterial(mat)
                            return mat
                        }
                        this.compareDiff_cache[mesh.uuid] = currentMaterial
                        this.ensureOriginalMaterialRecorded(mesh, originalBase)
                        mesh.material = Array.isArray(originalBase)
                            ? baseList.map(item => (item && !(item as { wireframe?: boolean }).wireframe ? createAccentMaterial(item) : item))
                            : createAccentMaterial(originalBase)
                    }
                }
            } else if (role !== 'unchanged') {
                // Keep original material when compareKeepChangedColors is enabled
            } else if (mode === 'transparent') {
                if (currentMaterial && originalBase) {
                    this.compareDiff_cache[mesh.uuid] = currentMaterial
                    this.ensureOriginalMaterialRecorded(mesh, originalBase)
                    mesh.material = Array.isArray(originalBase)
                        ? originalBase.map(item => this.cloneMaterialForCompareOpacity(item, COMPARE_TRANSPARENT_MESH_OPACITY))
                        : this.cloneMaterialForCompareOpacity(originalBase, COMPARE_TRANSPARENT_MESH_OPACITY)
                }
            } else if (mode === 'outline') {
                if (currentMaterial && originalBase) {
                    this.compareDiff_cache[mesh.uuid] = currentMaterial
                    this.ensureOriginalMaterialRecorded(mesh, originalBase)
                    mesh.material = Array.isArray(originalBase)
                        ? originalBase.map(item => this.cloneHiddenMaterialForOutline(item))
                        : this.cloneHiddenMaterialForOutline(originalBase)
                }

                if (
                    isEffectivelyVisible &&
                    outlineGroup &&
                    sharedOutlineMaterial &&
                    !this.hasOwnOrSiblingEdgeLines(mesh)
                ) {
                    const posAttr = mesh.geometry?.getAttribute?.('position')
                    const instCount = mesh instanceof InstancedMesh ? mesh.count : 1
                    if (posAttr && posAttr.count > 0 && instCount > 0) {
                        const edgesGeo = new EdgesGeometry(mesh.geometry, COMPARE_OUTLINE_EDGE_THRESHOLD_DEG)
                        const edgePos = edgesGeo.getAttribute?.('position')
                        if (!edgePos || edgePos.count <= 0) {
                            edgesGeo.dispose()
                        } else {
                            const baseRel = new Matrix4()
                            if (anchorInv) {
                                baseRel.multiplyMatrices(anchorInv, mesh.matrixWorld)
                            } else {
                                baseRel.copy(mesh.matrixWorld)
                            }
                            if (mesh instanceof InstancedMesh) {
                                const instMatrix = new Matrix4()
                                const instRel = new Matrix4()
                                for (let i = 0; i < mesh.count; i++) {
                                    mesh.getMatrixAt(i, instMatrix)
                                    instRel.multiplyMatrices(baseRel, instMatrix)
                                    const line = new LineSegments(edgesGeo, sharedOutlineMaterial)
                                    instRel.decompose(line.position, line.quaternion, line.scale)
                                    line.matrixAutoUpdate = false
                                    line.matrix.copy(instRel)
                                    line.matrixWorldNeedsUpdate = true
                                    line.raycast = noopSelectionBoxRaycast
                                    outlineGroup.add(line)
                                }
                            } else {
                                const line = new LineSegments(edgesGeo, sharedOutlineMaterial)
                                baseRel.decompose(line.position, line.quaternion, line.scale)
                                line.matrixAutoUpdate = false
                                line.matrix.copy(baseRel)
                                line.matrixWorldNeedsUpdate = true
                                line.raycast = noopSelectionBoxRaycast
                                outlineGroup.add(line)
                            }
                        }
                    }
                }
            }
        } else if (object instanceof LineSegments) {
            const line = object
            if (role === 'unchanged' && line.material) {
                const currentMaterial = line.material
                const currentlyGhost = isGhostMaterial(currentMaterial)
                const originalBase = currentlyGhost ? resolveNonGhostMaterial(line) : currentMaterial
                if (originalBase) {
                    if (mode === 'transparent') {
                        this.compareDiff_cache[line.uuid] = currentMaterial
                        line.material = Array.isArray(originalBase)
                            ? originalBase.map(item => this.cloneMaterialForCompareOpacity(item, COMPARE_TRANSPARENT_LINE_OPACITY))
                            : this.cloneMaterialForCompareOpacity(originalBase, COMPARE_TRANSPARENT_LINE_OPACITY)
                    } else if (mode === 'outline') {
                        this.compareDiff_cache[line.uuid] = currentMaterial
                        if (isConditionalLineSegments(line)) {
                            line.material = Array.isArray(originalBase)
                                ? originalBase.map(item => this.cloneHiddenMaterialForOutline(item))
                                : this.cloneHiddenMaterialForOutline(originalBase)
                        } else {
                            const createOutlineLineMaterial = (): LineBasicMaterial => {
                                const mat = new LineBasicMaterial({
                                    color: COMPARE_DIFF_COLORS[this.currentTheme].outline
                                })
                                mat.userData['compareDiffOutlineLine'] = true
                                this.trackOwnedMaterial(mat)
                                return mat
                            }
                            line.material = Array.isArray(originalBase)
                                ? originalBase.map(() => createOutlineLineMaterial())
                                : createOutlineLineMaterial()
                        }
                    }
                }
            }
        }

        for (let index = 0; index < object.children.length; index++) {
            const child = object.children[index]
            this.setCompareDiff(
                child,
                `${path}-${index}`,
                roleMap,
                mode,
                role,
                isEffectivelyVisible,
                outlineGroup,
                sharedOutlineMaterial,
                anchorInv
            )
        }
    }

    private revertCompareDiff(object: Object3D) {
        if (!object || !this.compareDiff_cache || this.isProtectedOverlayObject(object) || object instanceof GridHelper || object instanceof BoxHelper) {
            return
        }
        if (object instanceof Mesh || object instanceof LineSegments) {
            if (object.uuid in this.compareDiff_cache) {
                const original = this.compareDiff_cache[object.uuid]
                if (isGhostMaterial(object.material)) {
                    const ghostBase = getGhostBaseMaterial(object)
                    if (this.isOwnedMaterialOrList(ghostBase)) {
                        this.disposeMaterial(ghostBase)
                        object.material = original
                    }
                } else {
                    if (object.material && object.material !== original) {
                        this.disposeMaterial(object.material)
                    }
                    object.material = original
                }
            }
        }
        for (const child of object.children) {
            this.revertCompareDiff(child)
        }
    }

    // Select

    private select_cache: {[uuid: string]: Material | Material[]}

    private syncSelectionBoxColor(box: BoxHelper | undefined, theme: ResolvedTheme) {
        if (!box) {
            return
        }
        const boxColor = getEditorBoxColor(theme)
        const materials = Array.isArray(box.material) ? box.material : [box.material]
        for (const mat of materials) {
            if (mat instanceof LineBasicMaterial) {
                mat.color.setHex(boxColor)
                mat.needsUpdate = true
            }
        }
    }

    private updateSelectionBox(
        targetAnchor: Group | undefined,
        existingBox: BoxHelper | undefined,
        model: Group | undefined,
        paths: string[] | undefined
    ): BoxHelper | undefined {
        if (!model || !paths || paths.length === 0) {
            if (existingBox) {
                existingBox.visible = false
            }
            return existingBox
        }

        const resolvedObjects = resolveObjectsByScenePaths(model, paths)
        if (resolvedObjects.length === 0) {
            if (existingBox) {
                existingBox.visible = false
            }
            return existingBox
        }

        if (targetAnchor) {
            targetAnchor.updateMatrixWorld(true)
        } else {
            model.updateMatrixWorld(true)
        }

        const selectionBounds = new Box3()
        for (const obj of resolvedObjects) {
            const partBox = computeModelContentBox(obj)
            if (isFiniteBox(partBox)) {
                selectionBounds.union(partBox)
            }
        }
        if (!isFiniteBox(selectionBounds)) {
            if (existingBox) {
                existingBox.visible = false
            }
            return existingBox
        }

        const sizeX = selectionBounds.max.x - selectionBounds.min.x
        const sizeY = selectionBounds.max.y - selectionBounds.min.y
        const sizeZ = selectionBounds.max.z - selectionBounds.min.z
        const maxDim = Math.max(sizeX, sizeY, sizeZ)
        const pad = Math.min(2, Math.max(0.05, maxDim * 0.025))

        const boxMesh = this.scratchSelectionMesh ?? new Mesh(new BoxGeometry(1, 1, 1))
        this.scratchSelectionMesh = boxMesh
        boxMesh.scale.set(
            Math.max(sizeX + pad * 2, 0.1),
            Math.max(sizeY + pad * 2, 0.1),
            Math.max(sizeZ + pad * 2, 0.1)
        )
        boxMesh.position.set(
            (selectionBounds.min.x + selectionBounds.max.x) * 0.5,
            (selectionBounds.min.y + selectionBounds.max.y) * 0.5,
            (selectionBounds.min.z + selectionBounds.max.z) * 0.5
        )
        boxMesh.updateMatrixWorld(true)

        const boxColor = getEditorBoxColor(this.currentTheme)
        const box = existingBox ?? new BoxHelper(boxMesh, boxColor)
        if (!existingBox) {
            box.name = 'box'
            box.userData['isSelectionBox'] = true
            box.raycast = noopSelectionBoxRaycast
            if (targetAnchor) {
                targetAnchor.add(box)
            } else if (this.scene) {
                this.scene.add(box)
            }
        } else {
            this.syncSelectionBoxColor(box, this.currentTheme)
        }
        box.setFromObject(boxMesh)
        box.visible = true
        return box
    }

    private updateVariantOverlaySelection(
        overlay: Group | undefined,
        model: Group | undefined,
        paths: string[] | undefined
    ) {
        if (!overlay) {
            return
        }
        const sharedMat = overlay.userData?.['sharedOverlayMaterial'] as Material | undefined
        if (!sharedMat) {
            return
        }
        const selectedVariantIds = new Set<string>()
        const resolvedObjects = resolveObjectsByScenePaths(model, paths)
        for (const obj of resolvedObjects) {
            const variantId = obj.userData?.['variantId']
            if (typeof variantId === 'string' && variantId.trim().length > 0) {
                selectedVariantIds.add(variantId.trim())
            }
        }

        let selectedMat = overlay.userData?.['selectedOverlayMaterial'] as LineBasicMaterial | undefined
        if (selectedVariantIds.size > 0) {
            const boxColor = getEditorBoxColor(this.currentTheme)
            if (!selectedMat) {
                selectedMat = new LineBasicMaterial({
                    color: boxColor,
                    transparent: false,
                    opacity: 1
                })
                overlay.userData['selectedOverlayMaterial'] = selectedMat
            } else {
                selectedMat.color.setHex(boxColor)
                selectedMat.needsUpdate = true
            }
        }

        overlay.traverse(node => {
            if (node instanceof LineSegments) {
                const variantId = node.userData?.['variantId']
                const isSelectedVariant = typeof variantId === 'string' && selectedVariantIds.has(variantId.trim())
                node.material = isSelectedVariant && selectedMat ? selectedMat : sharedMat
            }
        })
    }

    private setSelect(object: Object3D, path = '0', selectedList: string[] = this.props.selected || []) {
        if (this.isProtectedOverlayObject(object) || object instanceof GridHelper || object instanceof BoxHelper) {
            return
        }
        if (object instanceof Mesh) {
            const mesh = object
            if (selectedList.filter(prefix => comparePath(prefix, path)).length > 0) {
                const currentlyGhost = isGhostMaterial(mesh.material)
                const cacheBase = currentlyGhost ? resolveNonGhostMaterial(mesh) : mesh.material
                if (cacheBase) {
                    this.select_cache[mesh.uuid] = cacheBase
                    this.ensureOriginalMaterialRecorded(mesh, cacheBase)

                    const sourceMaterial = currentlyGhost ? mesh.material : cacheBase
                    const cloneWithEmissive = (material: Material): Material => {
                        const copy = material.clone()
                        if (copy instanceof MeshStandardMaterial && !copy.wireframe) {
                            copy.emissive.setScalar(0.1)
                        }
                        this.trackOwnedMaterial(copy)
                        return copy
                    }
                    if (Array.isArray(sourceMaterial)) {
                        mesh.material = sourceMaterial.map(cloneWithEmissive)
                    } else if (sourceMaterial) {
                        mesh.material = cloneWithEmissive(sourceMaterial)
                    }
                }
            }
        }
        for (let index = 0; index < object.children.length; index++) {
            const child = object.children[index]
            this.setSelect(child, `${path}-${index}`, selectedList)
        }
    }

    private revertSelect(object: Object3D) {
        if (!object || !this.select_cache || this.isProtectedOverlayObject(object) || object instanceof GridHelper || object instanceof BoxHelper) {
            return
        }
        if (object instanceof Mesh) {
            const mesh = object
            if (mesh.uuid in this.select_cache) {
                const original = this.select_cache[mesh.uuid]
                if (isGhostMaterial(mesh.material)) {
                    const ghostBase = getGhostBaseMaterial(mesh)
                    if (this.isOwnedMaterialOrList(ghostBase)) {
                        this.disposeMaterial(ghostBase)
                        mesh.material = original
                    }
                } else {
                    if (mesh.material && mesh.material !== original) {
                        this.disposeMaterial(mesh.material)
                    }
                    mesh.material = original
                }
            }
        }
        for (const child of object.children) {
            this.revertSelect(child)
        }
    }

    // Keyboard

    private handleKeyDown(event: React.KeyboardEvent) {
        if (this.props.onKeyDown) {
            this.props.onKeyDown(event)
        }
    }

    // Pointer / Drag helpers

    private drag = false

    private isAxisObject(object: Object3D | null | undefined): boolean {
        return Boolean(object && (object.name == 'x' || object.name == 'y' || object.name == 'z' || object.name == 'rotation y'))
    }

    private isPlacementActive(): boolean {
        if (this.props.placementActive !== undefined) {
            return this.props.placementActive
        }
        return false
    }

    private canDragHovered(): boolean {
        if (!this.hovered || this.isPlacementActive()) {
            return false
        }
        if (this.isAxisObject(this.hovered)) {
            return Boolean(this.props.onAxisDragStart || this.props.onAxisDrag || this.props.onAxisDrop)
        }
        return Boolean(this.props.onPartDragStart || this.props.onPartDrag || this.props.onPartDrop)
    }

    private getGridPosition(clientX: number, clientY: number): Vector3 {
        const worldY = typeof this.props.gridWorldY === 'number' && Number.isFinite(this.props.gridWorldY)
            ? this.props.gridWorldY
            : this.modelGridWorldY
        return this.unprojectXZ(clientX, clientY, -worldY)
    }

    private emitPlacementHover(clientX: number, clientY: number) {
        if (this.props.onPlacementHover && this.props.placementActive !== false) {
            this.props.onPlacementHover(this.getGridPosition(clientX, clientY), this.hovered, this.intersections)
        }
    }

    private resetPointerState() {
        this.position_start = null
        this.position_end = null
        this.drag = false
    }

    private cancelActiveDrag() {
        if (this.referenceDragCandidate && this.referenceDragActive) {
            const dragged = this.referenceDragCandidate
            const pt = this.position_end || this.position_start || { clientX: 0, clientY: 0 }
            this.referenceDragCandidate = null
            this.referenceDragActive = false
            this.props.onPartReferenceDragEnd?.(dragged, { clientX: pt.clientX, clientY: pt.clientY }, true)
        } else {
            this.referenceDragCandidate = null
            this.referenceDragActive = false
        }
        if (this.drag && this.canDragHovered() && this.hovered) {
            if (this.isAxisObject(this.hovered)) {
                if (this.props.onAxisDrop && this.position_end) {
                    this.props.onAxisDrop(this.unprojectAxis(this.position_end), this.hovered.name)
                }
            } else if (this.props.onPartDropLeave) {
                this.props.onPartDropLeave()
            }
        }
        if (this.div.current) {
            this.div.current.style.cursor = ''
        }
        this.resetPointerState()
    }

    private clearHovered() {
        if (this.hovered && this.props.onMouseOut) {
            this.props.onMouseOut(this.hovered, this.intersections)
        }
        this.hovered = null
        this.intersections = []
        if (this.div.current) {
            this.div.current.title = ''
            this.div.current.style.cursor = 'default'
        }
    }

    private getObjectModelY(object: Object3D): number {
        if (!this.props.model || !object.parent || object.parent === this.props.model) {
            return object.position.y
        }
        this.props.model.updateMatrixWorld(true)
        const worldPos = object.getWorldPosition(new Vector3())
        return this.props.model.worldToLocal(worldPos).y
    }

    private handleDragMove() {
        if (this.drag || this.calculateDistance() > THRESHOLD) {
            if (this.isAxisObject(this.hovered)) {
                if (this.props.onAxisDragStart) {
                    if (!this.drag) {
                        this.props.onAxisDragStart(this.unprojectAxis(this.position_start), this.hovered.name)
                    }
                    if (this.div.current) {
                        this.div.current.style.cursor = 'move'
                    }
                }
                if (this.props.onAxisDrag) {
                    this.props.onAxisDrag(this.unprojectAxis(this.position_end), this.hovered.name)
                }
            } else {
                const planeY = this.getObjectModelY(this.hovered)
                if (this.props.onPartDragStart) {
                    if (!this.drag) {
                        this.props.onPartDragStart(
                            this.hovered,
                            this.intersections,
                            this.unprojectXZ(this.position_start.clientX, this.position_start.clientY, planeY)
                        )
                    }
                    if (this.div.current) {
                        this.div.current.style.cursor = 'move'
                    }
                }
                if (this.props.onPartDrag) {
                    this.props.onPartDrag(this.unprojectXZ(this.position_end.clientX, this.position_end.clientY, planeY))
                }
            }
            this.drag = true
        }
    }

    private handlePointerRelease(clientX: number, clientY: number, isCtrlPressed: boolean) {
        if (this.drag) {
            if (this.canDragHovered() && this.hovered) {
                if (this.isAxisObject(this.hovered)) {
                    if (this.props.onAxisDrop) {
                        this.props.onAxisDrop(this.unprojectAxis({ clientX, clientY }), this.hovered.name)
                    }
                } else {
                    if (this.props.onPartDrop) {
                        this.props.onPartDrop(this.unprojectXZ(clientX, clientY, this.getObjectModelY(this.hovered)))
                    }
                }
                if (this.div.current) {
                    this.div.current.style.cursor = ''
                }
            }
        } else if (!this.isAxisObject(this.hovered)) {
            if (this.props.onPlacementTap && this.props.placementActive !== false) {
                const hit = this.resolveRayHitAt({ clientX, clientY }, { ignoreAxes: true })
                const handled = this.props.onPlacementTap(
                    this.getGridPosition(clientX, clientY),
                    hit.object || undefined,
                    hit.intersections
                )
                if (handled === false && this.props.onClick) {
                    this.props.onClick(this.hovered, this.intersections, isCtrlPressed)
                }
            } else if (this.props.onClick) {
                this.props.onClick(this.hovered, this.intersections, isCtrlPressed)
            }
        }
        this.resetPointerState()
    }

    // Unified Pointer Events & OrbitControls Arbitration

    private handlePointerDownCapture(event: PointerEvent) {
        if (event.target !== this.div.current && event.target !== this.renderer?.domElement) {
            return
        }

        this.activePointers.set(event.pointerId, { clientX: event.clientX, clientY: event.clientY })

        if (event.pointerType === 'touch') {
            this.activeTouchPointerIds.add(event.pointerId)
            if (this.activeTouchPointerIds.size >= 2) {
                this.multiTouch = true
                this.activePointerId = null
                this.cancelActiveDrag()
                if (this.orbit) {
                    this.orbit.enabled = true
                }
                return
            }
        } else if (event.pointerType === 'mouse' && event.button !== 0) {
            return
        }

        this.multiTouch = false
        this.activePointerId = event.pointerId
        this.position_start = { clientX: event.clientX, clientY: event.clientY }
        this.position_end = { clientX: event.clientX, clientY: event.clientY }
        this.drag = false

        this.div.current?.focus({ preventScroll: true })
        this.updateHovered({ clientX: event.clientX, clientY: event.clientY })

        const draggingTarget = this.canDragHovered()
        const shouldReferenceDrag = Boolean(
            !draggingTarget &&
            !this.isPlacementActive() &&
            this.hovered &&
            !this.isAxisObject(this.hovered) &&
            ((this.props.partReferenceDragEnabled && event.shiftKey) || this.props.partReferenceDragMode) &&
            (this.props.onPartReferenceDragStart || this.props.onPartReferenceDragMove || this.props.onPartReferenceDragEnd)
        )
        this.referenceDragCandidate = shouldReferenceDrag ? this.hovered : null
        this.referenceDragActive = false
        if (this.orbit) {
            this.orbit.enabled = !(draggingTarget || shouldReferenceDrag)
        }
        if (draggingTarget || shouldReferenceDrag) {
            event.stopPropagation()
        } else {
            this.emitPlacementHover(event.clientX, event.clientY)
        }
    }

    private handlePointerMove(event: React.PointerEvent) {
        if (this.activePointerId !== null || this.multiTouch || event.pointerType === 'touch') {
            return
        }
        this.updateHovered({ clientX: event.clientX, clientY: event.clientY })
        this.emitPlacementHover(event.clientX, event.clientY)
    }

    private handlePointerLeave(event: React.PointerEvent) {
        if (this.activePointerId === null && event.pointerType !== 'touch') {
            this.clearHovered()
        }
    }

    private handlePointerMoveWindow(event: PointerEvent) {
        if (this.activePointers.has(event.pointerId)) {
            this.activePointers.set(event.pointerId, { clientX: event.clientX, clientY: event.clientY })
        }
        if (this.multiTouch || this.activePointerId === null || event.pointerId !== this.activePointerId) {
            return
        }
        if (this.position_start && this.position_end) {
            this.position_end = { clientX: event.clientX, clientY: event.clientY }
            if (this.referenceDragCandidate) {
                if (!this.referenceDragActive && this.calculateDistance() > THRESHOLD) {
                    this.referenceDragActive = true
                    this.drag = true
                    if (this.div.current) {
                        this.div.current.style.cursor = 'grabbing'
                    }
                    this.props.onPartReferenceDragStart?.(this.referenceDragCandidate, { clientX: event.clientX, clientY: event.clientY })
                }
                if (this.referenceDragActive) {
                    this.props.onPartReferenceDragMove?.(this.referenceDragCandidate, { clientX: event.clientX, clientY: event.clientY })
                }
                return
            }
            if (this.canDragHovered()) {
                this.handleDragMove()
            } else {
                if (!this.drag) {
                    this.drag = this.calculateDistance() > THRESHOLD
                }
                if (!this.drag && event.pointerType === 'touch') {
                    this.emitPlacementHover(event.clientX, event.clientY)
                }
            }
        }
    }

    private handlePointerEndWindow(event: PointerEvent) {
        this.activePointers.delete(event.pointerId)
        if (event.pointerType === 'touch') {
            this.activeTouchPointerIds.delete(event.pointerId)
        }

        if (this.multiTouch) {
            if (this.activeTouchPointerIds.size === 0) {
                this.multiTouch = false
                this.activePointerId = null
                this.resetPointerState()
                this.clearHovered()
                if (this.orbit) {
                    this.orbit.enabled = true
                }
            }
            return
        }

        if (this.activePointerId !== event.pointerId) {
            return
        }
        this.activePointerId = null

        if (this.referenceDragCandidate && this.referenceDragActive) {
            const dragged = this.referenceDragCandidate
            this.referenceDragCandidate = null
            this.referenceDragActive = false
            if (this.div.current) {
                this.div.current.style.cursor = ''
            }
            this.props.onPartReferenceDragEnd?.(dragged, { clientX: event.clientX, clientY: event.clientY }, false)
            this.resetPointerState()
            if (event.pointerType === 'touch') {
                this.clearHovered()
            }
            if (this.orbit) {
                this.orbit.enabled = true
            }
            return
        }
        this.referenceDragCandidate = null
        this.referenceDragActive = false

        if (this.position_start && this.position_end) {
            this.position_end = { clientX: event.clientX, clientY: event.clientY }
            this.handlePointerRelease(event.clientX, event.clientY, Boolean(event.ctrlKey || event.metaKey))
        }
        if (event.pointerType === 'touch') {
            this.clearHovered()
        }
        if (this.orbit) {
            this.orbit.enabled = true
        }
    }

    private handlePointerCancelWindow(event: PointerEvent) {
        this.activePointers.delete(event.pointerId)
        if (event.pointerType === 'touch') {
            this.activeTouchPointerIds.delete(event.pointerId)
        }

        if (this.activePointerId === event.pointerId) {
            this.activePointerId = null
            this.cancelActiveDrag()
            if (event.pointerType === 'touch') {
                this.clearHovered()
            }
        }
        if (this.activeTouchPointerIds.size === 0) {
            this.multiTouch = false
        }
        if (this.orbit) {
            this.orbit.enabled = true
        }
    }

    private handleTouchEndPrevent(event: React.TouchEvent) {
        if (event.cancelable && (event.target === this.renderer?.domElement || event.target === this.div.current)) {
            event.preventDefault()
        }
    }

    // Drag

    private handleDragEnter(e: React.DragEvent) {
        e.preventDefault()
        if (this.props.onNewPartDragEnter) {
            const hit = this.resolveRayHitAt({ clientX: e.clientX, clientY: e.clientY }, { ignoreAxes: true })
            this.props.onNewPartDragEnter(this.getGridPosition(e.clientX, e.clientY), hit.object || undefined, hit.intersections)
        }
    }

    private handleDragOver(e: React.DragEvent) {
        e.preventDefault()
        if (this.props.onNewPartDrag) {
            const hit = this.resolveRayHitAt({ clientX: e.clientX, clientY: e.clientY }, { ignoreAxes: true })
            this.props.onNewPartDrag(this.getGridPosition(e.clientX, e.clientY), hit.object || undefined, hit.intersections)
        }
    }

    private handleDrop(e: React.DragEvent) {
        e.preventDefault()
        if (this.props.onNewPartDrop) {
            const hit = this.resolveRayHitAt({ clientX: e.clientX, clientY: e.clientY }, { ignoreAxes: true })
            this.props.onNewPartDrop(this.getGridPosition(e.clientX, e.clientY), hit.object || undefined, hit.intersections)
        }
    }

    private handleDragLeave(e: React.DragEvent) {
        e.preventDefault()
        const related = e.relatedTarget as Node | null
        if (related) {
            if (e.currentTarget.contains(related)) {
                return
            }
            const stage = e.currentTarget.parentElement
            if (stage && stage.classList.contains('editor-stage') && stage.contains(related)) {
                return
            }
        }
        if (this.props.onNewPartDragLeave) {
            this.props.onNewPartDragLeave()
        }
    }

    // Update

    private resolveRayHitAt(
        position: ClientPoint,
        options?: { ignoreAxes?: boolean }
    ): { object: Object3D | null; intersections: Intersection<Object3D<Event>>[] } {
        if (!this.raycaster || !this.camera || !this.scene || !this.div.current) {
            return { object: null, intersections: [] }
        }

        this.props.model?.updateMatrixWorld(true)
        this.raycaster.setFromCamera(this.normalizeMousePosition(position), this.camera)

        const rawIntersections = this.raycaster.intersectObjects(this.scene.children, true)
        const intersections: Intersection<Object3D<Event>>[] = []
        let resolvedObject: Object3D | null = null

        for (let i = 0; i < rawIntersections.length; i++) {
            const intersection = rawIntersections[i]
            let visCheck: Object3D | null = intersection.object
            let isVisible = true
            let isOverlayOrTransient = false
            while (visCheck) {
                if (this.isProtectedOverlayObject(visCheck) || Boolean(visCheck.userData?.['isTransientNewPart'])) {
                    isOverlayOrTransient = true
                    break
                }
                if (!visCheck.visible) {
                    isVisible = false
                    break
                }
                visCheck = visCheck.parent
            }
            if (!isVisible || isOverlayOrTransient) {
                continue
            }

            const hitObject = intersection.object
            if (options?.ignoreAxes) {
                let axisCheck: Object3D | null = hitObject
                let isAxisHit = false
                while (axisCheck && axisCheck !== this.props.model && axisCheck !== this.modelAnchor && axisCheck !== this.scene) {
                    if (this.isAxisObject(axisCheck) || axisCheck.name === 'manipulator') {
                        isAxisHit = true
                        break
                    }
                    axisCheck = axisCheck.parent
                }
                if (isAxisHit) {
                    continue
                }
            }

            intersections.push(intersection)

            const isSelectableGeometry =
                !isVariantCollageOverlay(hitObject) &&
                !isDynamicGridObject(hitObject) && (
                    hitObject instanceof Mesh ||
                    (
                        hitObject instanceof LineSegments &&
                        !(hitObject instanceof GridHelper) &&
                        !(hitObject instanceof BoxHelper) &&
                        hitObject.name !== 'box' &&
                        !isConditionalLineSegments(hitObject)
                    )
                )
            if (!isSelectableGeometry) {
                continue
            }

            let axisTarget: Object3D | null = null
            let outermostLeafWithId: Object3D | null = null
            let outermostAnyWithId: Object3D | null = null
            let outermostEditable: Object3D | null = null
            let nearestNamed: Object3D | null = null

            let cur: Object3D | null = hitObject
            while (cur && cur !== this.props.model && cur !== this.modelAnchor && cur !== this.scene) {
                if (this.isAxisObject(cur)) {
                    if (!options?.ignoreAxes && cur.parent && cur.parent.visible) {
                        axisTarget = cur
                    }
                    break
                }
                if (isEditableModelObject(cur)) {
                    outermostEditable = cur
                    if (cur.userData?.['id']) {
                        outermostAnyWithId = cur
                        if (!cur.userData?.['isSubmodel']) {
                            outermostLeafWithId = cur
                        }
                    }
                }
                if (!nearestNamed && cur.name && cur.name !== 'box') {
                    nearestNamed = cur
                }
                cur = cur.parent
            }

            if (axisTarget) {
                resolvedObject = axisTarget
                break
            }

            if (!resolvedObject) {
                if (!nearestNamed && this.props.model && this.props.model.name && this.props.model.name !== 'box') {
                    nearestNamed = this.props.model
                }
                const resolved = outermostLeafWithId || outermostAnyWithId || outermostEditable || nearestNamed
                if (resolved && resolved.name !== 'box' && (resolved.name || isEditableModelObject(resolved))) {
                    resolvedObject = resolved
                }
            }
        }

        return { object: resolvedObject, intersections }
    }

    private updateHovered(position: ClientPoint) {
        if (!this.raycaster || !this.camera || !this.scene || !this.div.current) {
            return
        }

        // Remember state
        const intersections = this.intersections
        const hovered = this.hovered

        // Compute intersections and hovered (filtering overlays & transient dragged parts)
        const hit = this.resolveRayHitAt(position)
        this.intersections = hit.intersections
        this.hovered = hit.object

        // Update title and cursor
        if (this.hovered) {
            this.div.current.title = this.hovered.name || ''
            this.div.current.style.cursor = 'pointer'
        } else {
            this.div.current.title = ''
            this.div.current.style.cursor = 'default'
        }

        // Call event handlers (if necessary)
        let call = false

        call = call || this.hovered != hovered
        call = call || this.intersections.length != intersections.length
        call = call || this.intersections.map((intersection, i) => intersection.object != intersections[i].object).reduce((a, b) => a || b, false)

        if (call) {
            if (hovered && this.props.onMouseOut) {
                this.props.onMouseOut(hovered, intersections)
            }
            if (this.hovered && this.props.onMouseOver) {
                this.props.onMouseOver(this.hovered, this.intersections)
            }
        }
    }

    // Unprojection

    private unprojectAxis(event: ClientPoint) {
        const camDirection = this.camera.getWorldDirection(new Vector3())
        if (this.hovered.name == 'y') {
            if (Math.abs(camDirection.x) > Math.abs(camDirection.z)) {
                return this.unprojectYZ(event.clientX, event.clientY, this.hovered.parent.position.x)
            } else {
                return this.unprojectXY(event.clientX, event.clientY, this.hovered.parent.position.z)
            }
        } else if (this.hovered.name == 'x') {
            if (Math.abs(camDirection.z) > Math.abs(camDirection.y)) {
                return this.unprojectXY(event.clientX, event.clientY, this.hovered.parent.position.z)
            } else {
                return this.unprojectXZ(event.clientX, event.clientY, this.hovered.parent.position.y)
            }
        } else if (this.hovered.name == 'z') {
            if (Math.abs(camDirection.x) > Math.abs(camDirection.y)) {
                return this.unprojectYZ(event.clientX, event.clientY, this.hovered.parent.position.x)
            } else {
                return this.unprojectXZ(event.clientX, event.clientY, this.hovered.parent.position.y)
            }
        } else if (this.hovered.name == 'rotation y') {
            return this.unprojectXZ(event.clientX, event.clientY, this.hovered.parent.position.y)
        } else {
            throw 'Illegal state'
        }
    }

    private unprojectXZ(mouseX: number, mouseY: number, y = 0) {
        const vec = this.unproject(mouseX, mouseY)
        if (!Number.isFinite(vec.y) || Math.abs(vec.y) < 1e-4) {
            return new Vector3(this.orbit?.target.x || 0, -y, this.orbit?.target.z || 0)
        }
        const distance = (-y - this.camera.position.y) / vec.y
        if (!Number.isFinite(distance) || distance < 0 || distance > 1e6) {
            return new Vector3(this.orbit?.target.x || 0, -y, this.orbit?.target.z || 0)
        }
        return new Vector3().copy(this.camera.position).add(vec.multiplyScalar(distance))
    }

    private unprojectXY(mouseX: number, mouseY: number, z = 0) {
        const vec = this.unproject(mouseX, mouseY)
        if (!Number.isFinite(vec.z) || Math.abs(vec.z) < 1e-4) {
            return new Vector3(this.orbit?.target.x || 0, this.orbit?.target.y || 0, -z)
        }
        const distance = (z + this.camera.position.z) / -vec.z
        if (!Number.isFinite(distance) || distance < 0 || distance > 1e6) {
            return new Vector3(this.orbit?.target.x || 0, this.orbit?.target.y || 0, -z)
        }
        return new Vector3().copy(this.camera.position).add(vec.multiplyScalar(distance))
    }

    private unprojectYZ(mouseX: number, mouseY: number, x = 0) {
        const vec = this.unproject(mouseX, mouseY)
        if (!Number.isFinite(vec.x) || Math.abs(vec.x) < 1e-4) {
            return new Vector3(x, this.orbit?.target.y || 0, this.orbit?.target.z || 0)
        }
        const distance = (x - this.camera.position.x) / vec.x
        if (!Number.isFinite(distance) || distance < 0 || distance > 1e6) {
            return new Vector3(x, this.orbit?.target.y || 0, this.orbit?.target.z || 0)
        }
        return new Vector3().copy(this.camera.position).add(vec.multiplyScalar(distance))
    }

    private getElementBounds(): { left: number, top: number, width: number, height: number } {
        const element = (this.renderer ? this.renderer.domElement : this.div.current) as HTMLElement
        if (!element) {
            return { left: 0, top: 0, width: 1, height: 1 }
        }
        const rect = element.getBoundingClientRect ? element.getBoundingClientRect() : null
        if (rect && rect.width > 0 && rect.height > 0) {
            return { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
        }
        let i: HTMLElement = element
        let top = 0
        let left = 0
        while (i) {
            top += i.offsetTop
            left += i.offsetLeft
            i = i.offsetParent as HTMLElement
        }
        return {
            left,
            top,
            width: element.offsetWidth || 1,
            height: element.offsetHeight || 1
        }
    }

    private unproject(mouseX: number, mouseY: number) {
        const { left, top, width, height } = this.getElementBounds()

        const x = ((mouseX - left) / width) * 2 - 1
        const y = -((mouseY - top) / height) * 2 + 1
        const z = 0.5

        return new Vector3(x, y, z).unproject(this.camera).sub(this.camera.position).normalize()
    }

    // Util

    private normalizeMousePosition(position: ClientPoint) {
        const { left, top, width, height } = this.getElementBounds()
        return new Vector2(
            ((position.clientX - left) / width) * 2 - 1,
            -((position.clientY - top) / height) * 2 + 1
        )
    }

    private calculateDistance() {
        if (this.position_start && this.position_end) {
            const dx = this.position_start.clientX - this.position_end.clientX
            const dy = this.position_start.clientY - this.position_end.clientY
            return Math.sqrt(dx * dx + dy * dy)
        } else {
            return 0
        }
    }

}
