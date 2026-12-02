import * as React from 'react'

import { Box3, Group, Matrix4, Mesh, Object3D, Vector3 } from 'three'

import {
    FemBox3,
    FemPartInput,
    FemPartLoad,
    FemProgressEvent,
    FemSimulationInput,
    FemSimulationResult,
    lookupPartCatalog,
    PartCatalogEntry,
    resolvePartSpec
} from 'productboard-fem'
import { isEditableModelObject } from 'productboard-ldraw'

import { cancelFemSimulation, isFemSimulationCancelledError, runFemSimulation } from '../femWorker'
import {
    createFemOverlay,
    DEFAULT_FEM_COLOR_MODE,
    DEFAULT_FEM_WARP_SCALE,
    FemColorMode,
    FemOverlayHandle,
    removeExistingFemOverlays,
    restoreFemGhostMaterials,
    TrafficLightLevel
} from '../functions/femOverlay'

export type GravityPreset = 'normal' | 'heavy' | 'super'
export type PushLoadPreset = 'none' | 'apple' | 'book' | 'brick'
export type FemSimulationStatus = 'idle' | 'running' | 'done' | 'error'

export interface GravityPresetOption {
    id: GravityPreset
    label: string
    subtitle: string
    gravityScale: number
}

export interface PushLoadPresetOption {
    id: PushLoadPreset
    label: string
    weightLabel: string
    subtitle: string
    forceN: number
}

export interface FemColorModeOption {
    id: FemColorMode
    label: string
    subtitle: string
}

export const FEM_COLOR_MODES: ReadonlyArray<FemColorModeOption> = [
    { id: 'traffic', label: 'Traffic Light', subtitle: 'Green, Yellow, and Red show what holds' },
    { id: 'displacement', label: 'Bending', subtitle: 'Shows how much bricks bend from blue to red' },
    { id: 'stress', label: 'Material Push', subtitle: 'Shows inner push inside bricks (Von Mises)' }
]

export const GRAVITY_PRESETS: ReadonlyArray<GravityPresetOption> = [
    { id: 'normal', label: 'Earth (1×)', subtitle: 'Normal weight', gravityScale: 1 },
    { id: 'heavy', label: 'Heavy Planet (40×)', subtitle: 'Everything weighs more', gravityScale: 40 },
    { id: 'super', label: 'Extreme Test (200×)', subtitle: 'Super strong pull!', gravityScale: 200 }
]

export const PUSH_LOAD_PRESETS: ReadonlyArray<PushLoadPresetOption> = [
    { id: 'none', label: 'None', weightLabel: '0 g', subtitle: 'Own weight only', forceN: 0 },
    { id: 'apple', label: 'Apple', weightLabel: '100 g', subtitle: 'Light push', forceN: 1.0 },
    { id: 'book', label: 'Book', weightLabel: '500 g', subtitle: 'Medium push', forceN: 4.9 },
    { id: 'brick', label: 'Brick', weightLabel: '2 kg', subtitle: 'Heavy push', forceN: 19.6 }
]

export interface EditorPartDescriptor {
    id: string
    name: string
    label: string
    catalogMatched: boolean
}

export interface ExtractedEditorFemModel {
    parts: FemPartInput[]
    descriptors: EditorPartDescriptor[]
    objectToPartIds: Map<Object3D, string[]>
}

export interface FemFeedbackSummary {
    level: TrafficLightLevel
    headline: string
    hints: string[]
    overloadedStudCount: number
    disconnectedCount: number
    partCount: number
}

export interface UseFemSimulationOptions {
    model: Group | undefined
    revision: number
    lastOperationType?: string
}

