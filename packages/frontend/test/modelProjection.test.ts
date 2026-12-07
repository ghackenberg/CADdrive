import assert from 'node:assert/strict'
import test from 'node:test'

import {
    Box3,
    BoxGeometry,
    BoxHelper,
    BufferAttribute,
    BufferGeometry,
    CylinderGeometry,
    Group,
    InstancedMesh,
    LineBasicMaterial,
    LineSegments,
    Matrix4,
    Mesh,
    MeshBasicMaterial,
    Points,
    PointsMaterial,
    Vector3
} from 'three'

import { FEM_OVERLAY_GROUP_NAME } from '../src/scripts/functions/femOverlay'
import { computeModelContentBox, DYNAMIC_GRID_GROUP_NAME } from '../src/scripts/functions/modelFraming'
import {
    clearProjectionCache,
    computeProjectedOutline,
    MAX_PROJECTION_PIXELS,
    PROJECTION_SUBDIVISIONS
} from '../src/scripts/functions/modelProjection'

function createLDrawBoxPart(
    name: string,
    minX: number,
    maxX: number,
    minY: number,
    maxY: number,
    minZ: number,
    maxZ: number,
    includeEdgeLines = false
): Group {
    const part = new Group()
    part.name = name
    const sx = maxX - minX
    const sy = maxY - minY
    const sz = maxZ - minZ
    const mesh = new Mesh(new BoxGeometry(sx, sy, sz), new MeshBasicMaterial({ color: 0xcc0000 }))
    mesh.position.set((minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5)
    part.add(mesh)

    if (includeEdgeLines) {
        const edgePositions = new Float32Array([
            minX, minY, minZ, maxX, minY, minZ,
            maxX, minY, minZ, maxX, minY, maxZ,
            maxX, minY, maxZ, minX, minY, maxZ,
            minX, minY, maxZ, minX, minY, minZ
        ])
        const lineGeo = new BufferGeometry()
        lineGeo.setAttribute('position', new BufferAttribute(edgePositions, 3))
        part.add(new LineSegments(lineGeo, new LineBasicMaterial({ color: 0x000000 })))
    }

    return part
}

function getLoopVertices(points: Float64Array): Array<[number, number]> {
    const out: Array<[number, number]> = []
    for (let i = 0; i + 1 < points.length; i += 2) {
        out.push([points[i], points[i + 1]])
    }
    return out
}

function pointToSegmentDist2D(
    px: number,
    pz: number,
    ax: number,
    az: number,
    bx: number,
    bz: number
): number {
    const abx = bx - ax
    const abz = bz - az
    const lenSq = abx * abx + abz * abz
    if (lenSq <= 1e-18) {
        return Math.hypot(px - ax, pz - az)
    }
    const t = Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / lenSq))
    return Math.hypot(px - (ax + t * abx), pz - (az + t * abz))
}

test('computeProjectedOutline: single box 40x20 yields 1 outer loop, 4 exact vertices, area 800', () => {
    clearProjectionCache()
    const model = new Group()
    model.rotation.x = Math.PI
    model.add(createLDrawBoxPart('3001.dat', 0, 40, -24, 0, -20, 0, true))

    const contentBox = computeModelContentBox(model)
    const outline = computeProjectedOutline(model, { cellSize: 20, contentBox })

    assert.equal(outline.pixelSize, 20 / PROJECTION_SUBDIVISIONS)
    assert.equal(outline.loops.length, 1)
    assert.equal(outline.loops[0].isHole, false)
    assert.ok(Math.abs(outline.loops[0].area - 800) < 1e-6, `Expected area 800, got ${outline.loops[0].area}`)

    const verts = getLoopVertices(outline.loops[0].points)
    assert.equal(verts.length, 4)
    const expectedCorners: Array<[number, number]> = [[0, 0], [0, 20], [40, 0], [40, 20]]
    for (const [ex, ez] of expectedCorners) {
        assert.ok(
            verts.some(([vx, vz]) => Math.abs(vx - ex) < 1e-6 && Math.abs(vz - ez) < 1e-6),
            `Missing expected corner (${ex}, ${ez}) in ${JSON.stringify(verts)}`
        )
    }
    assert.equal(outline.segments.length, 4)
})

