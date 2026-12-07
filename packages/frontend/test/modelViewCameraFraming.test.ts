import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as path from 'node:path'
import test from 'node:test'

import {
    Box3,
    BoxGeometry,
    BoxHelper,
    BufferAttribute,
    BufferGeometry,
    GridHelper,
    Group,
    InstancedMesh,
    Line,
    LineBasicMaterial,
    LineLoop,
    LineSegments,
    Matrix4,
    Mesh,
    MeshBasicMaterial,
    PerspectiveCamera,
    Points,
    PointsMaterial,
    Vector3
} from 'three'

import { FEM_OVERLAY_GROUP_NAME } from '../src/scripts/functions/femOverlay'
import {
    applyCameraResetToBox,
    CameraOrbitLike,
    computeBoxCameraPlacement,
    computeExpectedEditorGridSpec,
    computeModelContentBox,
    DARK_EDITOR_GRID_OPACITY,
    DEFAULT_CAMERA_FILL_X,
    DEFAULT_CAMERA_FILL_Y,
    DEFAULT_CAMERA_VIEW_DIRECTION,
    DEFAULT_DEGENERATE_CAMERA_DISTANCE,
    DEFAULT_EMPTY_CAMERA_POSITION,
    DEFAULT_EMPTY_GRID_SPEC,
    EDITOR_GRID_OPACITY,
    EDITOR_GRID_Y_OFFSET,
    getEditorGridOpacity,
    isFiniteBox,
    isFiniteVector3,
    removeLegacyGridHelpers,
    resetOrbitControls,
    stabilizeEditorGridHelper,
    stabilizeModelGridHelpers
} from '../src/scripts/functions/modelFraming'
import { VARIANT_COLLAGE_OVERLAY_NAME } from '../src/scripts/functions/variantCollageLayout'

function createLineSegmentBox(size: number, isConditional = false): LineSegments {
    const half = size / 2
    const positions = new Float32Array([
        -half, -half, -half,
        half, half, half
    ])
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(positions, 3))
    const lines = new LineSegments(geometry, new LineBasicMaterial({ color: 0x000000 }))
    if (isConditional) {
        ;(lines as unknown as { isConditionalLine: boolean }).isConditionalLine = true
    }
    return lines
}

function createEditablePart(name: string, width: number, height: number, depth: number, pos = new Vector3()): Group {
    const part = new Group()
    part.name = name
    part.userData['id'] = `id-${name}`
    part.position.copy(pos)
    const mesh = new Mesh(new BoxGeometry(width, height, depth), new MeshBasicMaterial({ color: 0xff0000 }))
    part.add(mesh)
    return part
}

