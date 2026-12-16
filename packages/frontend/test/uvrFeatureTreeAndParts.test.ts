import assert from 'node:assert/strict'
import test from 'node:test'

import * as React from 'react'
import * as ReactDOM from 'react-dom'
import * as ReactDOMServer from 'react-dom/server'
import { Bone, BoxGeometry, Group, LineSegments, Mesh, MeshStandardMaterial, Object3D, PerspectiveCamera } from 'three'
import type { LDrawLoader } from 'three/examples/jsm/loaders/LDrawLoader'

import {
    createFpvDroneUvrDocument,
    CustomLDrawDocument,
    insertUvrHierarchyNode,
    parseCustomLDrawModel,
    parseUvrModel,
    reparentPartsInDocument,
    toDocumentPartId,
    upsertUvrGlobalConstraint,
    UvrModel,
    validateUvrSelection
} from 'productboard-ldraw'

import {
    HistoryTreeDrawer,
    type HistoryTreeDrawerProps
} from '../src/scripts/components/editor/HistoryTreeDrawer'
import {
    extractFeatureConstraintEdges,
    UvrFeatureTreeGraph
} from '../src/scripts/components/uvr/UvrFeatureTreeGraph'
import {
    applyModelGraphLocalConstraintUpdate,
    applyModelGraphNodeUpdate,
    canAcceptModelGraphBrickDrop,
    canNodeHostAnyInsert,
    canNodeHostInsertKind,
    getCompatibleInsertParents,
    isLeafModelGraphGroupNode,
    MODEL_GRAPH_BRICK_DRAG_MIME,
    MODEL_GRAPH_INSERT_NODE_OPTIONS,
    ModelGraph,
    type ModelGraphConstraintRowModel,
    ModelGraphInsertDialog,
    type ModelGraphRevealTarget,
    type ModelGraphUpdateConstraintRequest,
    type ModelGraphUpdateNodeRequest,
    resolveModelGraphBrickDropTarget,
    resolveModelGraphNodeKind
} from '../src/scripts/components/widgets/ModelGraph'
import { ModelGraphFormulaBuilder } from '../src/scripts/components/widgets/ModelGraphFormulaBuilder'
import { type FormulaFeatureOption } from '../src/scripts/functions/uvrFormulaBuilder'
import {
    activateUvrFeatureSelection,
    applyUvrVisibilityFilter,
    buildUvrFeatureOptions,
    buildUvrNamedVariantOptions,
    IDENTITY_ORIENTATION_16,
    resolveUvrFeaturesAlongPath,
    toggleUvrFeatureSelection
} from '../src/scripts/functions/uvrStudioHelpers'
import {
    buildGraphProxyTree,
    computeSelectedGraphPaths
} from '../src/scripts/functions/instanceSelection'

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

test('ModelGraph + reparentPartsInDocument preserve transforms, update leafPartCount, and render node-type icons without text badges or per-node move buttons', async () => {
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

    // Default ModelGraph: Design Rules shown by default, node-type SVG icons without text badges, top-bar Add/Rules/Move controls removed
    const defaultHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraph, {
            model: initialScene,
            selected: [`0-${looseIdx}`],
            focusedPartModuleId: 'pt_fc_board',
            onReparentParts: noop
        })
    )
    assert.equal(defaultHtml.includes('Show Design Rules'), false)
    assert.equal(defaultHtml.includes('model-graph-rules-toggle'), false)
    assert.equal(defaultHtml.includes('model-graph-add-trigger'), false)
    assert.equal(defaultHtml.includes('model-graph-selection-move-select'), false)
    assert.equal(defaultHtml.includes('Move 1 to Group'), false)
    assert.equal(defaultHtml.includes('model-graph-badge'), false)
    assert.equal(defaultHtml.includes('tier-unassigned'), false)
    assert.equal(defaultHtml.includes('tier-design'), false)
    assert.equal(defaultHtml.includes('tier-rule'), false)
    assert.equal(defaultHtml.includes('model-graph-move-btn'), false)
    assert.equal(defaultHtml.includes('model-graph-move-menu'), false)
    assert.equal(defaultHtml.includes('<a '), false)
    assert.equal(defaultHtml.includes('/src/images/types/'), false)
    assert.ok(defaultHtml.includes('model-graph-type-icon type-root'))
    assert.ok(defaultHtml.includes('title="Model"'))
    assert.equal(defaultHtml.includes('model-graph-type-icon type-design'), false)
    assert.equal(defaultHtml.includes('title="Design"'), false)
    assert.ok(defaultHtml.includes('model-graph-type-icon type-requires'))
    assert.ok(defaultHtml.includes('title="Requires"'))
    assert.ok(defaultHtml.includes('model-graph-type-icon type-excludes'))
    assert.ok(defaultHtml.includes('title="Excludes"'))
    assert.equal(defaultHtml.includes('model-graph-type-icon type-rule'), false)
    assert.equal(defaultHtml.includes('<span>Ultralight</span>'), false)
    assert.equal(defaultHtml.includes('<span>Long Range</span>'), false)
    assert.ok(defaultHtml.includes('<span>Frame Large requires Prop Large</span>'))
    assert.ok(defaultHtml.includes('title="Lift Rule"'))
    assert.ok(defaultHtml.includes('<span>Frame Small excludes Prop Large</span>'))
    assert.ok(defaultHtml.includes('title="Small Clearance"'))
    assert.equal(defaultHtml.includes('Ft C Frame Small'), false)
    assert.equal(defaultHtml.includes('Ft C Frame Large -&gt;'), false)
    assert.ok(defaultHtml.includes('model-graph-type-icon type-choice-mandatory'))
    assert.ok(defaultHtml.includes('title="Always Included"'))
    assert.ok(defaultHtml.includes('model-graph-type-icon type-choice-xor'))
    assert.ok(defaultHtml.includes('title="Pick 1 Variant Group"'))
    assert.ok(defaultHtml.includes('model-graph-type-icon type-choice'))
    assert.ok(defaultHtml.includes('title="Choice"'))
    assert.ok(defaultHtml.includes('model-graph-type-icon type-group'))
    assert.ok(defaultHtml.includes('title="Brick Group"'))
    assert.ok(defaultHtml.includes('model-graph-type-icon type-part'))
    assert.ok(defaultHtml.includes('title="Part"'))
    assert.ok(defaultHtml.includes('draggable="true"'))
    assert.equal(defaultHtml.includes('model-graph-variants-btn'), false)
    assert.equal(defaultHtml.includes('in Variants"'), false)
    assert.ok(defaultHtml.includes('<span>Flight Controller</span>'))
    assert.ok(defaultHtml.includes('<span>Frame Size</span>'))
    assert.ok(defaultHtml.includes('<span>Frame Small</span>'))
    assert.equal(defaultHtml.includes('Mc Flight Controller'), false)
    assert.equal(defaultHtml.includes('Ma Xor Frame Size'), false)
    assert.equal(defaultHtml.includes('C Frame Small'), false)
    assert.equal(defaultHtml.includes('model-graph-row is-focused-module'), false)

    // Root ('0') selection and insertParentPaths render distinct row highlight classes
    const rootSelectedHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraph, {
            model: initialScene,
            selected: ['0'],
            insertParentPaths: [`0-${fcFeatureIdx}`]
        })
    )
    assert.ok(rootSelectedHtml.includes('model-graph-row is-selected'))
    assert.ok(rootSelectedHtml.includes('model-graph-row is-insert-parent'))
    assert.ok(defaultHtml.includes('aria-current="true"'))
    assert.ok(defaultHtml.includes('Fc Board</span></button><span class="model-graph-count">2 bricks</span>'))

    // readOnly: true keeps Design Rules visible, disables draggable, and renders no Move/Add/Rules/Variants controls
    const readOnlyHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraph, {
            model: initialScene,
            readOnly: true,
            selected: [`0-${looseIdx}`],
            onReparentParts: noop
        })
    )
    assert.equal(readOnlyHtml.includes('model-graph-type-icon type-design'), false)
    assert.ok(readOnlyHtml.includes('model-graph-type-icon type-requires'))
    assert.ok(readOnlyHtml.includes('model-graph-type-icon type-excludes'))
    assert.equal(readOnlyHtml.includes('Show Design Rules'), false)
    assert.equal(readOnlyHtml.includes('model-graph-add-trigger'), false)
    assert.equal(readOnlyHtml.includes('model-graph-move-btn'), false)
    assert.equal(readOnlyHtml.includes('model-graph-selection-move-select'), false)
    assert.equal(readOnlyHtml.includes('draggable="true"'), false)
    assert.equal(readOnlyHtml.includes('model-graph-variants-btn'), false)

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
    const gyroIdx = ptAfterGroup.children.findIndex(c => toDocumentPartId(String(c.userData['id'] || '')) === 'fc-gyro')
    assert.ok(gyroIdx >= 0)

    const afterMoveInHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraph, {
            model: sceneAfterMoveIn,
            selected: [`0-${fcAfterIdx}-${ptAfterIdx}-${gyroIdx}`],
            onReparentParts: noop
        })
    )
    assert.equal(afterMoveInHtml.includes('model-graph-badge'), false)
    assert.equal(afterMoveInHtml.includes('model-graph-selection-move-select'), false)
    assert.ok(afterMoveInHtml.includes('Fc Board</span></button><span class="model-graph-count">3 bricks</span>'))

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
            onReparentParts: noop
        })
    )
    assert.equal(afterMoveOutHtml.includes('model-graph-badge'), false)
    assert.ok(afterMoveOutHtml.includes('Fc Board</span></button><span class="model-graph-count">2 bricks</span>'))
})

test('resolveModelGraphNodeKind classifies UVR, submodel, brick, and Three.js leaf types with distinct SVG icons', () => {
    const root = new Group()
    root.name = 'main.ldr'

    const designNode = new Group()
    designNode.name = 'ct_ultralight.ldr'
    designNode.userData['submodel'] = 'ct_ultralight.ldr'
    designNode.userData['isSubmodel'] = true

    const ruleNode = new Group()
    ruleNode.name = 'ft_cst_battery.ldr'
    ruleNode.userData['submodel'] = 'ft_cst_battery.ldr'
    ruleNode.userData['isSubmodel'] = true

    const requiresNode = new Group()
    requiresNode.name = 'ft_cst_req_cover(ft_c_frame_small -> ft_c_cover_small).ldr'
    requiresNode.userData['submodel'] = 'ft_cst_req_cover(ft_c_frame_small -> ft_c_cover_small).ldr'
    requiresNode.userData['isSubmodel'] = true

    const excludesNode = new Group()
    excludesNode.name = 'ft_cst_excl_prop(!(ft_c_frame_small & ft_c_prop_large)).ldr'
    excludesNode.userData['submodel'] = 'ft_cst_excl_prop(!(ft_c_frame_small & ft_c_prop_large)).ldr'
    excludesNode.userData['isSubmodel'] = true

    const complexRuleNode = new Group()
    complexRuleNode.name = 'ft_cst_complex_mix(ft_c_frame_small | ft_c_frame_large).ldr'
    complexRuleNode.userData['submodel'] = 'ft_cst_complex_mix(ft_c_frame_small | ft_c_frame_large).ldr'
    complexRuleNode.userData['isSubmodel'] = true

    const choiceNode = new Group()
    choiceNode.name = 'ft_propulsion.ldr'
    choiceNode.userData['submodel'] = 'ft_propulsion.ldr'
    choiceNode.userData['isSubmodel'] = true

    const choiceXorNode = new Group()
    choiceXorNode.name = 'ft_ma_xor_frame_size.ldr'
    choiceXorNode.userData['submodel'] = 'ft_ma_xor_frame_size.ldr'
    choiceXorNode.userData['isSubmodel'] = true

    const choiceOrNode = new Group()
    choiceOrNode.name = 'ft_ma_or_sensor_suite.ldr'
    choiceOrNode.userData['submodel'] = 'ft_ma_or_sensor_suite.ldr'
    choiceOrNode.userData['isSubmodel'] = true

    const choiceMandatoryNode = new Group()
    choiceMandatoryNode.name = 'ft_mc_flight_controller.ldr'
    choiceMandatoryNode.userData['submodel'] = 'ft_mc_flight_controller.ldr'
    choiceMandatoryNode.userData['isSubmodel'] = true

    const choiceOptionalNode = new Group()
    choiceOptionalNode.name = 'ft_oc_enclosure.ldr'
    choiceOptionalNode.userData['submodel'] = 'ft_oc_enclosure.ldr'
    choiceOptionalNode.userData['isSubmodel'] = true

    const groupNode = new Group()
    groupNode.name = 'pt_prop_mount.ldr'
    groupNode.userData['submodel'] = 'pt_prop_mount.ldr'
    groupNode.userData['isSubmodel'] = true

    const submodelNode = new Group()
    submodelNode.name = 'wing_assembly.ldr'
    submodelNode.userData['submodel'] = 'wing_assembly.ldr'
    submodelNode.userData['isSubmodel'] = true

    const datPart = new Group()
    datPart.name = '3001.dat'
    datPart.userData['id'] = 'brick-1'

    const lineNode = new LineSegments()
    lineNode.name = 'Outline Edges'

    const boneNode = new Bone()
    boneNode.name = 'Hinge Bone'

    const cameraNode = new PerspectiveCamera()
    cameraNode.name = 'Detail Camera'

    const objectNode = new Object3D()
    objectNode.name = 'Anchor Helper'

    root.add(
        designNode,
        ruleNode,
        requiresNode,
        excludesNode,
        complexRuleNode,
        choiceNode,
        choiceXorNode,
        choiceOrNode,
        choiceMandatoryNode,
        choiceOptionalNode,
        groupNode,
        submodelNode,
        datPart,
        lineNode,
        boneNode,
        cameraNode,
        objectNode
    )

    assert.equal(resolveModelGraphNodeKind(root, true), 'root')
    assert.equal(resolveModelGraphNodeKind(designNode, false), 'design')
    assert.equal(resolveModelGraphNodeKind(ruleNode, false), 'rule')
    assert.equal(resolveModelGraphNodeKind(requiresNode, false), 'requires')
    assert.equal(resolveModelGraphNodeKind(excludesNode, false), 'excludes')
    assert.equal(resolveModelGraphNodeKind(complexRuleNode, false), 'rule')
    assert.equal(resolveModelGraphNodeKind(choiceNode, false), 'choice')
    assert.equal(resolveModelGraphNodeKind(choiceXorNode, false), 'choice-xor')
    assert.equal(resolveModelGraphNodeKind(choiceOrNode, false), 'choice-or')
    assert.equal(resolveModelGraphNodeKind(choiceMandatoryNode, false), 'choice-mandatory')
    assert.equal(resolveModelGraphNodeKind(choiceOptionalNode, false), 'choice-optional')
    assert.equal(resolveModelGraphNodeKind(groupNode, false), 'group')
    assert.equal(resolveModelGraphNodeKind(submodelNode, false), 'submodel')
    assert.equal(resolveModelGraphNodeKind(datPart, false), 'part')
    assert.equal(resolveModelGraphNodeKind(lineNode, false), 'line')
    assert.equal(resolveModelGraphNodeKind(boneNode, false), 'bone')
    assert.equal(resolveModelGraphNodeKind(cameraNode, false), 'camera')
    assert.equal(resolveModelGraphNodeKind(objectNode, false), 'object')

    const html = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraph, {
            model: root
        })
    )
    assert.equal(html.includes('<img'), false)
    assert.equal(html.includes('model-graph-type-icon type-design'), false)
    assert.equal(html.includes('<span>Ultralight</span>'), false)
    assert.ok(html.includes('model-graph-type-icon type-rule'))
    assert.ok(html.includes('title="Rule"'))
    assert.ok(html.includes('<span>Complex Mix</span>'))
    assert.ok(html.includes('model-graph-type-icon type-requires'))
    assert.ok(html.includes('title="Requires"'))
    assert.ok(html.includes('<span>Frame Small requires Cover Small</span>'))
    assert.ok(html.includes('title="Req Cover"'))
    assert.ok(html.includes('model-graph-type-icon type-excludes'))
    assert.ok(html.includes('title="Excludes"'))
    assert.ok(html.includes('<span>Frame Small excludes Prop Large</span>'))
    assert.ok(html.includes('title="Excl Prop"'))
    assert.ok(html.includes('model-graph-type-icon type-choice-xor'))
    assert.ok(html.includes('title="Pick 1 Variant Group"'))
    assert.ok(html.includes('model-graph-type-icon type-choice-or'))
    assert.ok(html.includes('title="Pick 1+ Variant Group"'))
    assert.ok(html.includes('model-graph-type-icon type-choice-mandatory'))
    assert.ok(html.includes('title="Always Included"'))
    assert.ok(html.includes('model-graph-type-icon type-choice-optional'))
    assert.ok(html.includes('title="Optional Variant"'))
    assert.ok(html.includes('<span>Frame Size</span>'))
    assert.ok(html.includes('<span>Sensor Suite</span>'))
    assert.ok(html.includes('<span>Flight Controller</span>'))
    assert.ok(html.includes('<span>Enclosure</span>'))
    assert.ok(html.includes('model-graph-type-icon type-submodel'))
    assert.ok(html.includes('title="Submodel / Reference"'))
    assert.ok(html.includes('model-graph-type-icon type-line'))
    assert.ok(html.includes('title="Line"'))
    assert.ok(html.includes('model-graph-type-icon type-bone'))
    assert.ok(html.includes('title="Bone"'))
    assert.ok(html.includes('model-graph-type-icon type-camera'))
    assert.ok(html.includes('title="Camera"'))
    assert.ok(html.includes('model-graph-type-icon type-object'))
    assert.ok(html.includes('title="Object"'))
})

test('ModelGraph brick DnD helpers enforce container targets, multi-select, same-container, and readOnly guards + group-to-group/root reparenting', () => {
    const root = new Group()
    root.name = 'drone.ldr'

    const designNode = new Group()
    designNode.name = 'ct_sport.ldr'
    designNode.userData['submodel'] = 'ct_sport.ldr'
    designNode.userData['isSubmodel'] = true

    const ruleNode = new Group()
    ruleNode.name = 'ft_cst_clearance.ldr'
    ruleNode.userData['submodel'] = 'ft_cst_clearance.ldr'
    ruleNode.userData['isSubmodel'] = true

    const choiceNode = new Group()
    choiceNode.name = 'ft_frame.ldr'
    choiceNode.userData['submodel'] = 'ft_frame.ldr'
    choiceNode.userData['isSubmodel'] = true

    const groupA = new Group()
    groupA.name = 'pt_fc_board.ldr'
    groupA.userData['submodel'] = 'pt_fc_board.ldr'
    groupA.userData['isSubmodel'] = true

    const groupB = new Group()
    groupB.name = 'pt_battery_tray.ldr'
    groupB.userData['submodel'] = 'pt_battery_tray.ldr'
    groupB.userData['isSubmodel'] = true

    const submodelNode = new Group()
    submodelNode.name = 'custom_arm.ldr'
    submodelNode.userData['submodel'] = 'custom_arm.ldr'
    submodelNode.userData['isSubmodel'] = true

    const leafBrick = new Group()
    leafBrick.name = '3001.dat'
    leafBrick.userData['id'] = 'brick-a'

    const xorGroup = new Group()
    xorGroup.name = 'ft_ma_xor_frame_size.ldr'
    xorGroup.userData['submodel'] = 'ft_ma_xor_frame_size.ldr'
    xorGroup.userData['isSubmodel'] = true

    root.add(designNode, ruleNode, xorGroup, choiceNode, groupA, groupB, submodelNode, leafBrick)

    const rootTarget = resolveModelGraphBrickDropTarget(root, true, { canReparent: true })
    const groupATarget = resolveModelGraphBrickDropTarget(groupA, false, { canReparent: true })
    const groupBTarget = resolveModelGraphBrickDropTarget(groupB, false, { canReparent: true })
    const submodelTarget = resolveModelGraphBrickDropTarget(submodelNode, false, { canReparent: true })
    const choiceTarget = resolveModelGraphBrickDropTarget(choiceNode, false, { canReparent: true })
    const xorTarget = resolveModelGraphBrickDropTarget(xorGroup, false, { canReparent: true })
    const designTarget = resolveModelGraphBrickDropTarget(designNode, false, { canReparent: true })
    const ruleTarget = resolveModelGraphBrickDropTarget(ruleNode, false, { canReparent: true })
    const brickTarget = resolveModelGraphBrickDropTarget(leafBrick, false, { canReparent: true })
    const readOnlyGroupTarget = resolveModelGraphBrickDropTarget(groupA, false, { readOnly: true, canReparent: true })
    const disabledReparentRoot = resolveModelGraphBrickDropTarget(root, true, { canReparent: false })

    assert.deepEqual(rootTarget, { isDropContainer: true, targetSubmodelName: null, nodeKind: 'root' })
    assert.deepEqual(groupATarget, { isDropContainer: true, targetSubmodelName: 'pt_fc_board.ldr', nodeKind: 'group' })
    assert.deepEqual(submodelTarget, { isDropContainer: true, targetSubmodelName: 'custom_arm.ldr', nodeKind: 'submodel' })
    assert.deepEqual(choiceTarget, { isDropContainer: true, targetSubmodelName: 'ft_frame.ldr', nodeKind: 'choice' })
    assert.equal(xorTarget.isDropContainer, false)
    assert.equal(designTarget.isDropContainer, false)
    assert.equal(ruleTarget.isDropContainer, false)
    assert.equal(brickTarget.isDropContainer, false)
    assert.equal(readOnlyGroupTarget.isDropContainer, false)
    assert.equal(disabledReparentRoot.isDropContainer, false)

    // 1. Root brick -> Group A / Choice (accepted), Root brick -> Root (rejected same-container), Root brick -> Xor/Leaf (rejected)
    const rootDrag = { partIds: ['loose-1'], sourceContainers: new Set<string | null>([null]) }
    assert.equal(canAcceptModelGraphBrickDrop(groupATarget, rootDrag), true)
    assert.equal(canAcceptModelGraphBrickDrop(submodelTarget, rootDrag), true)
    assert.equal(canAcceptModelGraphBrickDrop(choiceTarget, rootDrag), true)
    assert.equal(canAcceptModelGraphBrickDrop(rootTarget, rootDrag), false)
    assert.equal(canAcceptModelGraphBrickDrop(xorTarget, rootDrag), false)
    assert.equal(canAcceptModelGraphBrickDrop(brickTarget, rootDrag), false)
    assert.equal(canAcceptModelGraphBrickDrop(readOnlyGroupTarget, rootDrag), false)

    // 2. Group A brick -> Group B / Submodel / Root (accepted), Group A brick -> Group A (rejected same-container)
    const groupADrag = { partIds: ['fc-gyro'], sourceContainers: new Set<string | null>(['pt_fc_board.ldr']) }
    assert.equal(canAcceptModelGraphBrickDrop(groupATarget, groupADrag), false)
    assert.equal(canAcceptModelGraphBrickDrop(groupBTarget, groupADrag), true)
    assert.equal(canAcceptModelGraphBrickDrop(submodelTarget, groupADrag), true)
    assert.equal(canAcceptModelGraphBrickDrop(rootTarget, groupADrag), true)

    // 3. Multi-select across Root + Group A -> can drop onto Group A (moves root brick) and Root (moves group A brick)
    const mixedMultiDrag = { partIds: ['loose-1', 'fc-gyro'], sourceContainers: new Set<string | null>([null, 'pt_fc_board.ldr']) }
    assert.equal(canAcceptModelGraphBrickDrop(groupATarget, mixedMultiDrag), true)
    assert.equal(canAcceptModelGraphBrickDrop(rootTarget, mixedMultiDrag), true)
    assert.equal(canAcceptModelGraphBrickDrop(groupBTarget, mixedMultiDrag), true)

    // 4. Synthetic MIME-only check (before activeDragRef fallback or empty dragState)
    assert.equal(canAcceptModelGraphBrickDrop(groupATarget, null, ['text/plain']), false)
    assert.equal(canAcceptModelGraphBrickDrop(groupATarget, null, [MODEL_GRAPH_BRICK_DRAG_MIME]), true)
    assert.equal(canAcceptModelGraphBrickDrop(readOnlyGroupTarget, null, [MODEL_GRAPH_BRICK_DRAG_MIME]), false)

    // 5. End-to-end reparent between groups + multi-select move to Root
    const baseDoc = createFpvDroneUvrDocument()
    const docWithSecondGroup: CustomLDrawDocument = {
        ...baseDoc,
        parts: [
            ...baseDoc.parts,
            {
                id: 'loose-1',
                name: '3001.dat',
                color: '4',
                position: { x: 10, y: 0, z: 20 },
                orientation: [...IDENTITY_ORIENTATION_16]
            }
        ],
        submodels: [
            ...baseDoc.submodels,
            {
                name: 'pt_battery_tray.ldr',
                parts: []
            }
        ]
    }
    const movedIntoTray = reparentPartsInDocument(docWithSecondGroup, ['loose-1', 'fc-gyro'], 'pt_battery_tray.ldr')
    const traySub = movedIntoTray.submodels.find(s => s.name === 'pt_battery_tray.ldr')
    const fcSub = movedIntoTray.submodels.find(s => s.name === 'pt_fc_board.ldr')
    assert.ok(traySub && fcSub)
    assert.equal(traySub.parts.map(p => p.id).sort().join(','), 'fc-gyro,loose-1')
    assert.equal(fcSub.parts.some(p => p.id === 'fc-gyro'), false)
    assert.equal(movedIntoTray.parts.some(p => p.id === 'loose-1'), false)

    const movedBackToRoot = reparentPartsInDocument(movedIntoTray, ['fc-gyro', 'loose-1'], null)
    const trayAfterRoot = movedBackToRoot.submodels.find(s => s.name === 'pt_battery_tray.ldr')
    assert.equal(trayAfterRoot?.parts.length, 0)
    assert.ok(movedBackToRoot.parts.some(p => p.id === 'fc-gyro'))
    assert.ok(movedBackToRoot.parts.some(p => p.id === 'loose-1'))
})

