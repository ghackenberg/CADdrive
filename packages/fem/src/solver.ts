import { Hexa8StiffnessCache } from './hexa8'
import {
    ABS_POISSON_RATIO,
    ABS_YOUNGS_MODULUS_MPA,
    BlockCsrMatrix,
    FemGlobalMesh,
    FemSimulationHooks,
    SolvePcgResult
} from './types'

export interface AssembledSystem {
    matrix: BlockCsrMatrix
    elementStiffnesses: Float64Array[]
    cache: Hexa8StiffnessCache
}

function findBlockIndex(colIdx: Int32Array, start: number, end: number, targetCol: number): number {
    let lo = start
    let hi = end - 1
    while (lo <= hi) {
        const mid = (lo + hi) >> 1
        const col = colIdx[mid]
        if (col === targetCol) {
            return mid
        }
        if (col < targetCol) {
            lo = mid + 1
        } else {
            hi = mid - 1
        }
    }
    return -1
}

export function assembleBlockCsrSystem(
    mesh: FemGlobalMesh,
    youngsModulusMpa = ABS_YOUNGS_MODULUS_MPA,
    poissonRatio = ABS_POISSON_RATIO,
    hooks?: FemSimulationHooks
): AssembledSystem | null {
    const numNodes = mesh.numCondensedNodes
    const adj: number[][] = new Array(numNodes)
    for (let i = 0; i < numNodes; i++) {
        adj[i] = []
    }

    const uniqueNodes = new Int32Array(8)
    for (let p = 0; p < mesh.parts.length; p++) {
        const part = mesh.parts[p]
        if (!part) {
            continue
        }
        for (let e = 0; e < part.numElements; e++) {
            const eOff = e * 8
            let uLen = 0
            for (let a = 0; a < 8; a++) {
                const cid = mesh.nodeToCondensed[part.nodeOffset + part.elementNodeIds[eOff + a]]
                let seen = false
                for (let k = 0; k < uLen; k++) {
                    if (uniqueNodes[k] === cid) {
                        seen = true
                        break
                    }
                }
                if (!seen) {
                    uniqueNodes[uLen++] = cid
                }
            }
            for (let a = 0; a < uLen; a++) {
                const rowList = adj[uniqueNodes[a]]
                if (!rowList) {
                    continue
                }
                for (let b = 0; b < uLen; b++) {
                    rowList.push(uniqueNodes[b])
                }
            }
        }
    }

    const rowPtr = new Int32Array(numNodes + 1)
    let nnzBlocks = 0
    for (let i = 0; i < numNodes; i++) {
        const row = adj[i]
        rowPtr[i] = nnzBlocks
        if (!row || row.length === 0) {
            continue
        }
        row.sort((a, b) => a - b)
        let write = 1
        for (let idx = 1; idx < row.length; idx++) {
            if (row[idx] !== row[write - 1]) {
                row[write++] = row[idx] ?? 0
            }
        }
        row.length = write
        nnzBlocks += write
    }
    rowPtr[numNodes] = nnzBlocks

    const colIdx = new Int32Array(nnzBlocks)
    const diagBlockIdx = new Int32Array(numNodes)
    diagBlockIdx.fill(-1)

    let cursor = 0
    for (let i = 0; i < numNodes; i++) {
        const row = adj[i]
        if (!row) {
            continue
        }
        for (let idx = 0; idx < row.length; idx++) {
            const col = row[idx] ?? 0
            if (col === i) {
                diagBlockIdx[i] = cursor
            }
            colIdx[cursor++] = col
        }
        adj[i] = []
    }

    const values = new Float64Array(nnzBlocks * 9)
    const cache = new Hexa8StiffnessCache()
    const elementStiffnesses: Float64Array[] = new Array(mesh.totalElements)
    const coords24 = new Float64Array(24)
    const elemCondensed = new Int32Array(8)
    const fixed = mesh.fixedCondensedDofs

    let processedElements = 0
    const reportEvery = Math.max(200, Math.floor(mesh.totalElements / 10))

    for (let p = 0; p < mesh.parts.length; p++) {
        const part = mesh.parts[p]
        if (!part) {
            continue
        }
        for (let e = 0; e < part.numElements; e++) {
            if (hooks?.shouldCancel && (processedElements % 256 === 0) && hooks.shouldCancel()) {
                return null
            }

            const eOff = e * 8
            for (let a = 0; a < 8; a++) {
                const ln = part.elementNodeIds[eOff + a]
                coords24[a * 3] = part.nodesFem[ln * 3]
                coords24[a * 3 + 1] = part.nodesFem[ln * 3 + 1]
                coords24[a * 3 + 2] = part.nodesFem[ln * 3 + 2]
                elemCondensed[a] = mesh.nodeToCondensed[part.nodeOffset + ln]
            }

            const sOff = e * 3
            const ke = cache.getOrCompute(
                coords24,
                youngsModulusMpa,
                poissonRatio,
                part.spec.femRotation,
                part.elementLocalSizes[sOff],
                part.elementLocalSizes[sOff + 1],
                part.elementLocalSizes[sOff + 2]
            )
            elementStiffnesses[part.elementOffset + e] = ke

            for (let a = 0; a < 8; a++) {
                const ci = elemCondensed[a]
                const rowStart = rowPtr[ci]
                const rowEnd = rowPtr[ci + 1]
                const ciDofBase = ci * 3
                const rowFx0 = fixed[ciDofBase] === 1
                const rowFx1 = fixed[ciDofBase + 1] === 1
                const rowFx2 = fixed[ciDofBase + 2] === 1
                if (rowFx0 && rowFx1 && rowFx2) {
                    continue
                }

                const keRow0 = (a * 3) * 24
                const keRow1 = keRow0 + 24
                const keRow2 = keRow1 + 24

                for (let b = 0; b < 8; b++) {
                    const cj = elemCondensed[b]
                    const cjDofBase = cj * 3
                    const colFx0 = fixed[cjDofBase] === 1
                    const colFx1 = fixed[cjDofBase + 1] === 1
                    const colFx2 = fixed[cjDofBase + 2] === 1
                    if (colFx0 && colFx1 && colFx2) {
                        continue
                    }

                    const blk = findBlockIndex(colIdx, rowStart, rowEnd, cj)
                    if (blk < 0) {
                        continue
                    }
                    const vOff = blk * 9
                    const keColBase = b * 3

                    if (!rowFx0) {
                        if (!colFx0) {
                            values[vOff] += ke[keRow0 + keColBase]
                        }
                        if (!colFx1) {
                            values[vOff + 1] += ke[keRow0 + keColBase + 1]
                        }
                        if (!colFx2) {
                            values[vOff + 2] += ke[keRow0 + keColBase + 2]
                        }
                    }
                    if (!rowFx1) {
                        if (!colFx0) {
                            values[vOff + 3] += ke[keRow1 + keColBase]
                        }
                        if (!colFx1) {
                            values[vOff + 4] += ke[keRow1 + keColBase + 1]
                        }
                        if (!colFx2) {
                            values[vOff + 5] += ke[keRow1 + keColBase + 2]
                        }
                    }
                    if (!rowFx2) {
                        if (!colFx0) {
                            values[vOff + 6] += ke[keRow2 + keColBase]
                        }
                        if (!colFx1) {
                            values[vOff + 7] += ke[keRow2 + keColBase + 1]
                        }
                        if (!colFx2) {
                            values[vOff + 8] += ke[keRow2 + keColBase + 2]
                        }
                    }
                }
            }

            processedElements++
            if (hooks?.onProgress && processedElements % reportEvery === 0) {
                const frac = processedElements / Math.max(1, mesh.totalElements)
                hooks.onProgress({
                    phase: 'assembling',
                    progressPct: Math.round(15 + frac * 15),
                    message: `Assembling stiffness matrix (${processedElements}/${mesh.totalElements})`
                })
            }
        }
    }

    // Set unit diagonal on Dirichlet constrained DOFs
    for (let cid = 0; cid < numNodes; cid++) {
        const dBlk = diagBlockIdx[cid]
        if (dBlk < 0) {
            continue
        }
        const vOff = dBlk * 9
        const dofBase = cid * 3
        if (fixed[dofBase] === 1) {
            values[vOff] = 1.0
        }
        if (fixed[dofBase + 1] === 1) {
            values[vOff + 4] = 1.0
        }
        if (fixed[dofBase + 2] === 1) {
            values[vOff + 8] = 1.0
        }
    }

    return {
        matrix: {
            numNodes,
            nnzBlocks,
            rowPtr,
            colIdx,
            values,
            diagBlockIdx
        },
        elementStiffnesses,
        cache
    }
}

