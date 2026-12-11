import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as path from 'node:path'
import test from 'node:test'

import * as React from 'react'
import * as ReactDOM from 'react-dom'
import * as ReactDOMServer from 'react-dom/server'
import { StaticRouter } from 'react-router-dom'

import { UserRead } from 'productboard-common'

import { ToggleSwitch, ToggleSwitchProps } from '../src/scripts/components/controls/ToggleSwitch'
import { GlobeIcon, LockIcon } from '../src/scripts/components/icons/EditorIcons'
import {
    buildPublicFilterSearch,
    ProductView,
    resolvePublicFilterFromSearch
} from '../src/scripts/components/views/Product'
import { UserContext } from '../src/scripts/contexts/User'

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

interface MockEvent {
    type: string
    target?: unknown
    currentTarget?: unknown
    bubbles?: boolean
    cancelable?: boolean
    key?: string
    preventDefault?: () => void
    stopPropagation?: () => void
}

type MockListener = (event: MockEvent) => void

interface MockGlobalEnv {
    document?: unknown
    window?: unknown
    Node?: unknown
}

class MockDomNode {
    nodeType: number
    ownerDocument: MockDocument
    parentNode: MockDomNode | null = null
    childNodes: MockDomNode[] = []
    nodeValue: string | null = null
    listeners = new Map<string, Set<MockListener>>()

    constructor(nodeType: number, ownerDocument: MockDocument) {
        this.nodeType = nodeType
        this.ownerDocument = ownerDocument
    }

    get parentElement(): MockDomElement | null {
        return this.parentNode && this.parentNode.nodeType === 1
            ? (this.parentNode as MockDomElement)
            : null
    }

    get firstChild(): MockDomNode | null {
        return this.childNodes[0] ?? null
    }

    get lastChild(): MockDomNode | null {
        return this.childNodes[this.childNodes.length - 1] ?? null
    }

    get nextSibling(): MockDomNode | null {
        if (!this.parentNode) {
            return null
        }
        const idx = this.parentNode.childNodes.indexOf(this)
        return idx >= 0 && idx + 1 < this.parentNode.childNodes.length
            ? this.parentNode.childNodes[idx + 1]
            : null
    }

