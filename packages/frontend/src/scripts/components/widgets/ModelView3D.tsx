import * as React from 'react'

import { Box3, Event, GridHelper, Group, Intersection, Material, Mesh, MeshStandardMaterial, Object3D, PerspectiveCamera, Raycaster, Scene, Vector2, Vector3, WebGLRenderer } from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls'

import { comparePath } from '../../functions/path'
import { initializeCamera, initializeOrbit, initializeRenderer, initializeScene, reset } from '../../functions/render'

const THRESHOLD = 3

interface ClientPoint {
    clientX: number
    clientY: number
}

interface Props {
    model: Group
    update?: number
    highlighted?: string[]
    marked?: string[]
    selected?: string[]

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

    onNewPartDragEnter?: (pos: Vector3) => void
    onNewPartDrag?: (pos: Vector3) => void
    onNewPartDrop?: (pos: Vector3) => void
    onNewPartDragLeave?: () => void

    placementActive?: boolean
    onPlacementHover?: (pos: Vector3, object?: Object3D, intersections?: Intersection<Object3D<Event>>[]) => void
    onPlacementTap?: (pos: Vector3, object?: Object3D, intersections?: Intersection<Object3D<Event>>[]) => boolean | void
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

    private position_start: ClientPoint
    private position_end: ClientPoint
    private multiTouch = false
    private activeTouchPointerIds = new Set<number>()

    private intersections: Intersection<Object3D<Event>>[] = []
    private hovered: Object3D

    // Constructor

    constructor(props: Props) {
        super(props)
        // Create
        this.div = React.createRef()
        // Bind
        this.resize = this.resize.bind(this)

        this.handleKeyDown = this.handleKeyDown.bind(this)

        this.handleMouseDown = this.handleMouseDown.bind(this)
        this.handleMouseMove = this.handleMouseMove.bind(this)
        this.handleMouseUp = this.handleMouseUp.bind(this)

        this.handleTouchStart = this.handleTouchStart.bind(this)
        this.handleTouchMove = this.handleTouchMove.bind(this)
        this.handleTouchEnd = this.handleTouchEnd.bind(this)
        this.handleTouchCancel = this.handleTouchCancel.bind(this)

        this.handlePointerDownCapture = this.handlePointerDownCapture.bind(this)
        this.handlePointerEndWindow = this.handlePointerEndWindow.bind(this)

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
        this.scene = initializeScene()
        // Camera
        this.camera = initializeCamera(aspect)
        // Renderer
        this.renderer = initializeRenderer(width > 0 ? width : 1, height > 0 ? height : 1, this.paint)
        // Orbit
        this.orbit = initializeOrbit(this.camera, this.renderer)
        // Raycaster
        this.raycaster = new Raycaster()
        // Append
        container.appendChild(this.renderer.domElement)
        // Listen
        window.addEventListener('resize', this.resize)
        window.addEventListener('pointerup', this.handlePointerEndWindow)
        window.addEventListener('pointercancel', this.handlePointerEndWindow)
        container.addEventListener('pointerdown', this.handlePointerDownCapture, { capture: true })
        if (typeof ResizeObserver !== 'undefined') {
            this.resizeObserver = new ResizeObserver(() => this.resize())
            this.resizeObserver.observe(container)
        }
        // Reload
        this.reload()
    }

    override componentDidUpdate() {
        this.reload()
    }

