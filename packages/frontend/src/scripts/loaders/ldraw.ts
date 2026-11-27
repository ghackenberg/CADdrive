import shortid from "shortid"
import * as THREE from "three"
import { LDrawLoader } from 'three/examples/jsm/loaders/LDrawLoader'

import { CacheAPI, ensureFirebase, ensureLDrawIndex, getFirebaseRuntimeSync, hasLDrawIndexLoaded, resolveLDrawPartUrl, resolveLDrawPartUrlSync } from 'productboard-client'
import { getOriginalMaterial, Model, parseLDrawSnippet, Parser, wrapPartGroup } from "productboard-ldraw"

// eslint-disable-next-line @typescript-eslint/no-unused-vars
const empty = (_part: string, _loaded: number, _total: number) => {/**/}

const TEXT_DECODER = new TextDecoder()

const LOADING_MANAGER = new THREE.LoadingManager().setURLModifier(url => resolveLDrawPartUrlSync(url))

export const LDRAW_LOADER = new LDrawLoader(LOADING_MANAGER)

LDRAW_LOADER.smoothNormals = false

let materialLoadingPromise: Promise<void> | null = null

export function loadMaterials(): Promise<void> {
    if (!materialLoadingPromise) {
        materialLoadingPromise = ensureFirebase()
            .then(async () => {
                const ldConfigUrl = await resolveLDrawPartUrl('LDConfig.ldr')
                await LDRAW_LOADER.preloadMaterials(ldConfigUrl)
                console.log('Materials loaded!')
            })
            .catch(error => {
                if (LDRAW_LOADER.materials.length === 0) {
                    LDRAW_LOADER.setMaterials([])
                }
                console.warn('Failed to load LDConfig.ldr, continuing with default LDraw materials:', error)
            })
    }
    return materialLoadingPromise
}

export async function getMaterials() {
    await loadMaterials()
    return LDRAW_LOADER.materials
}

export function getMaterialColor(material: THREE.Material) {
    if ('color' in material && material.color instanceof THREE.Color) {
        const r = Math.round(material.color.r * 255)
        const g = Math.round(material.color.g * 255)
        const b = Math.round(material.color.b * 255)
        return `rgb(${r},${g},${b})`
    } else {
        throw 'Material type not supported!'
    }
}

function readMaterialCode(material: THREE.Material | THREE.Material[] | null | undefined): string | undefined {
    if (!material) {
        return undefined
    }
    const list = Array.isArray(material) ? material : [material]
    for (const item of list) {
        const code = (item as { userData?: Record<string, unknown> } | undefined)?.userData?.['code']
        if (code !== undefined && code !== null && String(code).length > 0) {
            return String(code)
        }
    }
    return undefined
}

export function getObjectMaterialCode(object: THREE.Object3D): string {
    let found: string | undefined
    object.traverse(node => {
        if (found !== undefined) {
            return
        }
        if (node instanceof THREE.Mesh) {
            found =
                readMaterialCode(getOriginalMaterial(node)) ??
                readMaterialCode(node.userData?.['originalMaterial'] as THREE.Material | THREE.Material[] | undefined) ??
                readMaterialCode(node.material)
        }
    })
    if (found !== undefined) {
        return found
    }
    object.traverse(node => {
        if (found !== undefined) {
            return
        }
        if (node instanceof THREE.LineSegments && !(node instanceof THREE.GridHelper || node instanceof THREE.BoxHelper)) {
            found =
                readMaterialCode(getOriginalMaterial(node)) ??
                readMaterialCode(node.material)
        }
    })
    return found ?? '16'
}

export async function loadLDrawModel(path: string, update = empty) {
    const file = await CacheAPI.loadFile(path)
    const text = TEXT_DECODER.decode(file)
    return parseLDrawModel(path, text, update)
}

const LDRAW_PAUSE: {[path: string]: boolean} = {}
const LDRAW_RESUME: {[path: string]: () => void} = {}
const LDRAW_ACTIVE: {[path: string]: () => Promise<void>} = {}

export function pauseLoadLDrawPath(path: string) {
    LDRAW_PAUSE[path] = true
}

export function resumeLoadLDrawPath(path: string) {
    LDRAW_PAUSE[path] = false

    // Resume running load process
    LDRAW_RESUME[path] && LDRAW_RESUME[path]()
}

