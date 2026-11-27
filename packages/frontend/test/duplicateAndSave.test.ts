import * as assert from 'node:assert/strict'
import { test } from 'node:test'

import {
    BoxGeometry,
    BufferAttribute,
    BufferGeometry,
    Group,
    LineBasicMaterial,
    LineSegments,
    Material,
    Mesh,
    MeshStandardMaterial,
    ShaderMaterial
} from 'three'

import { runFemSimulation } from 'productboard-fem'
import {
    disposeObjectResources,
    getOriginalMaterial,
    instantiateWrappedPart,
    setOriginalMaterial
} from 'productboard-ldraw'

import {
    createFemOverlay,
    isGhostMaterial,
    removeExistingFemOverlays,
    restoreFemGhostMaterials
} from '../src/scripts/functions/femOverlay'
import {
    cloneCleanEditableObject,
    disposeTransientMaterialSlots,
    setPartSelectionHighlight
} from '../src/scripts/functions/partClone'

const IDENTITY_ORIENTATION = [
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    0, 0, 0, 1
]

function createMultiMaterialBrick(id: string): {
    part: Group
    mesh: Mesh
    brickGeo: BufferGeometry
    mat4: MeshStandardMaterial
    directMat: MeshStandardMaterial
    missingMat: MeshStandardMaterial
    edgeMat: LineBasicMaterial
    condMat: ShaderMaterial
} {
    const part = new Group()
    part.name = '3001.dat'
    part.userData['id'] = id
    const brickGeo = new BoxGeometry(20, 24, 40)
    const edgeGeo = new BufferGeometry()
    edgeGeo.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 20, 0, 0]), 3))
    const condGeo = new BufferGeometry()
    condGeo.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 0, 24, 0]), 3))

    const mat4 = new MeshStandardMaterial({ color: 0xc91a09 })
    mat4.userData['code'] = '4'
    const directMat = new MeshStandardMaterial({ color: 0xff8800 })
    directMat.userData['code'] = '-1'
    const missingMat = new MeshStandardMaterial({ color: 0xdddddd })
    const edgeMat = new LineBasicMaterial({ color: 0x000000 })
    const condMat = new ShaderMaterial({ uniforms: { opacity: { value: 1 } } })
    const condMatFlag = condMat as unknown as { isLDrawConditionalLineMaterial: boolean }
    condMatFlag.isLDrawConditionalLineMaterial = true

    const mesh = new Mesh(brickGeo, [mat4, directMat, missingMat])
    const edges = new LineSegments(edgeGeo, edgeMat)
    const condEdges = new LineSegments(condGeo, condMat)
    const condEdgesFlag = condEdges as unknown as { isConditionalLine: boolean }
    condEdgesFlag.isConditionalLine = true
    part.add(mesh, edges, condEdges)
    return { part, mesh, brickGeo, mat4, directMat, missingMat, edgeMat, condMat }
}

function createBrickFemResult(partId: string) {
    return runFemSimulation({
        parts: [{ id: partId, name: '3001.dat', position: { x: 0, y: -24, z: 0 }, orientation: IDENTITY_ORIENTATION }],
        gravityScale: 0
    })
}

test('Bug (1a): repeated duplicate with DirectColor, missingColorMaterial and Material[] keeps meshes opaque and undisposed', () => {
    const { part, brickGeo, mat4, directMat, missingMat } = createMultiMaterialBrick('orig-1')

    let geoDisposed = 0
    let missingDisposed = 0
    let directDisposed = 0
    const origGeoDispose = brickGeo.dispose.bind(brickGeo)
    brickGeo.dispose = () => {
        geoDisposed += 1
        origGeoDispose()
    }
    const origMissingDispose = missingMat.dispose.bind(missingMat)
    missingMat.dispose = () => {
        missingDisposed += 1
        origMissingDispose()
    }
    const origDirectDispose = directMat.dispose.bind(directMat)
    directMat.dispose = () => {
        directDisposed += 1
        origDirectDispose()
    }

    // First copy + paste
    setPartSelectionHighlight(part, true)
    const copied1 = cloneCleanEditableObject(part, true)
    const pasted1 = cloneCleanEditableObject(copied1, true)
    setPartSelectionHighlight(part, false)
    setPartSelectionHighlight(pasted1, true)

    // Second copy (disposes prevCopied without availableMaterials) + paste
    disposeObjectResources(copied1)
    const copied2 = cloneCleanEditableObject(pasted1, true)
    const pasted2 = cloneCleanEditableObject(copied2, true)
    setPartSelectionHighlight(pasted1, false)
    setPartSelectionHighlight(pasted2, true)
    disposeObjectResources(copied2)

    assert.equal(geoDisposed, 0, 'shared geometry must not be disposed across duplicate cycles')
    assert.equal(missingDisposed, 0, 'missingColorMaterial must not be disposed across duplicate cycles')
    assert.equal(directDisposed, 0, 'DirectColor material must not be disposed across duplicate cycles')

    for (const target of [part, pasted1, pasted2]) {
        const mesh = target.children.find((child): child is Mesh => child instanceof Mesh)
        assert.ok(mesh)
        assert.equal(mesh.visible, true)
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
        assert.equal(mats.length, 3)
        for (const slot of mats) {
            assert.ok(slot instanceof MeshStandardMaterial)
            assert.equal(slot.transparent, false)
            assert.equal(slot.opacity, 1)
            assert.equal(slot.depthWrite, true)
        }
    }
    assert.equal((mat4 as MeshStandardMaterial).emissive.r, 0, 'original palette material must remain unhighlighted')
})