test('computeProjectedOutline: L-shape union produces 1 6-vertex loop with no shared-seam segments', () => {
    clearProjectionCache()
    const model = new Group()
    model.add(createLDrawBoxPart('arm-z.dat', 0, 20, 0, 24, 0, 60, true))
    model.add(createLDrawBoxPart('arm-x.dat', 20, 60, 0, 24, 0, 20, true))

    const contentBox = computeModelContentBox(model)
    const outline = computeProjectedOutline(model, { cellSize: 20, contentBox })

    assert.equal(outline.loops.length, 1)
    assert.equal(outline.loops[0].isHole, false)
    assert.equal(outline.loops[0].points.length / 2, 6)
    assert.equal(outline.segments.length, 6)
    assert.ok(Math.abs(outline.loops[0].area - 2000) < 1e-6)

    // Shared seam at x = 20, z in [0, 20] must not appear as an internal segment.
    const hasSeam = outline.segments.some(seg =>
        Math.abs(seg.x1 - 20) < 1e-6 &&
        Math.abs(seg.x2 - 20) < 1e-6 &&
        Math.min(seg.z1, seg.z2) >= -1e-6 &&
        Math.max(seg.z1, seg.z2) <= 20 + 1e-6
    )
    assert.equal(hasSeam, false)
})

test('computeProjectedOutline: O-ring produces 1 outer loop (4V) and 1 hole loop (4V) with opposite signed areas', () => {
    clearProjectionCache()
    const model = new Group()
    model.add(createLDrawBoxPart('top.dat', 0, 60, 0, 24, 0, 20))
    model.add(createLDrawBoxPart('bottom.dat', 0, 60, 0, 24, 40, 60))
    model.add(createLDrawBoxPart('left.dat', 0, 20, 0, 24, 20, 40))
    model.add(createLDrawBoxPart('right.dat', 40, 60, 0, 24, 20, 40))

    const contentBox = computeModelContentBox(model)
    const outline = computeProjectedOutline(model, { cellSize: 20, contentBox })

    assert.equal(outline.loops.length, 2)
    const outer = outline.loops.find(loop => !loop.isHole)
    const hole = outline.loops.find(loop => loop.isHole)
    assert.ok(outer)
    assert.ok(hole)
    assert.equal(outer.points.length / 2, 4)
    assert.equal(hole.points.length / 2, 4)
    assert.ok(outer.area > 0)
    assert.ok(hole.area < 0)
    assert.ok(Math.abs(outer.area - 3600) < 1e-6)
    assert.ok(Math.abs(hole.area + 400) < 1e-6)
})

test('computeProjectedOutline: internal studs and detail produce identical loops to bare box (anti-triangle-soup)', () => {
    clearProjectionCache()
    const bareModel = new Group()
    bareModel.add(createLDrawBoxPart('brick-base.dat', 0, 40, 0, 24, 0, 20))
    const bareOutline = computeProjectedOutline(bareModel, {
        cellSize: 20,
        contentBox: computeModelContentBox(bareModel)
    })

    const studdedModel = new Group()
    studdedModel.add(createLDrawBoxPart('brick-base.dat', 0, 40, 0, 24, 0, 20))
    const studGeo = new CylinderGeometry(2.4, 2.4, 4, 16)
    const studMat = new MeshBasicMaterial({ color: 0xcc0000 })
    for (let sx = 0; sx < 4; sx++) {
        for (let sz = 0; sz < 2; sz++) {
            const stud = new Mesh(studGeo, studMat)
            stud.position.set(5 + sx * 10, 26, 5 + sz * 10)
            studdedModel.add(stud)
        }
    }

    const studdedOutline = computeProjectedOutline(studdedModel, {
        cellSize: 20,
        contentBox: computeModelContentBox(studdedModel)
    })

    assert.equal(studdedOutline.loops.length, bareOutline.loops.length)
    assert.deepEqual(
        studdedOutline.loops.map(l => ({ isHole: l.isHole, area: l.area, points: Array.from(l.points) })),
        bareOutline.loops.map(l => ({ isHole: l.isHole, area: l.area, points: Array.from(l.points) }))
    )
    assert.deepEqual(studdedOutline.segments, bareOutline.segments)
})

