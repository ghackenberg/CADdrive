import { buildIsotropicElasticity, computeHexa8CornerStresses, computeHexa8InternalForce, computeVonMisesStress } from './hexa8'
import {
    ABS_POISSON_RATIO,
    ABS_YOUNGS_MODULUS_MPA,
    DEFAULT_MAX_DISPLACEMENT_MM,
    DEFAULT_MAX_NUB_FORCE_N,
    DEFAULT_MAX_VON_MISES_MPA,
    DEFAULT_STRESS_REFERENCE_MPA,
    FemGlobalMesh,
    FemSimulationInput,
    FemSimulationResult,
    PartSimulationSummary,
    SolvePcgResult,
    StudForceResult
} from './types'

export function postprocessSimulation(
    input: FemSimulationInput,
    mesh: FemGlobalMesh,
    elementStiffnesses: Float64Array[],
    solveResult: SolvePcgResult
): FemSimulationResult {
    const youngsModulusMpa = input.material?.youngsModulusMpa ?? ABS_YOUNGS_MODULUS_MPA
    const poissonRatio = input.material?.poissonRatio ?? ABS_POISSON_RATIO
    const maxNubForceN = input.maxNubForceN ?? DEFAULT_MAX_NUB_FORCE_N
    const maxDisplacementMm = input.maxDisplacementMm ?? DEFAULT_MAX_DISPLACEMENT_MM
    const maxVonMisesMpa = input.maxVonMisesMpa ?? DEFAULT_MAX_VON_MISES_MPA
    const stressRefMpa = input.stressReferenceMpa ?? DEFAULT_STRESS_REFERENCE_MPA
    const lame = buildIsotropicElasticity(youngsModulusMpa, poissonRatio)

    const totalNodes = mesh.totalNodes
    const displacements = new Float64Array(totalNodes * 3)
    const vonMisesNodeMpa = new Float64Array(totalNodes)
    const nodalReactions = new Float64Array(totalNodes * 3)

    let maxDispMag = 0
    let maxDispZMin = Infinity
    let maxDispZMax = -Infinity

    const partMaxDisp = new Float64Array(mesh.parts.length)
    const partMaxVonMises = new Float64Array(mesh.parts.length)

    for (let p = 0; p < mesh.parts.length; p++) {
        const part = mesh.parts[p]
        if (!part) {
            continue
        }
        let pMaxDisp = 0
        for (let ln = 0; ln < part.numNodes; ln++) {
            const g = part.nodeOffset + ln
            const cid = mesh.nodeToCondensed[g]
            const ux = solveResult.uCondensed[cid * 3]
            const uy = solveResult.uCondensed[cid * 3 + 1]
            const uz = solveResult.uCondensed[cid * 3 + 2]

            displacements[g * 3] = ux
            displacements[g * 3 + 1] = uy
            displacements[g * 3 + 2] = uz

            const mag = Math.sqrt(ux * ux + uy * uy + uz * uz)
            if (mag > maxDispMag) {
                maxDispMag = mag
            }
            if (mag > pMaxDisp) {
                pMaxDisp = mag
            }
            if (uz < maxDispZMin) {
                maxDispZMin = uz
            }
            if (uz > maxDispZMax) {
                maxDispZMax = uz
            }
        }
        partMaxDisp[p] = pMaxDisp
    }

    if (!Number.isFinite(maxDispZMin)) {
        maxDispZMin = 0
    }
    if (!Number.isFinite(maxDispZMax)) {
        maxDispZMax = 0
    }

    const coords24 = new Float64Array(24)
    const u24 = new Float64Array(24)
    const fInt24 = new Float64Array(24)
    const stress48 = new Float64Array(48)

    for (let p = 0; p < mesh.parts.length; p++) {
        const part = mesh.parts[p]
        if (!part) {
            continue
        }
        const stressSum = new Float64Array(part.numNodes * 6)
        const elemCount = new Uint16Array(part.numNodes)

        for (let e = 0; e < part.numElements; e++) {
            const eOff = e * 8
            for (let a = 0; a < 8; a++) {
                const ln = part.elementNodeIds[eOff + a]
                const g = part.nodeOffset + ln
                coords24[a * 3] = part.nodesFem[ln * 3]
                coords24[a * 3 + 1] = part.nodesFem[ln * 3 + 1]
                coords24[a * 3 + 2] = part.nodesFem[ln * 3 + 2]
                u24[a * 3] = displacements[g * 3]
                u24[a * 3 + 1] = displacements[g * 3 + 1]
                u24[a * 3 + 2] = displacements[g * 3 + 2]
            }

            const ke = elementStiffnesses[part.elementOffset + e]
            if (ke) {
                computeHexa8InternalForce(ke, u24, fInt24)
                for (let a = 0; a < 8; a++) {
                    const g = part.nodeOffset + part.elementNodeIds[eOff + a]
                    nodalReactions[g * 3] += fInt24[a * 3]
                    nodalReactions[g * 3 + 1] += fInt24[a * 3 + 1]
                    nodalReactions[g * 3 + 2] += fInt24[a * 3 + 2]
                }
            }

            computeHexa8CornerStresses(coords24, lame, u24, stress48)
            for (let a = 0; a < 8; a++) {
                const ln = part.elementNodeIds[eOff + a]
                const sOff = a * 6
                const outOff = ln * 6
                stressSum[outOff] += stress48[sOff]
                stressSum[outOff + 1] += stress48[sOff + 1]
                stressSum[outOff + 2] += stress48[sOff + 2]
                stressSum[outOff + 3] += stress48[sOff + 3]
                stressSum[outOff + 4] += stress48[sOff + 4]
                stressSum[outOff + 5] += stress48[sOff + 5]
                elemCount[ln]++
            }
        }

        const partApplied = mesh.partAppliedForces[p]
        let pMaxVm = 0
        for (let ln = 0; ln < part.numNodes; ln++) {
            const g = part.nodeOffset + ln
            if (partApplied) {
                nodalReactions[g * 3] -= partApplied[ln * 3]
                nodalReactions[g * 3 + 1] -= partApplied[ln * 3 + 1]
                nodalReactions[g * 3 + 2] -= partApplied[ln * 3 + 2]
            }
            const cnt = elemCount[ln]
            if (cnt > 0) {
                const inv = 1 / cnt
                const off = ln * 6
                const vm = computeVonMisesStress(
                    stressSum[off] * inv,
                    stressSum[off + 1] * inv,
                    stressSum[off + 2] * inv,
                    stressSum[off + 3] * inv,
                    stressSum[off + 4] * inv,
                    stressSum[off + 5] * inv
                )
                vonMisesNodeMpa[g] = vm
                if (vm > pMaxVm) {
                    pMaxVm = vm
                }
            }
        }
        partMaxVonMises[p] = pMaxVm
    }

    // Stud reaction forces & markers
    const studForces: StudForceResult[] = []
    const studMarkers = new Float32Array(mesh.studConnections.length * 6)
    const nodeStudRatio = new Float64Array(totalNodes)
    const partMaxStudForce = new Float64Array(mesh.parts.length)
    const partHasOverloadedStud = new Uint8Array(mesh.parts.length)

    let maxStudForceN = 0
    let maxStudForceZMinN = Infinity
    let maxStudForceZMaxN = -Infinity
    let overloadedStudCount = 0

    for (let i = 0; i < mesh.studConnections.length; i++) {
        const conn = mesh.studConnections[i]
        if (!conn) {
            continue
        }
        const b = conn.upperGlobalNodeId
        const t = conn.lowerGlobalNodeId
        const fxN = nodalReactions[b * 3]
        const fyN = nodalReactions[b * 3 + 1]
        const fzN = nodalReactions[b * 3 + 2]
        const magnitudeN = Math.sqrt(fxN * fxN + fyN * fyN + fzN * fzN)
        const ratio = maxNubForceN > 0 ? magnitudeN / maxNubForceN : 0
        const overloaded = magnitudeN > maxNubForceN || Math.abs(fzN) > maxNubForceN

        if (magnitudeN > maxStudForceN) {
            maxStudForceN = magnitudeN
        }
        if (fzN < maxStudForceZMinN) {
            maxStudForceZMinN = fzN
        }
        if (fzN > maxStudForceZMaxN) {
            maxStudForceZMaxN = fzN
        }
        if (overloaded) {
            overloadedStudCount++
            partHasOverloadedStud[conn.lowerPartIndex] = 1
            partHasOverloadedStud[conn.upperPartIndex] = 1
        }
        if (magnitudeN > partMaxStudForce[conn.lowerPartIndex]) {
            partMaxStudForce[conn.lowerPartIndex] = magnitudeN
        }
        if (magnitudeN > partMaxStudForce[conn.upperPartIndex]) {
            partMaxStudForce[conn.upperPartIndex] = magnitudeN
        }

        if (ratio > nodeStudRatio[b]) {
            nodeStudRatio[b] = ratio
        }
        if (ratio > nodeStudRatio[t]) {
            nodeStudRatio[t] = ratio
        }

        studForces.push({
            connectionIndex: conn.index,
            lowerPartId: conn.lowerPartId,
            upperPartId: conn.upperPartId,
            x: conn.x,
            y: conn.y,
            z: conn.z,
            fxN,
            fyN,
            fzN,
            magnitudeN,
            ratio,
            overloaded
        })

        const mOff = i * 6
        studMarkers[mOff] = conn.x
        studMarkers[mOff + 1] = conn.y
        studMarkers[mOff + 2] = conn.z
        studMarkers[mOff + 3] = magnitudeN
        studMarkers[mOff + 4] = fzN
        studMarkers[mOff + 5] = ratio
    }

    if (!Number.isFinite(maxStudForceZMinN)) {
        maxStudForceZMinN = 0
    }
    if (!Number.isFinite(maxStudForceZMaxN)) {
        maxStudForceZMaxN = 0
    }

    // Equilibrium check over all constrained DOFs
    const totalSupportReactionN: [number, number, number] = [0, 0, 0]
    for (let g = 0; g < totalNodes; g++) {
        const cid = mesh.nodeToCondensed[g]
        const dOff = cid * 3
        if (mesh.fixedCondensedDofs[dOff] === 1) {
            totalSupportReactionN[0] += nodalReactions[g * 3]
        }
        if (mesh.fixedCondensedDofs[dOff + 1] === 1) {
            totalSupportReactionN[1] += nodalReactions[g * 3 + 1]
        }
        if (mesh.fixedCondensedDofs[dOff + 2] === 1) {
            totalSupportReactionN[2] += nodalReactions[g * 3 + 2]
        }
    }

    const eqX = totalSupportReactionN[0] + mesh.totalAppliedForceN[0]
    const eqY = totalSupportReactionN[1] + mesh.totalAppliedForceN[1]
    const eqZ = totalSupportReactionN[2] + mesh.totalAppliedForceN[2]
    const equilibriumErrorN = Math.sqrt(eqX * eqX + eqY * eqY + eqZ * eqZ)

    // Summarize parts
    const disconnectedSet = new Set<string>(mesh.disconnectedPartIds)
    const fixedPartSet = new Set<string>(input.fixedPartIds ?? [])
    const partSummaries: PartSimulationSummary[] = []
    const overloadedPartIds: string[] = []
    const effectiveFixedPartIds: string[] = []
    let maxVonMisesAllMpa = 0

    for (let p = 0; p < mesh.parts.length; p++) {
        const part = mesh.parts[p]
        if (!part) {
            continue
        }
        const pDisp = partMaxDisp[p]
        const pVm = partMaxVonMises[p]
        const pStud = partMaxStudForce[p]
        if (pVm > maxVonMisesAllMpa) {
            maxVonMisesAllMpa = pVm
        }
        const isDisconnected = disconnectedSet.has(part.partId)
        let isFixed = fixedPartSet.has(part.partId)
        if (!isFixed) {
            for (let ln = 0; ln < part.numNodes; ln++) {
                if (mesh.fixedGlobalNodes[part.nodeOffset + ln] === 1) {
                    isFixed = true
                    break
                }
            }
        }
        if (isFixed) {
            effectiveFixedPartIds.push(part.partId)
        }

        const reasons: PartSimulationSummary['overloadedReasons'] = []
        if (partHasOverloadedStud[p] === 1 || pStud > maxNubForceN) {
            reasons.push('stud_force')
        }
        if (pDisp > maxDisplacementMm) {
            reasons.push('displacement')
        }
        if (pVm > maxVonMisesMpa) {
            reasons.push('stress')
        }
        if (isDisconnected) {
            reasons.push('disconnected')
        }

        const overloaded = reasons.length > 0
        if (overloaded) {
            overloadedPartIds.push(part.partId)
        }

        partSummaries.push({
            partId: part.partId,
            datName: part.spec.datName,
            dimx: part.spec.dimx,
            dimy: part.spec.dimy,
            dimz: part.spec.dimz,
            maxDisplacementMm: pDisp,
            maxVonMisesMpa: pVm,
            maxStudForceN: pStud,
            overloaded,
            overloadedReasons: reasons,
            disconnected: isDisconnected,
            fixed: isFixed
        })
    }

    // Build compact surface vertex & triangle buffers (per-part surface vertices)
    const partLocalToSurface: Int32Array[] = []
    let totalSurfaceVertices = 0
    let totalSurfaceQuads = 0

    for (let p = 0; p < mesh.parts.length; p++) {
        const part = mesh.parts[p]
        if (!part) {
            continue
        }
        const map = new Int32Array(part.numNodes)
        map.fill(-1)
        const quads = part.surfaceQuads
        totalSurfaceQuads += quads.length / 4

        for (let i = 0; i < quads.length; i++) {
            const ln = quads[i]
            if (map[ln] === -1) {
                map[ln] = totalSurfaceVertices++
            }
        }
        partLocalToSurface.push(map)
    }

    const positions = new Float32Array(totalSurfaceVertices * 3)
    const surfDisplacements = new Float32Array(totalSurfaceVertices * 3)
    const stressValues = new Float32Array(totalSurfaceVertices)
    const surfVonMisesMpa = new Float32Array(totalSurfaceVertices)
    const vertexPartIndices = new Uint32Array(totalSurfaceVertices)
    const vertexGlobalNodeIds = new Uint32Array(totalSurfaceVertices)
    const indices = new Uint32Array(totalSurfaceQuads * 6)
    const surfaceQuads = new Uint32Array(totalSurfaceQuads * 4)

    let idxCursor = 0
    let quadCursor = 0
    for (let p = 0; p < mesh.parts.length; p++) {
        const part = mesh.parts[p]
        const map = partLocalToSurface[p]
        if (!part || !map) {
            continue
        }
        for (let ln = 0; ln < part.numNodes; ln++) {
            const sv = map[ln]
            if (sv < 0) {
                continue
            }
            const g = part.nodeOffset + ln
            positions[sv * 3] = part.nodesFem[ln * 3]
            positions[sv * 3 + 1] = part.nodesFem[ln * 3 + 1]
            positions[sv * 3 + 2] = part.nodesFem[ln * 3 + 2]

            const ux = displacements[g * 3]
            const uy = displacements[g * 3 + 1]
            const uz = displacements[g * 3 + 2]
            surfDisplacements[sv * 3] = ux
            surfDisplacements[sv * 3 + 1] = uy
            surfDisplacements[sv * 3 + 2] = uz

            const vm = vonMisesNodeMpa[g]
            surfVonMisesMpa[sv] = vm

            const vmRatio = stressRefMpa > 0 ? vm / stressRefMpa : 0
            const dispMag = Math.sqrt(ux * ux + uy * uy + uz * uz)
            const dispRatio = maxDisplacementMm > 0 ? (dispMag / maxDisplacementMm) * 0.75 : 0
            const studRatio = nodeStudRatio[g]
            stressValues[sv] = Math.min(2.0, Math.max(vmRatio, dispRatio, studRatio))

            vertexPartIndices[sv] = p
            vertexGlobalNodeIds[sv] = g
        }

        const quads = part.surfaceQuads
        for (let q = 0; q < quads.length; q += 4) {
            const v0 = map[quads[q]]
            const v1 = map[quads[q + 1]]
            const v2 = map[quads[q + 2]]
            const v3 = map[quads[q + 3]]

            surfaceQuads[quadCursor++] = v0
            surfaceQuads[quadCursor++] = v1
            surfaceQuads[quadCursor++] = v2
            surfaceQuads[quadCursor++] = v3

            indices[idxCursor++] = v0
            indices[idxCursor++] = v1
            indices[idxCursor++] = v2
            indices[idxCursor++] = v0
            indices[idxCursor++] = v2
            indices[idxCursor++] = v3
        }
    }

    return {
        status: 'completed',
        cancelled: false,
        summary: {
            partCount: mesh.parts.length,
            nodeCount: mesh.totalNodes,
            condensedNodeCount: mesh.numCondensedNodes,
            elementCount: mesh.totalElements,
            dofCount: mesh.numCondensedNodes * 3,
            studConnectionCount: mesh.studConnections.length,
            overloadedStudCount,
            overloadedPartCount: overloadedPartIds.length,
            overloadedPartIds,
            disconnectedPartIds: mesh.disconnectedPartIds,
            fixedPartIds: effectiveFixedPartIds,
            maxDisplacementMm: maxDispMag,
            maxDisplacementZMinMm: maxDispZMin,
            maxDisplacementZMaxMm: maxDispZMax,
            maxVonMisesMpa: maxVonMisesAllMpa,
            maxStudForceN,
            maxStudForceZMinN,
            maxStudForceZMaxN,
            overloaded: overloadedPartIds.length > 0 || overloadedStudCount > 0,
            converged: solveResult.converged,
            iterations: solveResult.iterations,
            residualRatio: solveResult.residualRatio,
            totalAppliedForceN: mesh.totalAppliedForceN,
            totalSupportReactionN,
            equilibriumErrorN,
            partSummaries
        },
        surface: {
            coordinateSpace: 'fem-mm',
            positions,
            displacements: surfDisplacements,
            stressValues,
            vonMisesMpa: surfVonMisesMpa,
            indices,
            quads: surfaceQuads,
            studMarkers,
            vertexPartIndices,
            vertexGlobalNodeIds
        },
        fields: {
            displacements,
            vonMisesNodeMpa,
            nodalReactions,
            studForces
        }
    }
}
