import { resolvePartSpec, rotateVec3 } from './catalog'
import { computeHexa8ElementBodyForce, computeHexa8ElementVolume } from './hexa8'
import {
    ABS_DENSITY_TONNE_MM3,
    DEFAULT_LEN_TOLERANCE_MM,
    DEFAULT_NUB_CONNECT_TOLERANCE_MM,
    DEFAULT_SUPPORT_TOLERANCE_MM,
    FemGlobalMesh,
    FemPartLoad,
    FemSimulationInput,
    GRAVITY_MM_S2,
    PartMesh,
    StudConnection,
    StudNodeRef
} from './types'

class DisjointSet {
    private readonly parent: Int32Array
    private readonly rank: Uint8Array

    constructor(size: number) {
        this.parent = new Int32Array(size)
        this.rank = new Uint8Array(size)
        for (let i = 0; i < size; i++) {
            this.parent[i] = i
        }
    }

    public find(x: number): number {
        let root = x
        while (this.parent[root] !== root) {
            root = this.parent[root]
        }
        let curr = x
        while (curr !== root) {
            const next = this.parent[curr]
            this.parent[curr] = root
            curr = next
        }
        return root
    }

    public union(a: number, b: number): void {
        const ra = this.find(a)
        const rb = this.find(b)
        if (ra === rb) {
            return
        }
        const rankA = this.rank[ra]
        const rankB = this.rank[rb]
        if (rankA < rankB) {
            this.parent[ra] = rb
        } else if (rankA > rankB) {
            this.parent[rb] = ra
        } else {
            this.parent[rb] = ra
            this.rank[ra] = rankA + 1
        }
    }
}