test('ModelGraph insert node UI supports features, components, and groups without bricks, filters compatible parents, and keeps empty models editable', async () => {
    const loader = createMockLDrawLoader()
    const noop = () => { /* empty */ }

    // 1. Insert option catalog exposes all 11 non-brick node kinds and strictly forbids bricks
    const optionKinds = MODEL_GRAPH_INSERT_NODE_OPTIONS.map(opt => opt.kind)
    assert.deepEqual(optionKinds, [
        'feature-mandatory',
        'feature-optional',
        'feature-choice',
        'component',
        'group-brick',
        'group-xor',
        'group-or',
        'group-feature',
        'constraint-requires',
        'constraint-excludes',
        'constraint-formula'
    ])
    for (const option of MODEL_GRAPH_INSERT_NODE_OPTIONS) {
        assert.notEqual(option.nodeKind, 'part')
        assert.equal(option.label.toLowerCase().includes('brick '), option.kind === 'group-brick')
    }

    // 2. Container host rules enforce valid UVR / Three.js hierarchy & context-sensitive options
    assert.equal(canNodeHostInsertKind('root', 'feature-mandatory'), true)
    assert.equal(canNodeHostInsertKind('root', 'feature-choice'), false)
    assert.equal(canNodeHostInsertKind('choice-xor', 'feature-choice'), true)
    assert.equal(canNodeHostInsertKind('choice-xor', 'constraint-requires'), true)
    assert.equal(canNodeHostInsertKind('choice-xor', 'constraint-excludes'), true)
    assert.equal(canNodeHostInsertKind('choice-xor', 'feature-mandatory'), false)
    assert.equal(canNodeHostInsertKind('choice-xor', 'feature-optional'), false)
    assert.equal(canNodeHostInsertKind('choice-xor', 'group-brick'), false)
    assert.equal(canNodeHostInsertKind('choice-xor', 'component'), false)
    assert.equal(canNodeHostInsertKind('choice-xor', 'group-xor'), false)
    assert.equal(canNodeHostInsertKind('choice-xor', 'constraint-formula'), false)
    assert.equal(canNodeHostInsertKind('choice-or', 'feature-choice'), true)
    assert.equal(canNodeHostInsertKind('choice-or', 'constraint-excludes'), true)
    assert.equal(canNodeHostInsertKind('choice-or', 'feature-mandatory'), false)
    assert.equal(canNodeHostInsertKind('choice-or', 'group-brick'), false)
    assert.equal(canNodeHostInsertKind('choice-or', 'component'), false)
    assert.equal(canNodeHostInsertKind('choice-or', 'constraint-formula'), false)
    assert.equal(canNodeHostInsertKind('choice', 'feature-choice'), false)
    assert.equal(canNodeHostInsertKind('choice-mandatory', 'feature-choice'), false)
    assert.equal(canNodeHostInsertKind('choice-mandatory', 'group-brick'), true)
    assert.equal(canNodeHostInsertKind('choice-optional', 'feature-choice'), false)
    assert.equal(canNodeHostInsertKind('group', 'group-brick'), true)
    assert.equal(canNodeHostInsertKind('group', 'component'), true)
    assert.equal(canNodeHostInsertKind('group', 'feature-mandatory'), false)
    assert.equal(canNodeHostInsertKind('group', 'feature-choice'), false)
    assert.equal(canNodeHostInsertKind('submodel', 'component'), true)
    assert.equal(canNodeHostInsertKind('submodel', 'group-brick'), true)
    assert.equal(canNodeHostInsertKind('submodel', 'feature-choice'), false)
    assert.equal(canNodeHostInsertKind('submodel', 'group-xor'), false)
    assert.equal(canNodeHostInsertKind('root', 'constraint-requires'), true)
    assert.equal(canNodeHostInsertKind('choice', 'constraint-requires'), true)
    assert.equal(canNodeHostInsertKind('choice-xor', 'constraint-requires'), true)
    assert.equal(canNodeHostInsertKind('choice-mandatory', 'constraint-requires'), true)
    assert.equal(canNodeHostInsertKind('choice-optional', 'constraint-excludes'), true)
    assert.equal(canNodeHostInsertKind('group', 'constraint-requires'), false)
    assert.equal(canNodeHostInsertKind('submodel', 'constraint-excludes'), false)
    assert.equal(canNodeHostInsertKind('design', 'constraint-requires'), false)
    assert.equal(canNodeHostInsertKind('rule', 'constraint-requires'), false)
    assert.equal(canNodeHostInsertKind('requires', 'constraint-requires'), false)
    assert.equal(canNodeHostInsertKind('excludes', 'constraint-excludes'), false)
    assert.equal(canNodeHostInsertKind('root', 'constraint-formula'), true)
    assert.equal(canNodeHostInsertKind('choice', 'constraint-formula'), false)
    assert.equal(canNodeHostInsertKind('choice-mandatory', 'constraint-formula'), false)
    assert.equal(canNodeHostInsertKind('group', 'constraint-formula'), false)
    assert.equal(canNodeHostInsertKind('submodel', 'constraint-formula'), false)
    assert.equal(canNodeHostAnyInsert('design'), false)
    assert.equal(canNodeHostAnyInsert('rule'), false)
    assert.equal(canNodeHostAnyInsert('requires'), false)
    assert.equal(canNodeHostAnyInsert('excludes'), false)
    assert.equal(canNodeHostAnyInsert('part'), false)
    assert.equal(canNodeHostAnyInsert('camera'), false)

    // 3. Compatible parent filtering excludes ct_*, ft_cst_*, and leafs, and scopes pt_*/components
    const root = new Group()
    root.name = 'main.ldr'

    const designNode = new Group()
    designNode.name = 'ct_sport.ldr'
    designNode.userData['submodel'] = 'ct_sport.ldr'
    designNode.userData['isSubmodel'] = true

    const ruleNode = new Group()
    ruleNode.name = 'ft_cst_clearance.ldr'
    ruleNode.userData['submodel'] = 'ft_cst_clearance.ldr'
    ruleNode.userData['isSubmodel'] = true

    const featNode = new Group()
    featNode.name = 'ft_mc_frame.ldr'
    featNode.userData['submodel'] = 'ft_mc_frame.ldr'
    featNode.userData['isSubmodel'] = true

    const partGroupNode = new Group()
    partGroupNode.name = 'pt_tray.ldr'
    partGroupNode.userData['submodel'] = 'pt_tray.ldr'
    partGroupNode.userData['isSubmodel'] = true

    const compNode = new Group()
    compNode.name = 'arm_assembly.ldr'
    compNode.userData['submodel'] = 'arm_assembly.ldr'
    compNode.userData['isSubmodel'] = true

    const datLeaf = new Group()
    datLeaf.name = '3001.dat'
    datLeaf.userData['id'] = 'leaf-1'

    featNode.add(partGroupNode)
    root.add(designNode, ruleNode, featNode, compNode, datLeaf)

    const featureParents = getCompatibleInsertParents(root, 'feature-optional').map(p => p.submodelName)
    assert.deepEqual(featureParents, [null, 'ft_mc_frame.ldr'])

    const componentParents = getCompatibleInsertParents(root, 'component').map(p => p.submodelName)
    assert.deepEqual(componentParents, [null, 'ft_mc_frame.ldr', 'pt_tray.ldr', 'arm_assembly.ldr'])

    const requiresParents = getCompatibleInsertParents(root, 'constraint-requires').map(p => p.submodelName)
    assert.deepEqual(requiresParents, [null, 'ft_mc_frame.ldr'])

    const formulaParents = getCompatibleInsertParents(root, 'constraint-formula').map(p => p.submodelName)
    assert.deepEqual(formulaParents, [null])

    assert.deepEqual(getCompatibleInsertParents(root, 'feature-choice').map(p => p.submodelName), [])
    const xorGroupNode = new Group()
    xorGroupNode.name = 'ft_ma_xor_size.ldr'
    xorGroupNode.userData['submodel'] = 'ft_ma_xor_size.ldr'
    xorGroupNode.userData['isSubmodel'] = true
    root.add(xorGroupNode)
    assert.deepEqual(
        getCompatibleInsertParents(root, 'feature-choice').map(p => p.submodelName),
        ['ft_ma_xor_size.ldr']
    )
    root.remove(xorGroupNode)

    // 4. Empty model with onInsertNode renders empty hint and root row "+" button (no top-bar Add Node trigger or inline composer)
    const emptyRoot = new Group()
    emptyRoot.name = 'empty.ldr'
    const emptyEditableHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraph, {
            model: emptyRoot,
            onInsertNode: noop
        })
    )
    assert.equal(emptyEditableHtml.includes('model-graph-add-trigger'), false)
    assert.equal(emptyEditableHtml.includes('Show Design Rules'), false)
    assert.equal(emptyEditableHtml.includes('model-graph-selection-move-select'), false)
    assert.equal(emptyEditableHtml.includes('model-graph-empty-hint'), false)
    assert.ok(emptyEditableHtml.includes('model-graph-row-add-btn'))
    assert.ok(emptyEditableHtml.includes('Add child node under empty.ldr') || emptyEditableHtml.includes('Add child node under Empty'))
    assert.equal(emptyEditableHtml.includes('model-graph-insert-composer'), false)
    assert.equal(emptyEditableHtml.includes('role="dialog"'), false)

    // 5. readOnly suppresses all insert triggers even when onInsertNode is passed
    const emptyReadOnlyHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraph, {
            model: emptyRoot,
            readOnly: true,
            onInsertNode: noop
        })
    )
    assert.equal(emptyReadOnlyHtml.includes('model-graph-add-trigger'), false)
    assert.equal(emptyReadOnlyHtml.includes('model-graph-row-add-btn'), false)
    assert.equal(emptyReadOnlyHtml.includes('model-graph-empty-hint'), false)

    // 6. Editable FPV drone scene keeps count span adjacent to node button, places row "+" button after count, shows Design Rules without "+", and keeps tree free of embedded composer
    const baseDoc = createFpvDroneUvrDocument()
    const insertedDocRes = insertUvrHierarchyNode(baseDoc, {
        kind: 'component',
        name: 'Payload Mount',
        parentSubmodelName: 'ft_mc_flight_controller.ldr'
    }, () => 'comp-payload')
    const scene = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(insertedDocRes.document))
    const editableSceneHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraph, {
            model: scene,
            onInsertNode: noop
        })
    )
    assert.ok(editableSceneHtml.includes('Fc Board</span></button><span class="model-graph-count">2 bricks</span><button type="button" class="model-graph-row-add-btn"'))
    assert.ok(editableSceneHtml.includes('<span>Payload Mount</span>'))
    assert.equal(editableSceneHtml.includes('<span>Ultralight</span>'), false)
    assert.ok(editableSceneHtml.includes('<span>Frame Large requires Prop Large</span>'))
    assert.ok(editableSceneHtml.includes('title="Lift Rule"'))
    assert.ok(editableSceneHtml.includes('<span>Frame Small excludes Prop Large</span>'))
    assert.ok(editableSceneHtml.includes('title="Small Clearance"'))
    assert.ok(editableSceneHtml.includes('title="Submodel / Reference"'))
    assert.equal(editableSceneHtml.includes('Add child node under Frame Large requires Prop Large'), false)
    assert.equal(editableSceneHtml.includes('Add child node under Frame Small excludes Prop Large'), false)
    assert.equal(editableSceneHtml.includes('model-graph-insert-composer'), false)
    assert.equal(editableSceneHtml.includes('role="dialog"'), false)

    // 7. Insert modal popup renders accessible Modal dialog with context-sensitive options, icons, compatible parents, Presence selector, and zero brick types
    const xorDialogHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraphInsertDialog, {
            open: true,
            portal: false,
            insertKind: 'group-xor',
            insertName: 'Frame Size',
            insertParent: 'ft_mc_frame.ldr',
            insertPresence: 'optional',
            compatibleParents: getCompatibleInsertParents(root, 'group-xor'),
            error: 'Duplicate node name.',
            onSelectKind: noop,
            onChangeName: noop,
            onChangeParent: noop,
            onChangePresence: noop,
            onSubmit: noop,
            onClose: noop
        })
    )
    assert.ok(xorDialogHtml.includes('role="dialog"'))
    assert.ok(xorDialogHtml.includes('aria-modal="true"'))
    assert.ok(xorDialogHtml.includes('app-modal app-modal--dialog app-modal--md model-graph-insert-modal app-modal--form app-modal--tone-primary'))
    assert.ok(xorDialogHtml.includes('<h2 id="app-modal-title-'))
    assert.ok(xorDialogHtml.includes('>Add Node</h2>'))
    assert.ok(xorDialogHtml.includes('role="radiogroup"'))
    assert.ok(xorDialogHtml.includes('Features'))
    assert.ok(xorDialogHtml.includes('Component'))
    assert.ok(xorDialogHtml.includes('Groups'))
    assert.ok(xorDialogHtml.includes('Rules'))
    for (const option of MODEL_GRAPH_INSERT_NODE_OPTIONS) {
        const expectedVisible = option.kind !== 'feature-choice' && option.kind !== 'constraint-formula'
        assert.equal(xorDialogHtml.includes(`<span>${option.label}</span>`), expectedVisible, `Unexpected visibility for option label ${option.label}`)
        if (expectedVisible) {
            assert.ok(xorDialogHtml.includes(`model-graph-type-icon type-${option.nodeKind}`), `Missing option icon class for ${option.kind}`)
        }
    }
    assert.equal(xorDialogHtml.includes('type-rule'), false)
    assert.equal(xorDialogHtml.includes('type-part'), false)
    assert.equal(xorDialogHtml.includes('3001.dat'), false)
    assert.ok(xorDialogHtml.includes('aria-label="Node name"'))
    assert.ok(xorDialogHtml.includes('aria-label="Parent node"'))
    assert.ok(xorDialogHtml.includes('value="ft_mc_frame.ldr"'))
    assert.equal(xorDialogHtml.includes('ct_sport.ldr'), false)
    assert.equal(xorDialogHtml.includes('ft_cst_clearance.ldr'), false)
    assert.ok(xorDialogHtml.includes('aria-label="Group presence"'))
    assert.ok(xorDialogHtml.includes('Always included'))
    assert.ok(xorDialogHtml.includes('Optional'))
    assert.ok(xorDialogHtml.includes('app-modal-error'))
    assert.ok(xorDialogHtml.includes('role="alert"'))
    assert.ok(xorDialogHtml.includes('Duplicate node name.'))
    assert.ok(xorDialogHtml.includes('Insert Node'))
    assert.ok(xorDialogHtml.includes('Cancel'))

    const featureDialogHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraphInsertDialog, {
            open: true,
            portal: false,
            parentNodeKind: 'root',
            insertKind: 'feature-mandatory',
            insertName: '',
            insertParent: null,
            insertPresence: 'mandatory',
            compatibleParents: getCompatibleInsertParents(root, 'feature-mandatory'),
            onSelectKind: noop,
            onChangeName: noop,
            onChangeParent: noop,
            onChangePresence: noop,
            onSubmit: noop,
            onClose: noop
        })
    )
    assert.equal(featureDialogHtml.includes('aria-label="Group presence"'), false)
    assert.equal(featureDialogHtml.includes('<span>Choice Option</span>'), false)
    assert.ok(featureDialogHtml.includes('<span>Required Feature</span>'))
    assert.ok(featureDialogHtml.includes('<span>Custom Formula</span>'))
    assert.match(featureDialogHtml, /<button type="submit"[^>]*disabled=""[^>]*>/)

    const xorContextDialogHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraphInsertDialog, {
            open: true,
            portal: false,
            parentNodeKind: 'choice-xor',
            insertKind: 'feature-choice',
            insertName: '',
            insertParent: 'ft_ma_xor_size.ldr',
            insertPresence: 'mandatory',
            compatibleParents: [
                { submodelName: 'ft_ma_xor_size.ldr', label: 'Size', nodeKind: 'choice-xor', depth: 1, path: '0-0' }
            ],
            onSelectKind: noop,
            onChangeName: noop,
            onChangeParent: noop,
            onChangePresence: noop,
            onSubmit: noop,
            onClose: noop
        })
    )
    assert.ok(xorContextDialogHtml.includes('<span class="model-graph-insert-group-label">Features</span>'))
    assert.ok(xorContextDialogHtml.includes('<span class="model-graph-insert-group-label">Rules</span>'))
    assert.ok(xorContextDialogHtml.includes('<span>Choice Option</span>'))
    assert.ok(xorContextDialogHtml.includes('<span>Requires Rule</span>'))
    assert.ok(xorContextDialogHtml.includes('<span>Excludes Rule</span>'))
    assert.equal(xorContextDialogHtml.includes('<span class="model-graph-insert-group-label">Component</span>'), false)
    assert.equal(xorContextDialogHtml.includes('<span class="model-graph-insert-group-label">Groups</span>'), false)
    assert.equal(xorContextDialogHtml.includes('<span>Required Feature</span>'), false)
    assert.equal(xorContextDialogHtml.includes('<span>Custom Formula</span>'), false)

    const brickGroupContextDialogHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraphInsertDialog, {
            open: true,
            portal: false,
            parentNodeKind: 'group',
            insertKind: 'group-brick',
            insertName: '',
            insertParent: 'pt_tray.ldr',
            insertPresence: 'mandatory',
            compatibleParents: getCompatibleInsertParents(root, 'group-brick'),
            onSelectKind: noop,
            onChangeName: noop,
            onChangeParent: noop,
            onChangePresence: noop,
            onSubmit: noop,
            onClose: noop
        })
    )
    assert.ok(brickGroupContextDialogHtml.includes('<span class="model-graph-insert-group-label">Component</span>'))
    assert.ok(brickGroupContextDialogHtml.includes('<span class="model-graph-insert-group-label">Groups</span>'))
    assert.ok(brickGroupContextDialogHtml.includes('<span>Component</span>'))
    assert.ok(brickGroupContextDialogHtml.includes('<span>Brick Group</span>'))
    assert.equal(brickGroupContextDialogHtml.includes('<span class="model-graph-insert-group-label">Features</span>'), false)
    assert.equal(brickGroupContextDialogHtml.includes('<span class="model-graph-insert-group-label">Rules</span>'), false)
    assert.equal(brickGroupContextDialogHtml.includes('<span>Pick 1 Group</span>'), false)
})

test('ModelGraph renders inline radio/checkbox variant selectors for XOR, OR, and optional features without breaking part counts or readOnly display mode', async () => {
    const loader = createMockLDrawLoader()
    const baseExtended = createExtendedDroneDoc()
    const docWithMultiOr: CustomLDrawDocument = {
        ...baseExtended,
        submodels: baseExtended.submodels.map(sub => sub.name === 'ft_oa_or_sensors.ldr'
            ? {
                ...sub,
                parts: [
                    ...sub.parts,
                    {
                        id: 'f-lidar',
                        name: 'ft_oc_lidar_module.ldr',
                        submodel: 'ft_oc_lidar_module.ldr',
                        color: '16',
                        position: { x: 0, y: 0, z: 0 },
                        orientation: [...IDENTITY_ORIENTATION_16]
                    }
                ]
            }
            : sub
        ).concat([{ name: 'ft_oc_lidar_module.ldr', parts: [] }])
    }

    const uvr = parseUvrModel(docWithMultiOr)
    const scene = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(docWithMultiOr))
    const noop = (): void => undefined

    let selectedIds = ['ft_c_frame_small', 'ft_c_cover_small', 'ft_c_batt_small', 'ft_c_prop_small', 'ft_oc_gps_module', 'ft_oc_lidar_module']
    selectedIds = toggleUvrFeatureSelection(uvr, selectedIds, 'ft_oc_led_kit')
    const activeIds = [
        'ft_mc_flight_controller',
        'ft_ma_xor_frame_size',
        'ft_c_frame_small',
        'ft_ma_xor_cover_size',
        'ft_c_cover_small',
        'ft_ma_xor_battery_size',
        'ft_c_batt_small',
        'ft_ma_xor_propeller_type',
        'ft_c_prop_small',
        'ft_oa_or_sensors',
        'ft_oc_gps_module',
        'ft_oc_lidar_module',
        'ft_oc_led_kit'
    ]

    const variantPartsHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraph, {
            model: scene,
            readOnly: true,
            uvrVariantSelectionEnabled: true,
            selectedFeatureIds: selectedIds,
            activeFeatureIds: activeIds,
            onToggleFeatureSelection: noop
        })
    )

    // Preserves brick count adjacency contract
    assert.ok(variantPartsHtml.includes('Fc Board</span></button><span class="model-graph-count">2 bricks</span>'))

    // XOR single-choice renders radio controls with one checked per group
    assert.ok(variantPartsHtml.includes('role="radio" aria-checked="true" aria-label="Choose Frame Small"'))
    assert.ok(variantPartsHtml.includes('role="radio" aria-checked="false" aria-label="Choose Frame Large"'))

    // OR multiple-choice and optional standalone render checkboxes with multiple checked options
    assert.ok(variantPartsHtml.includes('role="checkbox" aria-checked="true" aria-label="Hide Sensors"'))
    assert.ok(variantPartsHtml.includes('role="checkbox" aria-checked="true" aria-label="Hide Gps Module"'))
    assert.ok(variantPartsHtml.includes('role="checkbox" aria-checked="true" aria-label="Hide Lidar Module"'))
    assert.ok(variantPartsHtml.includes('role="checkbox" aria-checked="true" aria-label="Hide Led Kit"'))

    // Mandatory standalone and abstract XOR parent do not get radio/checkbox selectors
    assert.equal(variantPartsHtml.includes('aria-label="Choose Flight Controller"'), false)
    assert.equal(variantPartsHtml.includes('aria-label="Show Flight Controller"'), false)
    assert.equal(variantPartsHtml.includes('aria-label="Hide Flight Controller"'), false)
    assert.equal(variantPartsHtml.includes('aria-label="Choose Frame Size"'), false)
    assert.equal(variantPartsHtml.includes('aria-label="Show Frame Size"'), false)

    // Inactive variants get is-variant-inactive row class; display-mode switcher and removed top-bar actions stay absent
    assert.ok(variantPartsHtml.includes('is-variant-inactive'))
    assert.equal(variantPartsHtml.includes('model-graph-variant-mode-select'), false)
    assert.equal(variantPartsHtml.includes('Design Only'), false)
    assert.equal(variantPartsHtml.includes('Ghost Kit'), false)
    assert.equal(variantPartsHtml.includes('Full Kit'), false)
    assert.equal(variantPartsHtml.includes('Show Design Rules'), false)
    assert.equal(variantPartsHtml.includes('model-graph-add-trigger'), false)
    assert.equal(variantPartsHtml.includes('model-graph-selection-move-select'), false)

    // Turning off one OR option updates aria-checked cleanly while preserving the sibling
    const afterDeselectGps = toggleUvrFeatureSelection(uvr, selectedIds, 'ft_oc_gps_module')
    const afterDeselectHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraph, {
            model: scene,
            uvrVariantSelectionEnabled: true,
            selectedFeatureIds: afterDeselectGps,
            activeFeatureIds: activeIds.filter(id => id !== 'ft_oc_gps_module'),
            onToggleFeatureSelection: noop
        })
    )
    assert.ok(afterDeselectHtml.includes('role="checkbox" aria-checked="false" aria-label="Show Gps Module"'))
    assert.ok(afterDeselectHtml.includes('role="checkbox" aria-checked="true" aria-label="Hide Lidar Module"'))

    // Without variant selection props, no variant selector controls are rendered
    const plainHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraph, {
            model: scene
        })
    )
    assert.equal(plainHtml.includes('model-graph-variant-selector'), false)
    assert.equal(plainHtml.includes('model-graph-variant-mode-select'), false)
})

test('ModelGraph collapses leaf group nodes above bricks by default while keeping top-level bricks and parent groups visible', async () => {
    const loader = createMockLDrawLoader()
    const baseDoc = createFpvDroneUvrDocument()
    const docWithLooseRootBrick: CustomLDrawDocument = {
        ...baseDoc,
        parts: [
            ...baseDoc.parts,
            {
                id: 'loose-top-brick',
                name: '3001.dat',
                color: '4',
                position: { x: 20, y: 0, z: 20 },
                orientation: [...IDENTITY_ORIENTATION_16]
            }
        ]
    }
    const uvrScene = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(docWithLooseRootBrick))

    // 1. Pure helper classification: root, non-leaf parent groups, empty groups, leaf groups, and bricks
    assert.equal(isLeafModelGraphGroupNode(uvrScene, true), false)
    const fcFeature = uvrScene.children.find(c => c.userData['submodel'] === 'ft_mc_flight_controller.ldr') as Group
    assert.ok(fcFeature)
    assert.equal(isLeafModelGraphGroupNode(fcFeature, false), false)
    const ptFcBoard = fcFeature.children.find(c => c.userData['submodel'] === 'pt_fc_board.ldr') as Group
    assert.ok(ptFcBoard)
    assert.equal(isLeafModelGraphGroupNode(ptFcBoard, false), true)
    const designNode = uvrScene.children.find(c => c.userData['submodel']?.toString().startsWith('ct_')) as Group
    assert.ok(designNode)
    assert.equal(isLeafModelGraphGroupNode(designNode, false), false)
    const topBrick = uvrScene.children.find(c => c.userData['id'] === 'loose-top-brick') as Group
    assert.ok(topBrick)
    assert.equal(isLeafModelGraphGroupNode(topBrick, false), false)

    // 2. Initial UVR ModelGraph render collapses leaf groups (e.g. Fc Board, Arm Sm) while keeping top-level brick & parent groups visible
    const initialHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraph, {
            model: uvrScene
        })
    )
    assert.ok(initialHtml.includes('aria-expanded="true" aria-label="Collapse Flight Controller"'))
    assert.ok(initialHtml.includes('aria-expanded="true" aria-label="Collapse Frame Small"'))
    assert.ok(initialHtml.includes('aria-expanded="false" aria-label="Expand Fc Board"'))
    assert.ok(initialHtml.includes('aria-expanded="false" aria-label="Expand Arm Sm"'))
    assert.ok(initialHtml.includes('aria-expanded="false" aria-label="Expand M2 Screw"'))
    // Top-level brick stays visible
    assert.ok(initialHtml.includes('<span>2×4 Brick</span>'))
    // Bricks inside collapsed leaf groups are initially hidden
    assert.equal(initialHtml.includes('<span>2×2 Plate</span>'), false)
    assert.equal(initialHtml.includes('<span>1×1 Flat Tile</span>'), false)
    assert.equal(initialHtml.includes('<span>4×4 Plate</span>'), false)
    assert.equal(initialHtml.includes('<span>1×1 Round Plate</span>'), false)

    // 3. Selecting a brick inside a leaf group auto-expands only that group's path
    const fcIdx = uvrScene.children.indexOf(fcFeature)
    const ptIdx = fcFeature.children.indexOf(ptFcBoard)
    const gyroIdx = ptFcBoard.children.findIndex(c => toDocumentPartId(String(c.userData['id'] || '')) === 'fc-gyro')
    assert.ok(fcIdx >= 0 && ptIdx >= 0 && gyroIdx >= 0)
    const selectedInsideHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraph, {
            model: uvrScene,
            selected: [`0-${fcIdx}-${ptIdx}-${gyroIdx}`]
        })
    )
    assert.ok(selectedInsideHtml.includes('aria-expanded="true" aria-label="Collapse Fc Board"'))
    assert.ok(selectedInsideHtml.includes('<span>1×1 Flat Tile</span>'))
    assert.ok(selectedInsideHtml.includes('aria-expanded="false" aria-label="Expand Arm Sm"'))

    // 4. Non-UVR nested submodels + flat root-only bricks
    const plainDoc: CustomLDrawDocument = {
        version: 2,
        parts: [
            {
                id: 'asm-ref',
                name: 'assembly.ldr',
                submodel: 'assembly.ldr',
                color: '16',
                position: { x: 0, y: 0, z: 0 },
                orientation: [...IDENTITY_ORIENTATION_16]
            },
            {
                id: 'root-brick-only',
                name: '3002.dat',
                color: '4',
                position: { x: 0, y: 0, z: 0 },
                orientation: [...IDENTITY_ORIENTATION_16]
            }
        ],
        submodels: [
            {
                name: 'assembly.ldr',
                parts: [
                    {
                        id: 'leaf-sub-ref',
                        name: 'sub_leaf.ldr',
                        submodel: 'sub_leaf.ldr',
                        color: '16',
                        position: { x: 0, y: 0, z: 0 },
                        orientation: [...IDENTITY_ORIENTATION_16]
                    }
                ]
            },
            {
                name: 'sub_leaf.ldr',
                parts: [
                    {
                        id: 'nested-leaf-brick',
                        name: '3001.dat',
                        color: '14',
                        position: { x: 0, y: 0, z: 0 },
                        orientation: [...IDENTITY_ORIENTATION_16]
                    }
                ]
            }
        ]
    }
    const plainScene = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(plainDoc))
    const plainNestedHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraph, {
            model: plainScene
        })
    )
    assert.ok(plainNestedHtml.includes('aria-expanded="true" aria-label="Collapse Assembly"'))
    assert.ok(plainNestedHtml.includes('aria-expanded="false" aria-label="Expand Sub Leaf"'))
    assert.ok(plainNestedHtml.includes('<span>2×3 Brick</span>'))
    assert.equal(plainNestedHtml.includes('<span>2×4 Brick</span>'), false)

    const flatRootOnly = new Group()
    flatRootOnly.name = 'flat.ldr'
    const flatBrick = new Group()
    flatBrick.name = '3001.dat'
    flatBrick.userData['id'] = 'flat-1'
    flatRootOnly.add(flatBrick)
    assert.equal(isLeafModelGraphGroupNode(flatRootOnly, true), false)
    const flatHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraph, {
            model: flatRootOnly
        })
    )
    assert.ok(flatHtml.includes('<span>2×4 Brick</span>'))
})

