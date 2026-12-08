import assert from 'node:assert/strict'
import test from 'node:test'

import * as React from 'react'
import * as ReactDOM from 'react-dom'
import * as ReactDOMServer from 'react-dom/server'
import * as ReactTestUtils from 'react-dom/test-utils'
import { MemoryRouter } from 'react-router-dom'

import {
    createFpvDroneUvrDocument,
    CustomLDrawDocument,
    CustomLDrawModelPart
} from 'productboard-ldraw'

import { CompareOptionsPanel } from '../src/scripts/components/compare/CompareOptionsPanel'
import {
    COMPARE_OPTIONS_RESET_NOTICE,
    useCompareSelection,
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
    submodel?: string
): CustomLDrawModelPart {
    return {
        id,
        name,
        color,
        position: { x, y, z },
        orientation: [...IDENTITY_ORIENTATION],
        ...(submodel ? { submodel } : {})
    }
}

function cloneDocument(doc: CustomLDrawDocument): CustomLDrawDocument {
    return JSON.parse(JSON.stringify(doc)) as CustomLDrawDocument
}

function createNoNamedVariantsPair(): { docA: CustomLDrawDocument; docB: CustomLDrawDocument } {
    const docA: CustomLDrawDocument = {
        version: 2,
        parts: [
            makePart('base-plate', '3031.dat', '7', 0, 0, 0),
            makePart('f-chassis', 'ft_ma_chassis.ldr', '16', 0, 0, 0, 'ft_ma_chassis.ldr'),
            makePart('f-motor-grp', 'ft_ma_xor_motor.ldr', '16', 0, 0, 0, 'ft_ma_xor_motor.ldr'),
            makePart('f-sensor-grp', 'ft_oa_or_sensors.ldr', '16', 0, 0, 0, 'ft_oa_or_sensors.ldr'),
            makePart('f-beacon', 'ft_oc_beacon.ldr', '16', 0, 0, 0, 'ft_oc_beacon.ldr')
        ],
        submodels: [
            {
                name: 'ft_ma_chassis.ldr',
                parts: [makePart('p-chassis', '3001.dat', '7', 0, 0, 0)]
            },
            {
                name: 'ft_ma_xor_motor.ldr',
                parts: [
                    makePart('opt-motor-light', 'ft_c_motor_light.ldr', '16', 0, 0, 0, 'ft_c_motor_light.ldr'),
                    makePart('opt-motor-heavy', 'ft_c_motor_heavy.ldr', '16', 0, 0, 0, 'ft_c_motor_heavy.ldr')
                ]
            },
            {
                name: 'ft_c_motor_light.ldr',
                parts: [makePart('p-motor-light', '3005.dat', '1', 0, 0, 0)]
            },
            {
                name: 'ft_c_motor_heavy.ldr',
                parts: [makePart('p-motor-heavy', '3003.dat', '4', 0, 0, 0)]
            },
            {
                name: 'ft_oa_or_sensors.ldr',
                parts: [
                    makePart('opt-gps', 'ft_c_gps.ldr', '16', 0, 0, 0, 'ft_c_gps.ldr')
                ]
            },
            {
                name: 'ft_c_gps.ldr',
                parts: [makePart('p-gps', '3070b.dat', '14', 0, 0, 0)]
            },
            {
                name: 'ft_oc_beacon.ldr',
                parts: [makePart('p-beacon', '4073.dat', '4', 0, -8, 0)]
            }
        ]
    }

    const docB = cloneDocument(docA)
    // Change both XOR motor alternatives so selecting one leaves the other unreachable
    const motorLightB = docB.submodels.find(s => s.name === 'ft_c_motor_light.ldr')
    const motorHeavyB = docB.submodels.find(s => s.name === 'ft_c_motor_heavy.ldr')
    assert.ok(motorLightB?.parts[0] && motorHeavyB?.parts[0])
    motorLightB.parts[0].color = '14'
    motorHeavyB.parts[0].position = { x: 20, y: 0, z: 0 }

    // Add Lidar only in docB under Sensors OR group
    const sensorsB = docB.submodels.find(s => s.name === 'ft_oa_or_sensors.ldr')
    assert.ok(sensorsB)
    sensorsB.parts.push(makePart('opt-lidar', 'ft_c_lidar.ldr', '16', 0, 0, 0, 'ft_c_lidar.ldr'))
    docB.submodels.push({
        name: 'ft_c_lidar.ldr',
        parts: [makePart('p-lidar', '6141.dat', '2', 0, -16, 0)]
    })

    // Remove beacon from docB so beacon is only in docA
    docB.parts = docB.parts.filter(p => p.name !== 'ft_oc_beacon.ldr')
    docB.submodels = docB.submodels.filter(s => s.name !== 'ft_oc_beacon.ldr')

    return { docA, docB }
}

interface PanelMockElement {
    tagName: string
    className: string
    value: string
    checked: boolean
    disabled: boolean
    textContent: string
    getAttribute: (name: string) => string | null
    hasAttribute: (name: string) => boolean
    querySelector: (selector: string) => PanelMockElement | null
    querySelectorAll: (selector: string) => PanelMockElement[]
    click: () => void
}

