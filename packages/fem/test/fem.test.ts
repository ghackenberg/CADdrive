import * as assert from 'node:assert/strict'
import { test } from 'node:test'

import {
    ABS_YOUNGS_MODULUS_MPA,
    assembleBlockCsrSystem,
    buildGlobalFemMesh,
    FemPartInput,
    getTransferableBuffers,
    Hexa8StiffnessCache,
    ldrawPointToFemMm,
    lookupPartCatalog,
    PART_CATALOG_LIST,
    resolvePartSpec,
    runFemSimulation
} from '../src/main'

const IDENTITY_ORIENTATION = [
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    0, 0, 0, 1
]

function makeYawOrientation(angleRad: number): number[] {
    const c = Math.cos(angleRad)
    const s = Math.sin(angleRad)
    // Rotation around LDraw Y-axis (vertical): x' = c*x + s*z, z' = -s*x + c*z
    return [
        c, 0, s, 0,
        0, 1, 0, 0,
        -s, 0, c, 0,
        0, 0, 0, 1
    ]
}

function rotateLdrawPosY(pos: { x: number, y: number, z: number }, angleRad: number): { x: number, y: number, z: number } {
    const c = Math.cos(angleRad)
    const s = Math.sin(angleRad)
    return {
        x: c * pos.x + s * pos.z,
        y: pos.y,
        z: -s * pos.x + c * pos.z
    }
}

test('Catalog covers all parts.lib and DEFAULT_PART_BLOCKS entries plus BBox fallback', () => {
    const requiredIds = [
        // CADdrive-python parts.lib
        '2456', '3001', '3003', '3006', '3007', '30072', '4282', '43802', '80319',
        // PartPaletteDrawer DEFAULT_PART_BLOCKS
        '3005', '3004', '3622', '3010', '3009', '3008', '6111', '6112', '2465',
        '3002', '2356', '6212', '4202', '4201', '4204',
        '3062b', '6141', '6177', '3942b', '3943b', '4150',
        '3024', '3023b', '3021', '3020', '3070a', '3069b',
        // Cantilever6Elem plate
        '3031'
    ]
    for (const id of requiredIds) {
        const entry = lookupPartCatalog(`${id}.dat`)
        assert.ok(entry, `Missing catalog entry for ${id}.dat`)
        assert.ok(entry.dimx >= 1 && entry.dimy >= 1 && entry.dimz >= 1)
    }
    assert.ok(PART_CATALOG_LIST.length >= 37)

    const b1: FemPartInput = {
        id: 'b1',
        name: '3001.dat',
        position: { x: 0, y: -24, z: 0 },
        orientation: IDENTITY_ORIENTATION
    }
    const spec = resolvePartSpec(b1)
    assert.equal(spec.dimx, 4)
    assert.equal(spec.dimy, 2)
    assert.equal(spec.dimz, 3)
    assert.equal(spec.lxMm, 32)
    assert.equal(spec.lyMm, 16)
    assert.ok(Math.abs(spec.lzMm - 9.6) < 1e-12)

    const pFem = ldrawPointToFemMm({ x: 100, y: -24, z: -50 })
    assert.ok(Math.abs(pFem.x - 40) < 1e-12)
    assert.ok(Math.abs(pFem.y - (-20)) < 1e-12)
    assert.ok(Math.abs(pFem.z - 9.6) < 1e-12)

    const unknownWithBbox: FemPartInput = {
        id: 'unk1',
        name: 'custom-unknown.dat',
        position: { x: 0, y: -16, z: 0 },
        orientation: IDENTITY_ORIENTATION,
        bboxLdu: {
            min: { x: -30, y: -4, z: -10 },
            max: { x: 30, y: 16, z: 10 }
        }
    }
    const unkSpec = resolvePartSpec(unknownWithBbox)
    assert.equal(unkSpec.catalogMatched, false)
    assert.equal(unkSpec.dimx, 3)
    assert.equal(unkSpec.dimy, 1)
    assert.equal(unkSpec.dimz, 2)
})