function buildPartMesh(
    partIndex: number,
    spec: ReturnType<typeof resolvePartSpec>,
    nodeOffset: number,
    elementOffset: number,
    lenToleranceMm: number
): PartMesh {
    const nx = 2 * spec.dimx
    const ny = 2 * spec.dimy
    const nz = spec.dimz

    const dx = spec.lxMm / nx
    const dy = spec.lyMm / ny
    const dz = spec.lzMm / nz

    const tolX = Math.min(lenToleranceMm, dx * 0.25)
    const tolY = Math.min(lenToleranceMm, dy * 0.25)

    const xs = new Float64Array(nx + 1)
    for (let i = 0; i <= nx; i++) {
        let x = spec.localCenterXMm - spec.lxMm * 0.5 + i * dx
        if (i === 0) {
            x += tolX
        }
        if (i === nx) {
            x -= tolX
        }
        xs[i] = x
    }

    const ys = new Float64Array(ny + 1)
    for (let j = 0; j <= ny; j++) {
        let y = spec.localCenterYMm - spec.lyMm * 0.5 + j * dy
        if (j === 0) {
            y += tolY
        }
        if (j === ny) {
            y -= tolY
        }
        ys[j] = y
    }

    const zs = new Float64Array(nz + 1)
    for (let k = 0; k <= nz; k++) {
        zs[k] = spec.localTopZMm - spec.lzMm + k * dz
    }

    const numNodes = (nx + 1) * (ny + 1) * (nz + 1)
    const numElements = nx * ny * nz

    const nodesFem = new Float64Array(numNodes * 3)
    const bottomLocalNodeIds = new Int32Array((nx + 1) * (ny + 1))
    const topLocalNodeIds = new Int32Array((nx + 1) * (ny + 1))
    const nubBot: StudNodeRef[] = []
    const nubTop: StudNodeRef[] = []

    const botNormal = rotateVec3(spec.femRotation, 0, 0, -1)
    const topNormal = rotateVec3(spec.femRotation, 0, 0, 1)

    let minZ = Infinity
    let maxZ = -Infinity
    let botCount = 0
    let topCount = 0
    let localNid = 0

    for (let k = 0; k <= nz; k++) {
        const lz = zs[k]
        for (let j = 0; j <= ny; j++) {
            const ly = ys[j]
            for (let i = 0; i <= nx; i++) {
                const lx = xs[i]
                const rot = rotateVec3(spec.femRotation, lx, ly, lz)
                const wx = spec.femOriginMm.x + rot.x
                const wy = spec.femOriginMm.y + rot.y
                const wz = spec.femOriginMm.z + rot.z

                nodesFem[localNid * 3] = wx
                nodesFem[localNid * 3 + 1] = wy
                nodesFem[localNid * 3 + 2] = wz

                if (wz < minZ) {
                    minZ = wz
                }
                if (wz > maxZ) {
                    maxZ = wz
                }

                if (k === 0) {
                    bottomLocalNodeIds[botCount++] = localNid
                    if (i % 2 === 1 && j % 2 === 1) {
                        nubBot.push({
                            partIndex,
                            partId: spec.partId,
                            localNodeId: localNid,
                            globalNodeId: nodeOffset + localNid,
                            ix: Math.floor((i - 1) / 2),
                            iy: Math.floor((j - 1) / 2),
                            x: wx,
                            y: wy,
                            z: wz,
                            nx: botNormal.x,
                            ny: botNormal.y,
                            nz: botNormal.z
                        })
                    }
                }

                if (k === nz) {
                    topLocalNodeIds[topCount++] = localNid
                    if (spec.hasTopStuds && i % 2 === 1 && j % 2 === 1) {
                        nubTop.push({
                            partIndex,
                            partId: spec.partId,
                            localNodeId: localNid,
                            globalNodeId: nodeOffset + localNid,
                            ix: Math.floor((i - 1) / 2),
                            iy: Math.floor((j - 1) / 2),
                            x: wx,
                            y: wy,
                            z: wz,
                            nx: topNormal.x,
                            ny: topNormal.y,
                            nz: topNormal.z
                        })
                    }
                }

                localNid++
            }
        }
    }

    const elementNodeIds = new Int32Array(numElements * 8)
    const elementLocalSizes = new Float64Array(numElements * 3)
    const surfaceQuadList: number[] = []
    const strideY = nx + 1
    const strideZ = (nx + 1) * (ny + 1)
    const flipWinding = spec.detSign < 0

    const pushQuad = (a: number, b: number, c: number, d: number) => {
        if (flipWinding) {
            surfaceQuadList.push(a, d, c, b)
        } else {
            surfaceQuadList.push(a, b, c, d)
        }
    }

    let el = 0
    for (let k = 0; k < nz; k++) {
        const offZ1 = strideZ * k
        const offZ2 = strideZ * (k + 1)
        const sz = zs[k + 1] - zs[k]
        for (let j = 0; j < ny; j++) {
            const offY1 = strideY * j
            const offY2 = strideY * (j + 1)
            const sy = ys[j + 1] - ys[j]
            for (let i = 0; i < nx; i++) {
                const sx = xs[i + 1] - xs[i]
                const n1 = offZ1 + offY1 + i
                const n2 = n1 + 1
                const n3 = offZ1 + offY2 + i + 1
                const n4 = offZ1 + offY2 + i
                const n5 = offZ2 + offY1 + i
                const n6 = n5 + 1
                const n7 = offZ2 + offY2 + i + 1
                const n8 = offZ2 + offY2 + i

                const eOff = el * 8
                elementNodeIds[eOff] = n1
                elementNodeIds[eOff + 1] = n2
                elementNodeIds[eOff + 2] = n3
                elementNodeIds[eOff + 3] = n4
                elementNodeIds[eOff + 4] = n5
                elementNodeIds[eOff + 5] = n6
                elementNodeIds[eOff + 6] = n7
                elementNodeIds[eOff + 7] = n8

                const sOff = el * 3
                elementLocalSizes[sOff] = sx
                elementLocalSizes[sOff + 1] = sy
                elementLocalSizes[sOff + 2] = sz

                if (k === 0) {
                    pushQuad(n1, n4, n3, n2)
                }
                if (k === nz - 1) {
                    pushQuad(n5, n6, n7, n8)
                }
                if (i === 0) {
                    pushQuad(n1, n5, n8, n4)
                }
                if (i === nx - 1) {
                    pushQuad(n2, n3, n7, n6)
                }
                if (j === 0) {
                    pushQuad(n1, n2, n6, n5)
                }
                if (j === ny - 1) {
                    pushQuad(n3, n4, n8, n7)
                }

                el++
            }
        }
    }

    return {
        partIndex,
        partId: spec.partId,
        spec,
        nx,
        ny,
        nz,
        numNodes,
        numElements,
        nodeOffset,
        elementOffset,
        nodesFem,
        elementNodeIds,
        elementLocalSizes,
        surfaceQuads: Int32Array.from(surfaceQuadList),
        bottomLocalNodeIds,
        topLocalNodeIds,
        nubBot,
        nubTop,
        minZ,
        maxZ
    }
}