interface MockDomEvent {
    type: string
    key?: string
    target?: unknown
    currentTarget?: unknown
    bubbles?: boolean
    cancelable?: boolean
    preventDefault?: () => void
    stopPropagation?: () => void
}

type MockDomListener = (event: MockDomEvent) => void

class LocalMockNode {
    nodeType: number
    ownerDocument: LocalMockDocument
    parentNode: LocalMockNode | null = null
    childNodes: LocalMockNode[] = []
    nodeValue: string | null = null
    listeners = new Map<string, Set<MockDomListener>>()

    constructor(nodeType: number, ownerDocument: LocalMockDocument) {
        this.nodeType = nodeType
        this.ownerDocument = ownerDocument
    }

    get parentElement(): LocalMockElement | null {
        return this.parentNode && this.parentNode.nodeType === 1
            ? (this.parentNode as LocalMockElement)
            : null
    }

    get firstChild(): LocalMockNode | null {
        return this.childNodes[0] ?? null
    }

    get lastChild(): LocalMockNode | null {
        return this.childNodes[this.childNodes.length - 1] ?? null
    }

    get nextSibling(): LocalMockNode | null {
        if (!this.parentNode) {
            return null
        }
        const idx = this.parentNode.childNodes.indexOf(this)
        return idx >= 0 && idx + 1 < this.parentNode.childNodes.length
            ? this.parentNode.childNodes[idx + 1]
            : null
    }

    get previousSibling(): LocalMockNode | null {
        if (!this.parentNode) {
            return null
        }
        const idx = this.parentNode.childNodes.indexOf(this)
        return idx > 0 ? this.parentNode.childNodes[idx - 1] : null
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

    appendChild<T extends LocalMockNode>(node: T): T {
        if (node.parentNode) {
            node.parentNode.removeChild(node)
        }
        node.parentNode = this
        this.childNodes.push(node)
        return node
    }

    insertBefore<T extends LocalMockNode>(node: T, referenceNode: LocalMockNode | null): T {
        if (!referenceNode) {
            return this.appendChild(node)
        }
        if (node.parentNode) {
            node.parentNode.removeChild(node)
        }
        const idx = this.childNodes.indexOf(referenceNode)
        node.parentNode = this
        if (idx >= 0) {
            this.childNodes.splice(idx, 0, node)
        } else {
            this.childNodes.push(node)
        }
        return node
    }

    removeChild<T extends LocalMockNode>(node: T): T {
        const idx = this.childNodes.indexOf(node)
        if (idx >= 0) {
            this.childNodes.splice(idx, 1)
            node.parentNode = null
        }
        return node
    }

    contains(other: LocalMockNode | null): boolean {
        let cur: LocalMockNode | null = other
        while (cur) {
            if (cur === this) {
                return true
            }
            cur = cur.parentNode
        }
        return false
    }

    addEventListener(type: string, listener: MockDomListener): void {
        let set = this.listeners.get(type)
        if (!set) {
            set = new Set()
            this.listeners.set(type, set)
        }
        set.add(listener)
    }

    removeEventListener(type: string, listener: MockDomListener): void {
        this.listeners.get(type)?.delete(listener)
    }

    dispatchEvent(event: MockDomEvent): boolean {
        if (!('target' in event)) {
            event.target = this
        }
        const bubbles = event.bubbles !== false
        let cur: LocalMockNode | null = this
        while (cur) {
            event.currentTarget = cur
            const listeners = cur.listeners.get(event.type)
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
        if (bubbles) {
            event.currentTarget = this.ownerDocument
            const docListeners = this.ownerDocument.listeners.get(event.type)
            if (docListeners) {
                for (const fn of Array.from(docListeners)) {
                    fn(event)
                }
            }
        }
        return true
    }
}

class LocalMockElement extends LocalMockNode {
    tagName: string
    nodeName: string
    namespaceURI: string
    attributes = new Map<string, string>()
    dataset: Record<string, string> = {}
    style: Record<string, string | number | undefined> = {}
    offsetParent: LocalMockElement | null = null
    hidden = false
    scrollIntoViewCalls: unknown[] = []
    private _disabled = false
    private _value = ''
    selected = false
    defaultSelected = false
    multiple = false
    selectionStart = 0
    selectionEnd = 0

    constructor(tagName: string, ownerDocument: LocalMockDocument, namespaceURI = 'http://www.w3.org/1999/xhtml') {
        super(1, ownerDocument)
        this.namespaceURI = namespaceURI
        this.tagName = namespaceURI === 'http://www.w3.org/1999/xhtml' ? tagName.toUpperCase() : tagName
        this.nodeName = this.tagName
    }

    get children(): LocalMockElement[] {
        return this.childNodes.filter((n): n is LocalMockElement => n.nodeType === 1)
    }

    get options(): LocalMockElement[] {
        return this.querySelectorAll('option')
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

    get disabled(): boolean {
        return this._disabled
    }

    set disabled(value: boolean) {
        this._disabled = Boolean(value)
        if (this._disabled) {
            this.attributes.set('disabled', '')
        } else {
            this.attributes.delete('disabled')
        }
    }

    get value(): string {
        if (this.tagName === 'SELECT') {
            if (this._value) {
                return this._value
            }
            const selectedOpt = this.querySelectorAll('option').find(opt => opt.selected)
            return selectedOpt?.value ?? this.querySelectorAll('option')[0]?.value ?? ''
        }
        return this._value || this.attributes.get('value') || ''
    }

    set value(next: string) {
        this._value = String(next)
        this.attributes.set('value', this._value)
        if (this.tagName === 'SELECT') {
            for (const opt of this.querySelectorAll('option')) {
                opt.selected = opt.value === this._value
            }
        }
    }

    get type(): string {
        return this.attributes.get('type') || ''
    }

    set type(value: string) {
        this.attributes.set('type', String(value))
    }

    focus(): void {
        this.ownerDocument.activeElement = this
    }

    scrollIntoView(options?: unknown): void {
        this.scrollIntoViewCalls.push(options)
    }

    getClientRects(): unknown[] {
        return [{}]
    }

    setAttribute(name: string, value: string): void {
        if (name === 'disabled') {
            this._disabled = true
        }
        this.attributes.set(name, String(value))
    }

    setAttributeNS(_namespace: string | null, name: string, value: string): void {
        this.setAttribute(name, value)
    }

    getAttribute(name: string): string | null {
        return this.attributes.has(name) ? this.attributes.get(name)! : null
    }

    hasAttribute(name: string): boolean {
        return this.attributes.has(name)
    }

    removeAttribute(name: string): void {
        if (name === 'disabled') {
            this._disabled = false
        }
        this.attributes.delete(name)
    }

    removeAttributeNS(_namespace: string | null, name: string): void {
        this.removeAttribute(name)
    }

    querySelectorAll(tagSelector: string): LocalMockElement[] {
        const expected = tagSelector.toUpperCase()
        const out: LocalMockElement[] = []
        const walk = (el: LocalMockElement) => {
            for (const child of el.children) {
                if (child.tagName === expected) {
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

    attachEvent(): void {}

    detachEvent(): void {}
}

class LocalMockDocument {
    nodeType = 9
    documentElement: LocalMockElement
    body: LocalMockElement
    activeElement: LocalMockElement | null = null
    listeners = new Map<string, Set<MockDomListener>>()

    constructor() {
        this.documentElement = new LocalMockElement('html', this)
        this.body = new LocalMockElement('body', this)
        this.documentElement.appendChild(this.body)
        this.activeElement = this.body
    }

    createElement(tag: string): LocalMockElement {
        return new LocalMockElement(tag, this)
    }

    createElementNS(namespaceURI: string, tag: string): LocalMockElement {
        return new LocalMockElement(tag, this, namespaceURI)
    }

    createTextNode(text: string): LocalMockNode {
        const node = new LocalMockNode(3, this)
        node.nodeValue = text
        return node
    }

    contains(other: LocalMockNode | null): boolean {
        return this.documentElement.contains(other)
    }

    addEventListener(type: string, listener: MockDomListener): void {
        let set = this.listeners.get(type)
        if (!set) {
            set = new Set()
            this.listeners.set(type, set)
        }
        set.add(listener)
    }

    removeEventListener(type: string, listener: MockDomListener): void {
        this.listeners.get(type)?.delete(listener)
    }

    dispatchEvent(event: MockDomEvent): boolean {
        const listeners = this.listeners.get(event.type)
        if (listeners) {
            for (const fn of Array.from(listeners)) {
                fn(event)
            }
        }
        return true
    }
}

async function withLocalMockDom(
    fn: (ctx: {
        doc: LocalMockDocument
        root: LocalMockElement
        findButtonByAriaLabel: (ariaLabel: string) => LocalMockElement | undefined
        findButtonByText: (text: string) => LocalMockElement | undefined
    }) => Promise<void> | void
): Promise<void> {
    const g = globalThis as unknown as { document?: unknown; window?: unknown; Node?: unknown; HTMLElement?: unknown }
    const prevDocument = g.document
    const prevWindow = g.window
    const prevNode = g.Node
    const prevHTMLElement = g.HTMLElement
    const doc = new LocalMockDocument()
    const root = doc.createElement('div')
    doc.body.appendChild(root)

    g.document = doc
    g.Node = LocalMockNode
    g.HTMLElement = LocalMockElement
    g.window = {
        document: doc,
        innerWidth: 1024,
        innerHeight: 768,
        HTMLIFrameElement: class MockHTMLIFrameElement {},
        getSelection: (): null => null,
        addEventListener: () => {},
        removeEventListener: () => {},
        setTimeout: globalThis.setTimeout.bind(globalThis),
        clearTimeout: globalThis.clearTimeout.bind(globalThis),
        requestAnimationFrame: () => 1,
        cancelAnimationFrame: () => {}
    }

    try {
        await fn({
            doc,
            root,
            findButtonByAriaLabel: ariaLabel =>
                root.querySelectorAll('button').find(btn => btn.getAttribute('aria-label') === ariaLabel),
            findButtonByText: text =>
                root.querySelectorAll('button').find(btn => btn.textContent.trim() === text)
        })
    } finally {
        ReactDOM.unmountComponentAtNode(root as unknown as Element)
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
        if (prevNode === undefined) {
            delete g.Node
        } else {
            g.Node = prevNode
        }
        if (prevHTMLElement === undefined) {
            delete g.HTMLElement
        } else {
            g.HTMLElement = prevHTMLElement
        }
    }
}

test('ModelGraph click-toggle expands and collapses leaf groups and preserves overrides across model rebuilds', async () => {
    const loader = createMockLDrawLoader()
    const baseDoc = createFpvDroneUvrDocument()
    const docWithLooseRootBrick: CustomLDrawDocument = {
        ...baseDoc,
        parts: [
            ...baseDoc.parts,
            {
                id: 'loose-top-brick',
                name: '3001.dat',
                color: '4',
                position: { x: 20, y: 0, z: 20 },
                orientation: [...IDENTITY_ORIENTATION_16]
            }
        ]
    }
    const serialized = JSON.stringify(docWithLooseRootBrick)
    const initialScene = await parseCustomLDrawModel(loader, Promise.resolve(), serialized)
    const rebuiltScene = await parseCustomLDrawModel(loader, Promise.resolve(), serialized)

    await withLocalMockDom(({ root, findButtonByAriaLabel }) => {
        ReactDOM.render(React.createElement(ModelGraph, { model: initialScene }), root as unknown as Element)

        const expandFcBtn = findButtonByAriaLabel('Expand Fc Board')
        assert.ok(expandFcBtn)
        assert.equal(expandFcBtn.getAttribute('aria-expanded'), 'false')
        assert.equal(findButtonByAriaLabel('Expand Arm Sm')?.getAttribute('aria-expanded'), 'false')
        assert.equal(findButtonByAriaLabel('Collapse Flight Controller')?.getAttribute('aria-expanded'), 'true')
        assert.ok(root.textContent.includes('2×4 Brick'))
        assert.equal(root.textContent.includes('2×2 Plate'), false)
        assert.equal(root.textContent.includes('1×1 Flat Tile'), false)

        // Click to expand leaf group Fc Board
        expandFcBtn.click()
        const collapseFcBtn = findButtonByAriaLabel('Collapse Fc Board')
        assert.ok(collapseFcBtn)
        assert.equal(collapseFcBtn.getAttribute('aria-expanded'), 'true')
        assert.ok(root.textContent.includes('2×2 Plate'))
        assert.ok(root.textContent.includes('1×1 Flat Tile'))
        assert.equal(findButtonByAriaLabel('Expand Arm Sm')?.getAttribute('aria-expanded'), 'false')

        // Re-render with rebuilt model reference -> user expand override stays intact
        ReactDOM.render(React.createElement(ModelGraph, { model: rebuiltScene }), root as unknown as Element)
        const persistedCollapseFcBtn = findButtonByAriaLabel('Collapse Fc Board')
        assert.ok(persistedCollapseFcBtn)
        assert.equal(persistedCollapseFcBtn.getAttribute('aria-expanded'), 'true')
        assert.ok(root.textContent.includes('2×2 Plate'))
        assert.ok(root.textContent.includes('1×1 Flat Tile'))
        assert.equal(findButtonByAriaLabel('Expand Arm Sm')?.getAttribute('aria-expanded'), 'false')

        // Click again to collapse leaf group Fc Board
        persistedCollapseFcBtn.click()
        const reCollapsedFcBtn = findButtonByAriaLabel('Expand Fc Board')
        assert.ok(reCollapsedFcBtn)
        assert.equal(reCollapsedFcBtn.getAttribute('aria-expanded'), 'false')
        assert.equal(root.textContent.includes('2×2 Plate'), false)
        assert.equal(root.textContent.includes('1×1 Flat Tile'), false)

        // Collapse and re-expand parent group Flight Controller -> Fc Board stays collapsed
        const collapseParentBtn = findButtonByAriaLabel('Collapse Flight Controller')
        assert.ok(collapseParentBtn)
        collapseParentBtn.click()
        assert.equal(findButtonByAriaLabel('Expand Fc Board'), undefined)
        const expandParentBtn = findButtonByAriaLabel('Expand Flight Controller')
        assert.ok(expandParentBtn)
        assert.equal(expandParentBtn.getAttribute('aria-expanded'), 'false')

        expandParentBtn.click()
        assert.equal(findButtonByAriaLabel('Expand Fc Board')?.getAttribute('aria-expanded'), 'false')
        assert.equal(root.textContent.includes('2×2 Plate'), false)
    })
})

test('ModelGraph renders local ConstraintRows, violation markers, readOnly guards, and constraint insert dialog modes', async () => {
    const loader = createMockLDrawLoader()
    const baseDoc = createFpvDroneUvrDocument()
    const uvr = parseUvrModel(baseDoc)
    const scene = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(baseDoc))
    const noop = (): void => undefined

    const editableHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraph, {
            model: scene,
            onRemoveConstraint: noop,
            onFocusFeature: noop
        })
    )
    assert.ok(editableHtml.includes('model-graph-constraint-row'))
    assert.ok(editableHtml.includes('<span>Excludes Batt Large</span>'))
    assert.ok(editableHtml.includes('<span>Excludes Prop Large</span>'))
    assert.ok(editableHtml.includes('<span>Requires Cover Small</span>'))
    assert.ok(editableHtml.includes('aria-label="Remove excludes rule for Batt Large"'))
    assert.ok(editableHtml.includes('aria-label="Remove excludes rule for Prop Large"'))
    assert.ok(editableHtml.includes('aria-label="Remove requires rule for Cover Small"'))
    assert.ok(editableHtml.includes('aria-label="Remove rule Frame Large requires Prop Large"'))
    assert.ok(editableHtml.includes('aria-label="Remove rule Frame Small excludes Prop Large"'))
    assert.ok(editableHtml.includes('model-graph-constraint-remove-btn'))
    assert.equal(editableHtml.includes('Focus Cover Small'), false)
    assert.equal(editableHtml.includes('Click to focus'), false)

    const editableWithUpdateHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraph, {
            model: scene,
            onUpdateConstraint: noop,
            onRemoveConstraint: noop,
            onFocusFeature: noop
        })
    )
    assert.ok(editableWithUpdateHtml.includes('title="Edit requires rule for Cover Small"'))
    assert.ok(editableWithUpdateHtml.includes('title="Edit excludes rule for Batt Large"'))
    assert.equal(editableWithUpdateHtml.includes('Focus Cover Small'), false)

    const readOnlyHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraph, {
            model: scene,
            readOnly: true,
            onRemoveConstraint: noop,
            onFocusFeature: noop
        })
    )
    assert.ok(readOnlyHtml.includes('<span>Excludes Batt Large</span>'))
    assert.ok(readOnlyHtml.includes('<span>Requires Cover Small</span>'))
    assert.equal(readOnlyHtml.includes('model-graph-constraint-remove-btn'), false)

    const violationResult = validateUvrSelection(uvr, ['ft_c_frame_small', 'ft_c_batt_large', 'ft_c_prop_large'])
    assert.equal(violationResult.valid, false)
    assert.ok(violationResult.violations.some(v => v.kind === 'local_req'))
    assert.ok(violationResult.violations.some(v => v.kind === 'local_excl'))
    assert.ok(violationResult.violations.some(v => v.kind === 'global_cst'))

    const violatedHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraph, {
            model: scene,
            constraintViolations: violationResult.violations,
            onRemoveConstraint: noop,
            onFocusFeature: noop
        })
    )
    assert.ok(violatedHtml.includes('model-graph-row is-violated'))
    assert.ok(violatedHtml.includes('model-graph-row model-graph-constraint-row is-violated'))
    assert.ok(violatedHtml.includes('model-graph-constraint-conflict'))
    assert.ok(violatedHtml.includes('Global constraint &quot;small_clearance&quot; violated'))
    assert.equal(violatedHtml.includes('Click to focus'), false)

    const violatedEditableHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraph, {
            model: scene,
            constraintViolations: violationResult.violations,
            onUpdateConstraint: noop,
            onRemoveConstraint: noop,
            onFocusFeature: noop
        })
    )
    assert.ok(violatedEditableHtml.includes('Click to edit requires rule for Cover Small'))
    assert.ok(violatedEditableHtml.includes('Click to edit excludes rule for Batt Large'))

    const featureOptions = [
        { id: 'ft_c_frame_small', label: 'Frame Small' },
        { id: 'ft_c_cover_small', label: 'Cover Small' },
        { id: 'ft_c_prop_large', label: 'Prop Large' }
    ]

    const requiresDialogHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraphInsertDialog, {
            open: true,
            portal: false,
            insertKind: 'constraint-requires',
            insertName: '',
            insertParent: 'ft_c_frame_small.ldr',
            insertPresence: 'mandatory',
            compatibleParents: getCompatibleInsertParents(scene, 'constraint-requires'),
            featureOptions,
            insertSourceFeatureId: 'ft_c_frame_small',
            insertTargetFeatureId: 'ft_c_cover_small',
            duplicateRuleError: 'This rule already exists.',
            onSelectKind: noop,
            onChangeName: noop,
            onChangeParent: noop,
            onChangePresence: noop,
            onSubmit: noop,
            onClose: noop
        })
    )
    assert.ok(requiresDialogHtml.includes('>Add Compatibility Rule</h2>'))
    assert.ok(requiresDialogHtml.includes('>Add Rule</span>'))
    assert.ok(requiresDialogHtml.includes('aria-label="Source feature"'))
    assert.ok(requiresDialogHtml.includes('aria-label="Target feature"'))
    assert.ok(requiresDialogHtml.includes('Required feature'))
    assert.equal(requiresDialogHtml.includes('aria-label="Node name"'), false)
    assert.equal(requiresDialogHtml.includes('aria-label="Parent node"'), false)
    assert.ok(requiresDialogHtml.includes('role="alert"'))
    assert.ok(requiresDialogHtml.includes('This rule already exists.'))
    assert.match(requiresDialogHtml, /<button type="submit"[^>]*disabled=""[^>]*>/)

    const warningDialogHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraphInsertDialog, {
            open: true,
            portal: false,
            insertKind: 'constraint-excludes',
            insertName: '',
            insertParent: 'ft_c_frame_small.ldr',
            insertPresence: 'mandatory',
            compatibleParents: getCompatibleInsertParents(scene, 'constraint-excludes'),
            featureOptions,
            insertSourceFeatureId: 'ft_c_frame_small',
            insertTargetFeatureId: 'ft_c_prop_large',
            ruleConflictWarning: 'Warning: this rule conflicts with an existing requires constraint.',
            onSelectKind: noop,
            onChangeName: noop,
            onChangeParent: noop,
            onChangePresence: noop,
            onSubmit: noop,
            onClose: noop
        })
    )
    assert.ok(warningDialogHtml.includes('Excluded feature'))
    assert.ok(warningDialogHtml.includes('app-modal-notice'))
    assert.ok(warningDialogHtml.includes('Warning: this rule conflicts with an existing requires constraint.'))

    const invalidFormulaDialogHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraphInsertDialog, {
            open: true,
            portal: false,
            insertKind: 'constraint-formula',
            insertName: 'Custom Mix Rule',
            insertParent: null,
            insertPresence: 'mandatory',
            compatibleParents: getCompatibleInsertParents(scene, 'constraint-formula'),
            featureOptions,
            insertFormula: 'ft_a ->',
            onSelectKind: noop,
            onChangeName: noop,
            onChangeParent: noop,
            onChangePresence: noop,
            onSubmit: noop,
            onClose: noop
        })
    )
    assert.ok(invalidFormulaDialogHtml.includes('aria-label="Rule name"'))
    assert.ok(invalidFormulaDialogHtml.includes('aria-label="Boolean formula"'))
    assert.ok(invalidFormulaDialogHtml.includes('role="alert"'))
    assert.match(invalidFormulaDialogHtml, /<button type="submit"[^>]*disabled=""[^>]*>/)

    const validFormulaDialogHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraphInsertDialog, {
            open: true,
            portal: false,
            insertKind: 'constraint-formula',
            insertName: 'Custom Mix Rule',
            insertParent: null,
            insertPresence: 'mandatory',
            compatibleParents: getCompatibleInsertParents(scene, 'constraint-formula'),
            featureOptions,
            insertFormula: 'ft_c_frame_small -> ft_c_cover_small',
            onSelectKind: noop,
            onChangeName: noop,
            onChangeParent: noop,
            onChangePresence: noop,
            onSubmit: noop,
            onClose: noop
        })
    )
    assert.equal(validFormulaDialogHtml.includes('role="alert"'), false)
    assert.doesNotMatch(validFormulaDialogHtml, /<button type="submit"[^>]*disabled=""[^>]*>/)
})

test('ModelGraph click handlers keep local ConstraintRow free of target focus while global constraints focus and remove triggers fire', async () => {
    const loader = createMockLDrawLoader()
    const baseDoc = createFpvDroneUvrDocument()
    const scene = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(baseDoc))

    const focusedIds: string[] = []
    const removedRows: ModelGraphConstraintRowModel[] = []

    await withLocalMockDom(({ doc, root, findButtonByAriaLabel, findButtonByText }) => {
        ReactDOM.render(
            React.createElement(ModelGraph, {
                model: scene,
                onFocusFeature: id => focusedIds.push(id),
                onRemoveConstraint: row => {
                    removedRows.push(row)
                }
            }),
            root as unknown as Element
        )

        const localReqBtn = findButtonByText('Requires Cover Small')
        assert.ok(localReqBtn)
        localReqBtn.click()
        assert.deepEqual(focusedIds, [])
        assert.equal(doc.body.querySelectorAll('form').length, 0)

        const localExclBtn = findButtonByText('Excludes Batt Large')
        assert.ok(localExclBtn)
        localExclBtn.click()
        assert.deepEqual(focusedIds, [])
        assert.equal(doc.body.querySelectorAll('form').length, 0)

        const globalRuleBtn = findButtonByText('Frame Large requires Prop Large')
        assert.ok(globalRuleBtn)
        globalRuleBtn.click()
        assert.deepEqual(focusedIds, ['ft_c_prop_large'])

        const removeLocalBtn = findButtonByAriaLabel('Remove requires rule for Cover Small')
        assert.ok(removeLocalBtn)
        removeLocalBtn.click()
        assert.equal(removedRows.length, 1)
        assert.deepEqual(removedRows[0], {
            key: 'ft_c_frame_small:REQ:ft_c_cover_small',
            scope: 'local',
            type: 'REQ',
            sourceFeatureId: 'ft_c_frame_small',
            targetFeatureId: 'ft_c_cover_small'
        })

        const removeGlobalBtn = findButtonByAriaLabel('Remove rule Frame Large requires Prop Large')
        assert.ok(removeGlobalBtn)
        removeGlobalBtn.click()
        assert.equal(removedRows.length, 2)
        assert.equal(removedRows[1].scope, 'global')
        assert.equal(removedRows[1].constraintId, 'ft_cst_lift_rule')
        assert.equal(removedRows[1].type, 'REQ')
        assert.equal(removedRows[1].sourceFeatureId, 'ft_c_frame_large')
        assert.equal(removedRows[1].targetFeatureId, 'ft_c_prop_large')

        assert.equal(findButtonByText('Ultralight'), undefined)
        assert.equal(findButtonByText('Long Range'), undefined)
    })
})

test('C1: ModelGraphFormulaBuilder and ModelGraphInsertDialog render grouped accessible formula builder markup', async () => {
    const loader = createMockLDrawLoader()
    const baseDoc = createFpvDroneUvrDocument()
    const scene = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(baseDoc))
    const noop = (): void => undefined

    const featureOptions: FormulaFeatureOption[] = [
        { id: 'ft_c_frame_small', label: 'Frame Small', groupLabel: 'Frame Size' },
        { id: 'ft_c_cover_small', label: 'Cover Small', groupLabel: 'Top Cover' },
        { id: 'ft_c_prop_large', label: 'Prop Large', groupLabel: 'Propellers' }
    ]

    const formulaDialogHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraphInsertDialog, {
            open: true,
            portal: false,
            insertKind: 'constraint-formula',
            insertName: 'Frame Cover Rule',
            insertParent: null,
            insertPresence: 'mandatory',
            compatibleParents: getCompatibleInsertParents(scene, 'constraint-formula'),
            featureOptions,
            insertFormula: 'ft_c_frame_small -> ft_c_cover_small',
            onSelectKind: noop,
            onChangeName: noop,
            onChangeParent: noop,
            onChangePresence: noop,
            onSubmit: noop,
            onClose: noop
        })
    )

    assert.ok(formulaDialogHtml.includes('app-modal--lg'))
    assert.ok(formulaDialogHtml.includes('model-graph-formula-builder'))
    assert.ok(formulaDialogHtml.includes('role="group" class="model-graph-formula-tokens" aria-label="Formula tokens"'))
    assert.ok(formulaDialogHtml.includes('class="model-graph-formula-toolbar" role="toolbar" aria-label="Insert operator"'))
    assert.ok(formulaDialogHtml.includes('aria-label="Search features"'))
    assert.ok(formulaDialogHtml.includes('id="model-graph-formula-palette"'))
    assert.ok(formulaDialogHtml.includes('role="group" aria-label="Frame Size"'))
    assert.ok(formulaDialogHtml.includes('aria-label="Insert feature Frame Small"'))
    assert.ok(formulaDialogHtml.includes('aria-label="Boolean formula"'))
    assert.ok(formulaDialogHtml.includes('readonly=""'))
    assert.ok(formulaDialogHtml.includes('aria-pressed="false"'))
    assert.ok(formulaDialogHtml.includes('id="model-graph-formula-status" class="model-graph-formula-status" aria-live="polite"'))
    assert.ok(formulaDialogHtml.includes('Reads as:'))
    assert.ok(formulaDialogHtml.includes('Frame Small REQUIRES Cover Small'))
    assert.ok(formulaDialogHtml.includes('Formula is valid.'))

    const tokensEnd = formulaDialogHtml.indexOf('model-graph-formula-mirrors')
    assert.ok(tokensEnd > 0)
    const tokenSectionHtml = formulaDialogHtml.slice(0, tokensEnd)
    assert.ok(tokenSectionHtml.includes('>Frame Small<'))
    assert.ok(tokenSectionHtml.includes('>Cover Small<'))
    assert.equal(tokenSectionHtml.includes('ft_c_frame_small'), false)
    assert.equal(tokenSectionHtml.includes('ft_c_cover_small'), false)
})

