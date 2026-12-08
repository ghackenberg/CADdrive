import assert from 'node:assert/strict'
import test from 'node:test'

import * as React from 'react'
import * as ReactDOM from 'react-dom'
import * as ReactDOMServer from 'react-dom/server'
import {
    BoxGeometry,
    BoxHelper,
    BufferGeometry,
    GridHelper,
    Group,
    LineBasicMaterial,
    LineSegments,
    Material,
    Mesh,
    MeshBasicMaterial,
    MeshPhongMaterial,
    MeshStandardMaterial,
    PerspectiveCamera,
    Quaternion,
    Raycaster,
    ShaderMaterial,
    Vector3
} from 'three'

import { VersionRead } from 'productboard-common'

import { ModelTreeDiff } from '../src/scripts/components/widgets/ModelTreeDiff'
import { ModelView3D } from '../src/scripts/components/widgets/ModelView3D'
import { UnreachableChange } from '../src/scripts/functions/compareVariants'
import { getEditorBoxColor } from '../src/scripts/functions/editor'
import { FEM_OVERLAY_GROUP_NAME } from '../src/scripts/functions/femOverlay'
import { COMPARE_OUTLINE_GROUP_NAME, isCompareOutlineObject, isIgnoredFramingObject } from '../src/scripts/functions/modelFraming'
import {
    buildCompareDiffRoleMaps,
    collapseOneSidedSubtrees,
    CompareDiffPartRole,
    CompareDisplayMode,
    computeModelTreeDiff,
    filterModelTreeDiff,
    isIgnoredDiffObject,
    ModelTreeDiffNode
} from '../src/scripts/functions/modelTreeDiff'
import { initializeScene } from '../src/scripts/functions/render'
import {
    getVariantCollageOverlayColor,
    VARIANT_COLLAGE_GROUP_FLAG,
    VARIANT_COLLAGE_OVERLAY_FLAG,
    VARIANT_COLLAGE_OVERLAY_NAME
} from '../src/scripts/functions/variantCollageLayout'

function makeVersion(versionId: string, major: number, minor: number, patch: number): VersionRead {
    return {
        userId: 'user-1',
        productId: 'prod-1',
        versionId,
        created: 1700000000000,
        updated: 1700000000000,
        deleted: 0,
        modelType: 'ldraw-model',
        deltaType: 'ldraw-delta',
        imageType: 'png',
        baseVersionIds: [],
        major,
        minor,
        patch,
        description: `Version ${major}.${minor}.${patch}`
    }
}

function makeBrickPart(options: {
    name?: string
    id?: string
    colorHex?: number
    colorCode?: number | string
    originalColorHex?: number
    originalColorCode?: number | string
    position?: [number, number, number]
    quaternion?: [number, number, number, number]
    scale?: [number, number, number]
    size?: [number, number, number]
    submodel?: boolean
}): Group {
    const group = new Group()
    group.name = options.name ?? '3001.dat'
    if (options.id) {
        group.userData['id'] = options.id
    }
    if (options.submodel) {
        group.userData['isSubmodel'] = true
    }
    if (options.position) {
        group.position.set(...options.position)
    }
    if (options.quaternion) {
        group.quaternion.set(...options.quaternion)
    }
    if (options.scale) {
        group.scale.set(...options.scale)
    }

    const [sx, sy, sz] = options.size ?? [2, 1, 4]
    const mat = new MeshStandardMaterial({ color: options.colorHex ?? 0xcc0000 })
    if (options.colorCode !== undefined) {
        mat.userData['code'] = options.colorCode
    }
    const mesh = new Mesh(new BoxGeometry(sx, sy, sz), mat)
    if (options.originalColorHex !== undefined || options.originalColorCode !== undefined) {
        const origMat = new MeshStandardMaterial({
            color: options.originalColorHex ?? options.colorHex ?? 0xcc0000
        })
        if (options.originalColorCode !== undefined) {
            origMat.userData['code'] = options.originalColorCode
        }
        mesh.userData['originalMaterial'] = origMat
    }
    group.add(mesh)
    return group
}

function findNodeByDisplayName(node: ModelTreeDiffNode, displayName: string): ModelTreeDiffNode | undefined {
    const snap = node.snapshotA ?? node.snapshotB
    if (snap?.displayName === displayName) {
        return node
    }
    for (const child of node.children) {
        const match = findNodeByDisplayName(child, displayName)
        if (match) {
            return match
        }
    }
    return undefined
}

test('computeModelTreeDiff: handles empty and single-sided model inputs', () => {
    const empty = computeModelTreeDiff(undefined, undefined)
    assert.equal(empty.hasDifferences, false)
    assert.deepEqual(empty.counts, { onlyA: 0, onlyB: 0, modified: 0, unchanged: 0, totalDiffs: 0 })

    const modelA = new Group()
    modelA.name = 'model-a'
    modelA.add(
        makeBrickPart({ name: '3001.dat', id: 'p1' }),
        makeBrickPart({ name: '3002.dat', id: 'p2' })
    )

    const onlyA = computeModelTreeDiff(modelA, undefined)
    assert.equal(onlyA.hasDifferences, true)
    assert.equal(onlyA.root.status, 'only-a')
    assert.equal(onlyA.counts.onlyA, 2)
    assert.equal(onlyA.counts.totalDiffs, 2)

    const modelB = new Group()
    modelB.name = 'model-b'
    modelB.add(makeBrickPart({ name: '3003.dat', id: 'p3' }))

    const onlyB = computeModelTreeDiff(undefined, modelB)
    assert.equal(onlyB.hasDifferences, true)
    assert.equal(onlyB.root.status, 'only-b')
    assert.equal(onlyB.counts.onlyB, 1)
})

test('computeModelTreeDiff: detects identical models and excludes helper/overlay objects', () => {
    const modelA = new Group()
    modelA.name = 'Chassis'
    modelA.add(
        makeBrickPart({ name: '3001.dat', id: 'p1', colorCode: 4, colorHex: 0xc91a09, position: [0, 0, 0] }),
        makeBrickPart({ name: '3002.dat', id: 'p2', colorCode: 1, colorHex: 0x0055bf, position: [20, 0, 0] })
    )

    const helperBox = new Group()
    helperBox.name = 'box'
    const manipulator = new Group()
    manipulator.name = 'manipulator'
    const femOverlay = new Group()
    femOverlay.name = FEM_OVERLAY_GROUP_NAME
    const collageOverlay = new Group()
    collageOverlay.name = VARIANT_COLLAGE_OVERLAY_NAME
    collageOverlay.userData[VARIANT_COLLAGE_OVERLAY_FLAG] = true
    const grid = new GridHelper(10, 10)
    const boxHelper = new BoxHelper(modelA)

    assert.equal(isIgnoredDiffObject(grid), true)
    assert.equal(isIgnoredDiffObject(boxHelper), true)
    assert.equal(isIgnoredDiffObject(helperBox), true)
    assert.equal(isIgnoredDiffObject(manipulator), true)
    assert.equal(isIgnoredDiffObject(femOverlay), true)
    assert.equal(isIgnoredDiffObject(collageOverlay), true)

    modelA.add(helperBox, manipulator, femOverlay, collageOverlay, grid, boxHelper)

    const modelB = new Group()
    modelB.name = 'Chassis'
    modelB.add(
        makeBrickPart({ name: '3001.dat', id: 'p1', colorCode: 4, colorHex: 0xc91a09, position: [0, 0, 0] }),
        makeBrickPart({ name: '3002.dat', id: 'p2', colorCode: 1, colorHex: 0x0055bf, position: [20, 0, 0] })
    )

    const result = computeModelTreeDiff(modelA, modelB)
    assert.equal(result.hasDifferences, false)
    assert.equal(result.root.status, 'unchanged')
    assert.deepEqual(result.counts, { onlyA: 0, onlyB: 0, modified: 0, unchanged: 2, totalDiffs: 0 })
    assert.equal(filterModelTreeDiff(result.root, 'diff'), null)
})

test('computeModelTreeDiff: detects only-a, only-b, moved, rotated (with -q equivalence), scaled, color, renamed, and type changes', () => {
    const qRotA = new Quaternion().setFromAxisAngle({ x: 0, y: 1, z: 0 } as never, Math.PI / 2)
    const qIdent = new Quaternion(0, 0, 0, 1)
    const qNegIdent: [number, number, number, number] = [-qIdent.x, -qIdent.y, -qIdent.z, -qIdent.w]

    const modelA = new Group()
    modelA.name = 'Robot'
    modelA.add(
        makeBrickPart({ name: '3001.dat', id: 'same-antipodal', quaternion: [qIdent.x, qIdent.y, qIdent.z, qIdent.w] }),
        makeBrickPart({ name: '3002.dat', id: 'moved-color', colorCode: 4, colorHex: 0xc91a09, position: [0, 0, 0] }),
        makeBrickPart({
            name: '3003.dat',
            id: 'rot-scale',
            quaternion: [qRotA.x, qRotA.y, qRotA.z, qRotA.w],
            scale: [1, 1, 1]
        }),
        makeBrickPart({ name: 'Arm_Left', id: 'renamed-type', submodel: false }),
        makeBrickPart({ name: '3004.dat', id: 'only-a-part' })
    )

    const modelB = new Group()
    modelB.name = 'Robot'
    modelB.add(
        makeBrickPart({ name: '3001.dat', id: 'same-antipodal', quaternion: qNegIdent }),
        makeBrickPart({ name: '3002.dat', id: 'moved-color', colorCode: 14, colorHex: 0xf2cd37, position: [10, 0, 0] }),
        makeBrickPart({
            name: '3003.dat',
            id: 'rot-scale',
            quaternion: [0, 0, 0, 1],
            scale: [1.5, 1, 1]
        }),
        makeBrickPart({ name: 'Arm_Right', id: 'renamed-type', submodel: true }),
        makeBrickPart({ name: '3005.dat', id: 'only-b-part' })
    )

    const result = computeModelTreeDiff(modelA, modelB)
    assert.equal(result.hasDifferences, true)
    assert.deepEqual(result.counts, { onlyA: 1, onlyB: 1, modified: 3, unchanged: 1, totalDiffs: 5 })

    const sameNode = result.root.children.find(c => c.snapshotA?.stableId === 'id:same-antipodal')
    assert.ok(sameNode)
    assert.equal(sameNode.status, 'unchanged')
    assert.deepEqual(sameNode.changes, [])

    const movedColorNode = result.root.children.find(c => c.snapshotA?.stableId === 'id:moved-color')
    assert.ok(movedColorNode)
    assert.equal(movedColorNode.status, 'modified')
    assert.deepEqual(movedColorNode.changes, ['moved', 'color'])

    const rotScaleNode = result.root.children.find(c => c.snapshotA?.stableId === 'id:rot-scale')
    assert.ok(rotScaleNode)
    assert.deepEqual(rotScaleNode.changes, ['rotated', 'scaled'])

    const renamedTypeNode = result.root.children.find(c => c.snapshotA?.stableId === 'id:renamed-type')
    assert.ok(renamedTypeNode)
    assert.deepEqual(renamedTypeNode.changes, ['renamed', 'type'])

    assert.equal(result.root.children.some(c => c.status === 'only-a' && c.snapshotA?.stableId === 'id:only-a-part'), true)
    assert.equal(result.root.children.some(c => c.status === 'only-b' && c.snapshotB?.stableId === 'id:only-b-part'), true)
})

test('computeModelTreeDiff: matches .ldr/.mpd parts without persistent IDs across reorder, add, remove, and move', () => {
    const modelA = new Group()
    modelA.name = 'car.ldr'
    modelA.add(
        makeBrickPart({ name: '3001.dat', id: 'rand-a1', colorCode: 4, colorHex: 0xc91a09, position: [0, 0, 0] }),
        makeBrickPart({ name: '3002.dat', id: 'rand-a2', colorCode: 1, colorHex: 0x0055bf, position: [40, 0, 0] }),
        makeBrickPart({ name: '3004.dat', id: 'rand-a3', colorCode: 15, colorHex: 0xffffff, position: [80, 0, 0] })
    )

    const modelB = new Group()
    modelB.name = 'car.ldr'
    modelB.add(
        makeBrickPart({ name: '3005.dat', id: 'rand-b0', colorCode: 0, colorHex: 0x1b2a34, position: [-20, 0, 0] }),
        makeBrickPart({ name: '3002.dat', id: 'rand-b1', colorCode: 1, colorHex: 0x0055bf, position: [40, 0, 0] }),
        makeBrickPart({ name: '3001.dat', id: 'rand-b2', colorCode: 4, colorHex: 0xc91a09, position: [12, 0, 0] })
    )

    const result = computeModelTreeDiff(modelA, modelB)
    assert.equal(result.hasDifferences, true)
    assert.equal(result.counts.unchanged, 1, '3002.dat matches unchanged despite different random IDs and order')
    assert.equal(result.counts.modified, 1, '3001.dat matches as moved instead of false only-a + only-b')
    assert.equal(result.counts.onlyA, 1, '3004.dat is only in A')
    assert.equal(result.counts.onlyB, 1, '3005.dat is only in B')

    const moved3001 = findNodeByDisplayName(result.root, '2×4 Brick')
    assert.ok(moved3001)
    assert.equal(moved3001.status, 'modified')
    assert.deepEqual(moved3001.changes, ['moved'])
})