test('1-brick uniaxial compression matches analytical displacement and stress', () => {
    const part: FemPartInput = {
        id: 'single',
        name: '3003.dat',
        position: { x: 0, y: -24, z: 0 },
        orientation: IDENTITY_ORIENTATION
    }

    const forceZ = -100.0
    const area = 16.0 * 16.0
    const height = 9.6
    const expectedUz = (forceZ * height) / (ABS_YOUNGS_MODULUS_MPA * area)
    const expectedSigma = Math.abs(forceZ) / area

    // Zero Poisson ratio isolates pure 1D axial compression even with full base clamp
    const analyticalRes = runFemSimulation({
        parts: [part],
        gravityScale: 0,
        lenToleranceMm: 0,
        material: {
            youngsModulusMpa: ABS_YOUNGS_MODULUS_MPA,
            poissonRatio: 0.0
        },
        loads: [{
            partId: 'single',
            fx: 0,
            fy: 0,
            fz: forceZ,
            distribution: 'top_surface'
        }]
    })

    assert.equal(analyticalRes.status, 'completed')
    assert.equal(analyticalRes.summary.converged, true)
    assert.ok(analyticalRes.summary.equilibriumErrorN < 1e-7)

    // Top nodes of 2x2x3 (nx=4, ny=4, nz=3) start at k=3 -> 3 * 5 * 5 = 75 .. 99
    const topStart = 3 * 5 * 5
    for (let ln = topStart; ln < 100; ln++) {
        const uz = analyticalRes.fields.displacements[ln * 3 + 2]
        const vm = analyticalRes.fields.vonMisesNodeMpa[ln]
        assert.ok(Math.abs(uz - expectedUz) / Math.abs(expectedUz) < 1e-6, `uz=${uz} expected=${expectedUz}`)
        assert.ok(Math.abs(vm - expectedSigma) / expectedSigma < 1e-6, `vm=${vm} expected=${expectedSigma}`)
    }

    // Realistic ABS (nu = 0.3, lenTolerance = 0.1 mm) compression sanity
    const absRes = runFemSimulation({
        parts: [{
            id: 'brick1',
            name: '3001.dat',
            position: { x: 0, y: -24, z: 0 },
            orientation: IDENTITY_ORIENTATION
        }],
        gravityScale: 0,
        loads: [{
            partId: 'brick1',
            fx: 0,
            fy: 0,
            fz: -20.0,
            distribution: 'top_surface'
        }]
    })
    assert.equal(absRes.summary.converged, true)
    assert.ok(absRes.summary.maxDisplacementZMinMm < 0)
    assert.ok(Math.abs(absRes.summary.totalSupportReactionN[2] - 20.0) < 1e-6)
    const analyticalAbsArea = (32 - 0.2) * (16 - 0.2)
    const freeUz = (20.0 * 9.6) / (ABS_YOUNGS_MODULUS_MPA * analyticalAbsArea)
    let topSumUz = 0
    let topCount = 0
    const absTopStart = 3 * 9 * 5
    for (let ln = absTopStart; ln < absRes.fields.displacements.length / 3; ln++) {
        topSumUz += absRes.fields.displacements[ln * 3 + 2]
        topCount++
    }
    const avgRatio = Math.abs(topSumUz / topCount) / freeUz
    const peakRatio = Math.abs(absRes.summary.maxDisplacementZMinMm) / freeUz
    assert.ok(avgRatio > 0.75 && avgRatio < 1.0, `Unexpected average Poisson clamping ratio ${avgRatio}`)
    assert.ok(peakRatio > 0.75 && peakRatio < 1.2, `Unexpected peak displacement ratio ${peakRatio}`)
})

