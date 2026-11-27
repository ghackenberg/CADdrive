import { Matrix3RowMajor } from './types'

const GAUSS_COORD = 1 / Math.sqrt(3)
const GAUSS_POINTS: ReadonlyArray<readonly [number, number, number]> = [
    [-GAUSS_COORD, -GAUSS_COORD, -GAUSS_COORD],
    [GAUSS_COORD, -GAUSS_COORD, -GAUSS_COORD],
    [GAUSS_COORD, GAUSS_COORD, -GAUSS_COORD],
    [-GAUSS_COORD, GAUSS_COORD, -GAUSS_COORD],
    [-GAUSS_COORD, -GAUSS_COORD, GAUSS_COORD],
    [GAUSS_COORD, -GAUSS_COORD, GAUSS_COORD],
    [GAUSS_COORD, GAUSS_COORD, GAUSS_COORD],
    [-GAUSS_COORD, GAUSS_COORD, GAUSS_COORD]
]

export const HEXA8_NODE_XI: readonly number[] = [-1, 1, 1, -1, -1, 1, 1, -1]
export const HEXA8_NODE_ETA: readonly number[] = [-1, -1, 1, 1, -1, -1, 1, 1]
export const HEXA8_NODE_ZETA: readonly number[] = [-1, -1, -1, -1, 1, 1, 1, 1]

export interface IsotropicLame {
    c11: number
    c12: number
    mu: number
}

export function buildIsotropicElasticity(youngsModulusMpa: number, poissonRatio: number): IsotropicLame {
    if (youngsModulusMpa <= 0) {
        throw new Error(`Invalid Young's modulus E=${youngsModulusMpa}`)
    }
    if (poissonRatio < 0 || poissonRatio >= 0.5) {
        throw new Error(`Invalid Poisson ratio nu=${poissonRatio}`)
    }
    const lambda = (youngsModulusMpa * poissonRatio) / ((1 + poissonRatio) * (1 - 2 * poissonRatio))
    const mu = youngsModulusMpa / (2 * (1 + poissonRatio))
    return {
        c11: lambda + 2 * mu,
        c12: lambda,
        mu
    }
}

function evaluateShapeFunctions(xi: number, eta: number, zeta: number, outN: Float64Array): void {
    for (let a = 0; a < 8; a++) {
        const sxi = HEXA8_NODE_XI[a] ?? 0
        const seta = HEXA8_NODE_ETA[a] ?? 0
        const szet = HEXA8_NODE_ZETA[a] ?? 0
        outN[a] = 0.125 * (1 + sxi * xi) * (1 + seta * eta) * (1 + szet * zeta)
    }
}

function evaluateShapeDerivativesNatural(
    xi: number,
    eta: number,
    zeta: number,
    outDxi: Float64Array,
    outDeta: Float64Array,
    outDzeta: Float64Array
): void {
    for (let a = 0; a < 8; a++) {
        const sxi = HEXA8_NODE_XI[a] ?? 0
        const seta = HEXA8_NODE_ETA[a] ?? 0
        const szet = HEXA8_NODE_ZETA[a] ?? 0
        outDxi[a] = 0.125 * sxi * (1 + seta * eta) * (1 + szet * zeta)
        outDeta[a] = 0.125 * seta * (1 + sxi * xi) * (1 + szet * zeta)
        outDzeta[a] = 0.125 * szet * (1 + sxi * xi) * (1 + seta * eta)
    }
}