test('C2: ModelGraphInsertDialog and ModelGraphFormulaBuilder render invalid, valid, and mixed_and_or quickfix states', async () => {
    const loader = createMockLDrawLoader()
    const baseDoc = createFpvDroneUvrDocument()
    const scene = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(baseDoc))
    const noop = (): void => undefined

    const featureOptions: FormulaFeatureOption[] = [
        { id: 'ft_c_frame_small', label: 'Frame Small', groupLabel: 'Frame Size' },
        { id: 'ft_c_cover_small', label: 'Cover Small', groupLabel: 'Top Cover' },
        { id: 'ft_c_prop_large', label: 'Prop Large', groupLabel: 'Propellers' }
    ]

    const unclosedHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraphInsertDialog, {
            open: true,
            portal: false,
            insertKind: 'constraint-formula',
            insertName: 'Unclosed Rule',
            insertParent: null,
            insertPresence: 'mandatory',
            compatibleParents: getCompatibleInsertParents(scene, 'constraint-formula'),
            featureOptions,
            insertFormula: '(ft_c_frame_small',
            onSelectKind: noop,
            onChangeName: noop,
            onChangeParent: noop,
            onChangePresence: noop,
            onSubmit: noop,
            onClose: noop
        })
    )
    assert.equal((unclosedHtml.match(/role="alert"/g) || []).length, 1)
    assert.ok(unclosedHtml.includes('id="model-graph-insert-error"'))
    assert.ok(unclosedHtml.includes('aria-describedby="model-graph-insert-error"'))
    assert.ok(unclosedHtml.includes('>Close it<'))
    assert.match(unclosedHtml, /<button type="submit"[^>]*disabled=""[^>]*>/)

    const mixedHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraphInsertDialog, {
            open: true,
            portal: false,
            insertKind: 'constraint-formula',
            insertName: 'Mixed Precedence Rule',
            insertParent: null,
            insertPresence: 'mandatory',
            compatibleParents: getCompatibleInsertParents(scene, 'constraint-formula'),
            featureOptions,
            insertFormula: 'ft_c_frame_small & ft_c_cover_small | ft_c_prop_large',
            onSelectKind: noop,
            onChangeName: noop,
            onChangeParent: noop,
            onChangePresence: noop,
            onSubmit: noop,
            onClose: noop
        })
    )
    assert.equal(mixedHtml.includes('role="alert"'), false)
    assert.ok(mixedHtml.includes('app-modal-notice model-graph-formula-notice'))
    assert.ok(mixedHtml.includes('>Add parentheses<'))
    assert.ok(mixedHtml.includes('Formula is valid.'))
    assert.doesNotMatch(mixedHtml, /<button type="submit"[^>]*disabled=""[^>]*>/)
})

test('C3: ModelGraphFormulaBuilder interactive Mock-DOM flow (features, operator cycle, NOT, undo, clear, expert mode)', async () => {
    const featureOptions: FormulaFeatureOption[] = [
        { id: 'ft_x', label: 'Carbon Frame', groupLabel: 'Frame' },
        { id: 'ft_y', label: 'Long Prop', groupLabel: 'Props' }
    ]

    const ControlledBuilder: React.FC = () => {
        const [value, setValue] = React.useState('')
        return React.createElement(
            'div',
            null,
            React.createElement('output', null, value),
            React.createElement(ModelGraphFormulaBuilder, {
                value,
                featureOptions,
                onChange: setValue
            })
        )
    }

    await withLocalMockDom(({ root, findButtonByAriaLabel, findButtonByText }) => {
        ReactDOM.render(React.createElement(ControlledBuilder), root as unknown as Element)

        const readExpr = () => root.querySelectorAll('output')[0]?.textContent || ''
        assert.equal(readExpr(), '')

        const feat1Btn = findButtonByAriaLabel('Insert feature Carbon Frame')
        assert.ok(feat1Btn)
        feat1Btn.click()
        assert.equal(readExpr(), 'ft_x')

        const feat2Btn = findButtonByAriaLabel('Insert feature Long Prop')
        assert.ok(feat2Btn)
        feat2Btn.click()
        assert.equal(readExpr(), 'ft_x & ft_y')

        const opChip = root.querySelectorAll('button').find(
            btn => (btn.getAttribute('aria-label') || '').startsWith('Operator AND')
        )
        assert.ok(opChip)
        opChip.click()
        assert.equal(readExpr(), 'ft_x | ft_y')

        const notBtn = findButtonByAriaLabel('Toggle NOT')
        assert.ok(notBtn)
        notBtn.click()
        assert.equal(readExpr(), 'ft_x | !ft_y')

        const undoBtn = findButtonByAriaLabel('Undo formula edit')
        assert.ok(undoBtn)
        assert.equal(undoBtn.disabled, false)
        undoBtn.click()
        assert.equal(readExpr(), 'ft_x | ft_y')

        const clearBtn = findButtonByAriaLabel('Clear formula')
        assert.ok(clearBtn)
        clearBtn.click()
        assert.equal(readExpr(), '')

        const expertBtn = findButtonByText('Edit as text')
        assert.ok(expertBtn)
        assert.equal(expertBtn.getAttribute('aria-pressed'), 'false')

        assert.ok(expertBtn.textContent?.includes('Edit as text'))

        const syntaxInputBefore = root.querySelectorAll('input').find(
            el => el.getAttribute('id') === 'model-graph-insert-formula'
        )
        assert.ok(syntaxInputBefore)
        assert.equal(syntaxInputBefore.getAttribute('aria-readonly'), 'true')
        assert.notEqual(syntaxInputBefore.getAttribute('readonly'), null)

        expertBtn.click()
        assert.equal(expertBtn.getAttribute('aria-pressed'), 'true')
        assert.ok(expertBtn.textContent?.includes('Back to builder'))
        assert.equal(syntaxInputBefore.getAttribute('aria-readonly'), null)
        assert.equal(syntaxInputBefore.getAttribute('readonly'), null)
    })
})

test('C4: ModelGraph edit rule flow opens Edit Compatibility Rule modal without node type radiogroup and submits canonicalized onUpdateConstraint', async () => {
    const loader = createMockLDrawLoader()
    const baseDoc = createFpvDroneUvrDocument()
    const scene = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(baseDoc))
    const noop = (): void => undefined

    const editableHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraph, {
            model: scene,
            onUpdateConstraint: noop
        })
    )
    assert.ok(editableHtml.includes('model-graph-constraint-edit-btn'))
    assert.ok(editableHtml.includes('aria-label="Edit rule Frame Large requires Prop Large"'))

    const readOnlyHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraph, {
            model: scene,
            readOnly: true,
            onUpdateConstraint: noop
        })
    )
    assert.equal(readOnlyHtml.includes('model-graph-constraint-edit-btn'), false)

    const withoutHandlerHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraph, {
            model: scene
        })
    )
    assert.equal(withoutHandlerHtml.includes('model-graph-constraint-edit-btn'), false)

    const updates: ModelGraphUpdateConstraintRequest[] = []
    await withLocalMockDom(async ({ doc, root, findButtonByAriaLabel }) => {
        ReactDOM.render(
            React.createElement(ModelGraph, {
                model: scene,
                onUpdateConstraint: req => {
                    updates.push(req)
                }
            }),
            root as unknown as Element
        )

        const editBtn = findButtonByAriaLabel('Edit rule Frame Large requires Prop Large')
        assert.ok(editBtn)
        editBtn.click()

        const form = doc.body.querySelectorAll('form').find(el => el.getAttribute('role') === 'dialog')
        assert.ok(form)
        assert.ok(doc.body.textContent.includes('Edit Compatibility Rule'))
        assert.ok(doc.body.textContent.includes('Save Rule'))
        assert.equal(
            doc.body.querySelectorAll('div').some(el => el.getAttribute('role') === 'radiogroup'),
            false
        )

        const nameInput = doc.body.querySelectorAll('input').find(
            el => el.getAttribute('id') === 'model-graph-insert-name'
        )
        assert.ok(nameInput)
        assert.equal(nameInput.value, 'Lift Rule')

        const formulaInput = doc.body.querySelectorAll('input').find(
            el => el.getAttribute('id') === 'model-graph-insert-formula'
        )
        assert.ok(formulaInput)
        assert.equal(formulaInput.value, 'ft_c_frame_large -> ft_c_prop_large')

        const toggleNotBtn = doc.body.querySelectorAll('button').find(
            btn => btn.getAttribute('aria-label') === 'Toggle NOT'
        )
        assert.ok(toggleNotBtn)
        toggleNotBtn.click()
        assert.equal(formulaInput.value, 'ft_c_frame_large -> !ft_c_prop_large')

        form.dispatchEvent({
            type: 'submit',
            bubbles: true,
            cancelable: true,
            preventDefault: () => {},
            stopPropagation: () => {}
        })
        await Promise.resolve()

        assert.equal(updates.length, 1)
        assert.deepEqual(updates[0], {
            constraintId: 'ft_cst_lift_rule',
            name: 'Lift Rule',
            expression: 'ft_c_frame_large -> !ft_c_prop_large'
        })
        assert.equal(doc.body.querySelectorAll('form').length, 0)
    })
})

test('C5: ModelGraph complex formula constraint tooltip resolves human-readable feature labels while preserving simple rule titles', async () => {
    const loader = createMockLDrawLoader()
    const baseDoc = createFpvDroneUvrDocument()
    const docWithComplex = upsertUvrGlobalConstraint(
        baseDoc,
        'Complex Mix',
        '(ft_c_frame_small | ft_c_cover_small) & !ft_c_prop_large'
    )
    const scene = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(docWithComplex))

    const html = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraph, {
            model: scene
        })
    )

    assert.ok(html.includes('title="Lift Rule"'))
    assert.ok(html.includes('title="Small Clearance"'))
    assert.ok(html.includes('<span>Complex Mix</span>'))
    assert.ok(html.includes('title="Complex Mix: (Frame Small OR Cover Small) AND NOT Prop Large"'))
})

test('C6: ModelGraphInsertDialog duplicate rule name check blocks collisions in create and edit modes', async () => {
    const loader = createMockLDrawLoader()
    const baseDoc = createFpvDroneUvrDocument()
    const scene = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(baseDoc))
    const noop = (): void => undefined

    const featureOptions: FormulaFeatureOption[] = [
        { id: 'ft_c_frame_small', label: 'Frame Small', groupLabel: 'Frame Size' },
        { id: 'ft_c_cover_small', label: 'Cover Small', groupLabel: 'Top Cover' },
        { id: 'ft_c_frame_large', label: 'Frame Large', groupLabel: 'Frame Size' },
        { id: 'ft_c_prop_large', label: 'Prop Large', groupLabel: 'Propellers' }
    ]
    const existingConstraintIds = ['ft_cst_lift_rule', 'ft_cst_small_clearance']

    const createDupHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraphInsertDialog, {
            open: true,
            portal: false,
            dialogMode: 'create',
            existingConstraintIds,
            insertKind: 'constraint-formula',
            insertName: 'Lift Rule',
            insertParent: null,
            insertPresence: 'mandatory',
            compatibleParents: getCompatibleInsertParents(scene, 'constraint-formula'),
            featureOptions,
            insertFormula: 'ft_c_frame_small -> ft_c_cover_small',
            onSelectKind: noop,
            onChangeName: noop,
            onChangeParent: noop,
            onChangePresence: noop,
            onSubmit: noop,
            onClose: noop
        })
    )
    assert.ok(createDupHtml.includes('role="alert"'))
    assert.ok(createDupHtml.includes('A rule named &quot;Lift Rule&quot; already exists.'))
    assert.ok(createDupHtml.includes('id="model-graph-insert-name"'))
    assert.ok(createDupHtml.includes('aria-invalid="true"'))
    assert.match(createDupHtml, /<button type="submit"[^>]*disabled=""[^>]*>/)

    const editOwnNameHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraphInsertDialog, {
            open: true,
            portal: false,
            dialogMode: 'edit',
            editingConstraintId: 'ft_cst_lift_rule',
            existingConstraintIds,
            insertKind: 'constraint-formula',
            insertName: 'Lift Rule',
            insertParent: null,
            insertPresence: 'mandatory',
            compatibleParents: getCompatibleInsertParents(scene, 'constraint-formula'),
            featureOptions,
            insertFormula: 'ft_c_frame_large -> ft_c_prop_large',
            onSelectKind: noop,
            onChangeName: noop,
            onChangeParent: noop,
            onChangePresence: noop,
            onSubmit: noop,
            onClose: noop
        })
    )
    assert.equal(editOwnNameHtml.includes('role="alert"'), false)
    assert.equal(editOwnNameHtml.includes('aria-invalid="true"'), false)
    assert.doesNotMatch(editOwnNameHtml, /<button type="submit"[^>]*disabled=""[^>]*>/)

    const editCollisionHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraphInsertDialog, {
            open: true,
            portal: false,
            dialogMode: 'edit',
            editingConstraintId: 'ft_cst_lift_rule',
            existingConstraintIds,
            insertKind: 'constraint-formula',
            insertName: 'Small Clearance',
            insertParent: null,
            insertPresence: 'mandatory',
            compatibleParents: getCompatibleInsertParents(scene, 'constraint-formula'),
            featureOptions,
            insertFormula: 'ft_c_frame_large -> ft_c_prop_large',
            onSelectKind: noop,
            onChangeName: noop,
            onChangeParent: noop,
            onChangePresence: noop,
            onSubmit: noop,
            onClose: noop
        })
    )
    assert.ok(editCollisionHtml.includes('role="alert"'))
    assert.ok(editCollisionHtml.includes('A rule named &quot;Small Clearance&quot; already exists.'))
    assert.ok(editCollisionHtml.includes('aria-invalid="true"'))
    assert.match(editCollisionHtml, /<button type="submit"[^>]*disabled=""[^>]*>/)
})

test('C7: ModelGraph aligns childless Excludes, Requires, Rule, Named Variant, and Feature/Group leaf rows without toggle spacers', async () => {
    const loader = createMockLDrawLoader()
    const base = createExtendedDroneDoc()
    const withComplex = upsertUvrGlobalConstraint(
        base,
        'Complex Mix',
        '(ft_c_frame_small | ft_c_cover_small) & !ft_c_prop_large'
    )
    const docWithLeaves: CustomLDrawDocument = {
        ...withComplex,
        parts: [
            ...withComplex.parts,
            {
                id: 'empty-brick-group',
                name: 'pt_empty_tray.ldr',
                submodel: 'pt_empty_tray.ldr',
                color: '16',
                position: { x: 0, y: 0, z: 0 },
                orientation: [...IDENTITY_ORIENTATION_16]
            },
            {
                id: 'loose-leaf-brick',
                name: '3001.dat',
                color: '4',
                position: { x: 10, y: 0, z: 10 },
                orientation: [...IDENTITY_ORIENTATION_16]
            }
        ],
        submodels: [
            ...withComplex.submodels,
            {
                name: 'pt_empty_tray.ldr',
                parts: []
            }
        ]
    }

    const scene = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(docWithLeaves))
    const noop = (): void => undefined

    const html = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraph, {
            model: scene,
            onRemoveConstraint: noop,
            onFocusFeature: noop
        })
    )
    assert.equal(html.includes('model-graph-toggle-spacer'), false)

    await withLocalMockDom(({ root }) => {
        const findRowFirstChildClasses = (
            variantSelectionEnabled: boolean
        ): Map<string, { rowClasses: string[]; firstChildClasses: string[]; secondChildClasses: string[] }> => {
            ReactDOM.render(
                React.createElement(ModelGraph, {
                    model: scene,
                    uvrVariantSelectionEnabled: variantSelectionEnabled,
                    selectedFeatureIds: ['ft_c_frame_small'],
                    onToggleFeatureSelection: variantSelectionEnabled ? noop : undefined,
                    onRemoveConstraint: noop,
                    onFocusFeature: noop
                }),
                root as unknown as Element
            )
            const map = new Map<string, { rowClasses: string[]; firstChildClasses: string[]; secondChildClasses: string[] }>()
            for (const div of root.querySelectorAll('div')) {
                const rowClasses = div.className.split(/\s+/).filter(Boolean)
                if (!rowClasses.includes('model-graph-row')) {
                    continue
                }
                const nodeBtn = div.children.find(ch => ch.className.split(/\s+/).includes('model-graph-node-btn'))
                if (!nodeBtn) {
                    continue
                }
                const label = nodeBtn.textContent.trim()
                map.set(label, {
                    rowClasses,
                    firstChildClasses: (div.children[0]?.className || '').split(/\s+/).filter(Boolean),
                    secondChildClasses: (div.children[1]?.className || '').split(/\s+/).filter(Boolean)
                })
            }
            return map
        }

        const defaultRows = findRowFirstChildClasses(false)
        assert.equal(
            root.querySelectorAll('span').some(el => el.className.split(/\s+/).includes('model-graph-toggle-spacer')),
            false
        )

        const expectedLeafLabels = [
            'Frame Large requires Prop Large',
            'Frame Small excludes Prop Large',
            'Complex Mix',
            'Requires Cover Small',
            'Excludes Batt Large',
            'Excludes Prop Large',
            '2×4 Brick'
        ]
        assert.equal(defaultRows.has('Ultralight'), false)
        for (const label of expectedLeafLabels) {
            const info = defaultRows.get(label)
            assert.ok(info, `Missing leaf row "${label}"`)
            assert.equal(info.firstChildClasses.includes('model-graph-toggle-btn'), false, `"${label}" should not have toggle button`)
            assert.equal(info.firstChildClasses.includes('model-graph-toggle-spacer'), false, `"${label}" should not have toggle spacer`)
            assert.ok(info.firstChildClasses.includes('model-graph-node-btn'), `"${label}" should start directly with node button`)
        }

        for (const groupLabel of ['Model', 'Flight Controller', 'Fc Board', 'Frame Small', 'Sensors', 'Gps Module', 'Led Kit', 'Empty Tray']) {
            const info = defaultRows.get(groupLabel)
            assert.ok(info, `Missing group row "${groupLabel}"`)
            assert.ok(info.firstChildClasses.includes('model-graph-toggle-btn'), `"${groupLabel}" should start with toggle button`)
        }

        // With variant selectors enabled: childless optional feature group still starts with toggle button followed by selector
        const variantRows = findRowFirstChildClasses(true)
        assert.equal(variantRows.has('Ultralight'), false)
        const ledRow = variantRows.get('Led Kit')
        assert.ok(ledRow)
        assert.equal(ledRow.firstChildClasses.includes('model-graph-toggle-spacer'), false)
        assert.ok(ledRow.firstChildClasses.includes('model-graph-toggle-btn'))
        assert.ok(ledRow.secondChildClasses.includes('model-graph-variant-selector'))

        const gpsRow = variantRows.get('Gps Module')
        assert.ok(gpsRow)
        assert.ok(gpsRow.firstChildClasses.includes('model-graph-toggle-btn'))
        assert.ok(gpsRow.secondChildClasses.includes('model-graph-variant-selector'))

        const localExcludesRow = variantRows.get('Excludes Batt Large')
        assert.ok(localExcludesRow)
        assert.ok(localExcludesRow.firstChildClasses.includes('model-graph-node-btn'))
    })
})

test('ModelGraph filters out nested ct_* Named Variants while keeping features, brick groups, constraints, and bricks', async () => {
    const loader = createMockLDrawLoader()
    const baseDoc = createFpvDroneUvrDocument()
    const docWithTopBrick: CustomLDrawDocument = {
        ...baseDoc,
        parts: [
            ...baseDoc.parts,
            {
                id: 'loose-top-brick',
                name: '3001.dat',
                color: '4',
                position: { x: 0, y: 0, z: 0 },
                orientation: [...IDENTITY_ORIENTATION_16]
            }
        ]
    }
    const scene = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(docWithTopBrick))

    const nestedConfig = new Group()
    nestedConfig.name = 'ct_nested_custom (ft_c_frame_small).ldr'
    nestedConfig.userData['submodel'] = 'ct_nested_custom (ft_c_frame_small).ldr'
    nestedConfig.userData['isSubmodel'] = true
    const fcGroup = scene.children.find(c => c.userData['submodel'] === 'ft_mc_flight_controller.ldr') as Group
    assert.ok(fcGroup)
    fcGroup.add(nestedConfig)

    const html = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraph, {
            model: scene
        })
    )
    assert.equal(html.includes('Ultralight'), false)
    assert.equal(html.includes('Nested Custom'), false)
    assert.equal(html.includes('type-design'), false)
    assert.ok(html.includes('Flight Controller'))
    assert.ok(html.includes('Fc Board'))
    assert.ok(html.includes('Frame Large requires Prop Large'))
    assert.ok(html.includes('2×4 Brick'))
})

test('HistoryTreeDrawer Save modal keeps toolbar single-line with compact Save label, validates empty names, surfaces save errors, submits new variant, and closes cleanly', async () => {
    const loader = createMockLDrawLoader()
    const scene = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(createFpvDroneUvrDocument()))
    const namedVariants = [
        { id: 'ct_ultralight', name: 'Ultralight' },
        { id: 'ct_freestyle', name: 'Freestyle' }
    ]
    const baseDrawerProps: HistoryTreeDrawerProps = {
        isOpen: true,
        activeTab: 'tree',
        onTabChange: () => {},
        operations: [],
        effectiveOperationIndex: -1,
        thumbnails: {},
        thumbnailsGenerating: false,
        versions: undefined,
        versionColors: {},
        onSelectOperation: () => {},
        graphModel: scene,
        selectedGraphPaths: [],
        onSelectGraphObject: () => {},
        uvrVariantSelectionEnabled: true,
        namedVariants,
        selectedVariantId: null,
        onSelectNamedVariant: () => {}
    }

    const hiddenReadOnlyHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(HistoryTreeDrawer, {
            ...baseDrawerProps,
            readOnly: true,
            canSaveCurrentVariant: true,
            onSaveCurrentVariant: () => {}
        })
    )
    assert.equal(hiddenReadOnlyHtml.includes('editor-parts-variants-save-btn'), false)
    assert.equal(hiddenReadOnlyHtml.includes('Save as Named Variant'), false)
    assert.ok(hiddenReadOnlyHtml.includes('aria-label="Named variant"'))

    const hiddenAlreadySavedHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(HistoryTreeDrawer, {
            ...baseDrawerProps,
            selectedVariantId: 'ct_ultralight',
            canSaveCurrentVariant: false,
            onSaveCurrentVariant: () => {}
        })
    )
    assert.equal(hiddenAlreadySavedHtml.includes('editor-parts-variants-save-btn'), false)
    assert.equal(hiddenAlreadySavedHtml.includes('Save as Named Variant'), false)

    const savedNames: string[] = []
    let shouldRejectNextSave = false
    const valueDescriptor = Object.getOwnPropertyDescriptor(LocalMockElement.prototype, 'value')
    const typeVariantName = (input: LocalMockElement, text: string) => {
        input.focus()
        input.dispatchEvent({
            type: 'focusin',
            bubbles: true,
            cancelable: true,
            preventDefault: () => {},
            stopPropagation: () => {}
        })
        valueDescriptor?.set?.call(input, text)
        input.dispatchEvent({
            type: 'keyup',
            bubbles: true,
            cancelable: true,
            preventDefault: () => {},
            stopPropagation: () => {}
        })
        input.dispatchEvent({
            type: 'focusout',
            bubbles: true,
            cancelable: true,
            preventDefault: () => {},
            stopPropagation: () => {}
        })
    }

    await withLocalMockDom(async ({ doc, root, findButtonByText }) => {
        const renderDrawer = (canSave: boolean, activeTab = 'tree') => {
            ReactDOM.render(
                React.createElement(HistoryTreeDrawer, {
                    ...baseDrawerProps,
                    activeTab,
                    selectedVariantId: canSave ? null : 'ct_ultralight',
                    canSaveCurrentVariant: canSave,
                    onSaveCurrentVariant: async name => {
                        if (shouldRejectNextSave) {
                            throw new Error(`Named variant "${name}" already exists.`)
                        }
                        savedNames.push(name)
                    }
                }),
                root as unknown as Element
            )
        }
        const findModalForm = () =>
            doc.body.querySelectorAll('form').find(
                el => el.getAttribute('role') === 'dialog' && el.className.includes('editor-save-variant-modal')
            )
        const findModalInput = () =>
            findModalForm()?.querySelectorAll('input').find(
                el => el.getAttribute('aria-label') === 'New named variant name'
            )
        const findModalAlert = () =>
            findModalForm()?.querySelectorAll('div').find(el => el.getAttribute('role') === 'alert')
        const findModalButtonByText = (text: string) =>
            findModalForm()?.querySelectorAll('button').find(btn => btn.textContent.trim() === text)

        renderDrawer(true)
        const triggerBtn = findButtonByText('Save')
        assert.ok(triggerBtn)
        assert.equal(findButtonByText('Save as Named Variant'), undefined)
        triggerBtn.click()
        await flushReactEffects()

        // Trigger button stays mounted in the toolbar (no layout jump) and modal form renders in doc.body portal
        assert.ok(findButtonByText('Save'))
        assert.equal(root.querySelectorAll('form').length, 0)
        const form = findModalForm()
        assert.ok(form)

        // Empty submit renders validation alert without invoking callback
        form.dispatchEvent({
            type: 'submit',
            bubbles: true,
            cancelable: true,
            preventDefault: () => {},
            stopPropagation: () => {}
        })
        await Promise.resolve()
        assert.equal(savedNames.length, 0)
        let alertEl = findModalAlert()
        assert.ok(alertEl)
        assert.ok(alertEl.textContent.includes('Enter a variant name.'))

        // Rejected save promise surfaces error message and keeps modal open
        const input = findModalInput()
        assert.ok(input)
        shouldRejectNextSave = true
        typeVariantName(input, 'Ultralight')
        form.dispatchEvent({
            type: 'submit',
            bubbles: true,
            cancelable: true,
            preventDefault: () => {},
            stopPropagation: () => {}
        })
        await flushReactEffects()
        alertEl = findModalAlert()
        assert.ok(alertEl)
        assert.ok(alertEl.textContent.includes('Named variant "Ultralight" already exists.'))
        assert.ok(findModalForm())

        // Typing a new valid name clears error and submitting invokes callback and closes modal
        shouldRejectNextSave = false
        typeVariantName(input, 'Racing')
        assert.equal(findModalAlert(), undefined)
        form.dispatchEvent({
            type: 'submit',
            bubbles: true,
            cancelable: true,
            preventDefault: () => {},
            stopPropagation: () => {}
        })
        await flushReactEffects()

        assert.deepEqual(savedNames, ['Racing'])
        assert.equal(findModalForm(), undefined)

        // Cancel button closes modal cleanly
        const triggerBeforeCancel = findButtonByText('Save')
        assert.ok(triggerBeforeCancel)
        triggerBeforeCancel.click()
        await flushReactEffects()
        assert.ok(findModalForm())
        const cancelBtn = findModalButtonByText('Cancel')
        assert.ok(cancelBtn)
        cancelBtn.click()
        await flushReactEffects()
        assert.equal(findModalForm(), undefined)

        // Escape key closes modal cleanly
        const triggerBeforeEscape = findButtonByText('Save')
        assert.ok(triggerBeforeEscape)
        triggerBeforeEscape.click()
        await flushReactEffects()
        assert.ok(findModalForm())
        doc.dispatchEvent({
            type: 'keydown',
            key: 'Escape',
            bubbles: true,
            cancelable: true,
            preventDefault: () => {},
            stopPropagation: () => {}
        })
        await flushReactEffects()
        assert.equal(findModalForm(), undefined)

        // Re-open modal and verify flipping canSaveCurrentVariant -> false auto-closes modal
        const triggerAgain = findButtonByText('Save')
        assert.ok(triggerAgain)
        triggerAgain.click()
        await flushReactEffects()
        assert.ok(findModalForm())

        renderDrawer(false)
        await flushReactEffects()
        assert.equal(findModalForm(), undefined)
        assert.equal(findButtonByText('Save'), undefined)

        // Re-open modal and verify switching activeTab away from 'tree' auto-closes modal
        renderDrawer(true, 'tree')
        await flushReactEffects()
        const triggerBeforeTabSwitch = findButtonByText('Save')
        assert.ok(triggerBeforeTabSwitch)
        triggerBeforeTabSwitch.click()
        await flushReactEffects()
        assert.ok(findModalForm())

        renderDrawer(true, 'history')
        await flushReactEffects()
        assert.equal(findModalForm(), undefined)
        renderDrawer(true, 'tree')
        await flushReactEffects()
        assert.equal(findModalForm(), undefined)
        assert.ok(findButtonByText('Save'))
    })
})