test('2-brick stud coupling enforces u_top === u_bot, transfers force, and respects tiles & gaps', () => {
    const alignedParts: FemPartInput[] = [
        { id: 'bot', name: '3001.dat', position: { x: 0, y: -24, z: 0 }, orientation: IDENTITY_ORIENTATION },
        { id: 'top', name: '3001.dat', position: { x: 0, y: -48, z: 0 }, orientation: IDENTITY_ORIENTATION }
    ]
    const alignedMesh = buildGlobalFemMesh({ parts: alignedParts, gravityScale: 0 })
    assert.equal(alignedMesh.studConnections.length, 8)
    assert.equal(alignedMesh.disconnectedPartIds.length, 0)

    const alignedRes = runFemSimulation({
        parts: alignedParts,
        gravityScale: 0,
        loads: [{ partId: 'top', fx: 0, fy: 0, fz: -24.0, distribution: 'top_surface' }]
    })
    assert.equal(alignedRes.summary.converged, true)
    assert.equal(alignedRes.summary.studConnectionCount, 8)

    let totalStudFz = 0
    for (let i = 0; i < alignedMesh.studConnections.length; i++) {
        const conn = alignedMesh.studConnections[i]
        const sf = alignedRes.fields.studForces[i]
        assert.ok(conn && sf)
        // Exact condensed DOF identity u_top === u_bot
        for (let d = 0; d < 3; d++) {
            const ut = alignedRes.fields.displacements[conn.lowerGlobalNodeId * 3 + d]
            const ub = alignedRes.fields.displacements[conn.upperGlobalNodeId * 3 + d]
            assert.equal(ut, ub)
        }
        totalStudFz += sf.fzN
    }
    // Lower brick pushes upward (+24 N total) against downward -24 N load on top brick
    assert.ok(Math.abs(totalStudFz - 24.0) < 1e-6, `totalStudFz=${totalStudFz}`)

    // Offset by 2 studs (+40 LDU = +16 mm): only 4 studs overlap; 20 N triggers stud overload
    const offsetRes = runFemSimulation({
        parts: [
            { id: 'bot', name: '3001.dat', position: { x: 0, y: -24, z: 0 }, orientation: IDENTITY_ORIENTATION },
            { id: 'top', name: '3001.dat', position: { x: 40, y: -48, z: 0 }, orientation: IDENTITY_ORIENTATION }
        ],
        gravityScale: 0,
        maxNubForceN: 5.0,
        loads: [{ partId: 'top', fx: 0, fy: 0, fz: -20.0, distribution: 'top_surface' }]
    })
    assert.equal(offsetRes.summary.studConnectionCount, 4)
    assert.equal(offsetRes.summary.overloaded, true)
    assert.ok(offsetRes.summary.overloadedStudCount > 0)
    assert.ok(offsetRes.summary.overloadedPartIds.indexOf('top') >= 0)
    assert.ok(offsetRes.surface.studMarkers.length === 4 * 6)

    // Smooth tile (3069b.dat) has no top studs, leaving brick above disconnected without NaN
    const tileRes = runFemSimulation({
        parts: [
            { id: 'tile', name: '3069b.dat', position: { x: 0, y: -8, z: 0 }, orientation: IDENTITY_ORIENTATION },
            { id: 'above', name: '3004.dat', position: { x: 0, y: -32, z: 0 }, orientation: IDENTITY_ORIENTATION }
        ],
        gravityScale: 1
    })
    assert.equal(tileRes.summary.studConnectionCount, 0)
    assert.deepEqual(tileRes.summary.disconnectedPartIds, ['above'])
    assert.equal(Number.isFinite(tileRes.summary.maxDisplacementMm), true)
})

