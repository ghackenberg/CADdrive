import * as React from 'react'

import { Box3, Group, Matrix4, Mesh, Object3D, Vector3 } from 'three'

import { SimulationArtifactData } from 'productboard-common'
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
import { isEditableModelObject, isInstanceScopedId } from 'productboard-ldraw'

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

export interface ApplyPersistedSimulationConfig {
    gravityPreset?: GravityPreset
    pushLoadPreset?: PushLoadPreset
    fixedPartIds?: string[]
    modelSignature?: string
    colorMode?: FemColorMode
}

export interface FemRerunConfig {
    gravityPreset?: GravityPreset
    pushLoadPreset?: PushLoadPreset
    fixedPartIds?: string[]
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
    modelSignature: string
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
    rerunWithConfig: (config: FemRerunConfig) => void
    applyPersistedResult: (
        artifact: FemSimulationResult | SimulationArtifactData,
        config?: ApplyPersistedSimulationConfig
    ) => boolean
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
                const subPrefix = rawId
                    ? (isInstanceScopedId(rawId) ? `${rawId}/` : `${idPrefix}${rawId}/`)
                    : idPrefix
                const nestedIds = visit(child, combinedMatrix, subPrefix, stack)
                stack.delete(child)
                if (nestedIds.length > 0) {
                    objectToPartIds.set(child, nestedIds)
                    collectedUnderNode.push(...nestedIds)
                }
                continue
            }

            const candidateId = rawId
                ? (isInstanceScopedId(rawId) ? rawId : `${idPrefix}${rawId}`)
                : `part-${fallbackCounter++}`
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

const SHA256_K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
])

function utf8ToBytes(input: string): Uint8Array {
    if (typeof TextEncoder !== 'undefined') {
        return new TextEncoder().encode(input)
    }
    const bytes: number[] = []
    for (let i = 0; i < input.length; i++) {
        let code = input.charCodeAt(i)
        if (code < 0x80) {
            bytes.push(code)
        } else if (code < 0x800) {
            bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f))
        } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < input.length) {
            const next = input.charCodeAt(i + 1)
            if (next >= 0xdc00 && next <= 0xdfff) {
                code = 0x10000 + (((code - 0xd800) << 10) | (next - 0xdc00))
                i++
                bytes.push(
                    0xf0 | (code >> 18),
                    0x80 | ((code >> 12) & 0x3f),
                    0x80 | ((code >> 6) & 0x3f),
                    0x80 | (code & 0x3f)
                )
            } else {
                bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f))
            }
        } else {
            bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f))
        }
    }
    return new Uint8Array(bytes)
}

function rotr32(value: number, shift: number): number {
    return (value >>> shift) | (value << (32 - shift))
}

export function sha256Hex(input: string): string {
    const data = utf8ToBytes(input)
    const byteLen = data.length
    const paddedLen = Math.ceil((byteLen + 9) / 64) * 64
    const padded = new Uint8Array(paddedLen)
    padded.set(data, 0)
    padded[byteLen] = 0x80

    const view = new DataView(padded.buffer)
    const totalBits = byteLen * 8
    view.setUint32(paddedLen - 8, Math.floor(totalBits / 0x100000000), false)
    view.setUint32(paddedLen - 4, totalBits >>> 0, false)

    let h0 = 0x6a09e667
    let h1 = 0xbb67ae85
    let h2 = 0x3c6ef372
    let h3 = 0xa54ff53a
    let h4 = 0x510e527f
    let h5 = 0x9b05688c
    let h6 = 0x1f83d9ab
    let h7 = 0x5be0cd19

    const w = new Uint32Array(64)
    for (let offset = 0; offset < paddedLen; offset += 64) {
        for (let i = 0; i < 16; i++) {
            w[i] = view.getUint32(offset + i * 4, false)
        }
        for (let i = 16; i < 64; i++) {
            const w15 = w[i - 15]
            const w2 = w[i - 2]
            const s0 = rotr32(w15, 7) ^ rotr32(w15, 18) ^ (w15 >>> 3)
            const s1 = rotr32(w2, 17) ^ rotr32(w2, 19) ^ (w2 >>> 10)
            w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0
        }

        let a = h0
        let b = h1
        let c = h2
        let d = h3
        let e = h4
        let f = h5
        let g = h6
        let h = h7

        for (let i = 0; i < 64; i++) {
            const S1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25)
            const ch = (e & f) ^ (~e & g)
            const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) | 0
            const S0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22)
            const maj = (a & b) ^ (a & c) ^ (b & c)
            const temp2 = (S0 + maj) | 0

            h = g
            g = f
            f = e
            e = (d + temp1) | 0
            d = c
            c = b
            b = a
            a = (temp1 + temp2) | 0
        }

        h0 = (h0 + a) | 0
        h1 = (h1 + b) | 0
        h2 = (h2 + c) | 0
        h3 = (h3 + d) | 0
        h4 = (h4 + e) | 0
        h5 = (h5 + f) | 0
        h6 = (h6 + g) | 0
        h7 = (h7 + h) | 0
    }

    return [h0, h1, h2, h3, h4, h5, h6, h7]
        .map(word => (word >>> 0).toString(16).padStart(8, '0'))
        .join('')
}

