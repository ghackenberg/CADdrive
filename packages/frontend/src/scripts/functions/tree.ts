import { VersionRead } from 'productboard-common'

export interface VersionTreeBetweenEdge {
    key: string
    fromLane: number
    toLane: number
    fromVersionId: string
    toVersionId: string
}

export interface VersionTreeNode {
    versionId: string
    nodeLane: number
    lanes: string[]
    hasIncoming: boolean
    hasOutgoing: boolean
    betweenEdges: VersionTreeBetweenEdge[]
}

interface GraphNodeItem {
    id: number
    kind: 'node'
    row: number
}

interface GraphDummyItem {
    id: number
    kind: 'dummy'
    edgeId: number
    fromRow: number
    toRow: number
    parentIdx: number
}

type GraphItem = GraphNodeItem | GraphDummyItem

interface LayoutScore {
    crossings: number
    bends: number
    primaryPenalty: number
    leftBias: number
}

interface ProperGraph {
    rowCount: number
    versionIds: string[]
    parents: number[][]
    itemsById: GraphItem[]
    nodeItems: GraphNodeItem[]
    upNeighbors: number[][]
    downNeighbors: number[][]
    ancestors: Map<number, number>[]
}

function getCleanParentIds(version: VersionRead, knownIds: Set<string>): string[] {
    const seen = new Set<string>()
    const result: string[] = []
    for (const parentId of version.baseVersionIds || []) {
        if (parentId !== version.versionId && knownIds.has(parentId) && !seen.has(parentId)) {
            seen.add(parentId)
            result.push(parentId)
        }
    }
    return result
}

export function orderVersionsTopologicallyNewestFirst(versions: VersionRead[]): VersionRead[] {
    if (!versions || versions.length === 0) {
        return []
    }

    const unique: VersionRead[] = []
    const originalIndex = new Map<string, number>()
    const knownIds = new Set<string>()

    versions.forEach((version, idx) => {
        if (!knownIds.has(version.versionId)) {
            knownIds.add(version.versionId)
            unique.push(version)
            originalIndex.set(version.versionId, idx)
        }
    })

    const count = unique.length
    const idxById = new Map<string, number>()
    unique.forEach((v, i) => idxById.set(v.versionId, i))

    const parentIndices: number[][] = unique.map(v =>
        getCleanParentIds(v, knownIds)
            .map(pid => idxById.get(pid)!)
            .filter(pIdx => pIdx !== undefined)
    )

    const remainingChildren = new Array<number>(count).fill(0)
    for (let u = 0; u < count; u++) {
        for (const p of parentIndices[u]) {
            remainingChildren[p]++
        }
    }

    const assigned = new Array<boolean>(count).fill(false)
    const ready: number[] = []
    for (let i = 0; i < count; i++) {
        if (remainingChildren[i] === 0) {
            ready.push(i)
        }
    }

    const comparePriority = (aIdx: number, bIdx: number): number => {
        const a = unique[aIdx]
        const b = unique[bIdx]
        if (a.created !== b.created) {
            return b.created - a.created
        }
        const origA = originalIndex.get(a.versionId) ?? 0
        const origB = originalIndex.get(b.versionId) ?? 0
        if (origA !== origB) {
            return origB - origA
        }
        return a.versionId.localeCompare(b.versionId)
    }

    const ordered: VersionRead[] = []
    while (ordered.length < count) {
        let bestPos = -1
        let bestIdx = -1
        if (ready.length > 0) {
            bestPos = 0
            bestIdx = ready[0]
            for (let i = 1; i < ready.length; i++) {
                if (comparePriority(ready[i], bestIdx) < 0) {
                    bestIdx = ready[i]
                    bestPos = i
                }
            }
            ready.splice(bestPos, 1)
        } else {
            for (let i = 0; i < count; i++) {
                if (!assigned[i] && (bestIdx === -1 || comparePriority(i, bestIdx) < 0)) {
                    bestIdx = i
                }
            }
        }

        assigned[bestIdx] = true
        ordered.push(unique[bestIdx])

        for (const p of parentIndices[bestIdx]) {
            if (!assigned[p]) {
                remainingChildren[p]--
                if (remainingChildren[p] === 0) {
                    ready.push(p)
                }
            }
        }
    }

    return ordered
}