export interface UseFemSimulationResult {
    parts: FemPartInput[]
    descriptors: EditorPartDescriptor[]
    partCount: number
    gravityPreset: GravityPreset
    setGravityPreset: (preset: GravityPreset) => void
    pushLoadPreset: PushLoadPreset
    setPushLoadPreset: (preset: PushLoadPreset) => void
    fixedPartIds: string[]
    toggleFixedPart: (partId: string) => void
    toggleFixedForObjects: (objects: Object3D[]) => void
    areObjectsFixed: (objects: Object3D[]) => boolean
    resolveObjectPartIds: (objects: Object3D[]) => string[]
    clearFixedParts: () => void
    warpScale: number
    setWarpScale: (scale: number) => void
    ghostMode: boolean
    setGhostMode: (enabled: boolean) => void
    overlayVisible: boolean
    setOverlayVisible: (visible: boolean) => void
    wiggleActive: boolean
    setWiggleActive: (active: boolean) => void
    toggleWiggle: () => void
    showSupportHint: boolean
    setShowSupportHint: (visible: boolean) => void
    hasSupportHint: boolean
    hoveredPartId: string | null
    setHoveredPartId: (partId: string | null) => void
    hasStaleResult: boolean
    colorMode: FemColorMode
    setColorMode: (mode: FemColorMode) => void
    status: FemSimulationStatus
    progress: FemProgressEvent | null
    progressPct: number
    progressMessage: string
    result: FemSimulationResult | null
    feedback: FemFeedbackSummary | null
    errorMessage: string | null
    startSimulation: () => void
    stopSimulation: () => void
    resetSimulation: () => void
    disposeActiveOverlay: (targetModel?: Group) => void
    prepareSave: () => void
}

function matrix4ToLdrawOrientation(matrix: Matrix4): number[] {
    const e = matrix.elements
    return [
        e[0], e[4], e[8], 0,
        e[1], e[5], e[9], 0,
        e[2], e[6], e[10], 0,
        0, 0, 0, 1
    ]
}

function computeLocalObjectBboxLdu(root: Object3D): FemBox3 | undefined {
    root.updateMatrixWorld(true)
    const invRoot = new Matrix4().copy(root.matrixWorld).invert()
    const relMatrix = new Matrix4()
    const box = new Box3()
    const corner = new Vector3()
    let hasGeometry = false

    root.traverse(node => {
        if (!(node instanceof Mesh) || !node.geometry) {
            return
        }
        if (!node.geometry.boundingBox) {
            node.geometry.computeBoundingBox()
        }
        const geomBox = node.geometry.boundingBox
        if (!geomBox || geomBox.isEmpty()) {
            return
        }
        relMatrix.multiplyMatrices(invRoot, node.matrixWorld)
        for (let ix = 0; ix < 2; ix++) {
            const x = ix === 0 ? geomBox.min.x : geomBox.max.x
            for (let iy = 0; iy < 2; iy++) {
                const y = iy === 0 ? geomBox.min.y : geomBox.max.y
                for (let iz = 0; iz < 2; iz++) {
                    const z = iz === 0 ? geomBox.min.z : geomBox.max.z
                    corner.set(x, y, z).applyMatrix4(relMatrix)
                    box.expandByPoint(corner)
                    hasGeometry = true
                }
            }
        }
    })

    if (!hasGeometry || box.isEmpty()) {
        return undefined
    }
    return {
        min: { x: box.min.x, y: box.min.y, z: box.min.z },
        max: { x: box.max.x, y: box.max.y, z: box.max.z }
    }
}

function formatBasePartLabel(name: string, catalog: PartCatalogEntry | undefined): string {
    if (catalog) {
        const dims = `${catalog.dimx}×${catalog.dimy}`
        if (catalog.label.includes('cone')) {
            return `${dims} Cone`
        }
        if (catalog.label.includes('round')) {
            return catalog.category === 'flat' || catalog.dimz === 1 ? `${dims} Round Plate` : `${dims} Round Brick`
        }
        if (catalog.label.startsWith('tile')) {
            return `${dims} Flat Tile`
        }
        if (catalog.category === 'baseplate') {
            return `${dims} Baseplate`
        }
        if (catalog.category === 'flat' || catalog.dimz === 1) {
            return `${dims} Plate`
        }
        return `${dims} Brick`
    }
    const clean = name.replace(/\.dat$/i, '').trim()
    return clean ? `Part ${clean}` : 'Brick'
}

