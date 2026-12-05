import assert from 'node:assert/strict'
import test from 'node:test'

import * as React from 'react'
import * as ReactDOMServer from 'react-dom/server'
import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from 'three'
import type { LDrawLoader } from 'three/examples/jsm/loaders/LDrawLoader'

import {
    createFpvDroneUvrDocument,
    CustomLDrawDocument,
    parseCustomLDrawModel,
    parseUvrModel,
    reparentPartsInDocument,
    UvrModel
} from 'productboard-ldraw'

import {
    extractFeatureConstraintEdges,
    UvrFeatureTreeGraph
} from '../src/scripts/components/uvr/UvrFeatureTreeGraph'
import { ModelGraph } from '../src/scripts/components/widgets/ModelGraph'
import { IDENTITY_ORIENTATION_16 } from '../src/scripts/functions/uvrStudioHelpers'

function createMockLDrawLoader(): LDrawLoader {
    const materials = new Map<string, MeshStandardMaterial>()
    const getMaterial = (code: string) => {
        const key = code || '16'
        let mat = materials.get(key)
        if (!mat) {
            mat = new MeshStandardMaterial()
            mat.userData['code'] = key
            materials.set(key, mat)
        }
        return mat
    }

    const loader = {
        getMaterial,
        parse: (snippet: string, onLoad: (group: Group) => void) => {
            const tokens = snippet.trim().split(/\s+/)
            const color = tokens[1] || '16'
            const partName = tokens[tokens.length - 1] || '3001.dat'
            const wrapper = new Group()
            const part = new Group()
            part.name = partName
            part.add(new Mesh(new BoxGeometry(20, 24, 40), getMaterial(color)))
            wrapper.add(part)
            onLoad(wrapper)
        }
    }
    return loader as unknown as LDrawLoader
}

function createExtendedDroneDoc(): CustomLDrawDocument {
    const base = createFpvDroneUvrDocument()
    return {
        ...base,
        parts: [
            ...base.parts,
            {
                id: 'ft-root-sensors',
                name: 'ft_oa_or_sensors.ldr',
                submodel: 'ft_oa_or_sensors.ldr',
                color: '16',
                position: { x: 0, y: 0, z: 0 },
                orientation: [...IDENTITY_ORIENTATION_16]
            },
            {
                id: 'ft-root-led',
                name: 'ft_oc_led_kit.ldr',
                submodel: 'ft_oc_led_kit.ldr',
                color: '16',
                position: { x: 0, y: 0, z: 0 },
                orientation: [...IDENTITY_ORIENTATION_16]
            },
            {
                id: 'cst-batt-cover',
                name: 'ft_cst_batt_cover(ft_c_batt_small -> ft_c_cover_small).ldr',
                submodel: 'ft_cst_batt_cover(ft_c_batt_small -> ft_c_cover_small).ldr',
                color: '16',
                position: { x: 0, y: 0, z: 0 },
                orientation: [...IDENTITY_ORIENTATION_16]
            }
        ],
        submodels: [
            ...base.submodels,
            {
                name: 'ft_oa_or_sensors.ldr',
                parts: [
                    {
                        id: 'f-gps',
                        name: 'ft_oc_gps_module.ldr',
                        submodel: 'ft_oc_gps_module.ldr',
                        color: '16',
                        position: { x: 0, y: 0, z: 0 },
                        orientation: [...IDENTITY_ORIENTATION_16]
                    }
                ]
            },
            {
                name: 'ft_oc_gps_module.ldr',
                parts: [
                    {
                        id: 'gps-brick',
                        name: '3070b.dat',
                        color: '14',
                        position: { x: 0, y: -16, z: 0 },
                        orientation: [...IDENTITY_ORIENTATION_16]
                    }
                ]
            },
            {
                name: 'ft_oc_led_kit.ldr',
                parts: []
            },
            {
                name: 'ft_cst_batt_cover(ft_c_batt_small -> ft_c_cover_small).ldr',
                parts: []
            }
        ]
    }
}

