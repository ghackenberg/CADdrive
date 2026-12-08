import * as React from 'react'
import { useEffect, useRef, useState } from 'react'

import { Group, LineSegments, Material, Mesh, Object3D, Texture } from 'three'
import { GLTF } from 'three/examples/jsm/loaders/GLTFLoader'

import { FileClient } from 'productboard-client'
import { parseCustomLDrawModel } from 'productboard-ldraw'

import { ModelGraph, ModelGraphPartDragMeta } from './ModelGraph'
import { ModelView3D } from './ModelView3D'
import {
    makeVariantModelCacheKey,
    resolveEffectiveVariantSelection,
    VariantSelection
} from '../../functions/compareVariants'
import { disposeReplayGroup } from '../../functions/editor'
import { computePath } from '../../functions/path'
import {
    buildVariantSelectionFromPath,
    clearVariantDocumentCache,
    isLDrawCollagePath,
    isVariantBuiltGroup,
    VariantModelCache
} from '../../functions/variantCollage'
import { loadColladaModel } from '../../loaders/collada'
import { loadFBXModel } from '../../loaders/fbx'
import { loadFreeCADModel } from '../../loaders/freecad'
import { loadGLTFModel } from '../../loaders/gltf'
import { LDRAW_LOADER, loadMaterials, loadLDrawModel, pauseLoadLDrawPath, resumeLoadLDrawPath } from '../../loaders/ldraw'
import { loadPLYModel } from '../../loaders/ply'
import { loadSTEPModel } from '../../loaders/step'
import { loadSTLModel } from '../../loaders/stl'
import { ConflictIcon, TreeIcon } from '../icons/EditorIcons'
import { useCompactLayout } from '../layout/BorderLayout'
import { SignatureSidebar } from '../layout/SignatureSidebar'

import LoadIcon from '/src/images/load.png'

type Callback = (part: string, loaded: number, total: number) => void

const STL_MODEL_CACHE: {[path: string]: Group} = {}
const PLY_MODEL_CACHE: {[path: string]: Group} = {}
const FBX_MODEL_CACHE: {[path: string]: Group} = {}
const GLTF_MODEL_CACHE: {[path: string]: GLTF} = {}
const STEP_MODEL_CACHE: {[path: string]: Group} = {}
const COLLADA_MODEL_CACHE: {[path: string]: Group} = {}
const FREECAD_MODEL_CACHE: {[path: string]: Group} = {}

const LDRAW_MODEL_CACHE: {[path: string]: Group} = {}
const LDRAW_LOADED_CACHE: {[path: string]: number} = {}
const LDRAW_TOTAL_CACHE: {[path: string]: number} = {}
const LDRAW_UPDATE_CACHE: {[path: string]: Callback[]} = {}

const CUSTOM_LDRAW_MODEL_CACHE: {[path: string]: Group} = {}
const VARIANT_MODEL_CACHE = new VariantModelCache({
    maxEntries: 16,
    disposeGroup: group => {
        if (group.parent) {
            group.parent.remove(group)
        }
        disposeReplayGroup(group, LDRAW_LOADER.materials || [])
        group.clear()
    }
})
const VARIANT_NON_UVR_CACHE: {[path: string]: true} = {}
const VARIANT_NO_COLLAGE_CACHE: {[path: string]: true} = {}

const GROUP_MODEL_CACHES: {[path: string]: Group}[] = [
    STL_MODEL_CACHE,
    PLY_MODEL_CACHE,
    FBX_MODEL_CACHE,
    STEP_MODEL_CACHE,
    COLLADA_MODEL_CACHE,
    FREECAD_MODEL_CACHE,
    LDRAW_MODEL_CACHE,
    CUSTOM_LDRAW_MODEL_CACHE,
]

const TEXTURE_KEYS = [
    'map',
    'alphaMap',
    'aoMap',
    'bumpMap',
    'displacementMap',
    'emissiveMap',
    'envMap',
    'lightMap',
    'metalnessMap',
    'normalMap',
    'roughnessMap',
    'specularMap',
]