test('computeModelTreeDiff: detects geometry diffs on unnamed STL/STEP meshes and nested submodel/UVR diffs', () => {
    // 1. Unnamed STL/STEP mesh geometry change on root
    const stlA = new Group()
    stlA.name = 'bracket.stl'
    stlA.add(new Mesh(new BoxGeometry(10, 10, 10), new MeshBasicMaterial({ color: 0x64748b })))

    const stlB = new Group()
    stlB.name = 'bracket.stl'
    stlB.add(new Mesh(new BoxGeometry(18, 10, 10), new MeshBasicMaterial({ color: 0x64748b })))

    const stlDiff = computeModelTreeDiff(stlA, stlB)
    assert.equal(stlDiff.hasDifferences, true)
    assert.equal(stlDiff.root.status, 'modified')
    assert.deepEqual(stlDiff.root.changes, ['geometry'])
    assert.equal(stlDiff.counts.modified, 1)

    // 2. Nested UVR variant collage + submodel filtering
    const makeUvrModel = (includeSpoiler: boolean, wingColorHex: number): Group => {
        const root = new Group()
        root.name = 'Drone Collage'

        const variantA = new Group()
        variantA.name = 'Sport Variant'
        variantA.userData['variantId'] = 'var-sport'
        variantA.userData['isSubmodel'] = true

        const wingSub = new Group()
        wingSub.name = 'Wing Assembly'
        wingSub.userData['id'] = 'sub-wing'
        wingSub.userData['isSubmodel'] = true
        wingSub.add(
            makeBrickPart({
                name: '3001.dat (REQ:wing)',
                id: 'leaf-wing',
                colorHex: wingColorHex,
                originalColorCode: wingColorHex === 0x2563eb ? 1 : 4
            })
        )
        variantA.add(wingSub)

        if (includeSpoiler) {
            variantA.add(makeBrickPart({ name: '3003.dat (EXCL:base)', id: 'spoiler-part' }))
        }

        const unchangedVariant = new Group()
        unchangedVariant.name = 'Cargo Variant'
        unchangedVariant.userData['variantId'] = 'var-cargo'
        unchangedVariant.userData['isSubmodel'] = true
        unchangedVariant.add(makeBrickPart({ name: '3002.dat', id: 'cargo-brick' }))

        root.add(variantA, unchangedVariant)
        return root
    }

    const uvrDiff = computeModelTreeDiff(makeUvrModel(false, 0x2563eb), makeUvrModel(true, 0xdc2626))
    assert.equal(uvrDiff.hasDifferences, true)
    assert.equal(uvrDiff.counts.onlyB, 1)
    assert.equal(uvrDiff.counts.modified, 1)
    assert.equal(uvrDiff.counts.unchanged, 2) // Cargo Variant + its 3002.dat leaf

    const filtered = filterModelTreeDiff(uvrDiff.root, 'diff')
    assert.ok(filtered)
    assert.equal(filtered.children.length, 1, 'Unchanged Cargo Variant subtree is pruned in diff filter')
    assert.equal(filtered.children[0].snapshotA?.displayName, 'Sport Variant')
    assert.equal(filtered.children[0].diffCounts.totalDiffs, 2)
})

test('ModelTreeDiff SSR: renders waiting, identical, diff tree, diff-only filter, and selected node inspector', () => {
    const versionA = makeVersion('ver-2', 0, 2, 0)
    const versionB = makeVersion('ver-1', 0, 1, 0)

    const waitingHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelTreeDiff, { modelA: undefined, modelB: undefined, versionA, versionB })
    )
    assert.ok(waitingHtml.includes('Waiting for both 3D models...'))

    const modelA = new Group()
    modelA.name = 'Model'
    modelA.add(
        makeBrickPart({ name: '3001.dat', id: 'p1', colorCode: 4, colorHex: 0xc91a09, position: [0, 0, 0] }),
        makeBrickPart({ name: '3002.dat', id: 'p2', colorCode: 1, colorHex: 0x0055bf, position: [20, 0, 0] }),
        makeBrickPart({ name: '3004.dat', id: 'p3', colorCode: 15, colorHex: 0xffffff, position: [40, 0, 0] })
    )

    const identicalHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelTreeDiff, { modelA, modelB: modelA, versionA, versionB })
    )
    assert.ok(identicalHtml.includes('Identical model structure and parts'))
    assert.ok(identicalHtml.includes('Unchanged: 3'))

    const modelB = new Group()
    modelB.name = 'Model'
    modelB.add(
        makeBrickPart({ name: '3001.dat', id: 'p1', colorCode: 14, colorHex: 0xf2cd37, position: [10, 0, 0] }),
        makeBrickPart({ name: '3002.dat', id: 'p2', colorCode: 1, colorHex: 0x0055bf, position: [20, 0, 0] }),
        makeBrickPart({ name: '3005.dat', id: 'p4', colorCode: 2, colorHex: 0x237841, position: [60, 0, 0] })
    )

    const diffResult = computeModelTreeDiff(modelA, modelB)
    const changedNode = diffResult.root.children.find(c => c.status === 'modified')
    assert.ok(changedNode)

    const diffHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelTreeDiff, {
            modelA,
            modelB,
            versionA,
            versionB,
            initialSelectedKey: changedNode.key
        })
    )
    assert.ok(diffHtml.includes('Only in v0.2.0: 1'))
    assert.ok(diffHtml.includes('Only in v0.1.0: 1'))
    assert.ok(diffHtml.includes('Changed: 1'))
    assert.ok(diffHtml.includes('Unchanged: 1'))
    assert.ok(diffHtml.includes('3 changes'))
    assert.ok(diffHtml.includes('>Only in v0.2.0<'))
    assert.ok(diffHtml.includes('>Only in v0.1.0<'))
    assert.ok(diffHtml.includes('>Changed<'))
    assert.ok(diffHtml.includes('>Moved<'))
    assert.ok(diffHtml.includes('>Color<'))
    assert.ok(diffHtml.includes('>v0.2.0<'))
    assert.ok(diffHtml.includes('>v0.1.0<'))
    assert.equal(diffHtml.includes('A (v0.2.0)'), false)
    assert.equal(diffHtml.includes('B (v0.1.0)'), false)
    assert.equal(diffHtml.includes('Meshes / Verts'), false)
    assert.ok(diffHtml.includes('Shape detail'))
    assert.ok(diffHtml.includes('3D shapes and points'))
    assert.ok(diffHtml.includes('#4 (#c91a09)'))
    assert.ok(diffHtml.includes('#14 (#f2cd37)'))
    assert.ok(diffHtml.includes('10, 0, 0'))
    assert.ok(diffHtml.includes('class="widget model-tree model-tree-diff"'))
    assert.ok(diffHtml.includes('class="model-tree-list model-tree-diff-list root"'))
    assert.ok(diffHtml.includes('class="model-tree-node model-tree-diff-node"'))
    assert.ok(diffHtml.includes('class="model-tree-node-btn model-tree-diff-node-btn"'))
    assert.ok(diffHtml.includes('class="model-tree-toggle-btn model-tree-diff-toggle"'))
    assert.equal(diffHtml.includes('model-tree-diff-toggle-spacer'), false)
    assert.equal(diffHtml.includes('model-tree-diff-item'), false)
    assert.match(diffHtml, /<\/button><span class="model-tree-diff-badges">/)
    assert.ok(diffHtml.includes('model-tree-type-icon model-graph-type-icon type-root'))
    assert.ok(diffHtml.includes('model-tree-type-icon model-graph-type-icon type-part'))
    assert.ok(diffHtml.includes('<svg'))
    assert.equal(diffHtml.includes('<img'), false)
    assert.equal(diffHtml.includes('/src/images/types/'), false)
    assert.ok(diffHtml.includes('>Part<'))

    const filteredOnlyHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelTreeDiff, {
            modelA,
            modelB,
            versionA,
            versionB,
            initialFilter: 'diff'
        })
    )
    assert.equal(filteredOnlyHtml.includes('2×3 Brick'), false, 'Unchanged 3002.dat is hidden in Changes only view')
    assert.ok(filteredOnlyHtml.includes('2×4 Brick'))
    assert.ok(filteredOnlyHtml.includes('1×2 Brick'))
    assert.ok(filteredOnlyHtml.includes('1×1 Brick'))
})

test('computeModelTreeDiff & ModelTreeDiff SSR: classifies UVR nodeKind snapshots, detects UVR kind type diffs, and renders SVG node icons', () => {
    const makeUvrGroup = (submodelName: string, id: string): Group => {
        const group = new Group()
        group.name = submodelName
        group.userData['submodel'] = submodelName
        group.userData['isSubmodel'] = true
        group.userData['id'] = id
        return group
    }

    const modelA = new Group()
    modelA.name = 'main.ldr'
    modelA.add(
        makeUvrGroup('ct_ultralight.ldr', 'uvr-design'),
        makeUvrGroup('ft_cst_req_cover(ft_c_frame_small -> ft_c_cover_small).ldr', 'uvr-req'),
        makeUvrGroup('pt_prop_mount.ldr', 'uvr-group'),
        makeUvrGroup('ft_ma_xor_frame_size.ldr', 'uvr-frame-kind')
    )

    const modelB = new Group()
    modelB.name = 'main.ldr'
    modelB.add(
        makeUvrGroup('ct_ultralight.ldr', 'uvr-design'),
        makeUvrGroup('ft_cst_excl_prop(!(ft_c_frame_small & ft_c_prop_large)).ldr', 'uvr-req'),
        makeUvrGroup('pt_prop_mount.ldr', 'uvr-group'),
        makeUvrGroup('ft_ma_or_frame_size.ldr', 'uvr-frame-kind')
    )

    const diff = computeModelTreeDiff(modelA, modelB)
    assert.equal(diff.root.snapshotA?.nodeKind, 'root')

    const designNode = diff.root.children.find(c => c.snapshotA?.stableId === 'id:uvr-design')
    assert.equal(designNode?.snapshotA?.nodeKind, 'design')
    assert.equal(designNode?.status, 'unchanged')

    const groupNode = diff.root.children.find(c => c.snapshotA?.stableId === 'id:uvr-group')
    assert.equal(groupNode?.snapshotA?.nodeKind, 'group')
    assert.equal(groupNode?.status, 'unchanged')

    const reqToExcl = diff.root.children.find(c => c.snapshotA?.stableId === 'id:uvr-req')
    assert.equal(reqToExcl?.snapshotA?.nodeKind, 'requires')
    assert.equal(reqToExcl?.snapshotB?.nodeKind, 'excludes')
    assert.equal(reqToExcl?.changes.includes('type'), true)

    const xorToOr = diff.root.children.find(c => c.snapshotA?.stableId === 'id:uvr-frame-kind')
    assert.ok(xorToOr)
    assert.equal(xorToOr.snapshotA?.nodeKind, 'choice-xor')
    assert.equal(xorToOr.snapshotB?.nodeKind, 'choice-or')
    assert.deepEqual(xorToOr.changes, ['renamed', 'type'])

    const ssrHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelTreeDiff, {
            modelA,
            modelB,
            initialSelectedKey: xorToOr.key
        })
    )
    assert.ok(ssrHtml.includes('class="widget model-tree model-tree-diff"'))
    assert.ok(ssrHtml.includes('model-graph-type-icon type-design'))
    assert.ok(ssrHtml.includes('model-graph-type-icon type-requires'))
    assert.ok(ssrHtml.includes('model-graph-type-icon type-group'))
    assert.ok(ssrHtml.includes('model-graph-type-icon type-choice-xor'))
    assert.ok(ssrHtml.includes('Pick 1 Variant Group'))
    assert.ok(ssrHtml.includes('Pick 1+ Variant Group'))
    assert.equal(ssrHtml.includes('<img'), false)
    assert.equal(ssrHtml.includes('/src/images/types/'), false)
})

interface MockDiffRoot {
    querySelectorAll: (selector: string) => Array<{
        textContent: string
        getAttribute: (name: string) => string | null
        click: () => void
    }>
}