export async function parseLDrawModel(path: string, data: string, update: typeof empty = empty, asynchron = true) {
    const notifyUpdate = typeof update === 'function' ? update : empty
    LDRAW_PAUSE[path] = false

    LDRAW_ACTIVE[path] = async () => {
        if (LDRAW_PAUSE[path]) {
            // Wait for load process to be resumed
            return new Promise<void>(resolve => {
                LDRAW_RESUME[path] = resolve
            })
        } else {
            // Continue load process
            return
        }
    }

    const model = new Parser().parse(data)

    if (asynchron && model.files.length > 0) {
        const group = new THREE.Group()
        const total = countParts(model, model.files[0])
        if (total === 0) {
            setTimeout(() => notifyUpdate(path, 1, 1), 0)
        } else {
            parseModel(path, group, model, model.files[0], 0, total, notifyUpdate).catch(error => {
                console.error('Failed to load LDraw model parts:', error)
            })
        }
        group.rotation.x = Math.PI
        return group
    } else {
        if (!asynchron || model.shapes.length > 0) {
            const group = await parseFull(data)
            group.rotation.x = Math.PI
            setTimeout(() => notifyUpdate(path, 1, 1), 0)
            return group
        } else {
            const group = new THREE.Group()
            const total = countParts(model, model)
            if (total === 0) {
                setTimeout(() => notifyUpdate(path, 1, 1), 0)
            } else {
                parseModel(path, group, model, model, 0, total, notifyUpdate).catch(error => {
                    console.error('Failed to load LDraw model parts:', error)
                })
            }
            group.rotation.x = Math.PI
            return group
        }
    }
}

function countParts(context: Model, model: Model) {
    let count = 0

    for (const reference of model.references) {
        if (reference.file.toLowerCase().endsWith('.dat')) {
            count++
        } else if (reference.file in context.fileIndex) {
            count += countParts(context, context.fileIndex[reference.file])
        }
    }

    return count
}

async function pause(milliseconds: number) {
    return new Promise<void>(resolve => {
        setTimeout(resolve, milliseconds)
    })
}

async function parseModel(path: string, group: THREE.Group, context: Model, model: Model, loaded: number, total: number, update = empty, time = Date.now()) {

    update(undefined, loaded, total)

    for (const reference of model.references) {

        // Check if load process is active and wait, if necessary, for load process to be resumed
        await LDRAW_ACTIVE[path]()

        if (reference.file.toLowerCase().endsWith('.dat')) {

            // Load part

            const submodel = await parseFull(reference.line)
            const partId = shortid()
            const wrapped = wrapPartGroup(submodel, reference.file, partId)

            if (wrapped.children.length === 1) {
                const partGroup = wrapped.children[0]
                if (partGroup) {
                    if (!partGroup.userData['id']) {
                        partGroup.userData['id'] = partId
                    }
                    if (!partGroup.name) {
                        partGroup.name = reference.file
                    }
                    group.add(partGroup)
                }
            } else if (wrapped.children.length > 1) {
                const partGroup = new THREE.Group()
                partGroup.name = reference.file
                partGroup.userData['id'] = partId
                for (const child of [...wrapped.children]) {
                    partGroup.add(child)
                }
                group.add(partGroup)
            }

            loaded++

            update(reference.file, loaded, total)

        } else if (reference.file in context.fileIndex) {

            // Load submodel

            const submodel = context.fileIndex[reference.file]

            const child = new THREE.Group()
            child.name = reference.file
            child.userData = {
                id: shortid(),
                name: reference.file,
                submodel: reference.file,
                isSubmodel: true
            }

            const matrix = new THREE.Matrix4().set(
                reference.orientation.a, reference.orientation.b, reference.orientation.c, reference.position.x,
                reference.orientation.d, reference.orientation.e, reference.orientation.f, reference.position.y,
                reference.orientation.g, reference.orientation.h, reference.orientation.i, reference.position.z,
                0, 0, 0, 1
            )

            const position = new THREE.Vector3()
            const quaternion = new THREE.Quaternion()
            const scale = new THREE.Vector3()

            matrix.decompose(position, quaternion, scale)

            child.position.copy(position)
            child.quaternion.copy(quaternion)
            child.scale.copy(scale)

            group.add(child)

            // Continue loading submodel
            const result = await parseModel(path, child, context, submodel, loaded, total, update, time)

            loaded = result.loaded

            time = result.time
        }

        if (Date.now() - time > 1000 / 60) {
            await pause(0)

            time = Date.now()
        }
    }

    return { loaded, time }
}

async function parseFull(data: string) {
    await loadMaterials()
    if (!getFirebaseRuntimeSync()) {
        await ensureFirebase()
    }
    if (!hasLDrawIndexLoaded()) {
        await ensureLDrawIndex().catch(() => null)
    }
    return parseLDrawSnippet(LDRAW_LOADER, data)
}