export function computeColor(versions: VersionRead[]): { [versionId: string]: number } {
    const result: { [versionId: string]: number } = {}
    let hue = 240

    for (const curVers of orderVersionsTopologicallyNewestFirst(versions || [])) {
        if (!(curVers.versionId in result)) {
            result[curVers.versionId] = hue
            hue += 140
        }
        (curVers.baseVersionIds || []).forEach((prevVersId, prevVersIdx) => {
            if (!(prevVersId in result)) {
                result[prevVersId] = result[curVers.versionId] + prevVersIdx * 40
            }
        })
    }

    return result
}

function buildProperGraph(ordered: VersionRead[]): ProperGraph {
    const rowCount = ordered.length
    const versionIds = ordered.map(v => v.versionId)
    const knownIds = new Set(versionIds)
    const rowOf = new Map<string, number>()
    versionIds.forEach((id, r) => rowOf.set(id, r))

    const parents: number[][] = ordered.map((v, r) =>
        getCleanParentIds(v, knownIds)
            .map(pid => rowOf.get(pid)!)
            .filter(pRow => pRow > r)
    )

    const itemsById: GraphItem[] = []
    const nodeItems: GraphNodeItem[] = []
    const upNeighbors: number[][] = []
    const downNeighbors: number[][] = []

    for (let r = 0; r < rowCount; r++) {
        const nodeItem: GraphNodeItem = { id: r, kind: 'node', row: r }
        itemsById.push(nodeItem)
        nodeItems.push(nodeItem)
        upNeighbors.push([])
        downNeighbors.push([])
    }

    let edgeId = 0
    for (let u = 0; u < rowCount; u++) {
        parents[u].forEach((p, parentIdx) => {
            let prevId = u
            for (let r = u + 1; r < p; r++) {
                const dummyId = itemsById.length
                const dummy: GraphDummyItem = {
                    id: dummyId,
                    kind: 'dummy',
                    edgeId,
                    fromRow: u,
                    toRow: p,
                    parentIdx
                }
                itemsById.push(dummy)
                upNeighbors.push([prevId])
                downNeighbors.push([])
                downNeighbors[prevId].push(dummyId)
                prevId = dummyId
            }
            downNeighbors[prevId].push(p)
            upNeighbors[p].push(prevId)
            edgeId++
        })
    }

    const maxAncestorEntries = rowCount > 250 ? 24 : 128
    const ancestors: Map<number, number>[] = new Array(rowCount)
    for (let r = rowCount - 1; r >= 0; r--) {
        const map = new Map<number, number>([[r, 0]])
        for (const p of parents[r]) {
            const pAnc = ancestors[p]
            for (const [ancRow, dist] of pAnc) {
                const candidate = dist + 1
                const prev = map.get(ancRow)
                if (prev === undefined || candidate < prev) {
                    if (map.size < maxAncestorEntries || prev !== undefined) {
                        map.set(ancRow, candidate)
                    }
                }
            }
        }
        ancestors[r] = map
    }

    return {
        rowCount,
        versionIds,
        parents,
        itemsById,
        nodeItems,
        upNeighbors,
        downNeighbors,
        ancestors
    }
}

function getTargetRow(item: GraphItem): number {
    return item.kind === 'node' ? item.row : item.toRow
}

function findBestNewTipSlot(
    graph: ProperGraph,
    nodeRow: number,
    rawOrder: number[]
): number {
    if (rawOrder.length === 0) {
        return 0
    }

    const directParents = new Set(graph.parents[nodeRow])
    const nodeAncestors = graph.ancestors[nodeRow]

    let bestSlot = rawOrder.length
    let bestRank = Number.POSITIVE_INFINITY

    for (let i = 0; i < rawOrder.length; i++) {
        const targetRow = getTargetRow(graph.itemsById[rawOrder[i]])
        if (directParents.has(targetRow)) {
            const rank = targetRow === graph.parents[nodeRow][0] ? 0 : 0.5
            if (rank < bestRank) {
                bestRank = rank
                bestSlot = i + 1
            }
            continue
        }

        const trackAncestors = graph.ancestors[targetRow]
        for (const [ancRow, nodeDist] of nodeAncestors) {
            const trackDist = trackAncestors.get(ancRow)
            if (trackDist !== undefined) {
                const rank = 1 + nodeDist + trackDist
                if (rank < bestRank) {
                    bestRank = rank
                    bestSlot = i + 1
                }
            }
        }
    }

    return bestSlot
}