test('computeProjectedOutline: 45-deg rotated square and 32-segment cylinder simplify cleanly within tolerance', () => {
    clearProjectionCache()
    const rotGroup = new Group()
    const squareMesh = new Mesh(new BoxGeometry(40, 10, 40), new MeshBasicMaterial())
    squareMesh.rotation.y = Math.PI / 4
    rotGroup.add(squareMesh)

    const rotOutline = computeProjectedOutline(rotGroup, {
        cellSize: 20,
        contentBox: computeModelContentBox(rotGroup)
    })
    assert.equal(rotOutline.loops.length, 1)
    assert.equal(rotOutline.loops[0].isHole, false)
    const rotVerts = getLoopVertices(rotOutline.loops[0].points)
    assert.ok(rotVerts.length >= 4 && rotVerts.length <= 8, `Expected <=8 vertices, got ${rotVerts.length}`)

    const halfDiag = 20 * Math.SQRT2
    const diamondCorners: Array<[number, number]> = [
        [halfDiag, 0],
        [0, halfDiag],
        [-halfDiag, 0],
        [0, -halfDiag]
    ]
    for (const [vx, vz] of rotVerts) {
        let minEdgeDist = Infinity
        for (let i = 0; i < 4; i++) {
            const [ax, az] = diamondCorners[i]
            const [bx, bz] = diamondCorners[(i + 1) % 4]
            const d = pointToSegmentDist2D(vx, vz, ax, az, bx, bz)
            if (d < minEdgeDist) minEdgeDist = d
        }
        assert.ok(
            minEdgeDist <= 1.5 * rotOutline.pixelSize,
            `Rotated vertex (${vx}, ${vz}) deviated by ${minEdgeDist} > ${1.5 * rotOutline.pixelSize}`
        )
    }

    // 32-segment cylinder r=10
    const cylGroup = new Group()
    cylGroup.add(new Mesh(new CylinderGeometry(10, 10, 16, 32), new MeshBasicMaterial()))
    const cylOutline = computeProjectedOutline(cylGroup, {
        cellSize: 20,
        contentBox: computeModelContentBox(cylGroup)
    })
    assert.equal(cylOutline.loops.length, 1)
    const cylVerts = getLoopVertices(cylOutline.loops[0].points)
    assert.ok(cylVerts.length >= 8 && cylVerts.length <= 64, `Expected 8..64 vertices, got ${cylVerts.length}`)
    for (const [vx, vz] of cylVerts) {
        const radialErr = Math.abs(Math.hypot(vx, vz) - 10)
        assert.ok(
            radialErr <= cylOutline.pixelSize,
            `Cylinder vertex (${vx}, ${vz}) radial error ${radialErr} > pixelSize ${cylOutline.pixelSize}`
        )
    }
})

test('computeProjectedOutline: nested overhang sub-groups union properly in world XZ', () => {
    clearProjectionCache()
    const root = new Group()
    const lowerGroup = new Group()
    lowerGroup.position.set(10, 0, 10)
    lowerGroup.add(new Mesh(new BoxGeometry(20, 10, 20), new MeshBasicMaterial()))

    const upperGroup = new Group()
    upperGroup.position.set(20, 20, 10)
    upperGroup.add(new Mesh(new BoxGeometry(20, 10, 20), new MeshBasicMaterial()))

    root.add(lowerGroup, upperGroup)
    const outline = computeProjectedOutline(root, {
        cellSize: 20,
        contentBox: computeModelContentBox(root)
    })

    // Union of [0..20]x[0..20] and [10..30]x[0..20] is [0..30]x[0..20] (area = 600, 4 corners)
    assert.equal(outline.loops.length, 1)
    assert.equal(outline.loops[0].points.length / 2, 4)
    assert.ok(Math.abs(outline.loops[0].area - 600) < 1e-6)
})

