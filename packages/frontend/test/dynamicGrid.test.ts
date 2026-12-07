import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as path from 'node:path'
import test from 'node:test'

import {
    Box3,
    BoxGeometry,
    BufferAttribute,
    BufferGeometry,
    Color,
    Group,
    InstancedMesh,
    LineBasicMaterial,
    LineSegments,
    Matrix4,
    Mesh,
    MeshBasicMaterial,
    Points,
    PointsMaterial,
    Raycaster,
    Vector3
} from 'three'

import { FEM_OVERLAY_GROUP_NAME } from '../src/scripts/functions/femOverlay'
import {
    computeModelContentBox,
    DARK_EDITOR_GRID_OPACITY,
    EDITOR_GRID_OPACITY,
    EDITOR_GRID_Y_OFFSET,
    isIgnoredFramingObject
} from '../src/scripts/functions/modelFraming'
import {
    buildDynamicGridGroup,
    CELL_BBOX,
    CELL_FOOTPRINT_CONTOUR,
    CELL_FOOTPRINT_INTERIOR,
    computeDynamicGridSpec,
    DEFAULT_LDRAW_CELL_SIZE,
    disposeDynamicGridGroup,
    DYNAMIC_GRID_BBOX_CELLS_NAME,
    DYNAMIC_GRID_BBOX_OUTLINE_NAME,
    DYNAMIC_GRID_CONTOUR_OUTLINE_NAME,
    DYNAMIC_GRID_FOOTPRINT_CONTOUR_NAME,
    DYNAMIC_GRID_FOOTPRINT_INTERIOR_NAME,
    DYNAMIC_GRID_GROUP_NAME,
    DYNAMIC_GRID_LINES_NAME,
    getDynamicGridOpacities,
    getDynamicGridPalette,
    isDynamicGridObject
} from '../src/scripts/functions/modelGrid'
import { isIgnoredDiffObject } from '../src/scripts/functions/modelTreeDiff'
import { traversePartNodes } from '../src/scripts/functions/partClone'

function resolveRepoRoot(): string {
    const candidates = [
        path.resolve(__dirname, '..', '..', '..', '..', '..'),
        path.resolve(__dirname, '..', '..', '..'),
        path.resolve(__dirname, '..', '..')
    ]
    for (const candidate of candidates) {
        if (fs.existsSync(path.join(candidate, 'packages', 'frontend', 'src', 'scripts', 'components', 'widgets', 'ModelView3D.tsx'))) {
            return candidate
        }
    }
    throw new Error(`Could not locate repository root from ${__dirname}`)
}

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

test('computeDynamicGridSpec: empty, null, and helper-only scenes fall back to symmetric default 240x240 grid', () => {
    const emptySpec = computeDynamicGridSpec(null, { gridWorldY: 16 })
    assert.equal(emptySpec.isEmpty, true)
    assert.equal(emptySpec.cellSize, DEFAULT_LDRAW_CELL_SIZE)
    assert.equal(emptySpec.worldY, 16)
    assert.equal(emptySpec.gridMinX, -120)
    assert.equal(emptySpec.gridMaxX, 120)
    assert.equal(emptySpec.gridMinZ, -120)
    assert.equal(emptySpec.gridMaxZ, 120)
    assert.equal(emptySpec.cols, 12)
    assert.equal(emptySpec.rows, 12)
    assert.equal(emptySpec.bboxCells.length, 0)
    assert.equal(emptySpec.footprintCells.length, 0)

    const root = new Group()
    root.rotation.x = Math.PI
    const femOverlay = new Group()
    femOverlay.name = FEM_OVERLAY_GROUP_NAME
    femOverlay.add(new Mesh(new BoxGeometry(400, 400, 400), new MeshBasicMaterial()))
    root.add(femOverlay)

    const hiddenPart = createLDrawBoxPart('3001.dat', 0, 100, 0, 24, 0, 100)
    hiddenPart.visible = false
    root.add(hiddenPart)

    const helperOnlySpec = computeDynamicGridSpec(root)
    assert.equal(helperOnlySpec.isEmpty, true)
    assert.equal(helperOnlySpec.isLDraw, true)
    assert.equal(helperOnlySpec.worldY, 0)
})