function buildInitialLayersTopDown(graph: ProperGraph, reverseSecondarySide = false): number[][] {
    const layers: number[][] = new Array(graph.rowCount)
    if (graph.rowCount === 0) {
        return layers
    }

    layers[0] = [graph.nodeItems[0].id]

    for (let r = 1; r < graph.rowCount; r++) {
        const prevLayer = layers[r - 1]
        const rawOrder: number[] = []
        const activeTargetsAtPrev = new Map<number, number[]>()
        prevLayer.forEach((itemId, idx) => {
            const item = graph.itemsById[itemId]
            if (item.kind === 'dummy') {
                const list = activeTargetsAtPrev.get(item.toRow) || []
                list.push(idx)
                activeTargetsAtPrev.set(item.toRow, list)
            }
        })

        for (let idx = 0; idx < prevLayer.length; idx++) {
            const itemId = prevLayer[idx]
            const item = graph.itemsById[itemId]
            if (item.kind === 'dummy') {
                rawOrder.push(graph.downNeighbors[itemId][0])
                continue
            }

            const down = graph.downNeighbors[itemId]
            if (down.length === 0) {
                continue
            }
            if (down.length === 1) {
                rawOrder.push(down[0])
                continue
            }

            const leftExtras: number[] = []
            const rightExtras: number[] = []
            const primary = down[0]

            for (let j = 1; j < down.length; j++) {
                const branchId = down[j]
                const targetRow = getTargetRow(graph.itemsById[branchId])
                const existingIndices = activeTargetsAtPrev.get(targetRow)
                let goLeft = false
                if (existingIndices && existingIndices.length > 0) {
                    const avgIdx = existingIndices.reduce((a, b) => a + b, 0) / existingIndices.length
                    goLeft = avgIdx < idx
                } else {
                    let bestLeftDist = Number.POSITIVE_INFINITY
                    let bestRightDist = Number.POSITIVE_INFINITY
                    const branchAnc = graph.ancestors[targetRow]
                    for (let k = 0; k < prevLayer.length; k++) {
                        if (k === idx) {
                            continue
                        }
                        const otherTarget = getTargetRow(graph.itemsById[prevLayer[k]])
                        const otherAnc = graph.ancestors[otherTarget]
                        for (const [ancRow, bDist] of branchAnc) {
                            const oDist = otherAnc.get(ancRow)
                            if (oDist !== undefined) {
                                const dist = bDist + oDist
                                if (k < idx && dist < bestLeftDist) {
                                    bestLeftDist = dist
                                } else if (k > idx && dist < bestRightDist) {
                                    bestRightDist = dist
                                }
                            }
                        }
                    }
                    if (bestLeftDist < bestRightDist) {
                        goLeft = true
                    } else if (reverseSecondarySide && bestLeftDist === bestRightDist && idx > 0) {
                        goLeft = true
                    }
                }
                if (goLeft) {
                    leftExtras.push(branchId)
                } else {
                    rightExtras.push(branchId)
                }
            }

            rawOrder.push(...leftExtras, primary, ...rightExtras)
        }

        const nodeId = graph.nodeItems[r].id
        const nodePositions: number[] = []
        rawOrder.forEach((id, pos) => {
            if (id === nodeId) {
                nodePositions.push(pos)
            }
        })

        if (nodePositions.length === 0) {
            const insertAt = findBestNewTipSlot(graph, r, rawOrder)
            rawOrder.splice(insertAt, 0, nodeId)
            layers[r] = rawOrder
        } else if (nodePositions.length === 1) {
            layers[r] = rawOrder
        } else {
            let keepPos = nodePositions[0]
            let allContiguous = true
            for (let k = 1; k < nodePositions.length; k++) {
                if (nodePositions[k] !== nodePositions[k - 1] + 1) {
                    allContiguous = false
                    break
                }
            }
            if (!allContiguous) {
                keepPos = nodePositions[Math.floor(nodePositions.length / 2)]
            }
            const deduped: number[] = []
            rawOrder.forEach((id, pos) => {
                if (id !== nodeId || pos === keepPos) {
                    deduped.push(id)
                }
            })
            layers[r] = deduped
        }
    }

    return layers
}