test('computeModelContentBox: ignores helpers, gizmos, overlays, hidden subtrees & conditional lines, measures visible parts with rotation.x=PI', () => {
    const root = new Group()
    root.rotation.x = Math.PI

    // Visible & invisible helpers / gizmos that must NOT expand content box
    const grid = new GridHelper(2000, 100)
    root.add(grid)

    const boxHelper = new BoxHelper(new Mesh(new BoxGeometry(900, 900, 900)))
    boxHelper.name = 'box'
    boxHelper.visible = false
    root.add(boxHelper)

    const visibleBoxHelper = new BoxHelper(new Mesh(new BoxGeometry(800, 800, 800)))
    visibleBoxHelper.name = 'other-box-helper'
    root.add(visibleBoxHelper)

    const manipulator = new Group()
    manipulator.name = 'manipulator'
    manipulator.visible = true
    manipulator.add(new Mesh(new BoxGeometry(1500, 1500, 1500), new MeshBasicMaterial()))
    root.add(manipulator)

    const namedBox = new Group()
    namedBox.name = 'box'
    namedBox.visible = true
    namedBox.add(new Mesh(new BoxGeometry(1200, 1200, 1200), new MeshBasicMaterial()))
    root.add(namedBox)

    const femOverlay = new Group()
    femOverlay.name = FEM_OVERLAY_GROUP_NAME
    femOverlay.add(new Mesh(new BoxGeometry(1400, 1400, 1400), new MeshBasicMaterial()))
    root.add(femOverlay)

    const flagFemOverlay = new Group()
    flagFemOverlay.userData['isFemOverlay'] = true
    flagFemOverlay.add(new Mesh(new BoxGeometry(1400, 1400, 1400), new MeshBasicMaterial()))
    root.add(flagFemOverlay)

    const collageOverlay = new Group()
    collageOverlay.name = VARIANT_COLLAGE_OVERLAY_NAME
    collageOverlay.add(new Mesh(new BoxGeometry(1400, 1400, 1400), new MeshBasicMaterial()))
    root.add(collageOverlay)

    const flagCollageOverlay = new Group()
    flagCollageOverlay.userData['isVariantCollageOverlay'] = true
    flagCollageOverlay.add(new Mesh(new BoxGeometry(1400, 1400, 1400), new MeshBasicMaterial()))
    root.add(flagCollageOverlay)

    const hiddenSubtree = createEditablePart('hidden.dat', 1000, 1000, 1000, new Vector3(500, 500, 500))
    hiddenSubtree.visible = false
    root.add(hiddenSubtree)

    // Empty when only ignored nodes exist
    const emptyBox = computeModelContentBox(root)
    assert.equal(emptyBox.isEmpty(), true)

    // Add conditional lines (must be ignored) + normal edge lines + real visible mesh
    const part = createEditablePart('3001.dat', 20, 10, 40, new Vector3(30, 10, -20))
    part.add(createLineSegmentBox(2000, true))
    part.add(createLineSegmentBox(50, false)) // spans [-25, +25] around (30, 10, -20) local
    root.add(part)

    const box = computeModelContentBox(root)
    assert.equal(box.isEmpty(), false)
    // Local bounds: x in [5, 55], y in [-15, 35], z in [-45, 5]
    // Under root.rotation.x = Math.PI: (x, y, z) -> (x, -y, -z)
    assert.ok(Math.abs(box.min.x - 5) < 1e-4)
    assert.ok(Math.abs(box.max.x - 55) < 1e-4)
    assert.ok(Math.abs(box.min.y - (-35)) < 1e-4)
    assert.ok(Math.abs(box.max.y - 15) < 1e-4)
    assert.ok(Math.abs(box.min.z - (-5)) < 1e-4)
    assert.ok(Math.abs(box.max.z - 45) < 1e-4)
})