export function extractFemPartsFromModelGroup(activeModel: Group | undefined): ExtractedEditorFemModel {
    const parts: FemPartInput[] = []
    const rawDescriptors: Array<{ id: string; name: string; baseLabel: string; catalogMatched: boolean }> = []
    const objectToPartIds = new Map<Object3D, string[]>()

    if (!activeModel) {
        return { parts, descriptors: [], objectToPartIds }
    }

    const usedIds = new Set<string>()
    let fallbackCounter = 1
    const baseLabelCounts = new Map<string, number>()

    const makeUniqueId = (candidate: string): string => {
        const clean = candidate.trim() || `part-${fallbackCounter++}`
        if (!usedIds.has(clean)) {
            usedIds.add(clean)
            return clean
        }
        let suffix = 2
        while (usedIds.has(`${clean}#${suffix}`)) {
            suffix++
        }
        const unique = `${clean}#${suffix}`
        usedIds.add(unique)
        return unique
    }

    const visit = (node: Object3D, parentMatrix: Matrix4, idPrefix: string, stack: Set<Object3D>): string[] => {
        const collectedUnderNode: string[] = []
        for (const child of node.children) {
            if (!isEditableModelObject(child) || !child.visible) {
                continue
            }
            const localMatrix = new Matrix4().compose(child.position, child.quaternion, child.scale)
            const combinedMatrix = new Matrix4().multiplyMatrices(parentMatrix, localMatrix)
            const rawId = child.userData?.['id'] ? String(child.userData['id']) : ''

            if (child.userData?.['isSubmodel']) {
                if (stack.has(child)) {
                    continue
                }
                stack.add(child)
                const subPrefix = rawId ? `${idPrefix}${rawId}/` : idPrefix
                const nestedIds = visit(child, combinedMatrix, subPrefix, stack)
                stack.delete(child)
                if (nestedIds.length > 0) {
                    objectToPartIds.set(child, nestedIds)
                    collectedUnderNode.push(...nestedIds)
                }
                continue
            }

            const candidateId = rawId ? `${idPrefix}${rawId}` : `part-${fallbackCounter++}`
            const partId = makeUniqueId(candidateId)
            const name = child.name || partId
            const e = combinedMatrix.elements
            const catalog = lookupPartCatalog(name)
            const bboxLdu = catalog ? undefined : computeLocalObjectBboxLdu(child)

            parts.push({
                id: partId,
                name,
                position: { x: e[12], y: e[13], z: e[14] },
                orientation: matrix4ToLdrawOrientation(combinedMatrix),
                ...(bboxLdu ? { bboxLdu } : {})
            })

            const baseLabel = formatBasePartLabel(name, catalog)
            baseLabelCounts.set(baseLabel, (baseLabelCounts.get(baseLabel) ?? 0) + 1)
            rawDescriptors.push({
                id: partId,
                name,
                baseLabel,
                catalogMatched: Boolean(catalog)
            })

            objectToPartIds.set(child, [partId])
            collectedUnderNode.push(partId)
        }
        return collectedUnderNode
    }

    visit(activeModel, new Matrix4(), '', new Set<Object3D>())

    const seenLabelIndex = new Map<string, number>()
    const descriptors: EditorPartDescriptor[] = rawDescriptors.map(item => {
        const total = baseLabelCounts.get(item.baseLabel) ?? 1
        let label = item.baseLabel
        if (total > 1) {
            const idx = (seenLabelIndex.get(item.baseLabel) ?? 0) + 1
            seenLabelIndex.set(item.baseLabel, idx)
            label = `${item.baseLabel} #${idx}`
        }
        return {
            id: item.id,
            name: item.name,
            label,
            catalogMatched: item.catalogMatched
        }
    })

    return { parts, descriptors, objectToPartIds }
}

function computePartTopZMm(part: FemPartInput): number {
    const spec = resolvePartSpec(part)
    const minX = spec.localCenterXMm - spec.lxMm * 0.5
    const maxX = spec.localCenterXMm + spec.lxMm * 0.5
    const minY = spec.localCenterYMm - spec.lyMm * 0.5
    const maxY = spec.localCenterYMm + spec.lyMm * 0.5
    const minZ = spec.localTopZMm - spec.lzMm
    const maxZ = spec.localTopZMm
    const r = spec.femRotation
    const oz = spec.femOriginMm.z

    let highestZ = -Infinity
    for (let ix = 0; ix < 2; ix++) {
        const lx = ix === 0 ? minX : maxX
        for (let iy = 0; iy < 2; iy++) {
            const ly = iy === 0 ? minY : maxY
            for (let iz = 0; iz < 2; iz++) {
                const lz = iz === 0 ? minZ : maxZ
                const wz = oz + r[6] * lx + r[7] * ly + r[8] * lz
                if (wz > highestZ) {
                    highestZ = wz
                }
            }
        }
    }
    return highestZ
}

