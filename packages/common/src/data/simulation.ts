export type SimulationGravityPreset = 'normal' | 'heavy' | 'super'

export type SimulationPushLoadPreset = 'none' | 'apple' | 'book' | 'brick'

export type SimulationVerdictLevel = 'green' | 'yellow' | 'red'

export type SimulationOverloadedReason = 'stud_force' | 'displacement' | 'stress' | 'disconnected'

export class SimulationPartSummary {
    partId: string

    datName: string

    dimx: number

    dimy: number

    dimz: number

    maxDisplacementMm: number

    maxVonMisesMpa: number

    maxStudForceN: number

    overloaded: boolean

    overloadedReasons: SimulationOverloadedReason[]

    disconnected: boolean

    fixed: boolean
}

export class SimulationSummary {
    partCount: number

    nodeCount: number

    condensedNodeCount: number

    elementCount: number

    dofCount: number

    studConnectionCount: number

    overloadedStudCount: number

    overloadedPartCount: number

    overloadedPartIds: string[]

    disconnectedPartIds: string[]

    fixedPartIds: string[]

    maxDisplacementMm: number

    maxDisplacementZMinMm: number

    maxDisplacementZMaxMm: number

    maxVonMisesMpa: number

    maxStudForceN: number

    maxStudForceZMinN: number

    maxStudForceZMaxN: number

    overloaded: boolean

    converged: boolean

    iterations: number

    residualRatio: number

    totalAppliedForceN: [number, number, number]

    totalSupportReactionN: [number, number, number]

    equilibriumErrorN: number

    partSummaries: SimulationPartSummary[]
}

export class SimulationCreate {
    versionId: string | null

    operationId: string | null

    operationIndex: number | null

    operationLabel: string | null

    modelSignature: string

    title: string

    gravityPreset: SimulationGravityPreset

    pushLoadPreset: SimulationPushLoadPreset

    fixedPartIds: string[]

    verdictLevel: SimulationVerdictLevel

    headline: string

    hints: string[]

    summary: SimulationSummary
}

export class SimulationRead extends SimulationCreate {
    userId: string

    productId: string

    simulationId: string

    hasArtifact: boolean

    created: number

    updated: number

    deleted: number

    // Computed properties

    commentCount?: number
}

export class SimulationCommentUpdate {
    text: string

    referencedPartId?: string | null

    referencedOperationId?: string | null
}

export class SimulationCommentCreate extends SimulationCommentUpdate {
}

export class SimulationCommentRead extends SimulationCommentCreate {
    userId: string

    productId: string

    simulationId: string

    commentId: string

    override referencedPartId: string | null

    override referencedOperationId: string | null

    created: number

    updated: number

    deleted: number
}

export interface SimulationStudForce {
    connectionIndex: number
    lowerPartId: string
    upperPartId: string
    x: number
    y: number
    z: number
    fxN: number
    fyN: number
    fzN: number
    magnitudeN: number
    ratio: number
    overloaded: boolean
}

export interface SimulationSurfaceBuffers {
    coordinateSpace: 'fem-mm'
    positions: Float32Array
    displacements: Float32Array
    stressValues: Float32Array
    vonMisesMpa: Float32Array
    indices: Uint32Array
    quads: Uint32Array
    studMarkers: Float32Array
    vertexPartIndices: Uint32Array
    vertexGlobalNodeIds: Uint32Array
}

export interface SimulationFieldsResult {
    displacements: Float64Array
    vonMisesNodeMpa: Float64Array
    nodalReactions: Float64Array
    studForces: SimulationStudForce[]
}

export interface SimulationArtifactData {
    status: 'completed' | 'cancelled'
    cancelled: boolean
    summary: SimulationSummary
    surface: SimulationSurfaceBuffers
    fields: SimulationFieldsResult
}

export interface SerializedSimulationSurfaceBuffers {
    coordinateSpace: 'fem-mm'
    positions: number[]
    displacements: number[]
    stressValues: number[]
    vonMisesMpa: number[]
    indices: number[]
    quads: number[]
    studMarkers: number[]
    vertexPartIndices: number[]
    vertexGlobalNodeIds: number[]
}

export interface SerializedSimulationFieldsResult {
    displacements: number[]
    vonMisesNodeMpa: number[]
    nodalReactions: number[]
    studForces: SimulationStudForce[]
}

export interface SerializedSimulationArtifactData {
    schemaVersion?: number
    status: 'completed' | 'cancelled'
    cancelled: boolean
    summary: SimulationSummary
    surface: SerializedSimulationSurfaceBuffers
    fields: SerializedSimulationFieldsResult
}
