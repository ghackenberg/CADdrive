import assert from 'node:assert/strict'
import test from 'node:test'

import * as React from 'react'
import * as ReactDOM from 'react-dom'
import * as ReactDOMServer from 'react-dom/server'
import * as ReactTestUtils from 'react-dom/test-utils'
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial } from 'three'

import { VersionRead } from 'productboard-common'
import {
    createFpvDroneUvrDocument,
    CustomLDrawDocument,
    CustomLDrawModelPart,
    parseCustomLDrawModel
} from 'productboard-ldraw'

import { ProductVersionCompareContent } from '../src/scripts/components/views/ProductVersionCompareContent'
import { makeVariantModelCacheKey, VariantSelection } from '../src/scripts/functions/compareVariants'

const IDENTITY_ORIENTATION = [
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    0, 0, 0, 1
]

function makeVersion(
    versionId: string,
    major: number,
    minor: number,
    patch: number,
    created: number,
    baseVersionIds: string[],
    description: string
): VersionRead {
    return {
        userId: 'user-1',
        productId: 'prod-1',
        versionId,
        created,
        updated: created,
        deleted: 0,
        modelType: 'ldraw-model',
        deltaType: 'ldraw-delta',
        imageType: 'png',
        baseVersionIds,
        major,
        minor,
        patch,
        description
    }
}

function makeVersions(): VersionRead[] {
    return [
        makeVersion('ver-2', 0, 2, 0, 1700003600000, ['ver-1'], 'Added mount'),
        makeVersion('ver-1', 0, 1, 0, 1700000000000, [], 'Base chassis'),
        makeVersion('ver-3', 0, 3, 0, 1700007200000, ['ver-2'], 'Wheel options')
    ]
}

function makeUvrPart(
    id: string,
    name: string,
    color: string,
    submodel?: string
): CustomLDrawModelPart {
    return {
        id,
        name,
        color,
        position: { x: 0, y: 0, z: 0 },
        orientation: [...IDENTITY_ORIENTATION],
        ...(submodel ? { submodel } : {})
    }
}

function createWheelsUvrDocument(options?: {
    withRoofRack?: boolean
    standardWheelColor?: string
}): CustomLDrawDocument {
    const parts: CustomLDrawModelPart[] = [
        makeUvrPart('grp-wheels', 'ft_ma_xor_wheels.ldr', '16', 'ft_ma_xor_wheels.ldr')
    ]
    const submodels: CustomLDrawDocument['submodels'] = [
        {
            name: 'ft_ma_xor_wheels.ldr',
            parts: [
                makeUvrPart('opt-std-wheels', 'ft_c_standard_wheels.ldr', '16', 'ft_c_standard_wheels.ldr'),
                makeUvrPart('opt-sport-wheels', 'ft_c_sport_wheels.ldr', '16', 'ft_c_sport_wheels.ldr')
            ]
        },
        {
            name: 'ft_c_standard_wheels.ldr',
            parts: [makeUvrPart('p-std-wheel', '4624.dat', options?.standardWheelColor ?? '16')]
        },
        {
            name: 'ft_c_sport_wheels.ldr',
            parts: [makeUvrPart('p-sport-wheel', '3641.dat', '4')]
        }
    ]

    if (options?.withRoofRack) {
        parts.push(makeUvrPart('opt-roof-rack', 'ft_oc_roof_rack.ldr', '16', 'ft_oc_roof_rack.ldr'))
        submodels.push({
            name: 'ft_oc_roof_rack.ldr',
            parts: [makeUvrPart('p-roof-rack', '3001.dat', '0')]
        })
    }

    return {
        version: 2,
        parts,
        submodels
    }
}

function createMockLDrawLoader(): Parameters<typeof parseCustomLDrawModel>[0] {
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
    return loader as unknown as Parameters<typeof parseCustomLDrawModel>[0]
}

function makePartGroup(name: string, id: string, color: number, x = 0): Group {
    const grp = new Group()
    grp.name = name
    grp.userData['id'] = id
    grp.position.set(x, 0, 0)
    grp.add(new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ color })))
    return grp
}

interface SelectorElementLike {
    nodeType: number
    tagName: string
    className: string
    parentNode: SelectorElementLike | null
    getAttribute: (k: string) => string | null
}

function splitOutsideBrackets(input: string, separator: ',' | ' '): string[] {
    const parts: string[] = []
    let current = ''
    let bracketDepth = 0
    let quoteChar: string | null = null
    for (let i = 0; i < input.length; i += 1) {
        const ch = input[i]!
        if (quoteChar) {
            current += ch
            if (ch === quoteChar) quoteChar = null
            continue
        }
        if (ch === '"' || ch === "'") {
            quoteChar = ch
            current += ch
            continue
        }
        if (ch === '[') {
            bracketDepth += 1
            current += ch
            continue
        }
        if (ch === ']') {
            bracketDepth = Math.max(0, bracketDepth - 1)
            current += ch
            continue
        }
        if (bracketDepth === 0 && ((separator === ',' && ch === ',') || (separator === ' ' && /\s/.test(ch)))) {
            if (current.trim()) parts.push(current.trim())
            current = ''
            continue
        }
        current += ch
    }
    if (current.trim()) parts.push(current.trim())
    return parts
}