export function selectTopLoadTargetPartIds(parts: FemPartInput[], fixedPartIds: string[]): string[] {
    if (parts.length === 0) {
        return []
    }
    const fixedSet = new Set(fixedPartIds)
    const freeParts = parts.filter(part => !fixedSet.has(part.id))
    const candidates = freeParts.length > 0 ? freeParts : parts

    const topHeights = candidates.map(part => ({
        id: part.id,
        topZ: computePartTopZMm(part)
    }))

    let maxTopZ = -Infinity
    for (const item of topHeights) {
        if (item.topZ > maxTopZ) {
            maxTopZ = item.topZ
        }
    }

    const plateBandMm = 3.2
    return topHeights
        .filter(item => item.topZ >= maxTopZ - plateBandMm)
        .map(item => item.id)
}

export function buildFemSimulationInput(
    parts: FemPartInput[],
    options: {
        gravityPreset: GravityPreset
        pushLoadPreset: PushLoadPreset
        fixedPartIds: string[]
    }
): FemSimulationInput {
    const gravityEntry = GRAVITY_PRESETS.find(item => item.id === options.gravityPreset) ?? GRAVITY_PRESETS[0]
    const pushEntry = PUSH_LOAD_PRESETS.find(item => item.id === options.pushLoadPreset) ?? PUSH_LOAD_PRESETS[0]

    const validPartIds = new Set(parts.map(part => part.id))
    const fixedPartIds = options.fixedPartIds.filter(id => validPartIds.has(id))

    const loads: FemPartLoad[] = []
    if (pushEntry.forceN > 0 && parts.length > 0) {
        const targetIds = selectTopLoadTargetPartIds(parts, fixedPartIds)
        if (targetIds.length > 0) {
            const fzEach = -pushEntry.forceN / targetIds.length
            for (const partId of targetIds) {
                loads.push({
                    partId,
                    fx: 0,
                    fy: 0,
                    fz: fzEach,
                    distribution: 'top_surface'
                })
            }
        }
    }

    return {
        parts,
        gravityScale: gravityEntry.gravityScale,
        loads,
        fixedPartIds,
        autoSupportBottom: true
    }
}

export function formatKidProgressMessage(event: FemProgressEvent | null): string {
    if (!event) {
        return 'Running test...'
    }
    switch (event.phase) {
        case 'meshing':
            return 'Getting your bricks ready...'
        case 'assembling':
            return 'Connecting studs and weights...'
        case 'solving':
            return 'Testing if everything holds...'
        case 'postprocessing':
            return 'Painting traffic lights...'
        case 'done':
            return 'Done!'
        case 'cancelled':
            return 'Test stopped'
        default:
            return 'Running test...'
    }
}