    override componentWillUnmount() {
        const activeModel = this.scene && this.scene.children.length > 0
            ? this.scene.children[this.scene.children.length - 1]
            : this.props.model

        // Revert material
        if (this.select_cache && activeModel) {
            this.revertSelect(activeModel)
            this.select_cache = undefined
        }
        if (this.highlight_cache && activeModel) {
            this.revertHighlight(activeModel)
            this.highlight_cache = undefined
        }

        // Resize & pointer listeners
        window.removeEventListener('resize', this.resize)
        window.removeEventListener('pointerup', this.handlePointerEndWindow)
        window.removeEventListener('pointercancel', this.handlePointerEndWindow)
        if (this.div.current) {
            this.div.current.removeEventListener('pointerdown', this.handlePointerDownCapture, { capture: true })
        }
        if (this.resizeObserver) {
            this.resizeObserver.disconnect()
            this.resizeObserver = undefined
        }
        this.activeTouchPointerIds.clear()

        // Orbit & Renderer
        if (this.orbit) {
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
        return <div className="widget model_view_3d" tabIndex={0} onKeyDown={this.handleKeyDown} onMouseDown={this.handleMouseDown} onMouseMove={this.handleMouseMove} onMouseUp={this.handleMouseUp} onTouchStart={this.handleTouchStart} onTouchMove={this.handleTouchMove} onTouchEnd={this.handleTouchEnd} onTouchCancel={this.handleTouchCancel} onDragEnter={this.handleDragEnter} onDragOver={this.handleDragOver} onDragLeave={this.handleDragLeave} onDrop={this.handleDrop} ref={this.div}/>
    }

    // Public

    focus() {
        this.div.current?.focus()
    }

    resetCamera() {
        if (!this.props.model || !this.camera || !this.orbit) {
            return
        }
        const box = new Box3().setFromObject(this.props.model)
        if (box.isEmpty()) {
            this.camera.near = 1
            this.camera.far = 10000
            this.camera.updateProjectionMatrix()
            this.orbit.target0.set(0, 0, 0)
            this.orbit.position0.set(-230, 100, 200)
            this.orbit.reset()
            return
        }
        reset(this.props.model, this.camera, this.orbit)
        this.camera.updateProjectionMatrix()
    }

    // Core

    private reload() {
        // Reverting highlight and select
        if (this.select_cache && this.scene.children.length > 0) {
            this.revertSelect(this.scene.children[this.scene.children.length - 1])
            this.select_cache = undefined
        }
        if (this.highlight_cache && this.scene.children.length > 0) {
            this.revertHighlight(this.scene.children[this.scene.children.length - 1])
            this.highlight_cache = undefined
        }
        // Updating scene
        if (this.scene.children.length == 0 || this.scene.children[this.scene.children.length - 1] != this.props.model || this.update != this.props.update) {
            // Update
            this.update = this.props.update
            // Scene
            if (this.scene.children.length > 0) {
                this.scene.remove(this.scene.children[this.scene.children.length - 1])
            }
            if (this.props.model) {
                this.scene.add(this.props.model)
            }
            // Orbit
            this.resetCamera()
        }
        // Setting highlight and select
        if (this.props.model && ((this.props.highlighted && this.props.highlighted.length > 0) || (this.props.marked && this.props.marked.length > 0))) {
            this.highlight_cache = {}
            this.setHighlight(this.props.model)
        }
        if (this.props.model && this.props.selected && this.props.selected.length > 0) {
            this.select_cache = {}
            this.setSelect(this.props.model)
        }
        // Resize
        this.resize()
    }

    private resize() {
        if (this.div.current && this.camera && this.renderer) {
            // Size
            const width = this.div.current.offsetWidth
            const height = this.div.current.offsetHeight
            if (width > 0 && height > 0) {
                // Camera
                this.camera.aspect = width / height
                this.camera.updateProjectionMatrix()
                // Renderer
                this.renderer.setSize(width, height)
            }
        }
    }

    private paint() {
        this.orbit.update()
        this.renderer.render(this.scene, this.camera)
    }

    // Highlight

    private highlight_cache: {[uuid: string]: Material | Material[]}

    private disposeMaterial(material: Material | Material[] | undefined) {
        if (!material) {
            return
        }
        if (Array.isArray(material)) {
            for (const item of material) {
                item?.dispose()
            }
        } else {
            material.dispose()
        }
    }

    private setHighlight(object: Object3D, path = '0') {
        // Process object
        if (object.type == 'Mesh') {
            const mesh = object as Mesh
            this.highlight_cache[mesh.uuid] = mesh.material
            const highlightedList = this.props.highlighted || []
            const markedList = this.props.marked || []
            const highlighted = highlightedList.filter(prefix => comparePath(prefix, path)).length > 0
            const marked = markedList.filter(prefix => comparePath(prefix, path)).length > 0
            if (mesh.material instanceof MeshStandardMaterial && !mesh.material.wireframe) {
                if (highlighted && marked) {
                    mesh.material = new MeshStandardMaterial({
                        color: 0x0000ff
                    })
                } else if (highlighted) {
                    mesh.material = new MeshStandardMaterial({
                        color: 0xff0000
                    })
                } else if (marked) {
                    mesh.material = new MeshStandardMaterial({
                        color: 0x00ff00
                    })
                } else {
                    mesh.material = new MeshStandardMaterial({
                        color: 0xffffff, transparent: true, opacity: 0.25
                    })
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
        if (!object || !this.highlight_cache) {
            return
        }
        // Process object
        if (object.type == 'Mesh') {
            const mesh = object as Mesh
            if (mesh.uuid in this.highlight_cache) {
                const original = this.highlight_cache[mesh.uuid]
                if (mesh.material && mesh.material !== original) {
                    this.disposeMaterial(mesh.material)
                }
                mesh.material = original
            }
        }
        // Process children
        for (const child of object.children) {
            this.revertHighlight(child)
        }
    }

    // Select

    private select_cache: {[uuid: string]: Material | Material[]}

    private setSelect(object: Object3D, path = '0') {
        if (object.type == 'Mesh') {
            const mesh = object as Mesh
            this.select_cache[mesh.uuid] = mesh.material
            const selectedList = this.props.selected || []
            if (selectedList.filter(prefix => comparePath(prefix, path)).length > 0) {
                if (Array.isArray(mesh.material)) {
                    const array: Material[] = []
                    for (const material of mesh.material) {
                        const copy = material.clone()
                        if (copy instanceof MeshStandardMaterial) {
                            const standard = copy as MeshStandardMaterial
                            if (!standard.wireframe) {
                                standard.emissive.setScalar(0.1)
                            }
                        }
                        array.push(copy)
                    }
                    mesh.material = array
                } else {
                    const copy = mesh.material.clone()
                    if (copy instanceof MeshStandardMaterial) {
                        const standard = copy as MeshStandardMaterial
                        if (!standard.wireframe) {
                            standard.emissive.setScalar(0.1)
                        }
                    }
                    mesh.material = copy
                }
            }
        }
        for (let index = 0; index < object.children.length; index++) {
            const child = object.children[index]
            this.setSelect(child, `${path}-${index}`)
        }
    }

    private revertSelect(object: Object3D) {
        if (!object || !this.select_cache) {
            return
        }
        if (object.type == 'Mesh') {
            const mesh = object as Mesh
            if (mesh.uuid in this.select_cache) {
                const original = this.select_cache[mesh.uuid]
                if (mesh.material && mesh.material !== original) {
                    this.disposeMaterial(mesh.material)
                }
                mesh.material = original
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
        const grid = this.props.model?.children.find(child => child instanceof GridHelper)
        return this.unprojectXZ(clientX, clientY, grid ? grid.position.y : 0)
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
                if (this.props.onPartDragStart) {
                    if (!this.drag) {
                        this.props.onPartDragStart(
                            this.hovered,
                            this.intersections,
                            this.unprojectXZ(this.position_start.clientX, this.position_start.clientY, this.hovered.position.y)
                        )
                    }
                    if (this.div.current) {
                        this.div.current.style.cursor = 'move'
                    }
                }
                if (this.props.onPartDrag) {
                    this.props.onPartDrag(this.unprojectXZ(this.position_end.clientX, this.position_end.clientY, this.hovered.position.y))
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
                        this.props.onPartDrop(this.unprojectXZ(clientX, clientY, this.hovered.position.y))
                    }
                }
                if (this.div.current) {
                    this.div.current.style.cursor = ''
                }
            }
        } else {
            if (this.props.onPlacementTap && this.props.placementActive !== false) {
                const handled = this.props.onPlacementTap(this.getGridPosition(clientX, clientY), this.hovered, this.intersections)
                if (handled === false && this.props.onClick) {
                    this.props.onClick(this.hovered, this.intersections, isCtrlPressed)
                }
            } else if (this.props.onClick) {
                this.props.onClick(this.hovered, this.intersections, isCtrlPressed)
            }
        }
        this.resetPointerState()
    }

    // Pointer capture coordination for 2-finger pinch-zoom/pan

    private handlePointerDownCapture(event: PointerEvent) {
        if (event.pointerType !== 'touch') {
            return
        }
        this.activeTouchPointerIds.add(event.pointerId)
        if (this.activeTouchPointerIds.size >= 2) {
            this.multiTouch = true
            this.cancelActiveDrag()
            if (this.orbit) {
                this.orbit.enabled = true
            }
        }
    }

    private handlePointerEndWindow(event: PointerEvent) {
        if (event.pointerType === 'touch') {
            this.activeTouchPointerIds.delete(event.pointerId)
        }
    }

    // Mouse

    private handleMouseDown(event: React.MouseEvent) {
        // Check mouse button
        if (event.button != 0) {
            return
        }

        // Remember cursor position
        this.position_start = { clientX: event.clientX, clientY: event.clientY }
        this.position_end = { clientX: event.clientX, clientY: event.clientY }

        // Initialize drag start
        this.drag = false

        // Ensure hovered target is current
        this.updateHovered(event)

        // Disable orbit only when dragging a part or axis
        if (this.orbit) {
            this.orbit.enabled = !this.canDragHovered()
        }
    }

    private handleMouseMove(event: React.MouseEvent) {
        if (this.position_start && this.position_end) {
            // Update cursor position
            this.position_end = { clientX: event.clientX, clientY: event.clientY }

            if (this.canDragHovered()) {
                this.handleDragMove()
            } else if (!this.drag) {
                this.drag = this.calculateDistance() > THRESHOLD
            }
        } else {
            this.updateHovered(event)
            this.emitPlacementHover(event.clientX, event.clientY)
        }
    }

    private handleMouseUp(event: React.MouseEvent) {
        if (this.position_start && this.position_end) {
            this.position_end = { clientX: event.clientX, clientY: event.clientY }
            this.handlePointerRelease(event.clientX, event.clientY, event.ctrlKey)
            if (this.orbit) {
                this.orbit.enabled = true
            }
        }
    }

    // Touch

    private handleTouchStart(event: React.TouchEvent) {
        if (!event.touches || event.touches.length === 0) {
            return
        }

        if (event.touches.length > 1) {
            // 2+ fingers: allow native OrbitControls pinch-zoom / pan
            this.multiTouch = true
            this.cancelActiveDrag()
            if (this.orbit) {
                this.orbit.enabled = true
            }
            return
        }

        const touch = event.touches[0]
        this.multiTouch = false
        this.position_start = { clientX: touch.clientX, clientY: touch.clientY }
        this.position_end = { clientX: touch.clientX, clientY: touch.clientY }
        this.drag = false

        // Raycast 1-finger touch immediately
        this.updateHovered(touch)

        // Disable orbit only for part/axis drag; keep 1-finger background orbit enabled
        if (this.orbit) {
            this.orbit.enabled = !this.canDragHovered()
        }

        this.emitPlacementHover(touch.clientX, touch.clientY)
    }

    private handleTouchMove(event: React.TouchEvent) {
        if (!event.touches || event.touches.length === 0) {
            return
        }

        if (event.touches.length > 1 || this.multiTouch) {
            this.multiTouch = true
            this.cancelActiveDrag()
            if (this.orbit) {
                this.orbit.enabled = true
            }
            return
        }

        if (this.position_start && this.position_end) {
            const touch = event.touches[0]
            this.position_end = { clientX: touch.clientX, clientY: touch.clientY }

            if (this.canDragHovered()) {
                this.handleDragMove()
            } else {
                if (!this.drag) {
                    this.drag = this.calculateDistance() > THRESHOLD
                }
                if (!this.drag) {
                    this.emitPlacementHover(touch.clientX, touch.clientY)
                }
            }
        }
    }

    private handleTouchEnd(event: React.TouchEvent) {
        if (this.multiTouch) {
            if (!event.touches || event.touches.length === 0) {
                this.multiTouch = false
                this.resetPointerState()
                this.clearHovered()
                if (this.orbit) {
                    this.orbit.enabled = true
                }
            }
            return
        }

        const touch = event.changedTouches && event.changedTouches[0]
        if (touch) {
            this.position_end = { clientX: touch.clientX, clientY: touch.clientY }
        }

        if (this.position_start && this.position_end) {
            this.handlePointerRelease(this.position_end.clientX, this.position_end.clientY, Boolean(event.ctrlKey))
        }

        this.clearHovered()
        if (this.orbit) {
            this.orbit.enabled = true
        }
    }

    private handleTouchCancel() {
        this.cancelActiveDrag()
        if (!this.multiTouch) {
            this.clearHovered()
        }
        this.multiTouch = false
        if (this.orbit) {
            this.orbit.enabled = true
        }
    }

    // Drag

    private handleDragEnter(e: React.DragEvent) {
        e.preventDefault()
        if (this.props.onNewPartDragEnter) {
            this.props.onNewPartDragEnter(this.getGridPosition(e.clientX, e.clientY))
        }
    }

    private handleDragOver(e: React.DragEvent) {
        e.preventDefault()
        if (this.props.onNewPartDrag) {
            this.props.onNewPartDrag(this.getGridPosition(e.clientX, e.clientY))
        }
    }

    private handleDrop(e: React.DragEvent) {
        e.preventDefault()
        if (this.props.onNewPartDrop) {
            this.props.onNewPartDrop(this.getGridPosition(e.clientX, e.clientY))
        }
    }

    private handleDragLeave(e: React.DragEvent) {
        e.preventDefault()
        if (this.props.onNewPartDragLeave) {
            this.props.onNewPartDragLeave()
        }
    }

    // Update

    private updateHovered(position: ClientPoint) {
        if (!this.raycaster || !this.camera || !this.scene || !this.div.current) {
            return
        }

        // Remember state
        const intersections = this.intersections
        const hovered = this.hovered

        // Update raycaster
        this.raycaster.setFromCamera(this.normalizeMousePosition(position), this.camera)

        // Compute intersections
        this.intersections = this.raycaster.intersectObjects(this.scene.children, true)

        // Compute hovered
        this.hovered = null

        for (let i = 0; i < this.intersections.length; i++) {
            const intersection = this.intersections[i]
            let iterator = intersection.object
            if (iterator instanceof Mesh) {
                while (iterator && !iterator.name) {
                    iterator = iterator.parent
                }
                if (iterator && iterator.name) {
                    if (this.isAxisObject(iterator)) {
                        if (iterator.parent && iterator.parent.visible) {
                            this.hovered = iterator
                            break
                        }
                    } else if (!this.hovered) {
                        this.hovered = iterator
                    }
                }
            }
        }

        // Update title and cursor
        if (this.hovered) {
            this.div.current.title = this.hovered.name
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

        const distance = (-y - this.camera.position.y) / vec.y

        return new Vector3().copy(this.camera.position).add(vec.multiplyScalar(distance))
    }

    private unprojectXY(mouseX: number, mouseY: number, z = 0) {
        const vec = this.unproject(mouseX, mouseY)

        const distance = (z + this.camera.position.z) / -vec.z

        return new Vector3().copy(this.camera.position).add(vec.multiplyScalar(distance))
    }

    private unprojectYZ(mouseX: number, mouseY: number, x = 0) {
        const vec = this.unproject(mouseX, mouseY)

        const distance = (x - this.camera.position.x) / vec.x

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