test('HistoryTreeDrawer Parts Named Variants toolbar gates visibility by tab/UVR, mounts in subheader outside tree scroll, and handles select/readOnly/empty states', async () => {
    const loader = createMockLDrawLoader()
    const scene = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(createFpvDroneUvrDocument()))
    const namedVariants = [
        { id: 'ct_ultralight', name: 'Ultralight' },
        { id: 'ct_long-range', name: 'Long Range' }
    ]
    const variantsExtraTab = {
        id: 'variants',
        label: 'Variants',
        icon: React.createElement('span', null, 'V'),
        render: () => React.createElement('div', { className: 'variants-tab-stub' }, 'Variants Panel')
    }
    const baseProps: Omit<HistoryTreeDrawerProps, 'activeTab'> = {
        isOpen: true,
        docked: true,
        onTabChange: () => {},
        operations: [],
        effectiveOperationIndex: -1,
        thumbnails: {},
        thumbnailsGenerating: false,
        versions: undefined,
        versionColors: {},
        onSelectOperation: () => {},
        graphModel: scene,
        selectedGraphPaths: [],
        onSelectGraphObject: () => {},
        extraTabs: [variantsExtraTab],
        namedVariants,
        onSelectNamedVariant: () => {},
        canSaveCurrentVariant: true,
        onSaveCurrentVariant: () => {}
    }

    // 1. Visibility gating: only on activeTab: 'tree' AND uvrVariantSelectionEnabled: true
    const treeUvrHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(HistoryTreeDrawer, {
            ...baseProps,
            activeTab: 'tree',
            uvrVariantSelectionEnabled: true,
            selectedVariantId: null
        })
    )
    assert.ok(treeUvrHtml.includes('class="sig-sidebar-subheader"'))
    assert.ok(treeUvrHtml.includes('class="editor-parts-variants-toolbar"'))

    // Toolbar lives in .sig-sidebar-subheader and outside .editor-tree-panel
    const subheaderSplit = treeUvrHtml.split('class="sig-sidebar-subheader"')
    assert.equal(subheaderSplit.length, 2)
    const bodySplit = subheaderSplit[1].split('class="editor-tree-panel"')
    assert.equal(bodySplit.length, 2)
    assert.ok(bodySplit[0].includes('editor-parts-variants-toolbar'))
    assert.equal(bodySplit[1].includes('editor-parts-variants-toolbar'), false)

    for (const hiddenCase of [
        { activeTab: 'history', uvrVariantSelectionEnabled: true, label: 'history tab' },
        { activeTab: 'variants', uvrVariantSelectionEnabled: true, label: 'variants tab' },
        { activeTab: 'tree', uvrVariantSelectionEnabled: false, label: 'non-UVR tree tab' }
    ]) {
        const html = ReactDOMServer.renderToStaticMarkup(
            React.createElement(HistoryTreeDrawer, {
                ...baseProps,
                activeTab: hiddenCase.activeTab,
                uvrVariantSelectionEnabled: hiddenCase.uvrVariantSelectionEnabled,
                selectedVariantId: null
            })
        )
        assert.equal(html.includes('sig-sidebar-subheader'), false, `Unexpected subheader for ${hiddenCase.label}`)
        assert.equal(html.includes('editor-parts-variants-toolbar'), false, `Unexpected toolbar for ${hiddenCase.label}`)
    }

    // 2. Active variant match vs Custom mix vs Empty namedVariants SSR
    const matchedHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(HistoryTreeDrawer, {
            ...baseProps,
            activeTab: 'tree',
            uvrVariantSelectionEnabled: true,
            selectedVariantId: 'ct_ultralight',
            canSaveCurrentVariant: false,
            onSaveCurrentVariant: undefined
        })
    )
    assert.match(matchedHtml, /<option\b(?=[^>]*\bvalue="ct_ultralight")(?=[^>]*\bselected="")[^>]*>Ultralight<\/option>/)
    assert.ok(matchedHtml.includes('title="Viewing design: Ultralight"'))
    assert.equal(matchedHtml.includes('is-custom-mix'), false)
    assert.equal(matchedHtml.includes('Custom mix'), false)
    assert.equal(matchedHtml.includes('editor-parts-variants-save-btn'), false)
    assert.equal(matchedHtml.includes('Save as Named Variant'), false)

    assert.ok(treeUvrHtml.includes('editor-parts-variants-select is-custom-mix'))
    assert.ok(treeUvrHtml.includes('title="Unsaved custom mix"'))
    assert.ok(treeUvrHtml.includes('>Custom mix</option>'))
    assert.ok(treeUvrHtml.includes('editor-parts-variants-save-btn'))
    assert.ok(treeUvrHtml.includes('>Save<'))
    assert.equal(treeUvrHtml.includes('Save as Named Variant'), false)

    const emptyVariantsHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(HistoryTreeDrawer, {
            ...baseProps,
            activeTab: 'tree',
            uvrVariantSelectionEnabled: true,
            namedVariants: [],
            selectedVariantId: null
        })
    )
    assert.ok(emptyVariantsHtml.includes('Custom mix (no saved variants)'))
    assert.match(emptyVariantsHtml, /<select[^>]*aria-label="Named variant"[^>]*disabled=""/)

    // 3. Interactive MockDOM: readOnly keeps dropdown active while hiding Save, change dispatches onSelectNamedVariant, empty disables select
    const selectedIds: string[] = []
    const valueDescriptor = Object.getOwnPropertyDescriptor(LocalMockElement.prototype, 'value')
    await withLocalMockDom(async ({ root, findButtonByText }) => {
        const renderToolbarDrawer = (overrides: {
            readOnly?: boolean
            namedVariants?: ReadonlyArray<{ id: string; name: string }>
            selectedVariantId?: string | null
            canSaveCurrentVariant?: boolean
        }) => {
            ReactDOM.render(
                React.createElement(HistoryTreeDrawer, {
                    ...baseProps,
                    activeTab: 'tree',
                    uvrVariantSelectionEnabled: true,
                    readOnly: overrides.readOnly ?? false,
                    namedVariants: overrides.namedVariants ?? namedVariants,
                    selectedVariantId: overrides.selectedVariantId ?? null,
                    canSaveCurrentVariant: overrides.canSaveCurrentVariant ?? true,
                    onSelectNamedVariant: id => selectedIds.push(id)
                }),
                root as unknown as Element
            )
        }

        // readOnly: true hides Save and Delete buttons, keeps select visible and enabled
        renderToolbarDrawer({ readOnly: true, selectedVariantId: null, canSaveCurrentVariant: true })
        assert.equal(findButtonByText('Save'), undefined)
        assert.equal(findButtonByText('Save as Named Variant'), undefined)
        const readOnlySelect = root.querySelectorAll('select').find(el => el.getAttribute('aria-label') === 'Named variant')
        assert.ok(readOnlySelect)
        assert.equal(readOnlySelect.disabled, false)

        // Dispatching change with empty value ignores, valid variant ID triggers onSelectNamedVariant
        valueDescriptor?.set?.call(readOnlySelect, '')
        readOnlySelect.dispatchEvent({
            type: 'change',
            bubbles: true,
            cancelable: true,
            preventDefault: () => {},
            stopPropagation: () => {}
        })
        assert.deepEqual(selectedIds, [])

        valueDescriptor?.set?.call(readOnlySelect, 'ct_long-range')
        readOnlySelect.dispatchEvent({
            type: 'change',
            bubbles: true,
            cancelable: true,
            preventDefault: () => {},
            stopPropagation: () => {}
        })
        assert.deepEqual(selectedIds, ['ct_long-range'])

        // Empty namedVariants disables select
        renderToolbarDrawer({ namedVariants: [], selectedVariantId: null })
        const emptySelect = root.querySelectorAll('select').find(el => el.getAttribute('aria-label') === 'Named variant')
        assert.ok(emptySelect)
        assert.equal(emptySelect.disabled, true)
        assert.equal(emptySelect.options[0]?.textContent.trim(), 'Custom mix (no saved variants)')
    })
})

test('HistoryTreeDrawer Parts Named Variants delete button confirms via ConfirmDialog, handles errors, and keeps single-line toolbar gated cleanly', async () => {
    const loader = createMockLDrawLoader()
    const scene = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(createFpvDroneUvrDocument()))
    const namedVariants = [
        { id: 'ct_ultralight', name: 'Ultralight' },
        { id: 'ct_freestyle', name: 'Freestyle' }
    ]
    const baseDrawerProps: HistoryTreeDrawerProps = {
        isOpen: true,
        activeTab: 'tree',
        onTabChange: () => {},
        operations: [],
        effectiveOperationIndex: -1,
        thumbnails: {},
        thumbnailsGenerating: false,
        versions: undefined,
        versionColors: {},
        onSelectOperation: () => {},
        graphModel: scene,
        selectedGraphPaths: [],
        onSelectGraphObject: () => {},
        uvrVariantSelectionEnabled: true,
        namedVariants,
        selectedVariantId: 'ct_ultralight',
        onSelectNamedVariant: () => {},
        onDeleteNamedVariant: () => {}
    }

    // SSR gating: shown only when !readOnly, matched variant selected, and onDeleteNamedVariant supplied
    const matchedEditableHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(HistoryTreeDrawer, baseDrawerProps)
    )
    assert.ok(matchedEditableHtml.includes('editor-parts-variants-delete-btn'))
    assert.ok(matchedEditableHtml.includes('aria-label="Delete variant Ultralight"'))
    assert.equal(matchedEditableHtml.includes('editor-parts-variants-save-btn'), false)

    const hiddenCases: Array<{ label: string; overrides: Partial<HistoryTreeDrawerProps> }> = [
        { label: 'readOnly', overrides: { readOnly: true } },
        { label: 'custom mix', overrides: { selectedVariantId: null } },
        { label: 'unknown variant id', overrides: { selectedVariantId: 'ct_missing' } },
        { label: 'missing callback', overrides: { onDeleteNamedVariant: undefined } },
        { label: 'empty variants', overrides: { namedVariants: [], selectedVariantId: null } },
        { label: 'history tab', overrides: { activeTab: 'history' } }
    ]
    for (const hiddenCase of hiddenCases) {
        const html = ReactDOMServer.renderToStaticMarkup(
            React.createElement(HistoryTreeDrawer, {
                ...baseDrawerProps,
                ...hiddenCase.overrides
            })
        )
        assert.equal(html.includes('editor-parts-variants-delete-btn'), false, `Unexpected delete button for ${hiddenCase.label}`)
    }

    // Interactive MockDOM: ConfirmDialog opens in portal, supports Cancel, Escape, error handling, confirm delete, and auto-close
    const deletedIds: string[] = []
    let shouldRejectNextDelete = false

    await withLocalMockDom(async ({ doc, root, findButtonByAriaLabel }) => {
        const renderDrawer = (overrides?: Partial<HistoryTreeDrawerProps>) => {
            ReactDOM.render(
                React.createElement(HistoryTreeDrawer, {
                    ...baseDrawerProps,
                    onDeleteNamedVariant: async variantId => {
                        if (shouldRejectNextDelete) {
                            throw new Error('Could not remove variant right now.')
                        }
                        deletedIds.push(variantId)
                    },
                    ...overrides
                }),
                root as unknown as Element
            )
        }
        const findConfirmDialog = () =>
            doc.body.querySelectorAll('div').find(
                el => el.getAttribute('role') === 'dialog' && el.className.includes('app-confirm-dialog')
            )
        const findConfirmAlert = () =>
            findConfirmDialog()?.querySelectorAll('div').find(el => el.getAttribute('role') === 'alert')
        const findDialogButtonByText = (text: string) =>
            findConfirmDialog()?.querySelectorAll('button').find(btn => btn.textContent.trim() === text)

        renderDrawer()
        const deleteTrigger = findButtonByAriaLabel('Delete variant Ultralight')
        assert.ok(deleteTrigger)
        deleteTrigger.click()
        await flushReactEffects()

        // ConfirmDialog renders in portal with variant subtitle and Cancel/Delete buttons; toolbar stays mounted
        assert.ok(findButtonByAriaLabel('Delete variant Ultralight'))
        assert.equal(root.querySelectorAll('div').some(el => el.getAttribute('role') === 'dialog'), false)
        const dialog = findConfirmDialog()
        assert.ok(dialog)
        assert.ok(dialog.textContent.includes('Delete named variant?'))
        assert.ok(dialog.textContent.includes('Ultralight'))

        // Cancel closes dialog without invoking onDeleteNamedVariant
        const cancelBtn = findDialogButtonByText('Cancel')
        assert.ok(cancelBtn)
        cancelBtn.click()
        await flushReactEffects()
        assert.equal(findConfirmDialog(), undefined)
        assert.deepEqual(deletedIds, [])

        // Escape closes dialog without invoking onDeleteNamedVariant
        findButtonByAriaLabel('Delete variant Ultralight')?.click()
        await flushReactEffects()
        assert.ok(findConfirmDialog())
        doc.dispatchEvent({
            type: 'keydown',
            key: 'Escape',
            bubbles: true,
            cancelable: true,
            preventDefault: () => {},
            stopPropagation: () => {}
        })
        await flushReactEffects()
        assert.equal(findConfirmDialog(), undefined)
        assert.deepEqual(deletedIds, [])

        // Rejected delete surfaces error alert and keeps dialog open
        findButtonByAriaLabel('Delete variant Ultralight')?.click()
        await flushReactEffects()
        shouldRejectNextDelete = true
        findDialogButtonByText('Delete')?.click()
        await flushReactEffects()
        const alertEl = findConfirmAlert()
        assert.ok(alertEl)
        assert.ok(alertEl.textContent.includes('Could not remove variant right now.'))
        assert.ok(findConfirmDialog())
        assert.deepEqual(deletedIds, [])

        // Confirming delete invokes callback with variantId and closes dialog
        shouldRejectNextDelete = false
        findDialogButtonByText('Delete')?.click()
        await flushReactEffects()
        assert.deepEqual(deletedIds, ['ct_ultralight'])
        assert.equal(findConfirmDialog(), undefined)

        // Switching selectedVariantId to null (or switching tab) auto-closes an open ConfirmDialog
        findButtonByAriaLabel('Delete variant Ultralight')?.click()
        await flushReactEffects()
        assert.ok(findConfirmDialog())
        renderDrawer({ selectedVariantId: null })
        await flushReactEffects()
        assert.equal(findConfirmDialog(), undefined)
        assert.equal(findButtonByAriaLabel('Delete variant Ultralight'), undefined)

        renderDrawer({ selectedVariantId: 'ct_freestyle' })
        await flushReactEffects()
        findButtonByAriaLabel('Delete variant Freestyle')?.click()
        await flushReactEffects()
        assert.ok(findConfirmDialog())
        renderDrawer({ activeTab: 'history' })
        await flushReactEffects()
        assert.equal(findConfirmDialog(), undefined)
    })
})

test('ModelGraph context-sensitive Add Node modal filters options by clicked parent and auto-adjusts kind on parent change', async () => {
    const loader = createMockLDrawLoader()
    const scene = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(createExtendedDroneDoc()))
    const noop = (): void => undefined
    const valueDescriptor = Object.getOwnPropertyDescriptor(LocalMockElement.prototype, 'value')

    await withLocalMockDom(async ({ doc, root, findButtonByAriaLabel }) => {
        ReactDOM.render(
            React.createElement(ModelGraph, {
                model: scene,
                onInsertNode: noop,
                onInsertConstraint: noop
            }),
            root as unknown as Element
        )

        const readDialogRadios = (dialog: LocalMockElement) =>
            dialog.querySelectorAll('button')
                .filter(btn => btn.getAttribute('role') === 'radio')
                .map(btn => ({
                    label: btn.textContent.trim(),
                    checked: btn.getAttribute('aria-checked') === 'true'
                }))

        // 1. Open on Flight Controller (choice-mandatory): excludes Choice Option & Custom Formula
        const addUnderMandatoryBtn = findButtonByAriaLabel('Add child node under Flight Controller')
        assert.ok(addUnderMandatoryBtn)
        addUnderMandatoryBtn.click()

        let dialog = doc.body.querySelectorAll('form').find(el => el.getAttribute('role') === 'dialog')
        assert.ok(dialog)
        const mandatoryRadios = readDialogRadios(dialog)
        assert.equal(mandatoryRadios.some(r => r.label === 'Choice Option'), false)
        assert.equal(mandatoryRadios.some(r => r.label === 'Custom Formula'), false)
        assert.equal(mandatoryRadios.some(r => r.label === 'Required Feature'), true)

        // Select Brick Group -> parent dropdown includes Build Root & Fc Board (pt_fc_board.ldr)
        const brickGroupChip = dialog.querySelectorAll('button').find(
            btn => btn.getAttribute('role') === 'radio' && btn.textContent.trim() === 'Brick Group'
        )
        assert.ok(brickGroupChip)
        brickGroupChip.click()

        const parentSelect = dialog.querySelectorAll('select').find(
            el => el.getAttribute('id') === 'model-graph-insert-parent'
        )
        assert.ok(parentSelect)
        assert.ok(parentSelect.options.some(opt => opt.value === '__ROOT__'))
        assert.ok(parentSelect.options.some(opt => opt.value === 'pt_fc_board.ldr'))

        // Changing parent to Build Root reveals Custom Formula while keeping Choice Option hidden
        valueDescriptor?.set?.call(parentSelect, '__ROOT__')
        parentSelect.dispatchEvent({
            type: 'change',
            bubbles: true,
            cancelable: true,
            preventDefault: () => {},
            stopPropagation: () => {}
        })
        const rootRadios = readDialogRadios(dialog)
        assert.equal(rootRadios.some(r => r.label === 'Choice Option'), false)
        assert.equal(rootRadios.some(r => r.label === 'Custom Formula'), true)

        // Changing parent to Brick Group (pt_fc_board.ldr) narrows options strictly to Component & Brick Group
        valueDescriptor?.set?.call(parentSelect, 'pt_fc_board.ldr')
        parentSelect.dispatchEvent({
            type: 'change',
            bubbles: true,
            cancelable: true,
            preventDefault: () => {},
            stopPropagation: () => {}
        })
        const groupRadios = readDialogRadios(dialog)
        assert.deepEqual(groupRadios.map(r => r.label), ['Component', 'Brick Group'])
        assert.equal(groupRadios.find(r => r.label === 'Brick Group')?.checked, true)

        dialog.querySelectorAll('button').find(btn => btn.textContent.trim() === 'Cancel')?.click()
        assert.equal(doc.body.querySelectorAll('form').length, 0)

        // 2. Re-open on Frame Size (choice-xor): auto-switches previous Brick Group kind -> Choice Option & excludes Build Root
        const addUnderXorBtn = findButtonByAriaLabel('Add child node under Frame Size')
        assert.ok(addUnderXorBtn)
        addUnderXorBtn.click()

        dialog = doc.body.querySelectorAll('form').find(el => el.getAttribute('role') === 'dialog')
        assert.ok(dialog)
        const xorRadios = readDialogRadios(dialog)
        assert.deepEqual(xorRadios.map(r => r.label), ['Choice Option', 'Requires Rule', 'Excludes Rule'])
        assert.equal(xorRadios.find(r => r.label === 'Choice Option')?.checked, true)

        const xorParentSelect = dialog.querySelectorAll('select').find(
            el => el.getAttribute('id') === 'model-graph-insert-parent'
        )
        assert.ok(xorParentSelect)
        assert.equal(xorParentSelect.options.some(opt => opt.value === '__ROOT__'), false)

        dialog.querySelectorAll('button').find(btn => btn.textContent.trim() === 'Cancel')?.click()
        assert.equal(doc.body.querySelectorAll('form').length, 0)

        // 3. Re-open on Fc Board (group): auto-switches Choice Option -> Component & hides Features/Rules
        const addUnderGroupBtn = findButtonByAriaLabel('Add child node under Fc Board')
        assert.ok(addUnderGroupBtn)
        addUnderGroupBtn.click()

        dialog = doc.body.querySelectorAll('form').find(el => el.getAttribute('role') === 'dialog')
        assert.ok(dialog)
        const brickGroupRadios = readDialogRadios(dialog)
        assert.deepEqual(brickGroupRadios.map(r => r.label), ['Component', 'Brick Group'])
        assert.equal(brickGroupRadios.find(r => r.label === 'Component')?.checked, true)
    })
})

test('applyModelGraphNodeUpdate handles renaming, presence/logic switches, ID propagation, no-op, and category guards', () => {
    const base = createExtendedDroneDoc()
    const withComp = insertUvrHierarchyNode(base, {
        kind: 'component',
        name: 'Arm Assembly',
        parentSubmodelName: 'ft_mc_flight_controller.ldr'
    }, () => 'comp-arm').document

    // 1. Rename pt_* brick group
    const brickRename = applyModelGraphNodeUpdate(withComp, {
        submodelName: 'pt_fc_board.ldr',
        nodeKind: 'group',
        name: 'Power Board',
        kind: 'group-brick'
    })
    assert.equal(brickRename.changed, true)
    assert.equal(brickRename.previousSubmodelName, 'pt_fc_board.ldr')
    assert.equal(brickRename.submodelName, 'pt_Power_Board.ldr')
    assert.ok(brickRename.document.submodels.some(s => s.name === 'pt_Power_Board.ldr'))
    assert.equal(brickRename.document.submodels.some(s => s.name === 'pt_fc_board.ldr'), false)
    const fcSubAfterBrickRename = brickRename.document.submodels.find(s => s.name === 'ft_mc_flight_controller.ldr')
    assert.ok(fcSubAfterBrickRename?.parts.some(p => p.submodel === 'pt_Power_Board.ldr'))

    // 2. Rename plain .ldr component
    const insertedCompSub = withComp.submodels.find(s => /arm_assembly/i.test(s.name))
    assert.ok(insertedCompSub)
    const compRename = applyModelGraphNodeUpdate(brickRename.document, {
        submodelName: insertedCompSub.name,
        nodeKind: 'submodel',
        name: 'Wing Assembly',
        kind: 'component'
    })
    assert.equal(compRename.changed, true)
    assert.equal(compRename.submodelName, 'Wing_Assembly.ldr')
    assert.ok(compRename.document.submodels.some(s => s.name === 'Wing_Assembly.ldr'))
    assert.equal(compRename.document.submodels.some(s => s.name === insertedCompSub.name), false)

    // 3. Rename choice ft_c_* propagates ID into ct_* configs, local REQ/EXCL, and global ft_cst_*
    const choiceRename = applyModelGraphNodeUpdate(compRename.document, {
        submodelName: 'ft_c_frame_small (EXCL: ft_c_batt_large, ft_c_prop_large) (REQ: ft_c_cover_small).ldr',
        nodeKind: 'choice',
        name: 'Mini Frame',
        kind: 'feature-choice'
    })
    assert.equal(choiceRename.changed, true)
    assert.equal(choiceRename.previousCanonicalId, 'ft_c_frame_small')
    assert.equal(choiceRename.canonicalId, 'ft_c_Mini_Frame')
    assert.ok(choiceRename.submodelName.startsWith('ft_c_Mini_Frame '))
    assert.ok(choiceRename.document.submodels.some(s => s.name.includes('ct_ultralight') && s.name.includes('ft_c_Mini_Frame')))
    assert.ok(choiceRename.document.submodels.some(s => s.name.includes('ct_ultralight') && !s.name.includes('ft_c_frame_small')))
    assert.ok(choiceRename.document.submodels.some(s => s.name.startsWith('ft_c_cover_small (REQ: ft_c_Mini_Frame)')))
    assert.ok(choiceRename.document.submodels.some(s => s.name.startsWith('ft_cst_small_clearance') && s.name.includes('ft_c_Mini_Frame')))
    const parsedAfterChoiceRename = parseUvrModel(choiceRename.document)
    assert.ok(parsedAfterChoiceRename.features['ft_c_Mini_Frame'])
    assert.equal(Boolean(parsedAfterChoiceRename.features['ft_c_frame_small']), false)

    // 4. Concrete feature presence toggle: ft_mc_* <-> ft_oc_*
    const toOptional = applyModelGraphNodeUpdate(choiceRename.document, {
        submodelName: 'ft_mc_flight_controller.ldr',
        nodeKind: 'choice-mandatory',
        name: 'Flight Controller',
        kind: 'feature-optional',
        presence: 'optional'
    })
    assert.equal(toOptional.changed, true)
    assert.equal(toOptional.submodelName, 'ft_oc_flight_controller.ldr')
    assert.equal(toOptional.canonicalId, 'ft_oc_flight_controller')

    const backToMandatory = applyModelGraphNodeUpdate(toOptional.document, {
        submodelName: 'ft_oc_flight_controller.ldr',
        nodeKind: 'choice-optional',
        name: 'Flight Controller',
        kind: 'feature-mandatory',
        presence: 'mandatory'
    })
    assert.equal(backToMandatory.changed, true)
    assert.equal(backToMandatory.submodelName, 'ft_mc_flight_controller.ldr')
    assert.equal(backToMandatory.canonicalId, 'ft_mc_flight_controller')

    // 5. Group logic + presence switch: ft_ma_xor_* <-> ft_oa_or_*
    const xorToOrOptional = applyModelGraphNodeUpdate(backToMandatory.document, {
        submodelName: 'ft_ma_xor_frame_size.ldr',
        nodeKind: 'choice-xor',
        name: 'Chassis Size',
        kind: 'group-or',
        presence: 'optional'
    })
    assert.equal(xorToOrOptional.changed, true)
    assert.equal(xorToOrOptional.submodelName, 'ft_oa_or_Chassis_Size.ldr')

    const orToXorMandatory = applyModelGraphNodeUpdate(xorToOrOptional.document, {
        submodelName: 'ft_oa_or_Chassis_Size.ldr',
        nodeKind: 'choice-or',
        name: 'Chassis Size',
        kind: 'group-xor',
        presence: 'mandatory'
    })
    assert.equal(orToXorMandatory.changed, true)
    assert.equal(orToXorMandatory.submodelName, 'ft_ma_xor_Chassis_Size.ldr')

    // 6. No-op when nothing changes
    const noOp = applyModelGraphNodeUpdate(orToXorMandatory.document, {
        submodelName: 'ft_ma_xor_Chassis_Size.ldr',
        nodeKind: 'choice-xor',
        name: 'Chassis Size',
        kind: 'group-xor',
        presence: 'mandatory'
    })
    assert.equal(noOp.changed, false)
    assert.equal(noOp.submodelName, 'ft_ma_xor_Chassis_Size.ldr')

    // 7. Disallowed category switches are safely ignored
    const guardBrick = applyModelGraphNodeUpdate(withComp, {
        submodelName: 'pt_fc_board.ldr',
        nodeKind: 'group',
        name: 'Fc Board',
        kind: 'feature-mandatory',
        presence: 'mandatory'
    })
    assert.equal(guardBrick.changed, false)
    assert.equal(guardBrick.submodelName, 'pt_fc_board.ldr')

    const guardConcrete = applyModelGraphNodeUpdate(withComp, {
        submodelName: 'ft_mc_flight_controller.ldr',
        nodeKind: 'choice-mandatory',
        name: 'Flight Controller',
        kind: 'group-xor',
        presence: 'optional'
    })
    assert.ok(guardConcrete.submodelName.startsWith('ft_oc_'))
    assert.equal(guardConcrete.submodelName.includes('_xor_'), false)

    const guardDerivedChoice = applyModelGraphNodeUpdate(withComp, {
        submodelName: 'ft_c_frame_small (EXCL: ft_c_batt_large, ft_c_prop_large) (REQ: ft_c_cover_small).ldr',
        nodeKind: 'choice',
        name: 'Frame Small',
        kind: 'feature-optional',
        presence: 'optional'
    })
    assert.equal(guardDerivedChoice.changed, false)
    assert.ok(guardDerivedChoice.submodelName.startsWith('ft_c_frame_small '))
})

