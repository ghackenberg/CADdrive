import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as path from 'node:path'
import test from 'node:test'

import * as React from 'react'
import * as ReactDOM from 'react-dom'
import { MemoryRouter, useLocation } from 'react-router-dom'

import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from 'three'

import {
    createFpvDroneUvrDocument,
    CustomLDrawDocument,
    CustomLDrawModelPart,
    parseUvrModel
} from 'productboard-ldraw'

import {
    decodeCompareSelectionQuery,
    encodeCompareSelectionQuery,
    toVariantSelection
} from '../src/scripts/functions/compareHelpers'
import {
    BASIC_PARTS_OPTION_ID,
    BASIC_PARTS_OPTION_LABEL,
    buildCompareOptionTree,
    computeOptionChangeMap,
    isCompareTreePending,
    listUnreachableChanges,
    makeVariantModelCacheKey,
    pickChangesFirstSelection,
    validateCompareSelection
} from '../src/scripts/functions/compareVariants'
import {
    buildConfiguredVariantGroup,
    buildVariantSelectionFromPath,
    clearLeafPrototypeCache,
    clearVariantDocumentCache,
    getLeafPrototypeCacheSize,
    isConfiguredVariantGroup,
    isVariantBuiltGroup,
    isVariantCollageGroup,
    VariantModelCache
} from '../src/scripts/functions/variantCollage'
import {
    COMPARE_OPTIONS_RESET_NOTICE,
    useCompareSelection,
    UseCompareSelectionOptions,
    UseCompareSelectionResult
} from '../src/scripts/hooks/useCompareSelection'

const IDENTITY_ORIENTATION = [
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    0, 0, 0, 1
]

function makePart(
    id: string,
    name: string,
    color = '16',
    x = 0,
    y = 0,
    z = 0,
    orientation: number[] = IDENTITY_ORIENTATION,
    submodel?: string
): CustomLDrawModelPart {
    return {
        id,
        name,
        color,
        position: { x, y, z },
        orientation: [...orientation],
        ...(submodel ? { submodel } : {})
    }
}

function cloneDocument(doc: CustomLDrawDocument): CustomLDrawDocument {
    return JSON.parse(JSON.stringify(doc)) as CustomLDrawDocument
}

function resolveFrontendSrcFile(...segments: string[]): string {
    const candidates = [
        path.resolve(__dirname, '..', '..', '..', 'src', ...segments),
        path.resolve(__dirname, '..', 'src', ...segments)
    ]
    for (const candidate of candidates) {
        if (fs.existsSync(candidate)) {
            return fs.readFileSync(candidate, 'utf8')
        }
    }
    throw new Error(`Could not locate src/${segments.join('/')} from ${__dirname}`)
}

