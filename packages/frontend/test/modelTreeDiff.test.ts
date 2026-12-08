import assert from 'node:assert/strict'
import test from 'node:test'

import * as React from 'react'
import * as ReactDOMServer from 'react-dom/server'
import {
    BoxGeometry,
    BoxHelper,
    GridHelper,
    Group,
    Mesh,
    MeshBasicMaterial,
    MeshStandardMaterial,
    Quaternion
} from 'three'

import { VersionRead } from 'productboard-common'

import { ModelTreeDiff } from '../src/scripts/components/widgets/ModelTreeDiff'
import {
    computeModelTreeDiff,
    filterModelTreeDiff,
    isIgnoredDiffObject,
    ModelTreeDiffNode
} from '../src/scripts/functions/modelTreeDiff'
import { FEM_OVERLAY_GROUP_NAME } from '../src/scripts/functions/femOverlay'
import { VARIANT_COLLAGE_OVERLAY_FLAG, VARIANT_COLLAGE_OVERLAY_NAME } from '../src/scripts/functions/variantCollageLayout'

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