async function withMockDiffDom(run: (root: MockDiffRoot) => Promise<void> | void): Promise<void> {
    type Listener = (event: Record<string, unknown>) => void

    class MockNode {
        nodeType: number
        ownerDocument: MockDocument
        childNodes: MockNode[] = []
        parentNode: MockNode | null = null
        nodeValue: string | null = null
        listeners = new Map<string, Set<Listener>>()

        constructor(nodeType: number, ownerDocument: MockDocument) {
            this.nodeType = nodeType
            this.ownerDocument = ownerDocument
        }

        get firstChild(): MockNode | null {
            return this.childNodes[0] ?? null
        }

        get nextSibling(): MockNode | null {
            if (!this.parentNode) {
                return null
            }
            const idx = this.parentNode.childNodes.indexOf(this)
            return idx >= 0 && idx + 1 < this.parentNode.childNodes.length
                ? (this.parentNode.childNodes[idx + 1] ?? null)
                : null
        }

        get textContent(): string {
            if (this.nodeType === 3) {
                return this.nodeValue ?? ''
            }
            return this.childNodes.map(c => c.textContent).join('')
        }

        set textContent(value: string) {
            if (this.nodeType === 3) {
                this.nodeValue = value
                return
            }
            this.childNodes = []
            if (value) {
                this.appendChild(this.ownerDocument.createTextNode(value))
            }
        }

        appendChild(child: MockNode): MockNode {
            if (child.parentNode) {
                const idx = child.parentNode.childNodes.indexOf(child)
                if (idx >= 0) {
                    child.parentNode.childNodes.splice(idx, 1)
                }
            }
            child.parentNode = this
            this.childNodes.push(child)
            return child
        }

        insertBefore(child: MockNode, ref: MockNode | null): MockNode {
            if (!ref) {
                return this.appendChild(child)
            }
            if (child.parentNode) {
                const oldIdx = child.parentNode.childNodes.indexOf(child)
                if (oldIdx >= 0) {
                    child.parentNode.childNodes.splice(oldIdx, 1)
                }
            }
            const idx = this.childNodes.indexOf(ref)
            child.parentNode = this
            if (idx >= 0) {
                this.childNodes.splice(idx, 0, child)
            } else {
                this.childNodes.push(child)
            }
            return child
        }

        removeChild(child: MockNode): MockNode {
            const idx = this.childNodes.indexOf(child)
            if (idx >= 0) {
                this.childNodes.splice(idx, 1)
                child.parentNode = null
            }
            return child
        }

        contains(other: MockNode | null): boolean {
            let cur: MockNode | null = other
            while (cur) {
                if (cur === this) {
                    return true
                }
                cur = cur.parentNode
            }
            return false
        }

        addEventListener(type: string, listener: Listener): void {
            let set = this.listeners.get(type)
            if (!set) {
                set = new Set()
                this.listeners.set(type, set)
            }
            set.add(listener)
        }

        removeEventListener(type: string, listener: Listener): void {
            this.listeners.get(type)?.delete(listener)
        }

        dispatchEvent(event: Record<string, unknown>): boolean {
            if (!('target' in event)) {
                event['target'] = this
            }
            const bubbles = event['bubbles'] !== false
            let cur: MockNode | null = this
            while (cur) {
                event['currentTarget'] = cur
                const listeners = cur.listeners.get(String(event['type']))
                if (listeners) {
                    for (const fn of Array.from(listeners)) {
                        fn(event)
                    }
                }
                if (!bubbles) {
                    break
                }
                cur = cur.parentNode
            }
            return true
        }
    }

    class MockElement extends MockNode {
        tagName: string
        nodeName: string
        namespaceURI = 'http://www.w3.org/1999/xhtml'
        attributes = new Map<string, string>()
        style: Record<string, string> = {}
        dataset: Record<string, string> = {}

        constructor(tagName: string, ownerDocument: MockDocument) {
            super(1, ownerDocument)
            this.tagName = tagName.toUpperCase()
            this.nodeName = this.tagName
        }

        get children(): MockElement[] {
            return this.childNodes.filter((n): n is MockElement => n.nodeType === 1)
        }

        get className(): string {
            return this.attributes.get('class') || ''
        }

        set className(value: string) {
            if (value) {
                this.attributes.set('class', value)
            } else {
                this.attributes.delete('class')
            }
        }

        setAttribute(name: string, value: string): void {
            this.attributes.set(name, String(value))
        }

        getAttribute(name: string): string | null {
            return this.attributes.has(name) ? this.attributes.get(name)! : null
        }

        removeAttribute(name: string): void {
            this.attributes.delete(name)
        }

        querySelectorAll(selector: string): MockElement[] {
            const out: MockElement[] = []
            const cls = selector.startsWith('.') ? selector.slice(1) : null
            const attrMatch = /^\[([a-zA-Z0-9_-]+)=["']([^"']*)["']\]$/.exec(selector)
            const walk = (el: MockElement) => {
                for (const child of el.children) {
                    const matched = cls
                        ? child.className.split(/\s+/).includes(cls)
                        : attrMatch
                            ? child.getAttribute(attrMatch[1]!) === attrMatch[2]
                            : child.tagName === selector.toUpperCase()
                    if (matched) {
                        out.push(child)
                    }
                    walk(child)
                }
            }
            walk(this)
            return out
        }

        click(): void {
            this.dispatchEvent({
                type: 'click',
                bubbles: true,
                cancelable: true,
                preventDefault: () => {},
                stopPropagation: () => {}
            })
        }
    }

    class MockDocument {
        nodeType = 9
        documentElement: MockElement
        body: MockElement
        activeElement: MockElement | null = null
        constructor() {
            this.documentElement = new MockElement('html', this)
            this.body = new MockElement('body', this)
            this.documentElement.appendChild(this.body)
            this.activeElement = this.body
        }
        createElement(tag: string): MockElement {
            return new MockElement(tag, this)
        }
        createElementNS(_ns: string, tag: string): MockElement {
            return new MockElement(tag, this)
        }
        createTextNode(text: string): MockNode {
            const node = new MockNode(3, this)
            node.nodeValue = text
            return node
        }
        contains(other: MockNode | null): boolean {
            return this.documentElement.contains(other)
        }
        addEventListener(): void { /* noop */ }
        removeEventListener(): void { /* noop */ }
    }

    const g = globalThis as unknown as {
        document?: unknown
        window?: unknown
        Node?: unknown
        HTMLElement?: unknown
    }
    const prevDocument = g.document
    const prevWindow = g.window
    const prevNode = g.Node
    const prevHTMLElement = g.HTMLElement
    const doc = new MockDocument()
    const root = doc.createElement('div')
    doc.body.appendChild(root)
    g.document = doc
    g.window = {
        document: doc,
        HTMLIFrameElement: class MockHTMLIFrameElement {},
        getSelection: (): null => null,
        addEventListener: () => {},
        removeEventListener: () => {},
        setTimeout: globalThis.setTimeout.bind(globalThis),
        clearTimeout: globalThis.clearTimeout.bind(globalThis),
        requestAnimationFrame: () => 1,
        cancelAnimationFrame: () => {}
    }
    g.Node = MockNode
    g.HTMLElement = MockElement

    try {
        await run(root as unknown as MockDiffRoot)
    } finally {
        try {
            ReactDOM.unmountComponentAtNode(root as unknown as Element)
        } finally {
            if (prevDocument === undefined) delete g.document; else g.document = prevDocument
            if (prevWindow === undefined) delete g.window; else g.window = prevWindow
            if (prevNode === undefined) delete g.Node; else g.Node = prevNode
            if (prevHTMLElement === undefined) delete g.HTMLElement; else g.HTMLElement = prevHTMLElement
        }
    }
}

test('ModelTreeDiff: renders Hidden-Changes-Brücke banner, non-identical notice when hidden changes exist, and triggers onRevealOption on Show click', async () => {
    const versionA = makeVersion('ver-2', 0, 2, 0)
    const versionB = makeVersion('ver-1', 0, 1, 0)

    const visibleMatchA = new Group()
    visibleMatchA.name = 'Model'
    visibleMatchA.add(makeBrickPart({ name: '3001.dat', id: 'p1', colorCode: 4, colorHex: 0xc91a09, position: [0, 0, 0] }))

    const visibleMatchB = new Group()
    visibleMatchB.name = 'Model'
    visibleMatchB.add(makeBrickPart({ name: '3001.dat', id: 'p1', colorCode: 4, colorHex: 0xc91a09, position: [0, 0, 0] }))

    const unreachableTwo: UnreachableChange[] = [
        {
            featureId: 'ft_c_frame_large',
            label: 'Frame Large',
            status: 'changed',
            presence: 'both',
            reason: 'xor_conflict',
            conflictingFeatureIds: ['ft_c_frame_small']
        },
        {
            featureId: 'ft_oc_radar',
            label: 'Radar',
            status: 'only-b',
            presence: 'only-b',
            reason: 'unselected',
            conflictingFeatureIds: []
        }
    ]

    // 1) Identical visible parts + 2 hidden option changes -> never claims completely identical
    const hiddenZeroVisibleHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelTreeDiff, {
            modelA: visibleMatchA,
            modelB: visibleMatchB,
            versionA,
            versionB,
            unreachableChanges: unreachableTwo
        })
    )
    assert.ok(hiddenZeroVisibleHtml.includes('class="model-tree-diff-hidden-banner" role="status" aria-live="polite"'))
    assert.ok(hiddenZeroVisibleHtml.includes('0 differences shown (2 in other options; 2 total).'))
    assert.ok(hiddenZeroVisibleHtml.includes('Frame Large → Show'))
    assert.ok(hiddenZeroVisibleHtml.includes('Radar → Show'))
    assert.ok(hiddenZeroVisibleHtml.includes('No differences in currently shown options (2 changes in other options above).'))
    assert.equal(hiddenZeroVisibleHtml.includes('Identical model structure and parts'), false)

    // Singular phrasing when 1 hidden change exists
    const singleHiddenHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelTreeDiff, {
            modelA: visibleMatchA,
            modelB: visibleMatchB,
            versionA,
            versionB,
            unreachableChanges: [unreachableTwo[0]!]
        })
    )
    assert.ok(singleHiddenHtml.includes('0 differences shown (1 in other options; 1 total).'))
    assert.ok(singleHiddenHtml.includes('No differences in currently shown options (1 change in other options above).'))
    assert.equal(singleHiddenHtml.includes('Identical model structure and parts'), false)

    // Empty unreachableChanges still preserves exact identical message
    const emptyUnreachableHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelTreeDiff, {
            modelA: visibleMatchA,
            modelB: visibleMatchB,
            versionA,
            versionB,
            unreachableChanges: []
        })
    )
    assert.ok(emptyUnreachableHtml.includes('Identical model structure and parts'))
    assert.equal(emptyUnreachableHtml.includes('model-tree-diff-hidden-banner'), false)

    // 2) Visible differences + hidden changes -> shows "Showing X of Y differences (N in other options):" and fires onRevealOption on click
    const visibleDiffB = new Group()
    visibleDiffB.name = 'Model'
    visibleDiffB.add(makeBrickPart({ name: '3001.dat', id: 'p1', colorCode: 14, colorHex: 0xf2cd37, position: [10, 0, 0] }))

    const revealedIds: string[] = []
    await withMockDiffDom(async root => {
        ReactDOM.render(
            React.createElement(ModelTreeDiff, {
                modelA: visibleMatchA,
                modelB: visibleDiffB,
                versionA,
                versionB,
                unreachableChanges: unreachableTwo,
                onRevealOption: featureId => revealedIds.push(featureId)
            }),
            root as unknown as Element
        )
        await new Promise(resolve => setTimeout(resolve, 10))

        const banners = root.querySelectorAll('.model-tree-diff-hidden-banner')
        assert.equal(banners.length, 1)
        assert.equal(banners[0]!.getAttribute('role'), 'status')
        assert.equal(banners[0]!.getAttribute('aria-live'), 'polite')
        assert.ok(banners[0]!.textContent.includes('Showing 1 of 3 differences (2 in other options):'))

        const buttons = root.querySelectorAll('.model-tree-diff-hidden-btn')
        assert.equal(buttons.length, 2)
        assert.equal(buttons[0]!.textContent, 'Frame Large → Show')
        assert.equal(buttons[1]!.textContent, 'Radar → Show')

        buttons[0]!.click()
        buttons[1]!.click()
        assert.deepEqual(revealedIds, ['ft_c_frame_large', 'ft_oc_radar'])
    })
})

