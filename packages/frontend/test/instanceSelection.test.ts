import * as assert from 'node:assert/strict'
import { test } from 'node:test'

import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from 'three'

import {
    CustomLDrawSubmodel,
    findEditableObjectById,
    populateCustomLDrawGroup
} from 'productboard-ldraw'

import {
    buildGraphProxyTree,
    computeSelectedGraphPaths
} from '../src/scripts/functions/instanceSelection'

const IDENTITY_ORIENTATION = [
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    0, 0, 0, 1
]

function createSiblingSubmodelScene(): Group {
    const protoWrapper = new Group()
    const protoBrick = new Group()
    protoBrick.name = '3001.dat'
    const mat = new MeshStandardMaterial({ color: 0xc91a09 })
    mat.userData['code'] = '4'
    protoBrick.add(new Mesh(new BoxGeometry(20, 24, 40), mat))
    protoWrapper.add(protoBrick)

    const prototypes = new Map<string, Group>([
        ['4::3001.dat', protoWrapper]
    ])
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
                        position: { x: 10, y: 0, z: 0 },
                        orientation: [...IDENTITY_ORIENTATION]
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
    ]
    const model = new Group()
    populateCustomLDrawGroup(model, rootParts, submodelMap, prototypes, new Set<string>())
    return model
}

test('T6: computeSelectedGraphPaths isolates sibling submodel instance IDs and supports legacy fallback', () => {
    const model = createSiblingSubmodelScene()
    const graphModel = buildGraphProxyTree(model)
    assert.ok(graphModel)

    assert.deepEqual(computeSelectedGraphPaths(graphModel, ['A/c1']), ['0-0-0'])
    assert.deepEqual(computeSelectedGraphPaths(graphModel, ['B/c1']), ['0-1-0'])
    assert.deepEqual(computeSelectedGraphPaths(graphModel, ['B/c1#2']), ['0-1-0'])
    assert.deepEqual(computeSelectedGraphPaths(graphModel, ['c1']), ['0-0-0'])
    assert.deepEqual(computeSelectedGraphPaths(graphModel, ['C/c1']), [])
    assert.deepEqual(computeSelectedGraphPaths(graphModel, ['B/missing']), [])

    const foundA = findEditableObjectById(model, 'A/c1')
    const foundB = findEditableObjectById(model, 'B/c1')
    assert.ok(foundA && foundB && foundA !== foundB)
    assert.equal(foundA.parent?.userData['id'], 'A')
    assert.equal(foundB.parent?.userData['id'], 'B')
})