async function withPanelDom(run: (root: PanelMockElement & Element) => Promise<void>): Promise<void> {
    type Listener = (event: Record<string, unknown>) => void

    class MockNode {
        nodeType: number
        ownerDocument: MockDocument
        childNodes: MockNode[] = []
        parentNode: MockNode | null = null
        nodeValue: string | null = null
        listeners = new Map<string, Set<Listener>>()

        constructor(nodeType: number, ownerDocument: MockDocument) {
            this.nodeType = nodeType
            this.ownerDocument = ownerDocument
        }

        get firstChild(): MockNode | null {
            return this.childNodes[0] ?? null
        }

        get nextSibling(): MockNode | null {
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
            if (value) {
                this.appendChild(this.ownerDocument.createTextNode(value))
            }
        }

        appendChild(child: MockNode): MockNode {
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

        insertBefore(child: MockNode, ref: MockNode | null): MockNode {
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

        removeChild(child: MockNode): MockNode {
            const idx = this.childNodes.indexOf(child)
            if (idx >= 0) {
                this.childNodes.splice(idx, 1)
                child.parentNode = null
            }
            return child
        }

        contains(other: MockNode | null): boolean {
            let cur: MockNode | null = other
            while (cur) {
                if (cur === this) {
                    return true
                }
                cur = cur.parentNode
            }
            return false
        }

        addEventListener(type: string, listener: Listener): void {
            let set = this.listeners.get(type)
            if (!set) {
                set = new Set()
                this.listeners.set(type, set)
            }
            set.add(listener)
        }

        removeEventListener(type: string, listener: Listener): void {
            this.listeners.get(type)?.delete(listener)
        }

        dispatchEvent(event: Record<string, unknown>): boolean {
            if (!('target' in event)) {
                event['target'] = this
            }
            const bubbles = event['bubbles'] !== false
            let cur: MockNode | null = this
            while (cur) {
                event['currentTarget'] = cur
                const listeners = cur.listeners.get(String(event['type']))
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
            return true
        }
    }

    class MockElement extends MockNode {
        tagName: string
        nodeName: string
        namespaceURI = 'http://www.w3.org/1999/xhtml'
        attributes = new Map<string, string>()
        style: Record<string, string> = {}
        dataset: Record<string, string> = {}
        private _value = ''
        private _checked = false
        private _disabled = false

        constructor(tagName: string, ownerDocument: MockDocument) {
            super(1, ownerDocument)
            this.tagName = tagName.toUpperCase()
            this.nodeName = this.tagName
        }

        get children(): MockElement[] {
            return this.childNodes.filter((n): n is MockElement => n.nodeType === 1)
        }

        get options(): MockElement[] {
            return this.querySelectorAll('option')
        }

        selected = false
        defaultSelected = false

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

        get value(): string {
            return this._value
        }

        set value(next: string) {
            this._value = String(next)
            this.attributes.set('value', this._value)
        }

        get checked(): boolean {
            return this._checked
        }

        set checked(next: boolean) {
            this._checked = Boolean(next)
            if (this._checked) {
                this.attributes.set('checked', '')
            } else {
                this.attributes.delete('checked')
            }
        }

        get disabled(): boolean {
            return this._disabled
        }

        set disabled(next: boolean) {
            this._disabled = Boolean(next)
            if (this._disabled) {
                this.attributes.set('disabled', '')
            } else {
                this.attributes.delete('disabled')
            }
        }

        setAttribute(name: string, value: string): void {
            const strVal = String(value)
            if (name === 'disabled') {
                this._disabled = true
            } else if (name === 'checked') {
                this._checked = true
            } else if (name === 'value') {
                this._value = strVal
            }
            this.attributes.set(name, strVal)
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
            } else if (name === 'checked') {
                this._checked = false
            }
            this.attributes.delete(name)
        }

        private matchesSelector(selector: string): boolean {
            if (selector.startsWith('.')) {
                const cls = selector.slice(1)
                return this.className.split(/\s+/).includes(cls)
            }
            const attrMatch = selector.match(/^\[([a-z0-9-]+)="([^"]*)"\]$/i)
            if (attrMatch) {
                return this.getAttribute(attrMatch[1]!) === attrMatch[2]
            }
            return this.tagName === selector.toUpperCase()
        }

        querySelectorAll(selector: string): MockElement[] {
            const out: MockElement[] = []
            const walk = (el: MockElement) => {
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

        querySelector(selector: string): MockElement | null {
            return this.querySelectorAll(selector)[0] ?? null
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
        documentElement: MockElement
        body: MockElement
        activeElement: MockElement | null = null
        constructor() {
            this.documentElement = new MockElement('html', this)
            this.body = new MockElement('body', this)
            this.documentElement.appendChild(this.body)
            this.activeElement = this.body
        }
        createElement(tag: string): MockElement {
            return new MockElement(tag, this)
        }
        createElementNS(_ns: string, tag: string): MockElement {
            return new MockElement(tag, this)
        }
        createTextNode(text: string): MockNode {
            const node = new MockNode(3, this)
            node.nodeValue = text
            return node
        }
        contains(other: MockNode | null): boolean {
            return this.documentElement.contains(other)
        }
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
    const doc = new MockDocument()
    const root = doc.createElement('div')
    doc.body.appendChild(root)
    g.document = doc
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
    g.Node = MockNode
    g.HTMLElement = MockElement

    try {
        await run(root as unknown as PanelMockElement & Element)
    } finally {
        try {
            ReactDOM.unmountComponentAtNode(root as unknown as Element)
        } finally {
            if (prevDocument === undefined) delete g.document; else g.document = prevDocument
            if (prevWindow === undefined) delete g.window; else g.window = prevWindow
            if (prevNode === undefined) delete g.Node; else g.Node = prevNode
            if (prevHTMLElement === undefined) delete g.HTMLElement; else g.HTMLElement = prevHTMLElement
        }
    }
}

const flush = (ms = 25) => new Promise(resolve => setTimeout(resolve, ms))

function assertNoJargonInVisibleTextAndLabels(root: PanelMockElement): void {
    const visibleText = root.textContent
    const labeledNodes = [
        ...root.querySelectorAll('button'),
        ...root.querySelectorAll('input'),
        ...root.querySelectorAll('select'),
        ...root.querySelectorAll('[role="radiogroup"]'),
        ...root.querySelectorAll('[role="group"]'),
        ...root.querySelectorAll('[role="region"]')
    ]
    const allStrings = [visibleText]
    for (const node of labeledNodes) {
        const ariaLabel = node.getAttribute('aria-label')
        const title = node.getAttribute('title')
        if (ariaLabel) {
            allStrings.push(ariaLabel)
        }
        if (title) {
            allStrings.push(title)
        }
    }
    const combined = allStrings.join('\n')
    const forbiddenPatterns = [
        /\bModel A\b/,
        /\bModel B\b/,
        /\bOnly in A\b/,
        /\bOnly in B\b/,
        /\bA:/,
        /\bB:/,
        /\bft_/,
        /\bct_/,
        /\bpt_/,
        /\bEXCL:/,
        /\bREQ:/,
        /\bXOR\b/,
        /\bPLM\b/,
        /\bGit\b/i,
        /\bBOM\b/,
        /\bUVR\b/i
    ]
    for (const pattern of forbiddenPatterns) {
        assert.equal(
            pattern.test(combined),
            false,
            `Unexpected jargon matching ${pattern} found in user-facing output:\n${combined}`
        )
    }
}

test('CompareOptionsPanel: renders options with change markers when no Named Variants exist (configurations: []), disables variant/collage modes, and supports interactive changes', async () => {
    const { docA, docB } = createNoNamedVariantsPair()

    await withPanelDom(async root => {
        let latestSelection: UseCompareSelectionResult | undefined

        const Harness: React.FC = () => {
            const selection = useCompareSelection({
                pairKey: 'v1+v2',
                uvrA: docA,
                uvrB: docB,
                debounceMs: 0
            })
            latestSelection = selection
            return React.createElement(CompareOptionsPanel, {
                labelA: 'v0.1.0',
                labelB: 'v0.2.0',
                hasOptionsA: selection.hasOptionsA,
                hasOptionsB: selection.hasOptionsB,
                selection
            })
        }

        ReactDOM.render(
            React.createElement(
                MemoryRouter,
                { initialEntries: ['/products/p1/compare/v1+v2'] },
                React.createElement(Harness)
            ),
            root
        )
        await flush()

        assert.ok(latestSelection)
        assert.equal(latestSelection.configurations.length, 0)
        assert.equal(latestSelection.hasOptionsA, true)
        assert.equal(latestSelection.hasOptionsB, true)
        assert.equal(latestSelection.mode, 'changes-first')

        // Option tree IS rendered even without any ct_* Named Variants
        assert.equal(root.querySelector('.compare-options-empty'), null)
        assert.ok(root.textContent.includes('Basic parts'))
        assert.ok(root.textContent.includes('Chassis'))
        assert.ok(root.textContent.includes('Always included'))
        assert.ok(root.textContent.includes('Motor'))
        assert.ok(root.textContent.includes('Motor Light'))
        assert.ok(root.textContent.includes('Motor Heavy'))
        assert.ok(root.textContent.includes('Sensors'))
        assert.ok(root.textContent.includes('Gps'))
        assert.ok(root.textContent.includes('Lidar'))
        assert.ok(root.textContent.includes('Beacon'))

        // Change markers and version-tag badges (zero A/B jargon)
        assert.ok(root.textContent.includes('● Changed'))
        assert.ok(root.textContent.includes('Only in v0.2.0'))
        assert.ok(root.textContent.includes('Only in v0.1.0'))
        const abstractDots = root.querySelectorAll('.compare-options-group-dot')
        assert.ok(abstractDots.length >= 2)
        assert.equal(abstractDots[0]!.getAttribute('aria-label'), 'Contains changes')

        // Saved variant & Collage modes disabled with clear messages
        const variantSelect = root.querySelector('[aria-label="Saved variant"]')
        assert.ok(variantSelect)
        assert.equal(variantSelect.disabled, true)
        assert.ok(variantSelect.textContent.includes('No saved variants'))

        const allInputs = root.querySelectorAll('input')
        const variantRadio = allInputs.find(el => el.getAttribute('value') === 'variant')
        const collageRadio = allInputs.find(el => el.getAttribute('value') === 'collage')
        const allModeRadio = allInputs.find(el => el.getAttribute('value') === 'all')
        assert.ok(variantRadio && collageRadio && allModeRadio)
        assert.equal(variantRadio.disabled, true)
        assert.equal(collageRadio.disabled, true)

        const resetBtn = root.querySelector('.compare-options-reset-btn')
        assert.ok(resetBtn)
        assert.equal(resetBtn.disabled, true)
        assert.ok(root.textContent.includes('Showing changed options'))

        // Interactive XOR radio switch (Motor Light <-> Motor Heavy)
        const motorHeavyRadio = allInputs.find(el => el.getAttribute('aria-label') === 'Motor Heavy')
        const motorLightRadio = allInputs.find(el => el.getAttribute('aria-label') === 'Motor Light')
        assert.ok(motorHeavyRadio && motorLightRadio)
        assert.equal(motorLightRadio.checked, true)
        assert.equal(motorHeavyRadio.checked, false)

        ReactTestUtils.Simulate.change(motorHeavyRadio as unknown as Element)
        await flush()
        assert.equal(latestSelection.mode, 'options')
        assert.ok(latestSelection.selectedFeatureIds.includes('ft_c_motor_heavy'))
        assert.equal(latestSelection.selectedFeatureIds.includes('ft_c_motor_light'), false)
        assert.ok(root.textContent.includes('Custom mix'))
        assert.equal(resetBtn.disabled, false)

        // Unreachable change banner + Next button steps back to Motor Light
        const nextBtn = root.querySelector('.compare-options-next-btn')
        assert.ok(nextBtn)
        assert.ok(root.textContent.includes('1 change in other choices'))
        nextBtn.click()
        await flush()
        assert.ok(latestSelection.selectedFeatureIds.includes('ft_c_motor_light'))

        // Interactive OR checkbox toggle (Lidar)
        const lidarCheckbox = root.querySelectorAll('input').find(el => el.getAttribute('aria-label') === 'Lidar')
        assert.ok(lidarCheckbox)
        const wasChecked = lidarCheckbox.checked
        ReactTestUtils.Simulate.change(lidarCheckbox as unknown as Element)
        await flush()
        assert.equal(latestSelection.selectedFeatureIds.includes('ft_c_lidar'), !wasChecked)

        // Switch to Everything (all) shows overlap warning, then Reset returns to changes-first
        ReactTestUtils.Simulate.change(allModeRadio as unknown as Element)
        await flush()
        assert.equal(latestSelection.mode, 'all')
        const overlapWarning = root.querySelector('.compare-options-overlap-warning')
        assert.ok(overlapWarning)
        assert.equal(overlapWarning.getAttribute('role'), 'note')
        assert.ok(overlapWarning.textContent.includes('Alternative options are shown at the same time and may overlap in 3D.'))
        assert.ok(root.textContent.includes('Showing all parts'))

        resetBtn.click()
        await flush()
        assert.equal(latestSelection.mode, 'changes-first')
        assert.equal(resetBtn.disabled, true)

        assertNoJargonInVisibleTextAndLabels(root)
    })
})

test('CompareOptionsPanel: supports Saved variant select, Collage mode, subGroup expand/collapse, Constraint Fix it, Reset notice dismiss, and Single-sided notice', async () => {
    const docA = cloneDocument(createFpvDroneUvrDocument())
    // Add a conflicting pair of optional features + a nested subgroup on docA & docB
    docA.parts.push(
        makePart('root-beacon', 'ft_oc_beacon.ldr', '16', 0, 0, 0, 'ft_oc_beacon.ldr'),
        makePart('root-turbo', 'ft_oc_turbo (EXCL: ft_oc_beacon).ldr', '16', 0, 0, 0, 'ft_oc_turbo (EXCL: ft_oc_beacon).ldr'),
        makePart('root-sensors', 'ft_oa_or_sensors.ldr', '16', 0, 0, 0, 'ft_oa_or_sensors.ldr')
    )
    docA.submodels.push(
        {
            name: 'ft_oc_beacon.ldr',
            parts: [makePart('beacon-brick', '4073.dat', '14', 0, 0, 0)]
        },
        {
            name: 'ft_oc_turbo (EXCL: ft_oc_beacon).ldr',
            parts: [makePart('turbo-brick', '3062b.dat', '4', 0, 0, 0)]
        },
        {
            name: 'ft_oa_or_sensors.ldr',
            parts: [makePart('gps-opt', 'ft_oc_gps.ldr', '16', 0, 0, 0, 'ft_oc_gps.ldr')]
        },
        {
            name: 'ft_oc_gps.ldr',
            parts: [
                makePart('gps-base', '3070b.dat', '14', 0, 0, 0),
                makePart('gps-sub', 'ft_oc_gps_mount.ldr', '16', 0, 0, 0, 'ft_oc_gps_mount.ldr')
            ]
        },
        {
            name: 'ft_oc_gps_mount.ldr',
            parts: [makePart('gps-mount-brick', '4073.dat', '7', 0, 0, 0)]
        }
    )

    const docB = cloneDocument(docA)
    const armLgB = docB.submodels.find(s => s.name === 'pt_arm_lg.ldr')
    const armSmB = docB.submodels.find(s => s.name === 'pt_arm_sm.ldr')
    const gpsMountB = docB.submodels.find(s => s.name === 'ft_oc_gps_mount.ldr')
    assert.ok(armLgB?.parts[0] && armSmB?.parts[0] && gpsMountB?.parts[0])
    armLgB.parts[0].color = '4'
    armSmB.parts[0].color = '1'
    gpsMountB.parts[0].color = '14'

    await withPanelDom(async root => {
        let latestSelection: UseCompareSelectionResult | undefined

        const Harness: React.FC = () => {
            const selection = useCompareSelection({
                pairKey: 'v1+v2',
                uvrA: docA,
                uvrB: docB,
                debounceMs: 0
            })
            latestSelection = selection
            return React.createElement(CompareOptionsPanel, {
                labelA: 'v0.1.0',
                labelB: 'v0.2.0',
                hasOptionsA: selection.hasOptionsA,
                hasOptionsB: selection.hasOptionsB,
                selection
            })
        }

        ReactDOM.render(
            React.createElement(
                MemoryRouter,
                { initialEntries: ['/products/p1/compare/v1+v2?variant=ct_missing_variant'] },
                React.createElement(Harness)
            ),
            root
        )
        await flush()

        assert.ok(latestSelection)
        assert.ok(latestSelection.configurations.length >= 2)
        assert.equal(latestSelection.resetNotice, COMPARE_OPTIONS_RESET_NOTICE)

        // 1) Stale query reset banner + dismiss
        const resetBanner = root.querySelector('.compare-options-reset-banner')
        assert.ok(resetBanner)
        assert.equal(resetBanner.getAttribute('role'), 'status')
        assert.equal(resetBanner.getAttribute('aria-live'), 'polite')
        assert.ok(resetBanner.textContent.includes(COMPARE_OPTIONS_RESET_NOTICE))

        const dismissBtn = root.querySelector('.compare-options-reset-dismiss')
        assert.ok(dismissBtn)
        assert.equal(dismissBtn.getAttribute('aria-label'), 'Dismiss notice')
        dismissBtn.click()
        await flush()
        assert.equal(latestSelection.resetNotice, null)
        assert.equal(root.querySelector('.compare-options-reset-banner'), null)

        // 2) Saved variant <select> shows ● indicator on changed variants & switches to variant mode
        const variantSelect = root.querySelector('[aria-label="Saved variant"]')
        assert.ok(variantSelect)
        assert.equal(variantSelect.disabled, false)
        assert.ok(variantSelect.textContent.includes('●'))

        variantSelect.value = 'ct_ultralight'
        ReactTestUtils.Simulate.change(
            variantSelect as unknown as Element,
            { currentTarget: variantSelect, target: variantSelect } as unknown as ReactTestUtils.SyntheticEventData
        )
        await flush()
        assert.equal(latestSelection.mode, 'variant')
        assert.equal(latestSelection.matchingVariantId, 'ct_ultralight')
        assert.ok(root.textContent.includes('Matches saved variant: Ultralight'))

        // 3) Next button cycles through unreachable changes
        assert.ok(latestSelection.unreachableChanges.length >= 1)
        const nextBanner = root.querySelector('.compare-options-next-banner')
        assert.ok(nextBanner)
        assert.equal(nextBanner.getAttribute('role'), 'status')
        assert.equal(nextBanner.getAttribute('aria-live'), 'polite')

        // 4) Progressive disclosure for nested subGroup (Gps -> Gps Mount)
        const expandBtn = root.querySelector('[aria-label="Collapse Gps"]')
        assert.ok(expandBtn)
        assert.ok(expandBtn.className.split(/\s+/).includes('model-tree-toggle-btn'))
        assert.ok(expandBtn.className.split(/\s+/).includes('compare-options-toggle-btn'))
        // Auto-expanded because gps_mount has changes
        assert.equal(expandBtn.getAttribute('aria-expanded'), 'true')
        assert.ok(root.textContent.includes('Gps Mount'))
        expandBtn.click()
        await flush()
        const collapsedBtn = root.querySelector('[aria-label="Expand Gps"]')
        assert.ok(collapsedBtn)
        assert.equal(collapsedBtn.getAttribute('aria-expanded'), 'false')
        assert.equal(root.textContent.includes('Gps Mount'), false)
        collapsedBtn.click()
        await flush()
        const reExpandedBtn = root.querySelector('[aria-label="Collapse Gps"]')
        assert.ok(reExpandedBtn)
        assert.equal(reExpandedBtn.getAttribute('aria-expanded'), 'true')
        assert.ok(root.textContent.includes('Gps Mount'))

        // 5) Validation violation + Fix it button
        // Select Ultralight + toggle ft_oc_beacon + toggle ft_oc_turbo (EXCL: ft_oc_beacon) -> local_excl violation
        variantSelect.value = 'ct_ultralight'
        ReactTestUtils.Simulate.change(
            variantSelect as unknown as Element,
            { currentTarget: variantSelect, target: variantSelect } as unknown as ReactTestUtils.SyntheticEventData
        )
        await flush()
        const beaconCheckbox = root.querySelectorAll('input').find(el => el.getAttribute('aria-label') === 'Beacon')
        const turboCheckbox = root.querySelectorAll('input').find(el => el.getAttribute('aria-label') === 'Turbo')
        assert.ok(beaconCheckbox && turboCheckbox)
        ReactTestUtils.Simulate.change(beaconCheckbox as unknown as Element)
        await flush()
        ReactTestUtils.Simulate.change(turboCheckbox as unknown as Element)
        await flush()

        assert.ok(latestSelection.violations.length >= 1)
        const violationsRegion = root.querySelector('.compare-options-violations')
        assert.ok(violationsRegion)
        assert.equal(violationsRegion.getAttribute('role'), 'alert')
        assert.ok(violationsRegion.textContent.includes("can't mix with"))
        const fixBtn = root.querySelector('.compare-options-fix-btn')
        assert.ok(fixBtn)
        fixBtn.click()
        await flush()
        assert.equal(latestSelection.violations.length, 0)
        assert.equal(root.querySelector('.compare-options-violations'), null)

        // 6) Collage mode enabled when >= 2 saved variants
        const collageRadio = root.querySelectorAll('input').find(el => el.getAttribute('value') === 'collage')
        assert.ok(collageRadio)
        assert.equal(collageRadio.disabled, false)
        ReactTestUtils.Simulate.change(collageRadio as unknown as Element)
        await flush()
        assert.equal(latestSelection.mode, 'collage')
        assert.ok(root.textContent.includes('Showing all saved variants'))

        // 7) A11y structure & zero jargon check
        const modesGroup = root.querySelector('.compare-options-modes')
        assert.equal(modesGroup?.getAttribute('role'), 'radiogroup')
        assert.equal(modesGroup?.getAttribute('aria-label'), 'Show options')
        const optionsRegion = root.querySelector('.compare-options-groups')
        assert.equal(optionsRegion?.getAttribute('role'), 'region')
        assert.equal(optionsRegion?.getAttribute('aria-label'), 'Options')
        assert.ok(root.querySelectorAll('[role="radiogroup"]').length >= 2)
        assert.ok(root.querySelectorAll('[role="group"]').length >= 1)
        assertNoJargonInVisibleTextAndLabels(root)
    })

    // Single-sided UVR notice & empty option tree SSR checks
    const noopSelection: UseCompareSelectionResult = {
        pairKey: 'v1+v2',
        mode: 'changes-first',
        optionTree: { groups: [], featurePresenceById: {}, allOptionIds: [] },
        changeMap: {},
        unionUvr: {
            isUvrModel: true,
            is150Percent: false,
            document: docA,
            rootFeatureIds: [],
            features: {},
            parts: {},
            unassignedRootParts: [],
            configurations: [],
            globalConstraints: []
        },
        configurations: [],
        changesFirstFeatureIds: [],
        selectedFeatureIds: [],
        matchingVariantId: null,
        variantSelection: { mode: 'features', featureIds: [] },
        immediateVariantSelection: { mode: 'features', featureIds: [] },
        unreachableChanges: [],
        violations: [],
        resetNotice: null,
        hasOptionsA: true,
        hasOptionsB: false,
        setMode: () => {},
        selectVariant: () => {},
        setSelectedFeatures: () => {},
        toggleOption: () => {},
        revealOption: () => {},
        nextUnreachableChange: () => null,
        resetToChangesFirst: () => {},
        dismissResetNotice: () => {}
    }

    const onlyAHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(CompareOptionsPanel, {
            labelA: 'v0.1.0',
            labelB: 'v0.2.0',
            hasOptionsA: true,
            hasOptionsB: false,
            selection: noopSelection
        })
    )
    assert.ok(onlyAHtml.includes('role="note">'))
    assert.ok(onlyAHtml.includes('Only v0.1.0 has options.'))
    assert.ok(onlyAHtml.includes('No selectable options in these models.'))

    const onlyBSelection: UseCompareSelectionResult = {
        ...noopSelection,
        hasOptionsA: false,
        hasOptionsB: true
    }
    const onlyBHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(CompareOptionsPanel, {
            labelA: 'v0.1.0',
            labelB: 'v0.2.0',
            hasOptionsA: false,
            hasOptionsB: true,
            selection: onlyBSelection
        })
    )
    assert.ok(onlyBHtml.includes('Only v0.2.0 has options.'))
})

test('CompareOptionsPanel: renders recursive ModelTreePrimitives tree for deep nesting, mixed children, selectable abstract choice, toggle, and .is-variant-inactive', async () => {
    const docA: CustomLDrawDocument = {
        version: 2,
        parts: [
            makePart('r-airframe', 'ft_ma_airframe.ldr', '16', 0, 0, 0, 'ft_ma_airframe.ldr'),
            makePart('r-power', 'ft_ma_power_system.ldr', '16', 0, 0, 0, 'ft_ma_power_system.ldr'),
            makePart('r-payload', 'ft_oc_payload_bay.ldr', '16', 0, 0, 0, 'ft_oc_payload_bay.ldr'),
            makePart('r-cockpit', 'ft_ma_xor_cockpit.ldr', '16', 0, 0, 0, 'ft_ma_xor_cockpit.ldr')
        ],
        submodels: [
            // abstract -> abstract -> concrete
            {
                name: 'ft_ma_airframe.ldr',
                parts: [makePart('af-w', 'ft_ma_wing_layout.ldr', '16', 0, 0, 0, 'ft_ma_wing_layout.ldr')]
            },
            {
                name: 'ft_ma_wing_layout.ldr',
                parts: [makePart('wl-spar', 'ft_mc_wing_spar.ldr', '16', 0, 0, 0, 'ft_mc_wing_spar.ldr')]
            },
            { name: 'ft_mc_wing_spar.ldr', parts: [makePart('ws-b', '3001.dat', '7')] },

            // mixed abstract + concrete under abstract
            {
                name: 'ft_ma_power_system.ldr',
                parts: [
                    makePart('ps-esc', 'ft_ma_xor_esc.ldr', '16', 0, 0, 0, 'ft_ma_xor_esc.ldr'),
                    makePart('ps-sink', 'ft_oc_heat_sink.ldr', '16', 0, 0, 0, 'ft_oc_heat_sink.ldr')
                ]
            },
            {
                name: 'ft_ma_xor_esc.ldr',
                parts: [
                    makePart('esc-20', 'ft_c_esc_20a.ldr', '16', 0, 0, 0, 'ft_c_esc_20a.ldr'),
                    makePart('esc-40', 'ft_c_esc_40a.ldr', '16', 0, 0, 0, 'ft_c_esc_40a.ldr')
                ]
            },
            { name: 'ft_c_esc_20a.ldr', parts: [makePart('e20-b', '3023.dat', '0')] },
            { name: 'ft_c_esc_40a.ldr', parts: [makePart('e40-b', '3023.dat', '14')] },
            { name: 'ft_oc_heat_sink.ldr', parts: [makePart('hs-b', '4073.dat', '72')] },

            // concrete -> abstract -> xor -> concrete
            {
                name: 'ft_oc_payload_bay.ldr',
                parts: [makePart('pb-cam', 'ft_ma_camera_system.ldr', '16', 0, 0, 0, 'ft_ma_camera_system.ldr')]
            },
            {
                name: 'ft_ma_camera_system.ldr',
                parts: [makePart('cs-lens', 'ft_ma_xor_lens.ldr', '16', 0, 0, 0, 'ft_ma_xor_lens.ldr')]
            },
            {
                name: 'ft_ma_xor_lens.ldr',
                parts: [
                    makePart('l-w', 'ft_c_lens_wide.ldr', '16', 0, 0, 0, 'ft_c_lens_wide.ldr'),
                    makePart('l-t', 'ft_c_lens_tele.ldr', '16', 0, 0, 0, 'ft_c_lens_tele.ldr')
                ]
            },
            { name: 'ft_c_lens_wide.ldr', parts: [makePart('lw-b', '3062b.dat', '1')] },
            { name: 'ft_c_lens_tele.ldr', parts: [makePart('lt-b', '3062b.dat', '4')] },

            // selectable abstract under xor choice parent
            {
                name: 'ft_ma_xor_cockpit.ldr',
                parts: [
                    makePart('ck-open', 'ft_c_open_cockpit.ldr', '16', 0, 0, 0, 'ft_c_open_cockpit.ldr'),
                    makePart('ck-pack', 'ft_a_canopy_pack.ldr', '16', 0, 0, 0, 'ft_a_canopy_pack.ldr')
                ]
            },
            { name: 'ft_c_open_cockpit.ldr', parts: [makePart('oc-b', '3004.dat', '7')] },
            {
                name: 'ft_a_canopy_pack.ldr',
                parts: [
                    makePart('cp-glass', 'ft_mc_canopy_glass.ldr', '16', 0, 0, 0, 'ft_mc_canopy_glass.ldr'),
                    makePart('cp-tint', 'ft_oc_canopy_tint.ldr', '16', 0, 0, 0, 'ft_oc_canopy_tint.ldr')
                ]
            },
            { name: 'ft_mc_canopy_glass.ldr', parts: [makePart('cg-b', '3024.dat', '47')] },
            { name: 'ft_oc_canopy_tint.ldr', parts: [makePart('ct-b', '3024.dat', '40')] }
        ]
    }

    const docB = cloneDocument(docA)
    const esc20B = docB.submodels.find(s => s.name === 'ft_c_esc_20a.ldr')
    const lensWideB = docB.submodels.find(s => s.name === 'ft_c_lens_wide.ldr')
    const openCockpitB = docB.submodels.find(s => s.name === 'ft_c_open_cockpit.ldr')
    assert.ok(esc20B?.parts[0] && lensWideB?.parts[0] && openCockpitB?.parts[0])
    esc20B.parts[0].color = '4'
    lensWideB.parts[0].color = '14'
    openCockpitB.parts[0].color = '2'

    await withPanelDom(async root => {
        let latestSelection: UseCompareSelectionResult | undefined

        const Harness: React.FC = () => {
            const selection = useCompareSelection({
                pairKey: 'v1+v2',
                uvrA: docA,
                uvrB: docB,
                debounceMs: 0
            })
            latestSelection = selection
            return React.createElement(CompareOptionsPanel, {
                labelA: 'v0.1.0',
                labelB: 'v0.2.0',
                hasOptionsA: selection.hasOptionsA,
                hasOptionsB: selection.hasOptionsB,
                selection
            })
        }

        ReactDOM.render(
            React.createElement(
                MemoryRouter,
                { initialEntries: ['/products/p1/compare/v1+v2'] },
                React.createElement(Harness)
            ),
            root
        )
        await flush()

        assert.ok(latestSelection)
        // ModelTreePrimitives structure
        const treeContainer = root.querySelector('.model-tree')
        assert.ok(treeContainer)
        assert.ok(root.querySelectorAll('.model-tree-list').length >= 2)
        assert.ok(root.querySelectorAll('.model-tree-toggle-btn').length >= 3)
        assert.ok(root.querySelectorAll('.model-tree-type-icon').length >= 6)

        // Deep hierarchy labels visible across abstract->abstract->concrete, mixed, concrete->abstract->xor->concrete
        assert.ok(root.textContent.includes('Wing Layout'))
        assert.ok(root.textContent.includes('Wing Spar'))
        assert.ok(root.textContent.includes('Heat Sink'))
        assert.ok(root.textContent.includes('Camera System'))
        assert.ok(root.textContent.includes('Lens Wide'))
        assert.ok(root.textContent.includes('Lens Tele'))
        assert.ok(root.textContent.includes('Canopy Pack'))

        // Inactive rows marked with .is-variant-inactive (e.g. Esc 40a, Canopy Pack, Heat Sink)
        const inactiveRows = root.querySelectorAll('.is-variant-inactive')
        assert.ok(inactiveRows.length >= 2)
        assert.ok(inactiveRows.some(row => row.textContent.includes('Esc 40a')))
        assert.ok(inactiveRows.some(row => row.textContent.includes('Canopy Pack')))

        // Collapse / Expand nested abstract container (Wing Layout)
        const collapseWingBtn = root.querySelector('[aria-label="Collapse Wing Layout"]')
        assert.ok(collapseWingBtn)
        assert.equal(collapseWingBtn.getAttribute('aria-expanded'), 'true')
        collapseWingBtn.click()
        await flush()
        const expandWingBtn = root.querySelector('[aria-label="Expand Wing Layout"]')
        assert.ok(expandWingBtn)
        assert.equal(expandWingBtn.getAttribute('aria-expanded'), 'false')
        assert.equal(root.textContent.includes('Wing Spar'), false)
        expandWingBtn.click()
        await flush()
        assert.ok(root.querySelector('[aria-label="Collapse Wing Layout"]'))
        assert.ok(root.textContent.includes('Wing Spar'))

        // Toggle optional checkbox (Heat Sink)
        const heatSinkCheckbox = root.querySelectorAll('input').find(el => el.getAttribute('aria-label') === 'Heat Sink')
        assert.ok(heatSinkCheckbox)
        assert.equal(heatSinkCheckbox.checked, false)
        ReactTestUtils.Simulate.change(heatSinkCheckbox as unknown as Element)
        await flush()
        assert.ok(latestSelection.selectedFeatureIds.includes('ft_oc_heat_sink'))
        assert.equal(
            root.querySelectorAll('.is-variant-inactive').some(row => row.textContent.includes('Heat Sink')),
            false
        )

        // Toggle XOR radio to selectable abstract parent (Canopy Pack) & then nested child checkbox (Canopy Tint)
        const canopyPackRadio = root.querySelectorAll('input').find(el => el.getAttribute('aria-label') === 'Canopy Pack')
        assert.ok(canopyPackRadio)
        assert.equal(canopyPackRadio.getAttribute('type'), 'radio')
        ReactTestUtils.Simulate.change(canopyPackRadio as unknown as Element)
        await flush()
        assert.ok(latestSelection.selectedFeatureIds.includes('ft_a_canopy_pack'))
        assert.equal(root.textContent.includes('Canopy Glass'), true)
        assert.equal(root.textContent.includes('Canopy Tint'), true)

        const canopyTintCheckbox = root.querySelectorAll('input').find(el => el.getAttribute('aria-label') === 'Canopy Tint')
        assert.ok(canopyTintCheckbox)
        ReactTestUtils.Simulate.change(canopyTintCheckbox as unknown as Element)
        await flush()
        assert.ok(latestSelection.selectedFeatureIds.includes('ft_oc_canopy_tint'))

        // Toggle deep XOR radio (Lens Tele under concrete -> abstract -> xor -> concrete)
        const lensTeleRadio = root.querySelectorAll('input').find(el => el.getAttribute('aria-label') === 'Lens Tele')
        assert.ok(lensTeleRadio)
        ReactTestUtils.Simulate.change(lensTeleRadio as unknown as Element)
        await flush()
        assert.ok(latestSelection.selectedFeatureIds.includes('ft_c_lens_tele'))
        assert.equal(latestSelection.selectedFeatureIds.includes('ft_c_lens_wide'), false)

        assertNoJargonInVisibleTextAndLabels(root)
    })
})