test('ModelTreeDiff treeOnly: renders edge-to-edge changes-only tree without summary, toolbar, hidden-banner, identical notice, or inspector while keeping selectable node buttons, pruning unchanged branches, and preserving expand chevrons', async () => {
    const versionA = makeVersion('ver-2', 0, 2, 0)
    const versionB = makeVersion('ver-1', 0, 1, 0)

    const waitingHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelTreeDiff, {
            modelA: undefined,
            modelB: undefined,
            versionA,
            versionB,
            treeOnly: true
        })
    )
    assert.ok(waitingHtml.includes('model-tree-diff-waiting is-tree-only'))
    assert.ok(waitingHtml.includes('Waiting for both 3D models...'))

    const modelA = new Group()
    modelA.name = 'Model'
    modelA.add(
        makeBrickPart({ name: '3001.dat', id: 'p1', colorCode: 4, colorHex: 0xc91a09, position: [0, 0, 0] }),
        makeBrickPart({ name: '3002.dat', id: 'p2', colorCode: 1, colorHex: 0x0055bf, position: [20, 0, 0] })
    )

    const modelB = new Group()
    modelB.name = 'Model'
    modelB.add(
        makeBrickPart({ name: '3001.dat', id: 'p1', colorCode: 14, colorHex: 0xf2cd37, position: [10, 0, 0] }),
        makeBrickPart({ name: '3002.dat', id: 'p2', colorCode: 1, colorHex: 0x0055bf, position: [20, 0, 0] })
    )

    const unreachable: UnreachableChange[] = [
        {
            featureId: 'ft_c_radar',
            label: 'Radar',
            status: 'only-b',
            presence: 'only-b',
            reason: 'unselected',
            conflictingFeatureIds: []
        }
    ]

    const identicalTreeOnlyHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelTreeDiff, {
            modelA,
            modelB: modelA,
            versionA,
            versionB,
            treeOnly: true,
            unreachableChanges: unreachable
        })
    )
    assert.ok(identicalTreeOnlyHtml.includes('class="widget model-tree model-tree-diff is-tree-only"'))
    assert.ok(identicalTreeOnlyHtml.includes('compare-details-placeholder'))
    assert.ok(identicalTreeOnlyHtml.includes('No changes to display.'))
    assert.equal(identicalTreeOnlyHtml.includes('model-tree-diff-tree-scroll'), false)
    assert.equal(identicalTreeOnlyHtml.includes('model-tree-toggle-btn'), false)
    assert.equal(identicalTreeOnlyHtml.includes('2×4 Brick'), false)
    assert.equal(identicalTreeOnlyHtml.includes('2×3 Brick'), false)
    assert.equal(identicalTreeOnlyHtml.includes('model-tree-diff-summary'), false)
    assert.equal(identicalTreeOnlyHtml.includes('model-tree-diff-toolbar'), false)
    assert.equal(identicalTreeOnlyHtml.includes('model-tree-diff-hidden-banner'), false)
    assert.equal(identicalTreeOnlyHtml.includes('model-tree-diff-identical'), false)
    assert.equal(identicalTreeOnlyHtml.includes('model-tree-diff-inspector'), false)
    assert.equal(identicalTreeOnlyHtml.includes('model-tree-diff-inspector-hint'), false)
    assert.equal(identicalTreeOnlyHtml.includes('Expand all'), false)
    assert.equal(identicalTreeOnlyHtml.includes('Changes only'), false)

    const diffTreeOnlyHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelTreeDiff, {
            modelA,
            modelB,
            versionA,
            versionB,
            treeOnly: true,
            unreachableChanges: unreachable
        })
    )
    assert.ok(diffTreeOnlyHtml.includes('class="model-tree-diff-tree-scroll"'))
    assert.ok(diffTreeOnlyHtml.includes('2×4 Brick'))
    assert.equal(diffTreeOnlyHtml.includes('2×3 Brick'), false)
    assert.ok(diffTreeOnlyHtml.includes('>Moved<'))
    assert.ok(diffTreeOnlyHtml.includes('>Color<'))
    assert.ok(diffTreeOnlyHtml.includes('<button type="button" class="model-tree-node-btn model-tree-diff-node-btn" aria-pressed="false">'))
    const treeButtons: string[] = diffTreeOnlyHtml.match(/<button\b[^>]*>/g) ?? []
    assert.equal(treeButtons.length, 3)
    assert.equal(treeButtons.filter(tag => tag.includes('model-tree-toggle-btn')).length, 1)
    assert.equal(treeButtons.filter(tag => tag.includes('model-tree-diff-node-btn')).length, 2)

    await withMockDiffDom(async root => {
        ReactDOM.render(
            React.createElement(ModelTreeDiff, {
                modelA,
                modelB,
                versionA,
                versionB,
                treeOnly: true
            }),
            root as unknown as Element
        )
        await new Promise(resolve => setTimeout(resolve, 10))

        const allButtons = root.querySelectorAll('button')
        assert.equal(allButtons.length, 3)
        const toggleButtons = root.querySelectorAll('.model-tree-toggle-btn')
        assert.equal(toggleButtons.length, 1)
        const nodeButtons = root.querySelectorAll('.model-tree-diff-node-btn')
        assert.equal(nodeButtons.length, 2)
        const toggleBtn = toggleButtons[0]!
        assert.ok(toggleBtn.getAttribute('class').includes('model-tree-toggle-btn'))
        assert.equal(toggleBtn.getAttribute('aria-expanded'), 'true')
        assert.equal(root.querySelectorAll('[role="treeitem"]').length, 2)

        toggleBtn.click()
        await new Promise(resolve => setTimeout(resolve, 10))
        assert.equal(toggleBtn.getAttribute('aria-expanded'), 'false')
        assert.equal(root.querySelectorAll('[role="treeitem"]').length, 1)

        toggleBtn.click()
        await new Promise(resolve => setTimeout(resolve, 10))
        assert.equal(toggleBtn.getAttribute('aria-expanded'), 'true')
        assert.equal(root.querySelectorAll('[role="treeitem"]').length, 2)
    })

    // Submodel with own changes and only unchanged children: keeps the submodel row without stale chevrons or unchanged children
    const makeOwnChangeSub = (posX: number): Group => {
        const root = new Group()
        root.name = 'Model'
        const sub = new Group()
        sub.name = 'Moved Subassembly'
        sub.userData['id'] = 'moved-sub'
        sub.userData['isSubmodel'] = true
        sub.position.set(posX, 0, 0)
        sub.add(makeBrickPart({ name: '3003.dat', id: 'unchanged-sub-brick', colorCode: 1, colorHex: 0x0055bf }))
        root.add(sub)
        return root
    }
    const ownChangeHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelTreeDiff, {
            modelA: makeOwnChangeSub(0),
            modelB: makeOwnChangeSub(15),
            versionA,
            versionB,
            treeOnly: true
        })
    )
    assert.ok(ownChangeHtml.includes('Moved Subassembly'))
    assert.ok(ownChangeHtml.includes('>Changed<'))
    assert.ok(ownChangeHtml.includes('>Moved<'))
    assert.equal(ownChangeHtml.includes('2×2 Brick'), false)
    assert.equal(ownChangeHtml.includes('Collapse Moved Subassembly'), false)
    assert.equal(ownChangeHtml.includes('Expand Moved Subassembly'), false)
    assert.equal((ownChangeHtml.match(/status-subtree/g) ?? []).length, 1)
    assert.ok(ownChangeHtml.includes('>1 change<'))
})

test('collapseOneSidedSubtrees & ModelTreeDiff: compresses complete only-a/only-b subtrees to their topmost node in treeOnly mode while keeping full subtrees by default', async () => {
    const versionA = makeVersion('ver-2', 0, 2, 0)
    const versionB = makeVersion('ver-1', 0, 1, 0)

    const makeSubmodel = (name: string, id: string): Group => {
        const sub = new Group()
        sub.name = name
        sub.userData['id'] = id
        sub.userData['isSubmodel'] = true
        return sub
    }

    const modelA = new Group()
    modelA.name = 'Drone'

    const sharedPodA = makeSubmodel('Shared Pod', 'pod')
    sharedPodA.add(makeBrickPart({ name: '3001.dat', id: 'core-brick', colorCode: 1, colorHex: 0x0055bf }))
    const removedPodBracket = makeSubmodel('Removed Pod Bracket', 'pod-bracket')
    removedPodBracket.add(
        makeBrickPart({ name: '3002.dat', id: 'bracket-bolt-1' }),
        makeBrickPart({ name: '3003.dat', id: 'bracket-bolt-2' })
    )
    sharedPodA.add(removedPodBracket)

    const removedWing = makeSubmodel('Removed Wing Assembly', 'wing-a')
    const removedFlap = makeSubmodel('Hidden Wing Flap', 'flap-a')
    removedFlap.add(makeBrickPart({ name: '3004.dat', id: 'flap-brick' }))
    removedWing.add(
        removedFlap,
        makeBrickPart({ name: '3005.dat', id: 'wing-spar' })
    )
    modelA.add(sharedPodA, removedWing)

    const modelB = new Group()
    modelB.name = 'Drone'

    const sharedPodB = makeSubmodel('Shared Pod', 'pod')
    sharedPodB.add(makeBrickPart({ name: '3001.dat', id: 'core-brick', colorCode: 1, colorHex: 0x0055bf }))

    const addedRadar = makeSubmodel('Added Radar Assembly', 'radar-b')
    const addedDish = makeSubmodel('Hidden Radar Dish', 'dish-b')
    addedDish.add(makeBrickPart({ name: '3020.dat', id: 'dish-plate' }))
    addedRadar.add(
        addedDish,
        makeBrickPart({ name: '3021.dat', id: 'radar-mount' })
    )
    modelB.add(sharedPodB, addedRadar)

    // 1) Pure tree helper tests
    const diff = computeModelTreeDiff(modelA, modelB)
    assert.equal(diff.counts.onlyA, 7)
    assert.equal(diff.counts.onlyB, 4)
    const compressed = collapseOneSidedSubtrees(diff.root)
    assert.equal(compressed.children.length, 3)

    const compressedWing = findNodeByDisplayName(compressed, 'Removed Wing Assembly')
    assert.ok(compressedWing)
    assert.equal(compressedWing.status, 'only-a')
    assert.equal(compressedWing.children.length, 0)
    assert.equal(compressedWing.hasChildChanges, false)
    assert.deepEqual(compressedWing.diffCounts, { onlyA: 1, onlyB: 0, modified: 0, unchanged: 0, totalDiffs: 1 })

    const compressedRadar = findNodeByDisplayName(compressed, 'Added Radar Assembly')
    assert.ok(compressedRadar)
    assert.equal(compressedRadar.status, 'only-b')
    assert.equal(compressedRadar.children.length, 0)
    assert.equal(compressedRadar.hasChildChanges, false)
    assert.deepEqual(compressedRadar.diffCounts, { onlyA: 0, onlyB: 1, modified: 0, unchanged: 0, totalDiffs: 1 })

    const compressedPod = findNodeByDisplayName(compressed, 'Shared Pod')
    assert.ok(compressedPod)
    assert.equal(compressedPod.status, 'modified')
    assert.equal(compressedPod.children.length, 2)
    assert.equal(compressedPod.diffCounts.totalDiffs, 1)
    const compressedBracket = findNodeByDisplayName(compressedPod, 'Removed Pod Bracket')
    assert.ok(compressedBracket)
    assert.equal(compressedBracket.children.length, 0)

    assert.equal(findNodeByDisplayName(compressed, 'Hidden Wing Flap'), undefined)
    assert.equal(findNodeByDisplayName(compressed, 'Hidden Radar Dish'), undefined)
    assert.equal(compressed.diffCounts.totalDiffs, 3)

    // Referential identity preserved when no one-sided subtree has descendants
    const flatA = new Group()
    flatA.name = 'Flat'
    flatA.add(makeBrickPart({ name: '3001.dat', id: 'f1' }))
    const flatB = new Group()
    flatB.name = 'Flat'
    flatB.add(makeBrickPart({ name: '3002.dat', id: 'f2' }))
    const flatDiff = computeModelTreeDiff(flatA, flatB)
    assert.equal(collapseOneSidedSubtrees(flatDiff.root), flatDiff.root)

    // 2) ModelTreeDiff treeOnly SSR & DOM: hides unchanged nodes/branches, hides descendants of only-a/only-b subtrees, and removes their chevrons
    const treeOnlyHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelTreeDiff, {
            modelA,
            modelB,
            versionA,
            versionB,
            treeOnly: true
        })
    )
    assert.ok(treeOnlyHtml.includes('Shared Pod'))
    assert.equal(treeOnlyHtml.includes('2×4 Brick'), false)
    assert.ok(treeOnlyHtml.includes('Removed Pod Bracket'))
    assert.ok(treeOnlyHtml.includes('Removed Wing Assembly'))
    assert.ok(treeOnlyHtml.includes('Added Radar Assembly'))
    assert.equal(treeOnlyHtml.includes('Hidden Wing Flap'), false)
    assert.equal(treeOnlyHtml.includes('Hidden Radar Dish'), false)
    assert.equal(treeOnlyHtml.includes('2×3 Brick'), false)
    assert.equal(treeOnlyHtml.includes('1×2 Brick'), false)
    assert.equal(treeOnlyHtml.includes('2×2 Plate'), false)
    assert.ok(treeOnlyHtml.includes('>1 change<'))
    assert.ok(treeOnlyHtml.includes('>3 changes<'))
    assert.equal(treeOnlyHtml.includes('Expand Removed Wing Assembly'), false)
    assert.equal(treeOnlyHtml.includes('Collapse Removed Wing Assembly'), false)
    assert.equal(treeOnlyHtml.includes('Collapse Added Radar Assembly'), false)
    assert.equal(treeOnlyHtml.includes('Collapse Removed Pod Bracket'), false)
    assert.ok(treeOnlyHtml.includes('Collapse Shared Pod'))

    await withMockDiffDom(async root => {
        ReactDOM.render(
            React.createElement(ModelTreeDiff, {
                modelA,
                modelB,
                versionA,
                versionB,
                treeOnly: true
            }),
            root as unknown as Element
        )
        await new Promise(resolve => setTimeout(resolve, 10))

        // Treeitems: Drone (root), Shared Pod, Removed Pod Bracket, Removed Wing Assembly, Added Radar Assembly = 5 (unchanged 2x4 Brick is pruned)
        const items = root.querySelectorAll('[role="treeitem"]')
        assert.equal(items.length, 5)
        const toggleButtons = root.querySelectorAll('.model-tree-toggle-btn')
        assert.equal(toggleButtons.length, 2) // Only Drone & Shared Pod have expandable children
    })

    // 3) Default ModelTreeDiff (treeOnly=false, e.g., Merge view) preserves full subtrees unless collapseOneSidedSubtrees is passed
    const fullHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelTreeDiff, {
            modelA,
            modelB,
            versionA,
            versionB
        })
    )
    assert.ok(fullHtml.includes('Hidden Wing Flap'))
    assert.ok(fullHtml.includes('Hidden Radar Dish'))
    assert.ok(fullHtml.includes('Collapse Removed Wing Assembly'))
    assert.ok(fullHtml.includes('Collapse Added Radar Assembly'))

    const explicitCollapsedHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelTreeDiff, {
            modelA,
            modelB,
            versionA,
            versionB,
            collapseOneSidedSubtrees: true
        })
    )
    assert.ok(explicitCollapsedHtml.includes('Removed Wing Assembly'))
    assert.equal(explicitCollapsedHtml.includes('Hidden Wing Flap'), false)
    assert.equal(explicitCollapsedHtml.includes('Hidden Radar Dish'), false)
})