function matchesCompoundSelector(el: SelectorElementLike, compound: string): boolean {
    let rest = compound.trim()
    if (!rest) return false
    const tagMatch = rest.match(/^[a-z0-9-]+/i)
    if (tagMatch) {
        if (el.tagName !== tagMatch[0]!.toUpperCase()) return false
        rest = rest.slice(tagMatch[0]!.length)
    }
    while (rest.length > 0) {
        if (rest.startsWith('.')) {
            const m = rest.slice(1).match(/^[a-z0-9_-]+/i)
            if (!m) return false
            if (!el.className.split(/\s+/).includes(m[0]!)) return false
            rest = rest.slice(1 + m[0]!.length)
            continue
        }
        if (rest.startsWith('#')) {
            const m = rest.slice(1).match(/^[a-z0-9_-]+/i)
            if (!m) return false
            if (el.getAttribute('id') !== m[0]!) return false
            rest = rest.slice(1 + m[0]!.length)
            continue
        }
        if (rest.startsWith('[')) {
            const m = rest.match(/^\[([a-z0-9-]+)(?:="([^"]*)")?\]/i)
            if (!m) return false
            const actual = el.getAttribute(m[1]!)
            if (m[2] !== undefined ? actual !== m[2] : actual === null) return false
            rest = rest.slice(m[0]!.length)
            continue
        }
        return false
    }
    return true
}

function matchesSelector(el: SelectorElementLike, selector: string): boolean {
    const branches = splitOutsideBrackets(selector, ',')
    return branches.some(branch => {
        const chain = splitOutsideBrackets(branch, ' ')
        if (chain.length === 0) return false
        if (!matchesCompoundSelector(el, chain[chain.length - 1]!)) return false
        let cur = el.parentNode
        for (let i = chain.length - 2; i >= 0; i -= 1) {
            const target = chain[i]!
            while (cur && cur.nodeType === 1 && !matchesCompoundSelector(cur, target)) {
                cur = cur.parentNode
            }
            if (!cur || cur.nodeType !== 1) return false
            cur = cur.parentNode
        }
        return true
    })
}

type DomListener = (event: Record<string, unknown>) => void

class DualMockNode {
    nodeType: number
    ownerDocument: DualMockDoc
    childNodes: DualMockNode[] = []
    parentNode: DualMockNode | null = null
    nodeValue: string | null = null
    listeners = new Map<string, Set<DomListener>>()

    constructor(nodeType: number, ownerDocument: DualMockDoc) {
        this.nodeType = nodeType
        this.ownerDocument = ownerDocument
    }

    get firstChild(): DualMockNode | null {
        return this.childNodes[0] ?? null
    }

    get nextSibling(): DualMockNode | null {
        if (!this.parentNode) return null
        const idx = this.parentNode.childNodes.indexOf(this)
        return idx >= 0 && idx + 1 < this.parentNode.childNodes.length
            ? (this.parentNode.childNodes[idx + 1] ?? null)
            : null
    }

    get textContent(): string {
        return this.nodeType === 3
            ? (this.nodeValue ?? '')
            : this.childNodes.map(c => c.textContent).join('')
    }

    set textContent(v: string) {
        if (this.nodeType === 3) {
            this.nodeValue = v
            return
        }
        this.childNodes = []
        if (v) this.appendChild(this.ownerDocument.createTextNode(v))
    }

    appendChild(child: DualMockNode): DualMockNode {
        if (child.parentNode) {
            const oldIdx = child.parentNode.childNodes.indexOf(child)
            if (oldIdx >= 0) child.parentNode.childNodes.splice(oldIdx, 1)
        }
        child.parentNode = this
        this.childNodes.push(child)
        return child
    }

    insertBefore(child: DualMockNode, ref: DualMockNode | null): DualMockNode {
        if (!ref) return this.appendChild(child)
        if (child.parentNode) {
            const oldIdx = child.parentNode.childNodes.indexOf(child)
            if (oldIdx >= 0) child.parentNode.childNodes.splice(oldIdx, 1)
        }
        const idx = this.childNodes.indexOf(ref)
        child.parentNode = this
        if (idx >= 0) this.childNodes.splice(idx, 0, child)
        else this.childNodes.push(child)
        return child
    }

    removeChild(child: DualMockNode): DualMockNode {
        const idx = this.childNodes.indexOf(child)
        if (idx >= 0) {
            this.childNodes.splice(idx, 1)
            child.parentNode = null
        }
        return child
    }

    contains(other: DualMockNode | null): boolean {
        let cur = other
        while (cur) {
            if (cur === this) return true
            cur = cur.parentNode
        }
        return false
    }

    addEventListener(type: string, fn: DomListener): void {
        let set = this.listeners.get(type)
        if (!set) {
            set = new Set()
            this.listeners.set(type, set)
        }
        set.add(fn)
    }

    removeEventListener(type: string, fn: DomListener): void {
        this.listeners.get(type)?.delete(fn)
    }

    dispatchEvent(event: Record<string, unknown>): boolean {
        if (!('target' in event)) event['target'] = this
        const bubbles = event['bubbles'] !== false
        let cur: DualMockNode | null = this
        while (cur) {
            event['currentTarget'] = cur
            const set = cur.listeners.get(String(event['type']))
            if (set) {
                for (const fn of Array.from(set)) fn(event)
            }
            if (!bubbles) break
            cur = cur.parentNode
        }
        return true
    }
}

class DualMockElement extends DualMockNode {
    tagName: string
    nodeName: string
    namespaceURI = 'http://www.w3.org/1999/xhtml'
    attributes = new Map<string, string>()
    style: Record<string, string> = {}
    dataset: Record<string, string> = {}
    clientWidth = 0
    value = ''
    selected = false
    defaultSelected = false

    constructor(tagName: string, ownerDocument: DualMockDoc) {
        super(1, ownerDocument)
        this.tagName = tagName.toUpperCase()
        this.nodeName = this.tagName
    }

    get disabled(): boolean {
        return this.attributes.has('disabled')
    }

    set disabled(v: boolean) {
        if (v) this.attributes.set('disabled', '')
        else this.attributes.delete('disabled')
    }

    get checked(): boolean {
        return this.attributes.has('checked')
    }

    set checked(v: boolean) {
        if (v) this.attributes.set('checked', '')
        else this.attributes.delete('checked')
    }

    get classList(): {
        contains: (token: string) => boolean
        add: (...tokens: string[]) => void
        remove: (...tokens: string[]) => void
        toggle: (token: string, force?: boolean) => boolean
    } {
        const tokens = () => this.className.split(/\s+/).filter(Boolean)
        return {
            contains: (token: string) => tokens().includes(token),
            add: (...next: string[]) => {
                const set = new Set(tokens())
                for (const t of next) set.add(t)
                this.className = Array.from(set).join(' ')
            },
            remove: (...next: string[]) => {
                const drop = new Set(next)
                this.className = tokens().filter(t => !drop.has(t)).join(' ')
            },
            toggle: (token: string, force?: boolean) => {
                const set = new Set(tokens())
                const shouldAdd = force !== undefined ? force : !set.has(token)
                if (shouldAdd) set.add(token)
                else set.delete(token)
                this.className = Array.from(set).join(' ')
                return shouldAdd
            }
        }
    }

    get children(): DualMockElement[] {
        return this.childNodes.filter((n): n is DualMockElement => n.nodeType === 1)
    }

    get options(): DualMockElement[] {
        return this.querySelectorAll('option')
    }

    get className(): string {
        return this.attributes.get('class') || ''
    }

    set className(v: string) {
        if (v) this.attributes.set('class', v)
        else this.attributes.delete('class')
    }

    setAttribute(k: string, v: string): void {
        const s = String(v)
        if (k === 'disabled') this.attributes.set('disabled', '')
        else if (k === 'checked') this.attributes.set('checked', '')
        else if (k === 'value') {
            this.value = s
            this.attributes.set(k, s)
        } else {
            this.attributes.set(k, s)
        }
    }

    getAttribute(k: string): string | null {
        return this.attributes.has(k) ? this.attributes.get(k)! : null
    }

    removeAttribute(k: string): void {
        this.attributes.delete(k)
    }

    querySelectorAll(selector: string): DualMockElement[] {
        const out: DualMockElement[] = []
        const walk = (el: DualMockElement) => {
            for (const child of el.children) {
                if (matchesSelector(child as unknown as SelectorElementLike, selector)) out.push(child)
                walk(child)
            }
        }
        walk(this)
        return out
    }

    querySelector(selector: string): DualMockElement | null {
        return this.querySelectorAll(selector)[0] ?? null
    }

    click(): void {
        if (this.disabled) return
        this.dispatchEvent({
            type: 'click',
            bubbles: true,
            cancelable: true,
            preventDefault: () => {},
            stopPropagation: () => {}
        })
    }
}

class DualMockDoc {
    nodeType = 9
    documentElement: DualMockElement
    body: DualMockElement
    activeElement: DualMockElement | null = null
    listeners = new Map<string, Set<DomListener>>()

    constructor() {
        this.documentElement = new DualMockElement('html', this)
        this.body = new DualMockElement('body', this)
        this.documentElement.appendChild(this.body)
        this.activeElement = this.body
    }

    createElement(tag: string): DualMockElement {
        return new DualMockElement(tag, this)
    }

    createElementNS(_ns: string, tag: string): DualMockElement {
        return new DualMockElement(tag, this)
    }

    createTextNode(text: string): DualMockNode {
        const n = new DualMockNode(3, this)
        n.nodeValue = text
        return n
    }

    contains(other: DualMockNode | null): boolean {
        return this.documentElement.contains(other)
    }

    addEventListener(type: string, fn: DomListener): void {
        let set = this.listeners.get(type)
        if (!set) {
            set = new Set()
            this.listeners.set(type, set)
        }
        set.add(fn)
    }

    removeEventListener(type: string, fn: DomListener): void {
        this.listeners.get(type)?.delete(fn)
    }
}

async function flushUi(): Promise<void> {
    await new Promise(resolve => setTimeout(resolve, 25))
}

async function withMockDom(
    fn: (rootEl: DualMockElement, unmount: () => void) => Promise<void>
): Promise<void> {
    const g = globalThis as unknown as {
        document?: unknown
        window?: unknown
        Node?: unknown
        HTMLElement?: unknown
    }
    const prevDoc = g.document
    const prevWin = g.window
    const prevNode = g.Node
    const prevEl = g.HTMLElement

    const mockDoc = new DualMockDoc()
    const rootEl = mockDoc.createElement('div')
    mockDoc.body.appendChild(rootEl)

    g.document = mockDoc
    g.window = {
        document: mockDoc,
        HTMLIFrameElement: class MockHTMLIFrameElement {},
        getSelection: (): null => null,
        getComputedStyle: () => ({ display: 'none' }),
        addEventListener: () => {},
        removeEventListener: () => {},
        setTimeout: globalThis.setTimeout.bind(globalThis),
        clearTimeout: globalThis.clearTimeout.bind(globalThis),
        requestAnimationFrame: () => 1,
        cancelAnimationFrame: () => {}
    }
    g.Node = DualMockNode
    g.HTMLElement = DualMockElement

    const unmount = () => {
        ReactDOM.unmountComponentAtNode(rootEl as unknown as Element)
    }

    try {
        await fn(rootEl, unmount)
    } finally {
        try {
            unmount()
        } finally {
            if (prevDoc === undefined) delete g.document; else g.document = prevDoc
            if (prevWin === undefined) delete g.window; else g.window = prevWin
            if (prevNode === undefined) delete g.Node; else g.Node = prevNode
            if (prevEl === undefined) delete g.HTMLElement; else g.HTMLElement = prevEl
        }
    }
}

test('ARCH 5.8 Scenario 1 (SSR Desktop): renders dual Model tree sidebars without Options/Changes headers, bottom sync toggle, and transparent viewport topbar', () => {
    const versions = makeVersions()
    const modelA = new Group()
    modelA.name = 'Assembly'
    modelA.add(makePartGroup('3001.dat', 'part-shared', 0x2563eb, 0))

    const modelB = new Group()
    modelB.name = 'Assembly'
    modelB.add(makePartGroup('3001.dat', 'part-shared', 0x2563eb, 0))

    const html = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ProductVersionCompareContent, {
            productId: 'prod-1',
            versionIdParam: 'ver-3+ver-1',
            versions,
            isCompact: false,
            initialModels: { model: modelA, compareModel: modelB },
            onClose: () => {}
        })
    )

    assert.ok(html.includes('aria-label="Model tree v0.3.0 sidebar"'))
    assert.ok(html.includes('aria-label="Model tree v0.1.0 sidebar"'))
    assert.equal(html.includes('<h3>Options</h3>'), false)
    assert.equal(html.includes('<h3>Changes</h3>'), false)
    assert.equal(html.includes('compare-tree-title-dot'), false)
    assert.equal((html.match(/role="tree"/g) || []).length, 2)
    assert.ok(html.includes('aria-label="Model tree v0.3.0"'))
    assert.ok(html.includes('aria-label="Model tree v0.1.0"'))

    const leftStart = html.indexOf('aria-label="Model tree v0.3.0 sidebar"')
    const rightStart = html.indexOf('aria-label="Model tree v0.1.0 sidebar"')
    const bottomStart = html.indexOf('<footer class="border-layout-bottom compare-bottom-bar"')
    assert.ok(leftStart > -1 && rightStart > leftStart && bottomStart > rightStart)
    const leftHtml = html.slice(leftStart, rightStart)
    const rightHtml = html.slice(rightStart, bottomStart)
    assert.ok(leftHtml.includes('class="badge version-badge" style="background-color:hsl('))
    assert.ok(rightHtml.includes('class="badge version-badge" style="background-color:hsl('))
    assert.equal(leftHtml.includes('2×4 Brick'), false)
    assert.equal(rightHtml.includes('2×4 Brick'), false)
    assert.equal(leftHtml.includes('No differences'), false)
    assert.equal(rightHtml.includes('No differences'), false)
    assert.equal(leftHtml.includes('model-graph-empty-hint'), false)
    assert.equal(rightHtml.includes('model-graph-empty-hint'), false)
    assert.ok(leftHtml.includes('>Assembly<'))
    assert.ok(rightHtml.includes('>Assembly<'))
    assert.equal(leftHtml.includes('model-tree-list'), false)
    assert.equal(rightHtml.includes('model-tree-list'), false)
    assert.equal((leftHtml.match(/model-graph-node-btn/g) || []).length, 1)
    assert.equal((rightHtml.match(/model-graph-node-btn/g) || []).length, 1)

    const bottomHtml = html.slice(bottomStart)
    assert.ok(bottomHtml.includes('title="Toggle v0.3.0 model tree"'))
    assert.ok(bottomHtml.includes('title="Toggle v0.1.0 model tree"'))
    assert.ok(/compare-sync-toggle[^"]*" aria-pressed="true"/.test(bottomHtml))

    const topbarPos = html.indexOf('compare-viewport-topbar')
    const viewportPos = html.indexOf('<div class="compare-viewport">')
    assert.ok(topbarPos > -1 && viewportPos > topbarPos)
    assert.ok(/id="compare-display-mode-tab-transparent"[^>]*aria-pressed="true"/.test(html))
})