export function buildKidFriendlyFeedback(result: FemSimulationResult): FemFeedbackSummary {
    const { summary, surface } = result
    const disconnectedCount = summary.disconnectedPartIds.length
    const overloadedStudCount = summary.overloadedStudCount
    const partCount = summary.partCount

    let maxStress = 0
    for (let i = 0; i < surface.stressValues.length; i++) {
        const val = surface.stressValues[i]
        if (val > maxStress) {
            maxStress = val
        }
    }

    const hasStructuralOverload = overloadedStudCount > 0
        || maxStress >= 1.0
        || summary.partSummaries.some(part => !part.disconnected && part.overloaded)

    let level: TrafficLightLevel = 'green'
    if (hasStructuralOverload) {
        level = 'red'
    } else if (maxStress >= 0.6 || disconnectedCount > 0) {
        level = 'yellow'
    }

    let headline = 'Super sturdy! Your build holds rock solid.'
    if (level === 'red') {
        headline = overloadedStudCount > 0
            ? 'Careful! Too much push here — red studs might pop off.'
            : 'Careful! Your build bends or stretches too hard here.'
    } else if (level === 'yellow') {
        headline = disconnectedCount > 0 && maxStress < 0.6
            ? 'Almost perfect — a few bricks are still floating!'
            : 'It holds — though the yellow spots are working hard!'
    }

    const hints: string[] = []
    if (disconnectedCount > 0) {
        hints.push(
            disconnectedCount === 1
                ? '1 brick does not touch the others yet. Snap it firmly onto a stud!'
                : `${disconnectedCount} bricks do not touch the others yet. Snap them together!`
        )
    }
    if (overloadedStudCount > 0) {
        hints.push(
            overloadedStudCount === 1
                ? '1 stud carries a lot of weight. A support brick underneath helps right away!'
                : `${overloadedStudCount} studs carry a lot of weight. Adding a support underneath makes it stronger!`
        )
    }
    if (summary.maxDisplacementMm >= 0.1) {
        hints.push('An overhang bends downward — stack a second brick or pillar under it for extra support!')
    }
    if (hints.length === 0) {
        if (level === 'yellow') {
            hints.push('Yellow bricks are carrying a strong load. A wider brick gives extra grip!')
        } else {
            hints.push('All studs hold together safely. Try a heavier weight or planet test!')
        }
    }

    return {
        level,
        headline,
        hints: hints.slice(0, 3),
        overloadedStudCount,
        disconnectedCount,
        partCount
    }
}

function computeFemPartsSignature(parts: FemPartInput[]): string {
    if (parts.length === 0) {
        return ''
    }
    return parts
        .map(part => {
            const p = part.position
            const o = part.orientation
            const b = part.bboxLdu
            const bboxPart = b
                ? `:${b.min.x.toFixed(3)},${b.min.y.toFixed(3)},${b.min.z.toFixed(3)},${b.max.x.toFixed(3)},${b.max.y.toFixed(3)},${b.max.z.toFixed(3)}`
                : ''
            return `${part.id}:${part.name}:${p.x.toFixed(3)},${p.y.toFixed(3)},${p.z.toFixed(3)}:${o.map(v => v.toFixed(4)).join(',')}${bboxPart}`
        })
        .join('|')
}