test('ModelGraph Edit Node modal renders edit triggers safely, opens via button or dblclick, and submits typed updates', async () => {
    const loader = createMockLDrawLoader()
    const base = createExtendedDroneDoc()
    const withComp = insertUvrHierarchyNode(base, {
        kind: 'component',
        name: 'Arm Assembly',
        parentSubmodelName: 'ft_mc_flight_controller.ldr'
    }, () => 'comp-arm').document
    const scene = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(withComp))
    const noop = (): void => undefined

    // SSR: edit buttons render for editable nodes when onUpdateNode is set, suppressed for root/constraints/readOnly/missing handler
    const editableHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraph, {
            model: scene,
            onUpdateNode: noop,
            onUpdateConstraint: noop
        })
    )
    assert.ok(editableHtml.includes('model-graph-row-edit-btn'))
    assert.ok(editableHtml.includes('aria-label="Edit node Flight Controller"'))
    assert.ok(editableHtml.includes('aria-label="Edit node Frame Size"'))
    assert.ok(editableHtml.includes('aria-label="Edit node Frame Small"'))
    assert.ok(editableHtml.includes('aria-label="Edit node Fc Board"'))
    assert.ok(editableHtml.includes('aria-label="Edit node Arm Assembly"'))
    assert.equal(editableHtml.includes('aria-label="Edit node Model"'), false)
    assert.equal(editableHtml.includes('aria-label="Edit node Lift Rule"'), false)

    const readOnlyHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraph, {
            model: scene,
            readOnly: true,
            onUpdateNode: noop
        })
    )
    assert.equal(readOnlyHtml.includes('model-graph-row-edit-btn'), false)

    const noHandlerHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraph, {
            model: scene
        })
    )
    assert.equal(noHandlerHtml.includes('model-graph-row-edit-btn'), false)

    const updates: ModelGraphUpdateNodeRequest[] = []
    const valueDescriptor = Object.getOwnPropertyDescriptor(LocalMockElement.prototype, 'value')

    await withLocalMockDom(async ({ doc, root, findButtonByAriaLabel, findButtonByText }) => {
        ReactDOM.render(
            React.createElement(ModelGraph, {
                model: scene,
                onUpdateNode: req => {
                    updates.push(req)
                },
                onUpdateConstraint: noop
            }),
            root as unknown as Element
        )

        const setControlValue = (el: LocalMockElement, nextValue: string, eventType: 'keyup' | 'change') => {
            if (eventType === 'keyup') {
                el.focus()
                el.dispatchEvent({
                    type: 'focusin',
                    bubbles: true,
                    cancelable: true,
                    preventDefault: () => {},
                    stopPropagation: () => {}
                })
                valueDescriptor?.set?.call(el, nextValue)
                el.dispatchEvent({
                    type: 'keyup',
                    bubbles: true,
                    cancelable: true,
                    preventDefault: () => {},
                    stopPropagation: () => {}
                })
                el.dispatchEvent({
                    type: 'focusout',
                    bubbles: true,
                    cancelable: true,
                    preventDefault: () => {},
                    stopPropagation: () => {}
                })
                return
            }
            valueDescriptor?.set?.call(el, nextValue)
            el.dispatchEvent({
                type: 'change',
                bubbles: true,
                cancelable: true,
                preventDefault: () => {},
                stopPropagation: () => {}
            })
        }

        // 1. Brick group (Fc Board): Name only, static type badge, no radiogroup/presence/logic/parent select
        const editBrickGroupBtn = findButtonByAriaLabel('Edit node Fc Board')
        assert.ok(editBrickGroupBtn)
        editBrickGroupBtn.click()

        let dialog = doc.body.querySelectorAll('form').find(el => el.getAttribute('role') === 'dialog')
        assert.ok(dialog)
        assert.ok(dialog.textContent.includes('Edit Node'))
        assert.ok(dialog.textContent.includes('Save Changes'))
        assert.equal(dialog.querySelectorAll('div').some(el => el.getAttribute('role') === 'radiogroup'), false)
        assert.ok(dialog.querySelectorAll('div').some(el => el.className.includes('model-graph-edit-type-badge') && el.textContent.includes('Brick Group')))
        assert.equal(dialog.querySelectorAll('select').length, 0)

        const nameInput1 = dialog.querySelectorAll('input').find(el => el.getAttribute('id') === 'model-graph-insert-name')
        assert.ok(nameInput1)
        assert.equal(nameInput1.value, 'Fc Board')
        setControlValue(nameInput1, 'Power Board', 'keyup')
        dialog.dispatchEvent({ type: 'submit', bubbles: true, cancelable: true, preventDefault: () => {}, stopPropagation: () => {} })
        await Promise.resolve()

        assert.deepEqual(updates[0], {
            submodelName: 'pt_fc_board.ldr',
            nodeKind: 'group',
            name: 'Power Board',
            kind: 'group-brick'
        })
        assert.equal(doc.body.querySelectorAll('form').length, 0)

        // 2. Component & derived Choice Option: Name only, no Presence/Selection mode
        const editCompBtn = findButtonByAriaLabel('Edit node Arm Assembly')
        assert.ok(editCompBtn)
        editCompBtn.click()
        dialog = doc.body.querySelectorAll('form').find(el => el.getAttribute('role') === 'dialog')
        assert.ok(dialog)
        assert.ok(dialog.querySelectorAll('div').some(el => el.className.includes('model-graph-edit-type-badge') && el.textContent.includes('Component')))
        assert.equal(dialog.querySelectorAll('select').length, 0)
        dialog.querySelectorAll('button').find(btn => btn.textContent.trim() === 'Cancel')?.click()
        assert.equal(doc.body.querySelectorAll('form').length, 0)

        const editChoiceBtn = findButtonByAriaLabel('Edit node Frame Small')
        assert.ok(editChoiceBtn)
        editChoiceBtn.click()
        dialog = doc.body.querySelectorAll('form').find(el => el.getAttribute('role') === 'dialog')
        assert.ok(dialog)
        assert.ok(dialog.querySelectorAll('div').some(el => el.className.includes('model-graph-edit-type-badge') && el.textContent.includes('Choice Option')))
        assert.equal(dialog.querySelectorAll('select').length, 0)
        dialog.querySelectorAll('button').find(btn => btn.textContent.trim() === 'Cancel')?.click()
        assert.equal(doc.body.querySelectorAll('form').length, 0)

        // 3. Double-click on concrete mandatory feature opens Edit Node with Name + Feature presence (Always included -> Optional)
        const fcNodeBtn = findButtonByText('Flight Controller')
        assert.ok(fcNodeBtn)
        fcNodeBtn.dispatchEvent({
            type: 'dblclick',
            bubbles: true,
            cancelable: true,
            preventDefault: () => {},
            stopPropagation: () => {}
        })

        dialog = doc.body.querySelectorAll('form').find(el => el.getAttribute('role') === 'dialog')
        assert.ok(dialog)
        assert.ok(dialog.textContent.includes('Edit Node'))
        assert.ok(dialog.querySelectorAll('div').some(el => el.className.includes('model-graph-edit-type-badge') && el.textContent.includes('Required Feature')))
        const presenceSelect = dialog.querySelectorAll('select').find(el => el.getAttribute('aria-label') === 'Feature presence')
        assert.ok(presenceSelect)
        assert.equal(presenceSelect.value, 'mandatory')
        assert.equal(dialog.querySelectorAll('select').some(el => el.getAttribute('id') === 'model-graph-edit-group-logic'), false)
        assert.equal(dialog.querySelectorAll('select').some(el => el.getAttribute('id') === 'model-graph-insert-parent'), false)

        setControlValue(presenceSelect, 'optional', 'change')
        dialog.dispatchEvent({ type: 'submit', bubbles: true, cancelable: true, preventDefault: () => {}, stopPropagation: () => {} })
        await Promise.resolve()

        assert.deepEqual(updates[1], {
            submodelName: 'ft_mc_flight_controller.ldr',
            nodeKind: 'choice-mandatory',
            name: 'Flight Controller',
            kind: 'feature-optional',
            presence: 'optional'
        })
        assert.equal(doc.body.querySelectorAll('form').length, 0)

        // 4. Variant group (Frame Size): Name + Selection mode (Pick 1 -> Pick 1+) + Group presence
        const editXorBtn = findButtonByAriaLabel('Edit node Frame Size')
        assert.ok(editXorBtn)
        editXorBtn.click()

        dialog = doc.body.querySelectorAll('form').find(el => el.getAttribute('role') === 'dialog')
        assert.ok(dialog)
        const nameInput4 = dialog.querySelectorAll('input').find(el => el.getAttribute('id') === 'model-graph-insert-name')
        const logicSelect = dialog.querySelectorAll('select').find(el => el.getAttribute('id') === 'model-graph-edit-group-logic')
        const groupPresenceSelect = dialog.querySelectorAll('select').find(el => el.getAttribute('aria-label') === 'Group presence')
        assert.ok(nameInput4)
        assert.ok(logicSelect)
        assert.ok(groupPresenceSelect)
        assert.equal(logicSelect.value, 'group-xor')
        assert.equal(groupPresenceSelect.value, 'mandatory')

        setControlValue(nameInput4, 'Chassis Size', 'keyup')
        setControlValue(logicSelect, 'group-or', 'change')
        setControlValue(groupPresenceSelect, 'optional', 'change')
        dialog.dispatchEvent({ type: 'submit', bubbles: true, cancelable: true, preventDefault: () => {}, stopPropagation: () => {} })
        await Promise.resolve()

        assert.deepEqual(updates[2], {
            submodelName: 'ft_ma_xor_frame_size.ldr',
            nodeKind: 'choice-xor',
            name: 'Chassis Size',
            kind: 'group-or',
            presence: 'optional'
        })
        assert.equal(doc.body.querySelectorAll('form').length, 0)

        // 5. readOnly suppresses dblclick opening Edit Node
        ReactDOM.render(
            React.createElement(ModelGraph, {
                model: scene,
                readOnly: true,
                onUpdateNode: req => {
                    updates.push(req)
                }
            }),
            root as unknown as Element
        )
        const roNodeBtn = findButtonByText('Flight Controller')
        assert.ok(roNodeBtn)
        roNodeBtn.dispatchEvent({
            type: 'dblclick',
            bubbles: true,
            cancelable: true,
            preventDefault: () => {},
            stopPropagation: () => {}
        })
        assert.equal(doc.body.querySelectorAll('form').length, 0)
        assert.equal(updates.length, 3)
    })
})

function getAllModelGraphRows(root: LocalMockElement): LocalMockElement[] {
    return root.querySelectorAll('div').filter(el => el.className.split(/\s+/).includes('model-graph-row'))
}

function findModelGraphRowByText(root: LocalMockElement, text: string): LocalMockElement | undefined {
    return getAllModelGraphRows(root).find(row => row.textContent.includes(text))
}

async function flushReactEffects(): Promise<void> {
    await new Promise(resolve => setTimeout(resolve, 10))
    await new Promise(resolve => setTimeout(resolve, 10))
}

test('ModelGraph revealInsertedNode expands nested UVR ancestors and previously empty groups on brick insert, scrolls once, and preserves manual collapse', async () => {
    const loader = createMockLDrawLoader()
    const baseDoc = createFpvDroneUvrDocument()
    const baseWithEmptyGroup = insertUvrHierarchyNode(baseDoc, {
        kind: 'group-brick',
        name: 'Empty Group',
        parentSubmodelName: 'ft_mc_flight_controller.ldr'
    }, () => 'pt-empty-group-ref').document
    const initialScene = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(baseWithEmptyGroup))

    const docWithBrickInEmpty: CustomLDrawDocument = {
        ...baseWithEmptyGroup,
        submodels: baseWithEmptyGroup.submodels.map(sub => (
            sub.name === 'pt_Empty_Group.ldr'
                ? {
                    ...sub,
                    parts: [
                        ...sub.parts,
                        {
                            id: 'brick-in-empty',
                            name: '3005.dat',
                            color: '4',
                            position: { x: 0, y: 0, z: 0 },
                            orientation: [...IDENTITY_ORIENTATION_16]
                        }
                    ]
                }
                : sub
        ))
    }
    const sceneWithEmptyBrick = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(docWithBrickInEmpty))

    const docWithNestedBrick: CustomLDrawDocument = {
        ...docWithBrickInEmpty,
        submodels: docWithBrickInEmpty.submodels.map(sub => (
            sub.name === 'pt_fc_board.ldr'
                ? {
                    ...sub,
                    parts: [
                        ...sub.parts,
                        {
                            id: 'brick-in-fc-board',
                            name: '3811.dat',
                            color: '1',
                            position: { x: 0, y: 0, z: 0 },
                            orientation: [...IDENTITY_ORIENTATION_16]
                        }
                    ]
                }
                : sub
        ))
    }
    const sceneWithNestedBrick = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(docWithNestedBrick))

    await withLocalMockDom(async ({ root, findButtonByAriaLabel }) => {
        // 1. Initial mount: Fc Board is collapsed as leaf group; Empty Group has no bricks yet
        ReactDOM.render(React.createElement(ModelGraph, { model: initialScene }), root as unknown as Element)
        await flushReactEffects()
        assert.equal(findButtonByAriaLabel('Expand Fc Board')?.getAttribute('aria-expanded'), 'false')
        assert.equal(findButtonByAriaLabel('Expand Empty Group'), undefined)
        assert.equal(root.textContent.includes('1×1 Brick'), false)

        // 2. Insert first brick into previously empty group -> flips to leaf group, stays expanded, and scrolls once
        ReactDOM.render(
            React.createElement(ModelGraph, {
                model: sceneWithEmptyBrick,
                revealInsertedNode: { partId: 'brick-in-empty', submodelName: 'pt_Empty_Group.ldr', nonce: 1 }
            }),
            root as unknown as Element
        )
        await flushReactEffects()
        assert.equal(findButtonByAriaLabel('Collapse Empty Group')?.getAttribute('aria-expanded'), 'true')
        const emptyBrickRow = findModelGraphRowByText(root, '1×1 Brick')
        assert.ok(emptyBrickRow)
        assert.deepEqual(emptyBrickRow.scrollIntoViewCalls, [{ block: 'nearest' }])
        assert.equal(
            getAllModelGraphRows(root).reduce((sum, row) => sum + row.scrollIntoViewCalls.length, 0),
            1
        )

        // 3. Re-render with same nonce does not re-scroll
        ReactDOM.render(
            React.createElement(ModelGraph, {
                model: sceneWithEmptyBrick,
                revealInsertedNode: { partId: 'brick-in-empty', submodelName: 'pt_Empty_Group.ldr', nonce: 1 }
            }),
            root as unknown as Element
        )
        await flushReactEffects()
        assert.equal(emptyBrickRow.scrollIntoViewCalls.length, 1)

        // 4. Manual collapse & re-expand after reveal must not trigger another scrollIntoView
        const collapseEmptyBtn = findButtonByAriaLabel('Collapse Empty Group')
        assert.ok(collapseEmptyBtn)
        collapseEmptyBtn.click()
        await flushReactEffects()
        assert.equal(findButtonByAriaLabel('Expand Empty Group')?.getAttribute('aria-expanded'), 'false')
        assert.equal(findModelGraphRowByText(root, '1×1 Brick'), undefined)
        for (const row of getAllModelGraphRows(root)) {
            row.scrollIntoViewCalls.length = 0
        }

        const expandEmptyBtn = findButtonByAriaLabel('Expand Empty Group')
        assert.ok(expandEmptyBtn)
        expandEmptyBtn.click()
        await flushReactEffects()
        const reExpandedBrickRow = findModelGraphRowByText(root, '1×1 Brick')
        assert.ok(reExpandedBrickRow)
        assert.equal(reExpandedBrickRow.scrollIntoViewCalls.length, 0)

        // 5. Collapse ancestor Flight Controller, then insert brick into deeply nested Fc Board (nonce 2) -> expands all ancestors and scrolls once
        const collapseFcParentBtn = findButtonByAriaLabel('Collapse Flight Controller')
        assert.ok(collapseFcParentBtn)
        collapseFcParentBtn.click()
        await flushReactEffects()
        assert.equal(findButtonByAriaLabel('Expand Flight Controller')?.getAttribute('aria-expanded'), 'false')

        ReactDOM.render(
            React.createElement(ModelGraph, {
                model: sceneWithNestedBrick,
                revealInsertedNode: { partId: 'brick-in-fc-board', submodelName: 'pt_fc_board.ldr', nonce: 2 }
            }),
            root as unknown as Element
        )
        await flushReactEffects()
        assert.equal(findButtonByAriaLabel('Collapse Flight Controller')?.getAttribute('aria-expanded'), 'true')
        assert.equal(findButtonByAriaLabel('Collapse Fc Board')?.getAttribute('aria-expanded'), 'true')
        const nestedBrickRow = findModelGraphRowByText(root, '32×32 Baseplate')
        assert.ok(nestedBrickRow)
        assert.deepEqual(nestedBrickRow.scrollIntoViewCalls, [{ block: 'nearest' }])
    })
})

test('HistoryTreeDrawer activates Parts tab, expands non-UVR submodels, and scrolls to inserted brick on tab switch or drawer open', async () => {
    const loader = createMockLDrawLoader()
    const nonUvrDoc: CustomLDrawDocument = {
        version: 2,
        parts: [
            {
                id: 'asm-ref',
                name: 'assembly.ldr',
                submodel: 'assembly.ldr',
                color: '16',
                position: { x: 0, y: 0, z: 0 },
                orientation: [...IDENTITY_ORIENTATION_16]
            }
        ],
        submodels: [
            {
                name: 'assembly.ldr',
                parts: [
                    {
                        id: 'sub-leaf-ref',
                        name: 'sub_leaf.ldr',
                        submodel: 'sub_leaf.ldr',
                        color: '16',
                        position: { x: 0, y: 0, z: 0 },
                        orientation: [...IDENTITY_ORIENTATION_16]
                    }
                ]
            },
            {
                name: 'sub_leaf.ldr',
                parts: [
                    {
                        id: 'non-uvr-existing',
                        name: '3001.dat',
                        color: '4',
                        position: { x: 0, y: 0, z: 0 },
                        orientation: [...IDENTITY_ORIENTATION_16]
                    },
                    {
                        id: 'non-uvr-new-brick',
                        name: '3024.dat',
                        color: '14',
                        position: { x: 20, y: 0, z: 0 },
                        orientation: [...IDENTITY_ORIENTATION_16]
                    }
                ]
            }
        ]
    }
    const nonUvrScene = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(nonUvrDoc))

    const renderDrawer = (
        root: LocalMockElement,
        props: {
            isOpen: boolean
            activeTab: string
            revealInsertedNode: ModelGraphRevealTarget | null
        }
    ) => {
        ReactDOM.render(
            React.createElement(HistoryTreeDrawer, {
                isOpen: props.isOpen,
                docked: true,
                activeTab: props.activeTab,
                onTabChange: () => {},
                operations: [],
                effectiveOperationIndex: -1,
                thumbnails: {},
                thumbnailsGenerating: false,
                versions: [],
                versionColors: {},
                onSelectOperation: () => {},
                graphModel: nonUvrScene,
                selectedGraphPaths: [],
                onSelectGraphObject: () => {},
                revealInsertedNode: props.revealInsertedNode
            }),
            root as unknown as Element
        )
    }

    // 1. Tab switch from Steps ('history') -> Parts ('tree') mounts ModelGraph with expanded non-UVR ancestors and scrolls once
    await withLocalMockDom(async ({ root, findButtonByAriaLabel }) => {
        renderDrawer(root, { isOpen: true, activeTab: 'history', revealInsertedNode: null })
        await flushReactEffects()

        const stepsTabBtn = root.querySelectorAll('button').find(b => b.getAttribute('id') === 'editor-inspector-tab-history')
        const partsTabBtn = root.querySelectorAll('button').find(b => b.getAttribute('id') === 'editor-inspector-tab-tree')
        assert.equal(stepsTabBtn?.getAttribute('aria-selected'), 'true')
        assert.equal(partsTabBtn?.getAttribute('aria-selected'), 'false')
        assert.equal(getAllModelGraphRows(root).length, 0)

        renderDrawer(root, {
            isOpen: true,
            activeTab: 'tree',
            revealInsertedNode: { partId: 'non-uvr-new-brick', submodelName: 'sub_leaf.ldr', nonce: 1 }
        })
        await flushReactEffects()

        assert.equal(partsTabBtn?.getAttribute('aria-selected'), 'true')
        assert.equal(findButtonByAriaLabel('Collapse Assembly')?.getAttribute('aria-expanded'), 'true')
        assert.equal(findButtonByAriaLabel('Collapse Sub Leaf')?.getAttribute('aria-expanded'), 'true')
        const plateRow = findModelGraphRowByText(root, '1×1 Plate')
        assert.ok(plateRow)
        assert.deepEqual(plateRow.scrollIntoViewCalls, [{ block: 'nearest' }])
        assert.equal(
            getAllModelGraphRows(root).reduce((sum, row) => sum + row.scrollIntoViewCalls.length, 0),
            1
        )
    })

    // 2. Closed docked drawer (isOpen: false -> true) defers scroll until drawer becomes visible
    await withLocalMockDom(async ({ root, findButtonByAriaLabel }) => {
        renderDrawer(root, {
            isOpen: false,
            activeTab: 'tree',
            revealInsertedNode: { partId: 'non-uvr-new-brick', submodelName: 'sub_leaf.ldr', nonce: 2 }
        })
        await flushReactEffects()

        assert.equal(findButtonByAriaLabel('Collapse Assembly')?.getAttribute('aria-expanded'), 'true')
        assert.equal(findButtonByAriaLabel('Collapse Sub Leaf')?.getAttribute('aria-expanded'), 'true')
        const hiddenPlateRow = findModelGraphRowByText(root, '1×1 Plate')
        assert.ok(hiddenPlateRow)
        assert.equal(hiddenPlateRow.scrollIntoViewCalls.length, 0)

        renderDrawer(root, {
            isOpen: true,
            activeTab: 'tree',
            revealInsertedNode: { partId: 'non-uvr-new-brick', submodelName: 'sub_leaf.ldr', nonce: 2 }
        })
        await flushReactEffects()
        assert.deepEqual(hiddenPlateRow.scrollIntoViewCalls, [{ block: 'nearest' }])
    })
})