test('computeProjectedOutline: InstancedMesh union ignores conditional lines, hidden meshes/materials, overlays, helpers & dynamic grids', () => {
    clearProjectionCache()
    const root = new Group()

    const instMesh = new InstancedMesh(new BoxGeometry(20, 10, 20), new MeshBasicMaterial(), 3)
    instMesh.setMatrixAt(0, new Matrix4().makeTranslation(10, 5, 10))
    instMesh.setMatrixAt(1, new Matrix4().makeTranslation(30, 5, 10))
    instMesh.setMatrixAt(2, new Matrix4().makeTranslation(10, 5, 30))
    instMesh.instanceMatrix.needsUpdate = true
    root.add(instMesh)

    // Ignored elements
    const condGeo = new BufferGeometry()
    condGeo.setAttribute('position', new BufferAttribute(new Float32Array([500, 0, 500, 700, 0, 700]), 3))
    const condLines = new LineSegments(condGeo, new LineBasicMaterial())
    ;(condLines as unknown as { isConditionalLine: boolean }).isConditionalLine = true
    root.add(condLines)

    const hiddenMesh = new Mesh(new BoxGeometry(200, 20, 200), new MeshBasicMaterial())
    hiddenMesh.visible = false
    hiddenMesh.position.set(300, 0, 300)
    root.add(hiddenMesh)

    const invisibleMatMesh = new Mesh(new BoxGeometry(200, 20, 200), new MeshBasicMaterial({ opacity: 0, transparent: true }))
    invisibleMatMesh.position.set(-300, 0, -300)
    root.add(invisibleMatMesh)

    const hiddenMatFlagMesh = new Mesh(new BoxGeometry(200, 20, 200), new MeshBasicMaterial({ visible: false }))
    hiddenMatFlagMesh.position.set(0, 0, 300)
    root.add(hiddenMatFlagMesh)

    const femGroup = new Group()
    femGroup.name = FEM_OVERLAY_GROUP_NAME
    femGroup.add(new Mesh(new BoxGeometry(400, 20, 400), new MeshBasicMaterial()))
    root.add(femGroup)

    const boxHelper = new BoxHelper(new Mesh(new BoxGeometry(500, 20, 500)))
    root.add(boxHelper)

    const gridGroup = new Group()
    gridGroup.name = DYNAMIC_GRID_GROUP_NAME
    gridGroup.add(new Mesh(new BoxGeometry(600, 1, 600), new MeshBasicMaterial()))
    root.add(gridGroup)

    // Note: computeModelContentBox ignores overlays/helpers/hidden objects, while we also test invisible materials.
    const box = new Box3(new Vector3(0, 0, 0), new Vector3(40, 10, 40))
    const outline = computeProjectedOutline(root, { cellSize: 20, contentBox: box })

    assert.equal(outline.loops.length, 1)
    assert.equal(outline.loops[0].points.length / 2, 6)
    assert.ok(Math.abs(outline.loops[0].area - 1200) < 1e-6)
})

test('computeProjectedOutline: wireframe-only, points-only, and vertical zero-area planar mesh fallbacks', () => {
    clearProjectionCache()

    // 1. Wireframe-only diagonal segment
    const wireRoot = new Group()
    const wireGeo = new BufferGeometry()
    wireGeo.setAttribute('position', new BufferAttribute(new Float32Array([5, 0, 5, 55, 0, 35]), 3))
    wireRoot.add(new LineSegments(wireGeo, new LineBasicMaterial()))
    const wireOutline = computeProjectedOutline(wireRoot, {
        cellSize: 20,
        contentBox: computeModelContentBox(wireRoot)
    })
    assert.ok(wireOutline.loops.length >= 1)
    assert.ok(wireOutline.segments.length >= 3)

    // 2. Points-only single point
    const ptsRoot = new Group()
    const ptsGeo = new BufferGeometry()
    ptsGeo.setAttribute('position', new BufferAttribute(new Float32Array([10, 0, 30]), 3))
    ptsRoot.add(new Points(ptsGeo, new PointsMaterial()))
    const ptsOutline = computeProjectedOutline(ptsRoot, {
        cellSize: 20,
        contentBox: computeModelContentBox(ptsRoot)
    })
    assert.ok(ptsOutline.loops.length >= 1)
    assert.ok(ptsOutline.segments.length >= 4)

    // 3. Vertical zero-area planar mesh
    const vertRoot = new Group()
    const vertGeo = new BufferGeometry()
    vertGeo.setAttribute('position', new BufferAttribute(new Float32Array([
        0, 0, 0,
        40, 0, 0,
        40, 24, 0,
        0, 0, 0,
        40, 24, 0,
        0, 24, 0
    ]), 3))
    vertRoot.add(new Mesh(vertGeo, new MeshBasicMaterial()))
    const vertOutline = computeProjectedOutline(vertRoot, {
        cellSize: 20,
        contentBox: computeModelContentBox(vertRoot)
    })
    assert.ok(vertOutline.loops.length >= 1)
    assert.ok(vertOutline.segments.length >= 4)
})

