import assert from 'node:assert/strict'
import test from 'node:test'

import * as ReactDOMServer from 'react-dom/server'
import { BoxGeometry, GridHelper, Group, Mesh, MeshStandardMaterial } from 'three'

import {
    buildCompareVisibleTreePaths,
    buildFeatureDiffById,
    buildNamePathIndex,
    buildTreeDiffByNamePath,
    makeCompareRowDecorator,
    mapDerivedPathToTreePath,
    mapTreePathToDerivedPath
} from '../src/scripts/functions/compareTreeDecorations'
import { OptionChangeMap } from '../src/scripts/functions/compareVariants'
import { resolveUvrTierInfo } from '../src/scripts/functions/modelNodeKind'
import { computeModelTreeDiff } from '../src/scripts/functions/modelTreeDiff'
import { formatModelGraphNodeName } from '../src/scripts/functions/plainLabels'

function makeBrickPart(
    name: string,
    options?: {
        id?: string
        position?: [number, number, number]
        colorHex?: number
        submodel?: boolean
    }
): Group {
    const group = new Group()
    group.name = name
    if (options?.id) {
        group.userData['id'] = options.id
    }
    if (options?.submodel) {
        group.userData['isSubmodel'] = true
    }
    if (options?.position) {
        group.position.set(...options.position)
    }
    const mat = new MeshStandardMaterial({ color: options?.colorHex ?? 0xcc0000 })
    const mesh = new Mesh(new BoxGeometry(2, 1, 4), mat)
    group.add(mesh)
    return group
}

function makeSubmodel(name: string, children: Group[] = [], submodelProp?: string): Group {
    const group = new Group()
    group.name = name
    group.userData['isSubmodel'] = true
    if (submodelProp) {
        group.userData['submodel'] = submodelProp
    }
    for (const child of children) {
        group.add(child)
    }
    return group
}

test('1. buildNamePathIndex tracks occurrence indices for same-name siblings and ignores root names and config nodes', () => {
    const rootAll = new Group()
    rootAll.name = 'All Parts'

    const cfgNode = makeSubmodel('ct_sport.ldr')
    const chassis = makeSubmodel('pt_chassis.ldr', [
        makeBrickPart('3001.dat', { id: 'b1' }),
        makeBrickPart('3001.dat', { id: 'b2', position: [10, 0, 0] })
    ])
    const gridHelper = new GridHelper(10, 10)
    const anonWrapper = new Group()
    anonWrapper.add(makeBrickPart('3002.dat', { id: 'b3' }))

    rootAll.add(cfgNode, chassis, gridHelper, anonWrapper)

    const rootDerived = new Group()
    rootDerived.name = 'Configured Variant'
    const chassisDerived = makeSubmodel('pt_chassis.ldr', [
        makeBrickPart('3001.dat', { id: 'b1' }),
        makeBrickPart('3001.dat', { id: 'b2', position: [10, 0, 0] })
    ])
    rootDerived.add(chassisDerived)

    const allIndex = buildNamePathIndex(rootAll)
    const derivedIndex = buildNamePathIndex(rootDerived)

    // Root always maps to empty string regardless of root.name ('All Parts' vs 'Configured Variant')
    assert.equal(allIndex.byObject.get(rootAll), '')
    assert.equal(allIndex.byIndexPath.get('0'), '')
    assert.equal(allIndex.byNamePath.get(''), '0')
    assert.equal(derivedIndex.byObject.get(rootDerived), '')
    assert.equal(derivedIndex.byIndexPath.get('0'), '')

    // Configuration nodes (ct_*) and GridHelper are skipped
    assert.equal(allIndex.byObject.get(cfgNode), undefined)
    assert.equal(allIndex.byObject.get(gridHelper), undefined)

    // Same-name siblings receive distinct #0 and #1 occurrence suffixes
    const firstBrick = chassis.children[0]
    const secondBrick = chassis.children[1]
    assert.equal(allIndex.byObject.get(chassis), 'pt_chassis.ldr#0')
    assert.equal(allIndex.byObject.get(firstBrick), 'pt_chassis.ldr#0/3001.dat#0')
    assert.equal(allIndex.byObject.get(secondBrick), 'pt_chassis.ldr#0/3001.dat#1')
    assert.equal(allIndex.byNamePath.get('pt_chassis.ldr#0/3001.dat#0'), '0-1-0')
    assert.equal(allIndex.byNamePath.get('pt_chassis.ldr#0/3001.dat#1'), '0-1-1')

    // Anonymous wrapper flattens while preserving original index path
    assert.equal(allIndex.byNamePath.get('3002.dat#0'), '0-3-0')

    // Internal meshes inside .dat leaf parts are not indexed
    assert.equal(allIndex.byObject.get(firstBrick.children[0]), undefined)
})

