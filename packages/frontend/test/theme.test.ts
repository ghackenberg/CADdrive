import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as path from 'node:path'
import test from 'node:test'

import * as React from 'react'
import * as ReactDOM from 'react-dom'
import * as ReactDOMServer from 'react-dom/server'
import { StaticRouter } from 'react-router-dom'

import {
    AmbientLight,
    BoxGeometry,
    BoxHelper,
    BufferGeometry,
    DirectionalLight,
    EdgesGeometry,
    Float32BufferAttribute,
    Group,
    LineBasicMaterial,
    LineDashedMaterial,
    LineSegments,
    Mesh,
    MeshBasicMaterial,
    MeshStandardMaterial,
    PerspectiveCamera,
    Vector3
} from 'three'

import { UserRead, VersionRead } from 'productboard-common'

import { UserSettingsModalContent } from '../src/scripts/components/dialogs/UserSettingsModal'
import { AppHeaderContent } from '../src/scripts/components/layout/AppHeaderContent'
import { ProfileMenu } from '../src/scripts/components/layout/ProfileMenu'
import { ThemeMenu, ThemeMenuItems } from '../src/scripts/components/layout/ThemeMenu'
import { ModelView3D } from '../src/scripts/components/widgets/ModelView3D'
import {
    applyDocumentTheme,
    formatThemeLabel,
    getInitialResolvedTheme,
    getNextThemePreference,
    getResolvedThemeLabel,
    getThemeMetaColor,
    isThemePreference,
    normalizeThemePreference,
    persistThemePreference,
    readStoredThemePreference,
    resolveTheme,
    THEME_META_COLORS,
    THEME_PREFERENCE_ORDER,
    THEME_STORAGE_KEY,
    ThemeProvider,
    useOptionalTheme,
    useTheme
} from '../src/scripts/contexts/Theme'
import { buildBreadcrumbs } from '../src/scripts/functions/breadcrumbs'
import { getEditorBoxColor, syncEditorSceneTheme } from '../src/scripts/functions/editor'
import { getFemSupportHintPalette, syncFemOverlayTheme } from '../src/scripts/functions/femOverlay'
import {
    DYNAMIC_GRID_BBOX_OUTLINE_NAME,
    DYNAMIC_GRID_CONTOUR_OUTLINE_NAME,
    DYNAMIC_GRID_LINES_NAME,
    getDynamicGridOpacities,
    getDynamicGridPalette
} from '../src/scripts/functions/modelGrid'
import { getVariantLabelPillStyle, initializeScene, syncSceneLightingTheme } from '../src/scripts/functions/render'
import {
    getVariantCollageOverlayColor,
    makeVariantPreviewCacheKey,
    updateVariantCollageOverlayColor,
    VARIANT_COLLAGE_BOX_COMPARE_COLOR,
    VARIANT_COLLAGE_BOX_DARK_COMPARE_COLOR,
    VARIANT_COLLAGE_BOX_DARK_PRIMARY_COLOR,
    VARIANT_COLLAGE_BOX_PRIMARY_COLOR
} from '../src/scripts/functions/variantCollage'
import {
    buildThemedMeshGroup,
    getMeshLoaderPalette,
    getStepEdgeColor,
    STEP_EDGE_ROLE,
    syncLoaderTheme
} from '../src/scripts/loaders/loaderTheme'

function makeUser(): UserRead {
    return {
        userId: 'user-1',
        created: 1000,
        updated: 1000,
        deleted: 0,
        email: 'alice@example.com',
        name: 'Alice Builder',
        pictureId: '',
        emailNotification: true,
        consent: true,
        admin: false
    }
}