test('computeProjectedOutline: 4000-LDU span scales pixelSize within MAX_PROJECTION_PIXELS budget', () => {
    clearProjectionCache()
    const hugeGroup = new Group()
    hugeGroup.add(new Mesh(new BoxGeometry(4000, 20, 4000), new MeshBasicMaterial()))
    const hugeOutline = computeProjectedOutline(hugeGroup, {
        cellSize: 20,
        contentBox: computeModelContentBox(hugeGroup)
    })

    assert.ok(hugeOutline.cols * hugeOutline.rows <= MAX_PROJECTION_PIXELS)
    assert.ok(hugeOutline.pixelSize > 20 / PROJECTION_SUBDIVISIONS)
    assert.equal(hugeOutline.loops.length, 1)

    // Extreme span also triggers degraded flag once subdiv hits 1.
    const extremeOutline = computeProjectedOutline(hugeGroup, {
        cellSize: 20,
        contentBox: new Box3(new Vector3(-20000, 0, -20000), new Vector3(20000, 20, 20000))
    })
    assert.ok(extremeOutline.cols * extremeOutline.rows <= MAX_PROJECTION_PIXELS)
    assert.equal(extremeOutline.stats.degraded, true)
})

test('computeProjectedOutline: per-geometry cache hits across instances, invalidates on pos.needsUpdate, and is deterministic', () => {
    clearProjectionCache()
    const sharedGeo = new BoxGeometry(20, 20, 20)
    const mat = new MeshBasicMaterial()

    const model = new Group()
    const partA = new Mesh(sharedGeo, mat)
    partA.position.set(10, 10, 10)
    const partB = new Mesh(sharedGeo, mat)
    partB.position.set(50, 10, 10)
    model.add(partA, partB)

    const contentBox = computeModelContentBox(model)
    const first = computeProjectedOutline(model, { cellSize: 20, contentBox })
    assert.equal(first.stats.cacheMisses, 1)
    assert.ok(first.stats.cacheHits >= 1)

    // Second call with unchanged geometry hits cache completely.
    const second = computeProjectedOutline(model, { cellSize: 20, contentBox })
    assert.equal(second.stats.cacheMisses, 0)
    assert.equal(second.stats.cacheHits, 2)
    assert.deepEqual(second.segments, first.segments)

    // Mutate position buffer version -> triggers cache miss once, then hits for sibling & subsequent call.
    const posAttr = sharedGeo.getAttribute('position') as BufferAttribute
    posAttr.needsUpdate = true
    const afterUpdate = computeProjectedOutline(model, { cellSize: 20, contentBox })
    assert.equal(afterUpdate.stats.cacheMisses, 1)
    assert.ok(afterUpdate.stats.cacheHits >= 1)

    const afterUpdateRepeat = computeProjectedOutline(model, { cellSize: 20, contentBox })
    assert.equal(afterUpdateRepeat.stats.cacheMisses, 0)
    assert.deepEqual(afterUpdateRepeat.segments, afterUpdate.segments)

    // Compare cached vs uncached output determinism
    const uncached = computeProjectedOutline(model, { cellSize: 20, contentBox, useCache: false })
    assert.deepEqual(uncached.segments, first.segments)
})
