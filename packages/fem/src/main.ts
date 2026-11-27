import { buildGlobalFemMesh } from './mesher'
import { postprocessSimulation } from './postprocess'
import { assembleBlockCsrSystem, solveBlockJacobiPcg } from './solver'
import {
    ABS_POISSON_RATIO,
    ABS_YOUNGS_MODULUS_MPA,
    FemSimulationHooks,
    FemSimulationInput,
    FemSimulationResult
} from './types'

export * from './types'
export * from './catalog'
export * from './hexa8'
export * from './mesher'
export * from './solver'
export * from './postprocess'

function createCancelledOrEmptyResult(cancelled: boolean): FemSimulationResult {
    return {
        status: cancelled ? 'cancelled' : 'completed',
        cancelled,
        summary: {
            partCount: 0,
            nodeCount: 0,
            condensedNodeCount: 0,
            elementCount: 0,
            dofCount: 0,
            studConnectionCount: 0,
            overloadedStudCount: 0,
            overloadedPartCount: 0,
            overloadedPartIds: [],
            disconnectedPartIds: [],
            fixedPartIds: [],
            maxDisplacementMm: 0,
            maxDisplacementZMinMm: 0,
            maxDisplacementZMaxMm: 0,
            maxVonMisesMpa: 0,
            maxStudForceN: 0,
            maxStudForceZMinN: 0,
            maxStudForceZMaxN: 0,
            overloaded: false,
            converged: !cancelled,
            iterations: 0,
            residualRatio: 0,
            totalAppliedForceN: [0, 0, 0],
            totalSupportReactionN: [0, 0, 0],
            equilibriumErrorN: 0,
            partSummaries: []
        },
        surface: {
            coordinateSpace: 'fem-mm',
            positions: new Float32Array(0),
            displacements: new Float32Array(0),
            stressValues: new Float32Array(0),
            vonMisesMpa: new Float32Array(0),
            indices: new Uint32Array(0),
            quads: new Uint32Array(0),
            studMarkers: new Float32Array(0),
            vertexPartIndices: new Uint32Array(0),
            vertexGlobalNodeIds: new Uint32Array(0)
        },
        fields: {
            displacements: new Float64Array(0),
            vonMisesNodeMpa: new Float64Array(0),
            nodalReactions: new Float64Array(0),
            studForces: []
        }
    }
}

export function getTransferableBuffers(result: FemSimulationResult): ArrayBuffer[] {
    return [
        result.surface.positions.buffer,
        result.surface.displacements.buffer,
        result.surface.stressValues.buffer,
        result.surface.vonMisesMpa.buffer,
        result.surface.indices.buffer,
        result.surface.quads.buffer,
        result.surface.studMarkers.buffer,
        result.surface.vertexPartIndices.buffer,
        result.surface.vertexGlobalNodeIds.buffer
    ]
}

export function runFemSimulation(
    input: FemSimulationInput,
    hooks?: FemSimulationHooks
): FemSimulationResult {
    if (hooks?.shouldCancel?.()) {
        hooks.onProgress?.({
            phase: 'cancelled',
            progressPct: 0,
            message: 'Simulation cancelled'
        })
        return createCancelledOrEmptyResult(true)
    }

    if (!input.parts || input.parts.length === 0) {
        hooks?.onProgress?.({
            phase: 'done',
            progressPct: 100,
            message: 'No parts to simulate'
        })
        return createCancelledOrEmptyResult(false)
    }

    hooks?.onProgress?.({
        phase: 'meshing',
        progressPct: 5,
        message: `Meshing ${input.parts.length} parts`
    })

    const mesh = buildGlobalFemMesh(input)

    if (hooks?.shouldCancel?.()) {
        hooks.onProgress?.({
            phase: 'cancelled',
            progressPct: 15,
            message: 'Simulation cancelled after meshing'
        })
        return createCancelledOrEmptyResult(true)
    }

    hooks?.onProgress?.({
        phase: 'assembling',
        progressPct: 15,
        message: `Assembling ${mesh.totalElements} HEXA8 elements (${mesh.numCondensedNodes * 3} DOFs)`
    })

    const youngsModulusMpa = input.material?.youngsModulusMpa ?? ABS_YOUNGS_MODULUS_MPA
    const poissonRatio = input.material?.poissonRatio ?? ABS_POISSON_RATIO
    const assembled = assembleBlockCsrSystem(mesh, youngsModulusMpa, poissonRatio, hooks)
    if (!assembled) {
        hooks?.onProgress?.({
            phase: 'cancelled',
            progressPct: 25,
            message: 'Simulation cancelled during assembly'
        })
        return createCancelledOrEmptyResult(true)
    }

    hooks?.onProgress?.({
        phase: 'solving',
        progressPct: 30,
        message: 'Solving linear system (Block-Jacobi PCG)'
    })

    const solveResult = solveBlockJacobiPcg(assembled.matrix, mesh.condensedRhs, {
        tolerance: input.solverTolerance,
        maxIterations: input.maxIterations,
        hooks
    })

    if (solveResult.cancelled || hooks?.shouldCancel?.()) {
        hooks?.onProgress?.({
            phase: 'cancelled',
            progressPct: 30,
            message: 'Simulation cancelled during solve'
        })
        return createCancelledOrEmptyResult(true)
    }

    hooks?.onProgress?.({
        phase: 'postprocessing',
        progressPct: 92,
        message: 'Computing stresses and stud reactions'
    })

    const result = postprocessSimulation(input, mesh, assembled.elementStiffnesses, solveResult)

    hooks?.onProgress?.({
        phase: 'done',
        progressPct: 100,
        message: 'Simulation completed'
    })

    return result
}
