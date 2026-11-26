import gl from 'gl'
import Jimp from 'jimp'
import { ACESFilmicToneMapping, AmbientLight, Box3, DirectionalLight, EdgesGeometry, Group, LineBasicMaterial, LineSegments, LoadingManager, Mesh, MeshPhongMaterial, Object3D, PerspectiveCamera, Scene, Vector3, WebGLRenderer, sRGBEncoding } from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls'
import { ColladaLoader } from 'three/examples/jsm/loaders/ColladaLoader'
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader'
import { LDrawLoader } from 'three/examples/jsm/loaders/LDrawLoader'
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader'

import { parseCustomLDrawModel } from 'productboard-ldraw'

type HeadlessGLContext = ReturnType<typeof gl>

function ensureHeadlessAnimationPolyfill() {
    const globalRef = globalThis as unknown as {
        self?: typeof globalThis
        requestAnimationFrame?: (callback: (time: number) => void) => number
        cancelAnimationFrame?: (handle: number) => void
    }
    if (typeof globalRef.requestAnimationFrame !== 'function') {
        globalRef.requestAnimationFrame = () => 0
    }
    if (typeof globalRef.cancelAnimationFrame !== 'function') {
        globalRef.cancelAnimationFrame = () => {
            // noop in headless Node environment
        }
    }
    if (typeof globalRef.self === 'undefined') {
        globalRef.self = globalRef as unknown as typeof globalThis
    }
}

ensureHeadlessAnimationPolyfill()

interface HeadlessCanvas {
    width: number
    height: number
    style: { touchAction: string }
    getContext: () => HeadlessGLContext
    addEventListener: () => void
    removeEventListener: () => void
}

interface LDrawLoaderParseable {
    parse: (data: string, onLoad: (group: Group) => void, onError?: (error: unknown) => void) => void
}

function initializeScene() {
    const ambient_light = new AmbientLight(0xffffff, 0.5)
    const directional_light = new DirectionalLight(0xffffff, 1)

    const scene = new Scene()
    scene.add(ambient_light)
    scene.add(directional_light)
    scene.add(new Object3D())

    return scene
}

function initializeCamera(aspect = 1, near = 1, far = 1) {
    const camera = new PerspectiveCamera(45, aspect, near, far)

    return camera
}

function initializeCanvas(context: HeadlessGLContext, width = 1, height = 1): HeadlessCanvas {
    return {
        width,
        height,
        style: {
            touchAction: 'none'
        },
        getContext: () => {
            return context
        },
        addEventListener: () => {
            // empty
        },
        removeEventListener: () => {
            // empty
        },
    }
}

function initializeContext(width = 1, height = 1): HeadlessGLContext {
    return gl(width, height, { preserveDrawingBuffer: true })
}

function initializeRenderer(canvas: HeadlessCanvas, context: HeadlessGLContext) {
    const antialias = true
    const alpha = true
    const logarithmicDepthBuffer = true
    
    const renderer = new WebGLRenderer({
        antialias,
        alpha,
        logarithmicDepthBuffer,
        canvas: canvas as unknown as HTMLCanvasElement,
        context
    })
    renderer.outputEncoding = sRGBEncoding
    renderer.toneMapping = ACESFilmicToneMapping

    return renderer
}

function initializeOrbit(camera: PerspectiveCamera, renderer: WebGLRenderer) {
    const orbit = new OrbitControls(camera, renderer.domElement)

    return orbit
}

