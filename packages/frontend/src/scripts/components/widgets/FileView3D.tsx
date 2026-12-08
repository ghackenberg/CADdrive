import * as React from 'react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

import { Group, LineSegments, Material, Mesh, Object3D, Texture } from 'three'
import { GLTF } from 'three/examples/jsm/loaders/GLTFLoader'

import { FileClient } from 'productboard-client'
import {
    canonicalizeUvrId,
    deriveUvrVariant,
    findUvrConfiguration,
    parseCustomLDrawModel,
    parseUvrModel,
    UvrFeatureNode,
    UvrModel,
    validateUvrSelection
} from 'productboard-ldraw'

import { ModelGraph, ModelGraphPartDragMeta } from './ModelGraph'
import { ModelView3D } from './ModelView3D'
import {
    makeVariantModelCacheKey,
    resolveEffectiveVariantSelection,
    VariantSelection
} from '../../functions/compareVariants'
import { disposeReplayGroup } from '../../functions/editor'
import { CompareDiffPartRole, CompareDisplayMode } from '../../functions/modelTreeDiff'
import { computePath } from '../../functions/path'
import { humanizeUvrViolation } from '../../functions/plainLabels'
import {
    activateUvrFeatureSelection,
    applyConstraintAutoFixSelection,
    applyUvrVisibilityFilter,
    buildUvrFeatureOptions,
    buildUvrNamedVariantOptions,
    defaultFeatureSelection,
    findMatchingUvrConfigurationId,
    resolveUvrFeaturesAlongPath,
    sameFeatureSet,
    toggleUvrFeatureSelection
} from '../../functions/uvrStudioHelpers'
import {
    buildVariantSelectionFromPath,
    clearVariantDocumentCache,
    isLDrawCollagePath,
    isVariantBuiltGroup,
    loadLDrawDocumentFromPath,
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
import { ConflictIcon, TreeIcon, VariantsIcon } from '../icons/EditorIcons'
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
    compareVariantSelection?: VariantSelection
    variantTreeSelection?: boolean
    revealObjectRequest?: { objectPath: string; versionId?: string; nonce: number } | null
    hideGraph?: boolean
    graphOpen?: boolean
    onGraphOpenChange?: (open: boolean) => void
    hideInlineGraphToggle?: boolean
    mouse: boolean
    highlighted?: string[]
    marked?: string[]
    selected?: string[]
    compareSelected?: string[]
    preserveOriginalOnMarked?: boolean
    compareDisplayMode?: CompareDisplayMode
    compareRoleMap?: Record<string, CompareDiffPartRole>
    compareCompareRoleMap?: Record<string, CompareDiffPartRole>
    partDragMeta?: ModelGraphPartDragMeta
    onPartTreeDragStart?: (object: Object3D, path: string, event: React.DragEvent<HTMLElement>) => void
    partReferenceDragEnabled?: boolean
    partReferenceDragMode?: boolean
    onPartReferenceDragStart?: (object: Object3D, point: { clientX: number; clientY: number }) => void
    onPartReferenceDragMove?: (object: Object3D, point: { clientX: number; clientY: number }) => void
    onPartReferenceDragEnd?: (object: Object3D, point: { clientX: number; clientY: number }, cancelled: boolean) => void
    onModelsLoaded?: (models: { model?: Group; compareModel?: Group; selectionKey?: string | null; compareSelectionKey?: string | null }) => void
    over?: (object: Object3D) => void
    out?: (object: Object3D) => void
    click?: (object: Object3D) => void
}) => {
    const { hideGraph, graphOpen, onGraphOpenChange, hideInlineGraphToggle, onModelsLoaded } = props
    const isCompactLayout = useCompactLayout()

    // CONSTANTS

    const isCompareView = Boolean(props.comparePath)
    const over = props.over || (isCompareView ? undefined : function(object) {
        setSelected([computePath(object)])
    })
    const out = props.out || (isCompareView ? undefined : function() {
        setSelected([])
    })

    // INITIAL STATES

    const effectiveSelection = resolveEffectiveVariantSelection(props.variantSelection, props.variantCollage)
    const selectionKey = effectiveSelection ? makeVariantModelCacheKey('sel', effectiveSelection) : ''
    const effectiveSelectionRef = useRef<VariantSelection | undefined>(effectiveSelection)
    effectiveSelectionRef.current = effectiveSelection
    const selectionKeyRef = useRef<string>(selectionKey)
    selectionKeyRef.current = selectionKey
    const effectiveCompareSelection = props.compareVariantSelection ?? effectiveSelection
    const compareSelectionKey = effectiveCompareSelection ? makeVariantModelCacheKey('sel', effectiveCompareSelection) : ''
    const effectiveCompareSelectionRef = useRef<VariantSelection | undefined>(effectiveCompareSelection)
    effectiveCompareSelectionRef.current = effectiveCompareSelection
    const compareSelectionKeyRef = useRef<string>(compareSelectionKey)
    compareSelectionKeyRef.current = compareSelectionKey
    const prevPathRef = useRef<string | undefined>(props.path)
    const prevComparePathRef = useRef<string | undefined>(props.comparePath)

    const initialGroup = getCachedGroup(props.path, effectiveSelection)
    const initialCompareGroup = props.comparePath ? getCachedGroup(props.comparePath, effectiveCompareSelection) : undefined
    const isLDrawStream = Boolean(props.path && (props.path.toLowerCase().endsWith('.ldr') || props.path.toLowerCase().endsWith('.mpd')))
    const initialLoaded = isLDrawStream ? LDRAW_LOADED_CACHE[props.path] : undefined
    const initialTotal = isLDrawStream ? LDRAW_TOTAL_CACHE[props.path] : undefined
    const isCompareLDrawStream = Boolean(props.comparePath && (props.comparePath.toLowerCase().endsWith('.ldr') || props.comparePath.toLowerCase().endsWith('.mpd')))
    const initialCompareLoaded = isCompareLDrawStream && props.comparePath ? LDRAW_LOADED_CACHE[props.comparePath] : undefined
    const initialCompareTotal = isCompareLDrawStream && props.comparePath ? LDRAW_TOTAL_CACHE[props.comparePath] : undefined

    // STATES

    // Entities
    const [group, setGroup] = useState<Group>(initialGroup)
    const [compareGroup, setCompareGroup] = useState<Group>(initialCompareGroup)
    const [loadedSelectionKey, setLoadedSelectionKey] = useState<string | null>(() => (initialGroup ? selectionKey : null))
    const [loadedCompareSelectionKey, setLoadedCompareSelectionKey] = useState<string | null>(() => (
        props.comparePath && initialCompareGroup ? compareSelectionKey : null
    ))
    const [error, setError] = useState<string>()
    const [compareError, setCompareError] = useState<boolean>(false)
    const [loaded, setLoaded] = useState<number>(initialLoaded)
    const [total, setTotal] = useState<number>(initialTotal)
    const [compareLoaded, setCompareLoaded] = useState<number>(initialCompareLoaded)
    const [compareTotal, setCompareTotal] = useState<number>(initialCompareTotal)
    const [update, setUpdate] = useState<number>(0)
    const [gridRevision, setGridRevision] = useState<number>(0)
    const [uvrDocState, setUvrDocState] = useState<{ path: string | null; uvrModel: UvrModel | null }>({
        path: null,
        uvrModel: null
    })
    const [selectedFeatureIds, setSelectedFeatureIds] = useState<string[]>([])

    // Interactions
    const [toggle, setToggle] = useState(false)
    const [isGraphExpanded, setIsGraphExpanded] = useState(false)
    const [selected, setSelected] = useState<string[]>(props.selected)

    const isCollageActive = Boolean(effectiveSelection && isVariantBuiltGroup(group))
    const isCompareCollageActive = Boolean(effectiveCompareSelection && isVariantBuiltGroup(compareGroup))
    const isStreamLoading = !error && !isCollageActive && isLDrawStream && (loaded === undefined || total === undefined || loaded !== total)
    const isCompareStreamLoading = Boolean(props.comparePath) && !compareError && !isCompareCollageActive && isCompareLDrawStream && (compareLoaded === undefined || compareTotal === undefined || compareLoaded !== compareTotal)
    const isAnyStreamLoading = isStreamLoading || isCompareStreamLoading

    const canUseVariantTree = Boolean(props.variantTreeSelection && !effectiveSelection && isLDrawCollagePath(props.path))
    const isVariantMetaLoading = canUseVariantTree && uvrDocState.path !== props.path
    const uvrModel = canUseVariantTree && !isVariantMetaLoading ? uvrDocState.uvrModel : null
    const uvrVariantSelectionActive = Boolean(uvrModel?.isUvrModel)

    const groupRef = useRef<Group | undefined>(group)
    groupRef.current = group
    const isStreamLoadingRef = useRef<boolean>(isStreamLoading)
    isStreamLoadingRef.current = isStreamLoading
    const initialFramedGroupRef = useRef<Group | null>(null)
    const handledRevealNonceRef = useRef<number | null>(null)

    const derived = useMemo(() => {
        if (!uvrModel || !uvrModel.isUvrModel) {
            return null
        }
        return deriveUvrVariant(uvrModel, selectedFeatureIds, { allowInvalid: true })
    }, [uvrModel, selectedFeatureIds])

    const targetSubmodels = useMemo(
        () => (derived ? new Set(derived.activeSubmodelNames) : null),
        [derived]
    )

    const validation = useMemo(() => {
        if (!uvrModel || !uvrModel.isUvrModel) {
            return null
        }
        return validateUvrSelection(uvrModel, selectedFeatureIds)
    }, [uvrModel, selectedFeatureIds])

    const uvrFeatureOptions = useMemo(
        () => (uvrVariantSelectionActive ? buildUvrFeatureOptions(uvrModel) : undefined),
        [uvrModel, uvrVariantSelectionActive]
    )

    const namedVariants = useMemo(
        () => (uvrVariantSelectionActive ? buildUvrNamedVariantOptions(uvrModel) : undefined),
        [uvrModel, uvrVariantSelectionActive]
    )

    const featureById = useMemo(() => {
        const map = new Map<string, UvrFeatureNode>()
        if (uvrModel?.isUvrModel) {
            for (const [id, feat] of Object.entries(uvrModel.features)) {
                map.set(id, feat)
                const canon = canonicalizeUvrId(id)
                if (canon) {
                    map.set(canon, feat)
                }
            }
        }
        return map
    }, [uvrModel])

    // EFFECTS

    useEffect(() => {
        let exec = true
        if (!canUseVariantTree || !props.path) {
            setUvrDocState({ path: null, uvrModel: null })
            setSelectedFeatureIds([])
            return () => { exec = false }
        }
        const targetPath = props.path
        void loadLDrawDocumentFromPath(targetPath)
            .then(doc => {
                if (!exec) {
                    return
                }
                const parsedUvr = doc ? parseUvrModel(doc) : null
                const nextUvr = parsedUvr?.isUvrModel ? parsedUvr : null
                const initialIds = nextUvr ? defaultFeatureSelection(nextUvr) : []
                if (nextUvr && groupRef.current && !isStreamLoadingRef.current && !isVariantBuiltGroup(groupRef.current)) {
                    const initialDerived = deriveUvrVariant(nextUvr, initialIds, { allowInvalid: true })
                    applyUvrVisibilityFilter(groupRef.current, new Set(initialDerived.activeSubmodelNames))
                }
                setUvrDocState({ path: targetPath, uvrModel: nextUvr })
                setSelectedFeatureIds(initialIds)
            })
            .catch(() => {
                if (!exec) {
                    return
                }
                setUvrDocState({ path: targetPath, uvrModel: null })
                setSelectedFeatureIds([])
            })
        return () => { exec = false }
    }, [canUseVariantTree, props.path])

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
        const targetSelectionKey = selectionKeyRef.current
        const pathChanged = prevPathRef.current !== props.path
        prevPathRef.current = props.path
        setError(undefined)
        if (props.path) {
            const cached = getCachedGroup(props.path, activeSelection)
            if (cached || pathChanged || !canUseVariantSelection(props.path, activeSelection)) {
                setGroup(cached)
                setLoadedSelectionKey(cached ? targetSelectionKey : null)
            }
            loadModelWithVariantSelection(props.path, activeSelection)
                .then(loadedGroup => {
                    if (exec) {
                        setGroup(loadedGroup)
                        setLoadedSelectionKey(targetSelectionKey)
                    }
                })
                .catch(err => {
                    console.error(`Failed to load 3D model "${props.path}":`, err)
                    if (exec) {
                        setGroup(undefined)
                        setError(err instanceof Error ? err.message : String(err))
                        setLoadedSelectionKey(targetSelectionKey)
                    }
                })
        } else {
            setGroup(undefined)
            setLoadedSelectionKey(null)
        }
        return () => { exec = false }
    }, [props.path, selectionKey])

    useEffect(() => {
        let exec = true
        const activeSelection = effectiveCompareSelectionRef.current
        const targetCompareSelectionKey = compareSelectionKeyRef.current
        const comparePathChanged = prevComparePathRef.current !== props.comparePath
        prevComparePathRef.current = props.comparePath
        setCompareError(false)
        if (props.comparePath) {
            const cached = getCachedGroup(props.comparePath, activeSelection)
            if (cached || comparePathChanged || !canUseVariantSelection(props.comparePath, activeSelection)) {
                setCompareGroup(cached)
                setLoadedCompareSelectionKey(cached ? targetCompareSelectionKey : null)
            }
            loadModelWithVariantSelection(props.comparePath, activeSelection)
                .then(loadedGroup => {
                    if (exec) {
                        setCompareGroup(loadedGroup)
                        setLoadedCompareSelectionKey(targetCompareSelectionKey)
                    }
                })
                .catch(err => {
                    console.error(`Failed to load compare 3D model "${props.comparePath}":`, err)
                    if (exec) {
                        setCompareGroup(undefined)
                        setCompareError(true)
                        setLoadedCompareSelectionKey(targetCompareSelectionKey)
                    }
                })
        } else {
            setCompareGroup(undefined)
            setLoadedCompareSelectionKey(null)
        }
        return () => { exec = false }
    }, [props.comparePath, compareSelectionKey])

    useEffect(() => { setSelected(props.selected) }, [props.selected])

    useLayoutEffect(() => {
        if (!group || isVariantBuiltGroup(group) || isAnyStreamLoading || isVariantMetaLoading) {
            return
        }
        if (!canUseVariantTree && initialFramedGroupRef.current !== group) {
            return
        }
        const changed = applyUvrVisibilityFilter(group, targetSubmodels, { dryRun: true })
        if (changed) {
            applyUvrVisibilityFilter(group, targetSubmodels)
            if (uvrVariantSelectionActive && initialFramedGroupRef.current !== group) {
                initialFramedGroupRef.current = group
                setUpdate(prev => prev + 1)
            } else {
                setGridRevision(prev => prev + 1)
            }
        } else if (uvrVariantSelectionActive && initialFramedGroupRef.current !== group) {
            initialFramedGroupRef.current = group
        } else if (!uvrVariantSelectionActive && initialFramedGroupRef.current === group) {
            initialFramedGroupRef.current = null
        }
    }, [group, canUseVariantTree, targetSubmodels, uvrVariantSelectionActive, isAnyStreamLoading, isVariantMetaLoading])

    useEffect(() => () => {
        if (group && !isVariantBuiltGroup(group)) {
            applyUvrVisibilityFilter(group, null)
        }
    }, [group])

    useEffect(() => {
        const request = props.revealObjectRequest
        if (!request || handledRevealNonceRef.current === request.nonce) {
            return
        }
        if (request.versionId && !props.path.startsWith(`${request.versionId}.`)) {
            return
        }
        if (!group || isAnyStreamLoading || isVariantMetaLoading) {
            return
        }
        handledRevealNonceRef.current = request.nonce
        if (!uvrModel || !uvrModel.isUvrModel) {
            return
        }
        const rawPathFeatureIds = resolveUvrFeaturesAlongPath(group, request.objectPath)
        const pathFeatureIds = rawPathFeatureIds
            .map(id => {
                const canon = canonicalizeUvrId(id)
                if (canon && uvrModel.features[canon]) {
                    return canon
                }
                return uvrModel.features[id] ? id : ''
            })
            .filter(Boolean)
        if (pathFeatureIds.length === 0) {
            return
        }
        setSelectedFeatureIds(prev => {
            const currentValidation = validateUvrSelection(uvrModel, prev)
            const activeSet = new Set(currentValidation.activeFeatureIds.map(id => canonicalizeUvrId(id) || id))
            if (pathFeatureIds.every(id => activeSet.has(id))) {
                return prev
            }
            return activateUvrFeatureSelection(uvrModel, prev, pathFeatureIds)
        })
    }, [props.revealObjectRequest, props.path, group, uvrModel, isAnyStreamLoading, isVariantMetaLoading])

    useEffect(() => {
        if (!isAnyStreamLoading) {
            if (isVariantMetaLoading) {
                return
            }
            onModelsLoaded?.({
                model: group,
                compareModel: compareGroup,
                selectionKey: loadedSelectionKey,
                compareSelectionKey: loadedCompareSelectionKey
            })
        }
    }, [group, compareGroup, loadedSelectionKey, loadedCompareSelectionKey, update, gridRevision, isAnyStreamLoading, isVariantMetaLoading, onModelsLoaded])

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

    const handleSelectNamedVariant = (variantId: string) => {
        if (!uvrModel || !uvrModel.isUvrModel || !variantId) {
            return
        }
        const cfg = findUvrConfiguration(uvrModel, variantId)
        if (cfg) {
            setSelectedFeatureIds([...cfg.requiredFeatures])
        }
    }

    const handleToggleFeatureSelection = (featureId: string) => {
        if (!uvrModel || !uvrModel.isUvrModel) {
            return
        }
        const canonId = canonicalizeUvrId(featureId)
        const targetId = (canonId && uvrModel.features[canonId])
            ? canonId
            : (uvrModel.features[featureId] ? featureId : '')
        if (!targetId) {
            return
        }
        setSelectedFeatureIds(prev => toggleUvrFeatureSelection(uvrModel, prev, targetId))
    }

    const handleActivateFeatureSelection = (featureIds: readonly string[]) => {
        if (!uvrModel || !uvrModel.isUvrModel || featureIds.length === 0) {
            return
        }
        const resolvedIds = featureIds
            .map(id => {
                const canonId = canonicalizeUvrId(id)
                if (canonId && uvrModel.features[canonId]) {
                    return canonId
                }
                return uvrModel.features[id] ? id : ''
            })
            .filter(Boolean)
        if (resolvedIds.length === 0) {
            return
        }
        setSelectedFeatureIds(prev => activateUvrFeatureSelection(uvrModel, prev, resolvedIds))
    }

    const isScenePending = isAnyStreamLoading || isVariantMetaLoading
    const showVariantsToolbar = !isScenePending && uvrVariantSelectionActive
    const variantOptions = namedVariants ?? []
    const hasNamedVariants = variantOptions.length > 0
    const matchingVariantId = showVariantsToolbar && uvrModel
        ? findMatchingUvrConfigurationId(uvrModel, selectedFeatureIds)
        : null
    const matchedVariant = matchingVariantId
        ? variantOptions.find(variant => variant.id === matchingVariantId)
        : undefined
    const resolvedSelectedVariantId = matchedVariant ? matchedVariant.id : ''
    const isCustomMix = !resolvedSelectedVariantId

    const firstViolation = showVariantsToolbar && validation && !validation.valid
        ? validation.violations[0]
        : undefined
    const plainViolation = firstViolation
        ? humanizeUvrViolation(firstViolation, featureById)
        : undefined
    const hasViolationAutoFix = Boolean(
        plainViolation && (
            (plainViolation.selectFeatureIds && plainViolation.selectFeatureIds.length > 0) ||
            (plainViolation.deselectFeatureIds && plainViolation.deselectFeatureIds.length > 0)
        )
    )
    const fixedSelectionIds = uvrModel && plainViolation && hasViolationAutoFix
        ? applyConstraintAutoFixSelection(selectedFeatureIds, plainViolation, uvrModel)
        : null

    const variantsSubHeader = showVariantsToolbar ? (
        <div className='file-view-variants-toolbar' role='region' aria-label='Named variants'>
            <div className='file-view-variants-row'>
                <div className='file-view-variants-select-wrap'>
                    <span className='file-view-variants-icon' aria-hidden='true'>
                        <VariantsIcon/>
                    </span>
                    <select
                        className={`app-toolbar-select file-view-variants-select${isCustomMix ? ' is-custom-mix' : ''}`}
                        aria-label='Named variant'
                        title={isCustomMix ? 'Unsaved custom mix' : `Viewing design: ${matchedVariant?.name ?? ''}`}
                        value={resolvedSelectedVariantId}
                        disabled={!hasNamedVariants}
                        onChange={event => {
                            const nextId = event.currentTarget.value
                            if (nextId) {
                                handleSelectNamedVariant(nextId)
                            }
                        }}
                    >
                        {isCustomMix && (
                            <option value='' disabled>
                                {hasNamedVariants ? 'Custom mix' : 'Custom mix (no saved variants)'}
                            </option>
                        )}
                        {variantOptions.map(variant => (
                            <option key={variant.id} value={variant.id}>
                                {variant.name}
                            </option>
                        ))}
                    </select>
                </div>
            </div>
            {plainViolation && (
                <div className='file-view-variants-warning' role='status'>
                    <span className='file-view-variants-warning-text'>
                        {plainViolation.headline}
                    </span>
                    {fixedSelectionIds && !sameFeatureSet(fixedSelectionIds, selectedFeatureIds) && (
                        <button
                            type='button'
                            className='file-view-variants-fix-btn'
                            onClick={() => setSelectedFeatureIds(fixedSelectionIds)}
                        >
                            {plainViolation.fixLabel || 'Fix'}
                        </button>
                    )}
                </div>
            )}
        </div>
    ) : undefined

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
                            subHeader={variantsSubHeader}
                            expanded={effectiveGraphExpanded}
                            onExpandToggle={() => setIsGraphExpanded(prev => !prev)}
                            onClose={isControlledGraph ? () => onGraphOpenChange?.(false) : (effectiveGraphOpen ? handleToggleGraph : undefined)}
                            closeLabel='Close Model Parts'
                            closeTitle='Close Model Parts'
                            bodyScrollable={true}
                        >
                            {isScenePending ? (
                                <div className='widget model_graph'>
                                    Loading ...
                                </div>
                            ) : (
                                <ModelGraph
                                    model={group}
                                    highlighted={props.highlighted}
                                    marked={props.marked}
                                    selected={selected}
                                    partDragMeta={props.partDragMeta}
                                    onPartDragStart={props.onPartTreeDragStart}
                                    over={over}
                                    out={out}
                                    click={props.click}
                                    readOnly={uvrVariantSelectionActive ? true : undefined}
                                    uvrVariantSelectionEnabled={uvrVariantSelectionActive}
                                    selectedFeatureIds={uvrVariantSelectionActive ? selectedFeatureIds : undefined}
                                    activeFeatureIds={uvrVariantSelectionActive ? validation?.activeFeatureIds : undefined}
                                    onToggleFeatureSelection={uvrVariantSelectionActive ? handleToggleFeatureSelection : undefined}
                                    onActivateFeatureSelection={uvrVariantSelectionActive ? handleActivateFeatureSelection : undefined}
                                    uvrFeatureOptions={uvrFeatureOptions}
                                    constraintViolations={uvrVariantSelectionActive ? validation?.violations : undefined}
                                />
                            )}
                        </SignatureSidebar>
                    )}

                    {isScenePending ? (
                        <img src={LoadIcon} className='icon medium position center animation spin app-mono-icon'/>
                    ) : (
                        <ModelView3D
                            model={group}
                            compareModel={compareGroup}
                            splitRatio={props.splitRatio}
                            update={update}
                            gridRevision={gridRevision}
                            highlighted={props.highlighted}
                            marked={props.marked}
                            selected={selected}
                            compareSelected={props.compareSelected}
                            preserveOriginalOnMarked={props.preserveOriginalOnMarked}
                            compareDisplayMode={props.compareDisplayMode}
                            compareRoleMap={props.compareRoleMap}
                            compareCompareRoleMap={props.compareCompareRoleMap}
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