function readFrontendSrc(...segments: string[]): string {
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

test('theme preference helpers normalize, validate, store, and resolve light/dark/system cleanly', () => {
    assert.equal(isThemePreference('light'), true)
    assert.equal(isThemePreference('dark'), true)
    assert.equal(isThemePreference('system'), true)
    assert.equal(isThemePreference('sepia'), false)
    assert.equal(isThemePreference(null), false)

    assert.equal(normalizeThemePreference('dark'), 'dark')
    assert.equal(normalizeThemePreference('invalid'), 'system')
    assert.equal(normalizeThemePreference('invalid', 'light'), 'light')

    assert.equal(getThemeMetaColor('light'), THEME_META_COLORS.light)
    assert.equal(getThemeMetaColor('dark'), THEME_META_COLORS.dark)

    assert.deepEqual(THEME_PREFERENCE_ORDER, ['system', 'light', 'dark'])
    assert.equal(getNextThemePreference('system'), 'light')
    assert.equal(getNextThemePreference('light'), 'dark')
    assert.equal(getNextThemePreference('dark'), 'system')
    assert.equal(getResolvedThemeLabel('light'), 'Light')
    assert.equal(getResolvedThemeLabel('dark'), 'Dark')
    assert.equal(formatThemeLabel('system', 'light'), 'System (Light)')
    assert.equal(formatThemeLabel('system', 'dark'), 'System (Dark)')
    assert.equal(formatThemeLabel('light', 'dark'), 'Light')
    assert.equal(formatThemeLabel('dark', 'light'), 'Dark')

    assert.equal(resolveTheme('light', true), 'light')
    assert.equal(resolveTheme('dark', false), 'dark')
    assert.equal(resolveTheme('system', true), 'dark')
    assert.equal(resolveTheme('system', false), 'light')

    const map = new Map<string, string>()
    const mockStorage = {
        getItem: (key: string) => map.get(key) ?? null,
        setItem: (key: string, value: string) => {
            map.set(key, value)
        }
    }
    assert.equal(readStoredThemePreference(mockStorage), 'system')
    persistThemePreference('dark', mockStorage)
    assert.equal(map.get(THEME_STORAGE_KEY), 'dark')
    assert.equal(readStoredThemePreference(mockStorage), 'dark')
    map.set(THEME_STORAGE_KEY, 'unknown')
    assert.equal(readStoredThemePreference(mockStorage), 'system')

    const throwingStorage = {
        getItem: () => {
            throw new Error('blocked')
        },
        setItem: () => {
            throw new Error('quota')
        }
    }
    assert.equal(readStoredThemePreference(throwingStorage), 'system')
    assert.doesNotThrow(() => persistThemePreference('light', throwingStorage))
    assert.equal(readStoredThemePreference(null), 'system')
})

test('applyDocumentTheme updates data-theme, colorScheme, and theme-color meta tag', () => {
    const attrs: Record<string, string> = {}
    const metaAttrs: Record<string, string> = {}
    const rootEl = {
        getAttribute: (name: string) => attrs[name] ?? null,
        setAttribute: (name: string, value: string) => {
            attrs[name] = value
        },
        style: { colorScheme: '' }
    }
    const metaEl = {
        setAttribute: (name: string, value: string) => {
            metaAttrs[name] = value
        }
    }
    const mockDoc = {
        documentElement: rootEl,
        querySelector: (selector: string) => (selector === 'meta[name="theme-color"]' ? metaEl : null)
    } as unknown as Document

    applyDocumentTheme('dark', mockDoc)
    assert.equal(attrs['data-theme'], 'dark')
    assert.equal(rootEl.style.colorScheme, 'dark')
    assert.equal(metaAttrs['content'], THEME_META_COLORS.dark)

    applyDocumentTheme('light', mockDoc)
    assert.equal(attrs['data-theme'], 'light')
    assert.equal(rootEl.style.colorScheme, 'light')
    assert.equal(metaAttrs['content'], THEME_META_COLORS.light)

    assert.doesNotThrow(() => applyDocumentTheme('dark', null))
    assert.equal(getInitialResolvedTheme(), 'light')
})

test('ThemeProvider exposes preference and resolvedTheme to consumers', () => {
    const Probe: React.FC = () => {
        const optional = useOptionalTheme()
        const ctx = useTheme()
        return React.createElement(
            'div',
            {
                'data-has-opt': String(Boolean(optional)),
                'data-theme-pref': ctx.theme,
                'data-resolved': ctx.resolvedTheme
            }
        )
    }

    const fallbackHtml = ReactDOMServer.renderToStaticMarkup(React.createElement(Probe))
    assert.ok(fallbackHtml.includes('data-has-opt="false"'))
    assert.ok(fallbackHtml.includes('data-theme-pref="system"'))
    assert.ok(fallbackHtml.includes('data-resolved="light"'))

    const darkHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ThemeProvider, { defaultTheme: 'dark' }, React.createElement(Probe))
    )
    assert.ok(darkHtml.includes('data-has-opt="true"'))
    assert.ok(darkHtml.includes('data-theme-pref="dark"'))
    assert.ok(darkHtml.includes('data-resolved="dark"'))
})

test('UserSettingsModalContent renders System/Light/Dark radiogroup with active selection and system hint', () => {
    const user = makeUser()

    const darkHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(
            ThemeProvider,
            { defaultTheme: 'dark' },
            React.createElement(UserSettingsModalContent, {
                open: true,
                portal: false,
                userId: user.userId,
                user,
                contextUser: user,
                onClose: () => {},
                onSaved: () => {},
                onSignedOut: () => {}
            })
        )
    )
    assert.ok(darkHtml.includes('Appearance'))
    assert.ok(darkHtml.includes('role="radiogroup"'))
    assert.ok(darkHtml.includes('aria-label="Theme preference"'))
    assert.match(darkHtml, /role="radio"[^>]*aria-checked="true"[^>]*class="editor-bump-option selected"[^>]*>[\s\S]*?>Dark</)
    assert.equal(darkHtml.includes('Follows system preference'), false)

    const systemHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(
            ThemeProvider,
            { defaultTheme: 'system' },
            React.createElement(UserSettingsModalContent, {
                open: true,
                portal: false,
                userId: user.userId,
                user,
                contextUser: user,
                onClose: () => {},
                onSaved: () => {},
                onSignedOut: () => {}
            })
        )
    )
    assert.match(systemHtml, /role="radio"[^>]*aria-checked="true"[^>]*class="editor-bump-option selected"[^>]*>[\s\S]*?>System</)
    assert.ok(systemHtml.includes('Follows system preference (currently Light).'))
})