async function withHookDom(run: (root: Element) => Promise<void>): Promise<void> {
    class HookMockNode {
        nodeType: number
        ownerDocument: unknown = null
        childNodes: HookMockNode[] = []
        parentNode: HookMockNode | null = null
        nodeValue: string | null = null
        constructor(nodeType: number, ownerDocument: unknown = null) {
            this.nodeType = nodeType
            this.ownerDocument = ownerDocument
        }
        get firstChild(): HookMockNode | null {
            return this.childNodes[0] ?? null
        }
        get nextSibling(): HookMockNode | null {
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
            if (value && this.ownerDocument && typeof (this.ownerDocument as { createTextNode?: unknown }).createTextNode === 'function') {
                this.appendChild((this.ownerDocument as { createTextNode: (t: string) => HookMockNode }).createTextNode(value))
            }
        }
        appendChild(child: HookMockNode): HookMockNode {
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
        insertBefore(child: HookMockNode, ref: HookMockNode | null): HookMockNode {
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
        removeChild(child: HookMockNode): HookMockNode {
            const idx = this.childNodes.indexOf(child)
            if (idx >= 0) {
                this.childNodes.splice(idx, 1)
                child.parentNode = null
            }
            return child
        }
        contains(other: HookMockNode | null): boolean {
            let cur: HookMockNode | null = other
            while (cur) {
                if (cur === this) {
                    return true
                }
                cur = cur.parentNode
            }
            return false
        }
    }

    class HookMockElement extends HookMockNode {
        tagName: string
        nodeName: string
        namespaceURI = 'http://www.w3.org/1999/xhtml'
        children: HookMockElement[] = []
        style: Record<string, string> = {}
        dataset: Record<string, string> = {}
        constructor(tagName: string, ownerDocument: unknown = null) {
            super(1, ownerDocument)
            this.tagName = tagName.toUpperCase()
            this.nodeName = this.tagName
        }
        override appendChild(child: HookMockNode): HookMockNode {
            super.appendChild(child)
            if (child instanceof HookMockElement && !this.children.includes(child)) {
                this.children.push(child)
            }
            return child
        }
        override removeChild(child: HookMockNode): HookMockNode {
            super.removeChild(child)
            if (child instanceof HookMockElement) {
                const idx = this.children.indexOf(child)
                if (idx >= 0) {
                    this.children.splice(idx, 1)
                }
            }
            return child
        }
        setAttribute(): void { /* noop */ }
        removeAttribute(): void { /* noop */ }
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
    const doc = {
        nodeType: 9,
        documentElement: null as unknown as HookMockElement,
        body: null as unknown as HookMockElement,
        activeElement: null as unknown as HookMockElement | null,
        createElement: (tag: string) => new HookMockElement(tag, doc),
        createElementNS: (_ns: string, tag: string) => new HookMockElement(tag, doc),
        createTextNode: (text: string) => {
            const node = new HookMockNode(3, doc)
            node.nodeValue = text
            return node
        },
        contains: (other: HookMockNode | null) => doc.documentElement.contains(other),
        addEventListener: () => { /* noop */ },
        removeEventListener: () => { /* noop */ }
    }
    doc.documentElement = new HookMockElement('html', doc)
    doc.body = new HookMockElement('body', doc)
    doc.documentElement.appendChild(doc.body)
    doc.activeElement = doc.body
    const root = new HookMockElement('div', doc)
    doc.body.appendChild(root)
    g.document = doc
    g.Node = HookMockNode
    g.HTMLElement = HookMockElement
    g.window = {
        document: doc,
        HTMLIFrameElement: class MockHTMLIFrameElement {},
        getSelection: (): null => null,
        addEventListener: () => { /* noop */ },
        removeEventListener: () => { /* noop */ },
        setTimeout: globalThis.setTimeout.bind(globalThis),
        clearTimeout: globalThis.clearTimeout.bind(globalThis),
        requestAnimationFrame: () => 1,
        cancelAnimationFrame: () => { /* noop */ }
    }

    try {
        await run(root as unknown as Element)
    } finally {
        ReactDOM.unmountComponentAtNode(root as unknown as Element)
        await new Promise(resolve => setTimeout(resolve, 15))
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

test('buildCompareOptionTree merges A/B option trees with both/only-a/only-b presence, nested subGroups, and Basic parts', () => {
    const docA = cloneDocument(createFpvDroneUvrDocument())
    docA.parts.push(
        makePart('root-basic-1', '3001.dat', '4', 0, 20, 0),
        makePart('root-only-a', 'ft_oc_bumper_a.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_oc_bumper_a.ldr')
    )
    docA.submodels.push(
        {
            name: 'ft_oc_bumper_a.ldr',
            parts: [makePart('b-a-ref', 'pt_bumper_a.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'pt_bumper_a.ldr')]
        },
        {
            name: 'pt_bumper_a.ldr',
            parts: [makePart('b-a-brick', '3023.dat', '4', 0, 0, 0)]
        }
    )

    const docB = cloneDocument(createFpvDroneUvrDocument())
    docB.parts.push(
        makePart('root-basic-1', '3001.dat', '4', 0, 20, 0),
        makePart('root-pkg-b', 'ft_oc_telemetry_pkg.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_oc_telemetry_pkg.ldr')
    )
    docB.submodels.push(
        {
            name: 'ft_oc_telemetry_pkg.ldr',
            parts: [
                makePart('tel-sub', 'ft_oa_xor_antenna.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_oa_xor_antenna.ldr')
            ]
        },
        {
            name: 'ft_oa_xor_antenna.ldr',
            parts: [
                makePart('ant-short', 'ft_c_antenna_short.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_c_antenna_short.ldr'),
                makePart('ant-long', 'ft_c_antenna_long.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_c_antenna_long.ldr')
            ]
        },
        {
            name: 'ft_c_antenna_short.ldr',
            parts: [makePart('ant-s-brick', '3062b.dat', '0', 0, 0, 0)]
        },
        {
            name: 'ft_c_antenna_long.ldr',
            parts: [makePart('ant-l-brick', '3062b.dat', '4', 0, -24, 0)]
        }
    )

    const tree = buildCompareOptionTree(docA, docB)

    assert.equal(tree.featurePresenceById['ft_c_frame_small'], 'both')
    assert.equal(tree.featurePresenceById['ft_oc_bumper_a'], 'only-a')
    assert.equal(tree.featurePresenceById['ft_oc_telemetry_pkg'], 'only-b')
    assert.equal(tree.featurePresenceById['ft_c_antenna_short'], 'only-b')
    assert.equal(tree.featurePresenceById[BASIC_PARTS_OPTION_ID], 'both')

    const pkgGroup = tree.groups.find(g => g.id === 'ft_oc_telemetry_pkg')
    assert.ok(pkgGroup)
    assert.equal(pkgGroup.presence, 'only-b')
    const pkgNode = pkgGroup.options[0]
    assert.ok(pkgNode)
    assert.equal(pkgNode.selectable, true)
    assert.equal(pkgNode.subGroups.length, 1)

    const antennaSubGroup = pkgNode.subGroups[0]
    assert.ok(antennaSubGroup)
    assert.equal(antennaSubGroup.id, 'ft_oa_xor_antenna')
    assert.equal(antennaSubGroup.kind, 'xor')
    assert.deepEqual(
        antennaSubGroup.options.map(o => o.id),
        ['ft_c_antenna_short', 'ft_c_antenna_long']
    )
    assert.equal(antennaSubGroup.options.every(o => o.selectable), true)

    const basicGroup = tree.groups.find(g => g.id === BASIC_PARTS_OPTION_ID)
    assert.ok(basicGroup)
    assert.equal(basicGroup.isBasicParts, true)
    assert.equal(basicGroup.label, BASIC_PARTS_OPTION_LABEL)
    const basicOption = basicGroup.options[0]
    assert.ok(basicOption)
    assert.equal(basicOption.id, BASIC_PARTS_OPTION_ID)
    assert.equal(basicOption.label, BASIC_PARTS_OPTION_LABEL)
    assert.equal(basicOption.selectable, false)
    assert.ok(tree.allOptionIds.includes(BASIC_PARTS_OPTION_ID))
})

test('computeOptionChangeMap detects diffs outside ct_* variants, inside nested pt_* submodels, on unassignedRootParts, and propagates to abstract parents', () => {
    const docA = cloneDocument(createFpvDroneUvrDocument())
    // Add an optional feature NOT referenced by any ct_* configuration
    docA.parts.push(
        makePart('root-led', 'ft_oc_led_strip.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_oc_led_strip.ldr'),
        makePart('root-base-brick', '3001.dat', '4', 0, 10, 0)
    )
    docA.submodels.push(
        {
            name: 'ft_oc_led_strip.ldr',
            parts: [makePart('led-ref', 'pt_led_outer.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'pt_led_outer.ldr')]
        },
        {
            name: 'pt_led_outer.ldr',
            parts: [makePart('led-inner-ref', 'pt_led_inner.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'pt_led_inner.ldr')]
        },
        {
            name: 'pt_led_inner.ldr',
            parts: [makePart('led-brick', '3024.dat', '14', 0, 0, 0)]
        }
    )

    const docB = cloneDocument(docA)
    // 1) Mutate nested pt_led_inner color (feature not in any ct_* config)
    const ledInnerB = docB.submodels.find(s => s.name === 'pt_led_inner.ldr')
    assert.ok(ledInnerB && ledInnerB.parts[0])
    ledInnerB.parts[0].color = '27'

    // 2) Mutate position inside pt_lipo_1300mAh (used by ft_c_batt_large under abstract ft_ma_xor_battery_size)
    const battLargeB = docB.submodels.find(s => s.name === 'pt_lipo_1300mAh.ldr')
    assert.ok(battLargeB && battLargeB.parts[0])
    battLargeB.parts[0].position.x += 12

    // 3) Mutate unassigned root part orientation (16-element LDraw orientation matrix)
    const rootBrickB = docB.parts.find(p => p.id === 'root-base-brick')
    assert.ok(rootBrickB)
    rootBrickB.orientation = [
        0, 0, -1, 0,
        0, 1, 0, 0,
        1, 0, 0, 0,
        0, 0, 0, 1
    ]

    // 4) Add an only-b option
    docB.parts.push(
        makePart('root-gps', 'ft_oc_gps.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_oc_gps.ldr')
    )
    docB.submodels.push(
        {
            name: 'ft_oc_gps.ldr',
            parts: [makePart('gps-leaf', '4073.dat', '72', 0, 0, 0)]
        }
    )

    const changeMap = computeOptionChangeMap(docA, docB)

    assert.equal(changeMap['ft_oc_led_strip'], 'changed')
    assert.equal(changeMap['ft_c_batt_large'], 'changed')
    assert.equal(changeMap['ft_ma_xor_battery_size'], 'changed')
    assert.equal(changeMap['ft_c_batt_small'], 'same')
    assert.equal(changeMap['ft_c_cover_small'], 'same')
    assert.equal(changeMap['ft_ma_xor_cover_size'], 'same')
    assert.equal(changeMap['ft_oc_gps'], 'only-b')
    assert.equal(changeMap[BASIC_PARTS_OPTION_ID], 'changed')
})

test('pickChangesFirstSelection, listUnreachableChanges, and validateCompareSelection handle XOR conflicts, EXCL constraints, unselected changes, and cross-side unknowns', () => {
    const docA = cloneDocument(createFpvDroneUvrDocument())
    // Add optional features to test EXCL constraint conflict + unselected changed feature
    docA.parts.push(
        makePart('root-turbo', 'ft_oc_turbo (EXCL: ft_c_frame_small).ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_oc_turbo (EXCL: ft_c_frame_small).ldr'),
        makePart('root-beacon', 'ft_oc_beacon.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_oc_beacon.ldr')
    )
    docA.submodels.push(
        {
            name: 'ft_oc_turbo (EXCL: ft_c_frame_small).ldr',
            parts: [makePart('turbo-brick', '3062b.dat', '4', 0, 0, 0)]
        },
        {
            name: 'ft_oc_beacon.ldr',
            parts: [makePart('beacon-brick', '4073.dat', '14', 0, 0, 0)]
        }
    )

    const docB = cloneDocument(docA)
    // Change both ft_c_frame_small and ft_c_frame_large (XOR siblings), plus ft_oc_turbo, plus ft_oc_beacon
    const armSmallB = docB.submodels.find(s => s.name === 'pt_arm_sm.ldr')
    const armLargeB = docB.submodels.find(s => s.name === 'pt_arm_lg.ldr')
    const turboB = docB.submodels.find(s => s.name === 'ft_oc_turbo (EXCL: ft_c_frame_small).ldr')
    const beaconB = docB.submodels.find(s => s.name === 'ft_oc_beacon.ldr')
    assert.ok(armSmallB?.parts[0] && armLargeB?.parts[0] && turboB?.parts[0] && beaconB?.parts[0])
    armSmallB.parts[0].color = '4'
    armLargeB.parts[0].color = '1'
    turboB.parts[0].color = '14'
    beaconB.parts[0].color = '4'

    // Also add an only-b optional feature for cross-side validation test
    docB.parts.push(
        makePart('root-radar', 'ft_oc_radar.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_oc_radar.ldr')
    )
    docB.submodels.push({
        name: 'ft_oc_radar.ldr',
        parts: [makePart('radar-brick', '4073.dat', '1', 0, 0, 0)]
    })

    const changeMap = computeOptionChangeMap(docA, docB)
    const changesFirst = pickChangesFirstSelection(docA, docB, changeMap)

    // Base default selects ft_c_frame_small, so XOR sibling ft_c_frame_large should not also be selected
    assert.ok(changesFirst.includes('ft_c_frame_small'))
    assert.ok(!changesFirst.includes('ft_c_frame_large'))
    assert.ok(changesFirst.includes('ft_oc_beacon'))

    // Inspect unreachable reasons relative to a small-frame selection where beacon is unselected
    const selectedSmall = ['ft_c_frame_small', 'ft_c_cover_small', 'ft_c_batt_small', 'ft_c_prop_small']
    const unreachable = listUnreachableChanges(docA, docB, changeMap, selectedSmall)

    const xorItem = unreachable.find(item => item.featureId === 'ft_c_frame_large')
    assert.ok(xorItem)
    assert.equal(xorItem.reason, 'xor_conflict')
    assert.deepEqual(xorItem.conflictingFeatureIds, ['ft_c_frame_small'])

    const exclItem = unreachable.find(item => item.featureId === 'ft_oc_turbo')
    assert.ok(exclItem)
    assert.equal(exclItem.reason, 'constraint_conflict')
    assert.deepEqual(exclItem.conflictingFeatureIds, ['ft_c_frame_small'])

    const unselectedItem = unreachable.find(item => item.featureId === 'ft_oc_beacon')
    assert.ok(unselectedItem)
    assert.equal(unselectedItem.reason, 'unselected')
    assert.deepEqual(unselectedItem.conflictingFeatureIds, [])

    // Cross-side unknown_feature filtering: selecting ft_oc_radar (only in B) produces 0 violations
    const validWithOnlyB = validateCompareSelection(docA, docB, [...selectedSmall, 'ft_oc_radar'])
    assert.ok(validWithOnlyB.validationA?.violations.some(v => v.kind === 'unknown_feature'))
    assert.deepEqual(validWithOnlyB.violations, [])

    // Truly unknown feature on both sides or invalid EXCL still reports violation
    const invalidBoth = validateCompareSelection(docA, docB, [...selectedSmall, 'ft_oc_nonexistent'])
    assert.ok(invalidBoth.violations.some(v => v.kind === 'unknown_feature' && v.targetFeatureIds.includes('ft_oc_nonexistent')))

    const invalidExcl = validateCompareSelection(docA, docB, [...selectedSmall, 'ft_oc_turbo'])
    assert.ok(invalidExcl.violations.some(v => v.kind === 'local_excl'))
})

test('buildConfiguredVariantGroup reuses LEAF_PROTOTYPE_CACHE across builds, clears cleanly, and makeVariantModelCacheKey canonicalizes keys', async () => {
    clearLeafPrototypeCache()
    clearVariantDocumentCache()
    try {
        const doc = createFpvDroneUvrDocument()
        const uvr = parseUvrModel(doc)
        const cfgUltralight = uvr.configurations.find(c => c.id === 'ct_ultralight')
        const cfgFreestyle = uvr.configurations.find(c => c.id === 'ct_freestyle')
        assert.ok(cfgUltralight && cfgFreestyle)

        const loadedSnippets: string[] = []
        let envCalls = 0
        const deps = {
            ensureEnvironment: async () => {
                envCalls += 1
            },
            loadSnippet: async (snippet: string) => {
                loadedSnippets.push(snippet)
                const g = new Group()
                const mesh = new Mesh(new BoxGeometry(10, 10, 10), new MeshBasicMaterial())
                g.add(mesh)
                return g
            }
        }

        const encodeDoc = (d: CustomLDrawDocument): ArrayBuffer => {
            const bytes = new TextEncoder().encode(JSON.stringify(d))
            return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
        }
        const loadFile = async () => encodeDoc(doc)

        const group1 = await buildVariantSelectionFromPath(
            'drone-v1.ldraw-model',
            { mode: 'features', featureIds: cfgUltralight.requiredFeatures },
            { deps, loadFile }
        )
        assert.ok(group1)
        assert.equal(isConfiguredVariantGroup(group1), true)
        assert.equal(isVariantBuiltGroup(group1), true)
        assert.equal(isVariantCollageGroup(group1), false)
        assert.equal(envCalls, 1)
        const initialLeafCount = loadedSnippets.length
        assert.ok(initialLeafCount > 0)
        assert.equal(getLeafPrototypeCacheSize(), initialLeafCount)

        // Building a second variant shares existing leaves and only loads newly needed color::name pairs
        const group2 = await buildVariantSelectionFromPath(
            'drone-v1.ldraw-model',
            { mode: 'features', featureIds: cfgFreestyle.requiredFeatures },
            { deps, loadFile }
        )
        assert.ok(group2)
        assert.equal(isConfiguredVariantGroup(group2), true)
        assert.equal(loadedSnippets.length, getLeafPrototypeCacheSize())
        assert.equal(envCalls, 2)

        // Building the full 150% document caches any remaining leaves, then a second call hits 100% cache (0 extra loadSnippet or ensureEnvironment calls)
        const directGroup = await buildConfiguredVariantGroup(doc, { name: 'Direct', deps })
        assert.equal(isConfiguredVariantGroup(directGroup), true)
        const countAfterFullBuild = loadedSnippets.length
        const envCallsAfterFullBuild = envCalls
        assert.equal(getLeafPrototypeCacheSize(), countAfterFullBuild)

        const cachedDirectGroup = await buildConfiguredVariantGroup(doc, { name: 'DirectCached', deps })
        assert.equal(isConfiguredVariantGroup(cachedDirectGroup), true)
        assert.equal(loadedSnippets.length, countAfterFullBuild)
        assert.equal(envCalls, envCallsAfterFullBuild)

        // Clearing leaf prototype cache forces a fresh load on next build
        clearLeafPrototypeCache()
        assert.equal(getLeafPrototypeCacheSize(), 0)
        await buildConfiguredVariantGroup(doc, { name: 'AfterClear', deps })
        assert.ok(loadedSnippets.length > countAfterFullBuild)

        // makeVariantModelCacheKey canonicalizes and sorts feature IDs
        assert.equal(makeVariantModelCacheKey('v1.ldraw-model'), 'v1.ldraw-model')
        assert.equal(makeVariantModelCacheKey('v1.ldraw-model', { mode: 'all' }), 'v1.ldraw-model#__all__')
        assert.equal(makeVariantModelCacheKey('v1.ldraw-model', { mode: 'collage' }), 'v1.ldraw-model#__collage__')
        assert.equal(
            makeVariantModelCacheKey('v1.ldraw-model', {
                mode: 'features',
                featureIds: ['ft_c_prop_small.ldr', 'ft_c_frame_small (REQ: ft_c_cover_small)', 'ft_c_prop_small']
            }),
            'v1.ldraw-model#ft_c_frame_small,ft_c_prop_small'
        )
    } finally {
        clearLeafPrototypeCache()
        clearVariantDocumentCache()
    }
})

test('VariantModelCache handles LRU eviction, ref-counted delayed disposal, clearPath invalidation, and stale inflight discard', async () => {
    const disposedGroups: Group[] = []
    const cache = new VariantModelCache({
        maxEntries: 2,
        disposeGroup: g => {
            disposedGroups.push(g)
        }
    })

    const g1 = new Group()
    g1.name = 'g1'
    const g2 = new Group()
    g2.name = 'g2'
    const g3 = new Group()
    g3.name = 'g3'

    const k1 = makeVariantModelCacheKey('a.ldraw-model', { mode: 'features', featureIds: ['ft_1'] })
    const k2 = makeVariantModelCacheKey('a.ldraw-model', { mode: 'features', featureIds: ['ft_2'] })
    const k3 = makeVariantModelCacheKey('b.ldraw-model', { mode: 'all' })

    // Acquire g1 so eviction delays disposal until release
    cache.set(k1, 'a.ldraw-model', g1)
    assert.equal(cache.acquire(g1), 1)
    cache.set(k2, 'a.ldraw-model', g2)

    // Touch k1 via get so k2 becomes LRU
    assert.equal(cache.get(k1), g1)
    cache.set(k3, 'b.ldraw-model', g3)
    assert.deepEqual(disposedGroups, [g2])
    assert.equal(cache.get(k2), undefined)

    // Now set a 4th entry on b.ldraw-model to evict k1 while g1 still has refCount = 1
    const g4 = new Group()
    g4.name = 'g4'
    const k4 = makeVariantModelCacheKey('b.ldraw-model', { mode: 'collage' })
    cache.set(k4, 'b.ldraw-model', g4)

    const g1State = cache.getEntryState(g1)
    assert.ok(g1State)
    assert.equal(g1State.refCount, 1)
    assert.equal(g1State.pendingDisposal, true)
    assert.equal(g1State.disposed, false)
    assert.equal(disposedGroups.includes(g1), false)

    // Release g1 triggers delayed disposal
    assert.equal(cache.release(g1), 0)
    assert.equal(disposedGroups.includes(g1), true)
    assert.equal(cache.getEntryState(g1), undefined)

    // clearPath invalidates path entries and discards stale inflight builds
    let resolveInflight: ((group: Group | null) => void) | undefined
    const staleGroup = new Group()
    staleGroup.name = 'stale-inflight'
    const kStale = makeVariantModelCacheKey('a.ldraw-model', { mode: 'features', featureIds: ['ft_stale'] })

    const inflightPromise = cache.getOrBuild(
        kStale,
        'a.ldraw-model',
        () => new Promise<Group | null>(resolve => {
            resolveInflight = resolve
        })
    )
    assert.equal(cache.getGeneration('a.ldraw-model'), 0)
    cache.clearPath('a.ldraw-model')
    assert.equal(cache.getGeneration('a.ldraw-model'), 1)
    assert.equal(cache.getGeneration('b.ldraw-model'), 0)
    assert.ok(cache.get(k3))

    assert.ok(resolveInflight)
    resolveInflight(staleGroup)
    const inflightResult = await inflightPromise
    assert.equal(inflightResult, null)
    assert.equal(cache.get(kStale), undefined)
    assert.equal(disposedGroups.includes(staleGroup), true)
})

test('QueryCodec decodes, encodes preserving unrelated params like useEmulators=0, and maps toVariantSelection', () => {
    assert.equal(decodeCompareSelectionQuery(''), null)
    assert.equal(decodeCompareSelectionQuery(null), null)
    assert.equal(decodeCompareSelectionQuery('?useEmulators=0'), null)
    assert.deepEqual(decodeCompareSelectionQuery('?show=all&useEmulators=0'), { mode: 'all' })
    assert.deepEqual(decodeCompareSelectionQuery('?show=collage'), { mode: 'collage' })
    assert.deepEqual(decodeCompareSelectionQuery('?variant=ct_long-range (ft_c_frame_large).ldr'), {
        mode: 'variant',
        variantId: 'ct_long-range'
    })
    assert.deepEqual(decodeCompareSelectionQuery('?options=ft_a.ldr,ft_b (REQ: ft_a),ft_a'), {
        mode: 'options',
        featureIds: ['ft_a', 'ft_b']
    })

    assert.equal(
        encodeCompareSelectionQuery({ mode: 'all' }, '?useEmulators=0&variant=ct_ultralight'),
        '?useEmulators=0&show=all'
    )
    assert.equal(
        encodeCompareSelectionQuery({ mode: 'collage' }, '?useEmulators=0&show=all'),
        '?useEmulators=0&show=collage'
    )
    assert.equal(
        encodeCompareSelectionQuery({ mode: 'variant', variantId: 'ct_freestyle.ldr' }, '?useEmulators=0&options=ft_a'),
        '?useEmulators=0&variant=ct_freestyle'
    )
    assert.equal(
        encodeCompareSelectionQuery({ mode: 'options', featureIds: ['ft_a.ldr', 'ft_b', 'ft_a'] }, '?useEmulators=0'),
        '?useEmulators=0&options=ft_a%2Cft_b'
    )
    assert.equal(
        encodeCompareSelectionQuery({ mode: 'changes-first' }, '?useEmulators=0&options=ft_a'),
        '?useEmulators=0'
    )
    assert.equal(
        encodeCompareSelectionQuery({ mode: 'changes-first' }, '?variant=ct_ultralight'),
        ''
    )

    assert.deepEqual(toVariantSelection('all'), { mode: 'all' })
    assert.deepEqual(toVariantSelection('collage'), { mode: 'collage' })
    assert.deepEqual(
        toVariantSelection('changes-first', ['ft_frame.ldr', 'ft_prop', 'ft_frame']),
        { mode: 'features', featureIds: ['ft_frame', 'ft_prop'] }
    )
    assert.deepEqual(
        toVariantSelection({ mode: 'options', featureIds: ['ft_c_frame_small'] }),
        { mode: 'features', featureIds: ['ft_c_frame_small'] }
    )
})

test('QueryCodec decodes and encodes dual-compare optionsB, variantB, and link=off without adding extra keys when absent', () => {
    const legacyVariant = decodeCompareSelectionQuery('?variant=ct_long-range.ldr')
    assert.deepEqual(legacyVariant, { mode: 'variant', variantId: 'ct_long-range' })
    assert.ok(legacyVariant)
    assert.equal(Object.prototype.hasOwnProperty.call(legacyVariant, 'variantB'), false)
    assert.equal(Object.prototype.hasOwnProperty.call(legacyVariant, 'optionsB'), false)
    assert.equal(Object.prototype.hasOwnProperty.call(legacyVariant, 'linked'), false)

    const legacyOptions = decodeCompareSelectionQuery('?options=ft_a')
    assert.deepEqual(legacyOptions, { mode: 'options', featureIds: ['ft_a'] })
    assert.ok(legacyOptions)
    assert.equal(Object.prototype.hasOwnProperty.call(legacyOptions, 'variantB'), false)
    assert.equal(Object.prototype.hasOwnProperty.call(legacyOptions, 'optionsB'), false)
    assert.equal(Object.prototype.hasOwnProperty.call(legacyOptions, 'linked'), false)

    assert.deepEqual(
        decodeCompareSelectionQuery('?options=ft_a.ldr&optionsB=ft_b.ldr,ft_c (REQ: ft_b),ft_b&link=off'),
        {
            mode: 'options',
            featureIds: ['ft_a'],
            optionsB: ['ft_b', 'ft_c'],
            linked: false
        }
    )
    assert.deepEqual(
        decodeCompareSelectionQuery('?variant=ct_ultralight.ldr&variantB=ct_freestyle (ft_a).ldr&optionsB=ft_ignored&link=false'),
        {
            mode: 'variant',
            variantId: 'ct_ultralight',
            variantB: 'ct_freestyle',
            linked: false
        }
    )
    assert.deepEqual(
        decodeCompareSelectionQuery('?link=off'),
        { mode: 'changes-first', linked: false }
    )
    assert.deepEqual(
        decodeCompareSelectionQuery('?link=0&useEmulators=0'),
        { mode: 'changes-first', linked: false }
    )
    assert.deepEqual(
        decodeCompareSelectionQuery('?optionsB=ft_b.ldr'),
        { mode: 'changes-first', optionsB: ['ft_b'] }
    )
    assert.deepEqual(
        decodeCompareSelectionQuery('?variantB=ct_freestyle.ldr&link=off'),
        { mode: 'changes-first', variantB: 'ct_freestyle', linked: false }
    )
    assert.deepEqual(
        decodeCompareSelectionQuery('?show=all&variantB=ct_freestyle&optionsB=ft_a&link=off'),
        { mode: 'all', linked: false }
    )
    assert.equal(decodeCompareSelectionQuery('?link=on&useEmulators=0'), null)

    assert.equal(
        encodeCompareSelectionQuery(
            {
                mode: 'options',
                featureIds: ['ft_a.ldr'],
                optionsB: ['ft_b.ldr', 'ft_c', 'ft_b'],
                linked: false
            },
            '?useEmulators=0'
        ),
        '?useEmulators=0&options=ft_a&optionsB=ft_b%2Cft_c&link=off'
    )
    assert.equal(
        encodeCompareSelectionQuery(
            {
                mode: 'variant',
                variantId: 'ct_ultralight.ldr',
                variantB: 'ct_freestyle.ldr',
                linked: true
            },
            '?useEmulators=0&optionsB=ft_old&link=off'
        ),
        '?useEmulators=0&variant=ct_ultralight&variantB=ct_freestyle'
    )
    assert.equal(
        encodeCompareSelectionQuery(
            { mode: 'changes-first', optionsB: ['ft_x'], linked: false },
            '?useEmulators=0&variant=ct_old&variantB=ct_old_b'
        ),
        '?useEmulators=0&optionsB=ft_x&link=off'
    )
    assert.equal(
        encodeCompareSelectionQuery(
            { mode: 'all' },
            '?useEmulators=0&options=ft_a&optionsB=ft_b&variantB=ct_b&link=off'
        ),
        '?useEmulators=0&show=all'
    )
    assert.equal(
        encodeCompareSelectionQuery(
            { mode: 'collage', variantB: 'ct_b', optionsB: ['ft_b'], linked: false },
            '?useEmulators=0&variant=ct_a&variantB=ct_b&optionsB=ft_b'
        ),
        '?useEmulators=0&show=collage&link=off'
    )
    assert.equal(
        encodeCompareSelectionQuery(
            { mode: 'changes-first' },
            '?useEmulators=0&options=ft_a&optionsB=ft_b&variantB=ct_b&link=off'
        ),
        '?useEmulators=0'
    )
})

test('useCompareSelection supports MemoryRouter sync, mode switches, toggle/reveal/nextUnreachableChange, debounceMs, and stale query reset', async () => {
    const flush = (ms = 25) => new Promise(resolve => setTimeout(resolve, ms))

    const docA = cloneDocument(createFpvDroneUvrDocument())
    const docB = cloneDocument(createFpvDroneUvrDocument())
    // Change large frame & large battery so unreachableChanges has entries when small frame is selected
    const armLgB = docB.submodels.find(s => s.name === 'pt_arm_lg.ldr')
    const batLgB = docB.submodels.find(s => s.name === 'pt_lipo_1300mAh.ldr')
    assert.ok(armLgB?.parts[0] && batLgB?.parts[0])
    armLgB.parts[0].color = '4'
    batLgB.parts[0].color = '14'

    await withHookDom(async root => {
        let latestHook: UseCompareSelectionResult | undefined
        let latestRouterSearch = ''

        const RouterHarness = (props: {
            hookProps: UseCompareSelectionOptions
        }) => {
            const loc = useLocation()
            latestRouterSearch = loc.search
            latestHook = useCompareSelection(props.hookProps)
            return React.createElement('div', null, latestHook.mode)
        }

        const renderInRouter = (
            initialEntry: string,
            hookProps: UseCompareSelectionOptions
        ) => {
            ReactDOM.render(
                React.createElement(
                    MemoryRouter,
                    { initialEntries: [initialEntry] },
                    React.createElement(RouterHarness, { hookProps })
                ),
                root
            )
        }

        // 1) Stale ?variant= on mount resets to changes-first, emits resetNotice, calls onOptionsReset, and preserves ?useEmulators=0
        const resetNotices: string[] = []
        renderInRouter('/products/p1/compare/v1+v2?variant=ct_missing_variant&useEmulators=0', {
            pairKey: 'v1+v2',
            uvrA: docA,
            uvrB: docB,
            debounceMs: 50,
            onOptionsReset: notice => resetNotices.push(notice)
        })
        await flush()

        assert.ok(latestHook)
        assert.equal(latestHook.mode, 'changes-first')
        assert.equal(latestHook.resetNotice, COMPARE_OPTIONS_RESET_NOTICE)
        assert.deepEqual(resetNotices, [COMPARE_OPTIONS_RESET_NOTICE])
        assert.equal(latestRouterSearch, '?useEmulators=0')
        assert.deepEqual(latestHook.variantSelection, latestHook.immediateVariantSelection)

        latestHook.dismissResetNotice()
        await flush()
        assert.equal(latestHook.resetNotice, null)

        // 2) Debounce on interactive toggleOption vs immediate updates on setMode / selectVariant / revealOption / nextUnreachableChange
        const beforeToggleSelection = latestHook.variantSelection
        latestHook.toggleOption('ft_c_batt_medium')
        await flush(10)

        assert.equal(latestHook.mode, 'options')
        assert.ok(latestHook.selectedFeatureIds.includes('ft_c_batt_medium'))
        assert.ok(latestRouterSearch.includes('useEmulators=0'))
        assert.ok(latestRouterSearch.includes('options='))
        assert.equal(latestHook.immediateVariantSelection.mode, 'features')
        // Debounce (50ms) has not elapsed yet at 10ms, so variantSelection still holds prior selection
        assert.deepEqual(latestHook.variantSelection, beforeToggleSelection)

        await flush(65)
        assert.deepEqual(latestHook.variantSelection, latestHook.immediateVariantSelection)

        // selectVariant updates URL & matchingVariantId
        latestHook.selectVariant('ct_long-range')
        await flush(70)
        assert.equal(latestHook.mode, 'variant')
        assert.equal(latestHook.matchingVariantId, 'ct_long-range')
        assert.ok(latestRouterSearch.includes('variant=ct_long-range'))
        assert.ok(latestRouterSearch.includes('useEmulators=0'))

        // setMode('all') -> setMode('collage') -> resetToChangesFirst()
        latestHook.setMode('all')
        await flush(70)
        assert.equal(latestHook.mode, 'all')
        assert.deepEqual(latestHook.variantSelection, { mode: 'all' })
        assert.equal(latestRouterSearch, '?useEmulators=0&show=all')

        latestHook.setMode('collage')
        await flush(70)
        assert.equal(latestHook.mode, 'collage')
        assert.deepEqual(latestHook.variantSelection, { mode: 'collage' })
        assert.equal(latestRouterSearch, '?useEmulators=0&show=collage')

        latestHook.resetToChangesFirst()
        await flush(70)
        assert.equal(latestHook.mode, 'changes-first')
        assert.equal(latestRouterSearch, '?useEmulators=0')

        // Select small-frame configuration so large-frame changes are unreachable, then step through nextUnreachableChange & revealOption
        latestHook.selectVariant('ct_ultralight')
        await flush(70)
        assert.ok(latestHook.unreachableChanges.length >= 2)
        const stepped1 = latestHook.nextUnreachableChange()
        await flush(70)
        assert.ok(stepped1)
        assert.ok(latestHook.selectedFeatureIds.includes(stepped1.featureId))

        latestHook.revealOption('ft_c_batt_small')
        await flush(70)
        assert.ok(latestHook.selectedFeatureIds.includes('ft_c_batt_small'))

        // 3) PairKey switch triggers immediate variantSelection bypass (no wait for 5000ms debounce) & stale ?options= reset on search/pairKey change
        ReactDOM.unmountComponentAtNode(root)
        let spySearch = '?options=ft_nonexistent&useEmulators=0'
        const spySearches: string[] = []
        const spyResets: string[] = []

        const StaticHarness = (props: UseCompareSelectionOptions) => {
            latestHook = useCompareSelection(props)
            return React.createElement('div', null, latestHook.mode)
        }
        const renderStatic = (hookProps: UseCompareSelectionOptions) => {
            ReactDOM.render(
                React.createElement(
                    MemoryRouter,
                    { initialEntries: ['/products/p1/compare/v1+v2'] },
                    React.createElement(StaticHarness, hookProps)
                ),
                root
            )
        }

        // Initial load with null models, then load models -> immediate bypass even with large debounceMs
        renderStatic({
            pairKey: 'v1+v2',
            uvrA: null,
            uvrB: null,
            search: '?useEmulators=0',
            onSearchChange: s => {
                spySearch = s
                spySearches.push(s)
            },
            debounceMs: 5000
        })
        await flush()
        assert.deepEqual(latestHook?.variantSelection, { mode: 'features', featureIds: [] })

        // Model arrives: initial load bypasses 5000ms debounce immediately
        renderStatic({
            pairKey: 'v1+v2',
            uvrA: docA,
            uvrB: docB,
            search: '?useEmulators=0',
            onSearchChange: s => {
                spySearch = s
                spySearches.push(s)
            },
            debounceMs: 5000
        })
        await flush()
        assert.ok(latestHook)
        assert.deepEqual(latestHook.variantSelection, latestHook.immediateVariantSelection)
        assert.ok(latestHook.selectedFeatureIds.length > 0)

        // Switching to stale ?options= on pairKey change triggers reset & preserves ?useEmulators=0
        renderStatic({
            pairKey: 'v2+v3',
            uvrA: docA,
            uvrB: docB,
            search: '?options=ft_nonexistent&useEmulators=0',
            onSearchChange: s => {
                spySearch = s
                spySearches.push(s)
            },
            onOptionsReset: n => spyResets.push(n),
            debounceMs: 5000
        })
        await flush()
        assert.equal(latestHook.mode, 'changes-first')
        assert.equal(latestHook.resetNotice, COMPARE_OPTIONS_RESET_NOTICE)
        assert.deepEqual(spyResets, [COMPARE_OPTIONS_RESET_NOTICE])
        assert.equal(spySearch, '?useEmulators=0')
        assert.ok(spySearches.includes('?useEmulators=0'))
        assert.deepEqual(latestHook.variantSelection, latestHook.immediateVariantSelection)

        // debounceMs <= 0 updates synchronously-fast without waiting for timer
        renderStatic({
            pairKey: 'v2+v3',
            uvrA: docA,
            uvrB: docB,
            search: '?useEmulators=0',
            onSearchChange: s => {
                spySearch = s
                spySearches.push(s)
            },
            debounceMs: 0
        })
        await flush()
        latestHook.toggleOption('ft_c_batt_medium')
        await flush()
        assert.deepEqual(latestHook.variantSelection, latestHook.immediateVariantSelection)
        assert.ok(latestHook.selectedFeatureIds.includes('ft_c_batt_medium'))
    })
})

test('FileView3D and VersionView3D preserve variantSelection, cache, disposal, and streaming contracts', () => {
    const fileView3d = resolveFrontendSrcFile('scripts', 'components', 'widgets', 'FileView3D.tsx')
    const versionView3d = resolveFrontendSrcFile('scripts', 'components', 'widgets', 'VersionView3D.tsx')

    for (const token of [
        'variantSelection',
        'makeVariantModelCacheKey',
        'disposeReplayGroup',
        'VARIANT_MODEL_CACHE',
        'isVariantBuiltGroup',
        'app-mono-icon',
        '<ModelView3D',
        'isCompareLDrawStream',
        'isCompareStreamLoading',
        'isAnyStreamLoading',
        'setUpdate(prev => prev + 1)',
        'trackLDrawModel(props.comparePath',
        'if (!isAnyStreamLoading)',
        '<SignatureSidebar'
    ]) {
        assert.ok(fileView3d.includes(token), `FileView3D.tsx missing expected contract token: ${token}`)
    }

    assert.ok(versionView3d.includes('variantSelection?: VariantSelection'))
    assert.ok(versionView3d.includes('variantSelection={props.variantSelection}'))
})

test('FileView3D and VersionView3D satisfy compareVariantSelection dual-model contracts', () => {
    const fileView3d = resolveFrontendSrcFile('scripts', 'components', 'widgets', 'FileView3D.tsx')
    const versionView3d = resolveFrontendSrcFile('scripts', 'components', 'widgets', 'VersionView3D.tsx')

    assert.ok(versionView3d.includes('compareVariantSelection?: VariantSelection'))
    assert.ok(versionView3d.includes('compareVariantSelection={props.compareVariantSelection}'))

    for (const token of [
        'compareVariantSelection?: VariantSelection',
        'const effectiveCompareSelection = props.compareVariantSelection ?? effectiveSelection',
        "const compareSelectionKey = effectiveCompareSelection ? makeVariantModelCacheKey('sel', effectiveCompareSelection) : ''",
        'effectiveCompareSelectionRef',
        'effectiveCompareSelectionRef.current = effectiveCompareSelection',
        'getCachedGroup(props.comparePath, effectiveCompareSelection)',
        'const isCompareCollageActive = Boolean(effectiveCompareSelection && isVariantBuiltGroup(compareGroup))',
        'const activeSelection = effectiveCompareSelectionRef.current',
        'getCachedGroup(props.comparePath, activeSelection)',
        'loadModelWithVariantSelection(props.comparePath, activeSelection)',
        '}, [props.comparePath, compareSelectionKey])',
        'VARIANT_MODEL_CACHE.acquire(compareGroup)',
        'VARIANT_MODEL_CACHE.release(compareGroup)'
    ]) {
        assert.ok(fileView3d.includes(token), `FileView3D.tsx missing dual compare token: ${token}`)
    }
})

test('FileView3D, VersionView3D, ProductView3D & FileView3D.css satisfy variant tree selection contracts', () => {
    const fileView3d = resolveFrontendSrcFile('scripts', 'components', 'widgets', 'FileView3D.tsx')
    const versionView3d = resolveFrontendSrcFile('scripts', 'components', 'widgets', 'VersionView3D.tsx')
    const productView3d = resolveFrontendSrcFile('scripts', 'components', 'widgets', 'ProductView3D.tsx')
    const fileViewCss = resolveFrontendSrcFile('styles', 'widgets', 'FileView3D.css')

    for (const token of [
        'variantTreeSelection?: boolean',
        'revealObjectRequest?: { objectPath: string; versionId?: string; nonce: number } | null',
        'loadLDrawDocumentFromPath',
        'applyUvrVisibilityFilter',
        'resolveUvrFeaturesAlongPath',
        'buildUvrFeatureOptions',
        'buildUvrNamedVariantOptions',
        'humanizeUvrViolation',
        'applyConstraintAutoFixSelection',
        'gridRevision={gridRevision}',
        'subHeader={variantsSubHeader}',
        'file-view-variants-toolbar',
        'file-view-variants-warning',
        'file-view-variants-fix-btn',
        'readOnly={uvrVariantSelectionActive ? true : undefined}',
        'uvrVariantSelectionEnabled={uvrVariantSelectionActive}'
    ]) {
        assert.ok(fileView3d.includes(token), `FileView3D.tsx missing variant tree token: ${token}`)
    }

    assert.ok(versionView3d.includes('variantTreeSelection?: boolean'))
    assert.ok(versionView3d.includes('variantTreeSelection={props.variantTreeSelection}'))
    assert.ok(versionView3d.includes('revealObjectRequest={props.revealObjectRequest}'))

    assert.ok(productView3d.includes('variantSelection?: VariantSelection'))
    assert.ok(productView3d.includes('variantTreeSelection?: boolean'))
    assert.ok(productView3d.includes('variantSelection={props.variantSelection}'))
    assert.ok(productView3d.includes('variantTreeSelection={props.variantTreeSelection}'))
    assert.ok(productView3d.includes('revealObjectRequest={props.revealObjectRequest}'))

    for (const selector of [
        '.file-view-variants-toolbar',
        '.file-view-variants-row',
        '.file-view-variants-select-wrap',
        '.file-view-variants-icon',
        '.file-view-variants-select',
        '.file-view-variants-select.is-custom-mix',
        '.file-view-variants-warning',
        '.file-view-variants-warning-text',
        '.file-view-variants-fix-btn'
    ]) {
        assert.ok(fileViewCss.includes(selector), `FileView3D.css missing selector: ${selector}`)
    }
})

test('buildCompareOptionTree preserves deep abstract->abstract->concrete, mixed abstract+concrete children, concrete->abstract->xor->concrete, and selectable abstract under choice parent', () => {
    const docA: CustomLDrawDocument = {
        version: 2,
        parts: [
            makePart('r-airframe', 'ft_ma_airframe.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_ma_airframe.ldr'),
            makePart('r-power', 'ft_ma_power_system.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_ma_power_system.ldr'),
            makePart('r-payload', 'ft_oc_payload_bay.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_oc_payload_bay.ldr'),
            makePart('r-cockpit', 'ft_ma_xor_cockpit.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_ma_xor_cockpit.ldr')
        ],
        submodels: [
            // (a) abstract -> abstract -> concrete
            {
                name: 'ft_ma_airframe.ldr',
                parts: [makePart('af-w', 'ft_ma_xor_wings.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_ma_xor_wings.ldr')]
            },
            {
                name: 'ft_ma_xor_wings.ldr',
                parts: [
                    makePart('w-s', 'ft_c_wings_short.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_c_wings_short.ldr'),
                    makePart('w-l', 'ft_c_wings_long.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_c_wings_long.ldr')
                ]
            },
            { name: 'ft_c_wings_short.ldr', parts: [makePart('ws-b', '3005.dat', '1')] },
            { name: 'ft_c_wings_long.ldr', parts: [makePart('wl-b', '3001.dat', '4')] },

            // (b) mixed abstract + concrete children under abstract
            {
                name: 'ft_ma_power_system.ldr',
                parts: [makePart('ps-d', 'ft_ma_distribution.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_ma_distribution.ldr')]
            },
            {
                name: 'ft_ma_distribution.ldr',
                parts: [
                    makePart('dist-esc', 'ft_ma_xor_esc.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_ma_xor_esc.ldr'),
                    makePart('dist-sink', 'ft_oc_heat_sink.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_oc_heat_sink.ldr')
                ]
            },
            {
                name: 'ft_ma_xor_esc.ldr',
                parts: [
                    makePart('esc-20', 'ft_c_esc_20a.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_c_esc_20a.ldr'),
                    makePart('esc-40', 'ft_c_esc_40a.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_c_esc_40a.ldr')
                ]
            },
            { name: 'ft_c_esc_20a.ldr', parts: [makePart('e20-b', '3023.dat', '0')] },
            { name: 'ft_c_esc_40a.ldr', parts: [makePart('e40-b', '3023.dat', '14')] },
            { name: 'ft_oc_heat_sink.ldr', parts: [makePart('hs-b', '4073.dat', '72')] },

            // (c1) concrete -> abstract -> xor -> concrete
            {
                name: 'ft_oc_payload_bay.ldr',
                parts: [makePart('pb-cam', 'ft_ma_camera_system.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_ma_camera_system.ldr')]
            },
            {
                name: 'ft_ma_camera_system.ldr',
                parts: [makePart('cs-lens', 'ft_ma_xor_lens.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_ma_xor_lens.ldr')]
            },
            {
                name: 'ft_ma_xor_lens.ldr',
                parts: [
                    makePart('l-w', 'ft_c_lens_wide.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_c_lens_wide.ldr'),
                    makePart('l-t', 'ft_c_lens_tele.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_c_lens_tele.ldr')
                ]
            },
            { name: 'ft_c_lens_wide.ldr', parts: [makePart('lw-b', '3062b.dat', '1')] },
            { name: 'ft_c_lens_tele.ldr', parts: [makePart('lt-b', '3062b.dat', '4')] },

            // (c2) selectable abstract under xor choice parent
            {
                name: 'ft_ma_xor_cockpit.ldr',
                parts: [
                    makePart('ck-pack', 'ft_a_canopy_pack.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_a_canopy_pack.ldr'),
                    makePart('ck-open', 'ft_c_open_cockpit.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_c_open_cockpit.ldr')
                ]
            },
            {
                name: 'ft_a_canopy_pack.ldr',
                parts: [
                    makePart('cp-glass', 'ft_mc_canopy_glass.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_mc_canopy_glass.ldr'),
                    makePart('cp-tint', 'ft_oc_canopy_tint.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_oc_canopy_tint.ldr')
                ]
            },
            { name: 'ft_mc_canopy_glass.ldr', parts: [makePart('cg-b', '3024.dat', '47')] },
            { name: 'ft_oc_canopy_tint.ldr', parts: [makePart('ct-b', '3024.dat', '40')] },
            { name: 'ft_c_open_cockpit.ldr', parts: [makePart('oc-b', '3004.dat', '7')] }
        ]
    }
    const docB = cloneDocument(docA)
    const tree = buildCompareOptionTree(docA, docB)

    // (a) abstract -> abstract -> concrete
    const airframeGroup = tree.groups.find(g => g.id === 'ft_ma_airframe')
    assert.ok(airframeGroup)
    assert.equal(airframeGroup.options.length, 1)
    const wingsNode = airframeGroup.options[0]
    assert.ok(wingsNode)
    assert.equal(wingsNode.id, 'ft_ma_xor_wings')
    assert.equal(wingsNode.nature, 'abstract')
    assert.equal(wingsNode.selectable, false)
    assert.deepEqual(wingsNode.children.map(c => c.id), ['ft_c_wings_short', 'ft_c_wings_long'])
    assert.equal(wingsNode.subGroups.length, 1)
    assert.equal(wingsNode.subGroups[0]?.kind, 'xor')

    // (b) mixed abstract + concrete children under abstract keep both subGroups & children
    const powerGroup = tree.groups.find(g => g.id === 'ft_ma_power_system')
    assert.ok(powerGroup)
    const distNode = powerGroup.options.find(o => o.id === 'ft_ma_distribution')
    assert.ok(distNode)
    assert.deepEqual(distNode.children.map(c => c.id), ['ft_ma_xor_esc', 'ft_oc_heat_sink'])
    assert.deepEqual(distNode.subGroups.map(sg => sg.id), ['ft_ma_xor_esc', 'ft_ma_distribution__children'])
    assert.deepEqual(distNode.subGroups[0]?.options.map(o => o.id), ['ft_c_esc_20a', 'ft_c_esc_40a'])
    assert.deepEqual(distNode.subGroups[1]?.options.map(o => o.id), ['ft_oc_heat_sink'])
    assert.equal(distNode.subGroups[1]?.kind, 'optional')

    // (c1) concrete -> abstract -> xor -> concrete
    const payloadGroup = tree.groups.find(g => g.id === 'ft_oc_payload_bay')
    assert.ok(payloadGroup)
    const payloadNode = payloadGroup.options[0]
    assert.ok(payloadNode)
    assert.equal(payloadNode.nature, 'concrete')
    assert.equal(payloadNode.selectable, true)
    const camSystemNode = payloadNode.children.find(c => c.id === 'ft_ma_camera_system')
    assert.ok(camSystemNode)
    const lensXorNode = camSystemNode.children.find(c => c.id === 'ft_ma_xor_lens')
    assert.ok(lensXorNode)
    assert.equal(lensXorNode.groupLogic, 'xor')
    assert.deepEqual(lensXorNode.children.map(c => c.id), ['ft_c_lens_wide', 'ft_c_lens_tele'])

    // (c2) selectable abstract under xor choice parent keeps children & subGroups
    const cockpitGroup = tree.groups.find(g => g.id === 'ft_ma_xor_cockpit')
    assert.ok(cockpitGroup)
    const canopyPack = cockpitGroup.options.find(o => o.id === 'ft_a_canopy_pack')
    assert.ok(canopyPack)
    assert.equal(canopyPack.nature, 'abstract')
    assert.equal(canopyPack.selectable, true)
    assert.deepEqual(canopyPack.children.map(c => c.id), ['ft_mc_canopy_glass', 'ft_oc_canopy_tint'])
    assert.equal(canopyPack.subGroups.length, 1)
    assert.equal(canopyPack.subGroups[0]?.id, 'ft_a_canopy_pack__children')
})

test('pickChangesFirstSelection & completeMandatoryActiveChoiceGroups skip inactive nested mandatory xor branches and complete active multi-level mandatory choice branches with 0 violations', () => {
    const docA: CustomLDrawDocument = {
        version: 2,
        parts: [
            makePart('cfg-1', 'ct_standard (ft_c_mode_a).ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ct_standard (ft_c_mode_a).ldr'),
            makePart('r-mode', 'ft_ma_xor_mode.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_ma_xor_mode.ldr'),
            makePart('r-payload', 'ft_oc_payload.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_oc_payload.ldr'),
            makePart('r-wing', 'ft_oc_unused_wing.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_oc_unused_wing.ldr')
        ],
        submodels: [
            { name: 'ct_standard (ft_c_mode_a).ldr', parts: [] },
            {
                name: 'ft_ma_xor_mode.ldr',
                parts: [
                    makePart('m-a', 'ft_c_mode_a.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_c_mode_a.ldr'),
                    makePart('m-b', 'ft_c_mode_b.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_c_mode_b.ldr')
                ]
            },
            { name: 'ft_c_mode_a.ldr', parts: [makePart('ma-brick', '3005.dat', '1')] },
            {
                name: 'ft_c_mode_b.ldr',
                parts: [
                    makePart('mb-brick', '3005.dat', '4'),
                    makePart('mb-sub', 'ft_ma_xor_submode.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_ma_xor_submode.ldr')
                ]
            },
            {
                name: 'ft_ma_xor_submode.ldr',
                parts: [
                    makePart('sub-1', 'ft_c_sub_1.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_c_sub_1.ldr'),
                    makePart('sub-2', 'ft_c_sub_2.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_c_sub_2.ldr')
                ]
            },
            { name: 'ft_c_sub_1.ldr', parts: [makePart('s1-b', '3024.dat', '14')] },
            { name: 'ft_c_sub_2.ldr', parts: [makePart('s2-b', '3024.dat', '2')] },

            // Active multi-level optional payload -> mandatory xor sensor_bus -> selectable abstract ft_a_bus_spi -> mandatory or -> concrete
            {
                name: 'ft_oc_payload.ldr',
                parts: [
                    makePart('pl-base', '3001.dat', '7'),
                    makePart('pl-bus', 'ft_ma_xor_sensor_bus.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_ma_xor_sensor_bus.ldr')
                ]
            },
            {
                name: 'ft_ma_xor_sensor_bus.ldr',
                parts: [
                    makePart('bus-can', 'ft_a_bus_can.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_a_bus_can.ldr'),
                    makePart('bus-spi', 'ft_a_bus_spi.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_a_bus_spi.ldr')
                ]
            },
            {
                name: 'ft_a_bus_can.ldr',
                parts: [makePart('can-hw', 'ft_mc_bus_can_hw.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_mc_bus_can_hw.ldr')]
            },
            { name: 'ft_mc_bus_can_hw.ldr', parts: [makePart('can-b', '4073.dat', '0')] },
            {
                name: 'ft_a_bus_spi.ldr',
                parts: [makePart('spi-lines', 'ft_ma_or_spi_lines.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_ma_or_spi_lines.ldr')]
            },
            {
                name: 'ft_ma_or_spi_lines.ldr',
                parts: [
                    makePart('spi-miso', 'ft_c_spi_miso.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_c_spi_miso.ldr'),
                    makePart('spi-clk', 'ft_c_spi_clk.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_c_spi_clk.ldr')
                ]
            },
            { name: 'ft_c_spi_miso.ldr', parts: [makePart('miso-b', '3023.dat', '1')] },
            { name: 'ft_c_spi_clk.ldr', parts: [makePart('clk-b', '3023.dat', '7')] },

            // Inactive optional branch with nested mandatory xor (must stay unselected)
            {
                name: 'ft_oc_unused_wing.ldr',
                parts: [
                    makePart('uw-base', '3003.dat', '7'),
                    makePart('uw-tip', 'ft_ma_xor_wing_tip.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_ma_xor_wing_tip.ldr')
                ]
            },
            {
                name: 'ft_ma_xor_wing_tip.ldr',
                parts: [
                    makePart('wt-flat', 'ft_c_tip_flat.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_c_tip_flat.ldr'),
                    makePart('wt-curled', 'ft_c_tip_curled.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_c_tip_curled.ldr')
                ]
            },
            { name: 'ft_c_tip_flat.ldr', parts: [makePart('tf-b', '3062b.dat', '7')] },
            { name: 'ft_c_tip_curled.ldr', parts: [makePart('tc-b', '3062b.dat', '15')] }
        ]
    }

    const docB = cloneDocument(docA)
    const modeAB = docB.submodels.find(s => s.name === 'ft_c_mode_a.ldr')
    const payloadB = docB.submodels.find(s => s.name === 'ft_oc_payload.ldr')
    const spiMisoB = docB.submodels.find(s => s.name === 'ft_c_spi_miso.ldr')
    assert.ok(modeAB?.parts[0] && payloadB?.parts[0] && spiMisoB?.parts[0])
    modeAB.parts[0].color = '14'
    payloadB.parts[0].color = '4'
    spiMisoB.parts[0].color = '2'

    const changeMap = computeOptionChangeMap(docA, docB)
    const selection = pickChangesFirstSelection(docA, docB, changeMap)

    // Active root mode A; inactive branch mode B and its nested mandatory xor children stay unselected
    assert.ok(selection.includes('ft_c_mode_a'))
    assert.equal(selection.includes('ft_c_mode_b'), false)
    assert.equal(selection.includes('ft_c_sub_1'), false)
    assert.equal(selection.includes('ft_c_sub_2'), false)

    // Inactive optional wing branch and its nested mandatory xor children stay unselected
    assert.equal(selection.includes('ft_oc_unused_wing'), false)
    assert.equal(selection.includes('ft_c_tip_flat'), false)
    assert.equal(selection.includes('ft_c_tip_curled'), false)

    // Active payload branch completes multi-level mandatory xor & or choices toward changed leaf
    assert.ok(selection.includes('ft_oc_payload'))
    assert.ok(selection.includes('ft_a_bus_spi'))
    assert.ok(selection.includes('ft_c_spi_miso'))

    const validation = validateCompareSelection(docA, docB, selection)
    assert.deepEqual(validation.violations, [])

    // Also verify when configurations is empty (no ct_* configs): inactive mandatory xor remains inactive
    const docANoCfg: CustomLDrawDocument = {
        ...docA,
        parts: docA.parts.filter(p => !p.name.startsWith('ct_')),
        submodels: docA.submodels.filter(s => !s.name.startsWith('ct_'))
    }
    const docBNoCfg: CustomLDrawDocument = {
        ...docB,
        parts: docB.parts.filter(p => !p.name.startsWith('ct_')),
        submodels: docB.submodels.filter(s => !s.name.startsWith('ct_'))
    }
    const noCfgChangeMap = computeOptionChangeMap(docANoCfg, docBNoCfg)
    const noCfgSelection = pickChangesFirstSelection(docANoCfg, docBNoCfg, noCfgChangeMap)
    assert.equal(noCfgSelection.includes('ft_oc_unused_wing'), false)
    assert.equal(noCfgSelection.includes('ft_c_tip_flat'), false)
    assert.equal(noCfgSelection.includes('ft_c_tip_curled'), false)
    assert.ok(noCfgSelection.includes('ft_c_mode_a'))
    assert.ok(noCfgSelection.includes('ft_c_spi_miso'))
    assert.deepEqual(validateCompareSelection(docANoCfg, docBNoCfg, noCfgSelection).violations, [])
})

test('isCompareTreePending detects mismatched selection keys while preserving undefined fallback', () => {
    const cases: ReadonlyArray<{
        name: string
        requestedKey: string | undefined
        loadedKey: string | null | undefined
        expected: boolean
    }> = [
        { name: 'non-uvr without keys', requestedKey: undefined, loadedKey: undefined, expected: false },
        { name: 'non-uvr with null loaded key', requestedKey: undefined, loadedKey: null, expected: false },
        { name: 'non-uvr with string loaded key', requestedKey: undefined, loadedKey: 'sel#ft_a', expected: false },
        { name: 'legacy stub without loaded key tracking', requestedKey: 'sel#ft_a', loadedKey: undefined, expected: false },
        { name: 'initial load before viewport resolves', requestedKey: 'sel#ft_a', loadedKey: null, expected: true },
        { name: 'empty loaded key while variant requested', requestedKey: 'sel#ft_a', loadedKey: '', expected: true },
        { name: 'mismatched loaded variant key', requestedKey: 'sel#ft_a', loadedKey: 'sel#ft_b', expected: true },
        { name: 'matching loaded variant key', requestedKey: 'sel#ft_a', loadedKey: 'sel#ft_a', expected: false },
        { name: 'matching all-mode key', requestedKey: 'sel#__all__', loadedKey: 'sel#__all__', expected: false },
        { name: 'mismatched all-mode vs features key', requestedKey: 'sel#__all__', loadedKey: 'sel#ft_a', expected: true }
    ]

    for (const tc of cases) {
        assert.equal(isCompareTreePending(tc.requestedKey, tc.loadedKey), tc.expected, tc.name)
    }
})