function evaluateJacobianAndPhysicalGradients(
    coords24: Float64Array,
    xi: number,
    eta: number,
    zeta: number,
    dxi: Float64Array,
    deta: Float64Array,
    dzeta: Float64Array,
    outDx: Float64Array,
    outDy: Float64Array,
    outDz: Float64Array
): number {
    evaluateShapeDerivativesNatural(xi, eta, zeta, dxi, deta, dzeta)

    let j00 = 0
    let j01 = 0
    let j02 = 0
    let j10 = 0
    let j11 = 0
    let j12 = 0
    let j20 = 0
    let j21 = 0
    let j22 = 0

    for (let a = 0; a < 8; a++) {
        const x = coords24[a * 3]
        const y = coords24[a * 3 + 1]
        const z = coords24[a * 3 + 2]
        const gx = dxi[a]
        const gy = deta[a]
        const gz = dzeta[a]
        j00 += gx * x
        j01 += gx * y
        j02 += gx * z
        j10 += gy * x
        j11 += gy * y
        j12 += gy * z
        j20 += gz * x
        j21 += gz * y
        j22 += gz * z
    }

    const c00 = j11 * j22 - j12 * j21
    const c01 = j12 * j20 - j10 * j22
    const c02 = j10 * j21 - j11 * j20
    const c10 = j02 * j21 - j01 * j22
    const c11 = j00 * j22 - j02 * j20
    const c12 = j01 * j20 - j00 * j21
    const c20 = j01 * j12 - j02 * j11
    const c21 = j02 * j10 - j00 * j12
    const c22 = j00 * j11 - j01 * j10

    const detJ = j00 * c00 + j01 * c01 + j02 * c02
    const absDetJ = Math.abs(detJ)
    if (absDetJ <= 1e-18) {
        throw new Error(`Degenerate HEXA8 element Jacobian detJ=${detJ}`)
    }

    const invDet = 1 / detJ
    const inv00 = c00 * invDet
    const inv01 = c10 * invDet
    const inv02 = c20 * invDet
    const inv10 = c01 * invDet
    const inv11 = c11 * invDet
    const inv12 = c21 * invDet
    const inv20 = c02 * invDet
    const inv21 = c12 * invDet
    const inv22 = c22 * invDet

    for (let a = 0; a < 8; a++) {
        const gx = dxi[a]
        const gy = deta[a]
        const gz = dzeta[a]
        outDx[a] = inv00 * gx + inv01 * gy + inv02 * gz
        outDy[a] = inv10 * gx + inv11 * gy + inv12 * gz
        outDz[a] = inv20 * gx + inv21 * gy + inv22 * gz
    }

    return absDetJ
}

