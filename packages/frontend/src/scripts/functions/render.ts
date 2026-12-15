import { ACESFilmicToneMapping, AmbientLight, Box3, DirectionalLight, Group, LineSegments, Material, Mesh, MeshStandardMaterial, Object3D, PerspectiveCamera, Scene, WebGLRenderer, sRGBEncoding } from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls'

import { getOriginalMaterial, isEditableModelObject, isSharedLDrawMaterial } from 'productboard-ldraw'

import { resolveObjectByPath } from './commentPreviews'
import { disposeTransientMaterials } from './editor'
import { FEM_OVERLAY_GROUP_NAME, getGhostBaseMaterial, isGhostMaterial } from './femOverlay'
import { applyCameraResetToBox, computeModelContentBox } from './modelFraming'
import {
    buildVariantCollageOverlay,
    computeCollageCameraPlacement,
    disposeVariantCollageOverlay,
    getCompactVariantLabelMetrics,
    getVariantCollageBoxBounds,
    getVariantCollageOverlayColor,
    ProjectedVariantLabelInput,
    projectVariantBoxAnchors,
    ResolvedVariantLabelPosition,
    resolveVariantLabelPositions
} from './variantCollageLayout'
import { getInitialResolvedTheme, ResolvedTheme } from '../contexts/Theme'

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

const SCENE_LIGHTING_PRESETS: Record<ResolvedTheme, { ambient: number; key: number; fill: number }> = {
    light: { ambient: 0.125, key: 1, fill: 0.25 },
    dark: { ambient: 0.34, key: 1.05, fill: 0.45 }
}

export function syncSceneLightingTheme(
    scene: Scene | Object3D | null | undefined,
    theme: ResolvedTheme = getInitialResolvedTheme()
): void {
    if (!scene) {
        return
    }
    const preset = SCENE_LIGHTING_PRESETS[theme]
    let directionalIdx = 0
    scene.traverse(node => {
        if (node instanceof AmbientLight) {
            node.intensity = preset.ambient
        } else if (node instanceof DirectionalLight) {
            const role = node.userData?.['themeLightRole']
            if (role === 'key' || (role === undefined && directionalIdx === 0)) {
                node.intensity = preset.key
            } else if (role === 'fill' || (role === undefined && directionalIdx === 1)) {
                node.intensity = preset.fill
            }
            directionalIdx++
        }
    })
}