test('ARCH 5.8 Scenario 2 (Interactive Linked Radio): choosing Sport Wheels in left UVR tree updates both variantSelection and compareVariantSelection', async () => {
    const versions = makeVersions()
    const uvrA = createWheelsUvrDocument({ standardWheelColor: '16' })
    const uvrB = createWheelsUvrDocument({ standardWheelColor: '14' })
    const loader = createMockLDrawLoader()
    const treeA = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(uvrA))
    const treeB = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(uvrB))

    await withMockDom(async rootEl => {
        let lastVariantA: VariantSelection | undefined
        let lastVariantB: VariantSelection | undefined

        ReactDOM.render(
            React.createElement(ProductVersionCompareContent, {
                productId: 'prod-1',
                versionIdParam: 'ver-3+ver-1',
                versions,
                uvrA,
                uvrB,
                treeModels: { a: treeA, b: treeB, loading: false },
                isCompact: false,
                renderViewport: ({ variantSelection, compareVariantSelection }) => {
                    lastVariantA = variantSelection
                    lastVariantB = compareVariantSelection
                    return React.createElement('div', { className: 'stub-3d' })
                },
                onClose: () => {}
            }),
            rootEl as unknown as Element
        )
        await flushUi()

        assert.ok(lastVariantA?.featureIds?.includes('ft_c_standard_wheels'))
        assert.ok(lastVariantB?.featureIds?.includes('ft_c_standard_wheels'))

        const sportWheelsBtn = rootEl.querySelector(
            '[aria-label="Model tree v0.3.0 sidebar"] button[aria-label="Choose Sport Wheels"]'
        )
        assert.ok(sportWheelsBtn)
        sportWheelsBtn.click()
        await flushUi()

        assert.ok(lastVariantA?.featureIds?.includes('ft_c_sport_wheels'))
        assert.ok(lastVariantB?.featureIds?.includes('ft_c_sport_wheels'))
        assert.equal(lastVariantA?.featureIds?.includes('ft_c_standard_wheels'), false)
        assert.equal(lastVariantB?.featureIds?.includes('ft_c_standard_wheels'), false)
    })
})