function collectSharedLDrawMaterials(): Set<Material> {
    const shared = new Set<Material>()
    for (const mat of LDRAW_LOADER.materials || []) {
        shared.add(mat)
        const edge = mat.userData?.edgeMaterial
        if (edge instanceof Material) {
            shared.add(edge)
        }
    }
    return shared
}

function disposeMaterial(material: Material, sharedMaterials: Set<Material>) {
    if (!material || sharedMaterials.has(material)) {
        return
    }
    const record = material as unknown as Record<string, unknown>
    for (const key of TEXTURE_KEYS) {
        const tex = record[key]
        if (tex instanceof Texture) {
            tex.dispose()
        }
    }
    material.dispose()
}

function disposeModelResources(root: Object3D | undefined, sharedMaterials: Set<Material>) {
    if (!root) {
        return
    }
    root.traverse(object => {
        if (object instanceof Mesh || object instanceof LineSegments) {
            object.geometry?.dispose()
            const mat = object.material
            if (Array.isArray(mat)) {
                for (const item of mat) {
                    disposeMaterial(item, sharedMaterials)
                }
            } else if (mat) {
                disposeMaterial(mat, sharedMaterials)
            }
        }
    })
}

function disposeGLTFResources(gltf: GLTF | undefined, sharedMaterials: Set<Material>) {
    if (!gltf) {
        return
    }
    const scenes = gltf.scenes && gltf.scenes.length > 0 ? gltf.scenes : (gltf.scene ? [gltf.scene] : [])
    for (const scene of scenes) {
        disposeModelResources(scene, sharedMaterials)
    }
}

function canUseVariantSelection(path: string, selection?: VariantSelection): boolean {
    if (!path || !selection || !isLDrawCollagePath(path)) {
        return false
    }
    if (path in VARIANT_NON_UVR_CACHE) {
        return false
    }
    if (selection.mode === 'collage' && (path in VARIANT_NO_COLLAGE_CACHE)) {
        return false
    }
    return true
}

function getCachedGroup(path: string, selection?: VariantSelection): Group | undefined {
    if (!path) {
        return undefined
    }
    if (canUseVariantSelection(path, selection) && selection) {
        return VARIANT_MODEL_CACHE.get(makeVariantModelCacheKey(path, selection))
    }
    const lower = path.toLowerCase()
    if (lower.endsWith('.stl')) {
        return STL_MODEL_CACHE[path]
    } else if (lower.endsWith('.ply')) {
        return PLY_MODEL_CACHE[path]
    } else if (lower.endsWith('.fbx')) {
        return FBX_MODEL_CACHE[path]
    } else if (lower.endsWith('.dae')) {
        return COLLADA_MODEL_CACHE[path]
    } else if (lower.endsWith('.glb') || lower.endsWith('.gltf')) {
        return GLTF_MODEL_CACHE[path] && GLTF_MODEL_CACHE[path].scene
    } else if (lower.endsWith('.ldr') || lower.endsWith('.mpd')) {
        return LDRAW_MODEL_CACHE[path]
    } else if (lower.endsWith('.ldraw-model')) {
        return CUSTOM_LDRAW_MODEL_CACHE[path]
    } else if (lower.endsWith('.fcstd')) {
        return FREECAD_MODEL_CACHE[path]
    } else if (lower.endsWith('.stp') || lower.endsWith('.step')) {
        return STEP_MODEL_CACHE[path]
    }
    return undefined
}

async function getSTLModel(path: string) {
    if (!(path in STL_MODEL_CACHE)) {
        STL_MODEL_CACHE[path] = await loadSTLModel(path)
    }
    return STL_MODEL_CACHE[path]
}

async function getPLYModel(path: string) {
    if (!(path in PLY_MODEL_CACHE)) {
        PLY_MODEL_CACHE[path] = await loadPLYModel(path)
    }
    return PLY_MODEL_CACHE[path]
}

async function getFBXModel(path: string) {
    if (!(path in FBX_MODEL_CACHE)) {
        FBX_MODEL_CACHE[path] = await loadFBXModel(path)
    }
    return FBX_MODEL_CACHE[path]
}

