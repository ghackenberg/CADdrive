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
    parseUvrModel,
    validateUvrSelection
} from 'productboard-ldraw'

import {
    CompareDerivedData,
    COMPARE_OPTIONS_RESET_NOTICE,
    useCompareDerivedData
} from '../src/scripts/hooks/useCompareSelection'
import {
    clearCompareTreeModelCache,
    useCompareTreeModels,
    UseCompareTreeModelsOptions,
    UseCompareTreeModelsResult
} from '../src/scripts/hooks/useCompareTreeModels'
import {
    COMPARE_LINK_STORAGE_KEY,
    SYNC_NOTICE_TIMEOUT_MS,
    useDualCompareSelection,
    UseDualCompareSelectionOptions,
    UseDualCompareSelectionResult
} from '../src/scripts/hooks/useDualCompareSelection'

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

function addOptionalFeature(
    doc: CustomLDrawDocument,
    featureName: string,
    brick = '3001.dat',
    color = '16',
    partFileName?: string
): void {
    const file = partFileName ?? `${featureName}.ldr`
    doc.parts.push(makePart(`root-${featureName}`, file, '16', 0, 0, 0, IDENTITY_ORIENTATION, file))
    doc.submodels.push({
        name: file,
        parts: [makePart(`part-${featureName}`, brick, color)]
    })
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

const flush = (ms = 25): Promise<void> => new Promise(resolve => setTimeout(resolve, ms))

interface StorageStub {
    getItem: (key: string) => string | null
    setItem: (key: string, value: string) => void
    removeItem: (key: string) => void
    clear: () => void
}

function createMemoryStorageStub(initial?: Record<string, string>): {
    storage: StorageStub
    backing: Map<string, string>
} {
    const backing = new Map<string, string>(Object.entries(initial ?? {}))
    const storage: StorageStub = {
        getItem: key => backing.get(key) ?? null,
        setItem: (key, value) => {
            backing.set(key, String(value))
        },
        removeItem: key => {
            backing.delete(key)
        },
        clear: () => {
            backing.clear()
        }
    }
    return { storage, backing }
}

interface NoticeTimerEntry {
    callback: () => void
    delay: number
    cleared: boolean
}

async function withHookDom(
    run: (ctx: {
        root: Element
        storageBacking: Map<string, string>
        noticeTimers: NoticeTimerEntry[]
    }) => Promise<void>,
    options?: { initialStorage?: Record<string, string> }
): Promise<void> {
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
        setTimeout: typeof globalThis.setTimeout
        clearTimeout: typeof globalThis.clearTimeout
    }
    const prevDocument = g.document
    const prevWindow = g.window
    const prevNode = g.Node
    const prevHTMLElement = g.HTMLElement
    const origSetTimeout = g.setTimeout
    const origClearTimeout = g.clearTimeout

    const noticeTimers: NoticeTimerEntry[] = []
    const trackedHandles = new Map<unknown, NoticeTimerEntry>()

    const wrappedSetTimeout = ((
        handler: (...args: unknown[]) => void,
        delay?: number,
        ...args: unknown[]
    ): ReturnType<typeof setTimeout> => {
        if (delay === SYNC_NOTICE_TIMEOUT_MS && typeof handler === 'function') {
            const entry: NoticeTimerEntry = {
                callback: () => handler(...args),
                delay,
                cleared: false
            }
            noticeTimers.push(entry)
            const handle = origSetTimeout(() => { /* held for deterministic test trigger */ }, 60000)
            if (typeof (handle as { unref?: () => void }).unref === 'function') {
                (handle as { unref: () => void }).unref()
            }
            trackedHandles.set(handle, entry)
            return handle
        }
        return origSetTimeout(handler as () => void, delay, ...args)
    }) as typeof globalThis.setTimeout

    const wrappedClearTimeout = ((handle?: ReturnType<typeof setTimeout>): void => {
        const tracked = handle !== undefined ? trackedHandles.get(handle) : undefined
        if (tracked) {
            tracked.cleared = true
            trackedHandles.delete(handle)
        }
        origClearTimeout(handle)
    }) as typeof globalThis.clearTimeout

    g.setTimeout = wrappedSetTimeout
    g.clearTimeout = wrappedClearTimeout

    const { storage, backing } = createMemoryStorageStub(options?.initialStorage)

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
        localStorage: storage,
        HTMLIFrameElement: class MockHTMLIFrameElement {},
        getSelection: (): null => null,
        addEventListener: () => { /* noop */ },
        removeEventListener: () => { /* noop */ },
        setTimeout: wrappedSetTimeout,
        clearTimeout: wrappedClearTimeout,
        requestAnimationFrame: () => 1,
        cancelAnimationFrame: () => { /* noop */ }
    }

    try {
        await run({
            root: root as unknown as Element,
            storageBacking: backing,
            noticeTimers
        })
    } finally {
        ReactDOM.unmountComponentAtNode(root as unknown as Element)
        await new Promise(resolve => origSetTimeout(resolve, 15))
        g.setTimeout = origSetTimeout
        g.clearTimeout = origClearTimeout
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

test('useCompareDerivedData computes null, asymmetric UVR, and mixed UVR/non-UVR derived structures', async () => {
    const docA = cloneDocument(createFpvDroneUvrDocument())
    addOptionalFeature(docA, 'ft_oc_only_a', '3001.dat', '4')

    const docB = cloneDocument(createFpvDroneUvrDocument())
    addOptionalFeature(docB, 'ft_oc_only_b', '3002.dat', '1')

    const plainDoc: CustomLDrawDocument = {
        version: 2,
        parts: [makePart('plain-1', '3001.dat', '4')],
        submodels: []
    }

    await withHookDom(async ({ root }) => {
        let latest: CompareDerivedData | undefined

        const DerivedHarness = (props: {
            uvrA: CustomLDrawDocument | null
            uvrB: CustomLDrawDocument | null
        }) => {
            latest = useCompareDerivedData(props.uvrA, props.uvrB)
            return React.createElement('div', null, String(latest.hasLoadedAnyModel))
        }

        ReactDOM.render(React.createElement(DerivedHarness, { uvrA: null, uvrB: null }), root)
        await flush()

        assert.ok(latest)
        assert.equal(latest.uvrAObj, null)
        assert.equal(latest.uvrBObj, null)
        assert.equal(latest.hasOptionsA, false)
        assert.equal(latest.hasOptionsB, false)
        assert.equal(latest.hasLoadedAnyModel, false)
        assert.deepEqual(latest.changesFirstFeatureIds, [])
        assert.deepEqual(latest.configurations, [])

        ReactDOM.render(React.createElement(DerivedHarness, { uvrA: docA, uvrB: docB }), root)
        await flush()

        assert.equal(latest.hasOptionsA, true)
        assert.equal(latest.hasOptionsB, true)
        assert.equal(latest.hasLoadedAnyModel, true)
        assert.equal(latest.optionTree.featurePresenceById['ft_oc_only_a'], 'only-a')
        assert.equal(latest.optionTree.featurePresenceById['ft_oc_only_b'], 'only-b')
        assert.equal(latest.changeMap['ft_oc_only_a'], 'only-a')
        assert.equal(latest.changeMap['ft_oc_only_b'], 'only-b')
        assert.ok(latest.changesFirstFeatureIds.includes('ft_oc_only_a'))
        assert.ok(latest.changesFirstFeatureIds.includes('ft_oc_only_b'))
        assert.ok(latest.configurations.length >= 2)
        assert.ok(latest.unionUvr.features['ft_oc_only_a'])
        assert.ok(latest.unionUvr.features['ft_oc_only_b'])

        ReactDOM.render(React.createElement(DerivedHarness, { uvrA: docA, uvrB: plainDoc }), root)
        await flush()

        assert.equal(latest.hasOptionsA, true)
        assert.equal(latest.hasOptionsB, false)
        assert.equal(latest.hasLoadedAnyModel, true)
        assert.ok(latest.uvrBObj)
        assert.equal(latest.uvrBObj.isUvrModel, false)
    })
})

test('useDualCompareSelection handles changes-first per-side projection, R1-R8 linked rules, notice auto-clear/dismiss, and mode switches', async () => {
    const docA = cloneDocument(createFpvDroneUvrDocument())
    const docB = cloneDocument(createFpvDroneUvrDocument())

    // R1 shared optional feature
    addOptionalFeature(docA, 'ft_oc_roof_rack', '3001.dat', '7')
    addOptionalFeature(docB, 'ft_oc_roof_rack', '3001.dat', '7')

    // R2 relocated feature under different parents
    docA.parts.push(makePart('root-kit-a', 'ft_oa_custom_kit.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_oa_custom_kit.ldr'))
    docA.submodels.push(
        { name: 'ft_oa_custom_kit.ldr', parts: [makePart('w-a', 'ft_oc_sport_wheels.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_oc_sport_wheels.ldr')] },
        { name: 'ft_oc_sport_wheels.ldr', parts: [makePart('wb-a', '3001.dat', '0')] }
    )
    docB.parts.push(makePart('root-kit-b', 'ft_oa_chassis_mods.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_oa_chassis_mods.ldr'))
    docB.submodels.push(
        { name: 'ft_oa_chassis_mods.ldr', parts: [makePart('w-b', 'ft_oc_sport_wheels.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_oc_sport_wheels.ldr')] },
        { name: 'ft_oc_sport_wheels.ldr', parts: [makePart('wb-b', '3001.dat', '0')] }
    )

    // R3 extra XOR battery choice on B
    const battGroupB = docB.submodels.find(s => s.name === 'ft_ma_xor_battery_size.ldr')
    assert.ok(battGroupB)
    battGroupB.parts.push(makePart('bat-xl', 'ft_c_batt_xl.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_c_batt_xl.ldr'))
    docB.submodels.push({ name: 'ft_c_batt_xl.ldr', parts: [makePart('bat-xl-brick', '3001.dat', '14')] })

    // R4 asymmetric features (only in A / only in B)
    addOptionalFeature(docA, 'ft_oc_only_a', '3003.dat', '4')
    addOptionalFeature(docB, 'ft_oc_only_b', '3003.dat', '1')

    // R5 shared XOR tail (optional XOR group so existing named configs remain valid): A has wing + spoiler, B has wing only
    docA.parts.push(makePart('root-tail-a', 'ft_oa_xor_tail.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_oa_xor_tail.ldr'))
    docA.submodels.push(
        {
            name: 'ft_oa_xor_tail.ldr',
            parts: [
                makePart('tw-a', 'ft_c_wing.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_c_wing.ldr'),
                makePart('ts-a', 'ft_c_spoiler.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_c_spoiler.ldr')
            ]
        },
        { name: 'ft_c_wing.ldr', parts: [makePart('wing-p-a', '3001.dat', '7')] },
        { name: 'ft_c_spoiler.ldr', parts: [makePart('sp-p-a', '3002.dat', '4')] }
    )
    docB.parts.push(makePart('root-tail-b', 'ft_oa_xor_tail.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_oa_xor_tail.ldr'))
    docB.submodels.push(
        {
            name: 'ft_oa_xor_tail.ldr',
            parts: [makePart('tw-b', 'ft_c_wing.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_c_wing.ldr')]
        },
        { name: 'ft_c_wing.ldr', parts: [makePart('wing-p-b', '3001.dat', '7')] }
    )

    // R6 redefine ct_freestyle on B to use ft_c_batt_small
    const freestyleB = docB.submodels.find(s => s.name.startsWith('ct_freestyle'))
    const freestylePartB = docB.parts.find(p => p.name.startsWith('ct_freestyle'))
    assert.ok(freestyleB && freestylePartB)
    freestyleB.name = 'ct_freestyle (ft_c_frame_small + ft_c_cover_small + ft_c_batt_small + ft_c_prop_medium).ldr'
    freestylePartB.name = freestyleB.name
    freestylePartB.submodel = freestyleB.name

    // R7 ct_sport only on A
    const sportName = 'ct_sport (ft_c_frame_small + ft_c_cover_small + ft_c_batt_medium + ft_c_prop_medium).ldr'
    docA.parts.push(makePart('cfg-sport', sportName, '16', 0, 0, 0, IDENTITY_ORIENTATION, sportName))
    docA.submodels.push({ name: sportName, parts: [] })

    // R8 ft_oc_turbo excludes ft_c_frame_small only in B
    addOptionalFeature(docA, 'ft_oc_turbo', '3062b.dat', '4')
    addOptionalFeature(docB, 'ft_oc_turbo', '3062b.dat', '4', 'ft_oc_turbo (EXCL: ft_c_frame_small).ldr')

    const uvrA = parseUvrModel(docA)
    const uvrB = parseUvrModel(docB)

    await withHookDom(async ({ root, noticeTimers }) => {
        let hook: UseDualCompareSelectionResult | undefined
        let latestSearch = ''

        const Harness = (props: UseDualCompareSelectionOptions) => {
            const loc = useLocation()
            latestSearch = loc.search
            hook = useDualCompareSelection(props)
            return React.createElement('div', null, hook.mode)
        }

        ReactDOM.render(
            React.createElement(
                MemoryRouter,
                { initialEntries: ['/products/p1/compare/v1+v2?useEmulators=0'] },
                React.createElement(Harness, {
                    pairKey: 'v1+v2',
                    uvrA: docA,
                    uvrB: docB,
                    debounceMs: 0
                })
            ),
            root
        )
        await flush()

        assert.ok(hook)
        assert.equal(hook.mode, 'changes-first')
        assert.equal(hook.linked, true)
        assert.equal(hook.lastEditedSide, 'a')
        assert.equal(latestSearch, '?useEmulators=0')

        // Per-side changes-first projection keeps asymmetric changes valid per side
        assert.ok(hook.a.featureIds.includes('ft_oc_only_a'))
        assert.equal(hook.a.featureIds.includes('ft_oc_only_b'), false)
        assert.ok(hook.b.featureIds.includes('ft_oc_only_b'))
        assert.equal(hook.b.featureIds.includes('ft_oc_only_a'), false)
        assert.equal(validateUvrSelection(uvrA, hook.a.featureIds).valid, true)
        assert.equal(validateUvrSelection(uvrB, hook.b.featureIds).valid, true)
        assert.ok(hook.relocatedFeatureIds.has('ft_oc_sport_wheels'))

        // R1 shared optional toggle mirrors both sides
        hook.selectVariant('a', 'ct_ultralight')
        await flush()
        hook.toggleFeature('a', 'ft_oc_roof_rack')
        await flush()
        assert.equal(hook.mode, 'options')
        assert.ok(hook.a.featureIds.includes('ft_oc_roof_rack'))
        assert.ok(hook.b.featureIds.includes('ft_oc_roof_rack'))
        assert.equal(hook.notice, null)
        assert.ok(latestSearch.includes('options='))
        assert.equal(latestSearch.includes('link=off'), false)

        // R2 relocated activateFeatures via A activates B's own ancestor chain
        hook.activateFeatures('a', ['ft_oa_custom_kit', 'ft_oc_sport_wheels'])
        await flush()
        assert.ok(hook.a.featureIds.includes('ft_oa_custom_kit'))
        assert.ok(hook.a.featureIds.includes('ft_oc_sport_wheels'))
        assert.ok(hook.b.featureIds.includes('ft_oa_chassis_mods'))
        assert.ok(hook.b.featureIds.includes('ft_oc_sport_wheels'))
        assert.equal(hook.b.featureIds.includes('ft_oa_custom_kit'), false)

        // R3 XOR switch from B (xl) -> via A (batt_medium) deselects B's xl
        hook.toggleFeature('b', 'ft_c_batt_xl')
        await flush()
        assert.equal(hook.lastEditedSide, 'b')
        assert.ok(hook.b.featureIds.includes('ft_c_batt_xl'))
        hook.toggleFeature('a', 'ft_c_batt_medium')
        await flush()
        assert.equal(hook.lastEditedSide, 'a')
        assert.ok(hook.a.featureIds.includes('ft_c_batt_medium'))
        assert.ok(hook.b.featureIds.includes('ft_c_batt_medium'))
        assert.equal(hook.b.featureIds.includes('ft_c_batt_xl'), false)

        // R4 missing-option notice + 2500ms auto-clear timer + dismissNotice
        hook.toggleFeature('a', 'ft_oc_only_a')
        await flush()
        hook.toggleFeature('a', 'ft_oc_only_a')
        await flush()
        assert.ok(hook.notice)
        assert.equal(hook.notice.kind, 'missing-option')
        assert.equal(hook.notice.side, 'b')
        const autoTimer = noticeTimers[noticeTimers.length - 1]
        assert.ok(autoTimer)
        assert.equal(autoTimer.delay, 2500)
        assert.equal(autoTimer.cleared, false)
        autoTimer.callback()
        await flush()
        assert.equal(hook.notice, null)

        // Trigger missing-option again and verify dismissNotice clears timer & notice immediately
        hook.toggleFeature('a', 'ft_oc_only_a')
        await flush()
        assert.ok(hook.notice)
        const dismissTimer = noticeTimers[noticeTimers.length - 1]
        assert.ok(dismissTimer)
        assert.equal(dismissTimer.cleared, false)
        hook.dismissNotice()
        await flush()
        assert.equal(hook.notice, null)
        assert.equal(dismissTimer.cleared, true)

        // R5 missing-choice notice + gaps (activate shared wing first, then switch A to spoiler)
        hook.toggleFeature('a', 'ft_c_wing')
        await flush()
        assert.ok(hook.b.featureIds.includes('ft_c_wing'))
        hook.toggleFeature('a', 'ft_c_spoiler')
        await flush()
        assert.ok(hook.a.featureIds.includes('ft_c_spoiler'))
        assert.ok(hook.b.featureIds.includes('ft_c_wing'))
        assert.equal(hook.b.featureIds.includes('ft_c_spoiler'), false)
        assert.ok(hook.notice)
        assert.equal(hook.notice.kind, 'missing-choice')
        assert.equal(hook.notice.side, 'b')
        assert.equal(hook.notice.keptLabel, 'Wing')
        assert.ok(hook.gaps.some(g => g.reason === 'different-choice'))

        // R6 shared named variant uses each side's own definition
        hook.selectVariant('a', 'ct_freestyle')
        await flush()
        assert.equal(hook.mode, 'variant')
        assert.equal(hook.notice, null)
        assert.equal(hook.a.matchingVariantId, 'ct_freestyle')
        assert.equal(hook.b.matchingVariantId, 'ct_freestyle')
        assert.ok(hook.a.featureIds.includes('ft_c_batt_medium'))
        assert.ok(hook.b.featureIds.includes('ft_c_batt_small'))

        // R7 named variant missing in B projects onto B and sets missing-variant notice
        hook.selectVariant('a', 'ct_sport')
        await flush()
        assert.equal(hook.mode, 'variant')
        assert.ok(hook.notice)
        assert.equal(hook.notice.kind, 'missing-variant')
        assert.equal(hook.notice.side, 'b')
        assert.ok(hook.b.featureIds.includes('ft_c_batt_medium'))
        assert.ok(hook.b.featureIds.includes('ft_c_prop_medium'))

        // R8 rule-blocked in B leaves B intact, sets rule-blocked notice, and adds gap
        hook.toggleFeature('a', 'ft_oc_turbo')
        await flush()
        assert.ok(hook.a.featureIds.includes('ft_oc_turbo'))
        assert.equal(hook.b.featureIds.includes('ft_oc_turbo'), false)
        assert.ok(hook.notice)
        assert.equal(hook.notice.kind, 'rule-blocked')
        assert.equal(hook.notice.side, 'b')
        assert.ok(hook.gaps.some(g => g.featureId === 'ft_oc_turbo' && g.reason === 'rule-blocked'))

        // Mode switches: all -> collage -> changes-first
        hook.setMode('all')
        await flush()
        assert.equal(hook.mode, 'all')
        assert.deepEqual(hook.a.variantSelection, { mode: 'all' })
        assert.deepEqual(hook.b.variantSelection, { mode: 'all' })
        assert.deepEqual(hook.gaps, [])
        assert.deepEqual(hook.a.unreachableChanges, [])
        assert.deepEqual(hook.b.unreachableChanges, [])
        assert.equal(latestSearch, '?useEmulators=0&show=all')

        hook.setMode('collage')
        await flush()
        assert.equal(hook.mode, 'collage')
        assert.deepEqual(hook.a.variantSelection, { mode: 'collage' })
        assert.deepEqual(hook.b.variantSelection, { mode: 'collage' })
        assert.equal(latestSearch, '?useEmulators=0&show=collage')

        hook.setMode('changes-first')
        await flush()
        assert.equal(hook.mode, 'changes-first')
        assert.equal(latestSearch, '?useEmulators=0')
    })

    // Symmetric R1 clean legacy URL check without optionsB= or link=off
    const docSymA = cloneDocument(createFpvDroneUvrDocument())
    const docSymB = cloneDocument(createFpvDroneUvrDocument())
    addOptionalFeature(docSymA, 'ft_oc_roof_rack', '3001.dat', '7')
    addOptionalFeature(docSymB, 'ft_oc_roof_rack', '3001.dat', '7')

    await withHookDom(async ({ root }) => {
        let symHook: UseDualCompareSelectionResult | undefined
        let symSearch = ''

        const SymHarness = (props: UseDualCompareSelectionOptions) => {
            const loc = useLocation()
            symSearch = loc.search
            symHook = useDualCompareSelection(props)
            return React.createElement('div', null, symHook.mode)
        }

        ReactDOM.render(
            React.createElement(
                MemoryRouter,
                { initialEntries: ['/products/p1/compare/v1+v2?useEmulators=0'] },
                React.createElement(SymHarness, {
                    pairKey: 'v1+v2',
                    uvrA: docSymA,
                    uvrB: docSymB,
                    debounceMs: 0
                })
            ),
            root
        )
        await flush()

        assert.ok(symHook)
        symHook.toggleFeature('a', 'ft_oc_roof_rack')
        await flush()
        assert.equal(symHook.mode, 'options')
        assert.equal(symHook.a.featureIds.includes('ft_oc_roof_rack'), symHook.b.featureIds.includes('ft_oc_roof_rack'))
        assert.ok(symSearch.includes('options='))
        assert.equal(symSearch.includes('optionsB='), false)
        assert.equal(symSearch.includes('link=off'), false)
    })
})

test('useDualCompareSelection supports linked=false persistence, URL override, independent B selection, and relink via lastEditedSide', async () => {
    const docA = cloneDocument(createFpvDroneUvrDocument())
    const docB = cloneDocument(createFpvDroneUvrDocument())
    addOptionalFeature(docA, 'ft_oc_turbo', '3062b.dat', '4', 'ft_oc_turbo (EXCL: ft_c_frame_small).ldr')
    addOptionalFeature(docB, 'ft_oc_turbo', '3062b.dat', '4')
    addOptionalFeature(docB, 'ft_oc_only_b', '3001.dat', '2')

    // 1) Toggle linked=false, edit B & A independently, verify URL & localStorage persistence
    await withHookDom(async ({ root, storageBacking }) => {
        let hook: UseDualCompareSelectionResult | undefined
        let latestSearch = ''

        const Harness = (props: UseDualCompareSelectionOptions) => {
            const loc = useLocation()
            latestSearch = loc.search
            hook = useDualCompareSelection(props)
            return React.createElement('div', null, String(hook.linked))
        }

        ReactDOM.render(
            React.createElement(
                MemoryRouter,
                { initialEntries: ['/products/p1/compare/v1+v2?useEmulators=0'] },
                React.createElement(Harness, {
                    pairKey: 'v1+v2',
                    uvrA: docA,
                    uvrB: docB,
                    debounceMs: 0
                })
            ),
            root
        )
        await flush()

        assert.ok(hook)
        assert.equal(hook.linked, true)

        hook.setLinked(false)
        await flush()
        assert.equal(hook.linked, false)
        assert.equal(storageBacking.get(COMPARE_LINK_STORAGE_KEY), 'false')
        assert.ok(latestSearch.includes('link=off'))

        // Independent edit on B does not alter A and encodes optionsB + link=off
        const prevA = [...hook.a.featureIds]
        hook.toggleFeature('b', 'ft_c_batt_medium')
        await flush()
        assert.equal(hook.lastEditedSide, 'b')
        assert.deepEqual(hook.a.featureIds, prevA)
        assert.ok(hook.b.featureIds.includes('ft_c_batt_medium'))
        assert.ok(latestSearch.includes('optionsB='))
        assert.ok(latestSearch.includes('link=off'))

        // Select named variant on B independently -> variantB in URL while A stays unchanged
        const prevVariantA = hook.a.matchingVariantId
        hook.selectVariant('b', 'ct_long-range')
        await flush()
        assert.equal(hook.b.matchingVariantId, 'ct_long-range')
        assert.equal(hook.a.matchingVariantId, prevVariantA)
        assert.ok(latestSearch.includes('variantB=ct_long-range'))
        assert.ok(latestSearch.includes('link=off'))

        // Independent edit on A updates lastEditedSide to 'a' without touching B
        hook.selectVariant('a', 'ct_freestyle')
        await flush()
        assert.equal(hook.lastEditedSide, 'a')
        assert.equal(hook.a.matchingVariantId, 'ct_freestyle')
        assert.equal(hook.b.matchingVariantId, 'ct_long-range')
        assert.ok(latestSearch.includes('variant=ct_freestyle'))
        assert.ok(latestSearch.includes('variantB=ct_long-range'))

        // Now edit B to have ft_c_frame_small + ft_oc_turbo (ft_oc_turbo is EXCL ft_c_frame_small in A) -> lastEditedSide='b'
        hook.toggleFeature('b', 'ft_c_frame_small')
        await flush()
        hook.toggleFeature('b', 'ft_oc_turbo')
        await flush()
        assert.equal(hook.lastEditedSide, 'b')
        assert.ok(hook.b.featureIds.includes('ft_c_frame_small'))
        assert.ok(hook.b.featureIds.includes('ft_oc_turbo'))

        // Relink projects lastEditedSide ('b') onto 'a' and emits rule-blocked notice for A
        hook.setLinked(true)
        await flush()
        assert.equal(hook.linked, true)
        assert.equal(storageBacking.get(COMPARE_LINK_STORAGE_KEY), 'true')
        assert.equal(latestSearch.includes('link=off'), false)
        assert.ok(hook.a.featureIds.includes('ft_c_frame_small'))
        assert.equal(hook.a.featureIds.includes('ft_oc_turbo'), false)
        assert.ok(hook.notice)
        assert.equal(hook.notice.side, 'a')
        assert.equal(hook.notice.kind, 'rule-blocked')
    })

    // 2) Fresh mount restores linked=false from localStorage when URL has no ?link=off
    await withHookDom(async ({ root }) => {
        let hook: UseDualCompareSelectionResult | undefined
        const Harness = (props: UseDualCompareSelectionOptions) => {
            hook = useDualCompareSelection(props)
            return React.createElement('div', null, String(hook.linked))
        }
        ReactDOM.render(
            React.createElement(
                MemoryRouter,
                { initialEntries: ['/products/p1/compare/v1+v2'] },
                React.createElement(Harness, { pairKey: 'v1+v2', uvrA: docA, uvrB: docB, debounceMs: 0 })
            ),
            root
        )
        await flush()
        assert.ok(hook)
        assert.equal(hook.linked, false)
    }, { initialStorage: { [COMPARE_LINK_STORAGE_KEY]: 'false' } })

    // 3) URL ?link=off overrides localStorage='true'
    await withHookDom(async ({ root }) => {
        let hook: UseDualCompareSelectionResult | undefined
        const Harness = (props: UseDualCompareSelectionOptions) => {
            hook = useDualCompareSelection(props)
            return React.createElement('div', null, String(hook.linked))
        }
        ReactDOM.render(
            React.createElement(
                MemoryRouter,
                { initialEntries: ['/products/p1/compare/v1+v2?link=off'] },
                React.createElement(Harness, { pairKey: 'v1+v2', uvrA: docA, uvrB: docB, debounceMs: 0 })
            ),
            root
        )
        await flush()
        assert.ok(hook)
        assert.equal(hook.linked, false)
    }, { initialStorage: { [COMPARE_LINK_STORAGE_KEY]: 'true' } })
})

test('useDualCompareSelection filters per-side unreachableChanges and steps independently with nextUnreachableChange(side)', async () => {
    const docA = cloneDocument(createFpvDroneUvrDocument())
    const docB = cloneDocument(createFpvDroneUvrDocument())

    // Shared unreachable changes under large frame & large battery
    const armLgB = docB.submodels.find(s => s.name === 'pt_arm_lg.ldr')
    const batLgB = docB.submodels.find(s => s.name === 'pt_lipo_1300mAh.ldr')
    assert.ok(armLgB?.parts[0] && batLgB?.parts[0])
    armLgB.parts[0].color = '4'
    batLgB.parts[0].color = '14'

    // Side-specific optional changed features under ft_c_frame_large (unreachable while small frame active)
    const frameLgA = docA.submodels.find(s => s.name.startsWith('ft_c_frame_large'))
    const frameLgB = docB.submodels.find(s => s.name.startsWith('ft_c_frame_large'))
    assert.ok(frameLgA && frameLgB)
    frameLgA.parts.push(makePart('ref-only-a', 'ft_oc_extra_a.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_oc_extra_a.ldr'))
    docA.submodels.push({ name: 'ft_oc_extra_a.ldr', parts: [makePart('extra-a-p', '3001.dat', '4')] })
    frameLgB.parts.push(makePart('ref-only-b', 'ft_oc_extra_b.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_oc_extra_b.ldr'))
    docB.submodels.push({ name: 'ft_oc_extra_b.ldr', parts: [makePart('extra-b-p', '3001.dat', '1')] })

    await withHookDom(async ({ root }) => {
        let hook: UseDualCompareSelectionResult | undefined
        const Harness = (props: UseDualCompareSelectionOptions) => {
            hook = useDualCompareSelection(props)
            return React.createElement('div', null, hook.mode)
        }
        ReactDOM.render(
            React.createElement(
                MemoryRouter,
                { initialEntries: ['/products/p1/compare/v1+v2?variant=ct_ultralight&link=off'] },
                React.createElement(Harness, { pairKey: 'v1+v2', uvrA: docA, uvrB: docB, debounceMs: 0 })
            ),
            root
        )
        await flush()

        assert.ok(hook)
        assert.ok(hook.a.unreachableChanges.some(u => u.featureId === 'ft_oc_extra_a'))
        assert.equal(hook.a.unreachableChanges.some(u => u.featureId === 'ft_oc_extra_b'), false)
        assert.ok(hook.b.unreachableChanges.some(u => u.featureId === 'ft_oc_extra_b'))
        assert.equal(hook.b.unreachableChanges.some(u => u.featureId === 'ft_oc_extra_a'), false)

        const stepA1 = hook.nextUnreachableChange('a')
        await flush()
        assert.ok(stepA1)
        assert.ok(hook.a.featureIds.includes(stepA1.featureId))

        // Step on B independently
        const stepB1 = hook.nextUnreachableChange('b')
        await flush()
        assert.ok(stepB1)
        assert.ok(hook.b.featureIds.includes(stepB1.featureId))

        // Step again on A to advance/wrap without crashing
        const stepA2 = hook.nextUnreachableChange('a')
        await flush()
        if (stepA2) {
            assert.ok(hook.a.featureIds.includes(stepA2.featureId))
        }
    })
})

test('useDualCompareSelection debounces variantSelection, bypasses on model arrival/pairKey change, and resets stale URLs', async () => {
    const docA = cloneDocument(createFpvDroneUvrDocument())
    const docB = cloneDocument(createFpvDroneUvrDocument())

    await withHookDom(async ({ root }) => {
        let hook: UseDualCompareSelectionResult | undefined
        let spySearch = '?useEmulators=0'
        const resetNotices: string[] = []

        const Harness = (props: UseDualCompareSelectionOptions) => {
            hook = useDualCompareSelection(props)
            return React.createElement('div', null, hook.mode)
        }

        const renderHook = (props: UseDualCompareSelectionOptions) => {
            ReactDOM.render(
                React.createElement(
                    MemoryRouter,
                    { initialEntries: ['/products/p1/compare/v1+v2'] },
                    React.createElement(Harness, props)
                ),
                root
            )
        }

        // 1) Debounce 50ms on toggleFeature
        renderHook({
            pairKey: 'v1+v2',
            uvrA: docA,
            uvrB: docB,
            search: spySearch,
            onSearchChange: s => { spySearch = s },
            debounceMs: 50
        })
        await flush()

        assert.ok(hook)
        const beforeSelA = hook.a.variantSelection
        const beforeSelB = hook.b.variantSelection
        hook.toggleFeature('a', 'ft_c_batt_medium')
        await flush(10)

        assert.equal(hook.mode, 'options')
        assert.ok(hook.a.featureIds.includes('ft_c_batt_medium'))
        assert.ok(hook.b.featureIds.includes('ft_c_batt_medium'))
        assert.deepEqual(hook.a.variantSelection, beforeSelA)
        assert.deepEqual(hook.b.variantSelection, beforeSelB)

        await flush(65)
        assert.deepEqual(hook.a.variantSelection, { mode: 'features', featureIds: hook.a.featureIds })
        assert.deepEqual(hook.b.variantSelection, { mode: 'features', featureIds: hook.b.featureIds })

        // 2) Initial model arrival bypasses 5000ms debounce
        ReactDOM.unmountComponentAtNode(root)
        renderHook({
            pairKey: 'v1+v2',
            uvrA: null,
            uvrB: null,
            search: '?useEmulators=0',
            onSearchChange: s => { spySearch = s },
            debounceMs: 5000
        })
        await flush()
        assert.deepEqual(hook?.a.variantSelection, { mode: 'features', featureIds: [] })
        assert.deepEqual(hook?.b.variantSelection, { mode: 'features', featureIds: [] })

        renderHook({
            pairKey: 'v1+v2',
            uvrA: docA,
            uvrB: docB,
            search: '?useEmulators=0',
            onSearchChange: s => { spySearch = s },
            debounceMs: 5000
        })
        await flush()
        assert.ok(hook)
        assert.deepEqual(hook.a.variantSelection, { mode: 'features', featureIds: hook.a.featureIds })
        assert.deepEqual(hook.b.variantSelection, { mode: 'features', featureIds: hook.b.featureIds })

        // 3) PairKey change with stale ?variant= resets immediately & fires resetNotice + onOptionsReset
        spySearch = '?variant=ct_missing&useEmulators=0'
        renderHook({
            pairKey: 'v2+v3',
            uvrA: docA,
            uvrB: docB,
            search: spySearch,
            onSearchChange: s => { spySearch = s },
            onOptionsReset: n => resetNotices.push(n),
            debounceMs: 5000
        })
        await flush()
        assert.equal(hook.mode, 'changes-first')
        assert.equal(hook.resetNotice, COMPARE_OPTIONS_RESET_NOTICE)
        assert.deepEqual(resetNotices, [COMPARE_OPTIONS_RESET_NOTICE])
        assert.equal(spySearch, '?useEmulators=0')
        assert.deepEqual(hook.a.variantSelection, { mode: 'features', featureIds: hook.a.featureIds })

        hook.dismissResetNotice()
        await flush()
        assert.equal(hook.resetNotice, null)

        // 4) Stale side-B optionsB preserves valid side-A options while resetting side-B and cleaning optionsB
        spySearch = '?options=ft_c_frame_small,ft_c_cover_small,ft_c_batt_small,ft_c_prop_small&optionsB=ft_nonexistent&useEmulators=0'
        renderHook({
            pairKey: 'v3+v4',
            uvrA: docA,
            uvrB: docB,
            search: spySearch,
            onSearchChange: s => { spySearch = s },
            onOptionsReset: n => resetNotices.push(n),
            debounceMs: 5000
        })
        await flush()
        assert.equal(hook.mode, 'options')
        assert.equal(hook.resetNotice, COMPARE_OPTIONS_RESET_NOTICE)
        assert.ok(hook.a.featureIds.includes('ft_c_frame_small'))
        assert.equal(spySearch.includes('optionsB='), false)
        assert.ok(spySearch.includes('options='))
        assert.ok(spySearch.includes('useEmulators=0'))
    })
})

test('useCompareTreeModels uses { mode: all } contract, caches across pair switches without disposal, falls back for non-UVR, and recovers from errors', async () => {
    const hookSrc = resolveFrontendSrcFile('scripts', 'hooks', 'useCompareTreeModels.ts')
    assert.ok(hookSrc.includes("buildVariantSelectionFromPath(path, { mode: 'all' })"))

    const docA = cloneDocument(createFpvDroneUvrDocument())
    const docB = cloneDocument(createFpvDroneUvrDocument())
    const plainDoc: CustomLDrawDocument = {
        version: 2,
        parts: [makePart('plain-1', '3001.dat', '4')],
        submodels: []
    }

    const disposeCalls: string[] = []
    const makeTrackedGroup = (name: string): Group => {
        const group = new Group()
        group.name = name
        const geo = new BoxGeometry(1, 1, 1)
        const mat = new MeshBasicMaterial()
        const origGeoDispose = geo.dispose.bind(geo)
        const origMatDispose = mat.dispose.bind(mat)
        geo.dispose = () => {
            disposeCalls.push(`${name}:geo`)
            origGeoDispose()
        }
        mat.dispose = () => {
            disposeCalls.push(`${name}:mat`)
            origMatDispose()
        }
        group.add(new Mesh(geo, mat))
        return group
    }

    clearCompareTreeModelCache()
    try {
        await withHookDom(async ({ root }) => {
            let latest: UseCompareTreeModelsResult | undefined
            const builtGroups = new Map<string, Group>()
            const buildCalls: string[] = []

            const builder = async (targetPath: string): Promise<Group | null> => {
                buildCalls.push(targetPath)
                await flush(10)
                const group = makeTrackedGroup(targetPath)
                builtGroups.set(targetPath, group)
                return group
            }

            const Harness = (props: UseCompareTreeModelsOptions) => {
                latest = useCompareTreeModels(props)
                return React.createElement('div', null, String(latest.loading))
            }

            // 1) Initial UVR pair builds & caches both models
            ReactDOM.render(
                React.createElement(Harness, {
                    pathA: 'v1.ldr',
                    pathB: 'v2.ldr',
                    uvrDocA: docA,
                    uvrDocB: docB,
                    buildTreeModel: builder
                }),
                root
            )
            assert.ok(latest)
            assert.equal(latest.loading, true)
            assert.equal(latest.treeModelA, undefined)
            assert.equal(latest.treeModelB, undefined)

            await flush(35)
            assert.equal(latest.loading, false)
            assert.equal(latest.treeModelA, builtGroups.get('v1.ldr'))
            assert.equal(latest.treeModelB, builtGroups.get('v2.ldr'))
            assert.deepEqual(buildCalls, ['v1.ldr', 'v2.ldr'])

            // 2) Pair switch reuses cached v2.ldr and only builds v3.ldr (no disposal)
            ReactDOM.render(
                React.createElement(Harness, {
                    pathA: 'v2.ldr',
                    pathB: 'v3.ldr',
                    uvrDocA: docB,
                    uvrDocB: docA,
                    buildTreeModel: builder
                }),
                root
            )
            assert.equal(latest.treeModelA, builtGroups.get('v2.ldr'))
            assert.equal(latest.loading, true)
            await flush(35)
            assert.equal(latest.loading, false)
            assert.equal(latest.treeModelA, builtGroups.get('v2.ldr'))
            assert.equal(latest.treeModelB, builtGroups.get('v3.ldr'))
            assert.deepEqual(buildCalls, ['v1.ldr', 'v2.ldr', 'v3.ldr'])

            // 3) Switching back to v1+v2 resolves immediately from cache with 0 new builds & 0 disposals
            ReactDOM.render(
                React.createElement(Harness, {
                    pathA: 'v1.ldr',
                    pathB: 'v2.ldr',
                    uvrDocA: docA,
                    uvrDocB: docB,
                    buildTreeModel: builder
                }),
                root
            )
            assert.equal(latest.loading, false)
            assert.equal(latest.treeModelA, builtGroups.get('v1.ldr'))
            assert.equal(latest.treeModelB, builtGroups.get('v2.ldr'))
            assert.deepEqual(buildCalls, ['v1.ldr', 'v2.ldr', 'v3.ldr'])
            assert.deepEqual(disposeCalls, [])

            // 4) Non-LDraw path and non-UVR document immediately fall back to loadedModels without calling builder
            const fallbackA = makeTrackedGroup('fallback-a')
            const fallbackB = makeTrackedGroup('fallback-b')
            ReactDOM.render(
                React.createElement(Harness, {
                    pathA: 'v1.step',
                    pathB: 'v2-plain.ldr',
                    uvrDocA: docA,
                    uvrDocB: plainDoc,
                    loadedModels: { model: fallbackA, compareModel: fallbackB },
                    buildTreeModel: builder
                }),
                root
            )
            assert.equal(latest.loading, false)
            assert.equal(latest.treeModelA, fallbackA)
            assert.equal(latest.treeModelB, fallbackB)
            assert.deepEqual(buildCalls, ['v1.ldr', 'v2.ldr', 'v3.ldr'])

            // 5) Error falls back to loadedModels and does NOT poison cache on subsequent mount
            ReactDOM.render(
                React.createElement(Harness, {
                    pathA: 'v_err.ldr',
                    uvrDocA: docA,
                    loadedModels: { model: fallbackA },
                    buildTreeModel: async () => {
                        buildCalls.push('v_err.ldr:fail')
                        throw new Error('simulated failure')
                    }
                }),
                root
            )
            await flush(25)
            assert.equal(latest.loading, false)
            assert.equal(latest.treeModelA, fallbackA)

            ReactDOM.unmountComponentAtNode(root)
            ReactDOM.render(
                React.createElement(Harness, {
                    pathA: 'v_err.ldr',
                    uvrDocA: docA,
                    loadedModels: { model: fallbackA },
                    buildTreeModel: builder
                }),
                root
            )
            await flush(35)
            assert.equal(latest.loading, false)
            assert.equal(latest.treeModelA, builtGroups.get('v_err.ldr'))
            assert.ok(buildCalls.includes('v_err.ldr:fail'))
            assert.ok(buildCalls.includes('v_err.ldr'))

            // 6) Targeted clearCompareTreeModelCache invalidates only specified path
            clearCompareTreeModelCache('v1.ldr')
            ReactDOM.render(
                React.createElement(Harness, {
                    pathA: 'v1.ldr',
                    pathB: 'v2.ldr',
                    uvrDocA: docA,
                    uvrDocB: docB,
                    buildTreeModel: builder
                }),
                root
            )
            await flush(35)
            assert.equal(buildCalls.filter(c => c === 'v1.ldr').length, 2)
            assert.equal(buildCalls.filter(c => c === 'v2.ldr').length, 1)
        })
    } finally {
        clearCompareTreeModelCache()
    }
})
