import * as assert from 'node:assert/strict'
import { test } from 'node:test'

import {
    BoxGeometry,
    BufferAttribute,
    Color,
    Group,
    InstancedMesh,
    InterleavedBufferAttribute,
    LineBasicMaterial,
    LineSegments,
    Matrix4,
    Mesh,
    MeshBasicMaterial,
    MeshStandardMaterial,
    Object3D,
    Raycaster,
    Vector2,
    Vector3
} from 'three'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'

import { FemPartInput, FemSimulationResult, runFemSimulation } from 'productboard-fem'
import { CustomLDrawSubmodel, populateCustomLDrawGroup } from 'productboard-ldraw'

import { collectObjectPathsByIds } from '../src/scripts/functions/editor'
import {
    computeSurfaceNormalAngles,
    createFemOverlay,
    DEFAULT_FEM_COLOR_MODE,
    extractQuadEdgeTopology,
    FEM_MAIN_GRID_LINES_NAME,
    FEM_OVERLAY_GROUP_NAME,
    FEM_STUD_MARKERS_GROUP_NAME,
    FEM_SUBDIVISION_LINES_NAME,
    FEM_SURFACE_MESH_NAME,
    femPositionToLdrawLdu,
    normalizeScalarField
} from '../src/scripts/functions/femOverlay'
import { extractFemPartsFromModelGroup, FEM_COLOR_MODES } from '../src/scripts/hooks/useFemSimulation'

const IDENTITY_ORIENTATION = [
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    0, 0, 0, 1
]

function buildMockModelGroup(partIds: string[]): {
    model: Group
    brickMeshMat: MeshStandardMaterial
    brickLineMat: LineBasicMaterial
} {
    const model = new Group()
    const brickMeshMat = new MeshStandardMaterial({ color: 0xcc0000 })
    brickMeshMat.userData['code'] = '4'
    const brickLineMat = new LineBasicMaterial({ color: 0x000000 })
    brickLineMat.userData['code'] = '4'

    for (const id of partIds) {
        const partGroup = new Group()
        partGroup.name = '3001.dat'
        partGroup.userData['id'] = id
        const mesh = new Mesh(new BoxGeometry(10, 10, 10), brickMeshMat)
        const lines = new LineSegments(new BoxGeometry(10, 10, 10), brickLineMat)
        partGroup.add(mesh)
        partGroup.add(lines)
        model.add(partGroup)
    }
    return { model, brickMeshMat, brickLineMat }
}

function findOverlayChild(group: Group, name: string): Object3D | undefined {
    let found: Object3D | undefined
    group.traverse(obj => {
        if (obj.name === name) {
            found = obj
        }
    })
    return found
}

function readInterleavedPairBuffer(geometry: LineSegmentsGeometry, attributeName: string): Float32Array {
    const attr = geometry.getAttribute(attributeName) as InterleavedBufferAttribute | undefined
    assert.ok(attr, `Missing attribute ${attributeName}`)
    return attr.data.array as Float32Array
}

function assertColorClose(actualR: number, actualG: number, actualB: number, expected: Color, label: string): void {
    assert.ok(Math.abs(actualR - expected.r) < 1e-4, `${label} r=${actualR} expected=${expected.r}`)
    assert.ok(Math.abs(actualG - expected.g) < 1e-4, `${label} g=${actualG} expected=${expected.g}`)
    assert.ok(Math.abs(actualB - expected.b) < 1e-4, `${label} b=${actualB} expected=${expected.b}`)
}