test('Cantilever bending and Cantilever6Elem.ldr bridge model converge with realistic deflection', () => {
    // Stepped 3-brick interlocking cantilever clamped at anchor
    const cantileverParts: FemPartInput[] = [
        { id: 'anchor', name: '3001.dat', position: { x: 0, y: -24, z: 0 }, orientation: IDENTITY_ORIENTATION },
        { id: 'arm1', name: '3001.dat', position: { x: 40, y: -48, z: 0 }, orientation: IDENTITY_ORIENTATION },
        { id: 'arm2', name: '3001.dat', position: { x: 80, y: -72, z: 0 }, orientation: IDENTITY_ORIENTATION }
    ]

    const cantRes = runFemSimulation({
        parts: cantileverParts,
        gravityScale: 0,
        autoSupportBottom: false,
        fixedPartIds: ['anchor'],
        loads: [{ partId: 'arm2', fx: 0, fy: 0, fz: -10.0, distribution: 'top_surface' }]
    })
    assert.equal(cantRes.summary.converged, true)
    assert.equal(cantRes.summary.studConnectionCount, 8)
    assert.ok(cantRes.summary.maxDisplacementZMinMm < -0.02, `Expected significant bending deflection, got ${cantRes.summary.maxDisplacementZMinMm}`)
    assert.ok(cantRes.summary.maxStudForceN > 5.0)
    assert.ok(cantRes.summary.equilibriumErrorN < 1e-5)

    // Cantilever6Elem.ldr (13-part bridge with 3001.dat + 3031.dat)
    const bridgeParts: FemPartInput[] = [
        { id: 'p1', name: '3001.dat', position: { x: -100, y: -32, z: -60 }, orientation: IDENTITY_ORIENTATION },
        { id: 'p2', name: '3001.dat', position: { x: 60, y: -32, z: -60 }, orientation: IDENTITY_ORIENTATION },
        { id: 'p3', name: '3001.dat', position: { x: 220, y: -32, z: -60 }, orientation: IDENTITY_ORIENTATION },
        { id: 'p4', name: '3001.dat', position: { x: -60, y: -56, z: -60 }, orientation: IDENTITY_ORIENTATION },
        { id: 'p5', name: '3001.dat', position: { x: 100, y: -56, z: -60 }, orientation: IDENTITY_ORIENTATION },
        { id: 'p6', name: '3001.dat', position: { x: 260, y: -56, z: -60 }, orientation: IDENTITY_ORIENTATION },
        { id: 'p7', name: '3001.dat', position: { x: -20, y: -32, z: -60 }, orientation: IDENTITY_ORIENTATION },
        { id: 'p8', name: '3001.dat', position: { x: 140, y: -32, z: -60 }, orientation: IDENTITY_ORIENTATION },
        { id: 'p9', name: '3001.dat', position: { x: 300, y: -32, z: -60 }, orientation: IDENTITY_ORIENTATION },
        { id: 'p10', name: '3001.dat', position: { x: 20, y: -56, z: -60 }, orientation: IDENTITY_ORIENTATION },
        { id: 'p11', name: '3001.dat', position: { x: 180, y: -56, z: -60 }, orientation: IDENTITY_ORIENTATION },
        { id: 'p12', name: '3031.dat', position: { x: -140, y: -8, z: -60 }, orientation: IDENTITY_ORIENTATION },
        { id: 'p13', name: '3031.dat', position: { x: 340, y: -8, z: -60 }, orientation: IDENTITY_ORIENTATION }
    ]
    const bridgeRes = runFemSimulation({
        parts: bridgeParts,
        gravityScale: 100.0
    })
    assert.equal(bridgeRes.summary.converged, true)
    assert.equal(bridgeRes.summary.partCount, 13)
    assert.equal(bridgeRes.summary.disconnectedPartIds.length, 0)
    assert.ok(bridgeRes.summary.studConnectionCount > 20)
    assert.ok(bridgeRes.summary.maxDisplacementZMinMm < 0)
    assert.ok(bridgeRes.summary.equilibriumErrorN < 1e-4)
})