test('computeDynamicGridSpec: off-origin LDraw model aligns to 20-LDU grid lines with exact +2 cell padding and no edge spillover', () => {
    const model = new Group()
    model.rotation.x = Math.PI
    // In local LDraw space with rotation.x = PI: local Z -> world -Z, local Y -> world -Y.
    // Place brick spanning world x:[100..140], world z:[-80..-60] (2x1 cells at off-origin).
    const part = createLDrawBoxPart('3003.dat', 100, 140, -24, 0, 60, 80, true)
    model.add(part)

    // Add conditional line far outside; must be completely ignored.
    const condGeo = new BufferGeometry()
    condGeo.setAttribute('position', new BufferAttribute(new Float32Array([500, 0, 500, 700, 0, 700]), 3))
    const condLines = new LineSegments(condGeo, new LineBasicMaterial({ color: 0x000000 }))
    ;(condLines as unknown as { isConditionalLine: boolean }).isConditionalLine = true
    model.add(condLines)

    const spec = computeDynamicGridSpec(model, { gridWorldY: 0 })
    assert.equal(spec.isEmpty, false)
    assert.equal(spec.isLDraw, true)
    assert.equal(spec.cellSize, 20)
    assert.equal(spec.paddingCells, 2)
    assert.equal(spec.yOffset, EDITOR_GRID_Y_OFFSET)

    // BBox snapped to [5..7) in X ([100..140]) and [-4..-3) in Z ([-80..-60])
    assert.equal(spec.snapMinCellX, 5)
    assert.equal(spec.snapMaxCellX, 7)
    assert.equal(spec.snapMinCellZ, -4)
    assert.equal(spec.snapMaxCellZ, -3)

    // +2 cells padding each side => [3..9) in X ([60..180]) and [-6..-1) in Z ([-120..-20])
    assert.equal(spec.gridMinCellX, 3)
    assert.equal(spec.gridMaxCellX, 9)
    assert.equal(spec.gridMinCellZ, -6)
    assert.equal(spec.gridMaxCellZ, -1)
    assert.equal(spec.gridMinX, 60)
    assert.equal(spec.gridMaxX, 180)
    assert.equal(spec.gridMinZ, -120)
    assert.equal(spec.gridMaxZ, -20)
    assert.equal(spec.cols, 6)
    assert.equal(spec.rows, 5)

    // Exactly 2x1 footprint cells, 0 bboxOnly cells, no false neighbor spillover
    assert.equal(spec.bboxCells.length, 2)
    assert.equal(spec.footprintCells.length, 2)
    assert.equal(spec.bboxOnlyCells.length, 0)
    assert.deepEqual(
        spec.footprintCells.map(c => [c.cellX, c.cellZ]),
        [[5, -4], [6, -4]]
    )

    // Single 1x1 brick at [0..20] x [0..20] with edges must occupy strictly 1 cell (0,0)
    const singleBrickModel = new Group()
    singleBrickModel.rotation.x = Math.PI
    singleBrickModel.add(createLDrawBoxPart('3005.dat', 0, 20, -24, 0, -20, 0, true))
    const singleSpec = computeDynamicGridSpec(singleBrickModel, { gridWorldY: 0 })
    assert.equal(singleSpec.footprintCells.length, 1)
    assert.deepEqual([singleSpec.footprintCells[0].cellX, singleSpec.footprintCells[0].cellZ], [0, 0])
    assert.equal(singleSpec.cols, 5)
    assert.equal(singleSpec.rows, 5)
})