function addTopSurfaceLoad(part: PartMesh, fx: number, fy: number, fz: number, outForces: Float64Array): void {
    const strideY = part.nx + 1
    const topStart = part.nz * strideY * (part.ny + 1)
    const nodes = part.nodesFem
    const quadCount = part.nx * part.ny
    const quadNodeIndices = new Int32Array(quadCount * 4)
    const quadAreas = new Float64Array(quadCount)

    let totalArea = 0
    let q = 0
    for (let j = 0; j < part.ny; j++) {
        for (let i = 0; i < part.nx; i++) {
            const a = topStart + j * strideY + i
            const b = a + 1
            const c = topStart + (j + 1) * strideY + i + 1
            const d = topStart + (j + 1) * strideY + i

            const ax = nodes[a * 3]
            const ay = nodes[a * 3 + 1]
            const az = nodes[a * 3 + 2]
            const bx = nodes[b * 3]
            const by = nodes[b * 3 + 1]
            const bz = nodes[b * 3 + 2]
            const cx = nodes[c * 3]
            const cy = nodes[c * 3 + 1]
            const cz = nodes[c * 3 + 2]
            const dx = nodes[d * 3]
            const dy = nodes[d * 3 + 1]
            const dz = nodes[d * 3 + 2]

            const acx = cx - ax
            const acy = cy - ay
            const acz = cz - az
            const bdx = dx - bx
            const bdy = dy - by
            const bdz = dz - bz

            const crossX = acy * bdz - acz * bdy
            const crossY = acz * bdx - acx * bdz
            const crossZ = acx * bdy - acy * bdx
            const area = 0.5 * Math.sqrt(crossX * crossX + crossY * crossY + crossZ * crossZ)

            quadNodeIndices[q * 4] = a
            quadNodeIndices[q * 4 + 1] = b
            quadNodeIndices[q * 4 + 2] = c
            quadNodeIndices[q * 4 + 3] = d
            quadAreas[q] = area
            totalArea += area
            q++
        }
    }

    if (totalArea <= 0) {
        return
    }

    for (let idx = 0; idx < quadCount; idx++) {
        const share = 0.25 * (quadAreas[idx] / totalArea)
        const fqx = fx * share
        const fqy = fy * share
        const fqz = fz * share
        for (let corner = 0; corner < 4; corner++) {
            const nid = quadNodeIndices[idx * 4 + corner]
            outForces[nid * 3] += fqx
            outForces[nid * 3 + 1] += fqy
            outForces[nid * 3 + 2] += fqz
        }
    }
}

