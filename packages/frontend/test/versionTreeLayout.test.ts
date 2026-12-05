import assert from 'node:assert/strict'
import test from 'node:test'

import * as React from 'react'
import * as ReactDOMServer from 'react-dom/server'
import { StaticRouter } from 'react-router-dom'

import { VersionRead } from 'productboard-common'

import { ProductVersionPane } from '../src/scripts/components/views/ProductVersionContent'
import {
    computeColor,
    computeTree,
    countTreeCrossings,
    orderVersionsTopologicallyNewestFirst,
    VersionTreeNode
} from '../src/scripts/functions/tree'

function makeVersion(
    versionId: string,
    created: number,
    baseVersionIds: string[],
    description = versionId
): VersionRead {
    return {
        userId: 'user-1',
        productId: 'prod-1',
        versionId,
        created,
        updated: created,
        deleted: 0,
        modelType: 'ldraw-model',
        deltaType: 'ldraw-delta',
        imageType: 'png',
        baseVersionIds,
        major: 0,
        minor: 1,
        patch: 0,
        description
    }
}

function assertValidTreeLayout(versions: VersionRead[], tree: VersionTreeNode[]): void {
    const versionById = new Map(versions.map(v => [v.versionId, v]))
    assert.equal(tree.length, versionById.size, 'Tree must contain every unique version once')

    const rowOf = new Map<string, number>()
    tree.forEach((row, idx) => {
        assert.equal(rowOf.has(row.versionId), false, `Duplicate row for ${row.versionId}`)
        rowOf.set(row.versionId, idx)
        assert.ok(row.nodeLane >= 0 && row.nodeLane < row.lanes.length, `Invalid nodeLane on ${row.versionId}`)
        assert.equal(row.lanes[row.nodeLane], row.versionId, `Node lane must hold ${row.versionId}`)
    })

    // Topological order & outgoing check
    for (let r = 0; r < tree.length; r++) {
        const row = tree[r]
        const ver = versionById.get(row.versionId)!
        const knownParents = Array.from(
            new Set((ver.baseVersionIds || []).filter(pid => pid !== ver.versionId && versionById.has(pid)))
        )
        assert.equal(row.hasOutgoing, knownParents.length > 0, `hasOutgoing mismatch on ${row.versionId}`)

        for (const pid of knownParents) {
            const pRow = rowOf.get(pid)!
            assert.ok(pRow > r, `Parent ${pid} (row ${pRow}) must appear strictly below child ${row.versionId} (row ${r})`)
        }
    }

    // Flow conservation across rows & edges
    for (let r = 0; r < tree.length; r++) {
        const cur = tree[r]
        const prev = r > 0 ? tree[r - 1] : undefined

        if (!prev) {
            assert.equal(cur.hasIncoming, false, 'Top row cannot have incoming edge')
            assert.equal(cur.lanes.length, 1, 'Top row must only contain its single version node')
        } else {
            const edgeKeys = new Set<string>()
            for (const edge of prev.betweenEdges) {
                assert.ok(edge.fromLane >= 0 && edge.fromLane < prev.lanes.length, `fromLane out of range at row ${r - 1}`)
                assert.ok(edge.toLane >= 0 && edge.toLane < cur.lanes.length, `toLane out of range at row ${r}`)
                const expectedFrom = prev.lanes[edge.fromLane]
                const expectedTo = cur.lanes[edge.toLane]
                assert.equal(edge.fromVersionId, expectedFrom, `fromVersionId mismatch at row ${r - 1}`)
                assert.equal(edge.toVersionId, expectedTo, `toVersionId mismatch at row ${r}`)
                const pairKey = `${edge.fromLane}->${edge.toLane}`
                assert.equal(edgeKeys.has(pairKey), false, `Duplicate between edge ${pairKey} at row ${r - 1}`)
                edgeKeys.add(pairKey)
            }

            // Every pass-through lane on cur must receive an incoming edge from prev
            for (let lane = 0; lane < cur.lanes.length; lane++) {
                const incomingToLane = prev.betweenEdges.filter(e => e.toLane === lane)
                if (lane === cur.nodeLane) {
                    assert.equal(cur.hasIncoming, incomingToLane.length > 0, `hasIncoming mismatch at ${cur.versionId}`)
                } else {
                    assert.ok(
                        incomingToLane.length > 0,
                        `Pass-through lane ${lane} (${cur.lanes[lane]}) at row ${r} has no incoming edge`
                    )
                }
            }

            // Every pass-through lane and outgoing node on prev must emit to cur
            for (let lane = 0; lane < prev.lanes.length; lane++) {
                const outgoingFromLane = prev.betweenEdges.filter(e => e.fromLane === lane)
                if (lane === prev.nodeLane) {
                    assert.equal(outgoingFromLane.length > 0, prev.hasOutgoing, `Outgoing edge presence mismatch at ${prev.versionId}`)
                } else {
                    assert.equal(outgoingFromLane.length, 1, `Pass-through lane ${lane} at row ${r - 1} must emit exactly 1 edge`)
                }
            }
        }

        if (r === tree.length - 1) {
            assert.equal(cur.betweenEdges.length, 0, 'Last row must have no betweenEdges')
            assert.equal(cur.hasOutgoing, false, 'Last row in topological order cannot have outgoing edges')
        }
    }

    // Verify every parent edge actually reaches its parent row via continuous lane tracking
    for (let r = 0; r < tree.length; r++) {
        const ver = versionById.get(tree[r].versionId)!
        const knownParents = Array.from(
            new Set((ver.baseVersionIds || []).filter(pid => pid !== ver.versionId && versionById.has(pid)))
        )
        for (const pid of knownParents) {
            let curLane = tree[r].nodeLane
            let curRow = r
            const targetRow = rowOf.get(pid)!
            while (curRow < targetRow) {
                const match = tree[curRow].betweenEdges.find(
                    e => e.fromLane === curLane && e.toVersionId === pid
                )
                assert.ok(match, `Broken path from ${ver.versionId} to ${pid} at row ${curRow} lane ${curLane}`)
                curLane = match.toLane
                curRow++
            }
            assert.equal(curLane, tree[targetRow].nodeLane, `Path to ${pid} did not land on nodeLane`)
        }
    }
}

