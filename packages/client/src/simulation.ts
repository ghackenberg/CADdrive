import {
    SerializedSimulationArtifactData,
    SimulationArtifactData,
    SimulationOverloadedReason,
    SimulationPartSummary,
    SimulationStudForce,
    SimulationSummary
} from 'productboard-common'

export const SIMULATION_SCHEMA_VERSION = 1

const VALID_OVERLOADED_REASONS = new Set<SimulationOverloadedReason>([
    'stud_force',
    'displacement',
    'stress',
    'disconnected'
])

export function toFiniteNumber(value: unknown, fallback = 0): number {
    const n = Number(value)
    return Number.isFinite(n) ? n : fallback
}

export function toNonNegInt(value: unknown): number {
    const n = Math.trunc(toFiniteNumber(value, 0))
    return n >= 0 ? n : 0
}

function toNumberTuple3(value: unknown): [number, number, number] {
    if (!Array.isArray(value)) {
        return [0, 0, 0]
    }
    return [
        toFiniteNumber(value[0]),
        toFiniteNumber(value[1]),
        toFiniteNumber(value[2])
    ]
}

function normalizeSimulationPartSummary(raw: unknown): SimulationPartSummary {
    const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
    const reasons = Array.isArray(src['overloadedReasons'])
        ? src['overloadedReasons']
            .map(String)
            .filter((r): r is SimulationOverloadedReason => VALID_OVERLOADED_REASONS.has(r as SimulationOverloadedReason))
        : []
    return {
        partId: String(src['partId'] || ''),
        datName: String(src['datName'] || ''),
        dimx: toFiniteNumber(src['dimx']),
        dimy: toFiniteNumber(src['dimy']),
        dimz: toFiniteNumber(src['dimz']),
        maxDisplacementMm: toFiniteNumber(src['maxDisplacementMm']),
        maxVonMisesMpa: toFiniteNumber(src['maxVonMisesMpa']),
        maxStudForceN: toFiniteNumber(src['maxStudForceN']),
        overloaded: Boolean(src['overloaded']),
        overloadedReasons: reasons,
        disconnected: Boolean(src['disconnected']),
        fixed: Boolean(src['fixed'])
    }
}

export function normalizeSimulationSummary(raw: unknown): SimulationSummary {
    const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
    return {
        partCount: toNonNegInt(src['partCount']),
        nodeCount: toNonNegInt(src['nodeCount']),
        condensedNodeCount: toNonNegInt(src['condensedNodeCount']),
        elementCount: toNonNegInt(src['elementCount']),
        dofCount: toNonNegInt(src['dofCount']),
        studConnectionCount: toNonNegInt(src['studConnectionCount']),
        overloadedStudCount: toNonNegInt(src['overloadedStudCount']),
        overloadedPartCount: toNonNegInt(src['overloadedPartCount']),
        overloadedPartIds: Array.isArray(src['overloadedPartIds']) ? src['overloadedPartIds'].map(String) : [],
        disconnectedPartIds: Array.isArray(src['disconnectedPartIds']) ? src['disconnectedPartIds'].map(String) : [],
        fixedPartIds: Array.isArray(src['fixedPartIds']) ? src['fixedPartIds'].map(String) : [],
        maxDisplacementMm: toFiniteNumber(src['maxDisplacementMm']),
        maxDisplacementZMinMm: toFiniteNumber(src['maxDisplacementZMinMm']),
        maxDisplacementZMaxMm: toFiniteNumber(src['maxDisplacementZMaxMm']),
        maxVonMisesMpa: toFiniteNumber(src['maxVonMisesMpa']),
        maxStudForceN: toFiniteNumber(src['maxStudForceN']),
        maxStudForceZMinN: toFiniteNumber(src['maxStudForceZMinN']),
        maxStudForceZMaxN: toFiniteNumber(src['maxStudForceZMaxN']),
        overloaded: Boolean(src['overloaded']),
        converged: Boolean(src['converged']),
        iterations: toNonNegInt(src['iterations']),
        residualRatio: toFiniteNumber(src['residualRatio']),
        totalAppliedForceN: toNumberTuple3(src['totalAppliedForceN']),
        totalSupportReactionN: toNumberTuple3(src['totalSupportReactionN']),
        equilibriumErrorN: toFiniteNumber(src['equilibriumErrorN']),
        partSummaries: Array.isArray(src['partSummaries'])
            ? src['partSummaries'].map(normalizeSimulationPartSummary)
            : []
    }
}

function asArrayLike(raw: unknown): ArrayLike<number> | null {
    if (Array.isArray(raw)) {
        return raw as ArrayLike<number>
    }
    if (ArrayBuffer.isView(raw) && !(raw instanceof DataView)) {
        return raw as unknown as ArrayLike<number>
    }
    return null
}

function toFiniteNumberArray(values: ArrayLike<number> | null | undefined): number[] {
    if (!values) {
        return []
    }
    const out = new Array<number>(values.length)
    for (let i = 0; i < values.length; i++) {
        out[i] = toFiniteNumber(values[i])
    }
    return out
}