test('2. mapTreePathToDerivedPath and mapDerivedPathToTreePath map across missing inactive siblings including root', () => {
    const rootTree = new Group()
    rootTree.name = 'All Parts'

    const wheelsGroupTree = makeSubmodel('ft_oa_wheels.ldr', [
        makeSubmodel('ft_c_wheels_basic.ldr', [makeBrickPart('3001.dat', { id: 'wb' })]),
        makeSubmodel('ft_c_wheels_sport.ldr', [makeBrickPart('3002.dat', { id: 'ws' })])
    ])
    const spoilerTree = makeSubmodel('ft_oc_spoiler (REQ: ft_c_wheels_sport).ldr', [
        makeBrickPart('3020.dat', { id: 'sp' })
    ])
    rootTree.add(wheelsGroupTree, spoilerTree)

    const rootDerived = new Group()
    rootDerived.name = 'Configured Variant'
    const wheelsGroupDerived = makeSubmodel('ft_oa_wheels.ldr', [
        makeSubmodel('ft_c_wheels_sport.ldr', [makeBrickPart('3002.dat', { id: 'ws' })])
    ])
    const spoilerDerived = makeSubmodel('ft_oc_spoiler.ldr', [
        makeBrickPart('3020.dat', { id: 'sp' })
    ])
    rootDerived.add(wheelsGroupDerived, spoilerDerived)

    const treeIndex = buildNamePathIndex(rootTree)
    const derivedIndex = buildNamePathIndex(rootDerived)

    // Root maps '0' <-> '0' (checks undefined, not falsy '')
    assert.equal(mapTreePathToDerivedPath('0', treeIndex, derivedIndex), '0')
    assert.equal(mapDerivedPathToTreePath('0', derivedIndex, treeIndex), '0')

    // Active sibling ft_c_wheels_sport shifts from 0-0-1 (tree) to 0-0-0 (derived)
    assert.equal(mapTreePathToDerivedPath('0-0-1', treeIndex, derivedIndex), '0-0-0')
    assert.equal(mapTreePathToDerivedPath('0-0-1-0', treeIndex, derivedIndex), '0-0-0-0')
    assert.equal(mapDerivedPathToTreePath('0-0-0', derivedIndex, treeIndex), '0-0-1')
    assert.equal(mapDerivedPathToTreePath('0-0-0-0', derivedIndex, treeIndex), '0-0-1-0')

    // Constraint suffix stripped on ft_oc_spoiler
    assert.equal(mapTreePathToDerivedPath('0-1-0', treeIndex, derivedIndex), '0-1-0')

    // Inactive sibling ft_c_wheels_basic is absent in derived
    assert.equal(mapTreePathToDerivedPath('0-0-0', treeIndex, derivedIndex), undefined)
    assert.equal(mapTreePathToDerivedPath('0-0-0-0', treeIndex, derivedIndex), undefined)
})