test('computeTree handles empty, single, and linear histories cleanly with 0 crossings and 1 lane', () => {
    assert.deepEqual(computeTree([]), [])
    assert.deepEqual(computeColor([]), {})

    const single = [makeVersion('v1', 1000, [])]
    const singleTree = computeTree(single)
    assertValidTreeLayout(single, singleTree)
    assert.equal(countTreeCrossings(singleTree), 0)
    assert.equal(singleTree[0].nodeLane, 0)
    assert.equal(singleTree[0].hasIncoming, false)
    assert.equal(singleTree[0].hasOutgoing, false)

    const linear = [
        makeVersion('v1', 1000, []),
        makeVersion('v2', 2000, ['v1']),
        makeVersion('v3', 3000, ['v2']),
        makeVersion('v4', 4000, ['v3'])
    ]
    const linearTree = computeTree(linear)
    assertValidTreeLayout(linear, linearTree)
    assert.equal(countTreeCrossings(linearTree), 0)
    for (const row of linearTree) {
        assert.equal(row.lanes.length, 1)
        assert.equal(row.nodeLane, 0)
    }
})

test('computeTree keeps main spine straight and renders fork + branch without crossings', () => {
    const versions = [
        makeVersion('v1', 1000, []),
        makeVersion('v2', 2000, ['v1']),
        makeVersion('v3', 3000, ['v1']),
        makeVersion('v4', 4000, ['v2'])
    ]
    const tree = computeTree(versions)
    assertValidTreeLayout(versions, tree)
    assert.equal(countTreeCrossings(tree), 0)

    const byId = new Map(tree.map(row => [row.versionId, row]))
    assert.equal(byId.get('v4')!.nodeLane, 0)
    assert.equal(byId.get('v2')!.nodeLane, 0)
    assert.equal(byId.get('v1')!.nodeLane, 0)
    assert.equal(byId.get('v3')!.nodeLane, 1)
})