test('ARCH 5.8 Scenario 3 (Unlink -> Independent -> Relink -> "now follows"): unlinking isolates sides and relinking syncs B to A with follow notice', async () => {
    const versions = makeVersions()
    const uvrA = createWheelsUvrDocument({ standardWheelColor: '16' })
    const uvrB = createWheelsUvrDocument({ standardWheelColor: '14' })
    const loader = createMockLDrawLoader()
    const treeA = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(uvrA))
    const treeB = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(uvrB))

    await withMockDom(async rootEl => {
        let lastVariantA: VariantSelection | undefined
        let lastVariantB: VariantSelection | undefined

        ReactDOM.render(
            React.createElement(ProductVersionCompareContent, {
                productId: 'prod-1',
                versionIdParam: 'ver-3+ver-1',
                versions,
                uvrA,
                uvrB,
                treeModels: { a: treeA, b: treeB, loading: false },
                isCompact: false,
                renderViewport: ({ variantSelection, compareVariantSelection }) => {
                    lastVariantA = variantSelection
                    lastVariantB = compareVariantSelection
                    return React.createElement('div', { className: 'stub-3d' })
                },
                onClose: () => {}
            }),
            rootEl as unknown as Element
        )
        await flushUi()

        const syncToggle = rootEl.querySelector('.compare-sync-toggle')
        assert.ok(syncToggle)
        assert.equal(syncToggle.getAttribute('aria-pressed'), 'true')
        assert.equal(rootEl.querySelector('.compare-tree-unlinked-hint'), null)

        // Unlink
        syncToggle.click()
        await flushUi()
        assert.equal(syncToggle.getAttribute('aria-pressed'), 'false')
        assert.ok(rootEl.querySelector('.compare-tree-unlinked-hint'))

        // Choose Sport Wheels on A only -> B stays on Standard Wheels
        const sportWheelsBtn = rootEl.querySelector(
            '[aria-label="Model tree v0.3.0 sidebar"] button[aria-label="Choose Sport Wheels"]'
        )
        assert.ok(sportWheelsBtn)
        sportWheelsBtn.click()
        await flushUi()

        assert.ok(lastVariantA?.featureIds?.includes('ft_c_sport_wheels'))
        assert.ok(lastVariantB?.featureIds?.includes('ft_c_standard_wheels'))
        assert.equal(lastVariantB?.featureIds?.includes('ft_c_sport_wheels'), false)

        // Relink -> B follows A and right sidebar shows "now follows" notice
        syncToggle.click()
        await flushUi()
        assert.equal(syncToggle.getAttribute('aria-pressed'), 'true')
        assert.equal(rootEl.querySelector('.compare-tree-unlinked-hint'), null)
        assert.ok(lastVariantB?.featureIds?.includes('ft_c_sport_wheels'))

        const rightNotice = rootEl.querySelector('[aria-label="Model tree v0.1.0 sidebar"] .compare-sync-notice')
        assert.ok(rightNotice)
        assert.ok(rightNotice.textContent.includes('now follows'))
    })
})