test('ModelGraphInsertDialog component insert into collapsed or previously empty parent expands ancestors and scrolls to new component', async () => {
    const loader = createMockLDrawLoader()
    const baseDoc = insertUvrHierarchyNode(createExtendedDroneDoc(), {
        kind: 'group-brick',
        name: 'Empty Dock',
        parentSubmodelName: 'ft_mc_flight_controller.ldr'
    }, () => 'pt-empty-dock-ref').document
    const initialScene = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(baseDoc))
    const valueDescriptor = Object.getOwnPropertyDescriptor(LocalMockElement.prototype, 'value')

    await withLocalMockDom(async ({ doc, root, findButtonByAriaLabel }) => {
        const docRef = { current: baseDoc }
        let seq = 0

        const ControlledGraph: React.FC = () => {
            const [scene, setScene] = React.useState<Group>(initialScene)
            const [revealTarget, setRevealTarget] = React.useState<ModelGraphRevealTarget | null>(null)

            const handleInsertNode = React.useCallback(async (request: Parameters<typeof insertUvrHierarchyNode>[1]) => {
                seq += 1
                const currentSeq = seq
                const result = insertUvrHierarchyNode(docRef.current, request, () => `comp-node-${currentSeq}`)
                docRef.current = result.document
                const nextScene = await parseCustomLDrawModel(
                    loader,
                    Promise.resolve(),
                    JSON.stringify(result.document)
                )
                setScene(nextScene)
                setRevealTarget({
                    partId: result.partId,
                    submodelName: result.submodelName,
                    canonicalId: result.canonicalId,
                    nonce: currentSeq
                })
            }, [])

            return React.createElement(ModelGraph, {
                model: scene,
                onInsertNode: handleInsertNode,
                revealInsertedNode: revealTarget
            })
        }

        ReactDOM.render(React.createElement(ControlledGraph), root as unknown as Element)

        const setInputName = (nameInput: LocalMockElement, text: string) => {
            nameInput.focus()
            nameInput.dispatchEvent({
                type: 'focusin',
                bubbles: true,
                cancelable: true,
                preventDefault: () => {},
                stopPropagation: () => {}
            })
            valueDescriptor?.set?.call(nameInput, text)
            nameInput.dispatchEvent({
                type: 'keyup',
                bubbles: true,
                cancelable: true,
                preventDefault: () => {},
                stopPropagation: () => {}
            })
            nameInput.dispatchEvent({
                type: 'focusout',
                bubbles: true,
                cancelable: true,
                preventDefault: () => {},
                stopPropagation: () => {}
            })
        }

        // 1. Insert Component (*.ldr without pt_/ft_) into collapsed Fc Board
        assert.equal(findButtonByAriaLabel('Expand Fc Board')?.getAttribute('aria-expanded'), 'false')
        const addUnderFcBoardBtn = findButtonByAriaLabel('Add child node under Fc Board')
        assert.ok(addUnderFcBoardBtn)
        addUnderFcBoardBtn.click()

        let dialog = doc.body.querySelectorAll('form').find(el => el.getAttribute('role') === 'dialog')
        assert.ok(dialog)
        const compRadio1 = dialog.querySelectorAll('button').find(
            btn => btn.getAttribute('role') === 'radio' && btn.textContent.trim() === 'Component'
        )
        assert.equal(compRadio1?.getAttribute('aria-checked'), 'true')

        const nameInput1 = dialog.querySelectorAll('input').find(el => el.getAttribute('id') === 'model-graph-insert-name')
        assert.ok(nameInput1)
        setInputName(nameInput1, 'Sensor Bay')
        dialog.dispatchEvent({
            type: 'submit',
            bubbles: true,
            cancelable: true,
            preventDefault: () => {},
            stopPropagation: () => {}
        })
        await new Promise(resolve => setTimeout(resolve, 0))

        assert.equal(doc.body.querySelectorAll('form').length, 0)
        assert.ok(docRef.current.submodels.some(s => s.name === 'Sensor_Bay.ldr'))
        assert.equal(findButtonByAriaLabel('Collapse Fc Board')?.getAttribute('aria-expanded'), 'true')
        const sensorBayRow = findModelGraphRowByText(root, 'Sensor Bay')
        assert.ok(sensorBayRow)
        assert.deepEqual(sensorBayRow.scrollIntoViewCalls, [{ block: 'nearest' }])

        // 2. Insert Component into previously empty Empty Dock -> keeps parent open and scrolls to new component
        const addUnderEmptyDockBtn = findButtonByAriaLabel('Add child node under Empty Dock')
        assert.ok(addUnderEmptyDockBtn)
        addUnderEmptyDockBtn.click()

        dialog = doc.body.querySelectorAll('form').find(el => el.getAttribute('role') === 'dialog')
        assert.ok(dialog)
        const nameInput2 = dialog.querySelectorAll('input').find(el => el.getAttribute('id') === 'model-graph-insert-name')
        assert.ok(nameInput2)
        setInputName(nameInput2, 'Gimbal Pod')
        dialog.dispatchEvent({
            type: 'submit',
            bubbles: true,
            cancelable: true,
            preventDefault: () => {},
            stopPropagation: () => {}
        })
        await new Promise(resolve => setTimeout(resolve, 0))

        assert.equal(doc.body.querySelectorAll('form').length, 0)
        assert.ok(docRef.current.submodels.some(s => s.name === 'Gimbal_Pod.ldr'))
        assert.equal(findButtonByAriaLabel('Collapse Empty Dock')?.getAttribute('aria-expanded'), 'true')
        const gimbalPodRow = findModelGraphRowByText(root, 'Gimbal Pod')
        assert.ok(gimbalPodRow)
        assert.deepEqual(gimbalPodRow.scrollIntoViewCalls, [{ block: 'nearest' }])
    })
})

test('applyModelGraphLocalConstraintUpdate updates target in place, switches REQ/EXCL type, moves source feature, and enforces guards', () => {
    const base = createExtendedDroneDoc()

    // 1. Replace target in-place while preserving existing EXCL order
    const targetUpdate = applyModelGraphLocalConstraintUpdate(base, {
        scope: 'local',
        previousType: 'EXCL',
        previousSourceFeatureId: 'ft_c_frame_small',
        previousTargetFeatureId: 'ft_c_batt_large',
        type: 'EXCL',
        sourceFeatureId: 'ft_c_frame_small',
        targetFeatureId: 'ft_c_gps_module'
    })
    assert.equal(targetUpdate.changed, true)
    assert.equal(targetUpdate.sourceFeatureId, 'ft_c_frame_small')
    assert.equal(targetUpdate.targetFeatureId, 'ft_c_gps_module')
    assert.equal(targetUpdate.type, 'EXCL')
    const uvr1 = parseUvrModel(targetUpdate.document)
    assert.deepEqual(uvr1.features['ft_c_frame_small']?.localConstraints, [
        { type: 'EXCL', targets: ['ft_c_gps_module', 'ft_c_prop_large'] },
        { type: 'REQ', targets: ['ft_c_cover_small'] }
    ])

    // 2. Switch local REQ -> EXCL on same source feature
    const switchType = applyModelGraphLocalConstraintUpdate(targetUpdate.document, {
        scope: 'local',
        previousType: 'REQ',
        previousSourceFeatureId: 'ft_c_frame_small',
        previousTargetFeatureId: 'ft_c_cover_small',
        type: 'EXCL',
        sourceFeatureId: 'ft_c_frame_small',
        targetFeatureId: 'ft_c_cover_small'
    })
    assert.equal(switchType.changed, true)
    const uvr2 = parseUvrModel(switchType.document)
    assert.deepEqual(uvr2.features['ft_c_frame_small']?.localConstraints, [
        { type: 'EXCL', targets: ['ft_c_gps_module', 'ft_c_prop_large', 'ft_c_cover_small'] }
    ])

    // 3. Move local rule from ft_c_frame_small -> ft_c_frame_large
    const moveSource = applyModelGraphLocalConstraintUpdate(switchType.document, {
        scope: 'local',
        previousType: 'EXCL',
        previousSourceFeatureId: 'ft_c_frame_small',
        previousTargetFeatureId: 'ft_c_cover_small',
        type: 'REQ',
        sourceFeatureId: 'ft_c_frame_large',
        targetFeatureId: 'ft_c_cover_small'
    })
    assert.equal(moveSource.changed, true)
    const uvr3 = parseUvrModel(moveSource.document)
    assert.deepEqual(uvr3.features['ft_c_frame_small']?.localConstraints, [
        { type: 'EXCL', targets: ['ft_c_gps_module', 'ft_c_prop_large'] }
    ])
    assert.deepEqual(uvr3.features['ft_c_frame_large']?.localConstraints, [
        { type: 'REQ', targets: ['ft_c_cover_large', 'ft_c_prop_large', 'ft_c_cover_small'] }
    ])

    // 4. No-op and invalid guards
    const noOp = applyModelGraphLocalConstraintUpdate(moveSource.document, {
        scope: 'local',
        previousType: 'REQ',
        previousSourceFeatureId: 'ft_c_frame_large',
        previousTargetFeatureId: 'ft_c_cover_small',
        type: 'REQ',
        sourceFeatureId: 'ft_c_frame_large',
        targetFeatureId: 'ft_c_cover_small'
    })
    assert.equal(noOp.changed, false)

    const selfTarget = applyModelGraphLocalConstraintUpdate(moveSource.document, {
        scope: 'local',
        previousType: 'REQ',
        previousSourceFeatureId: 'ft_c_frame_large',
        previousTargetFeatureId: 'ft_c_cover_small',
        type: 'REQ',
        sourceFeatureId: 'ft_c_frame_large',
        targetFeatureId: 'ft_c_frame_large'
    })
    assert.equal(selfTarget.changed, false)

    const missingPrior = applyModelGraphLocalConstraintUpdate(moveSource.document, {
        scope: 'local',
        previousType: 'REQ',
        previousSourceFeatureId: 'ft_c_frame_large',
        previousTargetFeatureId: 'ft_c_nonexistent',
        type: 'REQ',
        sourceFeatureId: 'ft_c_frame_large',
        targetFeatureId: 'ft_c_cover_small'
    })
    assert.equal(missingPrior.changed, false)
})

test('ModelGraph local ConstraintRow edit triggers respect readOnly/onUpdateConstraint, edit modal fields, duplicate guard, and submit', async () => {
    const loader = createMockLDrawLoader()
    const baseDoc = createExtendedDroneDoc()
    const scene = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(baseDoc))
    const noop = (): void => undefined

    const editableHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraph, {
            model: scene,
            onUpdateConstraint: noop
        })
    )
    assert.ok(editableHtml.includes('aria-label="Edit requires rule for Cover Small"'))
    assert.ok(editableHtml.includes('aria-label="Edit excludes rule for Batt Large"'))
    assert.ok(editableHtml.includes('aria-label="Edit excludes rule for Prop Large"'))

    const readOnlyHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraph, {
            model: scene,
            readOnly: true,
            onUpdateConstraint: noop
        })
    )
    assert.equal(readOnlyHtml.includes('aria-label="Edit requires rule for Cover Small"'), false)
    assert.equal(readOnlyHtml.includes('aria-label="Edit excludes rule for Batt Large"'), false)

    const withoutHandlerHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraph, {
            model: scene
        })
    )
    assert.equal(withoutHandlerHtml.includes('aria-label="Edit requires rule for Cover Small"'), false)

    const updates: ModelGraphUpdateConstraintRequest[] = []
    const focusedIds: string[] = []
    const valueDescriptor = Object.getOwnPropertyDescriptor(LocalMockElement.prototype, 'value')
    const dispatchChange = (selectEl: LocalMockElement, nextValue: string) => {
        valueDescriptor?.set?.call(selectEl, nextValue)
        selectEl.dispatchEvent({
            type: 'change',
            bubbles: true,
            cancelable: true,
            preventDefault: () => {},
            stopPropagation: () => {}
        })
    }

    await withLocalMockDom(async ({ doc, root, findButtonByAriaLabel, findButtonByText }) => {
        ReactDOM.render(
            React.createElement(ModelGraph, {
                model: scene,
                onFocusFeature: id => focusedIds.push(id),
                onUpdateConstraint: req => {
                    updates.push(req)
                }
            }),
            root as unknown as Element
        )

        // 1. Single click directly on local "Requires Cover Small" row opens Edit Compatibility Rule modal without jumping to target
        const reqRowBtn = findButtonByText('Requires Cover Small')
        assert.ok(reqRowBtn)
        reqRowBtn.click()
        assert.deepEqual(focusedIds, [])

        let dialog = doc.body.querySelectorAll('form').find(el => el.getAttribute('role') === 'dialog')
        assert.ok(dialog)
        assert.ok(dialog.textContent.includes('Edit Compatibility Rule'))
        assert.ok(dialog.textContent.includes('Save Rule'))
        assert.equal(dialog.querySelectorAll('div').some(el => el.getAttribute('role') === 'radiogroup'), false)

        const ruleTypeSelect = dialog.querySelectorAll('select').find(el => el.getAttribute('id') === 'model-graph-edit-rule-type')
        const sourceSelect = dialog.querySelectorAll('select').find(el => el.getAttribute('id') === 'model-graph-insert-source')
        const targetSelect = dialog.querySelectorAll('select').find(el => el.getAttribute('id') === 'model-graph-insert-target')
        assert.ok(ruleTypeSelect)
        assert.ok(sourceSelect)
        assert.ok(targetSelect)
        assert.equal(ruleTypeSelect.value, 'constraint-requires')
        assert.equal(sourceSelect.value, 'ft_c_frame_small')
        assert.equal(targetSelect.value, 'ft_c_cover_small')
        assert.ok(dialog.textContent.includes('Required feature'))
        assert.equal(dialog.querySelectorAll('div').some(el => el.getAttribute('role') === 'alert'), false)

        // Switching REQ -> EXCL on own target Cover Small must NOT show a false opposite-conflict notice
        dispatchChange(ruleTypeSelect, 'constraint-excludes')
        assert.ok(dialog.textContent.includes('Excluded feature'))
        assert.equal(dialog.querySelectorAll('div').some(el => el.className.includes('app-modal-notice')), false)

        // Selecting Prop Large (already excluded by Frame Small) triggers duplicate guard
        dispatchChange(targetSelect, 'ft_c_prop_large')
        assert.ok(dialog.textContent.includes('Rule already exists'))
        const submitBtn = dialog.querySelectorAll('button').find(btn => btn.getAttribute('type') === 'submit')
        assert.equal(submitBtn?.disabled, true)

        // Selecting Led Kit clears error and submits updated local EXCL rule
        dispatchChange(targetSelect, 'ft_oc_led_kit')
        assert.equal(dialog.querySelectorAll('div').some(el => el.getAttribute('role') === 'alert'), false)
        assert.equal(submitBtn?.disabled, false)

        dialog.dispatchEvent({ type: 'submit', bubbles: true, cancelable: true, preventDefault: () => {}, stopPropagation: () => {} })
        await Promise.resolve()

        assert.equal(updates.length, 1)
        assert.deepEqual(updates[0], {
            scope: 'local',
            previousType: 'REQ',
            previousSourceFeatureId: 'ft_c_frame_small',
            previousTargetFeatureId: 'ft_c_cover_small',
            type: 'EXCL',
            sourceFeatureId: 'ft_c_frame_small',
            targetFeatureId: 'ft_oc_led_kit'
        })
        assert.equal(doc.body.querySelectorAll('form').length, 0)

        // 2. Single click directly on local "Excludes Batt Large" row also opens Edit modal without jumping to target, and edit button still works
        const exclRowBtn = findButtonByText('Excludes Batt Large')
        assert.ok(exclRowBtn)
        exclRowBtn.click()
        assert.deepEqual(focusedIds, [])

        dialog = doc.body.querySelectorAll('form').find(el => el.getAttribute('role') === 'dialog')
        assert.ok(dialog)
        const exclRuleType = dialog.querySelectorAll('select').find(el => el.getAttribute('id') === 'model-graph-edit-rule-type')
        const sourceSelect2 = dialog.querySelectorAll('select').find(el => el.getAttribute('id') === 'model-graph-insert-source')
        const targetSelect2 = dialog.querySelectorAll('select').find(el => el.getAttribute('id') === 'model-graph-insert-target')
        assert.equal(exclRuleType?.value, 'constraint-excludes')
        assert.equal(sourceSelect2?.value, 'ft_c_frame_small')
        assert.equal(targetSelect2?.value, 'ft_c_batt_large')
        assert.ok(sourceSelect2)
        assert.ok(targetSelect2)
        dispatchChange(sourceSelect2, 'ft_c_frame_large')
        dispatchChange(targetSelect2, 'ft_c_cover_small')
        dialog.dispatchEvent({ type: 'submit', bubbles: true, cancelable: true, preventDefault: () => {}, stopPropagation: () => {} })
        await Promise.resolve()

        assert.equal(updates.length, 2)
        assert.deepEqual(updates[1], {
            scope: 'local',
            previousType: 'EXCL',
            previousSourceFeatureId: 'ft_c_frame_small',
            previousTargetFeatureId: 'ft_c_batt_large',
            type: 'EXCL',
            sourceFeatureId: 'ft_c_frame_large',
            targetFeatureId: 'ft_c_cover_small'
        })
        assert.equal(doc.body.querySelectorAll('form').length, 0)

        // 3. Dedicated edit button and double-click on local ConstraintRow remain supported without jumping to target
        const editPropExclBtn = findButtonByAriaLabel('Edit excludes rule for Prop Large')
        assert.ok(editPropExclBtn)
        editPropExclBtn.click()
        assert.deepEqual(focusedIds, [])
        dialog = doc.body.querySelectorAll('form').find(el => el.getAttribute('role') === 'dialog')
        assert.ok(dialog)
        const cancelBtn = findButtonByText('Cancel') ?? doc.body.querySelectorAll('button').find(btn => btn.textContent.trim() === 'Cancel')
        assert.ok(cancelBtn)
        cancelBtn.click()
        assert.equal(doc.body.querySelectorAll('form').length, 0)

        const propExclRowBtn = findButtonByText('Excludes Prop Large')
        assert.ok(propExclRowBtn)
        propExclRowBtn.dispatchEvent({
            type: 'dblclick',
            bubbles: true,
            cancelable: true,
            preventDefault: () => {},
            stopPropagation: () => {}
        })
        assert.deepEqual(focusedIds, [])
        assert.equal(doc.body.querySelectorAll('form').length, 1)

        // 4. readOnly suppresses both click and dblclick on local ConstraintRow and never calls onFocusFeature
        ReactDOM.render(
            React.createElement(ModelGraph, {
                model: scene,
                readOnly: true,
                onFocusFeature: id => focusedIds.push(id),
                onUpdateConstraint: req => {
                    updates.push(req)
                }
            }),
            root as unknown as Element
        )
        const roLocalBtn = findButtonByText('Requires Cover Small')
        assert.ok(roLocalBtn)
        roLocalBtn.click()
        roLocalBtn.dispatchEvent({
            type: 'dblclick',
            bubbles: true,
            cancelable: true,
            preventDefault: () => {},
            stopPropagation: () => {}
        })
        assert.equal(doc.body.querySelectorAll('form').length, 0)
        assert.equal(updates.length, 2)
        assert.deepEqual(focusedIds, [])
    })
})

function createChoiceActivationTestDoc(): CustomLDrawDocument {
    const part = (id: string, name: string, submodel?: string) => ({
        id,
        name,
        ...(submodel ? { submodel } : {}),
        color: '16',
        position: { x: 0, y: 0, z: 0 },
        orientation: [...IDENTITY_ORIENTATION_16]
    })

    return {
        version: 2,
        rootName: 'choice-activation-kit.ldr',
        parts: [
            part('p-core', 'ft_mc_core.ldr', 'ft_mc_core.ldr'),
            part('p-outer', 'ft_ma_xor_outer.ldr', 'ft_ma_xor_outer.ldr'),
            part('p-extras', 'ft_oa_or_extras.ldr', 'ft_oa_or_extras.ldr'),
            part('p-payload', 'ft_oc_payload.ldr', 'ft_oc_payload.ldr'),
            part('p-cst', 'ft_cst_radar_rule(ft_c_alpha -> ft_oc_radar).ldr', 'ft_cst_radar_rule(ft_c_alpha -> ft_oc_radar).ldr')
        ],
        submodels: [
            {
                name: 'ft_mc_core.ldr',
                parts: [part('p-core-pt', 'pt_core_chassis.ldr', 'pt_core_chassis.ldr')]
            },
            {
                name: 'pt_core_chassis.ldr',
                parts: [part('b-core', '3001.dat')]
            },
            {
                name: 'ft_ma_xor_outer.ldr',
                parts: [
                    part('p-alpha', 'ft_c_alpha (REQ: ft_oc_radar).ldr', 'ft_c_alpha (REQ: ft_oc_radar).ldr'),
                    part('p-beta', 'ft_a_xor_beta.ldr', 'ft_a_xor_beta.ldr'),
                    part('p-gamma', 'ft_c_gamma.ldr', 'ft_c_gamma.ldr')
                ]
            },
            {
                name: 'ft_c_alpha (REQ: ft_oc_radar).ldr',
                parts: [part('p-alpha-pt', 'pt_alpha_pod.ldr', 'pt_alpha_pod.ldr')]
            },
            {
                name: 'pt_alpha_pod.ldr',
                parts: [part('b-alpha', '3005.dat')]
            },
            {
                name: 'ft_a_xor_beta.ldr',
                parts: [
                    part('p-beta-one', 'ft_c_beta_one.ldr', 'ft_c_beta_one.ldr'),
                    part('p-beta-two', 'ft_c_beta_two.ldr', 'ft_c_beta_two.ldr')
                ]
            },
            {
                name: 'ft_c_beta_one.ldr',
                parts: [part('b-beta-one', '3002.dat')]
            },
            {
                name: 'ft_c_beta_two.ldr',
                parts: [part('p-beta-two-pt', 'pt_beta_two_parts.ldr', 'pt_beta_two_parts.ldr')]
            },
            {
                name: 'pt_beta_two_parts.ldr',
                parts: [part('b-beta-two', '3003.dat')]
            },
            {
                name: 'ft_c_gamma.ldr',
                parts: [part('p-gamma-core', 'ft_ma_xor_gamma_core.ldr', 'ft_ma_xor_gamma_core.ldr')]
            },
            {
                name: 'ft_ma_xor_gamma_core.ldr',
                parts: [
                    part('p-gamma-left', 'ft_c_gamma_left.ldr', 'ft_c_gamma_left.ldr'),
                    part('p-gamma-right', 'ft_c_gamma_right.ldr', 'ft_c_gamma_right.ldr')
                ]
            },
            {
                name: 'ft_c_gamma_left.ldr',
                parts: [part('p-wing-sub', 'wing_sub.ldr', 'wing_sub.ldr')]
            },
            {
                name: 'wing_sub.ldr',
                parts: [part('b-wing', '3022.dat')]
            },
            {
                name: 'ft_c_gamma_right.ldr',
                parts: []
            },
            {
                name: 'ft_oa_or_extras.ldr',
                parts: [
                    part('p-radar', 'ft_oc_radar.ldr', 'ft_oc_radar.ldr'),
                    part('p-beacon', 'ft_oc_beacon.ldr', 'ft_oc_beacon.ldr')
                ]
            },
            {
                name: 'ft_oc_radar.ldr',
                parts: [part('p-radar-pt', 'pt_radar_unit.ldr', 'pt_radar_unit.ldr')]
            },
            {
                name: 'pt_radar_unit.ldr',
                parts: [part('b-radar', '3024.dat')]
            },
            {
                name: 'ft_oc_beacon.ldr',
                parts: []
            },
            {
                name: 'ft_oc_payload.ldr',
                parts: [part('p-payload-pt', 'pt_payload_tray.ldr', 'pt_payload_tray.ldr')]
            },
            {
                name: 'pt_payload_tray.ldr',
                parts: [part('b-payload', '3020.dat')]
            },
            {
                name: 'ft_cst_radar_rule(ft_c_alpha -> ft_oc_radar).ldr',
                parts: []
            }
        ]
    }
}

test('ModelGraph choice node clicks activate choices across row, name, icon, count, and selectors while stopping propagation on controls and preserving readOnly', async () => {
    const loader = createMockLDrawLoader()
    const docData = createChoiceActivationTestDoc()
    const scene = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(docData))

    await withLocalMockDom(async ({ doc, root, findButtonByAriaLabel, findButtonByText }) => {
        const activatedChains: string[][] = []
        const toggledIds: string[] = []
        const clickedObjects: string[] = []
        const removedRules: ModelGraphConstraintRowModel[] = []

        const renderGraph = (options: {
            selectedFeatureIds: string[]
            activeFeatureIds: string[]
            readOnly?: boolean
        }) => {
            ReactDOM.render(
                React.createElement(ModelGraph, {
                    model: scene,
                    readOnly: options.readOnly,
                    click: obj => clickedObjects.push(obj.name),
                    selectedFeatureIds: options.selectedFeatureIds,
                    activeFeatureIds: options.activeFeatureIds,
                    onActivateFeatureSelection: ids => activatedChains.push([...ids]),
                    onToggleFeatureSelection: id => toggledIds.push(id),
                    onInsertNode: () => {},
                    onUpdateNode: () => {},
                    onUpdateConstraint: () => {},
                    onRemoveConstraint: row => {
                        removedRules.push(row)
                    }
                }),
                root as unknown as Element
            )
        }

        renderGraph({
            selectedFeatureIds: ['ft_c_alpha'],
            activeFeatureIds: ['ft_mc_core', 'ft_ma_xor_outer', 'ft_c_alpha']
        })

        const findRowForNodeLabel = (label: string) =>
            getAllModelGraphRows(root).find(row =>
                row.querySelectorAll('button').some(
                    btn => btn.className.split(/\s+/).includes('model-graph-node-btn') && btn.textContent.trim() === label
                )
            )

        const alphaRow = findRowForNodeLabel('Alpha')
        const betaRow = findRowForNodeLabel('Beta')
        const betaOneRow = findRowForNodeLabel('Beta One')
        const radarRow = findRowForNodeLabel('Radar')
        const payloadRow = findRowForNodeLabel('Payload')
        const coreRow = findRowForNodeLabel('Core')
        const outerRow = findRowForNodeLabel('Outer')
        const globalCstRow = findRowForNodeLabel('Alpha requires Radar')

        assert.ok(alphaRow?.className.includes('is-choice-clickable'))
        assert.ok(betaRow?.className.includes('is-choice-clickable'))
        assert.ok(betaOneRow?.className.includes('is-choice-clickable'))
        assert.ok(radarRow?.className.includes('is-choice-clickable'))
        assert.ok(payloadRow?.className.includes('is-choice-clickable'))
        assert.equal(coreRow?.className.includes('is-choice-clickable'), false)
        assert.equal(outerRow?.className.includes('is-choice-clickable'), false)
        assert.equal(globalCstRow?.className.includes('is-choice-clickable'), false)

        // 1. Controls stopPropagation: Expand/Collapse, Add, Edit, and ConstraintRow do not trigger choice activation
        const collapseAlphaBtn = findButtonByAriaLabel('Collapse Alpha')
        assert.ok(collapseAlphaBtn)
        collapseAlphaBtn.click()
        assert.equal(findButtonByAriaLabel('Expand Alpha')?.getAttribute('aria-expanded'), 'false')
        findButtonByAriaLabel('Expand Alpha')!.click()
        assert.equal(findButtonByAriaLabel('Collapse Alpha')?.getAttribute('aria-expanded'), 'true')

        const addUnderAlphaBtn = findButtonByAriaLabel('Add child node under Alpha')
        assert.ok(addUnderAlphaBtn)
        addUnderAlphaBtn.click()
        assert.equal(doc.body.querySelectorAll('form').length, 1)
        const findModalCancel = () => doc.body.querySelectorAll('button').find(btn => btn.textContent.trim() === 'Cancel')
        findModalCancel()!.click()
        assert.equal(doc.body.querySelectorAll('form').length, 0)

        const editAlphaBtn = findButtonByAriaLabel('Edit node Alpha')
        assert.ok(editAlphaBtn)
        editAlphaBtn.click()
        assert.equal(doc.body.querySelectorAll('form').length, 1)
        findModalCancel()!.click()
        assert.equal(doc.body.querySelectorAll('form').length, 0)

        const reqRadarBtn = findButtonByText('Requires Radar')
        assert.ok(reqRadarBtn)
        reqRadarBtn.click()
        assert.equal(doc.body.querySelectorAll('form').length, 1)
        findModalCancel()!.click()

        const removeReqRadarBtn = findButtonByAriaLabel('Remove requires rule for Radar')
        assert.ok(removeReqRadarBtn)
        removeReqRadarBtn.click()
        assert.equal(removedRules.length, 1)

        globalCstRow?.click()
        assert.deepEqual(activatedChains, [])
        assert.deepEqual(toggledIds, [])

        // 2. Clicking .model-graph-node-btn (name), icon span, .model-graph-count, and .model-graph-row activates choice
        const radarBtn = findButtonByText('Radar')
        assert.ok(radarBtn)
        radarBtn.click()
        assert.deepEqual(activatedChains, [['ft_oa_or_extras', 'ft_oc_radar']])
        assert.ok(clickedObjects.some(name => name.startsWith('ft_oc_radar')))

        const beaconBtn = findButtonByText('Beacon')
        const beaconIcon = beaconBtn?.querySelectorAll('span').find(el => el.className.includes('model-graph-type-icon'))
        assert.ok(beaconIcon)
        beaconIcon.click()
        assert.deepEqual(activatedChains, [
            ['ft_oa_or_extras', 'ft_oc_radar'],
            ['ft_oa_or_extras', 'ft_oc_beacon']
        ])

        const payloadCountSpan = payloadRow?.querySelectorAll('span').find(el => el.className.includes('model-graph-count'))
        assert.ok(payloadCountSpan)
        payloadCountSpan.click()
        assert.deepEqual(activatedChains, [
            ['ft_oa_or_extras', 'ft_oc_radar'],
            ['ft_oa_or_extras', 'ft_oc_beacon'],
            ['ft_oc_payload']
        ])

        betaOneRow!.click()
        assert.deepEqual(activatedChains, [
            ['ft_oa_or_extras', 'ft_oc_radar'],
            ['ft_oa_or_extras', 'ft_oc_beacon'],
            ['ft_oc_payload'],
            ['ft_a_xor_beta', 'ft_c_beta_one']
        ])

        // 3. Radio and unchecked Checkbox activate choice chain without bubbling duplicate calls
        activatedChains.length = 0
        findButtonByAriaLabel('Choose Beta Two')!.click()
        assert.deepEqual(activatedChains, [['ft_a_xor_beta', 'ft_c_beta_two']])
        assert.deepEqual(toggledIds, [])

        findButtonByAriaLabel('Show Radar')!.click()
        assert.deepEqual(activatedChains, [
            ['ft_a_xor_beta', 'ft_c_beta_two'],
            ['ft_oa_or_extras', 'ft_oc_radar']
        ])
        assert.deepEqual(toggledIds, [])

        // 4. Clicking name/row on already-active OR / Optional choice does NOT deactivate it; checkbox indicator does
        activatedChains.length = 0
        renderGraph({
            selectedFeatureIds: ['ft_c_alpha', 'ft_oa_or_extras', 'ft_oc_radar', 'ft_oc_payload'],
            activeFeatureIds: ['ft_mc_core', 'ft_ma_xor_outer', 'ft_c_alpha', 'ft_oa_or_extras', 'ft_oc_radar', 'ft_oc_payload']
        })
        findButtonByText('Radar')!.click()
        findRowForNodeLabel('Payload')!.click()
        assert.deepEqual(activatedChains, [['ft_oa_or_extras', 'ft_oc_radar'], ['ft_oc_payload']])
        assert.deepEqual(toggledIds, [])

        findButtonByAriaLabel('Hide Radar')!.click()
        assert.deepEqual(toggledIds, ['ft_oc_radar'])

        // 5. readOnly: true keeps choice activation enabled across row, name, radio, and checkbox
        activatedChains.length = 0
        toggledIds.length = 0
        renderGraph({
            selectedFeatureIds: ['ft_c_alpha', 'ft_oc_radar'],
            activeFeatureIds: ['ft_mc_core', 'ft_ma_xor_outer', 'ft_c_alpha', 'ft_oa_or_extras', 'ft_oc_radar'],
            readOnly: true
        })
        assert.ok(findRowForNodeLabel('Beta One')?.className.includes('is-choice-clickable'))
        findButtonByText('Beta One')!.click()
        findButtonByAriaLabel('Choose Alpha')!.click()
        findButtonByAriaLabel('Hide Radar')!.click()
        assert.deepEqual(activatedChains, [['ft_a_xor_beta', 'ft_c_beta_one'], ['ft_c_alpha']])
        assert.deepEqual(toggledIds, ['ft_oc_radar'])
    })
})