export function initializeScene(theme: ResolvedTheme = getInitialResolvedTheme()) {
    const preset = SCENE_LIGHTING_PRESETS[theme]
    const ambient_light = new AmbientLight(0xffffff, preset.ambient)
    ambient_light.userData['themeLightRole'] = 'ambient'

    const directional_light = new DirectionalLight(0xffffff, preset.key)
    directional_light.position.set(1, 1, 1)
    directional_light.userData['themeLightRole'] = 'key'

    const directional_light_2 = new DirectionalLight(0xffffff, preset.fill)
    directional_light_2.position.set(-1, -1, -1)
    directional_light_2.userData['themeLightRole'] = 'fill'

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

export { applyCameraResetToBox, computeModelContentBox }

export function reset(model: Group, camera: PerspectiveCamera, orbit: OrbitControls) {
    const box = computeModelContentBox(model)
    applyCameraResetToBox(box, camera, orbit)
}

export function render(
    model: Group,
    width: number,
    height: number,
    theme: ResolvedTheme = getInitialResolvedTheme()
): Promise<{ blob: Blob, dataUrl: string }> {
    const task = renderQueue.then(() => new Promise<{ blob: Blob, dataUrl: string }>((resolve, reject) => {
        try {
            const { scene, camera, renderer, orbit } = getOffscreenContext()
            syncSceneLightingTheme(scene, theme)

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

function isMaterialOrArray(value: unknown): value is Material | Material[] {
    return value instanceof Material || (Array.isArray(value) && value.length > 0 && value.every(item => item instanceof Material))
}

function isSelectionHighlightClone(material: Material): boolean {
    return (
        material instanceof MeshStandardMaterial &&
        !isSharedLDrawMaterial(material) &&
        Math.abs(material.emissive.r - 0.1) < 0.01 &&
        Math.abs(material.emissive.g - 0.1) < 0.01 &&
        Math.abs(material.emissive.b - 0.1) < 0.01
    )
}

function resolveCleanMaterialForNode(
    src: Mesh | LineSegments,
    borrowedMaterials: Set<Material>,
    transientMaterials: Set<Material>
): Material | Material[] {
    const weakOriginal = getOriginalMaterial(src)
    const nonGhostWeak = weakOriginal && !isGhostMaterial(weakOriginal) ? weakOriginal : undefined

    const legacyRaw = src.userData?.['originalMaterial']
    const nonGhostLegacy = isMaterialOrArray(legacyRaw) && !isGhostMaterial(legacyRaw) ? legacyRaw : undefined

    const ghostBase = getGhostBaseMaterial(src)
    const nonGhostPrev = ghostBase && !isGhostMaterial(ghostBase) ? ghostBase : undefined

    const candidate = nonGhostWeak ?? nonGhostLegacy ?? nonGhostPrev ?? src.material

    const sanitizeSingle = (mat: Material): Material => {
        if (!(mat instanceof Material)) {
            return mat
        }
        if (isGhostMaterial(mat)) {
            const cleanClone = mat.clone()
            cleanClone.transparent = false
            cleanClone.opacity = 1
            cleanClone.depthWrite = true
            transientMaterials.add(cleanClone)
            return cleanClone
        }
        if (src instanceof Mesh && isSelectionHighlightClone(mat)) {
            const cleanClone = mat.clone()
            if (cleanClone instanceof MeshStandardMaterial) {
                cleanClone.emissive.setScalar(0)
            }
            transientMaterials.add(cleanClone)
            return cleanClone
        }
        borrowedMaterials.add(mat)
        return mat
    }

    if (Array.isArray(candidate)) {
        return candidate.map(sanitizeSingle)
    }
    return sanitizeSingle(candidate)
}

function syncCleanClonedTree(
    src: Object3D,
    dst: Object3D,
    borrowedMaterials: Set<Material>,
    transientMaterials: Set<Material>
): void {
    if (dst.userData && 'originalMaterial' in dst.userData) {
        delete dst.userData['originalMaterial']
    }
    if (dst instanceof Mesh || dst instanceof LineSegments) {
        dst.material = resolveCleanMaterialForNode(src as Mesh | LineSegments, borrowedMaterials, transientMaterials)
    }
    for (let i = dst.children.length - 1; i >= 0; i--) {
        const dstChild = dst.children[i]
        const srcChild = src.children[i]
        if (!dstChild) {
            continue
        }
        if (dstChild.name === FEM_OVERLAY_GROUP_NAME || dstChild.userData?.['isFemOverlay']) {
            dst.remove(dstChild)
            continue
        }
        if (srcChild) {
            syncCleanClonedTree(srcChild, dstChild, borrowedMaterials, transientMaterials)
        }
    }
}

export async function renderCleanPreviewBlob(
    sourceGroup: Group,
    width = 1000,
    height = 1000,
    theme: ResolvedTheme = getInitialResolvedTheme()
): Promise<Blob | null> {
    const previewGroup = new Group()
    previewGroup.position.copy(sourceGroup.position)
    previewGroup.rotation.copy(sourceGroup.rotation)
    previewGroup.scale.copy(sourceGroup.scale)

    const borrowedMaterials = new Set<Material>()
    const transientMaterials = new Set<Material>()

    for (const child of sourceGroup.children) {
        if (isEditableModelObject(child)) {
            const cloned = child.clone(true)
            syncCleanClonedTree(child, cloned, borrowedMaterials, transientMaterials)
            previewGroup.add(cloned)
        }
    }
    if (previewGroup.children.length === 0) {
        for (const mat of transientMaterials) {
            if (typeof (mat as { dispose?: unknown }).dispose === 'function') {
                mat.dispose()
            }
        }
        return null
    }
    try {
        const result = await render(previewGroup, width, height, theme)
        return result.blob || null
    } catch {
        return null
    } finally {
        if (offscreenContext && offscreenContext.scene.children.includes(previewGroup)) {
            offscreenContext.scene.remove(previewGroup)
            offscreenContext.scene.add(new Object3D())
        }
        disposeTransientMaterials(previewGroup, Array.from(borrowedMaterials))
        for (const mat of transientMaterials) {
            if (typeof (mat as { dispose?: unknown }).dispose === 'function') {
                mat.dispose()
            }
        }
        previewGroup.clear()
    }
}

function truncateLabelText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
    const trimmed = text.trim()
    if (!trimmed || ctx.measureText(trimmed).width <= maxWidth) {
        return trimmed
    }
    const ellipsis = '…'
    let lo = 0
    let hi = trimmed.length
    while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2)
        const candidate = trimmed.slice(0, mid).trimEnd() + ellipsis
        if (ctx.measureText(candidate).width <= maxWidth) {
            lo = mid
        } else {
            hi = mid - 1
        }
    }
    return lo > 0 ? trimmed.slice(0, lo).trimEnd() + ellipsis : ellipsis
}

function traceRoundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number): void {
    const r = Math.min(radius, width * 0.5, height * 0.5)
    ctx.beginPath()
    ctx.moveTo(x + r, y)
    ctx.lineTo(x + width - r, y)
    ctx.arcTo(x + width, y, x + width, y + r, r)
    ctx.lineTo(x + width, y + height - r)
    ctx.arcTo(x + width, y + height, x + width - r, y + height, r)
    ctx.lineTo(x + r, y + height)
    ctx.arcTo(x, y + height, x, y + height - r, r)
    ctx.lineTo(x, y + r)
    ctx.arcTo(x, y, x + r, y, r)
    ctx.closePath()
}

export interface VariantLabelPillStyle {
    fill: string
    stroke: string
    text: string
    shadow: string
}

const VARIANT_LABEL_PILL_STYLES: Record<ResolvedTheme, VariantLabelPillStyle> = {
    light: {
        fill: 'rgba(255, 255, 255, 0.94)',
        stroke: 'rgba(37, 99, 235, 0.78)',
        text: '#1e3a8a',
        shadow: 'rgba(15, 23, 42, 0.18)'
    },
    dark: {
        fill: 'rgba(28, 35, 45, 0.92)',
        stroke: 'rgba(96, 165, 250, 0.78)',
        text: '#bfdbfe',
        shadow: 'rgba(0, 0, 0, 0.42)'
    }
}

export function getVariantLabelPillStyle(
    theme: ResolvedTheme = getInitialResolvedTheme()
): VariantLabelPillStyle {
    return VARIANT_LABEL_PILL_STYLES[theme]
}

function drawVariantLabelPill(
    ctx: CanvasRenderingContext2D,
    text: string,
    pos: ResolvedVariantLabelPosition,
    theme: ResolvedTheme = getInitialResolvedTheme()
): void {
    const width = pos.right - pos.left
    const height = pos.bottom - pos.top
    const pillStyle = getVariantLabelPillStyle(theme)

    ctx.save()
    ctx.shadowColor = pillStyle.shadow
    ctx.shadowBlur = 6
    ctx.shadowOffsetX = 0
    ctx.shadowOffsetY = 2
    traceRoundedRect(ctx, pos.left, pos.top, width, height, height * 0.5)
    ctx.fillStyle = pillStyle.fill
    ctx.fill()

    ctx.shadowColor = 'transparent'
    ctx.shadowBlur = 0
    ctx.shadowOffsetY = 0
    ctx.lineWidth = 2.5
    ctx.strokeStyle = pillStyle.stroke
    ctx.stroke()

    ctx.fillStyle = pillStyle.text
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(text, pos.centerX, pos.centerY + 0.5)
    ctx.restore()
}

export function renderVariantCollagePreview(
    collageGroup: Group,
    width = 480,
    height = 480,
    theme: ResolvedTheme = getInitialResolvedTheme()
): Promise<{ dataUrl: string }> {
    const task = renderQueue.then(() => new Promise<{ dataUrl: string }>((resolve, reject) => {
        const { scene, camera, renderer, orbit } = getOffscreenContext()
        syncSceneLightingTheme(scene, theme)
        const prevPixelRatio = renderer.getPixelRatio()
        const wrapperGroup = new Group()
        const overlay = buildVariantCollageOverlay(collageGroup, {
            color: getVariantCollageOverlayColor('primary', theme),
            opacity: 0.92
        })

        try {
            wrapperGroup.add(collageGroup)
            if (overlay) {
                wrapperGroup.add(overlay)
            }

            scene.remove(scene.children[scene.children.length - 1])
            scene.add(wrapperGroup)
            wrapperGroup.updateMatrixWorld(true)

            const box = new Box3().setFromObject(wrapperGroup)
            const placement = computeCollageCameraPlacement(
                box.isEmpty()
                    ? { minX: -40, maxX: 40, minY: 0, maxY: 40, minZ: -40, maxZ: 40 }
                    : {
                        minX: box.min.x,
                        maxX: box.max.x,
                        minY: box.min.y,
                        maxY: box.max.y,
                        minZ: box.min.z,
                        maxZ: box.max.z
                    },
                width / height,
                camera.fov
            )

            camera.near = placement.near
            camera.far = placement.far
            camera.aspect = width / height
            camera.updateProjectionMatrix()

            orbit.target0.set(...placement.target)
            orbit.position0.set(...placement.position)
            orbit.reset()
            camera.position.set(...placement.position)
            camera.lookAt(...placement.target)
            camera.updateMatrixWorld(true)

            const webglWidth = Math.max(120, Math.round(width * 0.56))
            const webglHeight = Math.max(120, Math.round(height * 0.56))
            renderer.setPixelRatio(1)
            renderer.setSize(webglWidth, webglHeight)
            renderer.render(scene, camera)

            const canvas = document.createElement('canvas')
            canvas.width = width
            canvas.height = height
            const ctx = canvas.getContext('2d')
            if (!ctx) {
                throw new Error('Failed to acquire 2D context for variant collage preview')
            }
            ctx.clearRect(0, 0, width, height)
            ctx.drawImage(renderer.domElement, 0, 0, width, height)

            const boxBounds = getVariantCollageBoxBounds(collageGroup)
            const projected = projectVariantBoxAnchors(boxBounds, collageGroup.matrixWorld, camera, width, height)
            if (projected.length > 0) {
                const metrics = getCompactVariantLabelMetrics(boxBounds.length, width)
                ctx.font = `700 ${metrics.fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`
                const maxTextWidth = Math.max(24, metrics.maxPillWidth - metrics.paddingX * 2)

                const truncatedLabels = projected.map(entry => truncateLabelText(ctx, entry.bounds.displayName, maxTextWidth))
                const labelInputs: ProjectedVariantLabelInput[] = projected.map((entry, idx) => {
                    const textWidth = Math.ceil(ctx.measureText(truncatedLabels[idx]).width)
                    const pillWidth = Math.min(metrics.maxPillWidth, Math.max(metrics.pillHeight, textWidth + metrics.paddingX * 2))
                    return {
                        index: entry.index,
                        anchorX: entry.anchorX,
                        anchorY: entry.anchorY,
                        width: pillWidth,
                        height: metrics.pillHeight
                    }
                })

                const resolved = resolveVariantLabelPositions(labelInputs, width, height, {
                    gapAboveAnchor: metrics.gapAboveAnchor,
                    gapX: metrics.gapX,
                    gapY: metrics.gapY,
                    edgePadding: metrics.edgePadding
                })
                const resolvedByIndex = new Map(resolved.map(pos => [pos.index, pos]))

                projected.forEach((entry, idx) => {
                    const pos = resolvedByIndex.get(entry.index)
                    if (pos) {
                        drawVariantLabelPill(ctx, truncatedLabels[idx], pos, theme)
                    }
                })
            }

            resolve({ dataUrl: canvas.toDataURL('image/png') })
        } catch (error) {
            reject(error)
        } finally {
            renderer.setPixelRatio(prevPixelRatio)
            if (scene.children.includes(wrapperGroup)) {
                scene.remove(wrapperGroup)
                scene.add(new Object3D())
            }
            if (collageGroup.parent === wrapperGroup) {
                wrapperGroup.remove(collageGroup)
            }
            disposeVariantCollageOverlay(overlay)
            wrapperGroup.clear()
        }
    }))
    renderQueue = task.catch(() => undefined)
    return task
}

export function renderHighlightedModelPreview(
    model: Object3D,
    highlightedPaths: string[],
    width = 960,
    height = 600,
    theme: ResolvedTheme = getInitialResolvedTheme()
): Promise<Blob | null> {
    const task = renderQueue.then(() => new Promise<Blob | null>(resolve => {
        const { scene, camera, renderer, orbit } = getOffscreenContext()
        const prevPixelRatio = renderer.getPixelRatio()
        const originalParent = model.parent
        const originalMaterials = new Map<Mesh, Material | Material[]>()
        const transientMaterials: Material[] = []

        const highlightedMeshes = new Set<Mesh>()
        for (const path of highlightedPaths) {
            const target = resolveObjectByPath(model, path)
            if (!target) continue
            target.traverse(node => {
                if (node instanceof Mesh) {
                    highlightedMeshes.add(node)
                }
            })
        }

        const highlightMat = new MeshStandardMaterial({
            color: 0x2563eb,
            emissive: 0x1d4ed8,
            emissiveIntensity: 0.35,
            roughness: 0.4,
            metalness: 0.1
        })
        transientMaterials.push(highlightMat)

        try {
            syncSceneLightingTheme(scene, theme)

            if (highlightedMeshes.size > 0) {
                model.traverse(node => {
                    if (!(node instanceof Mesh)) return
                    originalMaterials.set(node, node.material)
                    if (highlightedMeshes.has(node)) {
                        node.material = highlightMat
                    } else {
                        const baseMat = Array.isArray(node.material) ? node.material[0] : node.material
                        const dimmed = new MeshStandardMaterial({
                            color: baseMat && 'color' in baseMat ? (baseMat as MeshStandardMaterial).color : 0x94a3b8,
                            transparent: true,
                            opacity: 0.22,
                            depthWrite: false,
                            roughness: 0.7
                        })
                        transientMaterials.push(dimmed)
                        node.material = dimmed
                    }
                })
            }

            scene.remove(scene.children[scene.children.length - 1])
            scene.add(model)
            model.updateMatrixWorld(true)

            const box = computeModelContentBox(model)
            camera.aspect = width / height
            applyCameraResetToBox(box, camera, orbit)

            renderer.setPixelRatio(1)
            renderer.setSize(width, height)
            renderer.render(scene, camera)

            renderer.domElement.toBlob(blob => resolve(blob), 'image/png')
        } catch {
            resolve(null)
        } finally {
            for (const [mesh, mat] of originalMaterials.entries()) {
                mesh.material = mat
            }
            for (const mat of transientMaterials) {
                mat.dispose()
            }
            renderer.setPixelRatio(prevPixelRatio)
            if (scene.children.includes(model)) {
                scene.remove(model)
                scene.add(new Object3D())
            }
            if (originalParent && originalParent !== model.parent) {
                originalParent.add(model)
            }
        }
    }))
    renderQueue = task.catch(() => undefined)
    return task
}