test('Global and stud force equilibrium hold under combined 3D loads and gravity', () => {
    const parts: FemPartInput[] = [
        { id: 'base', name: '3001.dat', position: { x: 0, y: -24, z: 0 }, orientation: IDENTITY_ORIENTATION },
        { id: 'mid', name: '3003.dat', position: { x: 20, y: -48, z: 0 }, orientation: IDENTITY_ORIENTATION },
        { id: 'cap', name: '3004.dat', position: { x: 30, y: -72, z: 0 }, orientation: IDENTITY_ORIENTATION }
    ]

    const res = runFemSimulation({
        parts,
        gravityScale: 100,
        loads: [
            { partId: 'mid', fx: 3.5, fy: -1.75, fz: -4.0 },
            { partId: 'cap', fx: -1.25, fy: 2.5, fz: -8.0, distribution: 'top_surface' }
        ]
    })

    assert.equal(res.summary.converged, true)
    assert.ok(res.summary.equilibriumErrorN < 1e-5, `equilibriumErrorN=${res.summary.equilibriumErrorN}`)

    // Total support reaction balances applied forces + gravity in all 3 axes
    for (let d = 0; d < 3; d++) {
        const net = (res.summary.totalSupportReactionN[d] ?? 0) + (res.summary.totalAppliedForceN[d] ?? 0)
        assert.ok(Math.abs(net) < 1e-5, `Axis ${d} residual=${net}`)
    }
})

