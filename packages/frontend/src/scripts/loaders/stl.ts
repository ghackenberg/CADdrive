import { STLLoader } from 'three/examples/jsm/loaders/STLLoader'

import { CacheAPI } from 'productboard-client'

import { buildThemedMeshGroup } from './loaderTheme'

const STL_LOADER = new STLLoader()

export async function loadSTLModel(path: string) {
    const file = await CacheAPI.loadFile(path)
    return parseSTLModel(file)
}

export async function parseSTLModel(data: ArrayBuffer) {
    const face_geometry = STL_LOADER.parse(data)

    face_geometry.computeVertexNormals()

    return buildThemedMeshGroup(face_geometry)
}