test('computeModelTreeDiff: preserves real parent.children scene paths across ignored helpers and unnamed wrapper groups', () => {
    const modelA = new Group()
    modelA.name = 'Root'
    const gridHelper = new GridHelper(10, 10)
    const boxHelper = new BoxHelper(new Mesh(new BoxGeometry(1, 1, 1)))
    const wrapperA = new Group() // unnamed wrapper at index 2
    const manipulatorA = new Group()
    manipulatorA.name = 'manipulator'
    const wrappedPartA = makeBrickPart({ name: '3001.dat', id: 'wrapped-part', colorCode: 4, colorHex: 0xc91a09 })
    wrapperA.add(manipulatorA, wrappedPartA) // wrappedPartA at 0-2-1
    const directPartA = makeBrickPart({ name: '3002.dat', id: 'direct-part', position: [0, 0, 0] })
    modelA.add(gridHelper, boxHelper, wrapperA, directPartA) // directPartA at 0-3

    const modelB = new Group()
    modelB.name = 'Root'
    const directPartB = makeBrickPart({ name: '3002.dat', id: 'direct-part', position: [12, 0, 0] }) // directPartB at 0-0
    const wrapperB = new Group() // unnamed wrapper at index 1
    const wrappedPartB = makeBrickPart({ name: '3001.dat', id: 'wrapped-part', colorCode: 14, colorHex: 0xf2cd37 }) // wrappedPartB at 0-1-0
    wrapperB.add(wrappedPartB)
    modelB.add(directPartB, wrapperB)

    const diff = computeModelTreeDiff(modelA, modelB)
    assert.equal(diff.root.snapshotA?.path, '0')
    assert.equal(diff.root.snapshotB?.path, '0')

    const wrappedNode = diff.root.children.find(c => c.snapshotA?.stableId === 'id:wrapped-part')
    assert.ok(wrappedNode)
    assert.equal(wrappedNode.snapshotA?.path, '0-2-1')
    assert.equal(wrappedNode.snapshotB?.path, '0-1-0')

    const directNode = diff.root.children.find(c => c.snapshotA?.stableId === 'id:direct-part')
    assert.ok(directNode)
    assert.equal(directNode.snapshotA?.path, '0-3')
    assert.equal(directNode.snapshotB?.path, '0-0')
})

test('ModelTreeDiff treeOnly: supports click selection & toggle-deselect across status types, collapsed subtrees, and controlled re-sync on model updates', async () => {
    const versionA = makeVersion('ver-2', 0, 2, 0)
    const versionB = makeVersion('ver-1', 0, 1, 0)

    const makeSubmodel = (name: string, id: string): Group => {
        const sub = new Group()
        sub.name = name
        sub.userData['id'] = id
        sub.userData['isSubmodel'] = true
        return sub
    }

    const modelA = new Group()
    modelA.name = 'Model'
    const removedSub = makeSubmodel('Removed Bracket', 'sub-removed')
    removedSub.add(makeBrickPart({ name: '3004.dat', id: 'rem-leaf' }))
    const sharedPodA = makeSubmodel('Shared Pod', 'sub-shared')
    sharedPodA.add(
        makeBrickPart({ name: '3001.dat', id: 'p-moved', colorCode: 4, colorHex: 0xc91a09, position: [0, 0, 0] }),
        makeBrickPart({ name: '3002.dat', id: 'p-same', colorCode: 1, colorHex: 0x0055bf, position: [20, 0, 0] })
    )
    modelA.add(removedSub, sharedPodA)

    const modelB = new Group()
    modelB.name = 'Model'
    const sharedPodB = makeSubmodel('Shared Pod', 'sub-shared')
    sharedPodB.add(
        makeBrickPart({ name: '3001.dat', id: 'p-moved', colorCode: 14, colorHex: 0xf2cd37, position: [15, 0, 0] }),
        makeBrickPart({ name: '3002.dat', id: 'p-same', colorCode: 1, colorHex: 0x0055bf, position: [20, 0, 0] })
    )
    const addedSub = makeSubmodel('Added Radar', 'sub-added')
    addedSub.add(makeBrickPart({ name: '3005.dat', id: 'add-leaf' }))
    modelB.add(sharedPodB, addedSub)

    await withMockDiffDom(async root => {
        const uncontrolledSelections: Array<ModelTreeDiffNode | undefined> = []
        ReactDOM.render(
            React.createElement(ModelTreeDiff, {
                modelA,
                modelB,
                versionA,
                versionB,
                treeOnly: true,
                onSelectNode: node => uncontrolledSelections.push(node)
            }),
            root as unknown as Element
        )
        await new Promise(resolve => setTimeout(resolve, 10))

        const findNodeBtn = (text: string) =>
            root.querySelectorAll('.model-tree-diff-node-btn').find(btn => btn.textContent.includes(text))

        const removedBtn = findNodeBtn('Removed Bracket')
        const addedBtn = findNodeBtn('Added Radar')
        const podBtn = findNodeBtn('Shared Pod')
        const movedBrickBtn = findNodeBtn('2×4 Brick')
        assert.ok(removedBtn && addedBtn && podBtn && movedBrickBtn)

        // 1) Click only-a compressed subtree node
        removedBtn.click()
        await new Promise(resolve => setTimeout(resolve, 10))
        assert.equal(uncontrolledSelections.at(-1)?.status, 'only-a')
        assert.equal(uncontrolledSelections.at(-1)?.snapshotA?.path, '0-0')
        assert.equal(uncontrolledSelections.at(-1)?.snapshotB, undefined)
        assert.equal(removedBtn.getAttribute('aria-pressed'), 'true')
        assert.equal(root.querySelectorAll('[aria-selected="true"]').length, 1)
        assert.equal(root.querySelectorAll('.is-selected').length, 1)

        // 2) Click only-b compressed subtree node
        addedBtn.click()
        await new Promise(resolve => setTimeout(resolve, 10))
        assert.equal(uncontrolledSelections.at(-1)?.status, 'only-b')
        assert.equal(uncontrolledSelections.at(-1)?.snapshotA, undefined)
        assert.equal(uncontrolledSelections.at(-1)?.snapshotB?.path, '0-1')
        assert.equal(removedBtn.getAttribute('aria-pressed'), 'false')
        assert.equal(addedBtn.getAttribute('aria-pressed'), 'true')

        // 3) Click modified submodel & collapse its subtree -> remains selectable and toggleable
        podBtn.click()
        await new Promise(resolve => setTimeout(resolve, 10))
        assert.equal(uncontrolledSelections.at(-1)?.status, 'modified')
        assert.equal(uncontrolledSelections.at(-1)?.snapshotA?.path, '0-1')
        assert.equal(uncontrolledSelections.at(-1)?.snapshotB?.path, '0-0')

        const podToggle = root.querySelectorAll('.model-tree-toggle-btn').find(btn =>
            (btn.getAttribute('aria-label') || '').includes('Shared Pod')
        )
        assert.ok(podToggle)
        podToggle.click()
        await new Promise(resolve => setTimeout(resolve, 10))
        assert.equal(podToggle.getAttribute('aria-expanded'), 'false')
        assert.equal(findNodeBtn('2×4 Brick'), undefined)
        assert.equal(findNodeBtn('Shared Pod')?.getAttribute('aria-pressed'), 'true')

        // Toggle-deselect on collapsed submodel row
        findNodeBtn('Shared Pod')!.click()
        await new Promise(resolve => setTimeout(resolve, 10))
        assert.equal(uncontrolledSelections.at(-1), undefined)
        assert.equal(findNodeBtn('Shared Pod')?.getAttribute('aria-pressed'), 'false')

        // Re-expand Shared Pod and test leaf selection + toggle-deselect
        podToggle.click()
        await new Promise(resolve => setTimeout(resolve, 10))
        const brickBtn = findNodeBtn('2×4 Brick')
        assert.ok(brickBtn)
        brickBtn.click()
        await new Promise(resolve => setTimeout(resolve, 10))
        assert.equal(uncontrolledSelections.at(-1)?.snapshotA?.path, '0-1-0')
        assert.equal(uncontrolledSelections.at(-1)?.snapshotB?.path, '0-0-0')
        assert.equal(brickBtn.getAttribute('aria-pressed'), 'true')

        brickBtn.click()
        await new Promise(resolve => setTimeout(resolve, 10))
        assert.equal(uncontrolledSelections.at(-1), undefined)
        assert.equal(brickBtn.getAttribute('aria-pressed'), 'false')

        // 4) Controlled selection + re-sync on model updates without firing on initial mount
        let controlledKey: string | null = null
        const controlledCalls: Array<ModelTreeDiffNode | undefined> = []
        const renderControlled = (nextModelA: Group, nextModelB: Group) => {
            ReactDOM.render(
                React.createElement(ModelTreeDiff, {
                    modelA: nextModelA,
                    modelB: nextModelB,
                    versionA,
                    versionB,
                    treeOnly: true,
                    selectedKey: controlledKey,
                    onSelectNode: node => {
                        controlledCalls.push(node)
                        controlledKey = node?.key ?? null
                        renderControlled(nextModelA, nextModelB)
                    }
                }),
                root as unknown as Element
            )
        }

        renderControlled(modelA, modelB)
        await new Promise(resolve => setTimeout(resolve, 10))
        assert.equal(controlledCalls.length, 0, 'Initial mount must not fire onSelectNode')

        findNodeBtn('2×4 Brick')!.click()
        await new Promise(resolve => setTimeout(resolve, 10))
        assert.equal(controlledCalls.length, 1)
        assert.equal(controlledCalls[0]?.snapshotB?.path, '0-0-0')

        // Model B updated: extra part prepended inside Shared Pod shifts p-moved from 0-0-0 to 0-0-1
        const modelBShifted = new Group()
        modelBShifted.name = 'Model'
        const shiftedPodB = makeSubmodel('Shared Pod', 'sub-shared')
        shiftedPodB.add(
            makeBrickPart({ name: '3003.dat', id: 'p-extra', colorCode: 2, colorHex: 0x257a3e }),
            makeBrickPart({ name: '3001.dat', id: 'p-moved', colorCode: 14, colorHex: 0xf2cd37, position: [15, 0, 0] }),
            makeBrickPart({ name: '3002.dat', id: 'p-same', colorCode: 1, colorHex: 0x0055bf, position: [20, 0, 0] })
        )
        const addedSubShifted = makeSubmodel('Added Radar', 'sub-added')
        addedSubShifted.add(makeBrickPart({ name: '3005.dat', id: 'add-leaf' }))
        modelBShifted.add(shiftedPodB, addedSubShifted)

        renderControlled(modelA, modelBShifted)
        await new Promise(resolve => setTimeout(resolve, 10))
        assert.equal(controlledCalls.length, 2)
        assert.equal(controlledCalls[1]?.snapshotA?.path, '0-1-0')
        assert.equal(controlledCalls[1]?.snapshotB?.path, '0-0-1')

        // Select p-extra (only-b), then switch modelB back to original (p-extra removed) -> clears selection via onSelectNode(undefined)
        const extraBtn = findNodeBtn('2×2 Brick')
        assert.ok(extraBtn)
        extraBtn.click()
        await new Promise(resolve => setTimeout(resolve, 10))
        assert.equal(controlledCalls.length, 3)
        assert.equal(controlledCalls[2]?.status, 'only-b')

        renderControlled(modelA, modelB)
        await new Promise(resolve => setTimeout(resolve, 10))
        assert.equal(controlledCalls.length, 4)
        assert.equal(controlledCalls[3], undefined)
        assert.equal(controlledKey, null)
    })
})