function buildLayerPosMap(layer: number[], posOut: Map<number, number>): void {
    posOut.clear()
    for (let i = 0; i < layer.length; i++) {
        posOut.set(layer[i], i)
    }
}

function evaluateTransition(
    graph: ProperGraph,
    topLayer: number[],
    botLayer: number[],
    topPos: Map<number, number>,
    botPos: Map<number, number>
): { crossings: number; bends: number; primaryPenalty: number } {
    buildLayerPosMap(topLayer, topPos)
    buildLayerPosMap(botLayer, botPos)

    const edgesX1: number[] = []
    const edgesX3: number[] = []
    let bends = 0
    let primaryPenalty = 0

    for (let i = 0; i < topLayer.length; i++) {
        const itemId = topLayer[i]
        const down = graph.downNeighbors[itemId]
        const item = graph.itemsById[itemId]
        for (let j = 0; j < down.length; j++) {
            const x3 = botPos.get(down[j])!
            edgesX1.push(i)
            edgesX3.push(x3)
            bends += Math.abs(i - x3)
            if (item.kind === 'node' && j === 0 && i !== x3) {
                primaryPenalty += Math.abs(i - x3)
            }
        }
    }

    let crossings = 0
    const edgeCount = edgesX1.length
    for (let a = 0; a < edgeCount; a++) {
        const x1a = edgesX1[a]
        const x3a = edgesX3[a]
        for (let b = a + 1; b < edgeCount; b++) {
            const x1b = edgesX1[b]
            const x3b = edgesX3[b]
            if ((x1a < x1b && x3a > x3b) || (x1a > x1b && x3a < x3b)) {
                crossings++
            }
        }
    }

    return { crossings, bends, primaryPenalty }
}

function evaluateLayoutRange(
    graph: ProperGraph,
    layers: number[][],
    startRow: number,
    endRow: number,
    topPos: Map<number, number>,
    botPos: Map<number, number>
): LayoutScore {
    let crossings = 0
    let bends = 0
    let primaryPenalty = 0
    let leftBias = 0

    const clampedStart = Math.max(0, startRow)
    const clampedEnd = Math.min(graph.rowCount - 2, endRow)

    for (let r = clampedStart; r <= clampedEnd; r++) {
        const stats = evaluateTransition(graph, layers[r], layers[r + 1], topPos, botPos)
        crossings += stats.crossings
        bends += stats.bends
        primaryPenalty += stats.primaryPenalty
    }

    const biasEnd = Math.min(graph.rowCount - 1, endRow + 1)
    for (let r = clampedStart; r <= biasEnd; r++) {
        const nodeIdx = layers[r].indexOf(r)
        if (nodeIdx > 0) {
            leftBias += nodeIdx
        }
    }

    return { crossings, bends, primaryPenalty, leftBias }
}

function evaluateFullLayout(
    graph: ProperGraph,
    layers: number[][],
    topPos: Map<number, number>,
    botPos: Map<number, number>
): LayoutScore {
    return evaluateLayoutRange(graph, layers, 0, graph.rowCount - 2, topPos, botPos)
}

function isBetterScore(a: LayoutScore, b: LayoutScore): boolean {
    if (a.crossings !== b.crossings) {
        return a.crossings < b.crossings
    }
    if (a.bends !== b.bends) {
        return a.bends < b.bends
    }
    if (a.primaryPenalty !== b.primaryPenalty) {
        return a.primaryPenalty < b.primaryPenalty
    }
    return a.leftBias < b.leftBias
}

function cloneLayers(layers: number[][]): number[][] {
    return layers.map(layer => [...layer])
}

function sortLayerByBarycenter(
    layer: number[],
    neighborLists: number[][],
    neighborPos: Map<number, number>,
    fallbackNeighborLists?: number[][],
    fallbackPos?: Map<number, number>
): number[] {
    const scored = layer.map((itemId, idx) => {
        const neighbors = neighborLists[itemId]
        let weight = idx
        if (neighbors.length > 0) {
            let sum = 0
            for (const nId of neighbors) {
                sum += neighborPos.get(nId) ?? idx
            }
            weight = sum / neighbors.length
        } else if (fallbackNeighborLists && fallbackPos && fallbackNeighborLists[itemId].length > 0) {
            const fb = fallbackNeighborLists[itemId]
            let sum = 0
            for (const nId of fb) {
                sum += fallbackPos.get(nId) ?? idx
            }
            weight = sum / fb.length
        }
        return { itemId, idx, weight }
    })

    scored.sort((a, b) => (a.weight !== b.weight ? a.weight - b.weight : a.idx - b.idx))
    return scored.map(entry => entry.itemId)
}