export function computeHexa8ElementStiffness(
    coords24: Float64Array,
    youngsModulusMpa: number,
    poissonRatio: number
): Float64Array {
    const lame = buildIsotropicElasticity(youngsModulusMpa, poissonRatio)
    const c11 = lame.c11
    const c12 = lame.c12
    const mu = lame.mu

    const ke = new Float64Array(24 * 24)
    const dxi = new Float64Array(8)
    const deta = new Float64Array(8)
    const dzeta = new Float64Array(8)
    const dx = new Float64Array(8)
    const dy = new Float64Array(8)
    const dz = new Float64Array(8)

    const bMat = new Float64Array(6 * 24)
    const dbMat = new Float64Array(6 * 24)

    for (let gp = 0; gp < GAUSS_POINTS.length; gp++) {
        const pt = GAUSS_POINTS[gp]
        if (!pt) {
            continue
        }
        const absDetJ = evaluateJacobianAndPhysicalGradients(
            coords24,
            pt[0],
            pt[1],
            pt[2],
            dxi,
            deta,
            dzeta,
            dx,
            dy,
            dz
        )

        bMat.fill(0)
        for (let a = 0; a < 8; a++) {
            const nx = dx[a]
            const ny = dy[a]
            const nz = dz[a]
            const c0 = a * 3
            const c1 = c0 + 1
            const c2 = c0 + 2

            // Row 0: eps_xx = dux/dx
            bMat[0 * 24 + c0] = nx
            // Row 1: eps_yy = duy/dy
            bMat[1 * 24 + c1] = ny
            // Row 2: eps_zz = duz/dz
            bMat[2 * 24 + c2] = nz
            // Row 3: gamma_xy = dux/dy + duy/dx
            bMat[3 * 24 + c0] = ny
            bMat[3 * 24 + c1] = nx
            // Row 4: gamma_yz = duy/dz + duz/dy
            bMat[4 * 24 + c1] = nz
            bMat[4 * 24 + c2] = ny
            // Row 5: gamma_zx = dux/dz + duz/dx
            bMat[5 * 24 + c0] = nz
            bMat[5 * 24 + c2] = nx
        }

        for (let col = 0; col < 24; col++) {
            const b0 = bMat[0 * 24 + col]
            const b1 = bMat[1 * 24 + col]
            const b2 = bMat[2 * 24 + col]
            const b3 = bMat[3 * 24 + col]
            const b4 = bMat[4 * 24 + col]
            const b5 = bMat[5 * 24 + col]

            dbMat[0 * 24 + col] = c11 * b0 + c12 * b1 + c12 * b2
            dbMat[1 * 24 + col] = c12 * b0 + c11 * b1 + c12 * b2
            dbMat[2 * 24 + col] = c12 * b0 + c12 * b1 + c11 * b2
            dbMat[3 * 24 + col] = mu * b3
            dbMat[4 * 24 + col] = mu * b4
            dbMat[5 * 24 + col] = mu * b5
        }

        for (let r = 0; r < 24; r++) {
            const b0 = bMat[0 * 24 + r]
            const b1 = bMat[1 * 24 + r]
            const b2 = bMat[2 * 24 + r]
            const b3 = bMat[3 * 24 + r]
            const b4 = bMat[4 * 24 + r]
            const b5 = bMat[5 * 24 + r]

            const rowOff = r * 24
            for (let c = r; c < 24; c++) {
                const sum =
                    b0 * dbMat[0 * 24 + c]
                    + b1 * dbMat[1 * 24 + c]
                    + b2 * dbMat[2 * 24 + c]
                    + b3 * dbMat[3 * 24 + c]
                    + b4 * dbMat[4 * 24 + c]
                    + b5 * dbMat[5 * 24 + c]
                ke[rowOff + c] += sum * absDetJ
            }
        }
    }

    for (let r = 0; r < 24; r++) {
        for (let c = 0; c < r; c++) {
            ke[r * 24 + c] = ke[c * 24 + r]
        }
    }

    return ke
}

export function computeHexa8ElementVolume(coords24: Float64Array): number {
    const dxi = new Float64Array(8)
    const deta = new Float64Array(8)
    const dzeta = new Float64Array(8)
    const dx = new Float64Array(8)
    const dy = new Float64Array(8)
    const dz = new Float64Array(8)

    let vol = 0
    for (let gp = 0; gp < GAUSS_POINTS.length; gp++) {
        const pt = GAUSS_POINTS[gp]
        if (!pt) {
            continue
        }
        vol += evaluateJacobianAndPhysicalGradients(
            coords24,
            pt[0],
            pt[1],
            pt[2],
            dxi,
            deta,
            dzeta,
            dx,
            dy,
            dz
        )
    }
    return vol
}

export function computeHexa8ElementBodyForce(
    coords24: Float64Array,
    bx: number,
    by: number,
    bz: number,
    outForce24: Float64Array
): number {
    outForce24.fill(0)
    const nVec = new Float64Array(8)
    const dxi = new Float64Array(8)
    const deta = new Float64Array(8)
    const dzeta = new Float64Array(8)
    const dx = new Float64Array(8)
    const dy = new Float64Array(8)
    const dz = new Float64Array(8)

    let volume = 0
    for (let gp = 0; gp < GAUSS_POINTS.length; gp++) {
        const pt = GAUSS_POINTS[gp]
        if (!pt) {
            continue
        }
        const absDetJ = evaluateJacobianAndPhysicalGradients(
            coords24,
            pt[0],
            pt[1],
            pt[2],
            dxi,
            deta,
            dzeta,
            dx,
            dy,
            dz
        )
        volume += absDetJ
        evaluateShapeFunctions(pt[0], pt[1], pt[2], nVec)
        for (let a = 0; a < 8; a++) {
            const w = nVec[a] * absDetJ
            outForce24[a * 3] += w * bx
            outForce24[a * 3 + 1] += w * by
            outForce24[a * 3 + 2] += w * bz
        }
    }
    return volume
}