test('ModelView3D compare selection: highlights selected & compareSelected subtrees, shows BoxHelpers, styles variant collage overlays, syncs theme, and cleans up on clear & unmount', () => {
    const g = globalThis as unknown as {
        document?: unknown
        window?: unknown
    }
    const prevDocument = g.document
    const prevWindow = g.window
    const mockHtml = {
        getAttribute: (name: string) => (name === 'data-theme' ? 'light' : null)
    }
    let currentThemeAttr: 'light' | 'dark' = 'light'
    mockHtml.getAttribute = (name: string) => (name === 'data-theme' ? currentThemeAttr : null)
    g.document = { documentElement: mockHtml }
    g.window = {
        devicePixelRatio: 1,
        matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
        removeEventListener: () => {},
        setTimeout: globalThis.setTimeout.bind(globalThis),
        clearTimeout: globalThis.clearTimeout.bind(globalThis)
    }

    try {
        const makeMeshPart = (name: string, id: string, colorHex: number, x: number): Group => {
            const grp = new Group()
            grp.name = name
            grp.userData['id'] = id
            grp.position.set(x, 0, 0)
            const mat = new MeshStandardMaterial({ color: colorHex })
            const mesh = new Mesh(new BoxGeometry(4, 2, 4), mat)
            grp.add(mesh)
            return grp
        }

        const model = new Group()
        model.name = 'ModelA'
        model.userData[VARIANT_COLLAGE_GROUP_FLAG] = true
        model.userData['variantLayout'] = [
            { id: 'var-sport', name: 'Sport', displayName: 'Sport', minX: -5, maxX: 5, minY: -2, maxY: 2, minZ: -5, maxZ: 5, width: 10, height: 4, depth: 10 },
            { id: 'var-cargo', name: 'Cargo', displayName: 'Cargo', minX: 15, maxX: 25, minY: -2, maxY: 2, minZ: -5, maxZ: 5, width: 10, height: 4, depth: 10 }
        ]
        const subA = new Group()
        subA.name = 'Sport Variant'
        subA.userData['isSubmodel'] = true
        subA.userData['variantId'] = 'var-sport'
        const partA1 = makeMeshPart('3001.dat', 'a1', 0xc91a09, 0)
        const partA2 = makeMeshPart('3002.dat', 'a2', 0x0055bf, 4)
        subA.add(partA1, partA2)
        const siblingA = makeMeshPart('3003.dat', 'a3', 0x257a3e, 20)
        siblingA.userData['variantId'] = 'var-cargo'
        model.add(subA, siblingA)

        const compareModel = new Group()
        compareModel.name = 'ModelB'
        compareModel.userData[VARIANT_COLLAGE_GROUP_FLAG] = true
        compareModel.userData['variantLayout'] = [
            { id: 'var-sport', name: 'Sport', displayName: 'Sport', minX: -5, maxX: 5, minY: -2, maxY: 2, minZ: -5, maxZ: 5, width: 10, height: 4, depth: 10 },
            { id: 'var-cargo', name: 'Cargo', displayName: 'Cargo', minX: 15, maxX: 25, minY: -2, maxY: 2, minZ: -5, maxZ: 5, width: 10, height: 4, depth: 10 }
        ]
        const partB1 = makeMeshPart('3004.dat', 'b1', 0xf2cd37, 0)
        const subB = new Group()
        subB.name = 'Cargo Variant'
        subB.userData['isSubmodel'] = true
        subB.userData['variantId'] = 'var-cargo'
        const partB2 = makeMeshPart('3005.dat', 'b2', 0x7c3aed, 20)
        subB.add(partB2)
        compareModel.add(partB1, subB)

        const origMatA1 = (partA1.children[0] as Mesh).material as MeshStandardMaterial
        const origMatA2 = (partA2.children[0] as Mesh).material as MeshStandardMaterial
        const origMatSiblingA = (siblingA.children[0] as Mesh).material as MeshStandardMaterial
        const origMatB1 = (partB1.children[0] as Mesh).material as MeshStandardMaterial
        const origMatB2 = (partB2.children[0] as Mesh).material as MeshStandardMaterial

        const props: {
            model: Group
            compareModel: Group
            selected?: string[]
            compareSelected?: string[]
            showBackgroundGrid: boolean
            update: number
        } = {
            model,
            compareModel,
            selected: ['0-0'], // subA subtree (a1 + a2, var-sport)
            compareSelected: ['0-1'], // subB subtree (b2, var-cargo)
            showBackgroundGrid: false,
            update: 0
        }

        const view = new ModelView3D(props) as unknown as {
            props: typeof props
            scene: ReturnType<typeof initializeScene>
            camera: PerspectiveCamera
            renderer: Record<string, unknown>
            orbit: { enabled: boolean; target: Vector3; target0: Vector3; position0: Vector3; update: () => void; reset: () => void; removeEventListener: () => void; dispose: () => void }
            div: { current: { offsetWidth: number; offsetHeight: number; childElementCount: number; removeEventListener: () => void } }
            currentTheme: 'light' | 'dark'
            modelAnchor: Group
            compareAnchor: Group
            modelVariantOverlay?: Group
            compareVariantOverlay?: Group
            modelSelectionBox?: BoxHelper
            compareSelectionBox?: BoxHelper
            scratchSelectionMesh?: Mesh
            select_cache?: Record<string, Material | Material[]>
            lastCanvasWidth: number
            lastCanvasHeight: number
            lastPixelRatio: number
            update: number
            reload: () => boolean
            applyThemeUpdate: (next: 'light' | 'dark') => void
            componentWillUnmount: () => void
        }

        let renderCount = 0
        view.currentTheme = 'light'
        view.scene = initializeScene('light')
        view.modelAnchor = new Group()
        view.compareAnchor = new Group()
        view.scene.add(view.modelAnchor, view.compareAnchor)
        view.camera = new PerspectiveCamera(45, 800 / 600, 1, 1000)
        view.orbit = {
            enabled: false,
            target: new Vector3(),
            target0: new Vector3(),
            position0: new Vector3(),
            update: () => {},
            reset: () => {},
            removeEventListener: () => {},
            dispose: () => {}
        }
        view.div = {
            current: {
                offsetWidth: 800,
                offsetHeight: 600,
                childElementCount: 0,
                removeEventListener: () => {}
            }
        }
        view.lastCanvasWidth = 800
        view.lastCanvasHeight = 600
        view.lastPixelRatio = 1
        view.update = -1
        view.renderer = {
            domElement: { width: 800, height: 600 },
            setPixelRatio: () => {},
            setSize: () => {},
            setScissorTest: () => {},
            setViewport: () => {},
            setScissor: () => {},
            setAnimationLoop: () => {},
            dispose: () => {},
            forceContextLoss: () => {},
            render: () => {
                renderCount += 1
            }
        }

        view.reload()

        // 1) Emissive selection applies to subtrees in both model and compareModel, leaving siblings untouched
        const selMatA1 = (partA1.children[0] as Mesh).material as MeshStandardMaterial
        const selMatA2 = (partA2.children[0] as Mesh).material as MeshStandardMaterial
        const selMatB2 = (partB2.children[0] as Mesh).material as MeshStandardMaterial
        assert.notEqual(selMatA1, origMatA1)
        assert.notEqual(selMatA2, origMatA2)
        assert.notEqual(selMatB2, origMatB2)
        assert.ok(Math.abs(selMatA1.emissive.r - 0.1) < 1e-6)
        assert.ok(Math.abs(selMatA2.emissive.r - 0.1) < 1e-6)
        assert.ok(Math.abs(selMatB2.emissive.r - 0.1) < 1e-6)
        assert.equal((siblingA.children[0] as Mesh).material, origMatSiblingA)
        assert.equal((partB1.children[0] as Mesh).material, origMatB1)

        // 2) Both BoxHelper selection overlays are created, visible, colored, and non-raycastable
        assert.ok(view.modelSelectionBox instanceof BoxHelper)
        assert.ok(view.compareSelectionBox instanceof BoxHelper)
        assert.equal(view.modelSelectionBox.visible, true)
        assert.equal(view.compareSelectionBox.visible, true)
        assert.equal(view.modelSelectionBox.parent, view.modelAnchor)
        assert.equal(view.compareSelectionBox.parent, view.compareAnchor)
        assert.equal(view.modelSelectionBox.userData['isSelectionBox'], true)
        assert.equal(view.compareSelectionBox.userData['isSelectionBox'], true)
        const lightBoxColor = getEditorBoxColor('light')
        assert.equal((view.modelSelectionBox.material as LineBasicMaterial).color.getHex(), lightBoxColor)
        assert.equal((view.compareSelectionBox.material as LineBasicMaterial).color.getHex(), lightBoxColor)
        const raycaster = new Raycaster()
        assert.equal(raycaster.intersectObject(view.modelSelectionBox, true).length, 0)

        // 3) Variant collage overlays highlight only selected variant wireframes
        const checkOverlaySelection = (overlay: Group | undefined, selectedVariantId: string | null, expectedBoxHex: number, defaultHex: number) => {
            assert.ok(overlay)
            const sharedMat = overlay.userData['sharedOverlayMaterial'] as LineBasicMaterial
            const selectedMat = overlay.userData['selectedOverlayMaterial'] as LineBasicMaterial | undefined
            assert.equal(sharedMat.color.getHex(), defaultHex)
            if (selectedVariantId) {
                assert.ok(selectedMat)
                assert.equal(selectedMat.color.getHex(), expectedBoxHex)
            }
            overlay.traverse(node => {
                if (node instanceof LineSegments) {
                    const vid = node.userData['variantId']
                    if (vid === selectedVariantId && selectedMat) {
                        assert.equal(node.material, selectedMat)
                    } else {
                        assert.equal(node.material, sharedMat)
                    }
                }
            })
        }
        checkOverlaySelection(view.modelVariantOverlay, 'var-sport', lightBoxColor, getVariantCollageOverlayColor('primary', 'light'))
        checkOverlaySelection(view.compareVariantOverlay, 'var-cargo', lightBoxColor, getVariantCollageOverlayColor('compare', 'light'))

        // 4) Theme update syncs selection BoxHelpers and selected overlay materials to dark mode
        currentThemeAttr = 'dark'
        view.applyThemeUpdate('dark')
        const darkBoxColor = getEditorBoxColor('dark')
        assert.equal((view.modelSelectionBox.material as LineBasicMaterial).color.getHex(), darkBoxColor)
        assert.equal((view.compareSelectionBox.material as LineBasicMaterial).color.getHex(), darkBoxColor)
        checkOverlaySelection(view.modelVariantOverlay, 'var-sport', darkBoxColor, getVariantCollageOverlayColor('primary', 'dark'))
        checkOverlaySelection(view.compareVariantOverlay, 'var-cargo', darkBoxColor, getVariantCollageOverlayColor('compare', 'dark'))

        // 5) Clearing selection reverts materials, hides BoxHelpers, resets collage overlay wires, and triggers paint
        let disposedSelMaterials = 0
        for (const mat of [selMatA1, selMatA2, selMatB2]) {
            const origDispose = mat.dispose.bind(mat)
            mat.dispose = () => {
                disposedSelMaterials += 1
                origDispose()
            }
        }
        const rendersBeforeClear = renderCount
        props.selected = []
        props.compareSelected = []
        const didPaintOnClear = view.reload()
        assert.equal(didPaintOnClear, true)
        assert.ok(renderCount > rendersBeforeClear)
        assert.equal(disposedSelMaterials, 3)
        assert.equal((partA1.children[0] as Mesh).material, origMatA1)
        assert.equal((partA2.children[0] as Mesh).material, origMatA2)
        assert.equal((partB2.children[0] as Mesh).material, origMatB2)
        assert.equal(view.modelSelectionBox?.visible, false)
        assert.equal(view.compareSelectionBox?.visible, false)
        checkOverlaySelection(view.modelVariantOverlay, null, darkBoxColor, getVariantCollageOverlayColor('primary', 'dark'))
        checkOverlaySelection(view.compareVariantOverlay, null, darkBoxColor, getVariantCollageOverlayColor('compare', 'dark'))

        // 6) Re-select then unmount: reverts materials and disposes BoxHelpers, scratch mesh, and overlays
        props.selected = ['0-0-0'] // a1
        props.compareSelected = ['0-1'] // subB (b2)
        view.reload()
        assert.notEqual((partA1.children[0] as Mesh).material, origMatA1)
        assert.notEqual((partB2.children[0] as Mesh).material, origMatB2)
        assert.equal(view.modelSelectionBox?.visible, true)
        assert.equal(view.compareSelectionBox?.visible, true)

        const modelBox = view.modelSelectionBox!
        const compareBox = view.compareSelectionBox!
        const scratchGeo = view.scratchSelectionMesh!.geometry
        const scratchMat = view.scratchSelectionMesh!.material as Material
        const primarySelectedOverlayMat = view.modelVariantOverlay!.userData['selectedOverlayMaterial'] as Material
        let disposedResources = 0
        for (const obj of [modelBox, compareBox, scratchGeo, scratchMat, primarySelectedOverlayMat]) {
            const origDispose = obj.dispose.bind(obj)
            obj.dispose = () => {
                disposedResources += 1
                origDispose()
            }
        }

        view.componentWillUnmount()
        assert.equal(disposedResources, 5)
        assert.equal(modelBox.parent, null)
        assert.equal(compareBox.parent, null)
        assert.equal(view.modelSelectionBox, undefined)
        assert.equal(view.compareSelectionBox, undefined)
        assert.equal(view.scratchSelectionMesh, undefined)
        assert.equal(view.select_cache, undefined)
        assert.equal((partA1.children[0] as Mesh).material, origMatA1)
        assert.equal((partB2.children[0] as Mesh).material, origMatB2)
    } finally {
        if (prevDocument === undefined) {
            delete g.document
        } else {
            g.document = prevDocument
        }
        if (prevWindow === undefined) {
            delete g.window
        } else {
            g.window = prevWindow
        }
    }
})