test('computeDynamicGridSpec: distinguishes L-shape, hollow O-ring, solid 4x4 interior vs contour, and diagonal triangle SAT', () => {
    // 1. L-shape spanning [0..60] x [0..60] (5 occupied cells, 4 empty bbox corner cells)
    const lModel = new Group()
    lModel.add(createLDrawBoxPart('arm-z.dat', 0, 20, 0, 24, 0, 60, true))
    lModel.add(createLDrawBoxPart('arm-x.dat', 20, 60, 0, 24, 0, 20, true))

    const lSpec = computeDynamicGridSpec(lModel, { isLDraw: true, gridWorldY: 0 })
    assert.equal(lSpec.bboxCells.length, 9)
    assert.equal(lSpec.footprintCells.length, 5)
    assert.equal(lSpec.bboxOnlyCells.length, 4)
    assert.equal(lSpec.footprintInteriorCells.length, 0)
    assert.equal(lSpec.footprintContourCells.length, 5)

    const bboxOnlyCoords = lSpec.bboxOnlyCells.map(c => `${c.cellX},${c.cellZ}`)
    assert.deepEqual(bboxOnlyCoords, ['1,1', '2,1', '1,2', '2,2'])
    assert.ok(lSpec.contourEdges.length >= 6)

    // 2. Hollow O-ring [0..60] x [0..60] leaving center cell (1,1) empty
    const ringModel = new Group()
    ringModel.add(createLDrawBoxPart('top.dat', 0, 60, 0, 24, 0, 20))
    ringModel.add(createLDrawBoxPart('bottom.dat', 0, 60, 0, 24, 40, 60))
    ringModel.add(createLDrawBoxPart('left.dat', 0, 20, 0, 24, 20, 40))
    ringModel.add(createLDrawBoxPart('right.dat', 40, 60, 0, 24, 20, 40))

    const ringSpec = computeDynamicGridSpec(ringModel, { isLDraw: true, gridWorldY: 0 })
    assert.equal(ringSpec.bboxCells.length, 9)
    assert.equal(ringSpec.footprintCells.length, 8)
    assert.deepEqual(ringSpec.bboxOnlyCells.map(c => [c.cellX, c.cellZ]), [[1, 1]])

    // 3. Solid 4x4 block [0..80] x [0..80]: 12 contour cells + 4 interior cells
    const solidModel = new Group()
    solidModel.add(createLDrawBoxPart('plate.dat', 0, 80, 0, 8, 0, 80))
    const solidSpec = computeDynamicGridSpec(solidModel, { isLDraw: true, gridWorldY: 0 })
    assert.equal(solidSpec.bboxCells.length, 16)
    assert.equal(solidSpec.bboxOnlyCells.length, 0)
    assert.equal(solidSpec.footprintCells.length, 16)
    assert.equal(solidSpec.footprintContourCells.length, 12)
    assert.equal(solidSpec.footprintInteriorCells.length, 4)

    const gx0 = 1 - solidSpec.gridMinCellX
    const gz0 = 1 - solidSpec.gridMinCellZ
    assert.equal(solidSpec.cellStates[gz0 * solidSpec.cols + gx0], CELL_FOOTPRINT_INTERIOR)
    const cx0 = 0 - solidSpec.gridMinCellX
    const cz0 = 0 - solidSpec.gridMinCellZ
    assert.equal(solidSpec.cellStates[cz0 * solidSpec.cols + cx0], CELL_FOOTPRINT_CONTOUR)

    // 4. Right triangle (0,0) -> (40,0) -> (40,40) leaves cell (0,1) as CELL_BBOX
    const triGeo = new BufferGeometry()
    triGeo.setAttribute('position', new BufferAttribute(new Float32Array([
        0, 0, 0,
        40, 0, 0,
        40, 0, 40
    ]), 3))
    const triGroup = new Group()
    triGroup.add(new Mesh(triGeo, new MeshBasicMaterial()))
    const triSpec = computeDynamicGridSpec(triGroup, { isLDraw: true, gridWorldY: 0 })
    assert.equal(triSpec.bboxCells.length, 4)
    assert.equal(triSpec.footprintCells.length, 3)
    assert.deepEqual(triSpec.bboxOnlyCells.map(c => [c.cellX, c.cellZ]), [[0, 1]])
    const emptyTriGX = 0 - triSpec.gridMinCellX
    const emptyTriGZ = 1 - triSpec.gridMinCellZ
    assert.equal(triSpec.cellStates[emptyTriGZ * triSpec.cols + emptyTriGX], CELL_BBOX)
})