test('applyCameraResetToBox & computeBoxCameraPlacement: empty/non-finite fallback and aspect/fov-aware bounding-box fit', () => {
    const camera = new PerspectiveCamera(45, 1.5, 0.1, 100)
    let resetCalls = 0
    const orbit: CameraOrbitLike = {
        target0: new Vector3(99, 99, 99),
        position0: new Vector3(99, 99, 99),
        reset: () => {
            resetCalls += 1
        }
    }

    // Empty box -> default empty-mat framing
    applyCameraResetToBox(new Box3(), camera, orbit)
    assert.equal(resetCalls, 1)
    assert.equal(camera.near, 1)
    assert.equal(camera.far, 10000)
    assert.deepEqual(orbit.target0.toArray(), [0, 0, 0])
    assert.deepEqual(orbit.position0.toArray(), DEFAULT_EMPTY_CAMERA_POSITION)

    // NaN / Infinity boxes must also fall back to empty-mat framing (Box3.isEmpty() alone returns false for NaN!)
    const nanBox = new Box3(new Vector3(Number.NaN, 0, 0), new Vector3(10, 10, 10))
    assert.equal(nanBox.isEmpty(), false)
    assert.equal(isFiniteBox(nanBox), false)
    const infBox = new Box3(new Vector3(0, 0, 0), new Vector3(Number.POSITIVE_INFINITY, 10, 10))
    assert.equal(isFiniteBox(infBox), false)
    assert.equal(isFiniteVector3(new Vector3(1, Number.NaN, 3)), false)

    applyCameraResetToBox(nanBox, camera, orbit)
    assert.equal(resetCalls, 2)
    assert.deepEqual(orbit.target0.toArray(), [0, 0, 0])
    assert.deepEqual(orbit.position0.toArray(), DEFAULT_EMPTY_CAMERA_POSITION)

    // Non-empty offset/asymmetric box across multiple aspect ratios and FOV values
    const boxes = [
        new Box3(new Vector3(10, 20, -40), new Vector3(50, 100, 40)), // offset tall/deep
        new Box3(new Vector3(-300, 0, -20), new Vector3(300, 12, 20)), // elongated flat
        new Box3(new Vector3(-15, -180, -15), new Vector3(15, 180, 15)), // very tall column
        new Box3(new Vector3(-0.025, 0, -0.025), new Vector3(0.025, 0.04, 0.025)), // tiny 0.05m GLTF model
        new Box3(new Vector3(-5000, -1000, -3000), new Vector3(5000, 1000, 3000)) // huge 10000-unit CAD model
    ]

    let expectedResetCalls = 2
    for (const box of boxes) {
        const expectedCenter = box.getCenter(new Vector3())
        for (const aspect of [0.5, 1.0, 1.6, 2.4]) {
            for (const fov of [30, 45, 75]) {
                const testCam = new PerspectiveCamera(fov, aspect, 0.1, 100)
                const placement = applyCameraResetToBox(box, testCam, orbit)
                expectedResetCalls += 1
                assert.equal(resetCalls, expectedResetCalls)

                assert.ok(Math.abs(orbit.target0.x - expectedCenter.x) < 1e-6)
                assert.ok(Math.abs(orbit.target0.y - expectedCenter.y) < 1e-6)
                assert.ok(Math.abs(orbit.target0.z - expectedCenter.z) < 1e-6)
                assert.ok(testCam.near > 0 && testCam.far > testCam.near)

                // Tiny 0.05m model must NOT be artificially clamped to dist >= 80
                if (box.getSize(new Vector3()).length() < 0.2) {
                    assert.ok(placement.distance < 1, `Expected proportional distance for tiny model, got ${placement.distance}`)
                }

                // Verify all 8 corners fit within [-fillX, +fillX] x [-fillY, +fillY] NDC and at least one axis fills near ~80%
                testCam.position.set(...placement.position)
                testCam.lookAt(...placement.target)
                testCam.updateMatrixWorld(true)

                let maxAbsNdcX = 0
                let maxAbsNdcY = 0
                for (const x of [box.min.x, box.max.x]) {
                    for (const y of [box.min.y, box.max.y]) {
                        for (const z of [box.min.z, box.max.z]) {
                            const ndc = new Vector3(x, y, z).project(testCam)
                            assert.ok(Number.isFinite(ndc.x) && Number.isFinite(ndc.y) && Number.isFinite(ndc.z))
                            assert.ok(ndc.z > -1 && ndc.z < 1, `Corner clipped by near/far plane: z=${ndc.z}`)
                            assert.ok(
                                Math.abs(ndc.x) <= DEFAULT_CAMERA_FILL_X + 1e-4,
                                `Corner exceeded horizontal fill (${ndc.x}) for aspect=${aspect}, fov=${fov}`
                            )
                            assert.ok(
                                Math.abs(ndc.y) <= DEFAULT_CAMERA_FILL_Y + 1e-4,
                                `Corner exceeded vertical fill (${ndc.y}) for aspect=${aspect}, fov=${fov}`
                            )
                            if (Math.abs(ndc.x) > maxAbsNdcX) maxAbsNdcX = Math.abs(ndc.x)
                            if (Math.abs(ndc.y) > maxAbsNdcY) maxAbsNdcY = Math.abs(ndc.y)
                        }
                    }
                }
                const fillRatio = Math.max(maxAbsNdcX / DEFAULT_CAMERA_FILL_X, maxAbsNdcY / DEFAULT_CAMERA_FILL_Y)
                assert.ok(
                    fillRatio >= 0.99 && fillRatio <= 1.001,
                    `Expected optimal tight fit (~1.0 of target fill), got ${fillRatio} (aspect=${aspect}, fov=${fov})`
                )
            }
        }
    }
})