test('computeTree renders diamond, multi-step parallel branches, and 4-way fan-out with 0 crossings and compact lanes', () => {
    // Classic diamond
    const diamond = [
        makeVersion('v-base', 1000, []),
        makeVersion('v-a', 2000, ['v-base']),
        makeVersion('v-b', 3000, ['v-base']),
        makeVersion('v-b2', 4000, ['v-b']),
        makeVersion('v-merge', 5000, ['v-a', 'v-b2'])
    ]
    const diamondTree = computeTree(diamond)
    assertValidTreeLayout(diamond, diamondTree)
    assert.equal(countTreeCrossings(diamondTree), 0)
    assert.equal(Math.max(...diamondTree.map(r => r.lanes.length)), 2)

    // Long parallel branches alternating in time before merging
    const parallel = [
        makeVersion('v1', 1000, []),
        makeVersion('v2', 2000, ['v1']),
        makeVersion('v3', 3000, ['v1']),
        makeVersion('v4', 4000, ['v2']),
        makeVersion('v5', 5000, ['v3']),
        makeVersion('v6', 6000, ['v4']),
        makeVersion('v7', 7000, ['v5']),
        makeVersion('v8', 8000, ['v6', 'v7'])
    ]
    const parallelTree = computeTree(parallel)
    assertValidTreeLayout(parallel, parallelTree)
    assert.equal(countTreeCrossings(parallelTree), 0)
    assert.equal(Math.max(...parallelTree.map(r => r.lanes.length)), 2)

    // 4 sibling branches from common root coalesce cleanly into width 2
    const fanout = [
        makeVersion('root', 1000, []),
        makeVersion('b1', 2000, ['root']),
        makeVersion('b2', 3000, ['root']),
        makeVersion('b3', 4000, ['root']),
        makeVersion('b4', 5000, ['root'])
    ]
    const fanoutTree = computeTree(fanout)
    assertValidTreeLayout(fanout, fanoutTree)
    assert.equal(countTreeCrossings(fanoutTree), 0)
    assert.equal(Math.max(...fanoutTree.map(r => r.lanes.length)), 2)
})

test('computeTree eliminates crossings on selective 3-branch merges, cascading diamonds, shared intermediates & octopus merges', () => {
    // 1. Selective merge: Branch A and Branch C merge while Branch B stays active alongside
    //    Old naive lane order [A, B, C] forced A+C to cross B. Proper ordering puts B on an outer lane.
    const selectiveMerge = [
        makeVersion('v1', 1000, []),
        makeVersion('v2-a1', 2000, ['v1']),
        makeVersion('v3-b1', 3000, ['v1']),
        makeVersion('v4-c1', 4000, ['v1']),
        makeVersion('v5-a2', 5000, ['v2-a1']),
        makeVersion('v6-c2', 6000, ['v4-c1']),
        makeVersion('v7-b2', 7000, ['v3-b1']),
        makeVersion('v8-mergeAC', 8000, ['v5-a2', 'v6-c2']),
        makeVersion('v9-b3', 9000, ['v7-b2'])
    ]
    const selectiveTree = computeTree(selectiveMerge)
    assertValidTreeLayout(selectiveMerge, selectiveTree)
    assert.equal(countTreeCrossings(selectiveTree), 0)

    // 2. Cascading double-merge ladder (Feat A merged early into v4, continues to v5, merged again into v6)
    const ladder = [
        makeVersion('v1', 1000, []),
        makeVersion('v2', 2000, ['v1']),
        makeVersion('v3', 3000, ['v1']),
        makeVersion('v4', 4000, ['v2', 'v3']),
        makeVersion('v5', 5000, ['v3']),
        makeVersion('v6', 6000, ['v4', 'v5'])
    ]
    const ladderTree = computeTree(ladder)
    assertValidTreeLayout(ladder, ladderTree)
    assert.equal(countTreeCrossings(ladderTree), 0)

    // 3. Shared intermediate branch between two merges (B2 sits between B1 and B3)
    const sharedMiddle = [
        makeVersion('r', 1000, []),
        makeVersion('a1', 2000, ['r']),
        makeVersion('b1', 3000, ['r']),
        makeVersion('c1', 4000, ['r']),
        makeVersion('m1', 5000, ['a1', 'b1']),
        makeVersion('m2', 6000, ['c1', 'b1']),
        makeVersion('top', 7000, ['m1', 'm2'])
    ]
    const sharedTree = computeTree(sharedMiddle)
    assertValidTreeLayout(sharedMiddle, sharedTree)
    assert.equal(countTreeCrossings(sharedTree), 0)

    // 4. Octopus 3-parent merge + later branch from middle parent
    const octopus = [
        makeVersion('base', 1000, []),
        makeVersion('p1', 2000, ['base']),
        makeVersion('p2', 3000, ['base']),
        makeVersion('p3', 4000, ['base']),
        makeVersion('oct', 5000, ['p1', 'p2', 'p3'])
    ]
    const octTree = computeTree(octopus)
    assertValidTreeLayout(octopus, octTree)
    assert.equal(countTreeCrossings(octTree), 0)
})

