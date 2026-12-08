import assert from 'node:assert/strict'
import test from 'node:test'

import * as React from 'react'
import * as ReactDOM from 'react-dom'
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
import { UnreachableChange } from '../src/scripts/functions/compareVariants'
import {
    collapseOneSidedSubtrees,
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

test('ModelTreeDiff treeOnly: renders edge-to-edge changes-only tree without summary, toolbar, hidden-banner, identical notice, inspector, or node buttons while pruning unchanged branches and preserving expand chevrons', async () => {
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
    assert.ok(diffTreeOnlyHtml.includes('<span class="model-tree-node-btn model-tree-diff-node-btn">'))
    const treeButtons = diffTreeOnlyHtml.match(/<button\b[^>]*>/g) ?? []
    assert.equal(treeButtons.length, 1)
    assert.ok(treeButtons[0]!.includes('model-tree-toggle-btn'))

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
        assert.equal(allButtons.length, 1)
        const toggleBtn = allButtons[0]!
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