test('computeBoxCameraPlacement: handles degenerate point, 1D/2D geometries, view-parallel lines & invalid camera options', () => {
    // 0-size point box at an offset center
    const pointBox = new Box3(new Vector3(50, -20, 10), new Vector3(50, -20, 10))
    const pointPlacement = computeBoxCameraPlacement(pointBox, { aspect: 1.5, fovDeg: 45 })
    assert.deepEqual(pointPlacement.target, [50, -20, 10])
    assert.ok(pointPlacement.distance >= DEFAULT_DEGENERATE_CAMERA_DISTANCE - 1e-6)
    assert.ok(pointPlacement.near > 0 && pointPlacement.far > pointPlacement.near)
    const pointCam = new PerspectiveCamera(45, 1.5, pointPlacement.near, pointPlacement.far)
    pointCam.position.set(...pointPlacement.position)
    pointCam.lookAt(...pointPlacement.target)
    pointCam.updateMatrixWorld(true)
    const projectedPoint = new Vector3(50, -20, 10).project(pointCam)
    assert.ok(Math.abs(projectedPoint.x) < 1e-5 && Math.abs(projectedPoint.y) < 1e-5)

    // 1D line strictly parallel to default camera view direction (px = py = 0 at both endpoints)
    const halfLine = DEFAULT_CAMERA_VIEW_DIRECTION.clone().multiplyScalar(50)
    const parallelBox = new Box3().setFromPoints([halfLine.clone().negate(), halfLine])
    const parallelPlacement = computeBoxCameraPlacement(parallelBox, { aspect: 1.33, fovDeg: 45 })
    assert.ok(Number.isFinite(parallelPlacement.distance) && parallelPlacement.distance > 50)
    assert.ok(parallelPlacement.near > 0 && parallelPlacement.far > parallelPlacement.near)
    const parallelCam = new PerspectiveCamera(45, 1.33, parallelPlacement.near, parallelPlacement.far)
    parallelCam.position.set(...parallelPlacement.position)
    parallelCam.lookAt(...parallelPlacement.target)
    parallelCam.updateMatrixWorld(true)
    for (const pt of [halfLine.clone().negate(), halfLine]) {
        const ndc = pt.clone().project(parallelCam)
        assert.ok(ndc.z > -1 && ndc.z < 1, `Parallel line endpoint clipped: z=${ndc.z}`)
    }

    // 2D flat plane (thickness 0 in Y)
    const planeBox = new Box3(new Vector3(-120, 10, -40), new Vector3(120, 10, 40))
    const planePlacement = computeBoxCameraPlacement(planeBox, { aspect: 0.75, fovDeg: 45 })
    const planeCam = new PerspectiveCamera(45, 0.75, planePlacement.near, planePlacement.far)
    planeCam.position.set(...planePlacement.position)
    planeCam.lookAt(...planePlacement.target)
    planeCam.updateMatrixWorld(true)
    for (const x of [planeBox.min.x, planeBox.max.x]) {
        for (const z of [planeBox.min.z, planeBox.max.z]) {
            const ndc = new Vector3(x, 10, z).project(planeCam)
            assert.ok(Math.abs(ndc.x) <= DEFAULT_CAMERA_FILL_X + 1e-4)
            assert.ok(Math.abs(ndc.y) <= DEFAULT_CAMERA_FILL_Y + 1e-4)
        }
    }

    // Invalid aspect/fov inputs sanitize cleanly without NaN
    const validBox = new Box3(new Vector3(-10, -10, -10), new Vector3(10, 10, 10))
    const sanitized = computeBoxCameraPlacement(validBox, { aspect: 0, fovDeg: Number.NaN })
    assert.ok(Number.isFinite(sanitized.distance) && sanitized.distance > 0)
    assert.ok(sanitized.position.every(Number.isFinite))
    assert.ok(sanitized.near > 0 && sanitized.far > sanitized.near)
})