test('Bug (1b): duplicating a selected part during FEM ghostMode yields opaque visible surfaces instead of 0.1 ghost wireframe', () => {
    const model = new Group()
    const part = new Group()
    part.name = '3001.dat'
    part.userData['id'] = 'ghost-src'
    const geo = new BoxGeometry(20, 24, 40)
    // Emissive selection clone without ORIGINAL_MATERIALS (e.g. from missingColorMaterial / pre-selected mesh)
    const preSelectedMat = new MeshStandardMaterial({ color: 0xd0d0d0 })
    preSelectedMat.emissive.setScalar(0.1)
    const mesh = new Mesh(geo, preSelectedMat)
    const edgeMat = new LineBasicMaterial({ color: 0x000000 })
    const lines = new LineSegments(new BufferGeometry(), edgeMat)
    part.add(mesh, lines)
    model.add(part)

    // Simulate FEM overlay in ghostMode = true
    const overlay = createFemOverlay(model, createBrickFemResult('ghost-src'), {
        ghostMode: true,
        showOverlay: true
    })
    assert.ok(overlay)

    // Re-applying selection highlight in ghost mode creates a ghost-selection clone; copy while in ghost mode
    setPartSelectionHighlight(part, true)
    assert.equal(isGhostMaterial(mesh.material), true, 'ghost selection clone must be tracked in GHOST_MATERIALS')
    const copied = cloneCleanEditableObject(part, true)
    restoreFemGhostMaterials(model)

    const pasted = cloneCleanEditableObject(copied, true)
    model.add(pasted)
    setPartSelectionHighlight(pasted, true)

    const pastedMesh = pasted.children.find((child): child is Mesh => child instanceof Mesh)
    assert.ok(pastedMesh)
    const pastedMat = pastedMesh.material
    assert.ok(pastedMat instanceof MeshStandardMaterial)
    assert.equal(isGhostMaterial(pastedMat), false)
    assert.equal(pastedMat.transparent, false, 'duplicated brick surface must not stay ghost-transparent')
    assert.equal(pastedMat.opacity, 1, 'duplicated brick surface must be opaque (opacity=1), not 0.1 ghost')
    assert.equal(pastedMat.depthWrite, true)

    removeExistingFemOverlays(model)
})

test('Bug (2): restoreFemGhostMaterials -> clone(true) leaves no plain JSON userData.originalMaterial and never throws dispose is not a function', () => {
    const model = new Group()
    const parsed = new Group()
    const geo = new BoxGeometry(20, 24, 40)
    const mat4 = new MeshStandardMaterial({ color: 0xc91a09 })
    mat4.userData['code'] = '4'
    const rawMesh = new Mesh(geo, mat4)
    parsed.add(rawMesh)
    const part = instantiateWrappedPart(parsed, 'save-1', '3001.dat')
    assert.ok(part)
    const mesh = part.children.find((child): child is Mesh => child instanceof Mesh)
    assert.ok(mesh)

    // Simulate legacy userData.originalMaterial prior to ghost mode + selection
    mesh.userData['originalMaterial'] = mat4
    model.add(part)

    const overlay = createFemOverlay(model, createBrickFemResult('save-1'), {
        ghostMode: true,
        showOverlay: true
    })
    assert.ok(overlay)

    setPartSelectionHighlight(part, true)
    // Simulate legacy ghost userData.originalMaterial prior to restoreFemGhostMaterials (triggers femOverlay:1120 leak)
    mesh.userData['originalMaterial'] = mesh.material
    restoreFemGhostMaterials(model)

    const clonedForSave = part.clone(true)
    const clonedMesh = clonedForSave.children.find((child): child is Mesh => child instanceof Mesh)
    assert.ok(clonedMesh)
    assert.equal(
        clonedMesh.userData['originalMaterial'],
        undefined,
        'userData.originalMaterial must be deleted so Object3D.clone does not produce a plain JSON object without dispose()'
    )

    // Simulate corrupt plain-object userData.originalMaterial and string color slots during cleanup/save disposal
    clonedMesh.userData['originalMaterial'] = { uuid: 'stale-json', type: 'MeshStandardMaterial' }
    clonedMesh.material = [
        new MeshStandardMaterial({ color: 0xff0000 }),
        '16' as unknown as Material,
        { uuid: 'corrupt-slot' } as unknown as Material
    ]

    assert.doesNotThrow(() => {
        disposeTransientMaterialSlots(clonedMesh.material, new Set())
        disposeObjectResources(clonedForSave)
    })

    // Also test non-Material entries passed into cloneCleanEditableObject & setOriginalMaterial
    const weirdGroup = new Group()
    const weirdMesh = new Mesh(new BoxGeometry(1, 1, 1), ['16' as unknown as Material])
    const origForWeird = getOriginalMaterial(mesh)
    if (origForWeird) {
        setOriginalMaterial(weirdMesh, origForWeird)
    }
    weirdGroup.add(weirdMesh)
    assert.doesNotThrow(() => {
        const cleaned = cloneCleanEditableObject(weirdGroup, true)
        disposeObjectResources(cleaned)
    })

    removeExistingFemOverlays(model)
})
