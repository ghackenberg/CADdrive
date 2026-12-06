import { BufferGeometry, EdgesGeometry, Group, LineBasicMaterial, LineSegments, Mesh, Object3D } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader'

import { CacheAPI } from 'productboard-client'

import { getStepEdgeColor, STEP_EDGE_ROLE, syncStepEdgesTheme } from './loaderTheme'
import { runWorkerTask } from '../worker'

export { getStepEdgeColor, syncStepEdgesTheme }

const TEXT_DECODER = new TextDecoder()

const GLTF = new GLTFLoader()

export async function loadSTEPModel(path: string) {
    const file = await CacheAPI.loadFile(path)
    const text = TEXT_DECODER.decode(file)
    return parseSTEPModel(text)
}

export async function parseSTEPModel(data: string) {
    const glbBytes = await runWorkerTask('stp', data)
    const buffer = glbBytes.slice().buffer
    return new Promise<Group>((resolve, reject) => {
        GLTF.parse(buffer, undefined, gltf => {
            gltf.scene.rotateX(-Math.PI / 2)
            postProcess(gltf.scene)
            resolve(gltf.scene)
        }, reject)
    })
}

function postProcess(object: Object3D) {
    for (const child of [...object.children]) {
        postProcess(child)
    }

    if (object instanceof Mesh) {
        object.name = undefined
        
        const geometry = object.geometry as BufferGeometry

        const edge_geometry = new EdgesGeometry(geometry.clone(), 45)
        const edge_material = new LineBasicMaterial({ color: getStepEdgeColor() })

        const lines = new LineSegments(edge_geometry, edge_material)
        lines.userData['themeEdgeRole'] = STEP_EDGE_ROLE
        lines.position.copy(object.position)
        lines.rotation.copy(object.rotation)
        lines.scale.copy(object.scale)

        object.parent.add(lines)
    }
}