import assert from 'node:assert/strict'
import test from 'node:test'

import * as React from 'react'
import * as ReactDOMServer from 'react-dom/server'
import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from 'three'

import { ModelGraph, type ModelGraphRowDecorationContext } from '../src/scripts/components/widgets/ModelGraph'
import { formatModelGraphNodeName } from '../src/scripts/functions/plainLabels'

function makeBrick(name: string, id: string): Group {
    const brick = new Group()
    brick.name = name
    brick.userData['id'] = id
    brick.add(new Mesh(new BoxGeometry(2, 1, 4), new MeshStandardMaterial({ color: 0xcc0000 })))
    return brick
}

function makeSubmodel(name: string, children: Group[]): Group {
    const sub = new Group()
    sub.name = name
    sub.userData['isSubmodel'] = true
    sub.userData['submodel'] = name
    for (const child of children) {
        sub.add(child)
    }
    return sub
}

function createSampleTreeModel(): Group {
    const root = new Group()
    root.name = 'All Parts'

    const wheelsGroup = makeSubmodel('ft_oa_xor_wheels.ldr', [
        makeSubmodel('ft_c_wheels_small.ldr', [makeBrick('3001.dat', 'w-small')]),
        makeSubmodel('ft_c_wheels_sport.ldr', [makeBrick('3002.dat', 'w-sport')])
    ])
    const roofRack = makeSubmodel('ft_oc_roof_rack.ldr', [
        makeBrick('3020.dat', 'rack-brick')
    ])
    const frameGroup = makeSubmodel('pt_frame.ldr', [
        makeBrick('3003.dat', 'frame-brick')
    ])

    root.add(wheelsGroup, roofRack, frameGroup)
    return root
}

test('1. ModelGraph without rowDecorator, treeAriaLabel, or initialExpandedPaths keeps baseline DOM unchanged', () => {
    const model = createSampleTreeModel()

    const baselineHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraph, {
            model,
            readOnly: true,
            uvrVariantSelectionEnabled: true,
            selectedFeatureIds: ['ft_c_wheels_small'],
            activeFeatureIds: ['ft_c_wheels_small']
        })
    )

    const explicitUndefinedHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraph, {
            model,
            readOnly: true,
            uvrVariantSelectionEnabled: true,
            selectedFeatureIds: ['ft_c_wheels_small'],
            activeFeatureIds: ['ft_c_wheels_small'],
            rowDecorator: undefined,
            treeAriaLabel: undefined,
            initialExpandedPaths: undefined
        })
    )

    assert.equal(baselineHtml, explicitUndefinedHtml)
    assert.equal(baselineHtml.includes('role="tree"'), false)
    assert.equal(baselineHtml.includes('aria-label='), true) // toggle buttons have aria-label, root div does not
    assert.equal(baselineHtml.startsWith('<div class="widget model_graph model-tree">'), true)
    assert.equal(baselineHtml.includes('model-graph-row-badges'), false)
    // pt_frame is leaf group so collapsed by default -> its child 3003.dat is not rendered
    const frameBrickLabel = formatModelGraphNodeName('3003.dat')
    assert.equal(baselineHtml.includes(frameBrickLabel), false)
})

test('2. ModelGraph rowDecorator injects rowClassName, .model-graph-row-badges, and combines title cleanly', () => {
    const model = createSampleTreeModel()

    const html = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraph, {
            model,
            readOnly: true,
            uvrVariantSelectionEnabled: true,
            selectedFeatureIds: ['ft_c_wheels_small'],
            activeFeatureIds: ['ft_c_wheels_small'],
            rowDecorator: (ctx: ModelGraphRowDecorationContext) => {
                if (ctx.isRoot) {
                    return undefined
                }
                if (ctx.tierInfo.canonicalId === 'ft_oc_roof_rack') {
                    return {
                        rowClassName: 'is-diff-only-here is-side-a',
                        title: 'Not in v2',
                        badges: React.createElement(
                            'span',
                            { className: 'compare-diff-badge only-here is-side-a' },
                            'Only here'
                        )
                    }
                }
                if (ctx.tierInfo.canonicalId === 'ft_c_wheels_sport') {
                    assert.equal(ctx.isVariantInactive, true)
                    return {
                        rowClassName: 'has-hidden-change',
                        title: 'Changes inside – pick this option to see them',
                        badges: React.createElement('span', { className: 'compare-diff-dot has-hidden-change' })
                    }
                }
                return undefined
            }
        })
    )

    assert.ok(html.includes('model-tree-row model-graph-row is-variant-inactive is-choice-clickable is-diff-only-here is-side-a'))
    assert.ok(html.includes('<span class="model-graph-row-badges"><span class="compare-diff-badge only-here is-side-a">Only here</span></span>'))
    assert.ok(html.includes('title="Not in v2"'))
    // Badges appear right after .model-graph-count
    assert.match(html, /<span class="model-graph-count">1 brick<\/span><span class="model-graph-row-badges">/)
    // Inactive variant row receives decoration with isVariantInactive=true
    assert.ok(html.includes('is-variant-inactive is-choice-clickable has-hidden-change'))
    assert.ok(html.includes('title="Pick 1 option · Changes inside – pick this option to see them"'))
})

test('3. ModelGraph treeAriaLabel sets role="tree" and aria-label on root and initialExpandedPaths expands without selecting', () => {
    const model = createSampleTreeModel()

    const html = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ModelGraph, {
            model,
            readOnly: true,
            treeAriaLabel: 'Model tree v1',
            initialExpandedPaths: ['0-2-0']
        })
    )

    assert.equal(
        html.startsWith('<div class="widget model_graph model-tree" role="tree" aria-label="Model tree v1">'),
        true
    )
    // pt_frame.ldr ('0-2') was expanded to reveal '0-2-0' (3003.dat)
    assert.ok(html.includes(formatModelGraphNodeName('3003.dat')))
    // Expanding via initialExpandedPaths must NOT mark any node button as selected
    assert.equal(html.includes('model-graph-node-btn selected'), false)
})