test('computeDynamicGridSpec: supports InstancedMesh, LineSegments wireframes, Points & adaptive 1-2-5 scaling', () => {
    // 1. InstancedMesh with 2 diagonal instances at [0..20]x[0..20] and [40..60]x[40..60]
    const instGroup = new Group()
    const instMesh = new InstancedMesh(new BoxGeometry(20, 20, 20), new MeshBasicMaterial(), 2)
    instMesh.setMatrixAt(0, new Matrix4().makeTranslation(10, 10, 10))
    instMesh.setMatrixAt(1, new Matrix4().makeTranslation(50, 10, 50))
    instMesh.instanceMatrix.needsUpdate = true
    instGroup.add(instMesh)

    const instSpec = computeDynamicGridSpec(instGroup, { isLDraw: true, gridWorldY: 0 })
    assert.equal(instSpec.bboxCells.length, 9)
    assert.equal(instSpec.footprintCells.length, 2)
    assert.equal(instSpec.bboxOnlyCells.length, 7)
    assert.deepEqual(
        instSpec.footprintCells.map(c => [c.cellX, c.cellZ]),
        [[0, 0], [2, 2]]
    )

    // 2. Non-LDraw small GLTF-like model (0.05m cube centered at (0,0,0), minY = -0.025)
    const gltfGroup = new Group()
    const tinyMesh = new Mesh(new BoxGeometry(0.05, 0.05, 0.05), new MeshBasicMaterial())
    gltfGroup.add(tinyMesh)

    const gltfSpec = computeDynamicGridSpec(gltfGroup)
    assert.equal(gltfSpec.isLDraw, false)
    assert.ok(Math.abs(gltfSpec.cellSize - 0.005) < 1e-9)
    assert.ok(Math.abs(gltfSpec.worldY - (-0.025)) < 1e-6)
    assert.ok(gltfSpec.yOffset > 0 && gltfSpec.yOffset < 0.001)
    assert.ok(Math.abs(gltfSpec.yOffset - 0.00002) < 1e-9)
    assert.equal(gltfSpec.cols, 14) // 10 model cells + 2 padding each side
    assert.equal(gltfSpec.rows, 14)

    // 3. Standalone diagonal LineSegments wireframe & Points cloud
    const wireGroup = new Group()
    const wireGeo = new BufferGeometry()
    wireGeo.setAttribute('position', new BufferAttribute(new Float32Array([
        5, 10, 5,
        55, 10, 35
    ]), 3))
    wireGroup.add(new LineSegments(wireGeo, new LineBasicMaterial()))

    const ptsGeo = new BufferGeometry()
    ptsGeo.setAttribute('position', new BufferAttribute(new Float32Array([10, 10, 30]), 3))
    wireGroup.add(new Points(ptsGeo, new PointsMaterial()))

    const wireSpec = computeDynamicGridSpec(wireGroup, { isLDraw: true })
    assert.equal(wireSpec.worldY, 10)
    assert.equal(wireSpec.bboxCells.length, 6)
    assert.ok(wireSpec.footprintCells.some(c => c.cellX === 0 && c.cellZ === 1))
    assert.ok(wireSpec.footprintCells.some(c => c.cellX === 2 && c.cellZ === 1))
})

