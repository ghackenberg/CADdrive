import * as assert from 'node:assert/strict'
import { test } from 'node:test'

import { BoxGeometry, Euler, Group, Mesh, MeshStandardMaterial, Vector3 } from 'three'

import {
    applyOperationsToCustomDocument,
    assignInstanceIds,
    buildInstanceId,
    ColorOperation,
    CustomLDrawDocument,
    CustomLDrawSubmodel,
    DeleteOperation,
    findEditableObjectById,
    findEditableObjectsByDocumentPartId,
    InsertOperation,
    isInstanceScopedId,
    matchesDocumentPartId,
    MoveOperation,
    populateCustomLDrawGroup,
    reparentPartsInDocument,
    RotateOperation,
    serializeCustomLDrawModel,
    splitInstanceId,
    toDocumentPartId
} from '../src/main'

function createPrototypeMap(): Map<string, Group> {
    const protoWrapper = new Group()
    const protoBrick = new Group()
    protoBrick.name = '3001.dat'
    const mesh = new Mesh(new BoxGeometry(20, 24, 40), new MeshStandardMaterial())
    protoBrick.add(mesh)
    protoWrapper.add(protoBrick)

    return new Map<string, Group>([
        ['16::3001.dat', protoWrapper],
        ['4::3001.dat', protoWrapper]
    ])
}

function makeSubmodelScene(): Group {
    const prototypes = createPrototypeMap()
    const submodelMap = new Map<string, CustomLDrawSubmodel>([
        [
            'wheel.ldr',
            {
                name: 'wheel.ldr',
                parts: [
                    {
                        id: 'c1',
                        name: '3001.dat',
                        color: '16',
                        position: { x: 10, y: 0, z: 0 },
                        orientation: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
                    }
                ]
            }
        ]
    ])
    const rootParts = [
        {
            id: 'A',
            name: 'wheel.ldr',
            submodel: 'wheel.ldr',
            color: '16',
            position: { x: 0, y: 0, z: 0 },
            orientation: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
        },
        {
            id: 'B',
            name: 'wheel.ldr',
            submodel: 'wheel.ldr',
            color: '16',
            position: { x: 100, y: 0, z: 0 },
            orientation: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
        }
    ]
    const root = new Group()
    populateCustomLDrawGroup(root, rootParts, submodelMap, prototypes, new Set<string>())
    return root
}

test('T1: instanceId helpers handle root, nested, #n suffixes, matching and idempotent assignInstanceIds', () => {
    assert.equal(buildInstanceId(null, 'c1'), 'c1')
    assert.equal(buildInstanceId(undefined, 'c1'), 'c1')
    assert.equal(buildInstanceId('A', 'c1'), 'A/c1')
    assert.equal(buildInstanceId('A/B', 'c'), 'A/B/c')
    assert.equal(buildInstanceId('A', 'A/c1'), 'A/c1')

    assert.equal(toDocumentPartId('c1'), 'c1')
    assert.equal(toDocumentPartId('A/c1'), 'c1')
    assert.equal(toDocumentPartId('A/B/c'), 'c')
    assert.equal(toDocumentPartId('B/c1#2'), 'c1')
    assert.equal(toDocumentPartId('wheel#2/c1#3'), 'c1')
    assert.equal(toDocumentPartId(''), '')

    assert.deepEqual(splitInstanceId('c1'), ['c1'])
    assert.deepEqual(splitInstanceId('A/B/c'), ['A', 'B', 'c'])
    assert.deepEqual(splitInstanceId(''), [])

    assert.equal(isInstanceScopedId('c1'), false)
    assert.equal(isInstanceScopedId('A/c1'), true)

    assert.equal(matchesDocumentPartId('A/c1', 'c1'), true)
    assert.equal(matchesDocumentPartId('B/c1#2', 'c1'), true)
    assert.equal(matchesDocumentPartId('A/c2', 'c1'), false)

    // assignInstanceIds re-prefixes cloned submodel hierarchy and is idempotent
    const clonedSub = new Group()
    clonedSub.name = 'wheel.ldr'
    clonedSub.userData['isSubmodel'] = true
    clonedSub.userData['id'] = 'S'

    const nestedSub = new Group()
    nestedSub.name = 'hub.ldr'
    nestedSub.userData['isSubmodel'] = true
    nestedSub.userData['id'] = 'A/hub'

    const leaf1 = new Group()
    leaf1.name = '3001.dat'
    leaf1.userData['id'] = 'A/hub/c1'
    const leaf2 = new Group()
    leaf2.name = '3001.dat'
    leaf2.userData['id'] = 'A/hub/c1#2'

    nestedSub.add(leaf1, leaf2)
    clonedSub.add(nestedSub)

    assignInstanceIds(clonedSub)
    assert.equal(clonedSub.userData['id'], 'S')
    assert.equal(nestedSub.userData['id'], 'S/hub')
    assert.equal(leaf1.userData['id'], 'S/hub/c1')
    assert.equal(leaf2.userData['id'], 'S/hub/c1#2')

    assignInstanceIds(clonedSub)
    assert.equal(nestedSub.userData['id'], 'S/hub')
    assert.equal(leaf1.userData['id'], 'S/hub/c1')
    assert.equal(leaf2.userData['id'], 'S/hub/c1#2')
})

