export const LEN_LDU = 0.4
export const NUM_LDU_X = 20
export const NUM_LDU_Y = 20
export const NUM_LDU_Z = 8

export const SEG_LEN_X_MM = NUM_LDU_X * LEN_LDU
export const SEG_LEN_Y_MM = NUM_LDU_Y * LEN_LDU
export const SEG_LEN_Z_MM = NUM_LDU_Z * LEN_LDU

export const DEFAULT_LEN_TOLERANCE_MM = 0.1
export const DEFAULT_NUB_CONNECT_TOLERANCE_MM = 0.01
export const DEFAULT_SUPPORT_TOLERANCE_MM = 0.01

export const ABS_YOUNGS_MODULUS_MPA = 2300.0
export const ABS_POISSON_RATIO = 0.3
export const ABS_DENSITY_TONNE_MM3 = 1.04e-9 * 0.6
export const GRAVITY_MM_S2 = 9810.0

export const DEFAULT_MAX_NUB_FORCE_N = 5.0
export const DEFAULT_MAX_DISPLACEMENT_MM = 0.1
export const DEFAULT_MAX_VON_MISES_MPA = 40.0
export const DEFAULT_STRESS_REFERENCE_MPA = 4.0

export type Matrix3RowMajor = [
    number, number, number,
    number, number, number,
    number, number, number
]

export interface FemVec3 {
    x: number
    y: number
    z: number
}

export interface FemBox3 {
    min: FemVec3
    max: FemVec3
}

export type PartCategory = 'brick' | 'round' | 'flat' | 'baseplate' | 'unknown'

export interface PartCatalogEntry {
    id: string
    datName: string
    dimx: number
    dimy: number
    dimz: number
    label: string
    category: PartCategory
    hasTopStuds: boolean
    price: number
}

export interface FemPartDimensionsOverride {
    dimx: number
    dimy: number
    dimz: number
    hasTopStuds?: boolean
}

export interface FemPartInput {
    id: string
    name: string
    position: FemVec3
    orientation: number[]
    bboxLdu?: FemBox3
    dimensions?: FemPartDimensionsOverride
}

export interface ResolvedPartSpec {
    partId: string
    datName: string
    dimx: number
    dimy: number
    dimz: number
    lxMm: number
    lyMm: number
    lzMm: number
    localCenterXMm: number
    localCenterYMm: number
    localTopZMm: number
    hasTopStuds: boolean
    catalogMatched: boolean
    femRotation: Matrix3RowMajor
    femOriginMm: FemVec3
    detSign: 1 | -1
}

export type FemLoadDistribution = 'volume' | 'top_surface'

export interface FemPartLoad {
    partId: string
    fx: number
    fy: number
    fz: number
    distribution?: FemLoadDistribution
}

export interface FemMaterialSpec {
    youngsModulusMpa?: number
    poissonRatio?: number
    densityTonneMm3?: number
}

export type FemProgressPhase =
    | 'meshing'
    | 'assembling'
    | 'solving'
    | 'postprocessing'
    | 'done'
    | 'cancelled'

export interface FemProgressEvent {
    phase: FemProgressPhase
    progressPct: number
    message: string
    iteration?: number
    maxIterations?: number
    residualRatio?: number
}

export interface FemSimulationHooks {
    onProgress?: (event: FemProgressEvent) => void
    shouldCancel?: () => boolean
}

export interface FemSimulationInput {
    parts: FemPartInput[]
    gravityScale?: number
    loads?: FemPartLoad[]
    fixedPartIds?: string[]
    autoSupportBottom?: boolean
    supportToleranceMm?: number
    lenToleranceMm?: number
    nubConnectToleranceMm?: number
    material?: FemMaterialSpec
    maxNubForceN?: number
    maxDisplacementMm?: number
    maxVonMisesMpa?: number
    stressReferenceMpa?: number
    maxIterations?: number
    solverTolerance?: number
}

export interface StudNodeRef {
    partIndex: number
    partId: string
    localNodeId: number
    globalNodeId: number
    ix: number
    iy: number
    x: number
    y: number
    z: number
    nx: number
    ny: number
    nz: number
}

export interface StudConnection {
    index: number
    lowerPartIndex: number
    lowerPartId: string
    lowerGlobalNodeId: number
    upperPartIndex: number
    upperPartId: string
    upperGlobalNodeId: number
    lowerStudIx: number
    lowerStudIy: number
    upperStudIx: number
    upperStudIy: number
    x: number
    y: number
    z: number
}

export interface PartMesh {
    partIndex: number
    partId: string
    spec: ResolvedPartSpec
    nx: number
    ny: number
    nz: number
    numNodes: number
    numElements: number
    nodeOffset: number
    elementOffset: number
    nodesFem: Float64Array
    elementNodeIds: Int32Array
    elementLocalSizes: Float64Array
    surfaceQuads: Int32Array
    bottomLocalNodeIds: Int32Array
    topLocalNodeIds: Int32Array
    nubBot: StudNodeRef[]
    nubTop: StudNodeRef[]
    minZ: number
    maxZ: number
}

export interface FemGlobalMesh {
    parts: PartMesh[]
    totalNodes: number
    totalElements: number
    numCondensedNodes: number
    nodeToCondensed: Int32Array
    condensedCoords: Float64Array
    fixedCondensedDofs: Uint8Array
    fixedGlobalNodes: Uint8Array
    studConnections: StudConnection[]
    disconnectedPartIds: string[]
    globalMinZ: number
    totalAppliedForceN: [number, number, number]
    totalGravityForceN: [number, number, number]
    partAppliedForces: Float64Array[]
    condensedRhs: Float64Array
}

export interface BlockCsrMatrix {
    numNodes: number
    nnzBlocks: number
    rowPtr: Int32Array
    colIdx: Int32Array
    values: Float64Array
    diagBlockIdx: Int32Array
}

export interface SolvePcgResult {
    uCondensed: Float64Array
    converged: boolean
    cancelled: boolean
    iterations: number
    residualRatio: number
}

export interface StudForceResult {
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

export interface PartSimulationSummary {
    partId: string
    datName: string
    dimx: number
    dimy: number
    dimz: number
    maxDisplacementMm: number
    maxVonMisesMpa: number
    maxStudForceN: number
    overloaded: boolean
    overloadedReasons: ('stud_force' | 'displacement' | 'stress' | 'disconnected')[]
    disconnected: boolean
    fixed: boolean
}

export interface FemSimulationSummary {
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
    partSummaries: PartSimulationSummary[]
}

export interface FemSurfaceBuffers {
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

export interface FemFieldsResult {
    displacements: Float64Array
    vonMisesNodeMpa: Float64Array
    nodalReactions: Float64Array
    studForces: StudForceResult[]
}

export interface FemSimulationResult {
    status: 'completed' | 'cancelled'
    cancelled: boolean
    summary: FemSimulationSummary
    surface: FemSurfaceBuffers
    fields: FemFieldsResult
}