test('3. buildTreeDiffByNamePath records only-a in A only, isOneSidedTop on topmost only-a, and counterpartIndexPath on modified', () => {
    const rootA = new Group()
    rootA.name = 'Configured Variant A'
    const sharedGroupA = makeSubmodel('pt_shared.ldr', [
        makeBrickPart('3001.dat', { id: 'wing-1', position: [0, 0, 0] }),
        makeBrickPart('3003.dat', { id: 'body-1' })
    ])
    const extraGroupA = makeSubmodel('ft_oc_radar.ldr', [
        makeBrickPart('3062b.dat', { id: 'radar-dish' })
    ])
    rootA.add(sharedGroupA, extraGroupA)

    const rootB = new Group()
    rootB.name = 'Configured Variant B'
    const onlyInBSpacer = makeSubmodel('ft_oc_b_only.ldr', [
        makeBrickPart('3005.dat', { id: 'b-spacer' })
    ])
    const sharedGroupB = makeSubmodel('pt_shared.ldr', [
        makeBrickPart('3001.dat', { id: 'wing-1', position: [12, 0, 0] }),
        makeBrickPart('3003.dat', { id: 'body-1' })
    ])
    rootB.add(onlyInBSpacer, sharedGroupB)

    const diffResult = computeModelTreeDiff(rootA, rootB)
    const indexA = buildNamePathIndex(rootA)
    const indexB = buildNamePathIndex(rootB)

    const mapA = buildTreeDiffByNamePath(diffResult, 'a', indexA, indexB)
    const mapB = buildTreeDiffByNamePath(diffResult, 'b', indexB, indexA)

    // only-a exists only in mapA, not in mapB
    const radarDiffA = mapA.get('ft_oc_radar.ldr#0')
    assert.ok(radarDiffA)
    assert.equal(radarDiffA.status, 'only-a')
    assert.equal(radarDiffA.isOneSidedTop, true)
    assert.equal(radarDiffA.counterpartIndexPath, undefined)
    assert.equal(mapB.has('ft_oc_radar.ldr#0'), false)

    // Child of only-a has isOneSidedTop === false
    const radarChildDiffA = mapA.get('ft_oc_radar.ldr#0/3062b.dat#0')
    assert.ok(radarChildDiffA)
    assert.equal(radarChildDiffA.status, 'only-a')
    assert.equal(radarChildDiffA.isOneSidedTop, false)

    // only-b exists only in mapB
    const bOnlyDiff = mapB.get('ft_oc_b_only.ldr#0')
    assert.ok(bOnlyDiff)
    assert.equal(bOnlyDiff.status, 'only-b')
    assert.equal(bOnlyDiff.isOneSidedTop, true)
    assert.equal(mapA.has('ft_oc_b_only.ldr#0'), false)

    // Modified node maps counterpartIndexPath to B's shifted index path ('0-1-0' in B vs '0-0-0' in A)
    const movedWingA = mapA.get('pt_shared.ldr#0/3001.dat#0')
    assert.ok(movedWingA)
    assert.equal(movedWingA.status, 'modified')
    assert.equal(movedWingA.hasOwnChanges, true)
    assert.ok(movedWingA.changes.includes('moved'))
    assert.equal(movedWingA.counterpartIndexPath, '0-1-0')

    // Ancestor group gets childDiffCount from children
    const sharedAncestorA = mapA.get('pt_shared.ldr#0')
    assert.ok(sharedAncestorA)
    assert.equal(sharedAncestorA.status, 'modified')
    assert.equal(sharedAncestorA.hasOwnChanges, false)
    assert.equal(sharedAncestorA.childDiffCount, 1)
    assert.equal(sharedAncestorA.counterpartIndexPath, '0-1')

    // Unchanged leaf still recorded with status 'unchanged' and counterpartIndexPath for click sync
    const unchangedBodyA = mapA.get('pt_shared.ldr#0/3003.dat#0')
    assert.ok(unchangedBodyA)
    assert.equal(unchangedBodyA.status, 'unchanged')
    assert.equal(unchangedBodyA.counterpartIndexPath, '0-1-1')
})