test('AppHeaderContent ThemeMenu and ProfileMenu render 3-option appearance controls across auth and signed-in/out states', () => {
    const user = makeUser()

    const lightHeaderHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(
            StaticRouter,
            { location: '/products' },
            React.createElement(
                ThemeProvider,
                { defaultTheme: 'light' },
                React.createElement(AppHeaderContent, {
                    pathname: '/products',
                    crumbs: buildBreadcrumbs('/products'),
                    user
                })
            )
        )
    )
    assert.ok(lightHeaderHtml.includes('app-header-theme-btn'))
    assert.ok(lightHeaderHtml.includes('aria-haspopup="menu"'))
    assert.ok(lightHeaderHtml.includes('aria-expanded="false"'))
    assert.ok(lightHeaderHtml.includes('aria-label="Theme: Light"'))

    const darkHeaderHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(
            StaticRouter,
            { location: '/products' },
            React.createElement(
                ThemeProvider,
                { defaultTheme: 'dark' },
                React.createElement(AppHeaderContent, {
                    pathname: '/products',
                    crumbs: buildBreadcrumbs('/products'),
                    user
                })
            )
        )
    )
    assert.ok(darkHeaderHtml.includes('app-header-theme-btn'))
    assert.ok(darkHeaderHtml.includes('aria-label="Theme: Dark"'))

    const systemHeaderHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(
            StaticRouter,
            { location: '/products' },
            React.createElement(
                ThemeProvider,
                { defaultTheme: 'system' },
                React.createElement(AppHeaderContent, {
                    pathname: '/products',
                    crumbs: buildBreadcrumbs('/products'),
                    user
                })
            )
        )
    )
    assert.ok(systemHeaderHtml.includes('app-header-theme-btn'))
    assert.ok(systemHeaderHtml.includes('aria-label="Theme: System (Light)"'))

    const signedOutProductsHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(
            StaticRouter,
            { location: '/products' },
            React.createElement(
                ThemeProvider,
                { defaultTheme: 'dark' },
                React.createElement(AppHeaderContent, {
                    pathname: '/products',
                    crumbs: buildBreadcrumbs('/products'),
                    user: null
                })
            )
        )
    )
    assert.ok(signedOutProductsHtml.includes('app-header-theme-btn'))
    assert.ok(signedOutProductsHtml.includes('Sign in'))

    const authHeaderHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(
            StaticRouter,
            { location: '/auth/email' },
            React.createElement(
                ThemeProvider,
                { defaultTheme: 'dark' },
                React.createElement(AppHeaderContent, {
                    pathname: '/auth/email',
                    crumbs: buildBreadcrumbs('/auth/email'),
                    user: null
                })
            )
        )
    )
    assert.equal(authHeaderHtml.includes('app-header-theme-btn'), false)

    const itemsHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(ThemeMenuItems, {
            themePreference: 'system',
            resolvedTheme: 'dark',
            onSelect: () => {}
        })
    )
    assert.equal((itemsHtml.match(/role="menuitemradio"/g) || []).length, 3)
    assert.ok(itemsHtml.includes('aria-checked="true"'))
    assert.ok(itemsHtml.includes('>System<'))
    assert.ok(itemsHtml.includes('>(Dark)<'))
    assert.ok(itemsHtml.includes('>Light<'))
    assert.ok(itemsHtml.includes('>Dark<'))

    const profileMenuSrc = readFrontendSrc('scripts', 'components', 'layout', 'ProfileMenu.tsx')
    assert.ok(profileMenuSrc.includes('Appearance'))
    assert.ok(profileMenuSrc.includes('<ThemeMenuItems'))
    assert.ok(profileMenuSrc.includes('themeContext?.setTheme(next)'))
})

interface MockThemeEvent {
    type: string
    target?: unknown
    currentTarget?: unknown
    bubbles?: boolean
    cancelable?: boolean
    key?: string
    matches?: boolean
    preventDefault?: () => void
    stopPropagation?: () => void
}

type MockThemeListener = (event: MockThemeEvent) => void

class MockDomNode {
    nodeType: number
    ownerDocument: MockThemeDocument
    parentNode: MockDomNode | null = null
    childNodes: MockDomNode[] = []
    nodeValue: string | null = null
    listeners = new Map<string, Set<MockThemeListener>>()