function buildBlockJacobiPreconditioner(matrix: BlockCsrMatrix): Float64Array {
    const invDiag = new Float64Array(matrix.numNodes * 9)
    const vals = matrix.values

    for (let i = 0; i < matrix.numNodes; i++) {
        const dBlk = matrix.diagBlockIdx[i]
        const outOff = i * 9
        if (dBlk < 0) {
            invDiag[outOff] = 1
            invDiag[outOff + 4] = 1
            invDiag[outOff + 8] = 1
            continue
        }
        const inOff = dBlk * 9
        const a00 = vals[inOff]
        const a01 = vals[inOff + 1]
        const a02 = vals[inOff + 2]
        const a10 = vals[inOff + 3]
        const a11 = vals[inOff + 4]
        const a12 = vals[inOff + 5]
        const a20 = vals[inOff + 6]
        const a21 = vals[inOff + 7]
        const a22 = vals[inOff + 8]

        const c00 = a11 * a22 - a12 * a21
        const c01 = a12 * a20 - a10 * a22
        const c02 = a10 * a21 - a11 * a20
        const c10 = a02 * a21 - a01 * a22
        const c11 = a00 * a22 - a02 * a20
        const c12 = a01 * a20 - a00 * a21
        const c20 = a01 * a12 - a02 * a11
        const c21 = a02 * a10 - a00 * a12
        const c22 = a00 * a11 - a01 * a10

        const det = a00 * c00 + a01 * c01 + a02 * c02
        const scale = Math.abs(a00 * a11 * a22) + 1e-30
        if (Math.abs(det) > 1e-18 * scale) {
            const invDet = 1 / det
            invDiag[outOff] = c00 * invDet
            invDiag[outOff + 1] = c10 * invDet
            invDiag[outOff + 2] = c20 * invDet
            invDiag[outOff + 3] = c01 * invDet
            invDiag[outOff + 4] = c11 * invDet
            invDiag[outOff + 5] = c21 * invDet
            invDiag[outOff + 6] = c02 * invDet
            invDiag[outOff + 7] = c12 * invDet
            invDiag[outOff + 8] = c22 * invDet
        } else {
            invDiag[outOff] = Math.abs(a00) > 1e-18 ? 1 / a00 : 1
            invDiag[outOff + 4] = Math.abs(a11) > 1e-18 ? 1 / a11 : 1
            invDiag[outOff + 8] = Math.abs(a22) > 1e-18 ? 1 / a22 : 1
        }
    }

    return invDiag
}