test('4. makeCompareRowDecorator produces expected classes, badges, tooltips, and undefined for unchanged rows', () => {
    const rootA = new Group()
    rootA.name = 'All Parts'

    const onlyASub = makeSubmodel('ft_oc_radar.ldr', [makeBrickPart('3062b.dat', { id: 'radar-1' })])
    const renamedNodeA = makeBrickPart('3001.dat', { id: 'same-id-renamed', position: [0, 0, 0] })
    const unchangedPartA = makeBrickPart('3003.dat', { id: 'same-unchanged' })
    const inactiveChangedFeat = makeSubmodel('ft_oc_turbo.ldr', [makeBrickPart('3020.dat', { id: 'tb' })])
    const changedFeatureActive = makeSubmodel('ft_oc_wings.ldr', [makeBrickPart('3004.dat', { id: 'wg' })])
    const relocatedFeat = makeSubmodel('ft_oc_lights.ldr', [makeBrickPart('4073.dat', { id: 'lt' })])

    rootA.add(onlyASub, renamedNodeA, unchangedPartA, inactiveChangedFeat, changedFeatureActive, relocatedFeat)

    const rootB = new Group()
    rootB.name = 'Configured B'
    const renamedNodeB = makeBrickPart('3001_v2.dat', { id: 'same-id-renamed', position: [5, 0, 0] })
    const unchangedPartB = makeBrickPart('3003.dat', { id: 'same-unchanged' })
    const changedFeatureB = makeSubmodel('ft_oc_wings.ldr', [makeBrickPart('3004.dat', { id: 'wg' })])
    const relocatedFeatB = makeSubmodel('ft_oc_lights.ldr', [makeBrickPart('4073.dat', { id: 'lt' })])
    rootB.add(renamedNodeB, unchangedPartB, changedFeatureB, relocatedFeatB)

    // Note: in tree A, inactiveChangedFeat is skipped from derivedA so nodeDiff has no entry for it
    const derivedA = new Group()
    derivedA.name = 'Configured A'
    const derivedOnlyASub = makeSubmodel('ft_oc_radar.ldr', [makeBrickPart('3062b.dat', { id: 'radar-1' })])
    const derivedRenamedA = makeBrickPart('3001.dat', { id: 'same-id-renamed', position: [0, 0, 0] })
    const derivedUnchangedA = makeBrickPart('3003.dat', { id: 'same-unchanged' })
    const derivedChangedFeatA = makeSubmodel('ft_oc_wings.ldr', [makeBrickPart('3004.dat', { id: 'wg' })])
    const derivedRelocatedA = makeSubmodel('ft_oc_lights.ldr', [makeBrickPart('4073.dat', { id: 'lt' })])
    derivedA.add(derivedOnlyASub, derivedRenamedA, derivedUnchangedA, derivedChangedFeatA, derivedRelocatedA)

    const diffResult = computeModelTreeDiff(derivedA, rootB)
    const treeIndexA = buildNamePathIndex(rootA)
    const derivedIndexA = buildNamePathIndex(derivedA)
    const derivedIndexB = buildNamePathIndex(rootB)
    const nodeDiffByNamePath = buildTreeDiffByNamePath(diffResult, 'a', derivedIndexA, derivedIndexB)

    const changeMap: OptionChangeMap = {
        ft_oc_radar: 'only-a',
        ft_oc_turbo: 'changed',
        ft_oc_wings: 'changed',
        ft_oc_lights: 'same'
    }
    const featureDiffById = buildFeatureDiffById(changeMap, 'a')
    assert.equal(featureDiffById.get('ft_oc_radar')?.onlyHere, true)
    assert.equal(featureDiffById.get('ft_oc_turbo')?.status, 'changed')

    const decorator = makeCompareRowDecorator({
        side: 'a',
        otherLabel: 'v2',
        treeIndex: treeIndexA,
        nodeDiffByNamePath,
        featureDiffById,
        hiddenChangeFeatureIds: new Set(['ft_oc_turbo']),
        relocatedFeatureIds: new Set(['ft_oc_lights'])
    })

    // Root returns undefined
    assert.equal(
        decorator({
            path: '0',
            object: rootA,
            isRoot: true,
            tierInfo: resolveUvrTierInfo(rootA, true),
            isVariantInactive: false
        }),
        undefined
    )

    // Unchanged part returns undefined
    assert.equal(
        decorator({
            path: '0-2',
            object: unchangedPartA,
            isRoot: false,
            tierInfo: resolveUvrTierInfo(unchangedPartA, false),
            isVariantInactive: false
        }),
        undefined
    )

    // only-a top node gets is-diff-only-here is-side-a, Only here badge, and Not in v2 tooltip
    const onlyADec = decorator({
        path: '0-0',
        object: onlyASub,
        isRoot: false,
        tierInfo: resolveUvrTierInfo(onlyASub, false),
        isVariantInactive: false
    })
    assert.ok(onlyADec)
    assert.equal(onlyADec.rowClassName, 'is-diff-only-here is-side-a')
    assert.equal(onlyADec.title, 'Not in v2')
    const onlyAHtml = ReactDOMServer.renderToStaticMarkup(onlyADec.badges as React.ReactElement)
    assert.ok(onlyAHtml.includes('compare-diff-badge only-here is-side-a'))
    assert.ok(onlyAHtml.includes('Only here'))
    // Not duplicated with Changed badge
    assert.equal((onlyAHtml.match(/Only here/g) || []).length, 1)

    // Descendant of only-a uses descendant class and no duplicate Only here badge
    const onlyADescDec = decorator({
        path: '0-0-0',
        object: onlyASub.children[0],
        isRoot: false,
        tierInfo: resolveUvrTierInfo(onlyASub.children[0], false),
        isVariantInactive: false
    })
    assert.ok(onlyADescDec)
    assert.equal(onlyADescDec.rowClassName, 'is-diff-only-here-descendant is-side-a')
    assert.equal(onlyADescDec.badges, undefined)

    // Modified + renamed node gets chips and Called ‘...’ in v2 tooltip
    const renamedDec = decorator({
        path: '0-1',
        object: renamedNodeA,
        isRoot: false,
        tierInfo: resolveUvrTierInfo(renamedNodeA, false),
        isVariantInactive: false
    })
    assert.ok(renamedDec)
    const expectedRenamedLabel = formatModelGraphNodeName('3001_v2.dat')
    assert.ok(renamedDec.rowClassName?.includes('is-diff-changed'))
    assert.ok(renamedDec.title?.includes(`Called ‘${expectedRenamedLabel}’ in v2`))
    const renamedHtml = ReactDOMServer.renderToStaticMarkup(renamedDec.badges as React.ReactElement)
    assert.ok(renamedHtml.includes('compare-diff-badge changed'))
    assert.ok(renamedHtml.includes('compare-diff-chip model-tree-diff-chip chip-moved'))
    assert.ok(renamedHtml.includes('compare-diff-chip model-tree-diff-chip chip-renamed'))
    assert.ok(renamedHtml.includes('Renamed'))

    // Feature row with changeMap 'changed' gets Changed badge once
    const changedFeatDec = decorator({
        path: '0-4',
        object: changedFeatureActive,
        isRoot: false,
        tierInfo: resolveUvrTierInfo(changedFeatureActive, false),
        isVariantInactive: false
    })
    assert.ok(changedFeatDec)
    assert.ok(changedFeatDec.rowClassName?.includes('is-diff-changed'))
    const changedFeatHtml = ReactDOMServer.renderToStaticMarkup(changedFeatDec.badges as React.ReactElement)
    assert.ok(changedFeatHtml.includes('compare-diff-badge changed'))
    assert.equal((changedFeatHtml.match(/Changed/g) || []).length, 1)

    // Inactive option with hidden changes gets has-hidden-change class + dot + tooltip
    const hiddenDec = decorator({
        path: '0-3',
        object: inactiveChangedFeat,
        isRoot: false,
        tierInfo: resolveUvrTierInfo(inactiveChangedFeat, false),
        isVariantInactive: true
    })
    assert.ok(hiddenDec)
    assert.ok(hiddenDec.rowClassName?.includes('has-hidden-change'))
    assert.ok(hiddenDec.title?.includes('Changes inside – pick this option to see them'))
    const hiddenHtml = ReactDOMServer.renderToStaticMarkup(hiddenDec.badges as React.ReactElement)
    assert.ok(hiddenHtml.includes('compare-diff-dot has-hidden-change'))
    assert.ok(hiddenHtml.includes('Changes inside – pick this option to see them'))

    // Relocated feature gets is-relocated + relocated icon
    const relocatedDec = decorator({
        path: '0-5',
        object: relocatedFeat,
        isRoot: false,
        tierInfo: resolveUvrTierInfo(relocatedFeat, false),
        isVariantInactive: false
    })
    assert.ok(relocatedDec)
    assert.ok(relocatedDec.rowClassName?.includes('is-relocated'))
    const relocatedHtml = ReactDOMServer.renderToStaticMarkup(relocatedDec.badges as React.ReactElement)
    assert.ok(relocatedHtml.includes('compare-relocated-icon'))
    assert.ok(relocatedHtml.includes('↪'))
})