function buildCantileverBridgeParts(): FemPartInput[] {
    return [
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
}

test('computeSurfaceNormalAngles produces 0 on flat interior, 2/3 on 90° edges, and 1.0 on 3-face corners', () => {
    const brickRes = runFemSimulation({
        parts: [{ id: 'b1', name: '3001.dat', position: { x: 0, y: -24, z: 0 }, orientation: IDENTITY_ORIENTATION }],
        gravityScale: 0
    })

    const { positions, quads } = brickRes.surface
    const vertexCount = Math.floor(positions.length / 3)
    const stats = computeSurfaceNormalAngles(positions, quads)

    assert.equal(stats.angleAvg.length, vertexCount)
    assert.equal(stats.angleRelative.length, vertexCount)
    assert.ok(Math.abs(stats.angleMin) < 1e-6)
    assert.ok(Math.abs(stats.angleMax - Math.PI / 2) < 1e-5, `angleMax=${stats.angleMax}`)

    let interiorCount = 0
    let edgeCount = 0
    let cornerCount = 0

    for (let v = 0; v < vertexCount; v++) {
        const rel = stats.angleRelative[v] ?? -1
        if (Math.abs(rel) < 1e-5) {
            interiorCount++
        } else if (Math.abs(rel - 2 / 3) < 1e-4) {
            edgeCount++
        } else if (Math.abs(rel - 1.0) < 1e-5) {
            cornerCount++
        } else {
            assert.fail(`Unexpected angleRelative=${rel} at vertex ${v}`)
        }
    }

    // 2x4x3 brick (nx=8, ny=4, nz=3): 8 corners, 4*(7+3+2)=48 edge vertices, 138-8-48=82 flat interior vertices
    assert.equal(cornerCount, 8)
    assert.equal(edgeCount, 48)
    assert.equal(interiorCount, 82)
})

test('extractQuadEdgeTopology deduplicates quad edges without diagonals and keeps dimz=1 plate side edges in subdivision', () => {
    // 1. Standard 3001.dat brick (nx=8, ny=4, nz=3 -> 136 quads, 272 edges = 60 main + 212 subdivision)
    const brickRes = runFemSimulation({
        parts: [{ id: 'b1', name: '3001.dat', position: { x: 0, y: -24, z: 0 }, orientation: IDENTITY_ORIENTATION }],
        gravityScale: 0
    })
    const brickPos = brickRes.surface.positions
    const brickQuads = brickRes.surface.quads
    const brickStats = computeSurfaceNormalAngles(brickPos, brickQuads)
    const brickTopo = extractQuadEdgeTopology(brickQuads, brickStats.quadNormals, brickPos.length / 3)

    assert.equal(brickTopo.mainEdges.length / 2, 60)
    assert.equal(brickTopo.subdivisionEdges.length / 2, 212)

    const seenPairs = new Set<string>()
    const verifyAxisAlignedNoDiagonals = (edges: Uint32Array): void => {
        for (let i = 0; i < edges.length; i += 2) {
            const a = edges[i]
            const b = edges[i + 1]
            assert.ok(a !== undefined && b !== undefined && a !== b)
            const key = a < b ? `${a}:${b}` : `${b}:${a}`
            assert.equal(seenPairs.has(key), false, `Duplicate edge ${key}`)
            seenPairs.add(key)

            const dx = Math.abs((brickPos[a * 3] ?? 0) - (brickPos[b * 3] ?? 0))
            const dy = Math.abs((brickPos[a * 3 + 1] ?? 0) - (brickPos[b * 3 + 1] ?? 0))
            const dz = Math.abs((brickPos[a * 3 + 2] ?? 0) - (brickPos[b * 3 + 2] ?? 0))
            const nonZeroAxes = (dx > 1e-4 ? 1 : 0) + (dy > 1e-4 ? 1 : 0) + (dz > 1e-4 ? 1 : 0)
            assert.equal(nonZeroAxes, 1, `Edge ${key} is diagonal: (${dx}, ${dy}, ${dz})`)
        }
    }
    verifyAxisAlignedNoDiagonals(brickTopo.mainEdges)
    verifyAxisAlignedNoDiagonals(brickTopo.subdivisionEdges)

    // 2. Flat 3031.dat 4x4 plate (nx=8, ny=8, nz=1):
    // Vertical interior edges along the 4 side walls connect two angleRelative > 0 nodes yet have coplanar adjacent quads.
    const plateRes = runFemSimulation({
        parts: [{ id: 'plate', name: '3031.dat', position: { x: 0, y: -8, z: 0 }, orientation: IDENTITY_ORIENTATION }],
        gravityScale: 0
    })
    const platePos = plateRes.surface.positions
    const plateQuads = plateRes.surface.quads
    const plateStats = computeSurfaceNormalAngles(platePos, plateQuads)
    const plateTopo = extractQuadEdgeTopology(plateQuads, plateStats.quadNormals, platePos.length / 3)

    // Main edges on 8x8x1 cuboid: 4*(8 + 8 + 1) = 68; Subdivision: 2*(7*8 + 8*7) + 4*(7) = 252
    assert.equal(plateTopo.mainEdges.length / 2, 68)
    assert.equal(plateTopo.subdivisionEdges.length / 2, 252)

    let verticalSubdivisionCount = 0
    for (let i = 0; i < plateTopo.subdivisionEdges.length; i += 2) {
        const a = plateTopo.subdivisionEdges[i]
        const b = plateTopo.subdivisionEdges[i + 1]
        assert.ok(a !== undefined && b !== undefined)
        const dz = Math.abs((platePos[a * 3 + 2] ?? 0) - (platePos[b * 3 + 2] ?? 0))
        if (dz > 1.0) {
            verticalSubdivisionCount++
            assert.ok((plateStats.angleRelative[a] ?? 0) > 0)
            assert.ok((plateStats.angleRelative[b] ?? 0) > 0)
        }
    }
    assert.equal(verticalSubdivisionCount, 28)
})

test('createFemOverlay renders Python unlit colors, LineSegments2 layers, mode switching, warp sync, and safe disposal', () => {
    assert.equal(DEFAULT_FEM_COLOR_MODE, 'traffic')
    assert.deepEqual(
        FEM_COLOR_MODES.map(m => m.id),
        ['traffic', 'displacement', 'stress']
    )

    // Zero-load edge case: displacementRelative must be 0 -> deep blue (0, 0, 0.5) sRGB -> linear
    const zeroLoadRes = runFemSimulation({
        parts: [{ id: 'z1', name: '3001.dat', position: { x: 0, y: -24, z: 0 }, orientation: IDENTITY_ORIENTATION }],
        gravityScale: 0
    })
    const zeroModelWrap = buildMockModelGroup(['z1'])
    const zeroHandle = createFemOverlay(zeroModelWrap.model, zeroLoadRes, { colorMode: 'displacement' })
    const zeroSurface = findOverlayChild(zeroHandle.group, FEM_SURFACE_MESH_NAME) as Mesh
    assert.ok(zeroSurface)
    const zeroColorAttr = zeroSurface.geometry.getAttribute('color') as BufferAttribute
    const expectedZeroSurf = new Color().setRGB(0, 0, 0.5).convertSRGBToLinear()
    assertColorClose(
        zeroColorAttr.getX(0),
        zeroColorAttr.getY(0),
        zeroColorAttr.getZ(0),
        expectedZeroSurf,
        'zero-load surface'
    )
    zeroHandle.dispose()

    // 13-part Cantilever6Elem bridge model (equivalent to leovr-fea.png)
    const bridgeParts = buildCantileverBridgeParts()
    const bridgeRes: FemSimulationResult = runFemSimulation({
        parts: bridgeParts,
        gravityScale: 100.0
    })
    const { model, brickMeshMat, brickLineMat } = buildMockModelGroup(bridgeParts.map(p => p.id))
    const defaultTrafficHandle = createFemOverlay(model, bridgeRes, {
        warpScale: 20,
        ghostMode: true,
        showOverlay: true
    })
    const defaultMainLines = findOverlayChild(defaultTrafficHandle.group, FEM_MAIN_GRID_LINES_NAME) as LineSegments2
    assert.ok(defaultMainLines)
    const defaultTrafficMainColors = readInterleavedPairBuffer(defaultMainLines.geometry as LineSegmentsGeometry, 'instanceColorStart')
    assertColorClose(
        defaultTrafficMainColors[0] ?? 0,
        defaultTrafficMainColors[1] ?? 0,
        defaultTrafficMainColors[2] ?? 0,
        new Color(0x0f172a).convertSRGBToLinear(),
        'default traffic main gridline'
    )
    defaultTrafficHandle.setSupportHintVisible(true)
    defaultTrafficHandle.dispose()

    const handle = createFemOverlay(model, bridgeRes, {
        warpScale: 20,
        ghostMode: true,
        showOverlay: true,
        colorMode: 'displacement'
    })

    const surfaceMesh = findOverlayChild(handle.group, FEM_SURFACE_MESH_NAME) as Mesh
    const subLines = findOverlayChild(handle.group, FEM_SUBDIVISION_LINES_NAME) as LineSegments2
    const mainLines = findOverlayChild(handle.group, FEM_MAIN_GRID_LINES_NAME) as LineSegments2

    assert.ok(surfaceMesh, 'Expected surface mesh')
    assert.ok(subLines && subLines instanceof LineSegments2, 'Expected LineSegments2 for subdivision lines')
    assert.ok(mainLines && mainLines instanceof LineSegments2, 'Expected LineSegments2 for main grid lines')

    assert.ok(surfaceMesh.material instanceof MeshBasicMaterial)
    assert.equal(surfaceMesh.material.vertexColors, true)
    assert.equal(surfaceMesh.material.toneMapped, false)
    assert.equal(surfaceMesh.material.polygonOffset, true)

    assert.ok(subLines.material instanceof LineMaterial)
    assert.ok(mainLines.material instanceof LineMaterial)
    assert.equal(subLines.material.toneMapped, false)
    assert.equal(mainLines.material.toneMapped, false)
    assert.ok(mainLines.material.linewidth > subLines.material.linewidth)

    // Verify onBeforeRender resolution sync on both LineSegments2 layers
    const mockRenderer = {
        getSize: (target: Vector2) => target.set(1600, 900)
    }
    subLines.onBeforeRender(
        mockRenderer as never,
        null as never,
        null as never,
        subLines.geometry,
        subLines.material,
        null as never
    )
    assert.equal(subLines.material.resolution.x, 1600)
    assert.equal(subLines.material.resolution.y, 900)

    mainLines.onBeforeRender(
        mockRenderer as never,
        null as never,
        null as never,
        mainLines.geometry,
        mainLines.material,
        null as never
    )
    assert.equal(mainLines.material.resolution.x, 1600)
    assert.equal(mainLines.material.resolution.y, 900)

    // Verify raycast immunity and overlay markers
    assert.equal(handle.group.userData['isFemOverlay'], true)
    assert.equal(surfaceMesh.userData['isFemOverlay'], true)
    assert.equal(subLines.userData['isFemOverlay'], true)
    assert.equal(mainLines.userData['isFemOverlay'], true)
    const raycaster = new Raycaster(new Vector3(0, 500, 0), new Vector3(0, -1, 0))
    assert.equal(raycaster.intersectObject(handle.group, true).length, 0)

    // Verify exact Python surface (colorScale=0.5) and line (colorScale=1.0) colors
    const { positions, displacements, vonMisesMpa, quads } = bridgeRes.surface
    const vertexCount = Math.floor(positions.length / 3)
    const dispMag = new Float32Array(vertexCount)
    const vmVals = new Float32Array(vertexCount)
    for (let v = 0; v < vertexCount; v++) {
        dispMag[v] = Math.hypot(
            displacements[v * 3] ?? 0,
            displacements[v * 3 + 1] ?? 0,
            displacements[v * 3 + 2] ?? 0
        )
        vmVals[v] = vonMisesMpa[v] ?? 0
    }
    const dispNorm = normalizeScalarField(dispMag)
    const stressNorm = normalizeScalarField(vmVals)
    const stats = computeSurfaceNormalAngles(positions, quads)
    const topo = extractQuadEdgeTopology(quads, stats.quadNormals, vertexCount)

    let maxDispVertex = 0
    for (let v = 1; v < vertexCount; v++) {
        if ((dispNorm[v] ?? 0) > (dispNorm[maxDispVertex] ?? 0)) {
            maxDispVertex = v
        }
    }
    const surfColors = surfaceMesh.geometry.getAttribute('color') as BufferAttribute
    const peakT = dispNorm[maxDispVertex] ?? 0
    const expectedPeakSurf = new Color().setRGB(peakT * 0.5, 0, (1 - peakT) * 0.5).convertSRGBToLinear()
    assertColorClose(
        surfColors.getX(maxDispVertex),
        surfColors.getY(maxDispVertex),
        surfColors.getZ(maxDispVertex),
        expectedPeakSurf,
        'peak displacement surface'
    )

    const mainLineColors = readInterleavedPairBuffer(mainLines.geometry as LineSegmentsGeometry, 'instanceColorStart')
    const firstMainEdgeA = topo.mainEdges[0] ?? 0
    const mainT = dispNorm[firstMainEdgeA] ?? 0
    const mainG = stats.angleRelative[firstMainEdgeA] ?? 0
    const expectedMainLine = new Color().setRGB(mainT, mainG, 1 - mainT).convertSRGBToLinear()
    assertColorClose(
        mainLineColors[0] ?? 0,
        mainLineColors[1] ?? 0,
        mainLineColors[2] ?? 0,
        expectedMainLine,
        'main gridline displacement'
    )

    // Switch to 'stress' and verify in-place updates
    handle.setColorMode('stress')
    let maxStressVertex = 0
    for (let v = 1; v < vertexCount; v++) {
        if ((stressNorm[v] ?? 0) > (stressNorm[maxStressVertex] ?? 0)) {
            maxStressVertex = v
        }
    }
    const stressPeakT = stressNorm[maxStressVertex] ?? 0
    const expectedStressSurf = new Color().setRGB(stressPeakT * 0.5, 0, (1 - stressPeakT) * 0.5).convertSRGBToLinear()
    assertColorClose(
        surfColors.getX(maxStressVertex),
        surfColors.getY(maxStressVertex),
        surfColors.getZ(maxStressVertex),
        expectedStressSurf,
        'peak stress surface'
    )

    // Switch to 'traffic' and verify main gridlines use #0f172a
    handle.setColorMode('traffic')
    const expectedTrafficMain = new Color(0x0f172a).convertSRGBToLinear()
    assertColorClose(
        mainLineColors[0] ?? 0,
        mainLineColors[1] ?? 0,
        mainLineColors[2] ?? 0,
        expectedTrafficMain,
        'traffic main gridline'
    )

    // Switch back to 'displacement' and verify colors restore cleanly
    handle.setColorMode('displacement')
    assertColorClose(
        surfColors.getX(maxDispVertex),
        surfColors.getY(maxDispVertex),
        surfColors.getZ(maxDispVertex),
        expectedPeakSurf,
        'round-trip displacement surface'
    )
    assertColorClose(
        mainLineColors[0] ?? 0,
        mainLineColors[1] ?? 0,
        mainLineColors[2] ?? 0,
        expectedMainLine,
        'round-trip displacement main gridline'
    )

    // Toggling visibility off restores brick materials, toggling back on re-enables ghosting
    const firstPartMesh = (model.children[0] as Group).children[0] as Mesh
    handle.setVisible(false)
    assert.equal(handle.group.visible, false)
    assert.equal(firstPartMesh.material, brickMeshMat)
    handle.setVisible(true)
    assert.equal(handle.group.visible, true)
    assert.notEqual(firstPartMesh.material, brickMeshMat)

    // Verify updateWarpScale updates surface + line layers synchronously
    const firstSubEdgeA = topo.subdivisionEdges[0] ?? 0
    const subPosBefore = Array.from(readInterleavedPairBuffer(subLines.geometry as LineSegmentsGeometry, 'instanceStart').slice(0, 3))
    const surfPosAttr = surfaceMesh.geometry.getAttribute('position') as BufferAttribute
    assert.ok(Math.abs(surfPosAttr.getX(firstSubEdgeA) - (subPosBefore[0] ?? 0)) < 1e-4)
    assert.ok(Math.abs(surfPosAttr.getY(firstSubEdgeA) - (subPosBefore[1] ?? 0)) < 1e-4)
    assert.ok(Math.abs(surfPosAttr.getZ(firstSubEdgeA) - (subPosBefore[2] ?? 0)) < 1e-4)

    handle.updateWarpScale(45)
    const subPosAfter = Array.from(readInterleavedPairBuffer(subLines.geometry as LineSegmentsGeometry, 'instanceStart').slice(0, 3))
    const [bx, by, bz] = femPositionToLdrawLdu(
        positions[firstSubEdgeA * 3] ?? 0,
        positions[firstSubEdgeA * 3 + 1] ?? 0,
        positions[firstSubEdgeA * 3 + 2] ?? 0
    )
    const [dx, dy, dz] = femPositionToLdrawLdu(
        displacements[firstSubEdgeA * 3] ?? 0,
        displacements[firstSubEdgeA * 3 + 1] ?? 0,
        displacements[firstSubEdgeA * 3 + 2] ?? 0
    )
    assert.ok(Math.abs((subPosAfter[0] ?? 0) - (bx + 45 * dx)) < 1e-3)
    assert.ok(Math.abs((subPosAfter[1] ?? 0) - (by + 45 * dy)) < 1e-3)
    assert.ok(Math.abs((subPosAfter[2] ?? 0) - (bz + 45 * dz)) < 1e-3)
    assert.ok(Math.abs(surfPosAttr.getY(firstSubEdgeA) - (subPosAfter[1] ?? 0)) < 1e-4)

    // Track dispose() calls on all overlay geometries & materials (including LineSegments2)
    let expectedDisposals = 0
    let disposedCount = 0
    const disposedLayerNames = new Set<string>()
    handle.group.traverse(obj => {
        if (obj instanceof Mesh || obj instanceof LineSegments || obj instanceof LineSegments2) {
            expectedDisposals++
            const origGeoDispose = obj.geometry.dispose.bind(obj.geometry)
            obj.geometry.dispose = () => {
                disposedCount++
                disposedLayerNames.add(obj.name)
                origGeoDispose()
            }
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
            for (const mat of mats) {
                expectedDisposals++
                const origMatDispose = mat.dispose.bind(mat)
                mat.dispose = () => {
                    disposedCount++
                    origMatDispose()
                }
            }
        }
    })

    // Ghost materials must be active before dispose, and restored to exact original materials after dispose
    const firstBrickGroup = model.children[0] as Group
    assert.notEqual((firstBrickGroup.children[0] as Mesh).material, brickMeshMat)
    assert.notEqual((firstBrickGroup.children[1] as LineSegments).material, brickLineMat)

    handle.dispose()

    assert.equal(model.getObjectByName(FEM_OVERLAY_GROUP_NAME), undefined)
    assert.equal((firstBrickGroup.children[0] as Mesh).material, brickMeshMat)
    assert.equal((firstBrickGroup.children[1] as LineSegments).material, brickLineMat)
    assert.ok(expectedDisposals >= 6)
    assert.equal(disposedCount, expectedDisposals)
    assert.ok(disposedLayerNames.has(FEM_SURFACE_MESH_NAME))
    assert.ok(disposedLayerNames.has(FEM_SUBDIVISION_LINES_NAME))
    assert.ok(disposedLayerNames.has(FEM_MAIN_GRID_LINES_NAME))
})

test('updateWarpScale moves overloaded studMarkers synchronously with surface and gridlines', () => {
    const offsetRes = runFemSimulation({
        parts: [
            { id: 'bot', name: '3001.dat', position: { x: 0, y: -24, z: 0 }, orientation: IDENTITY_ORIENTATION },
            { id: 'top', name: '3001.dat', position: { x: 40, y: -48, z: 0 }, orientation: IDENTITY_ORIENTATION }
        ],
        gravityScale: 0,
        maxNubForceN: 5.0,
        loads: [{ partId: 'top', fx: 0, fy: 0, fz: -20.0, distribution: 'top_surface' }]
    })
    assert.ok(offsetRes.summary.overloadedStudCount > 0)

    const { model } = buildMockModelGroup(['bot', 'top'])
    const handle = createFemOverlay(model, offsetRes, { warpScale: 10 })
    const markersGroup = findOverlayChild(handle.group, FEM_STUD_MARKERS_GROUP_NAME) as Group
    assert.ok(markersGroup)
    const outerMarkers = findOverlayChild(markersGroup, 'fem_stud_marker_outer') as InstancedMesh
    assert.ok(outerMarkers)

    const m0 = new Matrix4()
    const m1 = new Matrix4()
    outerMarkers.getMatrixAt(0, m0)
    const pos0 = new Vector3().setFromMatrixPosition(m0)

    handle.updateWarpScale(50)
    outerMarkers.getMatrixAt(0, m1)
    const pos1 = new Vector3().setFromMatrixPosition(m1)
    assert.ok(pos1.distanceTo(pos0) > 1e-4, 'Expected stud marker to move when warpScale increases')

    handle.dispose()
})

test('T8: collectObjectPathsByIds distinguishes instance mode (single path, no cross-instance fallback) vs document mode (all instances)', () => {
    const protoWrapper = new Group()
    const protoBrick = new Group()
    protoBrick.name = '3001.dat'
    const mat = new MeshStandardMaterial({ color: 0xcc0000 })
    mat.userData['code'] = '4'
    protoBrick.add(new Mesh(new BoxGeometry(20, 24, 40), mat))
    protoWrapper.add(protoBrick)

    const prototypes = new Map<string, Group>([['4::3001.dat', protoWrapper]])
    const submodelMap = new Map<string, CustomLDrawSubmodel>([
        [
            'wheel.ldr',
            {
                name: 'wheel.ldr',
                parts: [
                    {
                        id: 'c1',
                        name: '3001.dat',
                        color: '4',
                        position: { x: 0, y: 0, z: 0 },
                        orientation: [...IDENTITY_ORIENTATION]
                    },
                    {
                        id: 'c2',
                        name: '3001.dat',
                        color: '4',
                        position: { x: 40, y: 0, z: 0 },
                        orientation: [...IDENTITY_ORIENTATION]
                    }
                ]
            }
        ]
    ])
    const model = new Group()
    populateCustomLDrawGroup(
        model,
        [
            {
                id: 'A',
                name: 'wheel.ldr',
                submodel: 'wheel.ldr',
                color: '16',
                position: { x: 0, y: 0, z: 0 },
                orientation: [...IDENTITY_ORIENTATION]
            },
            {
                id: 'B',
                name: 'wheel.ldr',
                submodel: 'wheel.ldr',
                color: '16',
                position: { x: 100, y: 0, z: 0 },
                orientation: [...IDENTITY_ORIENTATION]
            }
        ],
        submodelMap,
        prototypes,
        new Set<string>()
    )

    assert.deepEqual(collectObjectPathsByIds(model, ['B/c1'], 'instance'), ['0-1-0'])
    assert.deepEqual(collectObjectPathsByIds(model, ['B/c1#2'], 'instance'), ['0-1-0'])
    assert.deepEqual(collectObjectPathsByIds(model, ['B/deleted'], 'instance'), [])
    assert.deepEqual(collectObjectPathsByIds(model, ['c1'], 'instance'), ['0-0-0'])
    assert.deepEqual(collectObjectPathsByIds(model, ['c1'], 'document'), ['0-0-0', '0-1-0'])
})

test('T9: extractFemPartsFromModelGroup produces byte-identical FEM part IDs for instance-scoped IDs and legacy plain child IDs', () => {
    const buildSubmodelFemScene = (scopedIds: boolean): Group => {
        const model = new Group()
        const brickMeshMat = new MeshStandardMaterial({ color: 0xcc0000 })
        brickMeshMat.userData['code'] = '4'

        const addAssembly = (rootId: string, xOffset: number) => {
            const outer = new Group()
            outer.name = 'outer.ldr'
            outer.userData['id'] = rootId
            outer.userData['isSubmodel'] = true
            outer.position.set(xOffset, 0, 0)

            const inner = new Group()
            inner.name = 'wheel.ldr'
            inner.userData['id'] = scopedIds ? `${rootId}/inner` : 'inner'
            inner.userData['isSubmodel'] = true
            inner.position.set(10, 0, 0)

            const brick = new Group()
            brick.name = '3001.dat'
            brick.userData['id'] = scopedIds ? `${rootId}/inner/c1` : 'c1'
            brick.position.set(0, -24, 0)
            brick.add(new Mesh(new BoxGeometry(20, 24, 40), brickMeshMat))

            inner.add(brick)
            outer.add(inner)
            model.add(outer)
        }

        addAssembly('A', 0)
        addAssembly('B', 100)
        return model
    }

    const legacyFem = extractFemPartsFromModelGroup(buildSubmodelFemScene(false))
    const scopedFem = extractFemPartsFromModelGroup(buildSubmodelFemScene(true))

    assert.deepEqual(
        scopedFem.parts.map(p => p.id),
        ['A/inner/c1', 'B/inner/c1']
    )
    assert.deepEqual(scopedFem.parts, legacyFem.parts)
    assert.deepEqual(scopedFem.descriptors, legacyFem.descriptors)
})