test('extractFeatureConstraintEdges extracts local and global REQ/EXCL edges, dedupes, and filters self/unknown targets', () => {
    const droneUvr = parseUvrModel(createFpvDroneUvrDocument())
    const edges = extractFeatureConstraintEdges(droneUvr)

    assert.ok(edges.some(e =>
        e.fromId === 'ft_c_frame_small'
        && e.toId === 'ft_c_cover_small'
        && e.kind === 'REQ'
        && e.source === 'local'
    ))
    assert.ok(edges.some(e =>
        e.fromId === 'ft_c_frame_small'
        && e.toId === 'ft_c_batt_large'
        && e.kind === 'EXCL'
        && e.source === 'local'
    ))
    assert.ok(edges.some(e =>
        e.fromId === 'ft_c_frame_large'
        && e.toId === 'ft_c_prop_large'
        && e.kind === 'REQ'
        && e.source === 'global'
    ))
    assert.ok(edges.some(e =>
        e.fromId === 'ft_c_frame_small'
        && e.toId === 'ft_c_prop_large'
        && e.kind === 'EXCL'
        && e.source === 'global'
    ))

    const customUvr: UvrModel = {
        ...droneUvr,
        features: {
            ...droneUvr.features,
            ft_c_batt_small: {
                ...droneUvr.features['ft_c_batt_small'],
                localConstraints: [
                    { type: 'REQ', targets: ['ft_c_frame_small', 'ft_c_frame_small', 'ft_c_batt_small', 'ft_unknown_target'] }
                ]
            }
        },
        globalConstraints: [
            {
                id: 'ft_cst_implies_not',
                name: 'implies_not',
                submodelName: 'ft_cst_implies_not(ft_c_batt_small -> !ft_c_frame_large).ldr',
                expression: 'ft_c_batt_small -> !ft_c_frame_large',
                referencedFeatures: ['ft_c_batt_small', 'ft_c_frame_large']
            },
            {
                id: 'ft_cst_self',
                name: 'self_rule',
                submodelName: 'ft_cst_self(ft_c_batt_small -> ft_c_batt_small).ldr',
                expression: 'ft_c_batt_small -> ft_c_batt_small',
                referencedFeatures: ['ft_c_batt_small']
            },
            {
                id: 'ft_cst_unknown',
                name: 'unknown_rule',
                submodelName: 'ft_cst_unknown(ft_c_batt_small -> ft_nonexistent).ldr',
                expression: 'ft_c_batt_small -> ft_nonexistent',
                referencedFeatures: ['ft_c_batt_small', 'ft_nonexistent']
            }
        ]
    }

    const customEdges = extractFeatureConstraintEdges(customUvr)
    const battSmallLocal = customEdges.filter(e => e.fromId === 'ft_c_batt_small' && e.source === 'local')
    assert.equal(battSmallLocal.length, 1)
    assert.equal(battSmallLocal[0].toId, 'ft_c_frame_small')
    assert.equal(battSmallLocal[0].kind, 'REQ')

    const battSmallGlobal = customEdges.filter(e => e.fromId === 'ft_c_batt_small' && e.source === 'global')
    assert.equal(battSmallGlobal.length, 1)
    assert.equal(battSmallGlobal[0].toId, 'ft_c_frame_large')
    assert.equal(battSmallGlobal[0].kind, 'EXCL')
    assert.equal(battSmallGlobal[0].fromLabel, 'Batt Small')
    assert.equal(battSmallGlobal[0].toLabel, 'Frame Large')
})

