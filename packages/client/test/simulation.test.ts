import * as assert from 'node:assert/strict'
import { test } from 'node:test'

import {
    SimulationArtifactData,
    SimulationCommentRead,
    SimulationRead,
    SimulationSummary
} from 'productboard-common'

import {
    CacheAPI,
    mapSimulationCommentDoc,
    mapSimulationDoc
} from '../src/cache'
import {
    deserializeSimulationArtifact,
    serializeSimulationArtifact
} from '../src/simulation'

function makeSummary(overrides: Partial<SimulationSummary> = {}): SimulationSummary {
    return {
        partCount: 2,
        nodeCount: 16,
        condensedNodeCount: 12,
        elementCount: 4,
        dofCount: 36,
        studConnectionCount: 2,
        overloadedStudCount: 1,
        overloadedPartCount: 1,
        overloadedPartIds: ['p2'],
        disconnectedPartIds: [],
        fixedPartIds: ['p1'],
        maxDisplacementMm: 0.042,
        maxDisplacementZMinMm: 0.01,
        maxDisplacementZMaxMm: 0.042,
        maxVonMisesMpa: 12.5,
        maxStudForceN: 6.2,
        maxStudForceZMinN: 1.5,
        maxStudForceZMaxN: 6.2,
        overloaded: true,
        converged: true,
        iterations: 18,
        residualRatio: 1e-7,
        totalAppliedForceN: [0, 0, -2.4],
        totalSupportReactionN: [0, 0, 2.4],
        equilibriumErrorN: 1e-5,
        partSummaries: [
            {
                partId: 'p1',
                datName: '3001.dat',
                dimx: 2,
                dimy: 4,
                dimz: 3,
                maxDisplacementMm: 0.005,
                maxVonMisesMpa: 2.1,
                maxStudForceN: 1.5,
                overloaded: false,
                overloadedReasons: [],
                disconnected: false,
                fixed: true
            },
            {
                partId: 'p2',
                datName: '3003.dat',
                dimx: 2,
                dimy: 2,
                dimz: 3,
                maxDisplacementMm: 0.042,
                maxVonMisesMpa: 12.5,
                maxStudForceN: 6.2,
                overloaded: true,
                overloadedReasons: ['stud_force'],
                disconnected: false,
                fixed: false
            }
        ],
        ...overrides
    }
}

test('serializeSimulationArtifact and deserializeSimulationArtifact roundtrip all TypedArray buffers through JSON', () => {
    const artifact: SimulationArtifactData = {
        status: 'completed',
        cancelled: false,
        summary: makeSummary(),
        surface: {
            coordinateSpace: 'fem-mm',
            positions: new Float32Array([0, 0, 0, 8, 0, 0, 8, 8, 0]),
            displacements: new Float32Array([0.001, -0.002, 0.003, 0.01, -0.02, 0.03, 0, 0, 0]),
            stressValues: new Float32Array([0.25, 0.75, 1.0]),
            vonMisesMpa: new Float32Array([1.5, 4.5, 12.5]),
            indices: new Uint32Array([0, 1, 2]),
            quads: new Uint32Array([0, 1, 2, 0]),
            studMarkers: new Float32Array([4, 4, 9.6, 1.24]),
            vertexPartIndices: new Uint32Array([0, 0, 1]),
            vertexGlobalNodeIds: new Uint32Array([10, 11, 12])
        },
        fields: {
            displacements: new Float64Array([0.000123456789, -0.000987654321, 0.042]),
            vonMisesNodeMpa: new Float64Array([0.5, 6.25, 12.5]),
            nodalReactions: new Float64Array([0, 0, 2.4]),
            studForces: [
                {
                    connectionIndex: 0,
                    lowerPartId: 'p1',
                    upperPartId: 'p2',
                    x: 4,
                    y: 4,
                    z: 9.6,
                    fxN: 0.1,
                    fyN: -0.2,
                    fzN: -6.19,
                    magnitudeN: 6.2,
                    ratio: 1.24,
                    overloaded: true
                }
            ]
        }
    }

    const serialized = serializeSimulationArtifact(artifact)
    const parsed = JSON.parse(JSON.stringify(serialized)) as unknown
    const restored = deserializeSimulationArtifact(parsed)

    assert.equal(restored.status, 'completed')
    assert.equal(restored.cancelled, false)
    assert.equal(restored.surface.coordinateSpace, 'fem-mm')

    assert.ok(restored.surface.positions instanceof Float32Array)
    assert.ok(restored.surface.displacements instanceof Float32Array)
    assert.ok(restored.surface.stressValues instanceof Float32Array)
    assert.ok(restored.surface.vonMisesMpa instanceof Float32Array)
    assert.ok(restored.surface.studMarkers instanceof Float32Array)
    assert.ok(restored.surface.indices instanceof Uint32Array)
    assert.ok(restored.surface.quads instanceof Uint32Array)
    assert.ok(restored.surface.vertexPartIndices instanceof Uint32Array)
    assert.ok(restored.surface.vertexGlobalNodeIds instanceof Uint32Array)
    assert.ok(restored.fields.displacements instanceof Float64Array)
    assert.ok(restored.fields.vonMisesNodeMpa instanceof Float64Array)
    assert.ok(restored.fields.nodalReactions instanceof Float64Array)

    assert.deepEqual(Array.from(restored.surface.positions), Array.from(artifact.surface.positions))
    assert.deepEqual(Array.from(restored.surface.displacements), Array.from(artifact.surface.displacements))
    assert.deepEqual(Array.from(restored.surface.stressValues), Array.from(artifact.surface.stressValues))
    assert.deepEqual(Array.from(restored.surface.vonMisesMpa), Array.from(artifact.surface.vonMisesMpa))
    assert.deepEqual(Array.from(restored.surface.studMarkers), Array.from(artifact.surface.studMarkers))
    assert.deepEqual(Array.from(restored.surface.indices), Array.from(artifact.surface.indices))
    assert.deepEqual(Array.from(restored.surface.quads), Array.from(artifact.surface.quads))
    assert.deepEqual(Array.from(restored.surface.vertexPartIndices), Array.from(artifact.surface.vertexPartIndices))
    assert.deepEqual(Array.from(restored.surface.vertexGlobalNodeIds), Array.from(artifact.surface.vertexGlobalNodeIds))
    assert.deepEqual(Array.from(restored.fields.displacements), Array.from(artifact.fields.displacements))
    assert.deepEqual(Array.from(restored.fields.vonMisesNodeMpa), Array.from(artifact.fields.vonMisesNodeMpa))
    assert.deepEqual(Array.from(restored.fields.nodalReactions), Array.from(artifact.fields.nodalReactions))
    assert.deepEqual(restored.fields.studForces, artifact.fields.studForces)
    assert.deepEqual(restored.summary, artifact.summary)
})