test('5. buildCompareVisibleTreePaths returns undefined without diffResult or in collage mode and filters identical branches', () => {
    const rootA = new Group()
    rootA.name = 'Model'
    const sharedFrameA = makeSubmodel('Shared Frame', [
        makeBrickPart('3001.dat', { id: 'core-1' })
    ])
    const unchangedWingA = makeSubmodel('Unchanged Wing', [
        makeBrickPart('3002.dat', { id: 'wing-1' })
    ])
    const removedAsm = makeSubmodel('Removed Assembly', [
        makeSubmodel('Hidden Removed Subassembly', [
            makeBrickPart('3003.dat', { id: 'rem-leaf' })
        ])
    ])
    rootA.add(sharedFrameA, unchangedWingA, removedAsm)

    const rootB = new Group()
    rootB.name = 'Model'
    const sharedFrameB = makeSubmodel('Shared Frame', [
        makeBrickPart('3001.dat', { id: 'core-1' }),
        makeSubmodel('Nested Added Bracket', [
            makeBrickPart('3004.dat', { id: 'add-bolt' })
        ])
    ])
    const unchangedWingB = makeSubmodel('Unchanged Wing', [
        makeBrickPart('3002.dat', { id: 'wing-1' })
    ])
    const addedAsm = makeSubmodel('Added Assembly', [
        makeBrickPart('3005.dat', { id: 'add-leaf' })
    ])
    rootB.add(sharedFrameB, unchangedWingB, addedAsm)

    const indexA = buildNamePathIndex(rootA)
    const indexB = buildNamePathIndex(rootB)
    const diffResult = computeModelTreeDiff(rootA, rootB)
    const nodeDiffA = buildTreeDiffByNamePath(diffResult, 'a', indexA, indexB)
    const nodeDiffB = buildTreeDiffByNamePath(diffResult, 'b', indexB, indexA)

    assert.equal(
        buildCompareVisibleTreePaths({
            treeModel: rootA,
            diffResult: undefined,
            side: 'a',
            treeIndex: indexA,
            derivedIndex: indexA,
            nodeDiffByNamePath: nodeDiffA,
            featureDiffById: new Map(),
            hiddenChangeFeatureIds: new Set()
        }),
        undefined
    )
    assert.equal(
        buildCompareVisibleTreePaths({
            treeModel: rootA,
            diffResult,
            side: 'a',
            treeIndex: indexA,
            derivedIndex: indexA,
            nodeDiffByNamePath: nodeDiffA,
            featureDiffById: new Map(),
            hiddenChangeFeatureIds: new Set(),
            isCollageMode: true
        }),
        undefined
    )

    const visibleA = buildCompareVisibleTreePaths({
        treeModel: rootA,
        diffResult,
        side: 'a',
        treeIndex: indexA,
        derivedIndex: indexA,
        nodeDiffByNamePath: nodeDiffA,
        featureDiffById: new Map(),
        hiddenChangeFeatureIds: new Set()
    })
    assert.ok(visibleA)
    assert.equal(visibleA.has('0'), true)
    assert.equal(visibleA.has('0-0'), true) // Shared Frame (modified via childDiffCount=1)
    assert.equal(visibleA.has('0-0-0'), false) // Core Brick unchanged -> hidden
    assert.equal(visibleA.has('0-1'), false) // Unchanged Wing -> hidden
    assert.equal(visibleA.has('0-1-0'), false) // Unchanged Wing brick -> hidden
    assert.equal(visibleA.has('0-2'), true) // Removed Assembly -> visible
    assert.equal(visibleA.has('0-2-0'), true) // Hidden Removed Subassembly -> visible
    assert.equal(visibleA.has('0-2-0-0'), true) // Hidden Removed Part -> visible

    const visibleB = buildCompareVisibleTreePaths({
        treeModel: rootB,
        diffResult,
        side: 'b',
        treeIndex: indexB,
        derivedIndex: indexB,
        nodeDiffByNamePath: nodeDiffB,
        featureDiffById: new Map(),
        hiddenChangeFeatureIds: new Set()
    })
    assert.ok(visibleB)
    assert.equal(visibleB.has('0'), true)
    assert.equal(visibleB.has('0-0'), true) // Shared Frame -> visible
    assert.equal(visibleB.has('0-0-0'), false) // Core Brick unchanged -> hidden
    assert.equal(visibleB.has('0-0-1'), true) // Nested Added Bracket -> visible
    assert.equal(visibleB.has('0-0-1-0'), true) // Nested Added Bolt -> visible
    assert.equal(visibleB.has('0-1'), false) // Unchanged Wing -> hidden
    assert.equal(visibleB.has('0-2'), true) // Added Assembly -> visible

    const identicalDiff = computeModelTreeDiff(rootA, rootA)
    const identicalVisible = buildCompareVisibleTreePaths({
        treeModel: rootA,
        diffResult: identicalDiff,
        side: 'a',
        treeIndex: indexA,
        derivedIndex: indexA,
        nodeDiffByNamePath: buildTreeDiffByNamePath(identicalDiff, 'a', indexA, indexA),
        featureDiffById: new Map(),
        hiddenChangeFeatureIds: new Set()
    })
    assert.deepEqual(identicalVisible, new Set(['0']))
})

