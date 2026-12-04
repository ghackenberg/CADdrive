import assert from 'node:assert/strict'
import test from 'node:test'

import {
    Box3,
    BoxGeometry,
    BoxHelper,
    BufferAttribute,
    BufferGeometry,
    GridHelper,
    Group,
    LineBasicMaterial,
    LineSegments,
    Mesh,
    MeshBasicMaterial,
    PerspectiveCamera,
    Vector3
} from 'three'

import { FEM_OVERLAY_GROUP_NAME } from '../src/scripts/functions/femOverlay'
import {
    applyCameraResetToBox,
    CameraOrbitLike,
    computeExpectedEditorGridSpec,
    computeModelContentBox,
    DEFAULT_EMPTY_GRID_SPEC,
    EDITOR_GRID_OPACITY,
    EDITOR_GRID_Y_OFFSET,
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

test('applyCameraResetToBox: sets empty-mat fallback and frames non-empty offset/scaled content box', () => {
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
    assert.deepEqual(orbit.position0.toArray(), [-230, 100, 200])

    // Content box: min (10, 20, -40), max (50, 100, 40) -> size (40, 80, 80), center (30, 60, 0)
    const contentBox = new Box3(new Vector3(10, 20, -40), new Vector3(50, 100, 40))
    applyCameraResetToBox(contentBox, camera, orbit)
    assert.equal(resetCalls, 2)
    // maxDim = 80, radius = 80 * 0.75 = 60
    const expectedRadius = 60
    assert.ok(Math.abs(camera.near - expectedRadius * 0.01) < 1e-6)
    assert.ok(Math.abs(camera.far - expectedRadius * 100) < 1e-6)
    assert.ok(Math.abs(orbit.target0.x - 30) < 1e-6)
    assert.ok(Math.abs(orbit.target0.y - 60) < 1e-6)
    assert.ok(Math.abs(orbit.target0.z - 0) < 1e-6)
    assert.ok(Math.abs(orbit.position0.x - (-2.3 * expectedRadius + 30)) < 1e-4)
    assert.ok(Math.abs(orbit.position0.y - (1 * expectedRadius + 60)) < 1e-4)
    assert.ok(Math.abs(orbit.position0.z - (2 * expectedRadius + 0)) < 1e-4)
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