test('buildDynamicGridGroup & disposeDynamicGridGroup: layers strictly below worldY, noop raycast, clean isolation & disposal', () => {
    const model = new Group()
    model.add(createLDrawBoxPart('arm-a.dat', 0, 20, 0, 24, 0, 40))
    model.add(createLDrawBoxPart('arm-b.dat', 20, 40, 0, 24, 0, 20))

    const spec = computeDynamicGridSpec(model, { isLDraw: true, gridWorldY: 24 })
    const gridGroup = buildDynamicGridGroup(spec)

    assert.equal(gridGroup.name, DYNAMIC_GRID_GROUP_NAME)
    assert.equal(isDynamicGridObject(gridGroup), true)
    assert.equal(isIgnoredFramingObject(gridGroup), true)
    assert.equal(isIgnoredDiffObject(gridGroup), true)

    const expectedNames = [
        DYNAMIC_GRID_LINES_NAME,
        DYNAMIC_GRID_BBOX_OUTLINE_NAME,
        DYNAMIC_GRID_CONTOUR_OUTLINE_NAME
    ]
    for (const childName of expectedNames) {
        const child = gridGroup.getObjectByName(childName)
        assert.ok(child, `Missing expected dynamic grid child: ${childName}`)
        assert.equal(isDynamicGridObject(child), true)
    }
    assert.equal(gridGroup.getObjectByName(DYNAMIC_GRID_BBOX_CELLS_NAME), undefined)
    assert.equal(gridGroup.getObjectByName(DYNAMIC_GRID_FOOTPRINT_INTERIOR_NAME), undefined)
    assert.equal(gridGroup.getObjectByName(DYNAMIC_GRID_FOOTPRINT_CONTOUR_NAME), undefined)

    const summary = gridGroup.userData['gridSpecSummary'] as Record<string, unknown>
    assert.equal(summary['projectionLoopCount'], 1)
    assert.equal(summary['projectionHoleCount'], 0)
    assert.equal(summary['projectionPixelSize'], 2.5)
    assert.equal(summary['projectionDegraded'], false)

    const contourChild = gridGroup.getObjectByName(DYNAMIC_GRID_CONTOUR_OUTLINE_NAME) as LineSegments
    assert.ok(contourChild instanceof LineSegments)
    assert.equal(contourChild.userData['loopCount'], 1)
    assert.equal(contourChild.userData['holeCount'], 0)
    assert.equal(contourChild.userData['pixelSize'], 2.5)
    assert.equal(spec.contourEdges.length, 6)
    assert.ok(spec.cellContourEdges.length >= 6)
    const hasSharedSeam = spec.contourEdges.some(seg =>
        Math.abs(seg.x1 - 20) < 1e-6 &&
        Math.abs(seg.x2 - 20) < 1e-6 &&
        Math.min(seg.z1, seg.z2) >= -1e-6 &&
        Math.max(seg.z1, seg.z2) <= 20 + 1e-6
    )
    assert.equal(hasSharedSeam, false)

    // Every vertex Y must sit strictly below gridWorldY (= 24) to avoid Z-fighting
    const layerYs: number[] = []
    gridGroup.traverse(node => {
        if (node instanceof Mesh || node instanceof LineSegments) {
            const pos = node.geometry.getAttribute('position') as BufferAttribute
            assert.ok(pos && pos.count > 0)
            const y = pos.getY(0)
            assert.ok(y < 24 && y > 23.8, `Expected layer Y slightly below 24, got ${y}`)
            layerYs.push(y)
        }
    })
    assert.ok(layerYs.length >= 3)

    // Raycaster must never hit dynamic grid nodes
    const raycaster = new Raycaster(new Vector3(10, 100, 10), new Vector3(0, -1, 0))
    assert.equal(raycaster.intersectObject(gridGroup, true).length, 0)

    // Attaching dynamic grid under model must not affect computeModelContentBox or traversePartNodes
    const baselineBox = computeModelContentBox(model)
    model.add(gridGroup)
    const withGridBox = computeModelContentBox(model)
    assert.deepEqual(withGridBox.min.toArray(), baselineBox.min.toArray())
    assert.deepEqual(withGridBox.max.toArray(), baselineBox.max.toArray())

    const traversed: string[] = []
    traversePartNodes(model, node => {
        if (node.name) {
            traversed.push(node.name)
        }
    })
    assert.equal(traversed.includes(DYNAMIC_GRID_GROUP_NAME), false)
    assert.equal(traversed.includes(DYNAMIC_GRID_LINES_NAME), false)

    // Clean detachment and disposal
    let disposedCount = 0
    gridGroup.traverse(node => {
        if (node instanceof Mesh || node instanceof LineSegments) {
            const origDispose = node.geometry.dispose.bind(node.geometry)
            node.geometry.dispose = () => {
                disposedCount++
                origDispose()
            }
        }
    })
    disposeDynamicGridGroup(gridGroup)
    assert.equal(gridGroup.parent, null)
    assert.equal(gridGroup.children.length, 0)
    assert.ok(disposedCount >= 3)
    assert.equal(computeModelContentBox(model).isEmpty(), false)
    assert.deepEqual(new Box3().copy(computeModelContentBox(model)).min.toArray(), baselineBox.min.toArray())
})