test('ARCH 5.8 Scenario 4 (A-only Option -> "isn’t in" + Gap Badge "1"): toggling A-only Roof Rack shows Unicode notice in right tree and gap badge 1', async () => {
    const versions = makeVersions()
    const uvrA = createWheelsUvrDocument({ withRoofRack: true, standardWheelColor: '16' })
    const uvrB = createWheelsUvrDocument({ withRoofRack: false, standardWheelColor: '14' })
    const loader = createMockLDrawLoader()
    const treeA = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(uvrA))
    const treeB = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(uvrB))

    await withMockDom(async rootEl => {
        ReactDOM.render(
            React.createElement(ProductVersionCompareContent, {
                productId: 'prod-1',
                versionIdParam: 'ver-3+ver-1',
                versions,
                uvrA,
                uvrB,
                treeModels: { a: treeA, b: treeB, loading: false },
                isCompact: false,
                onClose: () => {}
            }),
            rootEl as unknown as Element
        )
        await flushUi()

        const leftSidebar = rootEl.querySelector('[aria-label="Model tree v0.3.0 sidebar"]')
        assert.ok(leftSidebar)

        // Roof Rack starts active in changes-first (only-a); toggle off if active, then toggle on
        const hideRoofRackBtn = leftSidebar.querySelector('button[aria-label="Hide Roof Rack"]')
        if (hideRoofRackBtn) {
            hideRoofRackBtn.click()
            await flushUi()
        }

        const showRoofRackBtn = leftSidebar.querySelector('button[aria-label="Show Roof Rack"]')
        assert.ok(showRoofRackBtn)
        showRoofRackBtn.click()
        await flushUi()

        const rightNotice = rootEl.querySelector('[aria-label="Model tree v0.1.0 sidebar"] .compare-sync-notice')
        assert.ok(rightNotice)
        assert.ok(rightNotice.textContent.includes('isn\u2019t in'))

        const gapBadge = rootEl.querySelector('.compare-sync-gap-badge')
        assert.ok(gapBadge)
        assert.equal(gapBadge.textContent, '1')
    })
})

test('ARCH 5.8 Scenario 5 (Diff Decoration): extra part on A renders .is-diff-only-here.is-side-a badge without diff summary bar', async () => {
    const versions = makeVersions()
    const modelA = new Group()
    modelA.name = 'Assembly'
    modelA.add(
        makePartGroup('3001.dat', 'part-shared', 0x2563eb, 0),
        makePartGroup('3004.dat', 'part-only-a', 0x111111, 20)
    )
    const modelB = new Group()
    modelB.name = 'Assembly'
    modelB.add(
        makePartGroup('3001.dat', 'part-shared', 0x2563eb, 0)
    )

    await withMockDom(async rootEl => {
        ReactDOM.render(
            React.createElement(ProductVersionCompareContent, {
                productId: 'prod-1',
                versionIdParam: 'ver-3+ver-1',
                versions,
                isCompact: false,
                initialModels: { model: modelA, compareModel: modelB },
                onClose: () => {}
            }),
            rootEl as unknown as Element
        )
        await flushUi()

        const leftSidebar = rootEl.querySelector('[aria-label="Model tree v0.3.0 sidebar"]')
        const rightSidebar = rootEl.querySelector('[aria-label="Model tree v0.1.0 sidebar"]')
        assert.ok(leftSidebar && rightSidebar)

        assert.ok(leftSidebar.querySelector('.is-diff-only-here.is-side-a'))
        const onlyHereBadge = leftSidebar.querySelector('.compare-diff-badge.only-here.is-side-a')
        assert.ok(onlyHereBadge)
        assert.equal(onlyHereBadge.textContent, 'Only here')

        assert.equal(rightSidebar.querySelector('.is-diff-only-here'), null)
        assert.equal(rightSidebar.querySelector('.compare-diff-badge.only-here'), null)

        assert.equal(leftSidebar.querySelector('.compare-tree-diff-summary'), null)
        assert.equal(leftSidebar.querySelector('.compare-tree-next-btn'), null)
        assert.equal(leftSidebar.textContent.includes('1 only here'), false)

        assert.equal(leftSidebar.textContent.includes('2×4 Brick'), false)
        assert.equal(rightSidebar.textContent.includes('2×4 Brick'), false)
        assert.ok(leftSidebar.textContent.includes('1×2 Brick'))
        assert.equal(rightSidebar.textContent.includes('No differences'), false)
        assert.equal(rightSidebar.querySelector('.model-graph-empty-hint'), null)
        assert.ok(rightSidebar.textContent.includes('Assembly'))
        assert.equal(rightSidebar.querySelector('.model-tree-list'), null)
        assert.equal(rightSidebar.querySelectorAll('.model-graph-node-btn').length, 1)
    })
})

test('ARCH 5.8 Scenario 6 (Modified Node Click): clicking modified node in left tree sets selected & compareSelected and highlights counterpart in right tree', async () => {
    const versions = makeVersions()
    const modelA = new Group()
    modelA.name = 'Assembly'
    modelA.add(makePartGroup('3001.dat', 'part-shared', 0x2563eb, 0))

    const modelB = new Group()
    modelB.name = 'Assembly'
    modelB.add(makePartGroup('3001.dat', 'part-shared', 0xf2cd37, 15))

    await withMockDom(async rootEl => {
        let lastSelected: string[] | undefined
        let lastCompareSelected: string[] | undefined

        ReactDOM.render(
            React.createElement(ProductVersionCompareContent, {
                productId: 'prod-1',
                versionIdParam: 'ver-3+ver-1',
                versions,
                isCompact: false,
                initialModels: { model: modelA, compareModel: modelB },
                renderViewport: ({ selected, compareSelected }) => {
                    lastSelected = selected
                    lastCompareSelected = compareSelected
                    return React.createElement('div', { className: 'stub-3d' })
                },
                onClose: () => {}
            }),
            rootEl as unknown as Element
        )
        await flushUi()

        const leftTree = rootEl.querySelector('[aria-label="Model tree v0.3.0"]')
        const rightTree = rootEl.querySelector('[aria-label="Model tree v0.1.0"]')
        assert.ok(leftTree && rightTree)

        const modifiedLeftBtn = leftTree
            .querySelectorAll('.model-graph-node-btn')
            .find(btn => btn.textContent.includes('2×4 Brick'))
        assert.ok(modifiedLeftBtn)
        modifiedLeftBtn.click()
        await flushUi()

        assert.deepEqual(lastSelected, ['0-0'])
        assert.deepEqual(lastCompareSelected, ['0-0'])
        assert.equal(leftTree.querySelectorAll('.model-graph-node-btn.selected').length, 1)
        assert.equal(rightTree.querySelectorAll('.model-graph-node-btn.selected').length, 1)
    })
})