test('serializeSimulationArtifact and deserializeSimulationArtifact guard non-finite numbers and handle legacy/empty payloads', () => {
    const dirty: SimulationArtifactData = {
        status: 'cancelled',
        cancelled: true,
        summary: makeSummary({
            maxDisplacementMm: Number.NaN,
            maxVonMisesMpa: Number.POSITIVE_INFINITY,
            totalAppliedForceN: [Number.NaN, 1.5, Number.NEGATIVE_INFINITY]
        }),
        surface: {
            coordinateSpace: 'fem-mm',
            positions: new Float32Array([Number.NaN, 1, Number.POSITIVE_INFINITY]),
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
            displacements: new Float64Array([Number.NEGATIVE_INFINITY, 2.5]),
            vonMisesNodeMpa: new Float64Array(0),
            nodalReactions: new Float64Array(0),
            studForces: []
        }
    }

    const serialized = serializeSimulationArtifact(dirty)
    assert.deepEqual(serialized.surface.positions, [0, 1, 0])
    assert.deepEqual(serialized.fields.displacements, [0, 2.5])
    assert.equal(serialized.summary.maxDisplacementMm, 0)
    assert.equal(serialized.summary.maxVonMisesMpa, 0)
    assert.deepEqual(serialized.summary.totalAppliedForceN, [0, 1.5, 0])

    const legacyMinimal = deserializeSimulationArtifact({
        status: 'completed',
        surface: {
            positions: [null, Number.NaN, 4],
            indices: [-5, 2.9, 'bad']
        }
    })
    assert.equal(legacyMinimal.cancelled, false)
    assert.equal(legacyMinimal.surface.coordinateSpace, 'fem-mm')
    assert.deepEqual(Array.from(legacyMinimal.surface.positions), [0, 0, 4])
    assert.deepEqual(Array.from(legacyMinimal.surface.indices), [0, 2, 0])
    assert.equal(legacyMinimal.surface.quads.length, 0)
    assert.equal(legacyMinimal.fields.displacements.length, 0)
    assert.equal(legacyMinimal.summary.partCount, 0)
    assert.deepEqual(legacyMinimal.summary.partSummaries, [])

    assert.throws(() => deserializeSimulationArtifact(null))
    assert.throws(() => deserializeSimulationArtifact([]))
})