test('computeTree untangles trapped middle branches across multiple rows and asymmetric independent roots', () => {
    // Branch B runs inside rows 1..5 while A and C fork from root and merge at top (and share common base)
    // Plus Branch B goes to an older independent root v0 so A/C must converge without trapping B between them!
    const trapped = [
        makeVersion('v0', 500, []),
        makeVersion('v1', 1000, []),
        makeVersion('a1', 2000, ['v1']),
        makeVersion('b1', 3000, ['v0']),
        makeVersion('c1', 4000, ['v1']),
        makeVersion('a2', 5000, ['a1']),
        makeVersion('b2', 6000, ['b1']),
        makeVersion('c2', 7000, ['c1']),
        makeVersion('mergeAC', 8000, ['a2', 'c2']),
        makeVersion('b3', 9000, ['b2'])
    ]
    const trappedTree = computeTree(trapped)
    assertValidTreeLayout(trapped, trappedTree)
    assert.equal(countTreeCrossings(trappedTree), 0)

    // Interleaved independent roots with branches
    const multiRoot = [
        makeVersion('rA', 1000, []),
        makeVersion('rB', 1500, []),
        makeVersion('a1', 2000, ['rA']),
        makeVersion('a2', 2500, ['rA']),
        makeVersion('b1', 3000, ['rB']),
        makeVersion('aMerge', 3500, ['a1', 'a2']),
        makeVersion('b2', 4000, ['rB']),
        makeVersion('bMerge', 4500, ['b1', 'b2'])
    ]
    const multiRootTree = computeTree(multiRoot)
    assertValidTreeLayout(multiRoot, multiRootTree)
    assert.equal(countTreeCrossings(multiRootTree), 0)
})

test('computeTree minimizes crossings even on genuinely non-planar K3,3-like merge graphs and handles broken timestamps/dangling bases', () => {
    // Non-planar: 3 bases each referenced by 3 merges (requires at least 1 crossing by planarity)
    const nonPlanar = [
        makeVersion('b1', 1000, []),
        makeVersion('b2', 2000, []),
        makeVersion('b3', 3000, []),
        makeVersion('m1', 4000, ['b1', 'b2', 'b3']),
        makeVersion('m2', 5000, ['b1', 'b2', 'b3']),
        makeVersion('m3', 6000, ['b1', 'b2', 'b3'])
    ]
    const nonPlanarTree = computeTree(nonPlanar)
    assertValidTreeLayout(nonPlanar, nonPlanarTree)
    // All 3 merges share parents cleanly; coalescing keeps crossings small
    assert.ok(countTreeCrossings(nonPlanarTree) <= 4)

    // Out-of-order / equal timestamps & dangling/duplicate/self baseVersionIds
    const weirdVersions = [
        makeVersion('child', 1000, ['parent', 'missing-deleted', 'parent', 'child']),
        makeVersion('parent', 2000, ['missing-only'])
    ]
    const topo = orderVersionsTopologicallyNewestFirst(weirdVersions)
    assert.deepEqual(topo.map(v => v.versionId), ['child', 'parent'])

    const weirdTree = computeTree(weirdVersions)
    assertValidTreeLayout(weirdVersions, weirdTree)
    assert.equal(countTreeCrossings(weirdTree), 0)
    assert.equal(weirdTree[1].hasOutgoing, false)
})

test('ProductVersionPane renders crossing-free complex branch/merge SVG with aligned circles, horizontal connectors & unique gradients', () => {
    const versions = [
        makeVersion('v1', 1000, []),
        makeVersion('v2-a', 2000, ['v1']),
        makeVersion('v3-b', 3000, ['v1']),
        makeVersion('v4-a2', 4000, ['v2-a']),
        makeVersion('v5-b2', 5000, ['v3-b']),
        makeVersion('v6-merge', 6000, ['v4-a2', 'v5-b2'])
    ]

    const html = ReactDOMServer.renderToStaticMarkup(
        React.createElement(
            StaticRouter,
            { location: '/products/prod-1/versions' },
            React.createElement(ProductVersionPane, {
                productId: 'prod-1',
                versions,
                hasUser: true,
                canAuthor: true,
                contextVersionId: 'v6-merge',
                renderAuthor: v => React.createElement('span', null, v.userId),
                renderPreview: v => React.createElement('img', { className: 'image', src: `/p/${v.versionId}.png`, alt: v.versionId }),
                onSelectVersion: () => {}
            })
        )
    )

    // Secondary branch rows render circles on lane 1 (cx="3em") with matching x1="3em" horizontal connector
    assert.ok(html.includes('cx="1.5em" cy="0.75em"'))
    assert.ok(html.includes('cx="3em" cy="0.75em"'))
    assert.ok(html.includes('x1="3em" y1="0.75em" x2="100%" y2="0.75em"'))

    // Gradient IDs are strictly unique across all between-connectors
    const gradientIds = Array.from(html.matchAll(/id="(gradient-[^"]+)"/g)).map(m => m[1])
    assert.equal(new Set(gradientIds).size, gradientIds.length)
})