test('UvrFeatureTreeGraph renders configure selectors, gates, focus/conflict/pin highlights, structure controls, readOnly guard, and search', () => {
    const uvr = parseUvrModel(createExtendedDroneDoc())
    const noop = (): void => undefined

    const configureHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(UvrFeatureTreeGraph, {
            uvrModel: uvr,
            mode: 'configure',
            readOnly: false,
            selectedFeatureIds: ['ft_c_frame_small', 'ft_c_cover_small', 'ft_c_batt_small', 'ft_c_prop_small'],
            activeFeatureIds: ['ft_mc_flight_controller', 'ft_c_frame_small', 'ft_c_cover_small', 'ft_c_batt_small', 'ft_c_prop_small', 'ft_oc_gps_module'],
            conflictFeatureIds: new Set(['ft_c_prop_large']),
            focusedFeatureId: 'ft_c_frame_small',
            hoveredFeatureId: null,
            activeInsertTarget: { kind: 'part-module', id: 'pt_fc_board', submodelName: 'pt_fc_board.ldr' },
            onToggleFeatureSelection: noop,
            onFocusFeature: noop,
            onHoverFeature: noop,
            onToggleInsertPin: noop
        })
    )

    assert.ok(configureHtml.includes('uvr-ft-gate-bar gate-xor'))
    assert.ok(configureHtml.includes('Pick 1 option'))
    assert.ok(configureHtml.includes('uvr-ft-gate-bar gate-or'))
    assert.ok(configureHtml.includes('Pick 1 or more'))
    assert.ok(configureHtml.includes('role="radio"'))
    assert.ok(configureHtml.includes('aria-checked="true"'))
    assert.ok(configureHtml.includes('aria-checked="false"'))
    assert.ok(configureHtml.includes('role="checkbox"'))
    assert.ok(configureHtml.includes('uvr-ft-selector is-always'))
    assert.ok(configureHtml.includes('uvr-ft-card is-concrete is-active is-focused'))
    assert.ok(configureHtml.includes('is-arc-partner'))
    assert.ok(configureHtml.includes('is-conflict'))
    assert.ok(configureHtml.includes('uvr-ft-part-chip is-pinned'))
    assert.ok(configureHtml.includes('uvr-cst-pill cst-req'))
    assert.ok(configureHtml.includes('uvr-cst-pill cst-excl'))
    assert.ok(configureHtml.includes('Needs: Cover Small'))
    assert.ok(configureHtml.includes('<span class="uvr-ft-logic-pill'))
    assert.equal(configureHtml.includes('uvr-ft-structure-bar'), false)
    assert.equal(configureHtml.includes('uvr-ft-add-root-btn'), false)

    const featurePinnedHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(UvrFeatureTreeGraph, {
            uvrModel: uvr,
            mode: 'configure',
            selectedFeatureIds: [],
            activeFeatureIds: ['ft_mc_flight_controller'],
            focusedFeatureId: null,
            hoveredFeatureId: null,
            activeInsertTarget: { kind: 'feature', id: 'ft_mc_flight_controller' },
            onToggleFeatureSelection: noop,
            onFocusFeature: noop,
            onHoverFeature: noop,
            onToggleInsertPin: noop
        })
    )
    assert.ok(featurePinnedHtml.includes('is-pinned'))
    assert.ok(featurePinnedHtml.includes('aria-pressed="true"'))
    assert.ok(featurePinnedHtml.includes('Unpin Flight Controller'))

    const structureHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(UvrFeatureTreeGraph, {
            uvrModel: uvr,
            mode: 'structure',
            readOnly: false,
            selectedFeatureIds: [],
            activeFeatureIds: [],
            focusedFeatureId: null,
            hoveredFeatureId: null,
            onToggleFeatureSelection: noop,
            onFocusFeature: noop,
            onHoverFeature: noop,
            onToggleInsertPin: noop,
            onRenameFeature: noop,
            onUpdateFeatureMeta: noop,
            onAddChildFeature: noop,
            onDeleteFeature: noop,
            onReparentFeature: noop,
            onAddLocalConstraint: noop,
            onRemoveLocalConstraint: noop
        })
    )
    assert.ok(structureHtml.includes('uvr-ft-structure-bar'))
    assert.ok(structureHtml.includes('uvr-ft-add-root-btn'))
    assert.ok(structureHtml.includes('Add Top-Level Choice'))
    assert.ok(structureHtml.includes('<button type="button" class="uvr-ft-logic-pill'))
    // Local constraints get remove button, global-only constraint (batt_small -> cover_small) does not
    assert.ok(structureHtml.includes('aria-label="Remove rule for Batt Large"'))
    assert.equal(structureHtml.includes('aria-label="Remove rule for Cover Small"'), true)
    assert.equal(structureHtml.split('aria-label="Remove rule for Cover Small"').length - 1, 1)

    const readOnlyStructureHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(UvrFeatureTreeGraph, {
            uvrModel: uvr,
            mode: 'structure',
            readOnly: true,
            selectedFeatureIds: [],
            activeFeatureIds: [],
            focusedFeatureId: null,
            hoveredFeatureId: null,
            onToggleFeatureSelection: noop,
            onFocusFeature: noop,
            onHoverFeature: noop,
            onToggleInsertPin: noop,
            onAddChildFeature: noop,
            onRemoveLocalConstraint: noop
        })
    )
    assert.equal(readOnlyStructureHtml.includes('uvr-ft-structure-bar'), false)
    assert.equal(readOnlyStructureHtml.includes('uvr-ft-add-root-btn'), false)
    assert.equal(readOnlyStructureHtml.includes('uvr-ft-pin-btn'), false)
    assert.equal(readOnlyStructureHtml.includes('Remove rule for'), false)
    assert.ok(readOnlyStructureHtml.includes('<span class="uvr-ft-logic-pill'))

    const searchPartHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(UvrFeatureTreeGraph, {
            uvrModel: uvr,
            mode: 'configure',
            selectedFeatureIds: [],
            activeFeatureIds: [],
            focusedFeatureId: null,
            hoveredFeatureId: null,
            searchQuery: 'Lipo 1300',
            onToggleFeatureSelection: noop,
            onFocusFeature: noop,
            onHoverFeature: noop,
            onToggleInsertPin: noop
        })
    )
    assert.ok(searchPartHtml.includes('Battery Size'))
    assert.ok(searchPartHtml.includes('Batt Large'))
    assert.ok(searchPartHtml.includes('Lipo 1300mAh'))
    assert.equal(searchPartHtml.includes('Flight Controller'), false)
    assert.equal(searchPartHtml.includes('Frame Size'), false)

    const emptySearchHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(UvrFeatureTreeGraph, {
            uvrModel: uvr,
            mode: 'configure',
            selectedFeatureIds: [],
            activeFeatureIds: [],
            focusedFeatureId: null,
            hoveredFeatureId: null,
            searchQuery: 'nonexistent_feature_xyz',
            onToggleFeatureSelection: noop,
            onFocusFeature: noop,
            onHoverFeature: noop,
            onToggleInsertPin: noop
        })
    )
    assert.ok(emptySearchHtml.includes('<div class="uvr-ft-nodes"></div>'))
})