test('computeModelContentBox: measures InstancedMesh instances, Points, Line, LineLoop & ignores NaN-poisoned geometry', () => {
    const root = new Group()

    // InstancedMesh: 2 instances at (-100, 0, 0) and (200, 50, -40) with 10x10x10 cube
    const instGeo = new BoxGeometry(10, 10, 10)
    const instMesh = new InstancedMesh(instGeo, new MeshBasicMaterial(), 2)
    instMesh.setMatrixAt(0, new Matrix4().makeTranslation(-100, 0, 0))
    instMesh.setMatrixAt(1, new Matrix4().makeTranslation(200, 50, -40))
    root.add(instMesh)

    // Empty InstancedMesh (count = 0) must be ignored
    const emptyInst = new InstancedMesh(new BoxGeometry(9999, 9999, 9999), new MeshBasicMaterial(), 1)
    emptyInst.count = 0
    root.add(emptyInst)

    // Points, Line, and LineLoop
    const pointsGeo = new BufferGeometry()
    pointsGeo.setAttribute('position', new BufferAttribute(new Float32Array([-120, -25, 30]), 3))
    root.add(new Points(pointsGeo, new PointsMaterial()))

    const lineGeo = new BufferGeometry()
    lineGeo.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 220, 10, 0]), 3))
    root.add(new Line(lineGeo, new LineBasicMaterial()))

    const loopGeo = new BufferGeometry()
    loopGeo.setAttribute('position', new BufferAttribute(new Float32Array([0, -40, 80, 10, 60, 80]), 3))
    root.add(new LineLoop(loopGeo, new LineBasicMaterial()))

    // NaN-corrupted mesh must NOT poison finite bounding box
    const corruptGeo = new BufferGeometry()
    corruptGeo.boundingBox = new Box3(new Vector3(Number.NaN, 0, 0), new Vector3(10, 10, 10))
    root.add(new Mesh(corruptGeo, new MeshBasicMaterial()))

    const contentBox = computeModelContentBox(root)
    assert.equal(isFiniteBox(contentBox), true)
    assert.ok(Math.abs(contentBox.min.x - (-120)) < 1e-4)
    assert.ok(Math.abs(contentBox.max.x - 220) < 1e-4)
    assert.ok(Math.abs(contentBox.min.y - (-40)) < 1e-4)
    assert.ok(Math.abs(contentBox.max.y - 60) < 1e-4)
    assert.ok(Math.abs(contentBox.min.z - (-45)) < 1e-4)
    assert.ok(Math.abs(contentBox.max.z - 80) < 1e-4)

    // Root with ONLY NaN geometry yields empty Box3
    const nanOnlyRoot = new Group()
    const nanOnlyGeo = new BufferGeometry()
    nanOnlyGeo.boundingBox = new Box3(new Vector3(Number.NaN, 0, 0), new Vector3(10, 10, 10))
    nanOnlyRoot.add(new Mesh(nanOnlyGeo, new MeshBasicMaterial()))
    assert.equal(computeModelContentBox(nanOnlyRoot).isEmpty(), true)
})

test('resetOrbitControls: flushes OrbitControls damping cleanly and restores enableDamping', () => {
    let delta = 12
    const currentPos = new Vector3()
    const events: Array<{ enableDamping: boolean; deltaAfter: number }> = []
    const dampedOrbit: CameraOrbitLike = {
        enableDamping: true,
        target0: new Vector3(1, 2, 3),
        position0: new Vector3(10, 20, 30),
        reset: () => {
            if (dampedOrbit.enableDamping) {
                currentPos.copy(dampedOrbit.position0).addScalar(delta * 0.1)
                delta *= 0.9
            } else {
                currentPos.copy(dampedOrbit.position0).addScalar(delta)
                delta = 0
            }
            events.push({ enableDamping: Boolean(dampedOrbit.enableDamping), deltaAfter: delta })
        }
    }

    resetOrbitControls(dampedOrbit)
    assert.equal(dampedOrbit.enableDamping, true)
    assert.equal(events.length, 2)
    assert.equal(events[0].enableDamping, false)
    assert.equal(events[1].enableDamping, false)
    assert.equal(delta, 0)
    assert.deepEqual(currentPos.toArray(), [10, 20, 30])
})