function siftLayers(
    graph: ProperGraph,
    layers: number[][],
    topPos: Map<number, number>,
    botPos: Map<number, number>,
    maxPasses = 4
): void {
    const rowCount = graph.rowCount
    if (rowCount <= 1) {
        return
    }

    for (let pass = 0; pass < maxPasses; pass++) {
        let improved = false
        const rowOrder = pass % 2 === 0
            ? Array.from({ length: rowCount }, (_, i) => i)
            : Array.from({ length: rowCount }, (_, i) => rowCount - 1 - i)

        for (const r of rowOrder) {
            const layer = layers[r]
            if (layer.length <= 1) {
                continue
            }
            const itemsSnapshot = [...layer]
            const evalStart = Math.max(0, r - 1)
            const evalEnd = Math.min(rowCount - 2, r)

            for (const itemId of itemsSnapshot) {
                const currentIdx = layers[r].indexOf(itemId)
                if (currentIdx < 0) {
                    continue
                }
                let bestIdx = currentIdx
                let bestLocal = evaluateLayoutRange(graph, layers, evalStart, evalEnd, topPos, botPos)

                const baseWithoutItem = layers[r].filter(id => id !== itemId)
                for (let candidateIdx = 0; candidateIdx <= baseWithoutItem.length; candidateIdx++) {
                    if (candidateIdx === currentIdx) {
                        continue
                    }
                    const candidateLayer = [
                        ...baseWithoutItem.slice(0, candidateIdx),
                        itemId,
                        ...baseWithoutItem.slice(candidateIdx)
                    ]
                    layers[r] = candidateLayer
                    const candidateScore = evaluateLayoutRange(graph, layers, evalStart, evalEnd, topPos, botPos)
                    if (isBetterScore(candidateScore, bestLocal)) {
                        bestLocal = candidateScore
                        bestIdx = candidateIdx
                    }
                }

                if (bestIdx !== currentIdx) {
                    layers[r] = [
                        ...baseWithoutItem.slice(0, bestIdx),
                        itemId,
                        ...baseWithoutItem.slice(bestIdx)
                    ]
                    improved = true
                } else {
                    layers[r] = [
                        ...baseWithoutItem.slice(0, currentIdx),
                        itemId,
                        ...baseWithoutItem.slice(currentIdx)
                    ]
                }
            }
        }

        if (!improved) {
            break
        }
    }
}

function refineAdjacentChainSwaps(
    graph: ProperGraph,
    layers: number[][],
    topPos: Map<number, number>,
    botPos: Map<number, number>,
    maxPasses = 4
): void {
    const rowCount = graph.rowCount
    if (rowCount <= 2) {
        return
    }

    for (let pass = 0; pass < maxPasses; pass++) {
        let improved = false

        for (let r = 0; r < rowCount - 1; r++) {
            const width = layers[r].length
            for (let i = 0; i < width - 1; i++) {
                let curA = layers[r][i]
                let curB = layers[r][i + 1]

                const chainRows: Array<{ row: number; posA: number; posB: number; idA: number; idB: number }> = [
                    { row: r, posA: i, posB: i + 1, idA: curA, idB: curB }
                ]

                let nextRow = r + 1
                while (nextRow < rowCount) {
                    const downA = graph.downNeighbors[curA]
                    const downB = graph.downNeighbors[curB]
                    if (downA.length !== 1 || downB.length !== 1) {
                        break
                    }
                    const nextA = downA[0]
                    const nextB = downB[0]
                    if (nextA === nextB) {
                        break
                    }
                    const posA = layers[nextRow].indexOf(nextA)
                    const posB = layers[nextRow].indexOf(nextB)
                    if (posA < 0 || posB !== posA + 1) {
                        break
                    }
                    chainRows.push({ row: nextRow, posA, posB, idA: nextA, idB: nextB })
                    curA = nextA
                    curB = nextB
                    nextRow++
                }

                if (chainRows.length < 2) {
                    continue
                }

                const startEval = Math.max(0, r - 1)
                const endEval = Math.min(rowCount - 2, chainRows[chainRows.length - 1].row)
                let bestScore = evaluateLayoutRange(graph, layers, startEval, endEval, topPos, botPos)
                let bestPrefixLen = 0

                for (let k = 0; k < chainRows.length; k++) {
                    const step = chainRows[k]
                    layers[step.row][step.posA] = step.idB
                    layers[step.row][step.posB] = step.idA
                    const stepScore = evaluateLayoutRange(graph, layers, startEval, endEval, topPos, botPos)
                    if (isBetterScore(stepScore, bestScore)) {
                        bestScore = stepScore
                        bestPrefixLen = k + 1
                    }
                }

                for (let k = chainRows.length - 1; k >= bestPrefixLen; k--) {
                    const step = chainRows[k]
                    layers[step.row][step.posA] = step.idA
                    layers[step.row][step.posB] = step.idB
                }

                if (bestPrefixLen > 0) {
                    improved = true
                }
            }
        }

        if (!improved) {
            break
        }
    }
}