async function getGLTFModel(path: string) {
    if (!(path in GLTF_MODEL_CACHE)) {
        GLTF_MODEL_CACHE[path] = await loadGLTFModel(path)
    }
    return GLTF_MODEL_CACHE[path]
}

async function getSTEPModel(path: string) {
    if (!(path in STEP_MODEL_CACHE)) {
        STEP_MODEL_CACHE[path] = await loadSTEPModel(path)
    }
    return STEP_MODEL_CACHE[path]
}

async function getColladaModel(path: string) {
    if (!(path in COLLADA_MODEL_CACHE)) {
        COLLADA_MODEL_CACHE[path] = await loadColladaModel(path)
    }
    return COLLADA_MODEL_CACHE[path]
}

async function getFreeCADModel(path: string) {
    if (!(path in FREECAD_MODEL_CACHE)) {
        FREECAD_MODEL_CACHE[path] = await loadFreeCADModel(path)
    }
    return FREECAD_MODEL_CACHE[path]
}

function trackLDrawModel(path: string, callback: Callback) {
    // Subscribe
    if (!(path in LDRAW_UPDATE_CACHE)) {
        LDRAW_UPDATE_CACHE[path] = []
    }
    LDRAW_UPDATE_CACHE[path].push(callback)

    // Unsubscribe
    return () => {
        const callbacks = LDRAW_UPDATE_CACHE[path]
        if (!callbacks) {
            return
        }
        const index = callbacks.indexOf(callback)
        if (index !== -1) {
            callbacks.splice(index, 1)
        }
        if (callbacks.length == 0) {
            pauseLoadLDrawPath(path)
        }
    }
}

async function getLDrawModel(path: string) {
    if (!(path in LDRAW_MODEL_CACHE)) {
        LDRAW_MODEL_CACHE[path] = await loadLDrawModel(path, (part, loaded, total) => {
            LDRAW_LOADED_CACHE[path] = loaded
            LDRAW_TOTAL_CACHE[path] = total
            for (const callback of LDRAW_UPDATE_CACHE[path] || []) {
                callback(part, loaded, total)
            }
        })
    } else {
        resumeLoadLDrawPath(path)
    }
    return LDRAW_MODEL_CACHE[path]
}

async function getCustomLDrawModel(path: string) {
    if (!(path in CUSTOM_LDRAW_MODEL_CACHE)) {
        const file = await FileClient.getFile(path)
        const data = new TextDecoder().decode(file)
        CUSTOM_LDRAW_MODEL_CACHE[path] = await parseCustomLDrawModel(LDRAW_LOADER, loadMaterials(), data)
    }
    return CUSTOM_LDRAW_MODEL_CACHE[path]
}

async function loadModelByPath(path: string): Promise<Group> {
    const lower = path.toLowerCase()
    if (lower.endsWith('.stl')) {
        return getSTLModel(path)
    } else if (lower.endsWith('.ply')) {
        return getPLYModel(path)
    } else if (lower.endsWith('.dae')) {
        return getColladaModel(path)
    } else if (lower.endsWith('.fbx')) {
        return getFBXModel(path)
    } else if (lower.endsWith('.glb') || lower.endsWith('.gltf')) {
        const model = await getGLTFModel(path)
        return model.scene
    } else if (lower.endsWith('.ldr') || lower.endsWith('.mpd')) {
        return getLDrawModel(path)
    } else if (lower.endsWith('.ldraw-model')) {
        return getCustomLDrawModel(path)
    } else if (lower.endsWith('.fcstd')) {
        return getFreeCADModel(path)
    } else if (lower.endsWith('.stp') || lower.endsWith('.step')) {
        return getSTEPModel(path)
    }
    throw new Error(`Unsupported 3D model format: ${path}`)
}