test('Source contracts: ModelView3D, FileView3D, ldraw, collada, step & freecad preserve bounding-box framing invariants', () => {
    const resolveRepoRoot = (): string => {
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

    const repoRoot = resolveRepoRoot()
    const readPkgFile = (...segments: string[]) => fs.readFileSync(path.join(repoRoot, 'packages', ...segments), 'utf8')

    const modelViewSrc = readPkgFile('frontend', 'src', 'scripts', 'components', 'widgets', 'ModelView3D.tsx')
    assert.ok(modelViewSrc.includes('isFiniteBox'))
    assert.ok(modelViewSrc.includes('resetOrbitControls'))
    assert.ok(modelViewSrc.includes('this.hasUserInteractedWithCamera = false'))
    assert.ok(modelViewSrc.includes('dimensionsChanged = width !== this.lastCanvasWidth || height !== this.lastCanvasHeight'))
    assert.ok(modelViewSrc.includes('if (dimensionsChanged && !this.hasUserInteractedWithCamera)'))
    assert.equal(modelViewSrc.includes('Math.max(80, (maxDim / (2 * Math.tan(fovRad / 2))) * 1.55)'), false)

    const fileViewSrc = readPkgFile('frontend', 'src', 'scripts', 'components', 'widgets', 'FileView3D.tsx')
    assert.ok(fileViewSrc.includes('isCompareLDrawStream'))
    assert.ok(fileViewSrc.includes('isCompareStreamLoading'))
    assert.ok(fileViewSrc.includes('isAnyStreamLoading'))
    assert.ok(fileViewSrc.includes('setUpdate(prev => prev + 1)'))
    assert.ok(fileViewSrc.includes('trackLDrawModel(props.comparePath'))
    assert.ok(fileViewSrc.includes('if (!isAnyStreamLoading)'))

    const ldrawSrc = readPkgFile('frontend', 'src', 'scripts', 'loaders', 'ldraw.ts')
    assert.equal(ldrawSrc.includes('setTimeout(() => notifyUpdate(path, 1, 1), 0)'), false)
    assert.ok(ldrawSrc.includes('notifyUpdate(path, 1, 1)'))

    const colladaSrc = readPkgFile('frontend', 'src', 'scripts', 'loaders', 'collada.ts')
    assert.ok(colladaSrc.includes('[...model.scene.children]'))

    const stepSrc = readPkgFile('frontend', 'src', 'scripts', 'loaders', 'step.ts')
    assert.ok(stepSrc.includes('[...object.children]'))
    assert.ok(stepSrc.includes('lines.scale.copy(object.scale)'))

    const freecadSrc = readPkgFile('freecad', 'src', 'main.ts')
    assert.ok(freecadSrc.includes('[...object.children]'))
    assert.ok(freecadSrc.includes('lines.scale.copy(object.scale)'))
})

test('stabilizeEditorGridHelper & stabilizeModelGridHelpers: idempotent +0.08 Y vertex offset & non-writing transparent material', () => {
    const grid = new GridHelper(240, 12, '#000', '#333')
    grid.position.y = -16
    const posAttr = grid.geometry.getAttribute('position') as BufferAttribute
    const initialYs = Array.from({ length: posAttr.count }, (_, i) => posAttr.getY(i))

    stabilizeEditorGridHelper(grid)
    assert.equal(grid.position.y, -16)
    assert.equal(grid.renderOrder, -1)
    assert.equal(grid.userData['isGridStabilized'], true)

    const materials = Array.isArray(grid.material) ? grid.material : [grid.material]
    for (const mat of materials) {
        if (mat instanceof LineBasicMaterial) {
            assert.equal(mat.transparent, true)
            assert.equal(mat.opacity, EDITOR_GRID_OPACITY)
            assert.equal(mat.depthWrite, false)
            assert.equal(mat.depthTest, true)
        }
    }

    for (let i = 0; i < posAttr.count; i++) {
        assert.ok(Math.abs(posAttr.getY(i) - (initialYs[i] + EDITOR_GRID_Y_OFFSET)) < 1e-6)
    }

    // Second invocation must be strictly idempotent (no +0.16!)
    stabilizeEditorGridHelper(grid)
    for (let i = 0; i < posAttr.count; i++) {
        assert.ok(Math.abs(posAttr.getY(i) - (initialYs[i] + EDITOR_GRID_Y_OFFSET)) < 1e-6)
    }

    // Theme-aware grid opacity: dark mode uses significantly subtler opacity than light mode
    assert.equal(getEditorGridOpacity('light'), EDITOR_GRID_OPACITY)
    assert.equal(getEditorGridOpacity('dark'), DARK_EDITOR_GRID_OPACITY)
    assert.ok(DARK_EDITOR_GRID_OPACITY < EDITOR_GRID_OPACITY * 0.5)

    stabilizeEditorGridHelper(grid, 'dark')
    for (const mat of materials) {
        if (mat instanceof LineBasicMaterial) {
            assert.equal(mat.opacity, DARK_EDITOR_GRID_OPACITY)
        }
    }
    stabilizeEditorGridHelper(grid, 'light')
    for (const mat of materials) {
        if (mat instanceof LineBasicMaterial) {
            assert.equal(mat.opacity, EDITOR_GRID_OPACITY)
        }
    }

    // stabilizeModelGridHelpers traverses nested GridHelpers
    const root = new Group()
    const nested = new Group()
    const nestedGrid = new GridHelper(240, 12)
    nested.add(nestedGrid)
    root.add(nested)
    stabilizeModelGridHelpers(null)
    stabilizeModelGridHelpers(root)
    stabilizeModelGridHelpers(root)

    assert.equal(nestedGrid.userData['isGridStabilized'], true)
    assert.equal(nestedGrid.renderOrder, -1)
    const nestedAttr = nestedGrid.geometry.getAttribute('position') as BufferAttribute
    assert.ok(Math.abs(nestedAttr.getY(0) - EDITOR_GRID_Y_OFFSET) < 1e-6)
})

test('computeExpectedEditorGridSpec: ignores manipulator/box/overlays and scales evenly by 20 for editable parts', () => {
    assert.deepEqual(computeExpectedEditorGridSpec(null), DEFAULT_EMPTY_GRID_SPEC)

    const model = new Group()
    model.rotation.x = Math.PI

    const manipulator = new Group()
    manipulator.name = 'manipulator'
    manipulator.visible = false
    manipulator.add(new Mesh(new BoxGeometry(500, 500, 500), new MeshBasicMaterial()))
    model.add(manipulator)

    const boxHelper = new BoxHelper(new Mesh(new BoxGeometry(600, 600, 600)))
    boxHelper.name = 'box'
    boxHelper.visible = false
    model.add(boxHelper)

    const femOverlay = new Group()
    femOverlay.name = FEM_OVERLAY_GROUP_NAME
    femOverlay.add(new Mesh(new BoxGeometry(800, 800, 800), new MeshBasicMaterial()))
    model.add(femOverlay)

    const hiddenPart = createEditablePart('hidden.dat', 500, 20, 500)
    hiddenPart.visible = false
    model.add(hiddenPart)

    assert.deepEqual(computeExpectedEditorGridSpec(model), DEFAULT_EMPTY_GRID_SPEC)

    // Add visible editable part spanning x: [-95, 95], z: [-40, 40]
    // max(|min.x|, |max.x|) = 95 -> s = 190 -> cells = ceil(190/20)=10 (even) -> (10 + 0 + 2)*20 = 240
    const smallPart = createEditablePart('3001.dat', 190, 24, 80)
    model.add(smallPart)
    assert.deepEqual(computeExpectedEditorGridSpec(model), { size: 240, divisions: 12 })

    // Add visible editable part at x = 145 (half-width 10 -> max.x = 155)
    // s = 155*2 = 310 -> cells = ceil(310/20)=16 (even) -> (16 + 0 + 2)*20 = 360, divisions = 18
    const widePart = createEditablePart('3002.dat', 20, 24, 20, new Vector3(145, 0, 0))
    model.add(widePart)
    assert.deepEqual(computeExpectedEditorGridSpec(model), { size: 360, divisions: 18 })

    // Odd cells test: part up to x = 165 -> s = 330 -> cells = ceil(330/20)=17 (odd) -> (17 + 1 + 2)*20 = 400
    const oddPart = createEditablePart('3003.dat', 20, 24, 20, new Vector3(155, 0, 0))
    model.add(oddPart)
    assert.deepEqual(computeExpectedEditorGridSpec(model), { size: 400, divisions: 20 })
})

test('removeLegacyGridHelpers strips and disposes nested GridHelpers while preserving non-grid children', () => {
    assert.equal(removeLegacyGridHelpers(null), 0)

    const root = new Group()
    const nested = new Group()
    const brick = createEditablePart('3001.dat', 20, 24, 20)
    const rootGrid = new GridHelper(240, 12)
    const nestedGrid = new GridHelper(120, 6)

    let rootGeoDisposed = 0
    const origRootGeoDispose = rootGrid.geometry.dispose.bind(rootGrid.geometry)
    rootGrid.geometry.dispose = () => {
        rootGeoDisposed += 1
        origRootGeoDispose()
    }
    let nestedGeoDisposed = 0
    const origNestedGeoDispose = nestedGrid.geometry.dispose.bind(nestedGrid.geometry)
    nestedGrid.geometry.dispose = () => {
        nestedGeoDisposed += 1
        origNestedGeoDispose()
    }

    nested.add(nestedGrid, brick)
    root.add(rootGrid, nested)

    assert.equal(removeLegacyGridHelpers(root), 2)
    assert.equal(rootGeoDisposed, 1)
    assert.equal(nestedGeoDisposed, 1)
    assert.equal(root.children.includes(rootGrid), false)
    assert.equal(nested.children.includes(nestedGrid), false)
    assert.equal(nested.children.includes(brick), true)
    assert.equal(removeLegacyGridHelpers(root), 0)
})
