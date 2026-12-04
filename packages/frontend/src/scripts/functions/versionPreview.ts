import { Group } from 'three'

import { parseFreeCADModel } from 'productboard-freecad'

import { render } from './render'
import { parseBRep } from '../loaders/brep'
import { parseColladaModel } from '../loaders/collada'
import { parseFBXModel } from '../loaders/fbx'
import { parseGLTFModel } from '../loaders/gltf'
import { parseLDrawModel } from '../loaders/ldraw'
import { parsePLYModel } from '../loaders/ply'
import { parseSTEPModel } from '../loaders/step'
import { parseSTLModel } from '../loaders/stl'

export interface VersionPreviewResult {
    blob: Blob | null
    dataUrl: string | null
}

export async function renderVersionFilePreview(file: File): Promise<VersionPreviewResult> {
    try {
        const lower = file.name.toLowerCase()
        let group: Group | undefined
        if (lower.endsWith('.fcstd')) {
            group = await parseFreeCADModel(file.stream(), parseBRep)
        } else if (lower.endsWith('.fbx')) {
            group = await parseFBXModel(await file.arrayBuffer())
        } else if (lower.endsWith('.stl')) {
            group = await parseSTLModel(await file.arrayBuffer())
        } else if (lower.endsWith('.glb') || lower.endsWith('.gltf')) {
            const gltf = await parseGLTFModel(await file.arrayBuffer())
            group = gltf.scene
        } else if (lower.endsWith('.dae')) {
            group = await parseColladaModel(await file.text())
        } else if (lower.endsWith('.ply')) {
            group = await parsePLYModel(await file.text())
        } else if (lower.endsWith('.ldr') || lower.endsWith('.mpd')) {
            group = await parseLDrawModel(`preview-${Date.now()}`, await file.text(), undefined, false)
        } else if (lower.endsWith('.stp') || lower.endsWith('.step')) {
            group = await parseSTEPModel(await file.text())
        }
        if (!group) {
            return { blob: null, dataUrl: null }
        }
        const rendered = await render(group.clone(true), 1000, 1000)
        return {
            blob: rendered.blob || null,
            dataUrl: rendered.dataUrl || null
        }
    } catch {
        return { blob: null, dataUrl: null }
    }
}