test('buildCompareDiffRoleMaps: handles container modified nodes, rigid-body moved submodels, non-spatial parent edits, one-sided subtrees, and outline ignore guards', () => {
    const outlineGroup = new Group()
    outlineGroup.name = COMPARE_OUTLINE_GROUP_NAME
    assert.equal(isCompareOutlineObject(outlineGroup), true)
    assert.equal(isIgnoredDiffObject(outlineGroup), true)
    assert.equal(isIgnoredFramingObject(outlineGroup), true)

    const makeSubAssembly = (name: string, id: string, posX = 0): Group => {
        const sub = new Group()
        sub.name = name
        sub.userData['id'] = id
        sub.userData['isSubmodel'] = true
        sub.position.set(posX, 0, 0)
        return sub
    }

    const modelA = new Group()
    modelA.name = 'Assembly'
    const unchangedTopA = makeBrickPart({ name: '3001.dat', id: 'top-unchanged', colorHex: 0x2563eb }) // 0-0
    const movedSubA = makeSubAssembly('MovedSub', 'moved-sub', 0) // 0-1
    const movedChildA = makeBrickPart({ name: '3002.dat', id: 'moved-child', colorHex: 0x16a34a }) // 0-1-0
    const movedOnlyAA = makeBrickPart({ name: '3003.dat', id: 'moved-only-a', colorHex: 0xef4444 }) // 0-1-1
    movedSubA.add(movedChildA, movedOnlyAA)
    const colorParentA = makeSubAssembly('ColorSub', 'color-sub') // 0-2
    const colorDirectMeshA = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ color: 0xcc0000 })) // 0-2-0 (unnamed mesh on ColorSub)
    const colorUnchangedChildA = makeBrickPart({ name: '3004.dat', id: 'color-unchanged-child', colorHex: 0x111111 }) // 0-2-1
    colorParentA.add(colorDirectMeshA, colorUnchangedChildA)
    const wrapperA = new Group() // 0-3 unnamed wrapper
    const onlyAWrapperChild = makeBrickPart({ name: '3005.dat', id: 'only-a-wrap', colorHex: 0x333333 }) // 0-3-0
    wrapperA.add(onlyAWrapperChild)
    modelA.add(unchangedTopA, movedSubA, colorParentA, wrapperA)

    const modelB = new Group()
    modelB.name = 'Assembly'
    const unchangedTopB = makeBrickPart({ name: '3001.dat', id: 'top-unchanged', colorHex: 0x2563eb }) // 0-0
    const movedSubB = makeSubAssembly('MovedSub', 'moved-sub', 15) // 0-1 (moved!)
    const movedChildB = makeBrickPart({ name: '3002.dat', id: 'moved-child', colorHex: 0x16a34a }) // 0-1-0
    movedSubB.add(movedChildB)
    const colorParentB = makeSubAssembly('ColorSub', 'color-sub') // 0-2
    const colorDirectMeshB = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ color: 0x00cc00 })) // 0-2-0 (color changed!)
    const colorUnchangedChildB = makeBrickPart({ name: '3004.dat', id: 'color-unchanged-child', colorHex: 0x111111 }) // 0-2-1
    colorParentB.add(colorDirectMeshB, colorUnchangedChildB)
    const onlyBB = makeBrickPart({ name: '3006.dat', id: 'only-b', colorHex: 0x444444 }) // 0-3
    modelB.add(unchangedTopB, movedSubB, colorParentB, onlyBB)

    const diff = computeModelTreeDiff(modelA, modelB)
    assert.equal(diff.root.status, 'modified')
    assert.equal(diff.root.hasOwnChanges, false)

    const { roleMapA, roleMapB } = buildCompareDiffRoleMaps(diff)

    // Root container has only child changes -> stays unchanged so siblings aren't miscolored
    assert.equal(roleMapA['0'], 'unchanged')
    assert.equal(roleMapB['0'], 'unchanged')
    assert.equal(roleMapA['0-0'], 'unchanged')
    assert.equal(roleMapB['0-0'], 'unchanged')

    // Rigid-body moved submodel propagates 'modified' to its unchanged child, while keeping only-a child as 'only-a'
    assert.equal(roleMapA['0-1'], 'modified')
    assert.equal(roleMapB['0-1'], 'modified')
    assert.equal(roleMapA['0-1-0'], 'modified')
    assert.equal(roleMapB['0-1-0'], 'modified')
    assert.equal(roleMapA['0-1-1'], 'only-a')

    // Non-spatial parent change ('color') marks parent 'modified', while named unchanged child explicitly stays 'unchanged'
    assert.equal(roleMapA['0-2'], 'modified')
    assert.equal(roleMapB['0-2'], 'modified')
    assert.equal(roleMapA['0-2-1'], 'unchanged')
    assert.equal(roleMapB['0-2-1'], 'unchanged')

    // One-sided parts across unnamed wrapper and on B
    assert.equal(roleMapA['0-3-0'], 'only-a')
    assert.equal(roleMapB['0-3'], 'only-b')
})