function applyBlockJacobi(invDiag: Float64Array, numNodes: number, r: Float64Array, z: Float64Array): void {
    for (let i = 0; i < numNodes; i++) {
        const mOff = i * 9
        const dOff = i * 3
        const r0 = r[dOff]
        const r1 = r[dOff + 1]
        const r2 = r[dOff + 2]

        z[dOff] = invDiag[mOff] * r0 + invDiag[mOff + 1] * r1 + invDiag[mOff + 2] * r2
        z[dOff + 1] = invDiag[mOff + 3] * r0 + invDiag[mOff + 4] * r1 + invDiag[mOff + 5] * r2
        z[dOff + 2] = invDiag[mOff + 6] * r0 + invDiag[mOff + 7] * r1 + invDiag[mOff + 8] * r2
    }
}

export function multiplyBlockCsr(matrix: BlockCsrMatrix, x: Float64Array, y: Float64Array): void {
    const numNodes = matrix.numNodes
    const rowPtr = matrix.rowPtr
    const colIdx = matrix.colIdx
    const vals = matrix.values

    for (let i = 0; i < numNodes; i++) {
        const start = rowPtr[i]
        const end = rowPtr[i + 1]
        let s0 = 0
        let s1 = 0
        let s2 = 0

        for (let b = start; b < end; b++) {
            const jOff = colIdx[b] * 3
            const x0 = x[jOff]
            const x1 = x[jOff + 1]
            const x2 = x[jOff + 2]
            const vOff = b * 9

            s0 += vals[vOff] * x0 + vals[vOff + 1] * x1 + vals[vOff + 2] * x2
            s1 += vals[vOff + 3] * x0 + vals[vOff + 4] * x1 + vals[vOff + 5] * x2
            s2 += vals[vOff + 6] * x0 + vals[vOff + 7] * x1 + vals[vOff + 8] * x2
        }

        const iOff = i * 3
        y[iOff] = s0
        y[iOff + 1] = s1
        y[iOff + 2] = s2
    }
}