test('ARCH 5.8 Scenario 7 (Compact Mode Mutual Exclusion): at most 1 sidebar open and clicking right toggle closes left', async () => {
    const versions = makeVersions()
    const modelA = new Group()
    modelA.name = 'Assembly'
    const modelB = new Group()
    modelB.name = 'Assembly'

    await withMockDom(async rootEl => {
        ReactDOM.render(
            React.createElement(ProductVersionCompareContent, {
                productId: 'prod-1',
                versionIdParam: 'ver-3+ver-1',
                versions,
                isCompact: true,
                initialModels: { model: modelA, compareModel: modelB },
                onClose: () => {}
            }),
            rootEl as unknown as Element
        )
        await flushUi()

        const leftToggle = rootEl.querySelector('[title="Toggle v0.3.0 model tree"]')
        const rightToggle = rootEl.querySelector('[title="Toggle v0.1.0 model tree"]')
        const leftAside = rootEl.querySelector('.border-layout-left')
        const rightAside = rootEl.querySelector('.border-layout-right')
        assert.ok(leftToggle && rightToggle && leftAside && rightAside)

        assert.equal(leftToggle.getAttribute('aria-expanded'), 'false')
        assert.equal(rightToggle.getAttribute('aria-expanded'), 'false')
        assert.equal(rootEl.querySelectorAll('.border-layout-sidebar.open').length, 0)

        leftToggle.click()
        await flushUi()
        assert.equal(leftToggle.getAttribute('aria-expanded'), 'true')
        assert.equal(rightToggle.getAttribute('aria-expanded'), 'false')
        assert.ok(leftAside.classList.contains('open'))
        assert.ok(rightAside.classList.contains('collapsed'))
        assert.equal(rootEl.querySelectorAll('.border-layout-sidebar.open').length, 1)

        rightToggle.click()
        await flushUi()
        assert.equal(leftToggle.getAttribute('aria-expanded'), 'false')
        assert.equal(rightToggle.getAttribute('aria-expanded'), 'true')
        assert.ok(leftAside.classList.contains('collapsed'))
        assert.ok(rightAside.classList.contains('open'))
        assert.equal(rootEl.querySelectorAll('.border-layout-sidebar.open').length, 1)
    })
})

test('ARCH 5.8 Scenario 8 (Non-UVR Both Sides): omits variant selectors and disables CompareSyncToggle', async () => {
    const versions = makeVersions()
    const modelA = new Group()
    modelA.name = 'Assembly'
    modelA.add(makePartGroup('3001.dat', 'part-a', 0x2563eb, 0))

    const modelB = new Group()
    modelB.name = 'Assembly'
    modelB.add(makePartGroup('3001.dat', 'part-b', 0x2563eb, 0))

    await withMockDom(async rootEl => {
        let lastVariantA: VariantSelection | undefined = { mode: 'all' }
        let lastVariantB: VariantSelection | undefined = { mode: 'all' }

        ReactDOM.render(
            React.createElement(ProductVersionCompareContent, {
                productId: 'prod-1',
                versionIdParam: 'ver-3+ver-1',
                versions,
                isCompact: false,
                initialModels: { model: modelA, compareModel: modelB },
                renderViewport: ({ variantSelection, compareVariantSelection }) => {
                    lastVariantA = variantSelection
                    lastVariantB = compareVariantSelection
                    return React.createElement('div', { className: 'stub-3d' })
                },
                onClose: () => {}
            }),
            rootEl as unknown as Element
        )
        await flushUi()

        assert.equal(rootEl.querySelectorAll('.model-graph-variant-selector').length, 0)
        assert.equal(lastVariantA, undefined)
        assert.equal(lastVariantB, undefined)

        const syncToggle = rootEl.querySelector('.compare-sync-toggle')
        assert.ok(syncToggle)
        assert.equal(syncToggle.disabled, true)
        assert.notEqual(syncToggle.getAttribute('disabled'), null)
        assert.equal(syncToggle.getAttribute('title'), 'No choices to link')
    })
})

test('ARCH 5.8 Scenario 9 (UVR Diff Filtering): hides unchanged UVR options and parts while keeping diff options visible', async () => {
    const versions = makeVersions()
    const makeUvr = (withRoofRack: boolean): CustomLDrawDocument => {
        const doc = createWheelsUvrDocument({ withRoofRack, standardWheelColor: '16' })
        doc.parts.push(makeUvrPart('opt-bumper', 'ft_oc_bumper.ldr', '16', 'ft_oc_bumper.ldr'))
        doc.submodels.push({
            name: 'ft_oc_bumper.ldr',
            parts: [makeUvrPart('p-bumper', '3002.dat', '15')]
        })
        return doc
    }
    const uvrA = makeUvr(true)
    const uvrB = makeUvr(false)
    const loader = createMockLDrawLoader()
    const treeA = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(uvrA))
    const treeB = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(uvrB))

    // Active default models (Standard Wheels active and identical in both, Roof Rack active only in A)
    const activeDocA: CustomLDrawDocument = {
        version: 2,
        parts: [
            makeUvrPart('grp-wheels', 'ft_ma_xor_wheels.ldr', '16', 'ft_ma_xor_wheels.ldr'),
            makeUvrPart('opt-roof-rack', 'ft_oc_roof_rack.ldr', '16', 'ft_oc_roof_rack.ldr')
        ],
        submodels: [
            {
                name: 'ft_ma_xor_wheels.ldr',
                parts: [makeUvrPart('opt-std-wheels', 'ft_c_standard_wheels.ldr', '16', 'ft_c_standard_wheels.ldr')]
            },
            {
                name: 'ft_c_standard_wheels.ldr',
                parts: [makeUvrPart('p-std-wheel', '4624.dat', '16')]
            },
            {
                name: 'ft_oc_roof_rack.ldr',
                parts: [makeUvrPart('p-roof-rack', '3001.dat', '0')]
            }
        ]
    }
    const activeDocB: CustomLDrawDocument = {
        version: 2,
        parts: [
            makeUvrPart('grp-wheels', 'ft_ma_xor_wheels.ldr', '16', 'ft_ma_xor_wheels.ldr')
        ],
        submodels: [
            {
                name: 'ft_ma_xor_wheels.ldr',
                parts: [makeUvrPart('opt-std-wheels', 'ft_c_standard_wheels.ldr', '16', 'ft_c_standard_wheels.ldr')]
            },
            {
                name: 'ft_c_standard_wheels.ldr',
                parts: [makeUvrPart('p-std-wheel', '4624.dat', '16')]
            }
        ]
    }
    const activeModelA = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(activeDocA))
    const activeModelB = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(activeDocB))

    const html = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ProductVersionCompareContent, {
            productId: 'prod-1',
            versionIdParam: 'ver-3+ver-1',
            versions,
            uvrA,
            uvrB,
            treeModels: { a: treeA, b: treeB, loading: false },
            initialModels: { model: activeModelA, compareModel: activeModelB },
            isCompact: false,
            onClose: () => {}
        })
    )

    const leftStart = html.indexOf('aria-label="Model tree v0.3.0 sidebar"')
    const rightStart = html.indexOf('aria-label="Model tree v0.1.0 sidebar"')
    const bottomStart = html.indexOf('<footer class="border-layout-bottom')
    assert.ok(leftStart > -1 && rightStart > leftStart && bottomStart > rightStart)

    const leftHtml = html.slice(leftStart, rightStart)
    const rightHtml = html.slice(rightStart, bottomStart)

    // Left tree shows Roof Rack (only in A) and hides unchanged Wheels & Bumper options
    assert.ok(leftHtml.includes('Roof Rack'))
    assert.equal(leftHtml.includes('Standard Wheels'), false)
    assert.equal(leftHtml.includes('Sport Wheels'), false)
    assert.equal(leftHtml.includes('Bumper'), false)
    assert.equal(leftHtml.includes('Wheel Rim'), false)

    // Right tree has no differences, hides all unchanged options, and renders only the root node without subnodes
    assert.equal(rightHtml.includes('Standard Wheels'), false)
    assert.equal(rightHtml.includes('Sport Wheels'), false)
    assert.equal(rightHtml.includes('Bumper'), false)
    assert.equal(rightHtml.includes('No differences'), false)
    assert.equal(rightHtml.includes('model-graph-empty-hint'), false)
    assert.equal(rightHtml.includes('model-tree-list'), false)
    assert.equal((rightHtml.match(/model-graph-node-btn/g) || []).length, 1)
})