test('ModelView3D compare display modes: supports normal, transparent, outline (LDraw sibling edges vs EdgesGeometry), empty-geometry/UVR guards, selection, theme sync, and disposal', () => {
    const g = globalThis as unknown as {
        document?: unknown
        window?: unknown
    }
    const prevDocument = g.document
    const prevWindow = g.window
    let currentThemeAttr: 'light' | 'dark' = 'light'
    const mockHtml = {
        getAttribute: (name: string) => (name === 'data-theme' ? currentThemeAttr : null)
    }
    g.document = { documentElement: mockHtml }
    g.window = {
        devicePixelRatio: 1,
        matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
        removeEventListener: () => {},
        setTimeout: globalThis.setTimeout.bind(globalThis),
        clearTimeout: globalThis.clearTimeout.bind(globalThis)
    }

    try {
        // Model A:
        // 0-0: unchanged LDraw part (Mesh + sibling regular LineSegments + sibling conditional LineSegments)
        const ldrawGroupA = new Group()
        ldrawGroupA.name = '3001.dat'
        ldrawGroupA.userData['id'] = 'ldraw-unchanged'
        const ldrawMeshMat = new MeshStandardMaterial({ color: 0xcc0000 })
        const ldrawMesh = new Mesh(new BoxGeometry(2, 1, 2), ldrawMeshMat)
        const ldrawEdgeMat = new LineBasicMaterial({ color: 0x111111 })
        const ldrawEdgeLine = new LineSegments(new BoxGeometry(2, 1, 2), ldrawEdgeMat)
        const ldrawCondMat = new ShaderMaterial({
            uniforms: { opacity: { value: 1 } }
        }) as ShaderMaterial & {
            isLDrawConditionalLineMaterial?: boolean
        }
        ldrawCondMat.isLDrawConditionalLineMaterial = true
        const ldrawCondLine = new LineSegments(new BoxGeometry(2, 1, 2), ldrawCondMat) as LineSegments & {
            isConditionalLine?: boolean
        }
        ldrawCondLine.isConditionalLine = true
        ldrawGroupA.add(ldrawMesh, ldrawEdgeLine, ldrawCondLine)

        // 0-1: unchanged pure GLTF/STL-style Mesh (no sibling LineSegments, MeshPhongMaterial)
        const pureMeshMat = new MeshPhongMaterial({ color: 0x888888 })
        const pureMeshA = new Mesh(new BoxGeometry(3, 3, 3), pureMeshMat)
        pureMeshA.name = 'PureBody'
        pureMeshA.userData['id'] = 'pure-unchanged'
        pureMeshA.position.set(10, 0, 0)

        // 0-2: only-a part with MeshBasicMaterial
        const onlyAMat = new MeshBasicMaterial({ color: 0x333333 })
        const onlyAMesh = new Mesh(new BoxGeometry(1, 2, 1), onlyAMat)
        onlyAMesh.name = 'OnlyAPart'
        onlyAMesh.userData['id'] = 'only-a-part'
        onlyAMesh.position.set(20, 0, 0)

        // 0-3: modified part with MeshStandardMaterial
        const modAMat = new MeshStandardMaterial({ color: 0x444444 })
        const modAMesh = new Mesh(new BoxGeometry(1, 1, 1), modAMat)
        modAMesh.name = 'ModPart'
        modAMesh.userData['id'] = 'mod-part'
        modAMesh.position.set(30, 0, 0)

        // 0-4: unchanged UVR-hidden submodel (must not generate EdgesGeometry lines)
        const uvrHiddenGroup = new Group()
        uvrHiddenGroup.name = 'HiddenUvrFeature'
        uvrHiddenGroup.userData['id'] = 'uvr-hidden'
        uvrHiddenGroup.visible = false
        const uvrHiddenMeshMat = new MeshStandardMaterial({ color: 0x555555 })
        const uvrHiddenMesh = new Mesh(new BoxGeometry(2, 2, 2), uvrHiddenMeshMat)
        uvrHiddenGroup.add(uvrHiddenMesh)

        // 0-5: unchanged mesh with empty BufferGeometry (must not throw TypeError)
        const emptyGeoMeshMat = new MeshStandardMaterial({ color: 0x666666 })
        const emptyGeoMesh = new Mesh(new BufferGeometry(), emptyGeoMeshMat)
        emptyGeoMesh.name = 'EmptyGeo'
        emptyGeoMesh.userData['id'] = 'empty-geo'

        const modelA = new Group()
        modelA.name = 'ModelA'
        modelA.add(ldrawGroupA, pureMeshA, onlyAMesh, modAMesh, uvrHiddenGroup, emptyGeoMesh)

        // Model B:
        const ldrawGroupB = new Group()
        ldrawGroupB.name = '3001.dat'
        ldrawGroupB.userData['id'] = 'ldraw-unchanged'
        const ldrawMeshB = new Mesh(new BoxGeometry(2, 1, 2), new MeshStandardMaterial({ color: 0xcc0000 }))
        const ldrawEdgeB = new LineSegments(new BoxGeometry(2, 1, 2), new LineBasicMaterial({ color: 0x111111 }))
        ldrawGroupB.add(ldrawMeshB, ldrawEdgeB)

        const pureMeshB = new Mesh(new BoxGeometry(3, 3, 3), new MeshPhongMaterial({ color: 0x888888 }))
        pureMeshB.name = 'PureBody'
        pureMeshB.userData['id'] = 'pure-unchanged'
        pureMeshB.position.set(10, 0, 0)

        const modBMat = new MeshStandardMaterial({ color: 0x999999 })
        const modBMesh = new Mesh(new BoxGeometry(1, 1, 1), modBMat)
        modBMesh.name = 'ModPart'
        modBMesh.userData['id'] = 'mod-part'
        modBMesh.position.set(35, 0, 0) // moved!

        const onlyBMat = new MeshPhongMaterial({ color: 0xaaaaaa })
        const onlyBMesh = new Mesh(new BoxGeometry(1, 2, 1), onlyBMat)
        onlyBMesh.name = 'OnlyBPart'
        onlyBMesh.userData['id'] = 'only-b-part'
        onlyBMesh.position.set(45, 0, 0)

        const modelB = new Group()
        modelB.name = 'ModelB'
        modelB.add(ldrawGroupB, pureMeshB, modBMesh, onlyBMesh)

        const roleMapA: Record<string, CompareDiffPartRole> = {
            '0': 'unchanged',
            '0-0': 'unchanged',
            '0-1': 'unchanged',
            '0-2': 'only-a',
            '0-3': 'modified',
            '0-4': 'unchanged',
            '0-5': 'unchanged'
        }
        const roleMapB: Record<string, CompareDiffPartRole> = {
            '0': 'unchanged',
            '0-0': 'unchanged',
            '0-1': 'unchanged',
            '0-2': 'modified',
            '0-3': 'only-b'
        }

        const props: {
            model: Group
            compareModel: Group
            compareDisplayMode: CompareDisplayMode
            compareRoleMap: Record<string, CompareDiffPartRole>
            compareCompareRoleMap: Record<string, CompareDiffPartRole>
            selected?: string[]
            compareSelected?: string[]
            showBackgroundGrid: boolean
            update: number
        } = {
            model: modelA,
            compareModel: modelB,
            compareDisplayMode: 'normal',
            compareRoleMap: roleMapA,
            compareCompareRoleMap: roleMapB,
            selected: [],
            compareSelected: [],
            showBackgroundGrid: false,
            update: 0
        }

        const view = new ModelView3D(props) as unknown as {
            props: typeof props
            scene: ReturnType<typeof initializeScene>
            camera: PerspectiveCamera
            renderer: Record<string, unknown>
            orbit: { enabled: boolean; target: Vector3; target0: Vector3; position0: Vector3; update: () => void; reset: () => void; removeEventListener: () => void; dispose: () => void }
            div: { current: { offsetWidth: number; offsetHeight: number; childElementCount: number; removeEventListener: () => void } }
            currentTheme: 'light' | 'dark'
            modelAnchor: Group
            compareAnchor: Group
            modelSelectionBox?: BoxHelper
            modelCompareOutlineGroup?: Group
            compareCompareOutlineGroup?: Group
            compareDiff_cache?: Record<string, Material | Material[]>
            lastCanvasWidth: number
            lastCanvasHeight: number
            lastPixelRatio: number
            update: number
            reload: () => boolean
            applyThemeUpdate: (next: 'light' | 'dark') => void
            componentWillUnmount: () => void
        }

        let renderCount = 0
        view.currentTheme = 'light'
        view.scene = initializeScene('light')
        view.modelAnchor = new Group()
        view.compareAnchor = new Group()
        view.scene.add(view.modelAnchor, view.compareAnchor)
        view.camera = new PerspectiveCamera(45, 800 / 600, 1, 1000)
        view.orbit = {
            enabled: false,
            target: new Vector3(),
            target0: new Vector3(),
            position0: new Vector3(),
            update: () => {},
            reset: () => {},
            removeEventListener: () => {},
            dispose: () => {}
        }
        view.div = {
            current: {
                offsetWidth: 800,
                offsetHeight: 600,
                childElementCount: 0,
                removeEventListener: () => {}
            }
        }
        view.lastCanvasWidth = 800
        view.lastCanvasHeight = 600
        view.lastPixelRatio = 1
        view.update = -1
        view.renderer = {
            domElement: { width: 800, height: 600 },
            setPixelRatio: () => {},
            setSize: () => {},
            setScissorTest: () => {},
            setViewport: () => {},
            setScissor: () => {},
            setAnimationLoop: () => {},
            dispose: () => {},
            forceContextLoss: () => {},
            render: () => {
                renderCount += 1
            }
        }

        // 1) Normal mode: untouched original materials, no outline groups
        view.reload()
        assert.equal(ldrawMesh.material, ldrawMeshMat)
        assert.equal(pureMeshA.material, pureMeshMat)
        assert.equal(onlyAMesh.material, onlyAMat)
        assert.equal(modAMesh.material, modAMat)
        assert.equal(view.compareDiff_cache, undefined)
        assert.equal(view.modelCompareOutlineGroup, undefined)

        // 2) Transparent mode: unchanged meshes/lines ghosted, diffs accented in light palette
        const rendersBeforeTransparent = renderCount
        props.compareDisplayMode = 'transparent'
        const didPaintTransparent = view.reload()
        assert.equal(didPaintTransparent, true)
        assert.ok(renderCount > rendersBeforeTransparent)

        const transLdrawMeshMat = ldrawMesh.material as Material
        const transPureMeshMat = pureMeshA.material as Material
        const transEdgeMat = ldrawEdgeLine.material as Material
        const transCondMat = ldrawCondLine.material as Material & { uniforms?: Record<string, { value: number }> }
        assert.notEqual(transLdrawMeshMat, ldrawMeshMat)
        assert.equal(transLdrawMeshMat.transparent, true)
        assert.ok(Math.abs(transLdrawMeshMat.opacity - 0.16) < 1e-6)
        assert.equal(transLdrawMeshMat.depthWrite, false)
        assert.equal(transPureMeshMat.transparent, true)
        assert.equal(transEdgeMat.transparent, true)
        assert.ok(Math.abs(transEdgeMat.opacity - 0.35) < 1e-6)
        assert.equal(transCondMat.transparent, true)
        assert.equal(transCondMat.uniforms?.['opacity']?.value, 0.35)

        const transOnlyAMat = onlyAMesh.material as unknown as MeshStandardMaterial
        const transModAMat = modAMesh.material as unknown as MeshStandardMaterial
        const transOnlyBMat = onlyBMesh.material as unknown as MeshStandardMaterial
        assert.ok(transOnlyAMat instanceof MeshStandardMaterial)
        assert.ok(transOnlyBMat instanceof MeshStandardMaterial)
        assert.equal(transOnlyAMat.color.getHex(), 0x2563eb)
        assert.equal(transModAMat.color.getHex(), 0xd97706)
        assert.equal(transOnlyBMat.color.getHex(), 0x16a34a)
        assert.equal(transOnlyAMat.userData['compareDiffRole'], 'only-a')

        // Track disposal of transparent materials when switching to outline
        let disposedTransparentMats = 0
        for (const mat of [transLdrawMeshMat, transPureMeshMat, transEdgeMat, transOnlyAMat]) {
            const origDispose = mat.dispose.bind(mat)
            mat.dispose = () => {
                disposedTransparentMats += 1
                origDispose()
            }
        }

        // 3) Outline mode: unchanged meshes hidden via material.visible=false (mesh.visible stays true),
        //    LDraw keeps sibling edges colored & hides conditional lines, pure Mesh gets EdgesGeometry,
        //    UVR-hidden & empty-geometry meshes are skipped safely
        props.compareDisplayMode = 'outline'
        const didPaintOutline = view.reload()
        assert.equal(didPaintOutline, true)
        assert.equal(disposedTransparentMats, 4)

        assert.equal(ldrawMesh.visible, true)
        assert.equal(pureMeshA.visible, true)
        assert.equal((ldrawMesh.material as Material).visible, false)
        assert.equal((pureMeshA.material as Material).visible, false)
        assert.equal((ldrawCondLine.material as Material).visible, false)
        assert.ok(ldrawEdgeLine.material instanceof LineBasicMaterial)
        assert.equal(ldrawEdgeLine.material.color.getHex(), 0x475569)

        assert.ok(view.modelCompareOutlineGroup)
        assert.ok(view.compareCompareOutlineGroup)
        assert.equal(isCompareOutlineObject(view.modelCompareOutlineGroup), true)
        assert.equal(view.modelCompareOutlineGroup.parent, view.modelAnchor)
        // Only pureMeshA (1 mesh) has no sibling edges & visible non-empty geometry
        assert.equal(view.modelCompareOutlineGroup.children.length, 1)
        const generatedLine = view.modelCompareOutlineGroup.children[0] as LineSegments
        assert.equal((generatedLine.material as LineBasicMaterial).color.getHex(), 0x475569)
        const raycaster = new Raycaster()
        assert.equal(raycaster.intersectObject(view.modelCompareOutlineGroup, true).length, 0)

        // Selection works cleanly in outline mode (unchanged mesh stays visible=false while BoxHelper frames it!)
        props.selected = ['0-1', '0-3'] // pureMeshA (unchanged) + modAMesh (modified)
        view.reload()
        assert.equal((pureMeshA.material as Material).visible, false)
        assert.ok(Math.abs((modAMesh.material as MeshStandardMaterial).emissive.r - 0.1) < 1e-6)
        assert.equal(view.modelSelectionBox?.visible, true)

        // 4) Theme update syncs diff accents + LDraw outline lines + outline group material to dark theme
        const activeGeneratedLine = view.modelCompareOutlineGroup?.children[0] as LineSegments
        assert.ok(activeGeneratedLine)
        currentThemeAttr = 'dark'
        view.applyThemeUpdate('dark')
        assert.equal((onlyAMesh.material as unknown as MeshStandardMaterial).color.getHex(), 0x60a5fa)
        assert.equal((onlyBMesh.material as unknown as MeshStandardMaterial).color.getHex(), 0x4ade80)
        assert.equal((ldrawEdgeLine.material as LineBasicMaterial).color.getHex(), 0x94a3b8)
        assert.equal((activeGeneratedLine.material as LineBasicMaterial).color.getHex(), 0x94a3b8)

        // 5) Returning to normal mode restores original materials & disposes outline geometry/materials
        const outlineGeo = activeGeneratedLine.geometry
        const outlineSharedMat = view.modelCompareOutlineGroup?.userData['sharedOutlineMaterial'] as Material
        const ldrawOutlineLineMat = ldrawEdgeLine.material as Material
        let disposedOutlineResources = 0
        for (const res of [outlineGeo, outlineSharedMat, ldrawOutlineLineMat]) {
            const origDispose = res.dispose.bind(res)
            res.dispose = () => {
                disposedOutlineResources += 1
                origDispose()
            }
        }

        props.selected = []
        props.compareDisplayMode = 'normal'
        const didPaintNormal = view.reload()
        assert.equal(didPaintNormal, true)
        assert.equal(disposedOutlineResources, 3)
        assert.equal(view.modelCompareOutlineGroup, undefined)
        assert.equal(view.compareCompareOutlineGroup, undefined)
        assert.equal(view.compareDiff_cache, undefined)
        assert.equal(ldrawMesh.material, ldrawMeshMat)
        assert.equal(ldrawEdgeLine.material, ldrawEdgeMat)
        assert.equal(ldrawCondLine.material, ldrawCondMat)
        assert.equal(pureMeshA.material, pureMeshMat)
        assert.equal(onlyAMesh.material, onlyAMat)
        assert.equal(modAMesh.material, modAMat)
        assert.equal(onlyBMesh.material, onlyBMat)

        // 6) Unmount while outline + selection are active cleans up everything without leaks
        props.compareDisplayMode = 'outline'
        props.selected = ['0-1']
        view.reload()
        assert.ok(view.modelCompareOutlineGroup)
        const unmountGeo = (view.modelCompareOutlineGroup.children[0] as LineSegments).geometry
        let unmountDisposed = 0
        const origGeoDispose = unmountGeo.dispose.bind(unmountGeo)
        unmountGeo.dispose = () => {
            unmountDisposed += 1
            origGeoDispose()
        }
        view.componentWillUnmount()
        assert.equal(unmountDisposed, 1)
        assert.equal(view.modelCompareOutlineGroup, undefined)
        assert.equal(view.compareCompareOutlineGroup, undefined)
        assert.equal(view.compareDiff_cache, undefined)
        assert.equal(pureMeshA.material, pureMeshMat)
        assert.equal(onlyAMesh.material, onlyAMat)
    } finally {
        if (prevDocument === undefined) {
            delete g.document
        } else {
            g.document = prevDocument
        }
        if (prevWindow === undefined) {
            delete g.window
        } else {
            g.window = prevWindow
        }
    }
})
