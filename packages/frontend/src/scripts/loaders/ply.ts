import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader'

import { CacheAPI } from 'productboard-client'

import { buildThemedMeshGroup } from './loaderTheme'

const TEXT_DECODER = new TextDecoder()

const PLY_LOADER = new PLYLoader()

export async function loadPLYModel(path: string) {
    const file = await CacheAPI.loadFile(path)
    const text = TEXT_DECODER.decode(file)
    return parsePLYModel(text)
}

export async function parsePLYModel(data: string) {
    const face_geometry = PLY_LOADER.parse(data)
    
    face_geometry.computeVertexNormals()

    return buildThemedMeshGroup(face_geometry)
}