test('mapSimulationDoc and mapSimulationCommentDoc handle complete and partial documents defensively', () => {
    const sim = mapSimulationDoc({
        simulationId: 'sim-1',
        productId: 'prod-1',
        userId: 'u-1',
        versionId: '',
        operationId: 'op-1',
        operationIndex: 3.7,
        operationLabel: 'Add roof brick',
        modelSignature: 'sig-abc',
        title: 'Roof load check',
        gravityPreset: 'heavy',
        pushLoadPreset: 'brick',
        fixedPartIds: ['p1'],
        verdictLevel: 'yellow',
        headline: 'Check stud 2',
        hints: ['Support overhang'],
        summary: makeSummary(),
        hasArtifact: true,
        commentCount: 4,
        created: 1000,
        updated: 1005,
        deleted: null
    })
    assert.equal(sim.versionId, null)
    assert.equal(sim.operationId, 'op-1')
    assert.equal(sim.operationIndex, 3)
    assert.equal(sim.gravityPreset, 'heavy')
    assert.equal(sim.pushLoadPreset, 'brick')
    assert.equal(sim.verdictLevel, 'yellow')
    assert.equal(sim.hasArtifact, true)
    assert.equal(sim.commentCount, 4)

    const fallbackSim = mapSimulationDoc({
        simulationId: 'sim-2',
        productId: 'prod-1',
        userId: 'u-1',
        gravityPreset: 'unknown',
        pushLoadPreset: 'unknown',
        verdictLevel: 'unknown'
    })
    assert.equal(fallbackSim.gravityPreset, 'normal')
    assert.equal(fallbackSim.pushLoadPreset, 'none')
    assert.equal(fallbackSim.verdictLevel, 'green')
    assert.deepEqual(fallbackSim.fixedPartIds, [])
    assert.deepEqual(fallbackSim.hints, [])
    assert.equal(fallbackSim.hasArtifact, false)
    assert.equal(fallbackSim.commentCount, 0)

    const comment = mapSimulationCommentDoc({
        commentId: 'c-1',
        productId: 'prod-1',
        simulationId: 'sim-1',
        userId: 'u-2',
        text: 'Reinforce plate',
        referencedPartId: 'p2',
        referencedOperationId: '',
        created: 1010,
        updated: 1010,
        deleted: null
    })
    assert.equal(comment.referencedPartId, 'p2')
    assert.equal(comment.referencedOperationId, null)
})

test('CacheAPI stores, filters soft-deleted, and clears simulations and simulation comments', () => {
    CacheAPI.clear()
    try {
        const sim1: SimulationRead = mapSimulationDoc({
            simulationId: 'sim-1',
            productId: 'prod-1',
            userId: 'u-1',
            versionId: 'v-1',
            operationId: null,
            operationIndex: null,
            operationLabel: null,
            modelSignature: 'sig-1',
            title: 'Run 1',
            gravityPreset: 'normal',
            pushLoadPreset: 'none',
            fixedPartIds: ['p1'],
            verdictLevel: 'green',
            headline: 'All good',
            hints: [],
            summary: makeSummary({ overloaded: false }),
            hasArtifact: true,
            commentCount: 0,
            created: 100,
            updated: 100,
            deleted: null
        })
        const sim2: SimulationRead = {
            ...sim1,
            simulationId: 'sim-2',
            title: 'Run 2',
            created: 200,
            updated: 200
        }

        CacheAPI.putSimulation(sim1)
        CacheAPI.putSimulation(sim2)
        assert.equal(CacheAPI.getSimulation('prod-1', 'sim-1')?.title, 'Run 1')
        assert.equal(CacheAPI.getSimulations('prod-1').length, 2)

        // Stale update ignored
        CacheAPI.putSimulation({ ...sim1, title: 'Stale', updated: 50 })
        assert.equal(CacheAPI.getSimulation('prod-1', 'sim-1')?.title, 'Run 1')

        // Soft-delete filters from getSimulations list
        CacheAPI.putSimulation({ ...sim2, deleted: 300, updated: 300 })
        const activeSims = CacheAPI.getSimulations('prod-1')
        assert.equal(activeSims.length, 1)
        assert.equal(activeSims[0]?.simulationId, 'sim-1')

        const c1: SimulationCommentRead = mapSimulationCommentDoc({
            commentId: 'c-1',
            productId: 'prod-1',
            simulationId: 'sim-1',
            userId: 'u-cust',
            text: 'First comment',
            referencedPartId: 'p2',
            referencedOperationId: 'op-1',
            created: 150,
            updated: 150,
            deleted: null
        })
        const c2: SimulationCommentRead = {
            ...c1,
            commentId: 'c-2',
            text: 'Second comment',
            created: 160,
            updated: 160
        }
        CacheAPI.putSimulationComment(c1)
        CacheAPI.putSimulationComment(c2)
        assert.equal(CacheAPI.getSimulationComment('prod-1', 'sim-1', 'c-1')?.text, 'First comment')
        assert.equal(CacheAPI.getSimulationComments('prod-1', 'sim-1').length, 2)

        CacheAPI.putSimulationComment({ ...c2, deleted: 250, updated: 250 })
        const activeComments = CacheAPI.getSimulationComments('prod-1', 'sim-1')
        assert.equal(activeComments.length, 1)
        assert.equal(activeComments[0]?.commentId, 'c-1')

        CacheAPI.clear()
        assert.equal(CacheAPI.getSimulation('prod-1', 'sim-1'), undefined)
        assert.deepEqual(CacheAPI.getSimulations('prod-1'), [])
        assert.equal(CacheAPI.getSimulationComment('prod-1', 'sim-1', 'c-1'), undefined)
        assert.deepEqual(CacheAPI.getSimulationComments('prod-1', 'sim-1'), [])
    } finally {
        CacheAPI.clear()
    }
})