export function buildGlobalFemMesh(input: FemSimulationInput): FemGlobalMesh {
    const lenToleranceMm = input.lenToleranceMm ?? DEFAULT_LEN_TOLERANCE_MM
    const nubConnectToleranceMm = input.nubConnectToleranceMm ?? DEFAULT_NUB_CONNECT_TOLERANCE_MM
    const supportToleranceMm = input.supportToleranceMm ?? DEFAULT_SUPPORT_TOLERANCE_MM
    const autoSupportBottom = input.autoSupportBottom !== false
    const gravityScale = input.gravityScale ?? 1.0
    const rho = input.material?.densityTonneMm3 ?? ABS_DENSITY_TONNE_MM3

    const parts: PartMesh[] = []
    let nodeOffset = 0
    let elementOffset = 0
    let globalMinZ = Infinity

    for (let p = 0; p < input.parts.length; p++) {
        const partInput = input.parts[p]
        if (!partInput) {
            continue
        }
        const spec = resolvePartSpec(partInput)
        const mesh = buildPartMesh(parts.length, spec, nodeOffset, elementOffset, lenToleranceMm)
        parts.push(mesh)
        nodeOffset += mesh.numNodes
        elementOffset += mesh.numElements
        if (mesh.minZ < globalMinZ) {
            globalMinZ = mesh.minZ
        }
    }

    const totalNodes = nodeOffset
    const totalElements = elementOffset
    if (!Number.isFinite(globalMinZ)) {
        globalMinZ = 0
    }

    // Spatial hashing for stud coupling (O(N))
    const cellSize = Math.max(0.05, nubConnectToleranceMm * 5)
    const topGrid = new Map<string, StudNodeRef[]>()

    for (let p = 0; p < parts.length; p++) {
        const part = parts[p]
        if (!part) {
            continue
        }
        for (let s = 0; s < part.nubTop.length; s++) {
            const stud = part.nubTop[s]
            if (!stud) {
                continue
            }
            const cx = Math.floor(stud.x / cellSize)
            const cy = Math.floor(stud.y / cellSize)
            const cz = Math.floor(stud.z / cellSize)
            const key = `${cx},${cy},${cz}`
            const bucket = topGrid.get(key)
            if (bucket) {
                bucket.push(stud)
            } else {
                topGrid.set(key, [stud])
            }
        }
    }

    const nodeUnion = new DisjointSet(totalNodes)
    const studConnections: StudConnection[] = []

    for (let p = 0; p < parts.length; p++) {
        const part = parts[p]
        if (!part) {
            continue
        }
        for (let s = 0; s < part.nubBot.length; s++) {
            const bot = part.nubBot[s]
            if (!bot) {
                continue
            }
            const gx = Math.floor(bot.x / cellSize)
            const gy = Math.floor(bot.y / cellSize)
            const gz = Math.floor(bot.z / cellSize)

            let bestTop: StudNodeRef | undefined
            let bestDistSq = Infinity

            for (let ox = -1; ox <= 1; ox++) {
                for (let oy = -1; oy <= 1; oy++) {
                    for (let oz = -1; oz <= 1; oz++) {
                        const bucket = topGrid.get(`${gx + ox},${gy + oy},${gz + oz}`)
                        if (!bucket) {
                            continue
                        }
                        for (let c = 0; c < bucket.length; c++) {
                            const cand = bucket[c]
                            if (!cand || cand.partIndex === bot.partIndex) {
                                continue
                            }
                            const dx = bot.x - cand.x
                            const dy = bot.y - cand.y
                            const dz = bot.z - cand.z
                            if (
                                Math.abs(dx) >= nubConnectToleranceMm
                                || Math.abs(dy) >= nubConnectToleranceMm
                                || Math.abs(dz) >= nubConnectToleranceMm
                            ) {
                                continue
                            }
                            const normalDot = bot.nx * cand.nx + bot.ny * cand.ny + bot.nz * cand.nz
                            if (normalDot > -0.9) {
                                continue
                            }
                            const distSq = dx * dx + dy * dy + dz * dz
                            if (distSq < bestDistSq) {
                                bestDistSq = distSq
                                bestTop = cand
                            }
                        }
                    }
                }
            }

            if (bestTop) {
                nodeUnion.union(bestTop.globalNodeId, bot.globalNodeId)
                studConnections.push({
                    index: studConnections.length,
                    lowerPartIndex: bestTop.partIndex,
                    lowerPartId: bestTop.partId,
                    lowerGlobalNodeId: bestTop.globalNodeId,
                    upperPartIndex: bot.partIndex,
                    upperPartId: bot.partId,
                    upperGlobalNodeId: bot.globalNodeId,
                    lowerStudIx: bestTop.ix,
                    lowerStudIy: bestTop.iy,
                    upperStudIx: bot.ix,
                    upperStudIy: bot.iy,
                    x: 0.5 * (bestTop.x + bot.x),
                    y: 0.5 * (bestTop.y + bot.y),
                    z: 0.5 * (bestTop.z + bot.z)
                })
            }
        }
    }

    // Build condensed node mapping
    const nodeToCondensed = new Int32Array(totalNodes)
    const rootToCondensed = new Int32Array(totalNodes)
    rootToCondensed.fill(-1)
    let numCondensedNodes = 0

    for (let g = 0; g < totalNodes; g++) {
        const root = nodeUnion.find(g)
        let cid = rootToCondensed[root]
        if (cid === -1) {
            cid = numCondensedNodes++
            rootToCondensed[root] = cid
        }
        nodeToCondensed[g] = cid
    }

    const condensedCoords = new Float64Array(numCondensedNodes * 3)
    const condensedAssigned = new Uint8Array(numCondensedNodes)
    for (let p = 0; p < parts.length; p++) {
        const part = parts[p]
        if (!part) {
            continue
        }
        for (let ln = 0; ln < part.numNodes; ln++) {
            const g = part.nodeOffset + ln
            const cid = nodeToCondensed[g]
            if (condensedAssigned[cid] === 0) {
                condensedAssigned[cid] = 1
                condensedCoords[cid * 3] = part.nodesFem[ln * 3]
                condensedCoords[cid * 3 + 1] = part.nodesFem[ln * 3 + 1]
                condensedCoords[cid * 3 + 2] = part.nodesFem[ln * 3 + 2]
            }
        }
    }

    // Dirichlet BCs (auto floor support + explicitly fixed parts)
    const fixedGlobalNodes = new Uint8Array(totalNodes)
    const fixedCondensedDofs = new Uint8Array(numCondensedNodes * 3)
    const fixedPartSet = new Set<string>(input.fixedPartIds ?? [])

    const fixGlobalNode = (g: number) => {
        fixedGlobalNodes[g] = 1
        const cid = nodeToCondensed[g]
        fixedCondensedDofs[cid * 3] = 1
        fixedCondensedDofs[cid * 3 + 1] = 1
        fixedCondensedDofs[cid * 3 + 2] = 1
    }

    for (let p = 0; p < parts.length; p++) {
        const part = parts[p]
        if (!part) {
            continue
        }
        if (fixedPartSet.has(part.partId)) {
            for (let idx = 0; idx < part.bottomLocalNodeIds.length; idx++) {
                fixGlobalNode(part.nodeOffset + part.bottomLocalNodeIds[idx])
            }
        }
        if (autoSupportBottom && part.minZ <= globalMinZ + supportToleranceMm) {
            for (let ln = 0; ln < part.numNodes; ln++) {
                const wz = part.nodesFem[ln * 3 + 2]
                if (wz <= globalMinZ + supportToleranceMm) {
                    fixGlobalNode(part.nodeOffset + ln)
                }
            }
        }
    }

    // Connected component analysis over condensed nodes to detect floating parts
    const compUnion = new DisjointSet(numCondensedNodes)
    for (let p = 0; p < parts.length; p++) {
        const part = parts[p]
        if (!part) {
            continue
        }
        for (let e = 0; e < part.numElements; e++) {
            const eOff = e * 8
            const c0 = nodeToCondensed[part.nodeOffset + part.elementNodeIds[eOff]]
            for (let a = 1; a < 8; a++) {
                const ca = nodeToCondensed[part.nodeOffset + part.elementNodeIds[eOff + a]]
                compUnion.union(c0, ca)
            }
        }
    }

    const supportedCompRoots = new Uint8Array(numCondensedNodes)
    for (let cid = 0; cid < numCondensedNodes; cid++) {
        if (
            fixedCondensedDofs[cid * 3] === 1
            || fixedCondensedDofs[cid * 3 + 1] === 1
            || fixedCondensedDofs[cid * 3 + 2] === 1
        ) {
            supportedCompRoots[compUnion.find(cid)] = 1
        }
    }

    const disconnectedPartIds: string[] = []
    for (let p = 0; p < parts.length; p++) {
        const part = parts[p]
        if (!part || part.numElements === 0) {
            continue
        }
        const sampleCid = nodeToCondensed[part.nodeOffset]
        if (supportedCompRoots[compUnion.find(sampleCid)] === 0) {
            disconnectedPartIds.push(part.partId)
            // Prevent singular rigid-body modes by clamping unsupported islands in solver
            for (let ln = 0; ln < part.numNodes; ln++) {
                const cid = nodeToCondensed[part.nodeOffset + ln]
                fixedCondensedDofs[cid * 3] = 1
                fixedCondensedDofs[cid * 3 + 1] = 1
                fixedCondensedDofs[cid * 3 + 2] = 1
            }
        }
    }

    // Assemble body gravity forces & explicit part loads
    const loadsByPartId = new Map<string, FemPartLoad[]>()
    if (input.loads) {
        for (let i = 0; i < input.loads.length; i++) {
            const load = input.loads[i]
            if (!load) {
                continue
            }
            const existing = loadsByPartId.get(load.partId)
            if (existing) {
                existing.push(load)
            } else {
                loadsByPartId.set(load.partId, [load])
            }
        }
    }

    const partAppliedForces: Float64Array[] = []
    const condensedRhs = new Float64Array(numCondensedNodes * 3)
    const totalAppliedForceN: [number, number, number] = [0, 0, 0]
    const totalGravityForceN: [number, number, number] = [0, 0, 0]

    const coordsScratch = new Float64Array(24)
    const fElemScratch = new Float64Array(24)
    const bzGravity = -rho * GRAVITY_MM_S2 * gravityScale

    for (let p = 0; p < parts.length; p++) {
        const part = parts[p]
        if (!part) {
            continue
        }
        const partForces = new Float64Array(part.numNodes * 3)
        let partVolume = 0

        for (let e = 0; e < part.numElements; e++) {
            const eOff = e * 8
            for (let a = 0; a < 8; a++) {
                const ln = part.elementNodeIds[eOff + a]
                coordsScratch[a * 3] = part.nodesFem[ln * 3]
                coordsScratch[a * 3 + 1] = part.nodesFem[ln * 3 + 1]
                coordsScratch[a * 3 + 2] = part.nodesFem[ln * 3 + 2]
            }
            if (bzGravity !== 0) {
                const vol = computeHexa8ElementBodyForce(coordsScratch, 0, 0, bzGravity, fElemScratch)
                partVolume += vol
                for (let a = 0; a < 8; a++) {
                    const ln = part.elementNodeIds[eOff + a]
                    const fz = fElemScratch[a * 3 + 2]
                    partForces[ln * 3 + 2] += fz
                    totalGravityForceN[2] += fz
                    totalAppliedForceN[2] += fz
                }
            } else {
                partVolume += computeHexa8ElementVolume(coordsScratch)
            }
        }

        const partLoads = loadsByPartId.get(part.partId)
        if (partLoads && partVolume > 0) {
            for (let l = 0; l < partLoads.length; l++) {
                const load = partLoads[l]
                if (!load) {
                    continue
                }
                if (load.distribution === 'top_surface') {
                    addTopSurfaceLoad(part, load.fx, load.fy, load.fz, partForces)
                } else {
                    const bx = load.fx / partVolume
                    const by = load.fy / partVolume
                    const bz = load.fz / partVolume
                    for (let e = 0; e < part.numElements; e++) {
                        const eOff = e * 8
                        for (let a = 0; a < 8; a++) {
                            const ln = part.elementNodeIds[eOff + a]
                            coordsScratch[a * 3] = part.nodesFem[ln * 3]
                            coordsScratch[a * 3 + 1] = part.nodesFem[ln * 3 + 1]
                            coordsScratch[a * 3 + 2] = part.nodesFem[ln * 3 + 2]
                        }
                        computeHexa8ElementBodyForce(coordsScratch, bx, by, bz, fElemScratch)
                        for (let a = 0; a < 8; a++) {
                            const ln = part.elementNodeIds[eOff + a]
                            partForces[ln * 3] += fElemScratch[a * 3]
                            partForces[ln * 3 + 1] += fElemScratch[a * 3 + 1]
                            partForces[ln * 3 + 2] += fElemScratch[a * 3 + 2]
                        }
                    }
                }
                totalAppliedForceN[0] += load.fx
                totalAppliedForceN[1] += load.fy
                totalAppliedForceN[2] += load.fz
            }
        }

        partAppliedForces.push(partForces)

        for (let ln = 0; ln < part.numNodes; ln++) {
            const cid = nodeToCondensed[part.nodeOffset + ln]
            condensedRhs[cid * 3] += partForces[ln * 3]
            condensedRhs[cid * 3 + 1] += partForces[ln * 3 + 1]
            condensedRhs[cid * 3 + 2] += partForces[ln * 3 + 2]
        }
    }

    for (let dof = 0; dof < fixedCondensedDofs.length; dof++) {
        if (fixedCondensedDofs[dof] === 1) {
            condensedRhs[dof] = 0
        }
    }

    return {
        parts,
        totalNodes,
        totalElements,
        numCondensedNodes,
        nodeToCondensed,
        condensedCoords,
        fixedCondensedDofs,
        fixedGlobalNodes,
        studConnections,
        disconnectedPartIds,
        globalMinZ,
        totalAppliedForceN,
        totalGravityForceN,
        partAppliedForces,
        condensedRhs
    }
}