test('ARCH 5.8 Scenario 10 (Variant Switch Spinner): hides both trees with spinner until both variant models load and preserves scroll container identity', async () => {
    const versions = makeVersions()
    const uvrA = createFpvDroneUvrDocument()
    const uvrB = JSON.parse(JSON.stringify(createFpvDroneUvrDocument())) as CustomLDrawDocument
    const armLgB = uvrB.submodels.find(s => s.name === 'pt_arm_lg.ldr')
    assert.ok(armLgB?.parts[0])
    armLgB.parts[0].color = '4'

    const loader = createMockLDrawLoader()
    const treeA = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(uvrA))
    const treeB = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(uvrB))

    const initialModelA = new Group()
    initialModelA.name = 'DroneAInitial'
    initialModelA.add(makePartGroup('3001.dat', 'part-init-a', 0x2563eb, 0))

    const initialModelB = new Group()
    initialModelB.name = 'DroneBInitial'
    initialModelB.add(makePartGroup('3001.dat', 'part-init-b', 0x16a34a, 0))

    const nextModelA = new Group()
    nextModelA.name = 'DroneANext'
    nextModelA.add(makePartGroup('3002.dat', 'part-next-a', 0x2563eb, 10))

    const nextModelB = new Group()
    nextModelB.name = 'DroneBNext'
    nextModelB.add(makePartGroup('3002.dat', 'part-next-b', 0x16a34a, 20))

    await withMockDom(async rootEl => {
        let lastVariantA: VariantSelection | undefined
        let lastVariantB: VariantSelection | undefined
        let emitModelsLoaded: ((models: {
            model?: Group
            compareModel?: Group
            selectionKey?: string | null
            compareSelectionKey?: string | null
        }) => void) | undefined

        ReactDOM.render(
            React.createElement(ProductVersionCompareContent, {
                productId: 'prod-1',
                versionIdParam: 'ver-3+ver-1',
                versions,
                uvrA,
                uvrB,
                treeModels: { a: treeA, b: treeB, loading: false },
                isCompact: false,
                renderViewport: ({ variantSelection, compareVariantSelection, onModelsLoaded }) => {
                    lastVariantA = variantSelection
                    lastVariantB = compareVariantSelection
                    emitModelsLoaded = onModelsLoaded
                    return React.createElement('div', { className: 'stub-3d' })
                },
                onClose: () => {}
            }),
            rootEl as unknown as Element
        )
        await flushUi()

        assert.ok(emitModelsLoaded && lastVariantA && lastVariantB)
        const initialKeyA = makeVariantModelCacheKey('sel', lastVariantA)
        const initialKeyB = makeVariantModelCacheKey('sel', lastVariantB)

        emitModelsLoaded({
            model: initialModelA,
            compareModel: initialModelB,
            selectionKey: initialKeyA,
            compareSelectionKey: initialKeyB
        })
        await flushUi()

        const leftSidebar = rootEl.querySelector('[aria-label="Model tree v0.3.0 sidebar"]')
        const rightSidebar = rootEl.querySelector('[aria-label="Model tree v0.1.0 sidebar"]')
        assert.ok(leftSidebar && rightSidebar)

        const leftScroll = leftSidebar.querySelector('.compare-tree-scroll')
        const rightScroll = rightSidebar.querySelector('.compare-tree-scroll')
        assert.ok(leftScroll && rightScroll)
        assert.equal(leftScroll.classList.contains('is-loading'), false)
        assert.equal(rightScroll.classList.contains('is-loading'), false)
        assert.equal(leftScroll.getAttribute('aria-hidden'), null)
        assert.equal(rightScroll.getAttribute('aria-hidden'), null)
        assert.equal(rootEl.querySelectorAll('.compare-tree-loading').length, 0)
        assert.ok(leftSidebar.querySelectorAll('.model-graph-node-btn').length > 0)
        assert.ok(rightSidebar.querySelectorAll('.model-graph-node-btn').length > 0)

        // Switch named variant via <select> to a different preset
        const leftSelect = leftSidebar.querySelector('.compare-tree-variants-select')
        assert.ok(leftSelect)
        const currentVariant = leftSelect.getAttribute('title') || ''
        const nextOption = leftSelect.options.find(opt => {
            const v = opt.getAttribute('value') || opt.value
            return Boolean(v) && !currentVariant.endsWith(opt.textContent.replace(/\s*●$/, ''))
        })
        assert.ok(nextOption)
        const nextVariantId = nextOption.getAttribute('value') || nextOption.value
        assert.ok(nextVariantId)

        leftSelect.value = nextVariantId
        ReactTestUtils.Simulate.change(
            leftSelect as unknown as Element,
            { currentTarget: leftSelect, target: leftSelect } as unknown as ReactTestUtils.SyntheticEventData
        )
        await flushUi()

        assert.ok(lastVariantA && lastVariantB)
        const nextKeyA = makeVariantModelCacheKey('sel', lastVariantA)
        const nextKeyB = makeVariantModelCacheKey('sel', lastVariantB)
        assert.notEqual(nextKeyA, initialKeyA)
        assert.notEqual(nextKeyB, initialKeyB)

        // Immediately while pending: both scroll containers remain mounted (same DOM identity) & hidden with spinners
        assert.equal(leftSidebar.querySelector('.compare-tree-scroll'), leftScroll)
        assert.equal(rightSidebar.querySelector('.compare-tree-scroll'), rightScroll)
        assert.ok(leftScroll.classList.contains('is-loading'))
        assert.ok(rightScroll.classList.contains('is-loading'))
        assert.equal(leftScroll.getAttribute('aria-hidden'), 'true')
        assert.equal(rightScroll.getAttribute('aria-hidden'), 'true')

        const leftSpinner = leftSidebar.querySelector('.compare-tree-loading[role="status"]')
        const rightSpinner = rightSidebar.querySelector('.compare-tree-loading[role="status"]')
        assert.ok(leftSpinner && rightSpinner)
        assert.ok(leftSpinner.querySelector('img.animation.spin'))
        assert.ok(rightSpinner.querySelector('img.animation.spin'))
        assert.equal(leftSpinner.textContent, 'Loading variant…')
        assert.equal(rightSpinner.textContent, 'Loading variant…')

        // Partial arrival (only A finished, B still stale) keeps BOTH sidebars hidden to prevent flicker
        emitModelsLoaded({
            model: nextModelA,
            compareModel: initialModelB,
            selectionKey: nextKeyA,
            compareSelectionKey: initialKeyB
        })
        await flushUi()

        assert.ok(leftScroll.classList.contains('is-loading'))
        assert.ok(rightScroll.classList.contains('is-loading'))
        assert.ok(leftSidebar.querySelector('.compare-tree-loading[role="status"]'))
        assert.ok(rightSidebar.querySelector('.compare-tree-loading[role="status"]'))

        // Both models loaded with matching selection keys -> reveal both trees without remounting scroll container
        emitModelsLoaded({
            model: nextModelA,
            compareModel: nextModelB,
            selectionKey: nextKeyA,
            compareSelectionKey: nextKeyB
        })
        await flushUi()

        assert.equal(leftSidebar.querySelector('.compare-tree-scroll'), leftScroll)
        assert.equal(rightSidebar.querySelector('.compare-tree-scroll'), rightScroll)
        assert.equal(leftScroll.classList.contains('is-loading'), false)
        assert.equal(rightScroll.classList.contains('is-loading'), false)
        assert.equal(leftScroll.getAttribute('aria-hidden'), null)
        assert.equal(rightScroll.getAttribute('aria-hidden'), null)
        assert.equal(rootEl.querySelectorAll('.compare-tree-loading').length, 0)
        assert.ok(leftSidebar.querySelectorAll('.model-graph-node-btn').length > 0)
        assert.ok(rightSidebar.querySelectorAll('.model-graph-node-btn').length > 0)
    })
})