async function loadModelWithVariantSelection(path: string, selection?: VariantSelection): Promise<Group> {
    if (canUseVariantSelection(path, selection) && selection) {
        const cacheKey = makeVariantModelCacheKey(path, selection)
        const startGen = VARIANT_MODEL_CACHE.getGeneration(path)
        const built = await VARIANT_MODEL_CACHE.getOrBuild(cacheKey, path, () =>
            buildVariantSelectionFromPath(path, selection)
        )
        if (built) {
            return built
        }
        if (VARIANT_MODEL_CACHE.getGeneration(path) === startGen) {
            if (selection.mode === 'collage') {
                VARIANT_NO_COLLAGE_CACHE[path] = true
            } else {
                VARIANT_NON_UVR_CACHE[path] = true
            }
        }
    }
    return loadModelByPath(path)
}

export function clearModel(path: string) {
    if (!path) {
        return
    }
    const sharedMaterials = collectSharedLDrawMaterials()

    for (const cache of GROUP_MODEL_CACHES) {
        if (path in cache) {
            disposeModelResources(cache[path], sharedMaterials)
            delete cache[path]
        }
    }

    VARIANT_MODEL_CACHE.clearPath(path)
    clearVariantDocumentCache(path)
    delete VARIANT_NON_UVR_CACHE[path]
    delete VARIANT_NO_COLLAGE_CACHE[path]

    if (path in GLTF_MODEL_CACHE) {
        disposeGLTFResources(GLTF_MODEL_CACHE[path], sharedMaterials)
        delete GLTF_MODEL_CACHE[path]
    }

    if (path in LDRAW_LOADED_CACHE || path in LDRAW_TOTAL_CACHE || path in LDRAW_UPDATE_CACHE) {
        pauseLoadLDrawPath(path)
        delete LDRAW_LOADED_CACHE[path]
        delete LDRAW_TOTAL_CACHE[path]
        delete LDRAW_UPDATE_CACHE[path]
    }
}