test('T2: populateCustomLDrawGroup assigns unique instance IDs for repeated, nested, and duplicate container parts', () => {
    const prototypes = createPrototypeMap()
    const submodelMap = new Map<string, CustomLDrawSubmodel>([
        [
            'wheel.ldr',
            {
                name: 'wheel.ldr',
                parts: [
                    {
                        id: 'c1',
                        name: '3001.dat',
                        color: '16',
                        position: { x: 0, y: 0, z: 0 },
                        orientation: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
                    }
                ]
            }
        ],
        [
            'leaf.ldr',
            {
                name: 'leaf.ldr',
                parts: [
                    {
                        id: 'c',
                        name: '3001.dat',
                        color: '16',
                        position: { x: 0, y: 0, z: 0 },
                        orientation: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
                    }
                ]
            }
        ],
        [
            'mid.ldr',
            {
                name: 'mid.ldr',
                parts: [
                    {
                        id: 'B',
                        name: 'leaf.ldr',
                        submodel: 'leaf.ldr',
                        color: '16',
                        position: { x: 0, y: 0, z: 0 },
                        orientation: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
                    }
                ]
            }
        ]
    ])

    // 1. Two root instances of wheel.ldr
    const repeatedGroup = makeSubmodelScene()
    assert.equal(repeatedGroup.children.length, 2)
    assert.equal(repeatedGroup.children[0]?.userData['id'], 'A')
    assert.equal(repeatedGroup.children[0]?.children[0]?.userData['id'], 'A/c1')
    assert.equal(repeatedGroup.children[1]?.userData['id'], 'B')
    assert.equal(repeatedGroup.children[1]?.children[0]?.userData['id'], 'B/c1')

    // 2. Deep nesting A/B/c + duplicate doc IDs x, x in same container -> x, x#2
    const nestedRoot = new Group()
    populateCustomLDrawGroup(
        nestedRoot,
        [
            {
                id: 'A',
                name: 'mid.ldr',
                submodel: 'mid.ldr',
                color: '16',
                position: { x: 0, y: 0, z: 0 },
                orientation: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
            },
            {
                id: 'x',
                name: '3001.dat',
                color: '4',
                position: { x: 20, y: 0, z: 0 },
                orientation: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
            },
            {
                id: 'x',
                name: '3001.dat',
                color: '4',
                position: { x: 40, y: 0, z: 0 },
                orientation: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
            }
        ],
        submodelMap,
        prototypes,
        new Set<string>()
    )

    assert.equal(nestedRoot.children[0]?.userData['id'], 'A')
    assert.equal(nestedRoot.children[0]?.children[0]?.userData['id'], 'A/B')
    assert.equal(nestedRoot.children[0]?.children[0]?.children[0]?.userData['id'], 'A/B/c')
    assert.equal(nestedRoot.children[1]?.userData['id'], 'x')
    assert.equal(nestedRoot.children[2]?.userData['id'], 'x#2')
})

test('T3: findEditableObjectById resolves exact, #n leaf-stripped, and un-scoped legacy fallback without cross-instance leaks', () => {
    const model = makeSubmodelScene()

    const instA = findEditableObjectById(model, 'A/c1')
    const instB = findEditableObjectById(model, 'B/c1')
    assert.ok(instA && instB)
    assert.notEqual(instA, instB)
    assert.equal(instA.userData['id'], 'A/c1')
    assert.equal(instB.userData['id'], 'B/c1')

    // Legacy plain doc ID falls back to first DFS match (A/c1)
    assert.equal(findEditableObjectById(model, 'c1'), instA)

    // #n suffix stripped only on leaf segment resolves B/c1
    assert.equal(findEditableObjectById(model, 'B/c1#2'), instB)

    // Submodel with #2 in parent segment preserves parent segment
    const subB = findEditableObjectById(model, 'B')
    assert.ok(subB)
    subB.userData['id'] = 'wheel#2'
    instB.userData['id'] = 'wheel#2/c1'
    assert.equal(findEditableObjectById(model, 'wheel#2/c1#2'), instB)

    // Document-wide lookup returns all instances
    assert.deepEqual(
        findEditableObjectsByDocumentPartId(model, 'c1').map(obj => obj.userData['id']),
        ['A/c1', 'wheel#2/c1']
    )

    // Removing instB must NOT fall back to instA when querying scoped ID 'wheel#2/c1'
    subB.remove(instB)
    assert.equal(findEditableObjectById(model, 'wheel#2/c1'), undefined)
    assert.equal(findEditableObjectById(model, 'B/c1'), undefined)
})