export function computeHexa8InternalForce(
    ke576: Float64Array,
    u24: Float64Array,
    outForce24: Float64Array
): void {
    for (let r = 0; r < 24; r++) {
        let sum = 0
        const rowOff = r * 24
        for (let c = 0; c < 24; c++) {
            sum += ke576[rowOff + c] * u24[c]
        }
        outForce24[r] = sum
    }
}

export function computeHexa8CornerStresses(
    coords24: Float64Array,
    lame: IsotropicLame,
    u24: Float64Array,
    outStress48: Float64Array
): void {
    const dxi = new Float64Array(8)
    const deta = new Float64Array(8)
    const dzeta = new Float64Array(8)
    const dx = new Float64Array(8)
    const dy = new Float64Array(8)
    const dz = new Float64Array(8)

    for (let corner = 0; corner < 8; corner++) {
        const xi = HEXA8_NODE_XI[corner] ?? 0
        const eta = HEXA8_NODE_ETA[corner] ?? 0
        const zeta = HEXA8_NODE_ZETA[corner] ?? 0

        evaluateJacobianAndPhysicalGradients(
            coords24,
            xi,
            eta,
            zeta,
            dxi,
            deta,
            dzeta,
            dx,
            dy,
            dz
        )

        let exx = 0
        let eyy = 0
        let ezz = 0
        let gxy = 0
        let gyz = 0
        let gzx = 0

        for (let a = 0; a < 8; a++) {
            const ux = u24[a * 3]
            const uy = u24[a * 3 + 1]
            const uz = u24[a * 3 + 2]
            const nx = dx[a]
            const ny = dy[a]
            const nz = dz[a]

            exx += nx * ux
            eyy += ny * uy
            ezz += nz * uz
            gxy += ny * ux + nx * uy
            gyz += nz * uy + ny * uz
            gzx += nz * ux + nx * uz
        }

        const off = corner * 6
        outStress48[off] = lame.c11 * exx + lame.c12 * (eyy + ezz)
        outStress48[off + 1] = lame.c11 * eyy + lame.c12 * (exx + ezz)
        outStress48[off + 2] = lame.c11 * ezz + lame.c12 * (exx + eyy)
        outStress48[off + 3] = lame.mu * gxy
        outStress48[off + 4] = lame.mu * gyz
        outStress48[off + 5] = lame.mu * gzx
    }
}

export function computeVonMisesStress(
    sxx: number,
    syy: number,
    szz: number,
    txy: number,
    tyz: number,
    tzx: number
): number {
    const d1 = sxx - syy
    const d2 = syy - szz
    const d3 = szz - sxx
    const val = 0.5 * (d1 * d1 + d2 * d2 + d3 * d3 + 6 * (txy * txy + tyz * tyz + tzx * tzx))
    return val > 0 ? Math.sqrt(val) : 0
}

export class Hexa8StiffnessCache {
    private readonly entries = new Map<string, Float64Array>()
    public hits = 0
    public misses = 0

    public getOrCompute(
        coords24: Float64Array,
        youngsModulusMpa: number,
        poissonRatio: number,
        rotation: Matrix3RowMajor,
        lx: number,
        ly: number,
        lz: number
    ): Float64Array {
        const key = `${youngsModulusMpa.toFixed(4)}|${poissonRatio.toFixed(6)}|${lx.toFixed(5)}|${ly.toFixed(5)}|${lz.toFixed(5)}|${rotation[0].toFixed(5)},${rotation[1].toFixed(5)},${rotation[2].toFixed(5)},${rotation[3].toFixed(5)},${rotation[4].toFixed(5)},${rotation[5].toFixed(5)},${rotation[6].toFixed(5)},${rotation[7].toFixed(5)},${rotation[8].toFixed(5)}`
        const cached = this.entries.get(key)
        if (cached) {
            this.hits++
            return cached
        }
        this.misses++
        const ke = computeHexa8ElementStiffness(coords24, youngsModulusMpa, poissonRatio)
        this.entries.set(key, ke)
        return ke
    }

    public get size(): number {
        return this.entries.size
    }
}