function optimizeLayers(graph: ProperGraph, initialLayers: number[][]): number[][] {
    const topPos = new Map<number, number>()
    const botPos = new Map<number, number>()
    const upPos = new Map<number, number>()
    const downPos = new Map<number, number>()

    let layers = cloneLayers(initialLayers)
    let bestLayers = cloneLayers(layers)
    let bestScore = evaluateFullLayout(graph, bestLayers, topPos, botPos)

    if (graph.rowCount <= 1) {
        return bestLayers
    }

    const maxSweeps = graph.rowCount > 250 ? 4 : 8
    for (let sweep = 0; sweep < maxSweeps; sweep++) {
        // Bottom-up sweep
        for (let r = graph.rowCount - 2; r >= 0; r--) {
            buildLayerPosMap(layers[r + 1], downPos)
            if (r > 0) {
                buildLayerPosMap(layers[r - 1], upPos)
            }
            layers[r] = sortLayerByBarycenter(
                layers[r],
                graph.downNeighbors,
                downPos,
                r > 0 ? graph.upNeighbors : undefined,
                r > 0 ? upPos : undefined
            )
        }
        const upScore = evaluateFullLayout(graph, layers, topPos, botPos)
        if (isBetterScore(upScore, bestScore)) {
            bestScore = upScore
            bestLayers = cloneLayers(layers)
        }

        // Top-down sweep
        for (let r = 1; r < graph.rowCount; r++) {
            buildLayerPosMap(layers[r - 1], upPos)
            if (r < graph.rowCount - 1) {
                buildLayerPosMap(layers[r + 1], downPos)
            }
            layers[r] = sortLayerByBarycenter(
                layers[r],
                graph.upNeighbors,
                upPos,
                r < graph.rowCount - 1 ? graph.downNeighbors : undefined,
                r < graph.rowCount - 1 ? downPos : undefined
            )
        }
        const downScore = evaluateFullLayout(graph, layers, topPos, botPos)
        if (isBetterScore(downScore, bestScore)) {
            bestScore = downScore
            bestLayers = cloneLayers(layers)
        }
    }

    layers = cloneLayers(bestLayers)
    const maxRounds = graph.rowCount > 250 ? 2 : 4
    for (let round = 0; round < maxRounds; round++) {
        const before = evaluateFullLayout(graph, layers, topPos, botPos)
        refineAdjacentChainSwaps(graph, layers, topPos, botPos, 3)
        siftLayers(graph, layers, topPos, botPos, 3)
        const after = evaluateFullLayout(graph, layers, topPos, botPos)
        if (!isBetterScore(after, before)) {
            break
        }
    }

    return layers
}