test('ModelGraph child node clicks inside choices recursively activate full choice chain (atomic and toggle fallback)', async () => {
    const loader = createMockLDrawLoader()
    const docData = createChoiceActivationTestDoc()
    const uvr = parseUvrModel(docData)
    const scene = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(docData))

    await withLocalMockDom(async ({ root, findButtonByAriaLabel, findButtonByText }) => {
        const activatedCalls: string[][] = []
        let currentSelected = ['ft_c_alpha']

        const StatefulAtomicGraph: React.FC = () => {
            const [selected, setSelected] = React.useState<string[]>(['ft_c_alpha'])
            currentSelected = selected
            const validation = React.useMemo(() => validateUvrSelection(uvr, selected), [selected])
            return React.createElement(ModelGraph, {
                model: scene,
                selectedFeatureIds: selected,
                activeFeatureIds: validation.activeFeatureIds,
                onActivateFeatureSelection: ids => {
                    activatedCalls.push([...ids])
                    setSelected(prev => activateUvrFeatureSelection(uvr, prev, ids))
                },
                onToggleFeatureSelection: id => {
                    setSelected(prev => toggleUvrFeatureSelection(uvr, prev, id))
                }
            })
        }

        ReactDOM.render(React.createElement(StatefulAtomicGraph), root as unknown as Element)

        // 1. Direct leaf brick (*.dat) under nested choice ft_c_beta_one
        findButtonByAriaLabel('Expand Beta One')!.click()
        assert.deepEqual(activatedCalls, [])
        assert.deepEqual(currentSelected, ['ft_c_alpha'])
        findButtonByText('2×3 Brick')!.click()
        assert.deepEqual(activatedCalls, [['ft_a_xor_beta', 'ft_c_beta_one']])
        assert.equal(currentSelected.includes('ft_c_alpha'), false)
        assert.equal(currentSelected.includes('ft_a_xor_beta'), true)
        assert.equal(currentSelected.includes('ft_c_beta_one'), true)
        assert.equal(validateUvrSelection(uvr, currentSelected).valid, true)

        // 2. Mandatory nested Pick-1 header (ft_ma_xor_gamma_core) under ft_c_gamma
        activatedCalls.length = 0
        findButtonByText('Gamma Core')!.click()
        assert.deepEqual(activatedCalls, [['ft_c_gamma']])
        assert.equal(currentSelected.includes('ft_c_gamma'), true)
        assert.equal(currentSelected.includes('ft_a_xor_beta'), false)

        // 3. Brick Group (pt_beta_two_parts) inside nested choice ft_c_beta_two
        activatedCalls.length = 0
        findButtonByText('Beta Two Parts')!.click()
        assert.deepEqual(activatedCalls, [['ft_a_xor_beta', 'ft_c_beta_two']])
        assert.equal(currentSelected.includes('ft_c_gamma'), false)
        assert.equal(currentSelected.includes('ft_a_xor_beta'), true)
        assert.equal(currentSelected.includes('ft_c_beta_two'), true)

        // Reset to ft_c_alpha, then click brick inside pt_beta_two_parts
        findButtonByAriaLabel('Choose Alpha')!.click()
        activatedCalls.length = 0
        findButtonByAriaLabel('Expand Beta Two Parts')!.click()
        assert.deepEqual(activatedCalls, [])
        findButtonByText('2×2 Brick')!.click()
        assert.deepEqual(activatedCalls, [['ft_a_xor_beta', 'ft_c_beta_two']])
        assert.equal(currentSelected.includes('ft_c_beta_two'), true)

        // 4. Non-UVR Submodel (wing_sub.ldr) & brick inside it under ft_c_gamma -> ft_ma_xor_gamma_core -> ft_c_gamma_left
        activatedCalls.length = 0
        findButtonByText('Wing Sub')!.click()
        assert.deepEqual(activatedCalls, [['ft_c_gamma', 'ft_c_gamma_left']])
        assert.equal(currentSelected.includes('ft_c_gamma'), true)
        assert.equal(currentSelected.includes('ft_c_gamma_left'), true)
        assert.equal(validateUvrSelection(uvr, currentSelected).valid, true)

        findButtonByAriaLabel('Choose Alpha')!.click()
        activatedCalls.length = 0
        findButtonByAriaLabel('Expand Wing Sub')!.click()
        assert.deepEqual(activatedCalls, [])
        findButtonByText('2×2 Plate')!.click()
        assert.deepEqual(activatedCalls, [['ft_c_gamma', 'ft_c_gamma_left']])
        assert.equal(currentSelected.includes('ft_c_gamma'), true)
        assert.equal(currentSelected.includes('ft_c_gamma_left'), true)

        // 5. Nested Choice header (ft_a_xor_beta) -> nested child choice (ft_c_beta_two)
        findButtonByAriaLabel('Choose Alpha')!.click()
        activatedCalls.length = 0
        findButtonByText('Beta')!.click()
        assert.deepEqual(activatedCalls, [['ft_a_xor_beta']])
        assert.equal(currentSelected.includes('ft_a_xor_beta'), true)
        assert.equal(currentSelected.includes('ft_c_alpha'), false)

        activatedCalls.length = 0
        findButtonByText('Beta Two')!.click()
        assert.deepEqual(activatedCalls, [['ft_a_xor_beta', 'ft_c_beta_two']])
        assert.equal(currentSelected.includes('ft_c_beta_two'), true)

        // 6. Fallback mode without onActivateFeatureSelection uses onToggleFeatureSelection only for inactive chain IDs
        const fallbackToggled: string[] = []
        const renderFallback = (selectedIds: string[], activeIds: string[]) => {
            ReactDOM.render(
                React.createElement(ModelGraph, {
                    model: scene,
                    selectedFeatureIds: selectedIds,
                    activeFeatureIds: activeIds,
                    onToggleFeatureSelection: id => fallbackToggled.push(id)
                }),
                root as unknown as Element
            )
        }

        renderFallback(['ft_c_alpha'], ['ft_mc_core', 'ft_ma_xor_outer', 'ft_c_alpha'])
        findButtonByText('Wing Sub')!.click()
        assert.deepEqual(fallbackToggled, ['ft_c_gamma', 'ft_c_gamma_left'])

        fallbackToggled.length = 0
        renderFallback(['ft_a_xor_beta', 'ft_c_beta_one'], ['ft_mc_core', 'ft_ma_xor_outer', 'ft_a_xor_beta', 'ft_c_beta_one'])
        findButtonByAriaLabel('Expand Beta Two Parts')!.click()
        assert.deepEqual(fallbackToggled, [])
        findButtonByText('2×2 Brick')!.click()
        assert.deepEqual(fallbackToggled, ['ft_c_beta_two'])
    })
})

test('T10: ModelGraph isolates selection and collapse state across identically named sibling submodel instances', async () => {
    const loader = createMockLDrawLoader()
    const docData: CustomLDrawDocument = {
        version: 2,
        parts: [
            {
                id: 'A',
                name: 'wheel.ldr',
                submodel: 'wheel.ldr',
                color: '16',
                position: { x: 0, y: 0, z: 0 },
                orientation: [...IDENTITY_ORIENTATION_16]
            },
            {
                id: 'B',
                name: 'wheel.ldr',
                submodel: 'wheel.ldr',
                color: '16',
                position: { x: 80, y: 0, z: 0 },
                orientation: [...IDENTITY_ORIENTATION_16]
            }
        ],
        submodels: [
            {
                name: 'wheel.ldr',
                parts: [
                    {
                        id: 'c1',
                        name: '3001.dat',
                        color: '4',
                        position: { x: 0, y: 0, z: 0 },
                        orientation: [...IDENTITY_ORIENTATION_16]
                    }
                ]
            }
        ]
    }

    const scene = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(docData))
    const graphProxy = buildGraphProxyTree(scene)
    const selectedPaths = computeSelectedGraphPaths(graphProxy, ['A/c1'])
    assert.deepEqual(selectedPaths, ['0-0-0'])

    await withLocalMockDom(({ root }) => {
        ReactDOM.render(
            React.createElement(ModelGraph, {
                model: scene,
                selected: selectedPaths
            }),
            root as unknown as Element
        )

        const selectedNodeBtns = root
            .querySelectorAll('button')
            .filter(btn => {
                const classes = btn.className.split(/\s+/)
                return classes.includes('model-graph-node-btn') && classes.includes('selected')
            })
        assert.equal(selectedNodeBtns.length, 1)
        assert.equal(selectedNodeBtns[0]?.textContent.trim(), '2×4 Brick')

        const getBrickCount = () =>
            root.querySelectorAll('button').filter(btn => btn.textContent.trim() === '2×4 Brick').length
        // Instance A auto-expanded for selected child; Instance B stays collapsed by default as a leaf submodel
        assert.equal(getBrickCount(), 1)

        const initialCollapseBtns = root
            .querySelectorAll('button')
            .filter(btn => btn.getAttribute('aria-label') === 'Collapse Wheel')
        const initialExpandBtns = root
            .querySelectorAll('button')
            .filter(btn => btn.getAttribute('aria-label') === 'Expand Wheel')
        assert.equal(initialCollapseBtns.length, 1)
        assert.equal(initialExpandBtns.length, 1)

        // Expand instance B -> both A and B are expanded without affecting each other
        initialExpandBtns[0]!.click()
        assert.equal(getBrickCount(), 2)

        const collapseWheelBtns = root
            .querySelectorAll('button')
            .filter(btn => btn.getAttribute('aria-label') === 'Collapse Wheel')
        assert.equal(collapseWheelBtns.length, 2)
        assert.equal(collapseWheelBtns[0]?.getAttribute('aria-expanded'), 'true')
        assert.equal(collapseWheelBtns[1]?.getAttribute('aria-expanded'), 'true')

        // Collapse instance A only -> instance B stays expanded and keeps its child visible
        collapseWheelBtns[0]!.click()

        const expandWheelBtns = root
            .querySelectorAll('button')
            .filter(btn => btn.getAttribute('aria-label') === 'Expand Wheel')
        const remainingCollapseBtns = root
            .querySelectorAll('button')
            .filter(btn => btn.getAttribute('aria-label') === 'Collapse Wheel')

        assert.equal(expandWheelBtns.length, 1)
        assert.equal(expandWheelBtns[0]?.getAttribute('aria-expanded'), 'false')
        assert.equal(remainingCollapseBtns.length, 1)
        assert.equal(remainingCollapseBtns[0]?.getAttribute('aria-expanded'), 'true')
        assert.equal(getBrickCount(), 1)
    })
})

test('ModelGraph 3D selection reveal re-expands on re-click after manual collapse and preserves collapsed siblings on multi-select', async () => {
    const loader = createMockLDrawLoader()
    const twoGroupDoc: CustomLDrawDocument = {
        version: 2,
        parts: [
            {
                id: 'grp-left',
                name: 'arm_left.ldr',
                submodel: 'arm_left.ldr',
                color: '16',
                position: { x: 0, y: 0, z: 0 },
                orientation: [...IDENTITY_ORIENTATION_16]
            },
            {
                id: 'grp-right',
                name: 'arm_right.ldr',
                submodel: 'arm_right.ldr',
                color: '16',
                position: { x: 80, y: 0, z: 0 },
                orientation: [...IDENTITY_ORIENTATION_16]
            }
        ],
        submodels: [
            {
                name: 'arm_left.ldr',
                parts: [
                    {
                        id: 'brick-left',
                        name: '3001.dat',
                        color: '4',
                        position: { x: 0, y: 0, z: 0 },
                        orientation: [...IDENTITY_ORIENTATION_16]
                    }
                ]
            },
            {
                name: 'arm_right.ldr',
                parts: [
                    {
                        id: 'brick-right',
                        name: '3005.dat',
                        color: '1',
                        position: { x: 0, y: 0, z: 0 },
                        orientation: [...IDENTITY_ORIENTATION_16]
                    }
                ]
            }
        ]
    }
    const scene = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(twoGroupDoc))
    const proxy = buildGraphProxyTree(scene)
    const selectedLeft = computeSelectedGraphPaths(proxy, ['brick-left'])
    const selectedRight = computeSelectedGraphPaths(proxy, ['brick-right'])
    assert.deepEqual(selectedLeft, ['0-0-0'])
    assert.deepEqual(selectedRight, ['0-1-0'])

    await withLocalMockDom(async ({ root, findButtonByAriaLabel }) => {
        // 1. Initial 3D selection of brick-left expands Arm Left and scrolls once
        ReactDOM.render(
            React.createElement(ModelGraph, {
                model: scene,
                selected: [...selectedLeft],
                revealInsertedNode: { partId: 'brick-left', nonce: 1 }
            }),
            root as unknown as Element
        )
        await flushReactEffects()

        assert.equal(findButtonByAriaLabel('Collapse Arm Left')?.getAttribute('aria-expanded'), 'true')
        assert.equal(findButtonByAriaLabel('Expand Arm Right')?.getAttribute('aria-expanded'), 'false')
        const leftBrickRow1 = findModelGraphRowByText(root, '2×4 Brick')
        assert.ok(leftBrickRow1)
        assert.deepEqual(leftBrickRow1.scrollIntoViewCalls, [{ block: 'nearest' }])

        // 2. Manual collapse of Arm Left stays collapsed on same nonce, then re-expands and scrolls on re-click (nonce 2)
        const collapseLeftBtn = findButtonByAriaLabel('Collapse Arm Left')
        assert.ok(collapseLeftBtn)
        collapseLeftBtn.click()
        await flushReactEffects()
        assert.equal(findButtonByAriaLabel('Expand Arm Left')?.getAttribute('aria-expanded'), 'false')
        assert.equal(findModelGraphRowByText(root, '2×4 Brick'), undefined)

        ReactDOM.render(
            React.createElement(ModelGraph, {
                model: scene,
                selected: [...selectedLeft],
                revealInsertedNode: { partId: 'brick-left', nonce: 1 }
            }),
            root as unknown as Element
        )
        await flushReactEffects()
        assert.equal(findButtonByAriaLabel('Expand Arm Left')?.getAttribute('aria-expanded'), 'false')

        ReactDOM.render(
            React.createElement(ModelGraph, {
                model: scene,
                selected: [...selectedLeft],
                revealInsertedNode: { partId: 'brick-left', nonce: 2 }
            }),
            root as unknown as Element
        )
        await flushReactEffects()
        assert.equal(findButtonByAriaLabel('Collapse Arm Left')?.getAttribute('aria-expanded'), 'true')
        const leftBrickRow2 = findModelGraphRowByText(root, '2×4 Brick')
        assert.ok(leftBrickRow2)
        assert.deepEqual(leftBrickRow2.scrollIntoViewCalls, [{ block: 'nearest' }])

        // 3. Collapse Arm Left again, then Ctrl+select brick-right -> keeps Arm Left collapsed while expanding & scrolling to brick-right
        findButtonByAriaLabel('Collapse Arm Left')!.click()
        await flushReactEffects()
        assert.equal(findButtonByAriaLabel('Expand Arm Left')?.getAttribute('aria-expanded'), 'false')
        assert.equal(findModelGraphRowByText(root, '2×4 Brick'), undefined)

        ReactDOM.render(
            React.createElement(ModelGraph, {
                model: scene,
                selected: [...selectedLeft, ...selectedRight],
                revealInsertedNode: { partId: 'brick-right', nonce: 3 }
            }),
            root as unknown as Element
        )
        await flushReactEffects()
        assert.equal(findButtonByAriaLabel('Expand Arm Left')?.getAttribute('aria-expanded'), 'false')
        assert.equal(findModelGraphRowByText(root, '2×4 Brick'), undefined)
        assert.equal(findButtonByAriaLabel('Collapse Arm Right')?.getAttribute('aria-expanded'), 'true')
        const rightBrickRow = findModelGraphRowByText(root, '1×1 Brick')
        assert.ok(rightBrickRow)
        assert.ok(rightBrickRow.querySelectorAll('button').some(btn => btn.className.split(/\s+/).includes('selected')))
        assert.deepEqual(rightBrickRow.scrollIntoViewCalls, [{ block: 'nearest' }])
    })
})

test('HistoryTreeDrawer syncs 3D multi-instance submodel selection across tab switch and deferred drawer open', async () => {
    const loader = createMockLDrawLoader()
    const multiInstanceDoc: CustomLDrawDocument = {
        version: 2,
        parts: [
            {
                id: 'A',
                name: 'wheel.ldr',
                submodel: 'wheel.ldr',
                color: '16',
                position: { x: 0, y: 0, z: 0 },
                orientation: [...IDENTITY_ORIENTATION_16]
            },
            {
                id: 'B',
                name: 'wheel.ldr',
                submodel: 'wheel.ldr',
                color: '16',
                position: { x: 80, y: 0, z: 0 },
                orientation: [...IDENTITY_ORIENTATION_16]
            }
        ],
        submodels: [
            {
                name: 'wheel.ldr',
                parts: [
                    {
                        id: 'c1',
                        name: '3001.dat',
                        color: '4',
                        position: { x: 0, y: 0, z: 0 },
                        orientation: [...IDENTITY_ORIENTATION_16]
                    }
                ]
            }
        ]
    }
    const scene = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(multiInstanceDoc))
    const graphProxy = buildGraphProxyTree(scene)
    const selectedPathsB = computeSelectedGraphPaths(graphProxy, ['B/c1'])
    assert.deepEqual(selectedPathsB, ['0-1-0'])

    const renderDrawer = (
        root: LocalMockElement,
        props: {
            isOpen: boolean
            activeTab: string
            selectedGraphPaths: string[]
            revealInsertedNode: ModelGraphRevealTarget | null
        }
    ) => {
        ReactDOM.render(
            React.createElement(HistoryTreeDrawer, {
                isOpen: props.isOpen,
                docked: true,
                activeTab: props.activeTab,
                onTabChange: () => {},
                operations: [],
                effectiveOperationIndex: -1,
                thumbnails: {},
                thumbnailsGenerating: false,
                versions: [],
                versionColors: {},
                onSelectOperation: () => {},
                graphModel: scene,
                selectedGraphPaths: props.selectedGraphPaths,
                onSelectGraphObject: () => {},
                revealInsertedNode: props.revealInsertedNode
            }),
            root as unknown as Element
        )
    }

    // 1. Tab switch from Steps ('history') -> Parts ('tree') expands only clicked instance B and scrolls once
    await withLocalMockDom(async ({ root }) => {
        renderDrawer(root, {
            isOpen: true,
            activeTab: 'history',
            selectedGraphPaths: selectedPathsB,
            revealInsertedNode: { partId: 'B/c1', nonce: 1 }
        })
        await flushReactEffects()
        assert.equal(getAllModelGraphRows(root).length, 0)

        renderDrawer(root, {
            isOpen: true,
            activeTab: 'tree',
            selectedGraphPaths: selectedPathsB,
            revealInsertedNode: { partId: 'B/c1', nonce: 1 }
        })
        await flushReactEffects()

        const expandWheelBtns = root.querySelectorAll('button').filter(b => b.getAttribute('aria-label') === 'Expand Wheel')
        const collapseWheelBtns = root.querySelectorAll('button').filter(b => b.getAttribute('aria-label') === 'Collapse Wheel')
        assert.equal(expandWheelBtns.length, 1)
        assert.equal(collapseWheelBtns.length, 1)

        const brickRows = getAllModelGraphRows(root).filter(row => row.textContent.includes('2×4 Brick'))
        assert.equal(brickRows.length, 1)
        assert.ok(brickRows[0]!.querySelectorAll('button').some(btn => btn.className.split(/\s+/).includes('selected')))
        assert.deepEqual(brickRows[0]!.scrollIntoViewCalls, [{ block: 'nearest' }])
    })

    // 2. Closed drawer (isOpen: false -> true) prepares expansion for B/c1 and defers scroll until opened
    await withLocalMockDom(async ({ root }) => {
        renderDrawer(root, {
            isOpen: false,
            activeTab: 'tree',
            selectedGraphPaths: selectedPathsB,
            revealInsertedNode: { partId: 'B/c1', nonce: 2 }
        })
        await flushReactEffects()

        const hiddenBrickRows = getAllModelGraphRows(root).filter(row => row.textContent.includes('2×4 Brick'))
        assert.equal(hiddenBrickRows.length, 1)
        assert.equal(hiddenBrickRows[0]!.scrollIntoViewCalls.length, 0)

        renderDrawer(root, {
            isOpen: true,
            activeTab: 'tree',
            selectedGraphPaths: selectedPathsB,
            revealInsertedNode: { partId: 'B/c1', nonce: 2 }
        })
        await flushReactEffects()
        assert.deepEqual(hiddenBrickRows[0]!.scrollIntoViewCalls, [{ block: 'nearest' }])
    })
})

test('uvrStudioHelpers: applyUvrVisibilityFilter, buildUvrFeatureOptions, buildUvrNamedVariantOptions & resolveUvrFeaturesAlongPath', async () => {
    const loader = createMockLDrawLoader()
    const doc = createFpvDroneUvrDocument()
    const uvr = parseUvrModel(doc)
    const scene = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(doc))

    const featureOpts = buildUvrFeatureOptions(uvr)
    assert.ok(featureOpts && featureOpts.length > 0)
    assert.equal(buildUvrFeatureOptions(null), undefined)

    const variantOpts = buildUvrNamedVariantOptions(uvr)
    assert.ok(variantOpts && variantOpts.length > 0)
    assert.equal(buildUvrNamedVariantOptions(null), undefined)

    const inactiveSubName = 'ft_c_batt_large.ldr'
    const activeSet = new Set<string>(
        Object.values(uvr.features)
            .map(f => f.submodelName)
            .filter(name => name !== inactiveSubName)
    )
    for (const part of Object.values(uvr.parts)) {
        activeSet.add(part.submodelName)
    }

    // dryRun reports changes without mutating visible flags
    assert.equal(applyUvrVisibilityFilter(scene, activeSet, { dryRun: true }), true)
    scene.traverse(obj => {
        if (obj.userData?.['isSubmodel'] && obj.userData['submodel'] === inactiveSubName) {
            assert.equal(obj.visible, true)
        }
    })

    // Actual filter hides inactive feature and its children, then becomes idempotent
    assert.equal(applyUvrVisibilityFilter(scene, activeSet), true)
    assert.equal(applyUvrVisibilityFilter(scene, activeSet, { dryRun: true }), false)

    let targetBrickPath = ''
    const findPath = (node: Object3D, path: string): boolean => {
        if (node.userData?.['isSubmodel'] && node.userData['submodel'] === inactiveSubName) {
            assert.equal(node.visible, false)
            if (node.children.length > 0) {
                targetBrickPath = `${path}-0`
                return true
            }
        }
        for (let i = 0; i < node.children.length; i++) {
            if (findPath(node.children[i], `${path}-${i}`)) {
                return true
            }
        }
        return false
    }
    assert.equal(findPath(scene, '0'), true)
    assert.ok(targetBrickPath.length > 0)

    const resolvedFeatures = resolveUvrFeaturesAlongPath(scene, targetBrickPath)
    assert.ok(resolvedFeatures.includes('ft_c_batt_large'))
    assert.deepEqual(resolveUvrFeaturesAlongPath(null, targetBrickPath), [])

    // Null activeSubmodels restores visibility
    assert.equal(applyUvrVisibilityFilter(scene, null), true)
    assert.equal(applyUvrVisibilityFilter(scene, null, { dryRun: true }), false)
})

test('canAcceptModelGraphBrickDrop blocks submodel self-drop, descendant cycles, and duplicate submodel cycles', () => {
    const subA = new Group()
    subA.name = 'sub_a.ldr'
    subA.userData['isSubmodel'] = true
    subA.userData['submodel'] = 'sub_a.ldr'

    const childSub = new Group()
    childSub.name = 'sub_b.ldr'
    childSub.userData['isSubmodel'] = true
    childSub.userData['submodel'] = 'sub_b.ldr'

    const targetSub = new Group()
    targetSub.name = 'sub_c.ldr'
    targetSub.userData['isSubmodel'] = true
    targetSub.userData['submodel'] = 'sub_c.ldr'

    const selfTarget = resolveModelGraphBrickDropTarget(subA, false, { path: '0-0' })
    const descendantTarget = resolveModelGraphBrickDropTarget(childSub, false, { path: '0-0-1' })
    const siblingTarget = resolveModelGraphBrickDropTarget(targetSub, false, { path: '0-2' })
    const duplicateTarget = resolveModelGraphBrickDropTarget(subA, false, { path: '0-3' })

    const subDragState = {
        partIds: ['sub-a-id'],
        sourceContainers: new Set<string | null>([null]),
        draggedPaths: ['0-0'],
        draggedSubmodelNames: new Set<string>(['sub_a.ldr'])
    }

    assert.equal(canAcceptModelGraphBrickDrop(selfTarget, subDragState), false)
    assert.equal(canAcceptModelGraphBrickDrop(descendantTarget, subDragState), false)
    assert.equal(canAcceptModelGraphBrickDrop(duplicateTarget, subDragState), false)
    assert.equal(canAcceptModelGraphBrickDrop(siblingTarget, subDragState), true)
})