function reset(model: Group, camera: PerspectiveCamera, orbit: OrbitControls) {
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

const TASKS: { model: Group, width: number, height: number, resolve: (value: Jimp) => void, reject: (reason?: unknown) => void }[] = []

let THREAD: NodeJS.Timeout | null = null

function scheduleNextRender() {
    if (TASKS.length > 0) {
        THREAD = setTimeout(renderNext, 0)
    } else {
        THREAD = null
    }
}

function renderNext() {
    const task = TASKS.shift()
    if (!task) {
        THREAD = null
        return
    }
    const { model, width, height, resolve, reject } = task

    let context: HeadlessGLContext | undefined
    let renderer: WebGLRenderer | undefined
    let orbit: OrbitControls | undefined

    try {
        ensureHeadlessAnimationPolyfill()

        // Scene
        const scene = initializeScene()
        scene.remove(scene.children[scene.children.length - 1])
        scene.add(model)

        // Camera
        const camera = initializeCamera()
        camera.aspect = width / height
        camera.updateProjectionMatrix()

        // Context
        context = initializeContext(width, height)
        if (!context) {
            throw new Error('Failed to create headless WebGL context')
        }

        // Canvas
        const canvas = initializeCanvas(context, width, height)

        // Renderer
        renderer = initializeRenderer(canvas, context)

        // Orbit
        orbit = initializeOrbit(camera, renderer)

        // Prepare
        reset(model, camera, orbit)

        // Render
        renderer.render(scene, camera)

        // Write buffer
        const buffer = new Uint8Array(width * height * 4)
        context.readPixels(0, 0, width, height, context.RGBA, context.UNSIGNED_BYTE, buffer)

        // Write image
        new Jimp(width, height, (error, image) => {
            scheduleNextRender()
            if (error) {
                reject(error)
            } else {
                const data = image.bitmap.data
                for (let x = 0; x < width; x++) {
                    for (let y = 0; y < height; y++) {
                        const bufferOffset = y * width * 4 + x * 4
                        const dataOffset = (height - y - 1) * width * 4 + x * 4
                        data[dataOffset + 0] = buffer[bufferOffset + 0]
                        data[dataOffset + 1] = buffer[bufferOffset + 1]
                        data[dataOffset + 2] = buffer[bufferOffset + 2]
                        data[dataOffset + 3] = buffer[bufferOffset + 3]
                    }
                }
                resolve(image)
            }
        })
    } catch (error) {
        scheduleNextRender()
        reject(error)
    } finally {
        try {
            renderer?.setAnimationLoop(null)
            renderer?.dispose()
        } catch (disposeError) {
            console.warn(new Date(), 'Renderer dispose warning:', disposeError)
        }
        try {
            orbit?.dispose()
        } catch (orbitError) {
            console.warn(new Date(), 'OrbitControls dispose warning:', orbitError)
        }
        try {
            context?.getExtension('STACKGL_destroy_context')?.destroy()
        } catch (contextError) {
            console.warn(new Date(), 'WebGL context destroy warning:', contextError)
        }
    }
}

function render(model: Group, width: number, height: number): Promise<Jimp> {
    return new Promise<Jimp>((resolve, reject) => {
        TASKS.push({ model, width, height, resolve, reject })
        if (!THREAD) {
            THREAD = setTimeout(renderNext, 0)
        }
    })
}

const LOADING_MANAGER = new LoadingManager()

LOADING_MANAGER.setURLModifier(url => {
    if (url.indexOf('/') == -1) {
        return `http://localhost:3001/rest/parts/${url}`
    } else {
        return `http://localhost:3001/rest/parts/${url.substring(url.lastIndexOf('/') + 1)}`
    }
})

const LDRAW_LOADER = new LDrawLoader(LOADING_MANAGER)

LDRAW_LOADER.smoothNormals = false

let MATERIAL_LOADING: Promise<void>

export async function renderLDraw(model: string, width: number, height: number) {
    if (!MATERIAL_LOADING) {
        MATERIAL_LOADING = LDRAW_LOADER.preloadMaterials('LDConfig.ldr')
    }
    await MATERIAL_LOADING
    return new Promise<Jimp>((resolve, reject) => {
        (LDRAW_LOADER as unknown as LDrawLoaderParseable).parse(model, (group: Group) => {
            // Fix coordinates
            group.rotation.x = Math.PI
            // Render and resolve/reject
            render(group, width, height).then(resolve).catch(reject)
        }, reject)
    })
}

export async function renderCustomLDraw(model: string, width: number, height: number) {
    if (!MATERIAL_LOADING) {
        MATERIAL_LOADING = LDRAW_LOADER.preloadMaterials('LDConfig.ldr')
    }
    const group = await parseCustomLDrawModel(LDRAW_LOADER, MATERIAL_LOADING, model)
    return await render(group, width, height)
}

const FBX_LOADER = new FBXLoader()

export async function renderFbx(buffer: Buffer, width: number, height: number) {
    const group = FBX_LOADER.parse(buffer, '')

    return await render(group, width, height)
}

const DAE_LOADER = new ColladaLoader()

export async function renderDae(buffer: string, width: number, height: number) {
    const model = DAE_LOADER.parse(buffer, '')
    const group = new Group()
     
    for (const child of model.scene.children) {
        group.add(child)
    }
    group.rotateX(Math.PI * 3 / 2)
    group.rotateZ(Math.PI * 3 / 2)

    return await render(group, width, height)
}

const GLTF_LOADER = new GLTFLoader()

export async function renderGlb(buffer: Buffer, width: number, height: number) {
    const array = new ArrayBuffer(buffer.length)
    const view = new Uint8Array(array)
    for (let i = 0; i < buffer.length; i++) {
        view[i] = buffer[i]
    }
    return new Promise<Jimp>((resolve, reject) => {
        GLTF_LOADER.parse(array, undefined, model => {
            render(model.scene, width, height).then(resolve).catch(reject)
        }, error => {
            reject(error)
        })
    })
}

const STL_LOADER = new STLLoader()

export async function renderStl(buffer: Buffer, width: number, height: number) {
    const face_geometry = STL_LOADER.parse(buffer)
    const face_material = new MeshPhongMaterial({ color: 'orange' })

    const edge_geometry = new EdgesGeometry(face_geometry.clone(), 45)
    const edge_material = new LineBasicMaterial({ color: 'yellow' })

    const face_mesh = new Mesh(face_geometry, face_material)
    const edge_mesh = new LineSegments(edge_geometry, edge_material)

    const group = new Group()
    group.add(edge_mesh)
    group.add(face_mesh)

    return await render(group, width, height)
}

const PLY_LOADER = new PLYLoader()

export async function renderPly(buffer: string, width: number, height: number) {
    const face_geometry = PLY_LOADER.parse(buffer)
    const face_material = new MeshPhongMaterial({ color: 'orange' })

    const edge_geometry = new EdgesGeometry(face_geometry.clone(), 45)
    const edge_material = new LineBasicMaterial({ color: 'yellow' })

    const face_mesh = new Mesh(face_geometry, face_material)
    const edge_mesh = new LineSegments(edge_geometry, edge_material)

    const group = new Group()
    group.add(edge_mesh)
    group.add(face_mesh)

    return await render(group, width, height)
}