function coalesceAndBuildResult(graph: ProperGraph, layers: number[][]): VersionTreeNode[] {
    const rowCount = graph.rowCount
    if (rowCount === 0) {
        return []
    }

    const lanesPerRow: string[][] = new Array(rowCount)
    const nodeLanePerRow: number[] = new Array(rowCount)
    const itemToLanePerRow: Map<number, number>[] = new Array(rowCount)

    for (let r = 0; r < rowCount; r++) {
        const lanes: string[] = []
        let nodeLane = -1
        const itemToLane = new Map<number, number>()

        for (const itemId of layers[r]) {
            const item = graph.itemsById[itemId]
            if (item.kind === 'node') {
                nodeLane = lanes.length
                lanes.push(graph.versionIds[r])
                itemToLane.set(itemId, nodeLane)
            } else {
                const targetVersionId = graph.versionIds[item.toRow]
                const prevLaneIdx = lanes.length - 1
                if (prevLaneIdx >= 0 && prevLaneIdx !== nodeLane && lanes[prevLaneIdx] === targetVersionId) {
                    itemToLane.set(itemId, prevLaneIdx)
                } else {
                    const laneIdx = lanes.length
                    lanes.push(targetVersionId)
                    itemToLane.set(itemId, laneIdx)
                }
            }
        }

        lanesPerRow[r] = lanes
        nodeLanePerRow[r] = nodeLane
        itemToLanePerRow[r] = itemToLane
    }

    const betweenEdgesPerRow: VersionTreeBetweenEdge[][] = new Array(rowCount).fill(null).map(() => [])
    const hasIncomingPerRow: boolean[] = new Array(rowCount).fill(false)

    for (let r = 0; r < rowCount - 1; r++) {
        const seen = new Set<string>()
        const edges: VersionTreeBetweenEdge[] = []

        for (const itemId of layers[r]) {
            const fromLane = itemToLanePerRow[r].get(itemId)!
            const fromVersionId = fromLane === nodeLanePerRow[r]
                ? graph.versionIds[r]
                : lanesPerRow[r][fromLane]

            for (const downId of graph.downNeighbors[itemId]) {
                const toLane = itemToLanePerRow[r + 1].get(downId)!
                const downItem = graph.itemsById[downId]
                const toVersionId = downItem.kind === 'node'
                    ? graph.versionIds[r + 1]
                    : graph.versionIds[downItem.toRow]

                const dedupKey = `${fromLane}:${toLane}:${toVersionId}`
                if (!seen.has(dedupKey)) {
                    seen.add(dedupKey)
                    edges.push({
                        key: `${fromLane}-${toLane}-${toVersionId}`,
                        fromLane,
                        toLane,
                        fromVersionId,
                        toVersionId
                    })
                    if (toLane === nodeLanePerRow[r + 1]) {
                        hasIncomingPerRow[r + 1] = true
                    }
                }
            }
        }

        edges.sort((a, b) => (a.fromLane !== b.fromLane ? a.fromLane - b.fromLane : a.toLane - b.toLane))
        betweenEdgesPerRow[r] = edges
    }

    return graph.versionIds.map((versionId, r) => ({
        versionId,
        nodeLane: nodeLanePerRow[r],
        lanes: lanesPerRow[r],
        hasIncoming: hasIncomingPerRow[r],
        hasOutgoing: graph.parents[r].length > 0,
        betweenEdges: betweenEdgesPerRow[r]
    }))
}

export function countTreeCrossings(tree: VersionTreeNode[]): number {
    let crossings = 0
    for (const row of tree) {
        const edges = row.betweenEdges
        for (let a = 0; a < edges.length; a++) {
            const ea = edges[a]
            for (let b = a + 1; b < edges.length; b++) {
                const eb = edges[b]
                if (
                    (ea.fromLane < eb.fromLane && ea.toLane > eb.toLane) ||
                    (ea.fromLane > eb.fromLane && ea.toLane < eb.toLane)
                ) {
                    crossings++
                }
            }
        }
    }
    return crossings
}

export function computeTree(versions: VersionRead[]): VersionTreeNode[] {
    const ordered = orderVersionsTopologicallyNewestFirst(versions || [])
    if (ordered.length === 0) {
        return []
    }

    const graph = buildProperGraph(ordered)
    const topPos = new Map<number, number>()
    const botPos = new Map<number, number>()

    const primaryInitial = buildInitialLayersTopDown(graph, false)
    let bestLayers = optimizeLayers(graph, primaryInitial)
    let bestScore = evaluateFullLayout(graph, bestLayers, topPos, botPos)

    if (bestScore.crossings > 0) {
        const altInitial = buildInitialLayersTopDown(graph, true)
        const altLayers = optimizeLayers(graph, altInitial)
        const altScore = evaluateFullLayout(graph, altLayers, topPos, botPos)
        if (isBetterScore(altScore, bestScore)) {
            bestLayers = altLayers
            bestScore = altScore
        }
    }

    return coalesceAndBuildResult(graph, bestLayers)
}