function toUint32NumberArray(values: ArrayLike<number> | null | undefined): number[] {
    if (!values) {
        return []
    }
    const out = new Array<number>(values.length)
    for (let i = 0; i < values.length; i++) {
        const n = Number(values[i])
        out[i] = Number.isFinite(n) && n >= 0 ? (Math.trunc(n) >>> 0) : 0
    }
    return out
}

function normalizeStudForces(raw: unknown): SimulationStudForce[] {
    if (!Array.isArray(raw)) {
        return []
    }
    return raw.map(item => {
        const src = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>
        return {
            connectionIndex: toNonNegInt(src['connectionIndex']),
            lowerPartId: String(src['lowerPartId'] || ''),
            upperPartId: String(src['upperPartId'] || ''),
            x: toFiniteNumber(src['x']),
            y: toFiniteNumber(src['y']),
            z: toFiniteNumber(src['z']),
            fxN: toFiniteNumber(src['fxN']),
            fyN: toFiniteNumber(src['fyN']),
            fzN: toFiniteNumber(src['fzN']),
            magnitudeN: toFiniteNumber(src['magnitudeN']),
            ratio: toFiniteNumber(src['ratio']),
            overloaded: Boolean(src['overloaded'])
        }
    })
}

export function serializeSimulationArtifact(artifact: SimulationArtifactData): SerializedSimulationArtifactData {
    const status = artifact.status === 'cancelled' ? 'cancelled' : 'completed'
    return {
        schemaVersion: SIMULATION_SCHEMA_VERSION,
        status,
        cancelled: Boolean(artifact.cancelled),
        summary: normalizeSimulationSummary(artifact.summary),
        surface: {
            coordinateSpace: 'fem-mm',
            positions: toFiniteNumberArray(artifact.surface?.positions),
            displacements: toFiniteNumberArray(artifact.surface?.displacements),
            stressValues: toFiniteNumberArray(artifact.surface?.stressValues),
            vonMisesMpa: toFiniteNumberArray(artifact.surface?.vonMisesMpa),
            indices: toUint32NumberArray(artifact.surface?.indices),
            quads: toUint32NumberArray(artifact.surface?.quads),
            studMarkers: toFiniteNumberArray(artifact.surface?.studMarkers),
            vertexPartIndices: toUint32NumberArray(artifact.surface?.vertexPartIndices),
            vertexGlobalNodeIds: toUint32NumberArray(artifact.surface?.vertexGlobalNodeIds)
        },
        fields: {
            displacements: toFiniteNumberArray(artifact.fields?.displacements),
            vonMisesNodeMpa: toFiniteNumberArray(artifact.fields?.vonMisesNodeMpa),
            nodalReactions: toFiniteNumberArray(artifact.fields?.nodalReactions),
            studForces: normalizeStudForces(artifact.fields?.studForces)
        }
    }
}

export function deserializeSimulationArtifact(payload: unknown): SimulationArtifactData {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        throw new Error('Invalid simulation artifact payload')
    }
    const src = payload as Record<string, unknown>
    const surface = (src['surface'] && typeof src['surface'] === 'object' ? src['surface'] : {}) as Record<string, unknown>
    const fields = (src['fields'] && typeof src['fields'] === 'object' ? src['fields'] : {}) as Record<string, unknown>
    const status = src['status'] === 'cancelled' ? 'cancelled' : 'completed'
    const cancelled = typeof src['cancelled'] === 'boolean' ? src['cancelled'] : status === 'cancelled'

    return {
        status,
        cancelled,
        summary: normalizeSimulationSummary(src['summary']),
        surface: {
            coordinateSpace: 'fem-mm',
            positions: new Float32Array(toFiniteNumberArray(asArrayLike(surface['positions']))),
            displacements: new Float32Array(toFiniteNumberArray(asArrayLike(surface['displacements']))),
            stressValues: new Float32Array(toFiniteNumberArray(asArrayLike(surface['stressValues']))),
            vonMisesMpa: new Float32Array(toFiniteNumberArray(asArrayLike(surface['vonMisesMpa']))),
            indices: new Uint32Array(toUint32NumberArray(asArrayLike(surface['indices']))),
            quads: new Uint32Array(toUint32NumberArray(asArrayLike(surface['quads']))),
            studMarkers: new Float32Array(toFiniteNumberArray(asArrayLike(surface['studMarkers']))),
            vertexPartIndices: new Uint32Array(toUint32NumberArray(asArrayLike(surface['vertexPartIndices']))),
            vertexGlobalNodeIds: new Uint32Array(toUint32NumberArray(asArrayLike(surface['vertexGlobalNodeIds'])))
        },
        fields: {
            displacements: new Float64Array(toFiniteNumberArray(asArrayLike(fields['displacements']))),
            vonMisesNodeMpa: new Float64Array(toFiniteNumberArray(asArrayLike(fields['vonMisesNodeMpa']))),
            nodalReactions: new Float64Array(toFiniteNumberArray(asArrayLike(fields['nodalReactions']))),
            studForces: normalizeStudForces(fields['studForces'])
        }
    }
}