test('Simulation results are rotationally invariant around vertical axis and safe for mirrored matrices', () => {
    const buildRotatedModel = (angleRad: number): FemPartInput[] => {
        const ori = makeYawOrientation(angleRad)
        return [
            {
                id: 'base',
                name: '3001.dat',
                position: rotateLdrawPosY({ x: 0, y: -24, z: 0 }, angleRad),
                orientation: ori
            },
            {
                id: 'cant',
                name: '3001.dat',
                position: rotateLdrawPosY({ x: 40, y: -48, z: 0 }, angleRad),
                orientation: ori
            }
        ]
    }

    const r0 = runFemSimulation({
        parts: buildRotatedModel(0),
        gravityScale: 100,
        loads: [{ partId: 'cant', fx: 0, fy: 0, fz: -5.0, distribution: 'top_surface' }]
    })
    const r90 = runFemSimulation({
        parts: buildRotatedModel(Math.PI / 2),
        gravityScale: 100,
        loads: [{ partId: 'cant', fx: 0, fy: 0, fz: -5.0, distribution: 'top_surface' }]
    })
    const r37 = runFemSimulation({
        parts: buildRotatedModel((37 * Math.PI) / 180),
        gravityScale: 100,
        loads: [{ partId: 'cant', fx: 0, fy: 0, fz: -5.0, distribution: 'top_surface' }]
    })

    for (const r of [r0, r90, r37]) {
        assert.equal(r.summary.converged, true)
        assert.equal(r.summary.studConnectionCount, 4)
        assert.ok(Math.abs(r.summary.maxDisplacementMm - r0.summary.maxDisplacementMm) / r0.summary.maxDisplacementMm < 1e-4)
        assert.ok(Math.abs(r.summary.maxVonMisesMpa - r0.summary.maxVonMisesMpa) / r0.summary.maxVonMisesMpa < 1e-4)
        assert.ok(Math.abs(r.summary.maxStudForceN - r0.summary.maxStudForceN) / r0.summary.maxStudForceN < 1e-4)
    }

    // Mirrored orientation (det < 0) remains well-posed
    const mirroredRes = runFemSimulation({
        parts: [{
            id: 'mirror',
            name: '3003.dat',
            position: { x: 0, y: -24, z: 0 },
            orientation: [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
        }],
        gravityScale: 50
    })
    assert.equal(mirroredRes.summary.converged, true)
    assert.ok(mirroredRes.summary.maxDisplacementZMinMm < 0)
})

test('Progress events, cancellation hooks, stiffness cache, and transferable buffers work cleanly', () => {
    const parts: FemPartInput[] = [
        { id: 'p1', name: '3001.dat', position: { x: 0, y: -24, z: 0 }, orientation: IDENTITY_ORIENTATION },
        { id: 'p2', name: '3001.dat', position: { x: 20, y: -48, z: 0 }, orientation: IDENTITY_ORIENTATION }
    ]

    const phases: string[] = []
    let lastPct = -1
    const fullRes = runFemSimulation(
        { parts, gravityScale: 10 },
        {
            onProgress: evt => {
                phases.push(evt.phase)
                assert.ok(evt.progressPct >= lastPct, `Non-monotonic progress ${evt.progressPct} < ${lastPct}`)
                lastPct = evt.progressPct
            }
        }
    )

    assert.equal(fullRes.status, 'completed')
    assert.equal(fullRes.cancelled, false)
    assert.equal(lastPct, 100)
    assert.ok(phases.indexOf('meshing') >= 0)
    assert.ok(phases.indexOf('assembling') >= 0)
    assert.ok(phases.indexOf('solving') >= 0)
    assert.ok(phases.indexOf('postprocessing') >= 0)
    assert.ok(phases.indexOf('done') >= 0)

    const transferables = getTransferableBuffers(fullRes)
    assert.equal(transferables.length, 9)
    for (const buf of transferables) {
        assert.ok(buf instanceof ArrayBuffer)
        assert.ok(buf.byteLength > 0)
    }

    // Surface quads match triangle pairs and preserve brick subdivision count (2x2x1 per stud segment)
    const singleRes = runFemSimulation({
        parts: [{ id: 's1', name: '3001.dat', position: { x: 0, y: -24, z: 0 }, orientation: IDENTITY_ORIENTATION }],
        gravityScale: 0
    })
    assert.equal(singleRes.surface.quads.length, 136 * 4)
    assert.equal(fullRes.surface.quads.length % 4, 0)
    assert.equal(fullRes.surface.indices.length, (fullRes.surface.quads.length / 4) * 6)
    const surfVertexCount = fullRes.surface.positions.length / 3
    for (let q = 0, t = 0; q < fullRes.surface.quads.length; q += 4, t += 6) {
        const v0 = fullRes.surface.quads[q]
        const v1 = fullRes.surface.quads[q + 1]
        const v2 = fullRes.surface.quads[q + 2]
        const v3 = fullRes.surface.quads[q + 3]
        assert.ok(v0 !== undefined && v1 !== undefined && v2 !== undefined && v3 !== undefined)
        assert.ok(v0 < surfVertexCount && v1 < surfVertexCount && v2 < surfVertexCount && v3 < surfVertexCount)
        assert.equal(new Set([v0, v1, v2, v3]).size, 4)
        assert.equal(fullRes.surface.indices[t], v0)
        assert.equal(fullRes.surface.indices[t + 1], v1)
        assert.equal(fullRes.surface.indices[t + 2], v2)
        assert.equal(fullRes.surface.indices[t + 3], v0)
        assert.equal(fullRes.surface.indices[t + 4], v2)
        assert.equal(fullRes.surface.indices[t + 5], v3)
        assert.equal(fullRes.surface.vertexPartIndices[v0], fullRes.surface.vertexPartIndices[v1])
        assert.equal(fullRes.surface.vertexPartIndices[v0], fullRes.surface.vertexPartIndices[v2])
        assert.equal(fullRes.surface.vertexPartIndices[v0], fullRes.surface.vertexPartIndices[v3])
    }

    // Verify stiffness cache effectiveness on repeated cuboid elements
    const mesh = buildGlobalFemMesh({ parts })
    const assembled = assembleBlockCsrSystem(mesh)
    assert.ok(assembled)
    assert.ok(assembled.cache instanceof Hexa8StiffnessCache)
    assert.ok(assembled.cache.hits > assembled.cache.misses)
    assert.ok(assembled.cache.size <= 4)

    // Immediate cancellation
    const cancelledStart = runFemSimulation({ parts }, { shouldCancel: () => true })
    assert.equal(cancelledStart.status, 'cancelled')
    assert.equal(cancelledStart.cancelled, true)

    // Mid-solve cancellation
    let cancelNow = false
    const cancelledMid = runFemSimulation(
        { parts, gravityScale: 10 },
        {
            onProgress: evt => {
                if (evt.phase === 'solving') {
                    cancelNow = true
                }
            },
            shouldCancel: () => cancelNow
        }
    )
    assert.equal(cancelledMid.status, 'cancelled')
    assert.equal(cancelledMid.cancelled, true)
})
