import { ApiProperty } from '@nestjs/swagger'

export type SimulationGravityPreset = 'normal' | 'heavy' | 'super'

export type SimulationPushLoadPreset = 'none' | 'apple' | 'book' | 'brick'

export type SimulationVerdictLevel = 'green' | 'yellow' | 'red'

export type SimulationOverloadedReason = 'stud_force' | 'displacement' | 'stress' | 'disconnected'

export class SimulationPartSummary {
    @ApiProperty()
    partId: string

    @ApiProperty()
    datName: string

    @ApiProperty()
    dimx: number

    @ApiProperty()
    dimy: number

    @ApiProperty()
    dimz: number

    @ApiProperty()
    maxDisplacementMm: number

    @ApiProperty()
    maxVonMisesMpa: number

    @ApiProperty()
    maxStudForceN: number

    @ApiProperty()
    overloaded: boolean

    @ApiProperty()
    overloadedReasons: SimulationOverloadedReason[]

    @ApiProperty()
    disconnected: boolean

    @ApiProperty()
    fixed: boolean
}

export class SimulationSummary {
    @ApiProperty()
    partCount: number

    @ApiProperty()
    nodeCount: number

    @ApiProperty()
    condensedNodeCount: number

    @ApiProperty()
    elementCount: number

    @ApiProperty()
    dofCount: number

    @ApiProperty()
    studConnectionCount: number

    @ApiProperty()
    overloadedStudCount: number

    @ApiProperty()
    overloadedPartCount: number

    @ApiProperty()
    overloadedPartIds: string[]

    @ApiProperty()
    disconnectedPartIds: string[]

    @ApiProperty()
    fixedPartIds: string[]

    @ApiProperty()
    maxDisplacementMm: number

    @ApiProperty()
    maxDisplacementZMinMm: number

    @ApiProperty()
    maxDisplacementZMaxMm: number

    @ApiProperty()
    maxVonMisesMpa: number

    @ApiProperty()
    maxStudForceN: number

    @ApiProperty()
    maxStudForceZMinN: number

    @ApiProperty()
    maxStudForceZMaxN: number

    @ApiProperty()
    overloaded: boolean

    @ApiProperty()
    converged: boolean

    @ApiProperty()
    iterations: number

    @ApiProperty()
    residualRatio: number

    @ApiProperty()
    totalAppliedForceN: [number, number, number]

    @ApiProperty()
    totalSupportReactionN: [number, number, number]

    @ApiProperty()
    equilibriumErrorN: number

    @ApiProperty()
    partSummaries: SimulationPartSummary[]
}

export class SimulationCreate {
    @ApiProperty()
    versionId: string | null

    @ApiProperty()
    operationId: string | null

    @ApiProperty()
    operationIndex: number | null

    @ApiProperty()
    operationLabel: string | null

    @ApiProperty()
    modelSignature: string

    @ApiProperty()
    title: string

    @ApiProperty()
    gravityPreset: SimulationGravityPreset

    @ApiProperty()
    pushLoadPreset: SimulationPushLoadPreset

    @ApiProperty()
    fixedPartIds: string[]

    @ApiProperty()
    verdictLevel: SimulationVerdictLevel

    @ApiProperty()
    headline: string

    @ApiProperty()
    hints: string[]

    @ApiProperty()
    summary: SimulationSummary
}

export class SimulationRead extends SimulationCreate {
    @ApiProperty()
    userId: string

    @ApiProperty()
    productId: string

    @ApiProperty()
    simulationId: string

    @ApiProperty()
    hasArtifact: boolean

    @ApiProperty()
    created: number

    @ApiProperty()
    updated: number

    @ApiProperty()
    deleted: number

    // Computed properties

    @ApiProperty()
    commentCount?: number
}

export class SimulationCommentUpdate {
    @ApiProperty()
    text: string

    @ApiProperty()
    referencedPartId?: string | null

    @ApiProperty()
    referencedOperationId?: string | null
}

export class SimulationCommentCreate extends SimulationCommentUpdate {
}

export class SimulationCommentRead extends SimulationCommentCreate {
    @ApiProperty()
    userId: string

    @ApiProperty()
    productId: string

    @ApiProperty()
    simulationId: string

    @ApiProperty()
    commentId: string

    @ApiProperty()
    override referencedPartId: string | null

    @ApiProperty()
    override referencedOperationId: string | null

    @ApiProperty()
    created: number

    @ApiProperty()
    updated: number

    @ApiProperty()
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