export const FileView3D = (props: {
    path: string
    comparePath?: string
    splitRatio?: number
    variantCollage?: boolean
    variantSelection?: VariantSelection
    hideGraph?: boolean
    graphOpen?: boolean
    onGraphOpenChange?: (open: boolean) => void
    hideInlineGraphToggle?: boolean
    mouse: boolean
    highlighted?: string[]
    marked?: string[]
    selected?: string[]
    preserveOriginalOnMarked?: boolean
    partDragMeta?: ModelGraphPartDragMeta
    onPartTreeDragStart?: (object: Object3D, path: string, event: React.DragEvent<HTMLElement>) => void
    partReferenceDragEnabled?: boolean
    partReferenceDragMode?: boolean
    onPartReferenceDragStart?: (object: Object3D, point: { clientX: number; clientY: number }) => void
    onPartReferenceDragMove?: (object: Object3D, point: { clientX: number; clientY: number }) => void
    onPartReferenceDragEnd?: (object: Object3D, point: { clientX: number; clientY: number }, cancelled: boolean) => void
    onModelsLoaded?: (models: { model?: Group, compareModel?: Group }) => void
    over?: (object: Object3D) => void
    out?: (object: Object3D) => void
    click?: (object: Object3D) => void
}) => {
    const { hideGraph, graphOpen, onGraphOpenChange, hideInlineGraphToggle, onModelsLoaded } = props
    const isCompactLayout = useCompactLayout()

    // CONSTANTS

    const over = props.over || function(object) {
        setSelected([computePath(object)])
    }
    const out = props.out || function() {
        setSelected([])
    }

    // INITIAL STATES

    const effectiveSelection = resolveEffectiveVariantSelection(props.variantSelection, props.variantCollage)
    const selectionKey = effectiveSelection ? makeVariantModelCacheKey('sel', effectiveSelection) : ''
    const effectiveSelectionRef = useRef<VariantSelection | undefined>(effectiveSelection)
    effectiveSelectionRef.current = effectiveSelection
    const prevPathRef = useRef<string | undefined>(props.path)
    const prevComparePathRef = useRef<string | undefined>(props.comparePath)

    const initialGroup = getCachedGroup(props.path, effectiveSelection)
    const isLDrawStream = Boolean(props.path && (props.path.toLowerCase().endsWith('.ldr') || props.path.toLowerCase().endsWith('.mpd')))
    const initialLoaded = isLDrawStream ? LDRAW_LOADED_CACHE[props.path] : undefined
    const initialTotal = isLDrawStream ? LDRAW_TOTAL_CACHE[props.path] : undefined
    const isCompareLDrawStream = Boolean(props.comparePath && (props.comparePath.toLowerCase().endsWith('.ldr') || props.comparePath.toLowerCase().endsWith('.mpd')))
    const initialCompareLoaded = isCompareLDrawStream && props.comparePath ? LDRAW_LOADED_CACHE[props.comparePath] : undefined
    const initialCompareTotal = isCompareLDrawStream && props.comparePath ? LDRAW_TOTAL_CACHE[props.comparePath] : undefined

    // STATES

    // Entities
    const [group, setGroup] = useState<Group>(initialGroup)
    const [compareGroup, setCompareGroup] = useState<Group>(props.comparePath ? getCachedGroup(props.comparePath, effectiveSelection) : undefined)
    const [error, setError] = useState<string>()
    const [compareError, setCompareError] = useState<boolean>(false)
    const [loaded, setLoaded] = useState<number>(initialLoaded)
    const [total, setTotal] = useState<number>(initialTotal)
    const [compareLoaded, setCompareLoaded] = useState<number>(initialCompareLoaded)
    const [compareTotal, setCompareTotal] = useState<number>(initialCompareTotal)
    const [update, setUpdate] = useState<number>(0)

    // Interactions
    const [toggle, setToggle] = useState(false)
    const [isGraphExpanded, setIsGraphExpanded] = useState(false)
    const [selected, setSelected] = useState<string[]>(props.selected)

    const isCollageActive = Boolean(effectiveSelection && isVariantBuiltGroup(group))
    const isCompareCollageActive = Boolean(effectiveSelection && isVariantBuiltGroup(compareGroup))
    const isStreamLoading = !error && !isCollageActive && isLDrawStream && (loaded === undefined || total === undefined || loaded !== total)
    const isCompareStreamLoading = Boolean(props.comparePath) && !compareError && !isCompareCollageActive && isCompareLDrawStream && (compareLoaded === undefined || compareTotal === undefined || compareLoaded !== compareTotal)
    const isAnyStreamLoading = isStreamLoading || isCompareStreamLoading

    // EFFECTS

    useEffect(() => {
        const stream = Boolean(props.path && (props.path.toLowerCase().endsWith('.ldr') || props.path.toLowerCase().endsWith('.mpd')))
        if (stream && !isCollageActive) {
            setLoaded(LDRAW_LOADED_CACHE[props.path])
            setTotal(LDRAW_TOTAL_CACHE[props.path])
            return trackLDrawModel(props.path, (_part, loadedCount, totalCount) => {
                setLoaded(loadedCount)
                setTotal(totalCount)
                if (totalCount > 0 && loadedCount >= totalCount) {
                    setUpdate(prev => prev + 1)
                }
            })
        } else {
            setLoaded(undefined)
            setTotal(undefined)
            return () => {/**/}
        }
    }, [props.path, isCollageActive])

    useEffect(() => {
        const stream = Boolean(props.comparePath && (props.comparePath.toLowerCase().endsWith('.ldr') || props.comparePath.toLowerCase().endsWith('.mpd')))
        if (stream && props.comparePath && !isCompareCollageActive) {
            setCompareLoaded(LDRAW_LOADED_CACHE[props.comparePath])
            setCompareTotal(LDRAW_TOTAL_CACHE[props.comparePath])
            return trackLDrawModel(props.comparePath, (_part, loadedCount, totalCount) => {
                setCompareLoaded(loadedCount)
                setCompareTotal(totalCount)
                if (totalCount > 0 && loadedCount >= totalCount) {
                    setUpdate(prev => prev + 1)
                }
            })
        } else {
            setCompareLoaded(undefined)
            setCompareTotal(undefined)
            return () => {/**/}
        }
    }, [props.comparePath, isCompareCollageActive])

    useEffect(() => {
        if (!group || !isVariantBuiltGroup(group)) {
            return undefined
        }
        VARIANT_MODEL_CACHE.acquire(group)
        return () => {
            VARIANT_MODEL_CACHE.release(group)
        }
    }, [group])

    useEffect(() => {
        if (!compareGroup || !isVariantBuiltGroup(compareGroup)) {
            return undefined
        }
        VARIANT_MODEL_CACHE.acquire(compareGroup)
        return () => {
            VARIANT_MODEL_CACHE.release(compareGroup)
        }
    }, [compareGroup])

    useEffect(() => {
        let exec = true
        const activeSelection = effectiveSelectionRef.current
        const pathChanged = prevPathRef.current !== props.path
        prevPathRef.current = props.path
        setError(undefined)
        if (props.path) {
            const cached = getCachedGroup(props.path, activeSelection)
            if (cached || pathChanged || !canUseVariantSelection(props.path, activeSelection)) {
                setGroup(cached)
            }
            loadModelWithVariantSelection(props.path, activeSelection)
                .then(loadedGroup => {
                    if (exec) {
                        setGroup(loadedGroup)
                    }
                })
                .catch(err => {
                    console.error(`Failed to load 3D model "${props.path}":`, err)
                    if (exec) {
                        setGroup(undefined)
                        setError(err instanceof Error ? err.message : String(err))
                    }
                })
        } else {
            setGroup(undefined)
        }
        return () => { exec = false }
    }, [props.path, selectionKey])

    useEffect(() => {
        let exec = true
        const activeSelection = effectiveSelectionRef.current
        const comparePathChanged = prevComparePathRef.current !== props.comparePath
        prevComparePathRef.current = props.comparePath
        setCompareError(false)
        if (props.comparePath) {
            const cached = getCachedGroup(props.comparePath, activeSelection)
            if (cached || comparePathChanged || !canUseVariantSelection(props.comparePath, activeSelection)) {
                setCompareGroup(cached)
            }
            loadModelWithVariantSelection(props.comparePath, activeSelection)
                .then(loadedGroup => {
                    if (exec) {
                        setCompareGroup(loadedGroup)
                    }
                })
                .catch(err => {
                    console.error(`Failed to load compare 3D model "${props.comparePath}":`, err)
                    if (exec) {
                        setCompareGroup(undefined)
                        setCompareError(true)
                    }
                })
        } else {
            setCompareGroup(undefined)
        }
        return () => { exec = false }
    }, [props.comparePath, selectionKey])

    useEffect(() => { setSelected(props.selected) }, [props.selected])

    useEffect(() => {
        if (!isAnyStreamLoading) {
            onModelsLoaded?.({ model: group, compareModel: compareGroup })
        }
    }, [group, compareGroup, update, isAnyStreamLoading, onModelsLoaded])

    // RETURN

    const primaryActive = isLDrawStream && !isCollageActive && !error
    const compareActive = Boolean(props.comparePath) && isCompareLDrawStream && !isCompareCollageActive && !compareError
    const activeLoaded = (primaryActive && typeof loaded === 'number' ? loaded : 0) + (compareActive && typeof compareLoaded === 'number' ? compareLoaded : 0)
    const activeTotal = (primaryActive && typeof total === 'number' && total > 0 ? total : 0) + (compareActive && typeof compareTotal === 'number' && compareTotal > 0 ? compareTotal : 0)
    const progressPercent = activeTotal > 0 ? Math.min(100, Math.floor(activeLoaded / activeTotal * 100)) : 0
    const isControlledGraph = graphOpen !== undefined
    const effectiveGraphOpen = isControlledGraph ? Boolean(graphOpen) : toggle
    const showGraphPanel = !hideGraph && (!isControlledGraph || effectiveGraphOpen)
    const showInlineToggle = !hideGraph && !hideInlineGraphToggle
    const effectiveGraphExpanded = !isCompactLayout && showGraphPanel && isGraphExpanded

    useEffect(() => {
        if (isCompactLayout || !showGraphPanel) {
            setIsGraphExpanded(false)
        }
    }, [isCompactLayout, showGraphPanel])

    const handleToggleGraph = () => {
        const nextOpen = !effectiveGraphOpen
        if (!isControlledGraph) {
            setToggle(nextOpen)
        }
        onGraphOpenChange?.(nextOpen)
    }

    const rootClassName = [
        'widget',
        'file_view_3d',
        effectiveGraphOpen ? 'toggle' : '',
        effectiveGraphExpanded ? 'graph-expanded' : '',
        isControlledGraph ? (effectiveGraphOpen ? 'graph-controlled graph-open' : 'graph-controlled graph-closed') : '',
        hideGraph ? 'no-graph' : ''
    ].filter(Boolean).join(' ')

    return (
        <div className={rootClassName}>
            {group ? (
                <>
                    {showGraphPanel && (
                        <SignatureSidebar
                            side='right'
                            mode='floating'
                            size='compact'
                            open={true}
                            ariaLabel='Model Parts'
                            title='Model Parts'
                            titleIcon={<TreeIcon/>}
                            className='file-view-graph-sidebar'
                            expanded={effectiveGraphExpanded}
                            onExpandToggle={() => setIsGraphExpanded(prev => !prev)}
                            onClose={isControlledGraph ? () => onGraphOpenChange?.(false) : (effectiveGraphOpen ? handleToggleGraph : undefined)}
                            closeLabel='Close Model Parts'
                            closeTitle='Close Model Parts'
                            bodyScrollable={true}
                        >
                            {isAnyStreamLoading ? (
                                <div className='widget model_graph'>
                                    Loading ...
                                </div>
                            ) : (
                                <ModelGraph model={group} highlighted={props.highlighted} marked={props.marked} selected={selected} partDragMeta={props.partDragMeta} onPartDragStart={props.onPartTreeDragStart} over={over} out={out} click={props.click}/>
                            )}
                        </SignatureSidebar>
                    )}

                    {isAnyStreamLoading ? (
                        <img src={LoadIcon} className='icon medium position center animation spin app-mono-icon'/>
                    ) : (
                        <ModelView3D
                            model={group}
                            compareModel={compareGroup}
                            splitRatio={props.splitRatio}
                            update={update}
                            highlighted={props.highlighted}
                            marked={props.marked}
                            selected={selected}
                            preserveOriginalOnMarked={props.preserveOriginalOnMarked}
                            partReferenceDragEnabled={props.partReferenceDragEnabled}
                            partReferenceDragMode={props.partReferenceDragMode}
                            onPartReferenceDragStart={props.onPartReferenceDragStart}
                            onPartReferenceDragMove={props.onPartReferenceDragMove}
                            onPartReferenceDragEnd={props.onPartReferenceDragEnd}
                            onMouseOver={over}
                            onMouseOut={out}
                            onClick={props.click}
                        />
                    )}

                    {isAnyStreamLoading && (
                        <div className='progress_bar'>
                            <div className='indicator' style={{width: `${progressPercent}%`}}></div>
                            <div className='text'>{progressPercent}%</div>
                        </div>
                    )}

                    {showInlineToggle && (
                        <button
                            type='button'
                            className='file-view-graph-toggle'
                            aria-expanded={effectiveGraphOpen}
                            aria-label={effectiveGraphOpen ? 'Close Model Parts' : 'Open Model Parts'}
                            title={effectiveGraphOpen ? 'Close Model Parts' : 'Open Model Parts'}
                            onClick={handleToggleGraph}
                        >
                            <TreeIcon/>
                        </button>
                    )}
                </>
            ) : error ? (
                <div className='position center error file_view_error' role='alert'>
                    <ConflictIcon className='icon medium' title='Model load error'/>
                    <p>Unable to load 3D model.</p>
                </div>
            ) : (
                <img src={LoadIcon} className='icon medium position center animation spin app-mono-icon'/>
            )}
        </div>
    )

}