test('ARCH 5.8 Scenario 11 (Tree Loading & SSR): renders spinner overlay for missing models and loading:true in both SSR and DOM', async () => {
    const versions = makeVersions()
    const uvrA = createWheelsUvrDocument({ standardWheelColor: '16' })
    const uvrB = createWheelsUvrDocument({ standardWheelColor: '14' })
    const loader = createMockLDrawLoader()
    const treeA = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(uvrA))
    const treeB = await parseCustomLDrawModel(loader, Promise.resolve(), JSON.stringify(uvrB))

    // 1) SSR with missing treeModels & loading: true -> shows "Loading model…" with spinner
    const loadingModelSsr = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ProductVersionCompareContent, {
            productId: 'prod-1',
            versionIdParam: 'ver-3+ver-1',
            versions,
            treeModels: { a: undefined, b: undefined, loading: true },
            isCompact: false,
            onClose: () => {}
        })
    )
    assert.equal((loadingModelSsr.match(/compare-tree-scroll is-loading/g) || []).length, 2)
    assert.equal((loadingModelSsr.match(/compare-tree-loading/g) || []).length, 2)
    assert.equal((loadingModelSsr.match(/Loading model…/g) || []).length, 2)
    assert.ok(loadingModelSsr.includes('animation spin'))

    // 2) SSR with existing treeModels & loading: true -> keeps ModelGraph mounted hidden & shows "Loading variant…"
    const loadingVariantSsr = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ProductVersionCompareContent, {
            productId: 'prod-1',
            versionIdParam: 'ver-3+ver-1',
            versions,
            uvrA,
            uvrB,
            treeModels: { a: treeA, b: treeB, loading: true },
            isCompact: false,
            onClose: () => {}
        })
    )
    assert.equal((loadingVariantSsr.match(/compare-tree-scroll is-loading/g) || []).length, 2)
    assert.equal((loadingVariantSsr.match(/compare-tree-loading/g) || []).length, 2)
    assert.equal((loadingVariantSsr.match(/Loading variant…/g) || []).length, 2)
    assert.equal((loadingVariantSsr.match(/role="tree"/g) || []).length, 2)

    // 3) Interactive DOM with missing treeModels & loading: true
    await withMockDom(async rootEl => {
        ReactDOM.render(
            React.createElement(ProductVersionCompareContent, {
                productId: 'prod-1',
                versionIdParam: 'ver-3+ver-1',
                versions,
                treeModels: { a: undefined, b: undefined, loading: true },
                isCompact: false,
                onClose: () => {}
            }),
            rootEl as unknown as Element
        )
        await flushUi()

        const spinners = rootEl.querySelectorAll('.compare-tree-loading[role="status"]')
        assert.equal(spinners.length, 2)
        for (const spinner of spinners) {
            assert.ok(spinner.querySelector('img.animation.spin'))
            assert.equal(spinner.textContent, 'Loading model…')
        }
        assert.equal(rootEl.querySelectorAll('.compare-tree-scroll.is-loading[aria-hidden="true"]').length, 2)
    })
})