test('ModelGraph + reparentPartsInDocument preserve transforms, update leafPartCount, and toggle Unassigned/Design/Rule/Move UI', async () => {
    const baseDoc = createFpvDroneUvrDocument()
    const docWithLooseBrick: CustomLDrawDocument = {
        ...baseDoc,
        parts: [
            ...baseDoc.parts,
            {
                id: 'loose-root-brick',
                name: '3001.dat',
                color: '4',
                position: { x: 15, y: -24, z: 30 },
                orientation: [...IDENTITY_ORIENTATION_16]
            }
        ]
    }

    const loader = createMockLDrawLoader()
    const initialUvr = parseUvrModel(docWithLooseBrick)
    assert.equal(initialUvr.parts['pt_fc_board'].leafPartCount, 2)
    assert.equal(initialUvr.unassignedRootParts.length, 1)

    const initialScene = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(docWithLooseBrick))
    const looseIdx = initialScene.children.findIndex(c => c.userData['id'] === 'loose-root-brick')
    assert.ok(looseIdx >= 0)
    const fcFeatureIdx = initialScene.children.findIndex(c => c.userData['submodel'] === 'ft_mc_flight_controller.ldr')
    assert.ok(fcFeatureIdx >= 0)
    const fcGroup = initialScene.children[fcFeatureIdx] as Group
    const ptFcIdx = fcGroup.children.findIndex(c => c.userData['submodel'] === 'pt_fc_board.ldr')
    assert.ok(ptFcIdx >= 0)

    const noop = (): void => undefined

    // Default ModelGraph: Design Rules hidden, Choice/Group/Unassigned badges + Variants/Move buttons + selection move select
    const defaultHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraph, {
            model: initialScene,
            selected: [`0-${looseIdx}`],
            focusedPartModuleId: 'pt_fc_board',
            onReparentParts: noop,
            onRevealInVariants: noop
        })
    )
    assert.ok(defaultHtml.includes('Show Design Rules'))
    assert.equal(defaultHtml.includes('tier-design'), false)
    assert.equal(defaultHtml.includes('tier-rule'), false)
    assert.ok(defaultHtml.includes('model-graph-badge tier-choice'))
    assert.ok(defaultHtml.includes('model-graph-badge tier-group'))
    assert.ok(defaultHtml.includes('model-graph-badge tier-unassigned'))
    assert.ok(defaultHtml.includes('model-graph-variants-btn'))
    assert.ok(defaultHtml.includes('model-graph-move-btn'))
    assert.ok(defaultHtml.includes('model-graph-row is-focused-module'))
    assert.ok(defaultHtml.includes('aria-current="true"'))
    assert.ok(defaultHtml.includes('model-graph-selection-move-select'))
    assert.ok(defaultHtml.includes('Move 1 to Group'))
    assert.ok(defaultHtml.includes('value="pt_fc_board.ldr"'))
    assert.equal(defaultHtml.includes('value="__ROOT__"'), false)
    assert.ok(defaultHtml.includes('Fc Board</span></a><span class="model-graph-badge tier-group">Group</span><span class="model-graph-count">2 bricks</span>'))

    // showDesignRules: true reveals ct_* and ft_cst_* tiers
    const withRulesHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraph, {
            model: initialScene,
            showDesignRules: true,
            onReparentParts: noop,
            onRevealInVariants: noop
        })
    )
    assert.ok(withRulesHtml.includes('model-graph-badge tier-design'))
    assert.ok(withRulesHtml.includes('model-graph-badge tier-rule'))
    assert.ok(withRulesHtml.includes('title="Show Ultralight'))
    assert.ok(withRulesHtml.includes('in Variants"'))

    // readOnly: true hides move buttons and selection move dropdown while keeping Variants reveal
    const readOnlyHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraph, {
            model: initialScene,
            readOnly: true,
            selected: [`0-${looseIdx}`],
            onReparentParts: noop,
            onRevealInVariants: noop
        })
    )
    assert.equal(readOnlyHtml.includes('model-graph-move-btn'), false)
    assert.equal(readOnlyHtml.includes('model-graph-selection-move-select'), false)
    assert.ok(readOnlyHtml.includes('model-graph-variants-btn'))

    // Step 1 integration: Move loose-root-brick into pt_fc_board.ldr (placed at (0, -8, 0) in ft_mc_flight_controller)
    const docAfterMoveIn = reparentPartsInDocument(docWithLooseBrick, ['loose-root-brick'], 'pt_fc_board.ldr')
    assert.equal(docAfterMoveIn.parts.some(p => p.id === 'loose-root-brick'), false)
    const ptBoardAfterMoveIn = docAfterMoveIn.submodels.find(s => s.name === 'pt_fc_board.ldr')
    assert.ok(ptBoardAfterMoveIn)
    const movedInBrick = ptBoardAfterMoveIn.parts.find(p => p.id === 'loose-root-brick')
    assert.ok(movedInBrick)
    assert.deepEqual(movedInBrick.position, { x: 15, y: -16, z: 30 })

    const uvrAfterMoveIn = parseUvrModel(docAfterMoveIn)
    assert.equal(uvrAfterMoveIn.parts['pt_fc_board'].leafPartCount, 3)
    assert.equal(uvrAfterMoveIn.unassignedRootParts.length, 0)

    const sceneAfterMoveIn = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(docAfterMoveIn))
    const fcAfterIdx = sceneAfterMoveIn.children.findIndex(c => c.userData['submodel'] === 'ft_mc_flight_controller.ldr')
    const fcAfterGroup = sceneAfterMoveIn.children[fcAfterIdx] as Group
    const ptAfterIdx = fcAfterGroup.children.findIndex(c => c.userData['submodel'] === 'pt_fc_board.ldr')
    const ptAfterGroup = fcAfterGroup.children[ptAfterIdx] as Group
    const gyroIdx = ptAfterGroup.children.findIndex(c => c.userData['id'] === 'fc-gyro')
    assert.ok(gyroIdx >= 0)

    const afterMoveInHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraph, {
            model: sceneAfterMoveIn,
            selected: [`0-${fcAfterIdx}-${ptAfterIdx}-${gyroIdx}`],
            onReparentParts: noop,
            onRevealInVariants: noop
        })
    )
    assert.equal(afterMoveInHtml.includes('tier-unassigned'), false)
    assert.ok(afterMoveInHtml.includes('Fc Board</span></a><span class="model-graph-badge tier-group">Group</span><span class="model-graph-count">3 bricks</span>'))
    assert.ok(afterMoveInHtml.includes('<option value="__ROOT__">Root (Unassigned)</option>'))

    // Step 2 integration: Move fc-gyro (at local (0, -8, 0) inside pt_fc_board at (0, -8, 0)) back to Root (null)
    const docAfterMoveOut = reparentPartsInDocument(docAfterMoveIn, ['fc-gyro'], null)
    const movedOutBrick = docAfterMoveOut.parts.find(p => p.id === 'fc-gyro')
    assert.ok(movedOutBrick)
    assert.deepEqual(movedOutBrick.position, { x: 0, y: -16, z: 0 })

    const uvrAfterMoveOut = parseUvrModel(docAfterMoveOut)
    assert.equal(uvrAfterMoveOut.parts['pt_fc_board'].leafPartCount, 2)
    assert.equal(uvrAfterMoveOut.unassignedRootParts.length, 1)
    assert.equal(uvrAfterMoveOut.unassignedRootParts[0].id, 'fc-gyro')

    const sceneAfterMoveOut = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(docAfterMoveOut))
    const afterMoveOutHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraph, {
            model: sceneAfterMoveOut,
            onReparentParts: noop,
            onRevealInVariants: noop
        })
    )
    assert.ok(afterMoveOutHtml.includes('model-graph-badge tier-unassigned'))
    assert.ok(afterMoveOutHtml.includes('Fc Board</span></a><span class="model-graph-badge tier-group">Group</span><span class="model-graph-count">2 bricks</span>'))
})