test('Source contracts: ModelView3D, Editor, EditorWithUvr, Merge & FileView3D wire dynamic grid without live camera resets', () => {
    const repoRoot = resolveRepoRoot()
    const readPkgFile = (...segments: string[]) => fs.readFileSync(path.join(repoRoot, 'packages', ...segments), 'utf8')

    const modelViewSrc = readPkgFile('frontend', 'src', 'scripts', 'components', 'widgets', 'ModelView3D.tsx')
    assert.ok(modelViewSrc.includes('computeDynamicGridSpec'))
    assert.ok(modelViewSrc.includes('buildDynamicGridGroup'))
    assert.ok(modelViewSrc.includes('disposeDynamicGridGroup'))
    assert.ok(modelViewSrc.includes('this.modelAnchor.add(gridGroup)'))
    assert.ok(modelViewSrc.includes('this.compareAnchor.add(compareGrid)'))
    assert.ok(modelViewSrc.includes('refreshBackgroundGrid()'))
    assert.ok(modelViewSrc.includes('scheduleBackgroundGridRefresh()'))
    assert.ok(modelViewSrc.includes('cancelAnimationFrame'))
    assert.ok(modelViewSrc.includes('modelGridSpec'))
    assert.ok(modelViewSrc.includes('gridRevision?: number'))
    assert.ok(modelViewSrc.includes('gridWorldY?: number'))
    assert.ok(modelViewSrc.includes('showBackgroundGrid?: boolean'))
    assert.ok(modelViewSrc.includes('isDynamicGridObject'))

    const editorSrc = readPkgFile('frontend', 'src', 'scripts', 'components', 'views', 'ProductVersionEditor.tsx')
    assert.equal(editorSrc.includes('new GridHelper'), false)
    assert.ok(editorSrc.includes('viewRef.current.refreshBackgroundGrid()'))
    assert.ok(editorSrc.includes('viewRef.current.scheduleBackgroundGridRefresh()'))
    assert.ok(editorSrc.includes('gridRevision={gridRevision}'))
    assert.ok(editorSrc.includes('gridWorldY={gridHeight * GRIDLOCK.y}'))

    const mergeSrc = readPkgFile('frontend', 'src', 'scripts', 'components', 'views', 'ProductVersionMerge.tsx')
    assert.equal(mergeSrc.includes('updateGrid('), false)
    assert.ok(mergeSrc.includes('update={modelLoadVersion}'))
    assert.ok(mergeSrc.includes('gridRevision={sceneTick}'))

    const fileViewSrc = readPkgFile('frontend', 'src', 'scripts', 'components', 'widgets', 'FileView3D.tsx')
    assert.ok(fileViewSrc.includes('<ModelView3D'))

    assert.equal(
        fs.existsSync(path.join(repoRoot, 'packages', 'frontend', 'src', 'scripts', 'components', 'views', 'ProductVersionVariant.tsx')),
        false
    )
    const editorWithUvrSrc = readPkgFile('frontend', 'src', 'scripts', 'components', 'uvr', 'ProductVersionEditorWithUvr.tsx')
    assert.equal(editorWithUvrSrc.includes('new GridHelper'), false)
    assert.equal(editorWithUvrSrc.includes('compareModel:'), false)
    assert.equal(editorWithUvrSrc.includes('splitRatio:'), false)
    const productRouterSrc = readPkgFile('frontend', 'src', 'scripts', 'components', 'routers', 'Product.tsx')
    assert.ok(productRouterSrc.includes('path="/products/:productId/versions/:versionId/variants"'))
    assert.ok(productRouterSrc.includes("params.set('tab', 'variants')"))
})

