import { ACESFilmicToneMapping, AmbientLight, Box3, DirectionalLight, Group, Object3D, PerspectiveCamera, Scene, Vector3, WebGLRenderer, sRGBEncoding } from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls'

import { disposeObjectResources, isEditableModelObject } from 'productboard-ldraw'

let offscreenContext: {
    scene: Scene
    camera: PerspectiveCamera
    renderer: WebGLRenderer
    orbit: OrbitControls
} | undefined

let renderQueue: Promise<unknown> = Promise.resolve()

function getOffscreenContext() {
    if (!offscreenContext) {
        const scene = initializeScene()
        const camera = initializeCamera()
        const renderer = initializeRenderer()
        const orbit = initializeOrbit(camera, renderer)
        offscreenContext = { scene, camera, renderer, orbit }
    }
    return offscreenContext
}

export function initializeScene() {
    const ambient_light = new AmbientLight(0xffffff, 0.125)

    const directional_light = new DirectionalLight(0xffffff, 1)
    directional_light.position.set(1, 1, 1)

    const directional_light_2 = new DirectionalLight(0xffffff, 0.25)
    directional_light_2.position.set(-1, -1, -1)

    const scene = new Scene()
    scene.add(ambient_light)
    scene.add(directional_light)
    scene.add(directional_light_2)
    scene.add(new Object3D())

    return scene
}

export function initializeCamera(aspect = 1, near = 1, far = 1) {
    const camera = new PerspectiveCamera(45, aspect, near, far)

    return camera
}

export function initializeRenderer(width = 1, height = 1, loop: XRFrameRequestCallback = undefined) {
    const renderer = new WebGLRenderer({ antialias: true, alpha: true, logarithmicDepthBuffer: true })
    renderer.outputEncoding = sRGBEncoding
    renderer.toneMapping = ACESFilmicToneMapping
    renderer.setPixelRatio(window.devicePixelRatio)
    renderer.setSize(width, height)
    renderer.setAnimationLoop(loop)

    return renderer
}

export function initializeOrbit(camera: PerspectiveCamera, renderer: WebGLRenderer) {
    const orbit = new OrbitControls(camera, renderer.domElement)
    orbit.enableDamping = true

    return orbit
}

export function reset(model: Group, camera: PerspectiveCamera, orbit: OrbitControls) {
    // Analyze
    const box = new Box3().setFromObject(model)
    const center = box.isEmpty() ? new Vector3(0, 0, 0) : box.getCenter(new Vector3())
    const size = box.isEmpty() ? new Vector3(1, 1, 1) : box.getSize(new Vector3())
    const rawRadius = Math.max(size.x, Math.max(size.y, size.z)) * 0.75
    const radius = Number.isFinite(rawRadius) && rawRadius > 0 ? rawRadius : 1

    // Camera
    camera.near = radius * 0.01
    camera.far = radius * 100
    camera.updateProjectionMatrix()

    // Orbit
    orbit.target0.copy(center)
    orbit.position0.set(-2.3, 1, 2).multiplyScalar(radius).add(center)
    orbit.reset()
}

export function render(model: Group, width: number, height: number): Promise<{ blob: Blob, dataUrl: string }> {
    const task = renderQueue.then(() => new Promise<{ blob: Blob, dataUrl: string }>((resolve, reject) => {
        try {
            const { scene, camera, renderer, orbit } = getOffscreenContext()

            // Scene
            scene.remove(scene.children[scene.children.length - 1])
            scene.add(model)

            // Camera
            camera.aspect = width / height
            camera.updateProjectionMatrix()

            // Prepare
            reset(model, camera, orbit)

            // Renderer
            renderer.setSize(width, height)
            renderer.render(scene, camera)

            // Convert to data URL
            const dataUrl = renderer.domElement.toDataURL()
            // Convert to blob
            renderer.domElement.toBlob(blob => {
                if (!blob) {
                    reject(new Error('Failed to encode offscreen render as PNG blob'))
                    return
                }
                resolve({ blob, dataUrl })
            })
        } catch (error) {
            reject(error)
        }
    }))
    renderQueue = task.catch(() => undefined)
    return task
}

export async function renderCleanPreviewBlob(sourceGroup: Group, width = 1000, height = 1000): Promise<Blob | null> {
    const previewGroup = new Group()
    previewGroup.position.copy(sourceGroup.position)
    previewGroup.rotation.copy(sourceGroup.rotation)
    previewGroup.scale.copy(sourceGroup.scale)
    for (const child of sourceGroup.children) {
        if (isEditableModelObject(child)) {
            previewGroup.add(child.clone(true))
        }
    }
    if (previewGroup.children.length === 0) {
        return null
    }
    try {
        const result = await render(previewGroup, width, height)
        return result.blob || null
    } catch {
        return null
    } finally {
        disposeObjectResources(previewGroup)
    }
}