    get previousSibling(): MockDomNode | null {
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

    appendChild<T extends MockDomNode>(node: T): T {
        if (node.parentNode) {
            node.parentNode.removeChild(node)
        }
        node.parentNode = this
        this.childNodes.push(node)
        return node
    }

    insertBefore<T extends MockDomNode>(node: T, referenceNode: MockDomNode | null): T {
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

    removeChild<T extends MockDomNode>(node: T): T {
        const idx = this.childNodes.indexOf(node)
        if (idx >= 0) {
            this.childNodes.splice(idx, 1)
            node.parentNode = null
        }
        return node
    }

    contains(other: MockDomNode | null): boolean {
        let cur: MockDomNode | null = other
        while (cur) {
            if (cur === this) {
                return true
            }
            cur = cur.parentNode
        }
        return false
    }

    addEventListener(type: string, listener: MockListener): void {
        let set = this.listeners.get(type)
        if (!set) {
            set = new Set()
            this.listeners.set(type, set)
        }
        set.add(listener)
    }

    removeEventListener(type: string, listener: MockListener): void {
        this.listeners.get(type)?.delete(listener)
    }

    dispatchEvent(event: MockEvent): boolean {
        if (!('target' in event)) {
            event.target = this
        }
        const bubbles = event.bubbles !== false
        let cur: MockDomNode | null = this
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

class MockDomElement extends MockDomNode {
    tagName: string
    nodeName: string
    namespaceURI = 'http://www.w3.org/1999/xhtml'
    attributes = new Map<string, string>()
    style: Record<string, string | number | undefined> = {}
    private _disabled = false

    constructor(tagName: string, ownerDocument: MockDocument) {
        super(1, ownerDocument)
        this.tagName = tagName.toUpperCase()
        this.nodeName = this.tagName
    }

    get children(): MockDomElement[] {
        return this.childNodes.filter((n): n is MockDomElement => n.nodeType === 1)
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

    setAttribute(name: string, value: string): void {
        if (name === 'disabled') {
            this._disabled = true
        }
        this.attributes.set(name, String(value))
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

    querySelectorAll(tagSelector: string): MockDomElement[] {
        const expected = tagSelector.toUpperCase()
        const out: MockDomElement[] = []
        const walk = (el: MockDomElement) => {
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
}

class MockDocument {
    nodeType = 9
    documentElement: MockDomElement
    body: MockDomElement
    activeElement: MockDomElement | null = null
    listeners = new Map<string, Set<MockListener>>()

    constructor() {
        this.documentElement = new MockDomElement('html', this)
        this.body = new MockDomElement('body', this)
        this.documentElement.appendChild(this.body)
        this.activeElement = this.body
    }

    createElement(tag: string): MockDomElement {
        return new MockDomElement(tag, this)
    }

    createTextNode(text: string): MockDomNode {
        const node = new MockDomNode(3, this)
        node.nodeValue = text
        return node
    }

    addEventListener(type: string, listener: MockListener): void {
        let set = this.listeners.get(type)
        if (!set) {
            set = new Set()
            this.listeners.set(type, set)
        }
        set.add(listener)
    }

    removeEventListener(type: string, listener: MockListener): void {
        this.listeners.get(type)?.delete(listener)
    }

    dispatchEvent(event: MockEvent): boolean {
        const listeners = this.listeners.get(event.type)
        if (listeners) {
            for (const fn of Array.from(listeners)) {
                fn(event)
            }
        }
        return true
    }
}

async function withMockDom(run: (root: MockDomElement) => Promise<void> | void): Promise<void> {
    const g = globalThis as unknown as MockGlobalEnv
    const prevDocument = g.document
    const prevWindow = g.window
    const prevNode = g.Node

    const doc = new MockDocument()
    const root = doc.createElement('div')
    doc.body.appendChild(root)

    g.document = doc
    g.Node = MockDomNode
    g.window = {
        document: doc,
        innerWidth: 1024,
        innerHeight: 768,
        HTMLIFrameElement: class MockHTMLIFrameElement {},
        addEventListener: () => {},
        removeEventListener: () => {},
        requestAnimationFrame: () => 1,
        cancelAnimationFrame: () => {}
    }

    try {
        await run(root)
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
    }
}

function renderSwitch(props: ToggleSwitchProps): string {
    return ReactDOMServer.renderToStaticMarkup(React.createElement(ToggleSwitch, props))
}

function makeUser(overrides: Partial<UserRead> = {}): UserRead {
    return {
        userId: 'user-1',
        created: 1700000000000,
        updated: 1700000000000,
        deleted: 0,
        email: 'alice@example.com',
        name: 'Alice Builder',
        pictureId: 'pic-1',
        emailNotification: true,
        consent: true,
        admin: false,
        ...overrides
    }
}

test('ToggleSwitch single-label mode renders accessible switch markup, variants, and label positions', () => {
    const uncheckedHtml = renderSwitch({
        id: 'notify-toggle',
        checked: false,
        onChange: () => {},
        label: 'Email notifications',
        description: 'Receive updates for subscribed products'
    })
    assert.ok(uncheckedHtml.startsWith('<label '))
    assert.ok(uncheckedHtml.includes('for="notify-toggle"'))
    assert.ok(uncheckedHtml.includes('app-toggle-switch--single'))
    assert.ok(uncheckedHtml.includes('app-toggle-switch--md'))
    assert.ok(uncheckedHtml.includes('app-toggle-switch--primary'))
    assert.ok(uncheckedHtml.includes('app-toggle-switch--inline'))
    assert.ok(uncheckedHtml.includes('is-unchecked'))
    assert.ok(uncheckedHtml.includes('id="notify-toggle"'))
    assert.ok(uncheckedHtml.includes('role="switch"'))
    assert.ok(uncheckedHtml.includes('aria-checked="false"'))
    assert.ok(uncheckedHtml.includes('Email notifications'))
    assert.ok(uncheckedHtml.includes('Receive updates for subscribed products'))

    const checkedHtml = renderSwitch({
        checked: true,
        onChange: () => {},
        label: 'Show grid',
        labelPosition: 'left',
        size: 'sm',
        tone: 'info',
        surface: 'pill',
        disabled: true
    })
    assert.ok(checkedHtml.includes('app-toggle-switch--sm'))
    assert.ok(checkedHtml.includes('app-toggle-switch--info'))
    assert.ok(checkedHtml.includes('app-toggle-switch--pill'))
    assert.ok(checkedHtml.includes('app-toggle-switch--label-left'))
    assert.ok(checkedHtml.includes('is-checked'))
    assert.ok(checkedHtml.includes('is-disabled'))
    assert.ok(checkedHtml.includes('aria-checked="true"'))
    assert.ok(checkedHtml.includes('disabled=""'))
    assert.ok(checkedHtml.indexOf('Show grid') < checkedHtml.indexOf('role="switch"'))

    const bareHtml = renderSwitch({
        checked: false,
        onChange: () => {},
        ariaLabel: 'Toggle preview'
    })
    assert.ok(bareHtml.startsWith('<span '))
    assert.ok(bareHtml.includes('aria-label="Toggle preview"'))
})

test('ToggleSwitch dual-option mode renders clickable options, active states, icons, and switch semantics', () => {
    const publicActiveHtml = renderSwitch({
        checked: false,
        onChange: () => {},
        offLabel: 'Public products',
        onLabel: 'Private products',
        offIcon: React.createElement(GlobeIcon, { size: 15 }),
        onIcon: React.createElement(LockIcon, { size: 15 }),
        tone: 'dual',
        surface: 'pill',
        ariaLabel: 'Product visibility filter'
    })
    assert.ok(publicActiveHtml.startsWith('<div '))
    assert.ok(publicActiveHtml.includes('app-toggle-switch--dual'))
    assert.ok(publicActiveHtml.includes('app-toggle-switch--pill'))
    assert.ok(publicActiveHtml.includes('is-unchecked'))
    assert.ok(publicActiveHtml.includes('role="switch"'))
    assert.ok(publicActiveHtml.includes('aria-checked="false"'))
    assert.ok(publicActiveHtml.includes('aria-label="Product visibility filter"'))
    assert.ok(publicActiveHtml.includes('app-toggle-switch-option-off is-active" aria-pressed="true"'))
    assert.ok(publicActiveHtml.includes('app-toggle-switch-option-on" aria-pressed="false"'))
    assert.ok(publicActiveHtml.includes('Public products'))
    assert.ok(publicActiveHtml.includes('Private products'))

    const privateActiveHtml = renderSwitch({
        checked: true,
        onChange: () => {},
        offLabel: 'Public products',
        onLabel: 'Private products',
        tone: 'dual',
        surface: 'pill'
    })
    assert.ok(privateActiveHtml.includes('is-checked'))
    assert.ok(privateActiveHtml.includes('aria-checked="true"'))
    assert.ok(privateActiveHtml.includes('aria-label="Public products / Private products"'))
    assert.ok(privateActiveHtml.includes('app-toggle-switch-option-off" aria-pressed="false"'))
    assert.ok(privateActiveHtml.includes('app-toggle-switch-option-on is-active" aria-pressed="true"'))
})

test('ToggleSwitch invokes onChange correctly on click, ArrowLeft/ArrowRight, dual option click, and disabled state', async () => {
    const calls: boolean[] = []
    await withMockDom(root => {
        const renderToggle = (checked: boolean, disabled = false) => {
            ReactDOM.render(
                React.createElement(ToggleSwitch, {
                    checked,
                    disabled,
                    onChange: next => {
                        calls.push(next)
                    },
                    offLabel: 'Public products',
                    onLabel: 'Private products',
                    tone: 'dual',
                    surface: 'pill'
                }),
                root as unknown as Element
            )
        }

        const dispatchKeyDown = (target: MockDomElement, key: string): boolean => {
            let prevented = false
            target.dispatchEvent({
                type: 'keydown',
                key,
                bubbles: true,
                cancelable: true,
                preventDefault: () => {
                    prevented = true
                },
                stopPropagation: () => {}
            })
            return prevented
        }

        renderToggle(false)
        const offButtons = root.querySelectorAll('button')
        assert.equal(offButtons.length, 3)

        const offOption = offButtons[0]!
        const switchControl = offButtons[1]!
        const onOption = offButtons[2]!

        offOption.click()
        assert.deepEqual(calls, [], 'Clicking already active off option is idempotent')

        onOption.click()
        assert.deepEqual(calls, [true], 'Clicking inactive on option enables checked state')

        switchControl.click()
        assert.deepEqual(calls, [true, true], 'Clicking center switch toggles false -> true')

        assert.equal(dispatchKeyDown(switchControl, 'ArrowLeft'), true)
        assert.deepEqual(calls, [true, true], 'ArrowLeft when already unchecked does not emit redundant onChange')

        assert.equal(dispatchKeyDown(switchControl, 'ArrowRight'), true)
        assert.deepEqual(calls, [true, true, true], 'ArrowRight when unchecked emits true')

        renderToggle(true)
        const onButtons = root.querySelectorAll('button')
        const inactiveOffOption = onButtons[0]!
        const checkedSwitchControl = onButtons[1]!
        const activeOnOption = onButtons[2]!

        activeOnOption.click()
        assert.deepEqual(calls, [true, true, true], 'Clicking already active on option is idempotent')

        inactiveOffOption.click()
        assert.deepEqual(calls, [true, true, true, false])

        assert.equal(dispatchKeyDown(checkedSwitchControl, 'ArrowLeft'), true)
        assert.deepEqual(calls, [true, true, true, false, false])

        renderToggle(false, true)
        const disabledButtons = root.querySelectorAll('button')
        assert.equal(disabledButtons[1]!.disabled, true)
        disabledButtons[1]!.click()
        disabledButtons[2]!.click()
        dispatchKeyDown(disabledButtons[1]!, 'ArrowRight')
        assert.deepEqual(calls, [true, true, true, false, false], 'Disabled switch ignores interactions')
    })
})

test('resolvePublicFilterFromSearch and buildPublicFilterSearch resolve defaults and preserve unrelated query params', () => {
    assert.equal(resolvePublicFilterFromSearch(''), 'true')
    assert.equal(resolvePublicFilterFromSearch(undefined), 'true')
    assert.equal(resolvePublicFilterFromSearch('?public=true'), 'true')
    assert.equal(resolvePublicFilterFromSearch('?public=false'), 'false')
    assert.equal(resolvePublicFilterFromSearch('?useEmulators=0&public=false'), 'false')
    assert.equal(resolvePublicFilterFromSearch('?public=unexpected'), 'true')

    assert.equal(buildPublicFilterSearch('', true), '?public=false')
    assert.equal(buildPublicFilterSearch('?public=false', false), '?public=true')
    assert.equal(buildPublicFilterSearch('?useEmulators=0', true), '?useEmulators=0&public=false')
    assert.equal(buildPublicFilterSearch('?useEmulators=0&public=false', false), '?useEmulators=0&public=true')
})

test('ProductView replaces legacy Public/Private NavLink buttons with ToggleSwitch in SSR', () => {
    const renderProductPage = (location: string, withUser: boolean): string => {
        const page = React.createElement(ProductView)
        const wrapped = withUser
            ? React.createElement(UserContext.Provider, {
                value: {
                    contextUser: makeUser(),
                    setContextUser: () => {}
                }
            }, page)
            : page
        return ReactDOMServer.renderToStaticMarkup(
            React.createElement(StaticRouter, { location }, wrapped)
        )
    }

    const publicAnonHtml = renderProductPage('/products?public=true', false)
    assert.ok(publicAnonHtml.includes('<div class="app-toolbar" role="toolbar" aria-label="Products toolbar">'))
    assert.ok(publicAnonHtml.includes('class="app-toolbar-btn success"'))
    assert.ok(publicAnonHtml.includes('<strong>New</strong> product'))
    assert.equal(publicAnonHtml.includes('product-header-actions'), false)
    assert.ok(publicAnonHtml.includes('role="switch"'))
    assert.ok(publicAnonHtml.includes('aria-checked="false"'))
    assert.ok(publicAnonHtml.includes('aria-label="Product visibility filter"'))
    assert.ok(publicAnonHtml.includes('Public products'))
    assert.ok(publicAnonHtml.includes('Private products'))
    assert.ok(publicAnonHtml.includes('app-toggle-switch-option-off is-active" aria-pressed="true"'))
    assert.ok(publicAnonHtml.includes('/auth/email'))
    assert.equal(publicAnonHtml.includes('href="/products?public=true"'), false)
    assert.equal(publicAnonHtml.includes('href="/products?public=false"'), false)
    assert.equal(publicAnonHtml.includes('product-intro'), false)
    assert.equal(publicAnonHtml.includes('Easy brick-based'), false)
    assert.equal(publicAnonHtml.includes('class="footer"'), false)
    assert.equal(publicAnonHtml.includes('© 2023–2026 FHOOE'), false)
    assert.equal(publicAnonHtml.includes('caddrive.org'), false)
    assert.equal(/\b(About|Terms|Privacy|Imprint)\b/.test(publicAnonHtml), false)
    assert.equal(publicAnonHtml.includes('</div></div><main class="view loading">'), true)
    assert.equal(publicAnonHtml.endsWith('</main></div></main>'), true)

    const privateAuthedHtml = renderProductPage('/products?public=false&useEmulators=0', true)
    assert.ok(privateAuthedHtml.includes('aria-checked="true"'))
    assert.ok(privateAuthedHtml.includes('app-toggle-switch-option-on is-active" aria-pressed="true"'))
    assert.ok(privateAuthedHtml.includes('/products/new/settings?public=false'))
    assert.equal(privateAuthedHtml.includes('href="/products?public=true"'), false)
    assert.equal(privateAuthedHtml.includes('href="/products?public=false"'), false)
    assert.equal(privateAuthedHtml.includes('product-intro'), false)
    assert.equal(privateAuthedHtml.includes('Easy brick-based'), false)
    assert.equal(privateAuthedHtml.includes('class="footer"'), false)
    assert.equal(privateAuthedHtml.includes('© 2023–2026 FHOOE'), false)
    assert.equal(privateAuthedHtml.includes('caddrive.org'), false)

    const productTsx = resolveFrontendSrcFile('scripts', 'components', 'views', 'Product.tsx')
    const productCss = resolveFrontendSrcFile('styles', 'views', 'Product.css')
    assert.equal(productTsx.includes('product-intro'), false)
    assert.equal(productTsx.includes('Easy brick-based'), false)
    assert.equal(productTsx.includes('LegalFooter'), false)
    assert.equal(productCss.includes('product-intro'), false)
})

test('ToggleSwitch styles and root CSS import obey CADdrive architecture and React 17 constraints', () => {
    const rootCss = resolveFrontendSrcFile('styles', 'root.css')
    const toggleCss = resolveFrontendSrcFile('styles', 'components', 'toggle-switch.css')
    const toggleTsx = resolveFrontendSrcFile('scripts', 'components', 'controls', 'ToggleSwitch.tsx')

    assert.ok(rootCss.includes('@import url(./components/toggle-switch.css);'))
    assert.ok(toggleCss.includes('.app-toggle-switch'))
    assert.ok(toggleCss.includes('var(--radius-pill)'))
    assert.ok(toggleCss.includes('var(--space-sm)'))
    assert.equal(toggleTsx.includes('useId'), false)
})