export function computeFemPartsSignature(parts: FemPartInput[]): string {
    if (parts.length === 0) {
        return ''
    }
    const raw = parts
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
    return `fem1:${parts.length}:${sha256Hex(raw)}`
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
    const extractedBundle = React.useMemo(() => {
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
            return { extracted: prev.result, modelSignature: prev.sig }
        }
        stableExtractRef.current = {
            hasValue: true,
            model,
            sig,
            objects,
            result: fresh
        }
        return { extracted: fresh, modelSignature: sig }
    }, [model, revision])

    const extracted = extractedBundle.extracted
    const modelSignature = extractedBundle.modelSignature
    const modelSignatureRef = React.useRef<string>(modelSignature)
    modelSignatureRef.current = modelSignature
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

    const executeSimulation = React.useCallback((overrides?: FemRerunConfig) => {
        const simModel = modelRef.current
        const currentExtracted = extractedRef.current
        if (!simModel || currentExtracted.parts.length === 0) {
            return
        }
        const simExtracted = currentExtracted
        const validIds = new Set(simExtracted.parts.map(part => part.id))
        const resolvedGravity = overrides?.gravityPreset ?? gravityPreset
        const resolvedPushLoad = overrides?.pushLoadPreset ?? pushLoadPreset
        const resolvedFixedIds = (overrides?.fixedPartIds ?? fixedPartIds).filter(id => validIds.has(id))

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
            gravityPreset: resolvedGravity,
            pushLoadPreset: resolvedPushLoad,
            fixedPartIds: resolvedFixedIds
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
    }, [disposeActiveOverlay, fixedPartIds, gravityPreset, pushLoadPreset])

    const startSimulation = React.useCallback(() => {
        executeSimulation()
    }, [executeSimulation])

    const rerunWithConfig = React.useCallback((config: FemRerunConfig) => {
        const validIds = new Set(extractedRef.current.parts.map(part => part.id))
        const nextGravity = config.gravityPreset ?? gravityPreset
        const nextPushLoad = config.pushLoadPreset ?? pushLoadPreset
        const nextFixedIds = (config.fixedPartIds ?? fixedPartIds).filter(id => validIds.has(id))

        if (config.gravityPreset !== undefined) {
            setGravityPreset(nextGravity)
        }
        if (config.pushLoadPreset !== undefined) {
            setPushLoadPreset(nextPushLoad)
        }
        if (config.fixedPartIds !== undefined) {
            setFixedPartIds(nextFixedIds)
        }

        executeSimulation({
            gravityPreset: nextGravity,
            pushLoadPreset: nextPushLoad,
            fixedPartIds: nextFixedIds
        })
    }, [executeSimulation, fixedPartIds, gravityPreset, pushLoadPreset])

    const applyPersistedResult = React.useCallback((
        artifact: FemSimulationResult | SimulationArtifactData,
        config?: ApplyPersistedSimulationConfig
    ): boolean => {
        const activeModel = modelRef.current
        const activeExtracted = extractedRef.current
        if (!activeModel || !artifact || artifact.cancelled || artifact.status === 'cancelled') {
            return false
        }

        runGenRef.current += 1
        cancelFemSimulation()
        disposeActiveOverlay(activeModel)

        const validIds = new Set(activeExtracted.parts.map(part => part.id))
        if (config?.gravityPreset !== undefined) {
            setGravityPreset(config.gravityPreset)
        }
        if (config?.pushLoadPreset !== undefined) {
            setPushLoadPreset(config.pushLoadPreset)
        }
        if (config?.fixedPartIds !== undefined) {
            setFixedPartIds(config.fixedPartIds.filter(id => validIds.has(id)))
        }
        if (config?.colorMode !== undefined) {
            setColorMode(config.colorMode)
        }

        resultOwnerRef.current = { model: activeModel, extracted: activeExtracted }
        const signatureMatches = !config?.modelSignature || config.modelSignature === modelSignatureRef.current
        hasCompletedOnCurrentModelRef.current = signatureMatches
        setHasStaleResult(!signatureMatches)

        setOverlayVisible(true)
        setWiggleActive(false)
        setShowSupportHint(false)
        setErrorMessage(null)
        setProgress({
            phase: 'done',
            progressPct: 100,
            message: 'Done!'
        })
        setResult({ ...artifact } as FemSimulationResult)
        setStatus('done')
        return true
    }, [disposeActiveOverlay])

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
        modelSignature,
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
        rerunWithConfig,
        applyPersistedResult,
        stopSimulation,
        resetSimulation,
        disposeActiveOverlay,
        prepareSave
    }
}