export function useFemSimulation({ model, revision }: UseFemSimulationOptions): UseFemSimulationResult {
    const [gravityPreset, setGravityPreset] = React.useState<GravityPreset>('normal')
    const [pushLoadPreset, setPushLoadPreset] = React.useState<PushLoadPreset>('none')
    const [fixedPartIds, setFixedPartIds] = React.useState<string[]>([])
    const [warpScale, setWarpScale] = React.useState<number>(DEFAULT_FEM_WARP_SCALE)
    const [ghostMode, setGhostMode] = React.useState<boolean>(true)
    const [overlayVisible, setOverlayVisible] = React.useState<boolean>(true)
    const [wiggleActive, setWiggleActive] = React.useState<boolean>(false)
    const [showSupportHint, setShowSupportHint] = React.useState<boolean>(false)
    const [hasSupportHint, setHasSupportHint] = React.useState<boolean>(false)
    const [hoveredPartId, setHoveredPartId] = React.useState<string | null>(null)
    const [hasStaleResult, setHasStaleResult] = React.useState<boolean>(false)
    const [colorMode, setColorMode] = React.useState<FemColorMode>(DEFAULT_FEM_COLOR_MODE)

    const [status, setStatus] = React.useState<FemSimulationStatus>('idle')
    const [progress, setProgress] = React.useState<FemProgressEvent | null>(null)
    const [result, setResult] = React.useState<FemSimulationResult | null>(null)
    const [errorMessage, setErrorMessage] = React.useState<string | null>(null)

    const modelRef = React.useRef<Group | undefined>(model)
    modelRef.current = model
    const prevModelRef = React.useRef<Group | undefined>(model)
    const overlayRef = React.useRef<FemOverlayHandle | null>(null)
    const runGenRef = React.useRef<number>(0)
    const hasCompletedOnCurrentModelRef = React.useRef<boolean>(false)
    const warpScaleRef = React.useRef<number>(warpScale)
    warpScaleRef.current = warpScale
    const ghostModeRef = React.useRef<boolean>(ghostMode)
    ghostModeRef.current = ghostMode
    const overlayVisibleRef = React.useRef<boolean>(overlayVisible)
    overlayVisibleRef.current = overlayVisible
    const showSupportHintRef = React.useRef<boolean>(showSupportHint)
    showSupportHintRef.current = showSupportHint
    const colorModeRef = React.useRef<FemColorMode>(colorMode)
    colorModeRef.current = colorMode

    const stableExtractRef = React.useRef<{
        hasValue: boolean
        model: Group | undefined
        sig: string
        objects: Object3D[]
        result: ExtractedEditorFemModel
    }>({
        hasValue: false,
        model: undefined,
        sig: '',
        objects: [],
        result: { parts: [], descriptors: [], objectToPartIds: new Map() }
    })

    // Ignore pure selection/color revisions where structural FEM parts and scene objects are unchanged.
    const extracted = React.useMemo(() => {
        void revision
        const fresh = extractFemPartsFromModelGroup(model)
        const sig = computeFemPartsSignature(fresh.parts)
        const objects = Array.from(fresh.objectToPartIds.keys())
        const prev = stableExtractRef.current
        if (
            prev.hasValue &&
            prev.model === model &&
            prev.sig === sig &&
            prev.objects.length === objects.length &&
            prev.objects.every((obj, idx) => obj === objects[idx])
        ) {
            return prev.result
        }
        stableExtractRef.current = {
            hasValue: true,
            model,
            sig,
            objects,
            result: fresh
        }
        return fresh
    }, [model, revision])

    const extractedRef = React.useRef<ExtractedEditorFemModel>(extracted)
    extractedRef.current = extracted
    const resultOwnerRef = React.useRef<{ model: Group | undefined; extracted: ExtractedEditorFemModel } | null>(null)

    const disposeActiveOverlay = React.useCallback((targetModel: Group | undefined = modelRef.current) => {
        if (overlayRef.current) {
            overlayRef.current.dispose()
            overlayRef.current = null
        }
        restoreFemGhostMaterials(targetModel)
        removeExistingFemOverlays(targetModel)
    }, [])

    const resetInternalState = React.useCallback((targetModel: Group | undefined = modelRef.current, preserveAsStale = false) => {
        runGenRef.current += 1
        resultOwnerRef.current = null
        cancelFemSimulation()
        disposeActiveOverlay(targetModel)
        setWiggleActive(false)
        setShowSupportHint(false)
        setHasSupportHint(false)
        setStatus('idle')
        setProgress(null)
        setResult(null)
        setErrorMessage(null)
        if (!preserveAsStale) {
            setHasStaleResult(false)
        }
    }, [disposeActiveOverlay])

    // Auto-clear stale overlay on edits while preserving chosen presets/pins and offering 1-click re-test.
    React.useEffect(() => {
        const previousModel = prevModelRef.current
        const modelChanged = previousModel !== model
        prevModelRef.current = model

        if (modelChanged && previousModel) {
            disposeActiveOverlay(previousModel)
        }
        const hadCompleted = !modelChanged && hasCompletedOnCurrentModelRef.current
        if (modelChanged) {
            hasCompletedOnCurrentModelRef.current = false
        }
        resetInternalState(model, hadCompleted)
        if (hadCompleted) {
            setHasStaleResult(true)
        }

        if (modelChanged) {
            setFixedPartIds([])
        } else {
            const validIds = new Set(extracted.parts.map(part => part.id))
            setFixedPartIds(prev => {
                const next = prev.filter(id => validIds.has(id))
                return next.length === prev.length ? prev : next
            })
        }
    }, [model, extracted, disposeActiveOverlay, resetInternalState])

    // Rebuild 3D traffic-light overlay when a new simulation result arrives for the current model state.
    React.useEffect(() => {
        disposeActiveOverlay(model)
        if (!model || !result || resultOwnerRef.current?.model !== model || resultOwnerRef.current?.extracted !== extracted) {
            setHasSupportHint(false)
            return undefined
        }
        const handle = createFemOverlay(model, result, {
            warpScale: warpScaleRef.current,
            ghostMode: ghostModeRef.current,
            showOverlay: overlayVisibleRef.current,
            showSupportHint: showSupportHintRef.current,
            colorMode: colorModeRef.current
        })
        overlayRef.current = handle
        setHasSupportHint(handle.hasSupportHint)
        return () => {
            if (overlayRef.current === handle) {
                overlayRef.current = null
            }
            handle.dispose()
        }
    }, [model, extracted, result, disposeActiveOverlay])

    React.useEffect(() => {
        if (!wiggleActive) {
            overlayRef.current?.updateWarpScale(warpScale)
        }
    }, [warpScale, wiggleActive])

    React.useEffect(() => {
        if (!wiggleActive || status !== 'done' || !overlayVisible || typeof window === 'undefined') {
            return undefined
        }
        let frameId = 0
        const startTs = performance.now()
        const tick = (now: number) => {
            const elapsed = now - startTs
            const base = Math.max(4, warpScaleRef.current)
            const wave = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(elapsed * 0.006))
            overlayRef.current?.updateWarpScale(base * wave)
            frameId = window.requestAnimationFrame(tick)
        }
        frameId = window.requestAnimationFrame(tick)
        return () => {
            window.cancelAnimationFrame(frameId)
            overlayRef.current?.updateWarpScale(warpScaleRef.current)
        }
    }, [wiggleActive, status, overlayVisible])

    React.useEffect(() => {
        overlayRef.current?.setGhostMode(ghostMode)
    }, [ghostMode])

    React.useEffect(() => {
        overlayRef.current?.setVisible(overlayVisible)
    }, [overlayVisible])

    React.useEffect(() => {
        overlayRef.current?.setSupportHintVisible(showSupportHint)
    }, [showSupportHint])

    React.useEffect(() => {
        overlayRef.current?.setColorMode(colorMode)
    }, [colorMode])

    // Unmount cleanup.
    React.useEffect(() => {
        return () => {
            runGenRef.current += 1
            resultOwnerRef.current = null
            cancelFemSimulation()
            if (overlayRef.current) {
                overlayRef.current.dispose()
                overlayRef.current = null
            }
            restoreFemGhostMaterials(modelRef.current)
            removeExistingFemOverlays(modelRef.current)
        }
    }, [])

    const resolveObjectPartIds = React.useCallback((objects: Object3D[]): string[] => {
        const ids: string[] = []
        const seen = new Set<string>()
        for (const obj of objects) {
            const mapped = extracted.objectToPartIds.get(obj)
            if (mapped) {
                for (const id of mapped) {
                    if (!seen.has(id)) {
                        seen.add(id)
                        ids.push(id)
                    }
                }
            } else if (obj.userData?.['id']) {
                const fallbackId = String(obj.userData['id'])
                if (!seen.has(fallbackId)) {
                    seen.add(fallbackId)
                    ids.push(fallbackId)
                }
            }
        }
        return ids
    }, [extracted.objectToPartIds])

    const toggleFixedPart = React.useCallback((partId: string) => {
        setFixedPartIds(prev => (prev.includes(partId) ? prev.filter(id => id !== partId) : [...prev, partId]))
    }, [])

    const toggleFixedForObjects = React.useCallback((objects: Object3D[]) => {
        const ids = resolveObjectPartIds(objects)
        if (ids.length === 0) {
            return
        }
        setFixedPartIds(prev => {
            const allFixed = ids.every(id => prev.includes(id))
            if (allFixed) {
                const drop = new Set(ids)
                return prev.filter(id => !drop.has(id))
            }
            const next = [...prev]
            for (const id of ids) {
                if (!next.includes(id)) {
                    next.push(id)
                }
            }
            return next
        })
    }, [resolveObjectPartIds])

    const areObjectsFixed = React.useCallback((objects: Object3D[]): boolean => {
        const ids = resolveObjectPartIds(objects)
        if (ids.length === 0) {
            return false
        }
        const fixedSet = new Set(fixedPartIds)
        return ids.every(id => fixedSet.has(id))
    }, [fixedPartIds, resolveObjectPartIds])

    const clearFixedParts = React.useCallback(() => {
        setFixedPartIds([])
    }, [])

    const startSimulation = React.useCallback(() => {
        const currentExtracted = extractedRef.current
        if (!model || currentExtracted.parts.length === 0) {
            return
        }
        const simModel = model
        const simExtracted = currentExtracted
        const runId = ++runGenRef.current
        resultOwnerRef.current = null
        cancelFemSimulation()
        disposeActiveOverlay(simModel)
        setResult(null)
        setErrorMessage(null)
        setHasStaleResult(false)
        setWiggleActive(false)
        setShowSupportHint(false)
        setOverlayVisible(true)
        setProgress({
            phase: 'meshing',
            progressPct: 5,
            message: 'Getting your bricks ready...'
        })
        setStatus('running')

        const input = buildFemSimulationInput(simExtracted.parts, {
            gravityPreset,
            pushLoadPreset,
            fixedPartIds
        })

        runFemSimulation(input, event => {
            if (runGenRef.current !== runId) {
                return
            }
            setProgress(event)
        }).then(simResult => {
            if (runGenRef.current !== runId || modelRef.current !== simModel || extractedRef.current !== simExtracted) {
                return
            }
            if (simResult.cancelled || simResult.status === 'cancelled') {
                setStatus('idle')
                setProgress(null)
                return
            }
            resultOwnerRef.current = { model: simModel, extracted: simExtracted }
            hasCompletedOnCurrentModelRef.current = true
            setHasStaleResult(false)
            setResult(simResult)
            setProgress({
                phase: 'done',
                progressPct: 100,
                message: 'Done!'
            })
            setStatus('done')
        }).catch((err: unknown) => {
            if (runGenRef.current !== runId || isFemSimulationCancelledError(err)) {
                return
            }
            setStatus('error')
            setProgress(null)
            setErrorMessage('Oops, something went wrong during the strength test. Please try again!')
        })
    }, [disposeActiveOverlay, fixedPartIds, gravityPreset, model, pushLoadPreset])

    const stopSimulation = React.useCallback(() => {
        hasCompletedOnCurrentModelRef.current = false
        resetInternalState(modelRef.current)
    }, [resetInternalState])

    const resetSimulation = React.useCallback(() => {
        hasCompletedOnCurrentModelRef.current = false
        resetInternalState(modelRef.current)
    }, [resetInternalState])

    const prepareSave = React.useCallback(() => {
        hasCompletedOnCurrentModelRef.current = false
        resetInternalState(modelRef.current)
    }, [resetInternalState])

    const toggleWiggle = React.useCallback(() => {
        setWiggleActive(prev => !prev)
    }, [])

    const feedback = React.useMemo(
        () => (result ? buildKidFriendlyFeedback(result) : null),
        [result]
    )

    const progressPct = progress ? Math.max(0, Math.min(100, Math.round(progress.progressPct))) : 0
    const progressMessage = formatKidProgressMessage(progress)

    return {
        parts: extracted.parts,
        descriptors: extracted.descriptors,
        partCount: extracted.parts.length,
        gravityPreset,
        setGravityPreset,
        pushLoadPreset,
        setPushLoadPreset,
        fixedPartIds,
        toggleFixedPart,
        toggleFixedForObjects,
        areObjectsFixed,
        resolveObjectPartIds,
        clearFixedParts,
        warpScale,
        setWarpScale,
        ghostMode,
        setGhostMode,
        overlayVisible,
        setOverlayVisible,
        wiggleActive,
        setWiggleActive,
        toggleWiggle,
        showSupportHint,
        setShowSupportHint,
        hasSupportHint,
        hoveredPartId,
        setHoveredPartId,
        hasStaleResult,
        colorMode,
        setColorMode,
        status,
        progress,
        progressPct,
        progressMessage,
        result,
        feedback,
        errorMessage,
        startSimulation,
        stopSimulation,
        resetSimulation,
        disposeActiveOverlay,
        prepareSave
    }
}