    constructor(nodeType: number, ownerDocument: MockThemeDocument) {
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

    addEventListener(type: string, listener: MockThemeListener): void {
        let set = this.listeners.get(type)
        if (!set) {
            set = new Set()
            this.listeners.set(type, set)
        }
        set.add(listener)
    }

    removeEventListener(type: string, listener: MockThemeListener): void {
        this.listeners.get(type)?.delete(listener)
    }

    dispatchEvent(event: MockThemeEvent): boolean {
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
    namespaceURI: string
    attributes = new Map<string, string>()
    style: Record<string, string | number | undefined> = {}
    private _disabled = false

    constructor(tagName: string, ownerDocument: MockThemeDocument, namespaceURI = 'http://www.w3.org/1999/xhtml') {
        super(1, ownerDocument)
        this.tagName = tagName.toUpperCase()
        this.nodeName = this.tagName
        this.namespaceURI = namespaceURI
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

    matchesSelector(selector: string): boolean {
        if (selector.startsWith('.')) {
            const cls = selector.slice(1)
            return this.className.split(/\s+/).includes(cls)
        }
        const attrMatch = selector.match(/^\[([a-z0-9-]+)="([^"]*)"\]$/i)
        if (attrMatch) {
            return this.getAttribute(attrMatch[1]) === attrMatch[2]
        }
        return this.tagName === selector.toUpperCase()
    }

    querySelectorAll(selector: string): MockDomElement[] {
        const out: MockDomElement[] = []
        const walk = (el: MockDomElement) => {
            for (const child of el.children) {
                if (child.matchesSelector(selector)) {
                    out.push(child)
                }
                walk(child)
            }
        }
        walk(this)
        return out
    }

    querySelector(selector: string): MockDomElement | null {
        return this.querySelectorAll(selector)[0] ?? null
    }

    focus(): void {
        this.ownerDocument.activeElement = this
    }

    blur(): void {
        if (this.ownerDocument.activeElement === this) {
            this.ownerDocument.activeElement = this.ownerDocument.body
        }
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

class MockThemeDocument {
    nodeType = 9
    documentElement: MockDomElement
    head: MockDomElement
    body: MockDomElement
    metaThemeColor: MockDomElement
    activeElement: MockDomElement | null = null
    listeners = new Map<string, Set<MockThemeListener>>()

    constructor() {
        this.documentElement = new MockDomElement('html', this)
        this.head = new MockDomElement('head', this)
        this.body = new MockDomElement('body', this)
        this.metaThemeColor = new MockDomElement('meta', this)
        this.metaThemeColor.setAttribute('name', 'theme-color')
        this.metaThemeColor.setAttribute('content', THEME_META_COLORS.light)
        this.head.appendChild(this.metaThemeColor)
        this.documentElement.appendChild(this.head)
        this.documentElement.appendChild(this.body)
        this.activeElement = this.body
    }

    createElement(tag: string): MockDomElement {
        return new MockDomElement(tag, this)
    }

    createElementNS(namespaceURI: string, tag: string): MockDomElement {
        return new MockDomElement(tag, this, namespaceURI)
    }

    createTextNode(text: string): MockDomNode {
        const node = new MockDomNode(3, this)
        node.nodeValue = text
        return node
    }

    querySelector(selector: string): MockDomElement | null {
        if (selector === 'meta[name="theme-color"]') {
            return this.metaThemeColor
        }
        return this.documentElement.querySelector(selector)
    }

    addEventListener(type: string, listener: MockThemeListener): void {
        let set = this.listeners.get(type)
        if (!set) {
            set = new Set()
            this.listeners.set(type, set)
        }
        set.add(listener)
    }

    removeEventListener(type: string, listener: MockThemeListener): void {
        this.listeners.get(type)?.delete(listener)
    }

    dispatchEvent(event: MockThemeEvent): boolean {
        const listeners = this.listeners.get(event.type)
        if (listeners) {
            for (const fn of Array.from(listeners)) {
                fn(event)
            }
        }
        return true
    }
}

interface MockMediaQueryState {
    media: string
    matches: boolean
    listeners: Set<(event: MediaQueryListEvent) => void>
    addEventListener: (type: string, fn: (event: MediaQueryListEvent) => void) => void
    removeEventListener: (type: string, fn: (event: MediaQueryListEvent) => void) => void
    addListener: (fn: (event: MediaQueryListEvent) => void) => void
    removeListener: (fn: (event: MediaQueryListEvent) => void) => void
}

async function flushReactEffects(): Promise<void> {
    await new Promise(resolve => setTimeout(resolve, 25))
}

async function withMockThemeDom(
    options: { initialPrefersDark?: boolean; initialStoredTheme?: string } | undefined,
    run: (env: {
        doc: MockThemeDocument
        root: MockDomElement
        storageMap: Map<string, string>
        setMediaMatches: (query: string, matches: boolean) => void
        getListenerCount: (query: string) => number
    }) => Promise<void> | void
): Promise<void> {
    const g = globalThis as unknown as {
        document?: unknown
        window?: unknown
        Node?: unknown
        localStorage?: unknown
    }
    const prevDocument = g.document
    const prevWindow = g.window
    const prevNode = g.Node
    const prevLocalStorage = g.localStorage

    const doc = new MockThemeDocument()
    const root = doc.createElement('div')
    doc.body.appendChild(root)

    const storageMap = new Map<string, string>()
    if (options?.initialStoredTheme !== undefined) {
        storageMap.set(THEME_STORAGE_KEY, options.initialStoredTheme)
    }
    const mockStorage = {
        getItem: (key: string) => storageMap.get(key) ?? null,
        setItem: (key: string, value: string) => {
            storageMap.set(key, String(value))
        },
        removeItem: (key: string) => {
            storageMap.delete(key)
        },
        clear: () => {
            storageMap.clear()
        }
    }

    const mediaLists = new Map<string, MockMediaQueryState>()
    const getOrCreateMediaList = (query: string): MockMediaQueryState => {
        let entry = mediaLists.get(query)
        if (!entry) {
            const initialMatches = query.includes('prefers-color-scheme: dark')
                ? Boolean(options?.initialPrefersDark)
                : false
            const listeners = new Set<(event: MediaQueryListEvent) => void>()
            entry = {
                media: query,
                matches: initialMatches,
                listeners,
                addEventListener: (type, fn) => {
                    if (type === 'change') {
                        listeners.add(fn)
                    }
                },
                removeEventListener: (type, fn) => {
                    if (type === 'change') {
                        listeners.delete(fn)
                    }
                },
                addListener: fn => {
                    listeners.add(fn)
                },
                removeListener: fn => {
                    listeners.delete(fn)
                }
            }
            mediaLists.set(query, entry)
        }
        return entry
    }

    const windowListeners = new Map<string, Set<MockThemeListener>>()
    g.document = doc
    g.Node = MockDomNode
    g.localStorage = mockStorage
    g.window = {
        document: doc,
        localStorage: mockStorage,
        innerWidth: 1024,
        innerHeight: 768,
        devicePixelRatio: 1,
        HTMLIFrameElement: class MockHTMLIFrameElement {},
        matchMedia: (query: string) => getOrCreateMediaList(query),
        addEventListener: (type: string, fn: MockThemeListener) => {
            let set = windowListeners.get(type)
            if (!set) {
                set = new Set()
                windowListeners.set(type, set)
            }
            set.add(fn)
        },
        removeEventListener: (type: string, fn: MockThemeListener) => {
            windowListeners.get(type)?.delete(fn)
        },
        requestAnimationFrame: () => 1,
        cancelAnimationFrame: () => {}
    }

    const setMediaMatches = (query: string, matches: boolean) => {
        const entry = getOrCreateMediaList(query)
        entry.matches = matches
        const event = { matches, media: query } as MediaQueryListEvent
        for (const fn of Array.from(entry.listeners)) {
            fn(event)
        }
    }

    const getListenerCount = (query: string) => getOrCreateMediaList(query).listeners.size

    try {
        await run({ doc, root, storageMap, setMediaMatches, getListenerCount })
    } finally {
        ReactDOM.unmountComponentAtNode(root as unknown as Element)
        await flushReactEffects()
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
        if (prevLocalStorage === undefined) {
            delete g.localStorage
        } else {
            g.localStorage = prevLocalStorage
        }
    }
}

test('ThemeProvider defaults to system, tracks matchMedia live updates, ignores OS updates for explicit preferences, and cycles toggleTheme', async () => {
    await withMockThemeDom({ initialPrefersDark: true }, async ({ doc, root, storageMap, setMediaMatches, getListenerCount }) => {
        let latestCtx: ReturnType<typeof useTheme> | undefined
        const Probe: React.FC = () => {
            const ctx = useTheme()
            latestCtx = ctx
            return React.createElement('div', {
                'data-pref': ctx.theme,
                'data-resolved': ctx.resolvedTheme
            })
        }

        ReactDOM.render(
            React.createElement(ThemeProvider, null, React.createElement(Probe)),
            root as unknown as Element
        )
        await flushReactEffects()

        assert.equal(latestCtx?.theme, 'system')
        assert.equal(latestCtx?.resolvedTheme, 'dark')
        assert.equal(doc.documentElement.getAttribute('data-theme'), 'dark')
        assert.equal(doc.documentElement.style['colorScheme'], 'dark')
        assert.equal(doc.metaThemeColor.getAttribute('content'), THEME_META_COLORS.dark)
        assert.equal(getListenerCount('(prefers-color-scheme: dark)'), 1)

        // Live OS change to light while preference is system
        setMediaMatches('(prefers-color-scheme: dark)', false)
        await flushReactEffects()
        assert.equal(latestCtx?.theme, 'system')
        assert.equal(latestCtx?.resolvedTheme, 'light')
        assert.equal(doc.documentElement.getAttribute('data-theme'), 'light')
        assert.equal(doc.documentElement.style['colorScheme'], 'light')
        assert.equal(doc.metaThemeColor.getAttribute('content'), THEME_META_COLORS.light)

        // Live OS change back to dark while preference is system
        setMediaMatches('(prefers-color-scheme: dark)', true)
        await flushReactEffects()
        assert.equal(latestCtx?.resolvedTheme, 'dark')
        assert.equal(doc.documentElement.getAttribute('data-theme'), 'dark')

        // Explicit light preference ignores OS changes
        latestCtx?.setTheme('light')
        await flushReactEffects()
        assert.equal(storageMap.get(THEME_STORAGE_KEY), 'light')
        assert.equal(latestCtx?.theme, 'light')
        assert.equal(latestCtx?.resolvedTheme, 'light')
        assert.equal(doc.documentElement.getAttribute('data-theme'), 'light')

        setMediaMatches('(prefers-color-scheme: dark)', false)
        await flushReactEffects()
        setMediaMatches('(prefers-color-scheme: dark)', true)
        await flushReactEffects()
        assert.equal(latestCtx?.theme, 'light')
        assert.equal(latestCtx?.resolvedTheme, 'light')
        assert.equal(doc.documentElement.getAttribute('data-theme'), 'light')

        // toggleTheme cycles light -> dark -> system -> light
        latestCtx?.toggleTheme()
        await flushReactEffects()
        assert.equal(latestCtx?.theme, 'dark')
        assert.equal(latestCtx?.resolvedTheme, 'dark')
        assert.equal(storageMap.get(THEME_STORAGE_KEY), 'dark')
        assert.equal(doc.documentElement.getAttribute('data-theme'), 'dark')

        setMediaMatches('(prefers-color-scheme: dark)', false)
        await flushReactEffects()
        assert.equal(latestCtx?.resolvedTheme, 'dark')

        latestCtx?.toggleTheme()
        await flushReactEffects()
        assert.equal(latestCtx?.theme, 'system')
        assert.equal(latestCtx?.resolvedTheme, 'light')
        assert.equal(storageMap.get(THEME_STORAGE_KEY), 'system')
        assert.equal(doc.documentElement.getAttribute('data-theme'), 'light')

        latestCtx?.toggleTheme()
        await flushReactEffects()
        assert.equal(latestCtx?.theme, 'light')
    })
})

test('ThemeMenu and ProfileMenu 3-option menus update theme preference and reflect live system resolution', async () => {
    const user = makeUser()
    await withMockThemeDom({ initialPrefersDark: false }, async ({ doc, root, storageMap, setMediaMatches }) => {
        ReactDOM.render(
            React.createElement(
                StaticRouter,
                { location: '/products' },
                React.createElement(
                    ThemeProvider,
                    null,
                    React.createElement(
                        'div',
                        null,
                        React.createElement(ThemeMenu),
                        React.createElement(ProfileMenu, { user })
                    )
                )
            ),
            root as unknown as Element
        )
        await flushReactEffects()

        const themeTrigger = root.querySelector('.app-header-theme-btn')
        assert.ok(themeTrigger)
        assert.equal(themeTrigger.getAttribute('aria-label'), 'Theme: System (Light)')
        assert.equal(themeTrigger.getAttribute('aria-expanded'), 'false')

        // Open ThemeMenu popover
        themeTrigger.click()
        await flushReactEffects()
        assert.equal(themeTrigger.getAttribute('aria-expanded'), 'true')

        const themePopover = root.querySelector('.app-theme-popover')
        assert.ok(themePopover)
        const themeRadios = themePopover.querySelectorAll('[role="menuitemradio"]')
        assert.equal(themeRadios.length, 3)
        assert.equal(themeRadios[0].getAttribute('aria-checked'), 'true')
        assert.ok(themeRadios[0].textContent.includes('System'))
        assert.ok(themeRadios[0].textContent.includes('(Light)'))
        assert.equal(themeRadios[1].textContent, 'Light')
        assert.equal(themeRadios[2].textContent, 'Dark')

        // Select Dark via ThemeMenu
        themeRadios[2].click()
        await flushReactEffects()
        assert.equal(storageMap.get(THEME_STORAGE_KEY), 'dark')
        assert.equal(doc.documentElement.getAttribute('data-theme'), 'dark')
        assert.equal(root.querySelector('.app-theme-popover'), null)
        assert.equal(themeTrigger.getAttribute('aria-label'), 'Theme: Dark')

        // Re-open ThemeMenu and close with Escape
        themeTrigger.click()
        await flushReactEffects()
        assert.ok(root.querySelector('.app-theme-popover'))
        doc.dispatchEvent({
            type: 'keydown',
            key: 'Escape',
            preventDefault: () => {}
        })
        await flushReactEffects()
        assert.equal(root.querySelector('.app-theme-popover'), null)

        // Re-open ThemeMenu and close via outside pointerdown
        themeTrigger.click()
        await flushReactEffects()
        assert.ok(root.querySelector('.app-theme-popover'))
        doc.dispatchEvent({
            type: 'pointerdown',
            target: doc.body
        })
        await flushReactEffects()
        assert.equal(root.querySelector('.app-theme-popover'), null)

        // Open ProfileMenu and verify 3-option Appearance section + selection back to System
        const profileTrigger = root.querySelector('.app-header-profile-btn')
        assert.ok(profileTrigger)
        profileTrigger.click()
        await flushReactEffects()

        const profilePopover = root.querySelector('.app-profile-popover')
        assert.ok(profilePopover)
        assert.ok(profilePopover.textContent.includes('Appearance'))
        const profileRadios = profilePopover.querySelectorAll('[role="menuitemradio"]')
        assert.equal(profileRadios.length, 3)
        assert.equal(profileRadios[2].getAttribute('aria-checked'), 'true')

        // Switch back to System via ProfileMenu, then toggle OS dark mode live
        profileRadios[0].click()
        await flushReactEffects()
        assert.equal(storageMap.get(THEME_STORAGE_KEY), 'system')
        assert.equal(doc.documentElement.getAttribute('data-theme'), 'light')
        assert.equal(themeTrigger.getAttribute('aria-label'), 'Theme: System (Light)')

        setMediaMatches('(prefers-color-scheme: dark)', true)
        await flushReactEffects()
        assert.equal(doc.documentElement.getAttribute('data-theme'), 'dark')
        assert.equal(themeTrigger.getAttribute('aria-label'), 'Theme: System (Dark)')
        assert.ok(profileRadios[0].textContent.includes('(Dark)'))
        assert.equal(profileRadios[0].getAttribute('aria-checked'), 'true')
    })
})

test('3D theme helpers, preview cache keys, and ModelView3D sync lighting, overlays, and materials across light/dark', async () => {
    // 1. Variant label pill style & theme-scoped preview cache key
    const lightPill = getVariantLabelPillStyle('light')
    const darkPill = getVariantLabelPillStyle('dark')
    assert.notEqual(lightPill.fill, darkPill.fill)
    assert.notEqual(lightPill.text, darkPill.text)
    assert.equal(lightPill.text, '#1e3a8a')
    assert.equal(darkPill.text, '#bfdbfe')

    const version = { versionId: 'ver-42', updated: 123456 } as Pick<VersionRead, 'versionId' | 'updated'>
    const lightCacheKey = makeVariantPreviewCacheKey(version, 'light')
    const darkCacheKey = makeVariantPreviewCacheKey(version, 'dark')
    assert.equal(lightCacheKey, 'ver-42:123456:light')
    assert.equal(darkCacheKey, 'ver-42:123456:dark')
    assert.notEqual(lightCacheKey, darkCacheKey)

    // 2. Scene lighting presets
    const scene = initializeScene('light')
    const findLightIntensities = () => {
        let ambient = -1
        let key = -1
        let fill = -1
        scene.traverse(node => {
            if (node instanceof AmbientLight) {
                ambient = node.intensity
            } else if (node instanceof DirectionalLight) {
                if (node.userData?.['themeLightRole'] === 'key') {
                    key = node.intensity
                } else if (node.userData?.['themeLightRole'] === 'fill') {
                    fill = node.intensity
                }
            }
        })
        return { ambient, key, fill }
    }
    assert.deepEqual(findLightIntensities(), { ambient: 0.125, key: 1, fill: 0.25 })
    syncSceneLightingTheme(scene, 'dark')
    assert.deepEqual(findLightIntensities(), { ambient: 0.34, key: 1.05, fill: 0.45 })
    syncSceneLightingTheme(scene, 'light')
    assert.deepEqual(findLightIntensities(), { ambient: 0.125, key: 1, fill: 0.25 })

    // 3. Variant collage overlay color update
    assert.equal(getVariantCollageOverlayColor('primary', 'light'), VARIANT_COLLAGE_BOX_PRIMARY_COLOR)
    assert.equal(getVariantCollageOverlayColor('primary', 'dark'), VARIANT_COLLAGE_BOX_DARK_PRIMARY_COLOR)
    assert.equal(getVariantCollageOverlayColor('compare', 'light'), VARIANT_COLLAGE_BOX_COMPARE_COLOR)
    assert.equal(getVariantCollageOverlayColor('compare', 'dark'), VARIANT_COLLAGE_BOX_DARK_COMPARE_COLOR)

    const primaryOverlayMat = new LineBasicMaterial({ color: VARIANT_COLLAGE_BOX_PRIMARY_COLOR })
    const primaryOverlay = new Group()
    primaryOverlay.userData['sharedOverlayMaterial'] = primaryOverlayMat
    primaryOverlay.add(new LineSegments(new EdgesGeometry(new BoxGeometry(10, 10, 10)), primaryOverlayMat))
    assert.equal(updateVariantCollageOverlayColor(primaryOverlay, VARIANT_COLLAGE_BOX_DARK_PRIMARY_COLOR), true)
    assert.equal(primaryOverlayMat.color.getHex(), VARIANT_COLLAGE_BOX_DARK_PRIMARY_COLOR)

    // 4. FEM overlay support hint sync
    const femRoot = new Group()
    const fillMat = new MeshBasicMaterial({ color: 0x000000, opacity: 0.1, transparent: true })
    const fillMesh = new Mesh(new BoxGeometry(2, 2, 2), fillMat)
    fillMesh.userData['femSupportRole'] = 'fill'
    const dashMat = new LineDashedMaterial({ color: 0x000000 })
    const dashLines = new LineSegments(new EdgesGeometry(new BoxGeometry(2, 2, 2)), dashMat)
    dashLines.userData['femSupportRole'] = 'dash'
    femRoot.add(fillMesh, dashLines)

    syncFemOverlayTheme(femRoot, 'dark')
    assert.equal(fillMat.color.getHex(), getFemSupportHintPalette('dark').fillColor)
    assert.equal(fillMat.opacity, getFemSupportHintPalette('dark').fillOpacity)
    assert.equal(dashMat.color.getHex(), getFemSupportHintPalette('dark').dashColor)

    // 5. Editor selection BoxHelper sync
    const editorRoot = new Group()
    const targetMesh = new Mesh(new BoxGeometry(4, 4, 4), new MeshStandardMaterial())
    const boxHelper = new BoxHelper(targetMesh, getEditorBoxColor('light'))
    boxHelper.name = 'box'
    editorRoot.add(targetMesh, boxHelper)
    syncEditorSceneTheme(editorRoot, 'dark')
    const boxMaterial = Array.isArray(boxHelper.material) ? boxHelper.material[0] : boxHelper.material
    assert.equal((boxMaterial as LineBasicMaterial).color.getHex(), getEditorBoxColor('dark'))

    // 6. Loader mesh & STEP edge sync
    const triGeom = new BufferGeometry()
    triGeom.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 10, 0, 0, 0, 10, 0], 3))
    const loaderGroup = buildThemedMeshGroup(triGeom, 'light')
    const stepEdgeMat = new LineBasicMaterial({ color: getStepEdgeColor('light') })
    const stepEdges = new LineSegments(new EdgesGeometry(new BoxGeometry(2, 2, 2)), stepEdgeMat)
    stepEdges.userData['themeEdgeRole'] = STEP_EDGE_ROLE
    loaderGroup.add(stepEdges)

    syncLoaderTheme(loaderGroup, 'dark')
    assert.equal(stepEdgeMat.color.getHex(), getStepEdgeColor('dark'))
    const darkMeshPalette = getMeshLoaderPalette('dark')
    let seenMeshFaceHex = -1
    let seenMeshEdgeHex = -1
    loaderGroup.traverse(node => {
        if (node instanceof Mesh && node.userData['themeMeshRole'] === 'mesh-face') {
            seenMeshFaceHex = (node.material as { color: { getHex: () => number } }).color.getHex()
        } else if (node instanceof LineSegments && node.userData['themeMeshRole'] === 'mesh-edge') {
            seenMeshEdgeHex = (node.material as LineBasicMaterial).color.getHex()
        }
    })
    assert.equal(seenMeshFaceHex, darkMeshPalette.face)
    assert.equal(seenMeshEdgeHex, darkMeshPalette.edge)

    // 7. ModelView3D applyThemeUpdate & reload() live theme sync
    await withMockThemeDom({ initialPrefersDark: false }, ({ doc }) => {
        doc.documentElement.setAttribute('data-theme', 'light')

        const model = new Group()
        model.add(femRoot, editorRoot, loaderGroup)
        const compareModel = new Group()
        const compareStepMat = new LineBasicMaterial({ color: getStepEdgeColor('light') })
        const compareStepEdges = new LineSegments(new EdgesGeometry(new BoxGeometry(2, 2, 2)), compareStepMat)
        compareStepEdges.userData['themeEdgeRole'] = STEP_EDGE_ROLE
        compareModel.add(compareStepEdges)

        const compareOverlayMat = new LineBasicMaterial({ color: VARIANT_COLLAGE_BOX_COMPARE_COLOR })
        const compareOverlay = new Group()
        compareOverlay.userData['sharedOverlayMaterial'] = compareOverlayMat
        compareOverlay.add(new LineSegments(new EdgesGeometry(new BoxGeometry(8, 8, 8)), compareOverlayMat))

        const view = new ModelView3D({
            model,
            compareModel,
            showBackgroundGrid: true
        }) as unknown as {
            scene: ReturnType<typeof initializeScene>
            camera: PerspectiveCamera
            renderer: Record<string, unknown>
            orbit: { enabled: boolean; target0: Vector3; position0: Vector3; update: () => void }
            div: { current: { offsetWidth: number; offsetHeight: number } }
            currentTheme: 'light' | 'dark'
            modelAnchor: Group
            compareAnchor: Group
            mountedModel: Group
            mountedCompareModel: Group
            modelVariantOverlay: Group
            compareVariantOverlay: Group
            modelGridGroup?: Group
            modelGridSpec?: { projection?: unknown }
            compareGridGroup?: Group
            compareGridSpec?: { projection?: unknown }
            lastCanvasWidth: number
            lastCanvasHeight: number
            lastPixelRatio: number
            lastShowBackgroundGrid?: boolean
            update?: number
            applyThemeUpdate: (next: 'light' | 'dark') => void
            reload: () => boolean
        }

        let renderCount = 0
        view.currentTheme = 'light'
        view.scene = initializeScene('light')
        view.modelAnchor = new Group()
        view.compareAnchor = new Group()
        view.modelAnchor.add(model, primaryOverlay)
        view.compareAnchor.add(compareModel, compareOverlay)
        view.scene.add(view.modelAnchor, view.compareAnchor)
        view.mountedModel = model
        view.mountedCompareModel = compareModel
        view.modelVariantOverlay = primaryOverlay
        view.compareVariantOverlay = compareOverlay
        view.camera = new PerspectiveCamera(45, 800 / 600, 1, 1000)
        view.orbit = {
            enabled: false,
            target0: new Vector3(),
            position0: new Vector3(),
            update: () => {}
        }
        view.div = { current: { offsetWidth: 800, offsetHeight: 600 } }
        view.lastCanvasWidth = 800
        view.lastCanvasHeight = 600
        view.lastPixelRatio = 1
        view.lastShowBackgroundGrid = true
        view.renderer = {
            domElement: { width: 800, height: 600 },
            setPixelRatio: () => {},
            setSize: () => {},
            setScissorTest: () => {},
            setViewport: () => {},
            setScissor: () => {},
            render: () => {
                renderCount += 1
            }
        }

        // First trigger via applyThemeUpdate('dark')
        view.applyThemeUpdate('dark')
        assert.equal(view.currentTheme, 'dark')
        assert.equal(primaryOverlayMat.color.getHex(), VARIANT_COLLAGE_BOX_DARK_PRIMARY_COLOR)
        assert.equal(compareOverlayMat.color.getHex(), VARIANT_COLLAGE_BOX_DARK_COMPARE_COLOR)
        assert.equal(compareStepMat.color.getHex(), getStepEdgeColor('dark'))
        assert.ok(view.modelGridGroup)
        assert.ok(view.compareGridGroup)
        assert.equal(view.modelGridGroup?.userData?.['theme'], 'dark')
        assert.equal(view.compareGridGroup?.userData?.['theme'], 'dark')
        let darkGridLinesOpacity = -1
        let darkGridOutlineHex = -1
        let darkGridOutlineOpacity = -1
        let darkContourOutlineHex = -1
        let darkContourOutlineOpacity = -1
        view.modelGridGroup?.traverse(node => {
            if (node.name === DYNAMIC_GRID_LINES_NAME && node instanceof LineSegments && node.material instanceof LineBasicMaterial) {
                darkGridLinesOpacity = node.material.opacity
            } else if (node.name === DYNAMIC_GRID_BBOX_OUTLINE_NAME && node instanceof LineSegments && node.material instanceof LineBasicMaterial) {
                darkGridOutlineHex = node.material.color.getHex()
                darkGridOutlineOpacity = node.material.opacity
            } else if (node.name === DYNAMIC_GRID_CONTOUR_OUTLINE_NAME && node instanceof LineSegments && node.material instanceof LineBasicMaterial) {
                darkContourOutlineHex = node.material.color.getHex()
                darkContourOutlineOpacity = node.material.opacity
            }
        })
        assert.equal(darkGridLinesOpacity, getDynamicGridOpacities('dark').gridLine)
        assert.equal(darkGridOutlineHex, getDynamicGridPalette('dark').bboxOutline)
        assert.equal(darkGridOutlineOpacity, getDynamicGridOpacities('dark').bboxOutline)
        assert.equal(darkContourOutlineHex, getDynamicGridPalette('dark').contourOutline)
        assert.equal(darkContourOutlineOpacity, getDynamicGridOpacities('dark').contourOutline)
        assert.ok(renderCount >= 1)

        const darkSpecRef = view.modelGridSpec
        const darkCompareSpecRef = view.compareGridSpec
        const darkProjectionRef = view.modelGridSpec?.projection
        const darkSummary = view.modelGridGroup?.userData?.['gridSpecSummary'] as Record<string, unknown>
        assert.ok(darkSpecRef)
        assert.ok(darkSummary && typeof darkSummary['projectionPixelSize'] === 'number')

        // Then switch DOM theme back to light and call reload() with unchanged model/compareModel props
        const rendersBeforeReload = renderCount
        doc.documentElement.setAttribute('data-theme', 'light')
        const didReloadPaint = view.reload()
        assert.equal(didReloadPaint, true)
        assert.equal(view.currentTheme, 'light')
        assert.equal(view.modelGridGroup?.userData?.['theme'], 'light')
        assert.equal(view.compareGridGroup?.userData?.['theme'], 'light')
        assert.equal(view.modelGridSpec, darkSpecRef)
        assert.equal(view.compareGridSpec, darkCompareSpecRef)
        assert.equal(view.modelGridSpec?.projection, darkProjectionRef)
        const lightSummary = view.modelGridGroup?.userData?.['gridSpecSummary'] as Record<string, unknown>
        assert.equal(lightSummary?.['projectionPixelSize'], darkSummary['projectionPixelSize'])
        assert.equal(primaryOverlayMat.color.getHex(), VARIANT_COLLAGE_BOX_PRIMARY_COLOR)
        assert.equal(compareOverlayMat.color.getHex(), VARIANT_COLLAGE_BOX_COMPARE_COLOR)
        assert.equal(compareStepMat.color.getHex(), getStepEdgeColor('light'))
        let lightGridLinesOpacity = -1
        let lightGridOutlineHex = -1
        let lightGridOutlineOpacity = -1
        let lightContourOutlineHex = -1
        let lightContourOutlineOpacity = -1
        view.modelGridGroup?.traverse(node => {
            if (node.name === DYNAMIC_GRID_LINES_NAME && node instanceof LineSegments && node.material instanceof LineBasicMaterial) {
                lightGridLinesOpacity = node.material.opacity
            } else if (node.name === DYNAMIC_GRID_BBOX_OUTLINE_NAME && node instanceof LineSegments && node.material instanceof LineBasicMaterial) {
                lightGridOutlineHex = node.material.color.getHex()
                lightGridOutlineOpacity = node.material.opacity
            } else if (node.name === DYNAMIC_GRID_CONTOUR_OUTLINE_NAME && node instanceof LineSegments && node.material instanceof LineBasicMaterial) {
                lightContourOutlineHex = node.material.color.getHex()
                lightContourOutlineOpacity = node.material.opacity
            }
        })
        assert.equal(lightGridLinesOpacity, getDynamicGridOpacities('light').gridLine)
        assert.equal(lightGridOutlineHex, getDynamicGridPalette('light').bboxOutline)
        assert.equal(lightGridOutlineOpacity, getDynamicGridOpacities('light').bboxOutline)
        assert.equal(lightContourOutlineHex, getDynamicGridPalette('light').contourOutline)
        assert.equal(lightContourOutlineOpacity, getDynamicGridOpacities('light').contourOutline)
        assert.ok(renderCount > rendersBeforeReload)
    })
})