test('6. buildCompareVisibleTreePaths keeps inactive UVR options with diffs and hides unchanged active/inactive options', () => {
    const rootAll = new Group()
    rootAll.name = 'All Parts'

    const wheelsGroup = makeSubmodel('ft_ma_wheels.ldr', [
        makeSubmodel('ft_c_std_wheels.ldr', [makeBrickPart('4624.dat', { id: 'std-wheel' })]),
        makeSubmodel('ft_c_sport_wheels.ldr', [
            makeSubmodel('pt_sport_rim.ldr', [makeBrickPart('3641.dat', { id: 'sport-wheel' })])
        ])
    ])
    const unchangedOpt = makeSubmodel('ft_oc_bumper.ldr', [
        makeBrickPart('3001.dat', { id: 'bumper-part' })
    ])
    const relocatedOpt = makeSubmodel('ft_oc_lights.ldr', [
        makeBrickPart('4073.dat', { id: 'light-part' })
    ])
    const inactiveParentWithNested = makeSubmodel('ft_oc_aero.ldr', [
        makeBrickPart('3020.dat', { id: 'aero-mount' }),
        makeSubmodel('ft_oc_aero_unchanged_sub.ldr', [makeBrickPart('3023.dat', { id: 'aero-sub-same' })]),
        makeSubmodel('ft_oc_aero_changed_sub.ldr', [makeBrickPart('3024.dat', { id: 'aero-sub-diff' })])
    ])
    rootAll.add(wheelsGroup, unchangedOpt, relocatedOpt, inactiveParentWithNested)

    const derivedA = new Group()
    derivedA.name = 'Configured A'
    derivedA.add(
        makeSubmodel('ft_ma_wheels.ldr', [
            makeSubmodel('ft_c_std_wheels.ldr', [makeBrickPart('4624.dat', { id: 'std-wheel' })])
        ]),
        makeSubmodel('ft_oc_lights.ldr', [
            makeBrickPart('4073.dat', { id: 'light-part' })
        ])
    )

    const derivedB = new Group()
    derivedB.name = 'Configured B'
    derivedB.add(
        makeSubmodel('ft_ma_wheels.ldr', [
            makeSubmodel('ft_c_std_wheels.ldr', [makeBrickPart('4624.dat', { id: 'std-wheel' })])
        ]),
        makeSubmodel('ft_oc_lights.ldr', [
            makeBrickPart('4073.dat', { id: 'light-part' })
        ])
    )

    const diffResult = computeModelTreeDiff(derivedA, derivedB)
    const treeIndex = buildNamePathIndex(rootAll)
    const derivedIndexA = buildNamePathIndex(derivedA)
    const derivedIndexB = buildNamePathIndex(derivedB)
    const nodeDiffA = buildTreeDiffByNamePath(diffResult, 'a', derivedIndexA, derivedIndexB)

    const changeMap: OptionChangeMap = {
        ft_ma_wheels: 'changed',
        ft_c_std_wheels: 'same',
        ft_c_sport_wheels: 'changed',
        ft_oc_bumper: 'same',
        ft_oc_lights: 'same',
        ft_oc_aero_unchanged_sub: 'same',
        ft_oc_aero_changed_sub: 'changed'
    }
    const featureDiffById = buildFeatureDiffById(changeMap, 'a')

    const visible = buildCompareVisibleTreePaths({
        treeModel: rootAll,
        diffResult,
        side: 'a',
        treeIndex,
        derivedIndex: derivedIndexA,
        nodeDiffByNamePath: nodeDiffA,
        featureDiffById,
        hiddenChangeFeatureIds: new Set(['ft_c_sport_wheels']),
        relocatedFeatureIds: new Set(['ft_oc_lights'])
    })
    assert.ok(visible)
    assert.equal(visible.has('0'), true)
    // Wheels XOR group visible via child sport wheels, active unchanged std wheels hidden
    assert.equal(visible.has('0-0'), true)
    assert.equal(visible.has('0-0-0'), false)
    assert.equal(visible.has('0-0-0-0'), false)
    assert.equal(visible.has('0-0-1'), true) // ft_c_sport_wheels
    assert.equal(visible.has('0-0-1-0'), true) // pt_sport_rim
    assert.equal(visible.has('0-0-1-0-0'), true) // 3641.dat under inactive changed feature

    // Unchanged inactive option hidden
    assert.equal(visible.has('0-1'), false)
    assert.equal(visible.has('0-1-0'), false)

    // Relocated active option visible, while its unchanged part child is not blindly exposed unless diffed
    assert.equal(visible.has('0-2'), true)
    assert.equal(visible.has('0-2-0'), false)

    // Parent inactive feature kept via child feature diff: its own unchanged parts & unchanged child options stay hidden
    assert.equal(visible.has('0-3'), true)
    assert.equal(visible.has('0-3-0'), false) // aero-mount not propagated when parent has no own featureDiff
    assert.equal(visible.has('0-3-1'), false) // ft_oc_aero_unchanged_sub hidden
    assert.equal(visible.has('0-3-2'), true) // ft_oc_aero_changed_sub visible
    assert.equal(visible.has('0-3-2-0'), true) // aero-sub-diff visible
})