test('T4: applyOperationsToCustomDocument maps instance IDs to single document parts and strips scopes on insert & serialize', () => {
    const baseDoc: CustomLDrawDocument = {
        version: 2,
        rootName: 'main.ldr',
        parts: [
            {
                id: 'A',
                name: 'wheel.ldr',
                submodel: 'wheel.ldr',
                color: '16',
                position: { x: 0, y: 0, z: 0 },
                orientation: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
            },
            {
                id: 'B',
                name: 'wheel.ldr',
                submodel: 'wheel.ldr',
                color: '16',
                position: { x: 100, y: 0, z: 0 },
                orientation: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
            }
        ],
        submodels: [
            {
                name: 'wheel.ldr',
                parts: [
                    {
                        id: 'c1',
                        name: '3001.dat',
                        color: '16',
                        position: { x: 10, y: 0, z: 0 },
                        orientation: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
                    }
                ]
            }
        ]
    }

    const ops = [
        new MoveOperation('m1', 'u1', '0.1.0', 100, ['A/c1', 'B/c1'], new Vector3(20, 0, 0)),
        new RotateOperation('r1', 'u1', '0.1.0', 110, ['A/c1', 'B/c1'], 'A/c1', Math.PI / 2),
        new ColorOperation('c1-op', 'u1', '0.1.0', 120, ['A/c1', 'B/c1'], ['16', '16'], '4'),
        new InsertOperation(
            'i1',
            'u1',
            '0.1.0',
            130,
            ['A/new-brick'],
            ['3001.dat'],
            ['14'],
            [new Vector3(0, -24, 0)],
            [new Euler(0, 0, 0)]
        )
    ]

    const updated = applyOperationsToCustomDocument(baseDoc, ops, 'wheel.ldr')
    const wheelSub = updated.submodels.find(sub => sub.name === 'wheel.ldr')
    assert.ok(wheelSub)
    assert.equal(wheelSub.parts.length, 2)

    const c1 = wheelSub.parts.find(p => p.id === 'c1')
    assert.ok(c1)
    // Moved only once despite both A/c1 and B/c1 in MoveOperation
    assert.equal(c1.position.x, 30)
    assert.equal(c1.color, '4')

    const inserted = wheelSub.parts.find(p => p.id === 'new-brick')
    assert.ok(inserted)
    assert.equal(inserted.id.includes('/'), false)

    const deleted = applyOperationsToCustomDocument(
        updated,
        [new DeleteOperation('d1', 'u1', '0.1.0', 140, ['B/c1'], ['3001.dat'], ['4'], [new Vector3()], [new Euler()])],
        'wheel.ldr'
    )
    const wheelAfterDelete = deleted.submodels.find(sub => sub.name === 'wheel.ldr')
    assert.equal(wheelAfterDelete?.parts.some(p => p.id === 'c1'), false)

    // Defensive normalization in serializeCustomLDrawModel
    const dirtyDoc: CustomLDrawDocument = {
        version: 2,
        rootName: 'main.ldr',
        parts: [
            {
                id: 'root/brick-1',
                name: '3001.dat',
                color: '4',
                position: { x: 0, y: 0, z: 0 },
                orientation: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
            }
        ],
        submodels: []
    }
    const serialized = JSON.parse(serializeCustomLDrawModel(dirtyDoc)) as CustomLDrawDocument
    assert.equal(serialized.parts[0]?.id, 'brick-1')
})

test('T5: reparentPartsInDocument accepts instance-scoped IDs equivalently to document IDs', () => {
    const doc: CustomLDrawDocument = {
        version: 2,
        rootName: 'main.ldr',
        parts: [
            {
                id: 'asm-a',
                name: 'sub_a.ldr',
                submodel: 'sub_a.ldr',
                color: '16',
                position: { x: 40, y: 0, z: 0 },
                orientation: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
            },
            {
                id: 'asm-a2',
                name: 'sub_a.ldr',
                submodel: 'sub_a.ldr',
                color: '16',
                position: { x: 80, y: 0, z: 0 },
                orientation: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
            },
            {
                id: 'asm-b',
                name: 'sub_b.ldr',
                submodel: 'sub_b.ldr',
                color: '16',
                position: { x: 0, y: 0, z: 20 },
                orientation: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
            }
        ],
        submodels: [
            {
                name: 'sub_a.ldr',
                parts: [
                    {
                        id: 'brick-a1',
                        name: '3001.dat',
                        color: '4',
                        position: { x: 10, y: 0, z: 0 },
                        orientation: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
                    }
                ]
            },
            {
                name: 'sub_b.ldr',
                parts: []
            }
        ]
    }

    const byDocId = reparentPartsInDocument(doc, ['brick-a1'], 'sub_b.ldr')
    const byInstanceIds = reparentPartsInDocument(doc, ['asm-a/brick-a1', 'asm-a2/brick-a1'], 'sub_b.ldr')

    assert.deepEqual(byInstanceIds, byDocId)
    assert.equal(byInstanceIds.submodels.find(s => s.name === 'sub_a.ldr')?.parts.length, 0)
    assert.deepEqual(
        byInstanceIds.submodels.find(s => s.name === 'sub_b.ldr')?.parts.map(p => p.id),
        ['brick-a1']
    )
})