test('Dynamic grid theme styling: light mode preserves crisp defaults while dark mode tones down lines, outlines & opacities', () => {
    const lightPalette = getDynamicGridPalette('light')
    const darkPalette = getDynamicGridPalette('dark')
    const lightOpacities = getDynamicGridOpacities('light')
    const darkOpacities = getDynamicGridOpacities('dark')

    // Light mode stays completely unchanged
    assert.equal(lightPalette.gridLine, 0x334155)
    assert.equal(lightPalette.gridOriginLine, 0x0f172a)
    assert.equal(lightPalette.bboxOutline, 0x475569)
    assert.equal(lightPalette.contourOutline, 0x1d4ed8)
    assert.equal(lightOpacities.gridLine, EDITOR_GRID_OPACITY)
    assert.equal(lightOpacities.bboxOutline, 0.72)
    assert.equal(lightOpacities.contourOutline, 0.95)

    // Dark mode uses noticeably lower opacities so 3D parts dominate over the grid
    assert.equal(darkOpacities.gridLine, DARK_EDITOR_GRID_OPACITY)
    assert.ok(darkOpacities.gridLine < lightOpacities.gridLine * 0.5)
    assert.ok(darkOpacities.bboxOutline < darkOpacities.gridLine)
    assert.ok(darkOpacities.contourOutline < lightOpacities.contourOutline * 0.5)

    const luminance = (hex: number) => {
        const c = new Color(hex)
        return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b
    }
    // Dark grid palette keeps subtle slate hierarchy: gridLine < originLine and muted bbox/contour colors
    assert.ok(luminance(darkPalette.gridLine) < luminance(lightPalette.gridLine))
    assert.ok(luminance(darkPalette.gridOriginLine) > luminance(darkPalette.gridLine))
    assert.ok(luminance(darkPalette.bboxOutline) < luminance(darkPalette.gridOriginLine))
    assert.ok(luminance(darkPalette.contourOutline) < 0.3)

    // Built Three.js groups apply theme-specific materials and vertex colors
    const model = new Group()
    model.add(createLDrawBoxPart('brick.dat', 0, 20, 0, 24, 0, 20))
    const spec = computeDynamicGridSpec(model, { isLDraw: true, gridWorldY: 0 })

    const lightGroup = buildDynamicGridGroup(spec, { theme: 'light' })
    const darkGroup = buildDynamicGridGroup(spec, { theme: 'dark' })

    const lightLines = lightGroup.getObjectByName(DYNAMIC_GRID_LINES_NAME) as LineSegments
    const darkLines = darkGroup.getObjectByName(DYNAMIC_GRID_LINES_NAME) as LineSegments
    assert.equal((lightLines.material as LineBasicMaterial).opacity, lightOpacities.gridLine)
    assert.equal((darkLines.material as LineBasicMaterial).opacity, darkOpacities.gridLine)

    const darkLineColors = darkLines.geometry.getAttribute('color') as BufferAttribute
    const firstDarkColor = new Color(darkLineColors.getX(0), darkLineColors.getY(0), darkLineColors.getZ(0))
    assert.equal(firstDarkColor.getHex(), darkPalette.gridLine)

    const lightBbox = lightGroup.getObjectByName(DYNAMIC_GRID_BBOX_OUTLINE_NAME) as LineSegments
    const darkBbox = darkGroup.getObjectByName(DYNAMIC_GRID_BBOX_OUTLINE_NAME) as LineSegments
    assert.equal((lightBbox.material as LineBasicMaterial).opacity, lightOpacities.bboxOutline)
    assert.equal((darkBbox.material as LineBasicMaterial).opacity, darkOpacities.bboxOutline)
    assert.equal((darkBbox.material as LineBasicMaterial).color.getHex(), darkPalette.bboxOutline)

    const lightContour = lightGroup.getObjectByName(DYNAMIC_GRID_CONTOUR_OUTLINE_NAME) as LineSegments
    const darkContour = darkGroup.getObjectByName(DYNAMIC_GRID_CONTOUR_OUTLINE_NAME) as LineSegments
    assert.equal((lightContour.material as LineBasicMaterial).opacity, lightOpacities.contourOutline)
    assert.equal((darkContour.material as LineBasicMaterial).opacity, darkOpacities.contourOutline)
    assert.equal((darkContour.material as LineBasicMaterial).color.getHex(), darkPalette.contourOutline)

    disposeDynamicGridGroup(lightGroup)
    disposeDynamicGridGroup(darkGroup)
})