function dot(a: Float64Array, b: Float64Array): number {
    let sum = 0
    for (let i = 0; i < a.length; i++) {
        sum += a[i] * b[i]
    }
    return sum
}

export function solveBlockJacobiPcg(
    matrix: BlockCsrMatrix,
    rhs: Float64Array,
    options?: {
        tolerance?: number
        maxIterations?: number
        hooks?: FemSimulationHooks
    }
): SolvePcgResult {
    const numNodes = matrix.numNodes
    const nDofs = numNodes * 3
    const tolerance = options?.tolerance ?? 1e-8
    const maxIterations = options?.maxIterations ?? Math.max(4000, Math.min(25000, nDofs * 3))
    const hooks = options?.hooks

    const u = new Float64Array(nDofs)
    const r = rhs.slice()
    const rr0 = dot(r, r)
    if (rr0 === 0 || nDofs === 0) {
        return {
            uCondensed: u,
            converged: true,
            cancelled: false,
            iterations: 0,
            residualRatio: 0
        }
    }

    const invDiag = buildBlockJacobiPreconditioner(matrix)
    const z = new Float64Array(nDofs)
    const ap = new Float64Array(nDofs)
    applyBlockJacobi(invDiag, numNodes, r, z)

    const p = z.slice()
    let rzOld = dot(r, z)
    let rr = rr0
    let resRatio = 1.0
    let converged = false
    let iterations = 0

    for (let iter = 1; iter <= maxIterations; iter++) {
        iterations = iter

        if (hooks?.shouldCancel && (iter === 1 || iter % 25 === 0) && hooks.shouldCancel()) {
            return {
                uCondensed: u,
                converged: false,
                cancelled: true,
                iterations: iter - 1,
                residualRatio: resRatio
            }
        }

        multiplyBlockCsr(matrix, p, ap)
        const pAp = dot(p, ap)
        if (pAp <= 0 || !Number.isFinite(pAp)) {
            break
        }

        const alpha = rzOld / pAp
        for (let i = 0; i < nDofs; i++) {
            u[i] += alpha * p[i]
            r[i] -= alpha * ap[i]
        }

        rr = dot(r, r)
        resRatio = Math.sqrt(rr / rr0)

        if (hooks?.onProgress && iter % 25 === 0) {
            const logProg = Math.min(1, Math.max(0, -Math.log10(Math.max(resRatio, tolerance)) / -Math.log10(tolerance)))
            const pct = Math.min(90, Math.max(30, Math.round(30 + logProg * 60)))
            hooks.onProgress({
                phase: 'solving',
                progressPct: pct,
                message: `Solving PCG iteration ${iter} (residual ${resRatio.toExponential(2)})`,
                iteration: iter,
                maxIterations,
                residualRatio: resRatio
            })
        }

        if (resRatio <= tolerance || Math.sqrt(rr) <= 1e-12) {
            multiplyBlockCsr(matrix, u, ap)
            let trueRr = 0
            for (let i = 0; i < nDofs; i++) {
                const ri = rhs[i] - ap[i]
                r[i] = ri
                trueRr += ri * ri
            }
            const trueRatio = Math.sqrt(trueRr / rr0)
            resRatio = trueRatio
            if (trueRatio <= tolerance || Math.sqrt(trueRr) <= 1e-12) {
                converged = true
                break
            }
            applyBlockJacobi(invDiag, numNodes, r, z)
            p.set(z)
            rzOld = dot(r, z)
            continue
        }

        applyBlockJacobi(invDiag, numNodes, r, z)
        const rzNew = dot(r, z)
        if (rzNew <= 0 || !Number.isFinite(rzNew)) {
            break
        }
        const beta = rzNew / rzOld
        for (let i = 0; i < nDofs; i++) {
            p[i] = z[i] + beta * p[i]
        }
        rzOld = rzNew
    }

    return {
        uCondensed: u,
        converged,
        cancelled: false,
        iterations,
        residualRatio: resRatio
    }
}
