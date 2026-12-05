import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as path from 'node:path'
import test from 'node:test'

import * as React from 'react'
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

function collectElements(
    node: React.ReactNode,
    predicate: (el: React.ReactElement<Record<string, unknown>>) => boolean,
    acc: React.ReactElement<Record<string, unknown>>[] = []
): React.ReactElement<Record<string, unknown>>[] {
    if (!node || typeof node === 'boolean' || typeof node === 'string' || typeof node === 'number') {
        return acc
    }
    if (Array.isArray(node)) {
        for (const item of node) {
            collectElements(item, predicate, acc)
        }
        return acc
    }
    if (React.isValidElement(node)) {
        const el = node as React.ReactElement<Record<string, unknown>>
        if (predicate(el)) {
            acc.push(el)
        }
        if (el.props && el.props['children']) {
            collectElements(el.props['children'] as React.ReactNode, predicate, acc)
        }
    }
    return acc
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

test('ToggleSwitch invokes onChange correctly on click, ArrowLeft/ArrowRight, dual option click, and disabled state', () => {
    const calls: boolean[] = []
    const renderTree = (checked: boolean, disabled = false) => ToggleSwitch({
        checked,
        disabled,
        onChange: next => {
            calls.push(next)
        },
        offLabel: 'Public products',
        onLabel: 'Private products',
        tone: 'dual',
        surface: 'pill'
    }) as React.ReactElement

    const offTree = renderTree(false)
    const offButtons = collectElements(offTree, el => el.type === 'button')
    assert.equal(offButtons.length, 3)

    const offOption = offButtons[0]!
    const switchControl = offButtons[1]!
    const onOption = offButtons[2]!

    ;(offOption.props['onClick'] as () => void)()
    assert.deepEqual(calls, [], 'Clicking already active off option is idempotent')

    ;(onOption.props['onClick'] as () => void)()
    assert.deepEqual(calls, [true], 'Clicking inactive on option enables checked state')

    ;(switchControl.props['onClick'] as () => void)()
    assert.deepEqual(calls, [true, true], 'Clicking center switch toggles false -> true')

    let prevented = false
    ;(switchControl.props['onKeyDown'] as (e: { key: string; preventDefault: () => void }) => void)({
        key: 'ArrowLeft',
        preventDefault: () => {
            prevented = true
        }
    })
    assert.equal(prevented, true)
    assert.deepEqual(calls, [true, true], 'ArrowLeft when already unchecked does not emit redundant onChange')

    prevented = false
    ;(switchControl.props['onKeyDown'] as (e: { key: string; preventDefault: () => void }) => void)({
        key: 'ArrowRight',
        preventDefault: () => {
            prevented = true
        }
    })
    assert.equal(prevented, true)
    assert.deepEqual(calls, [true, true, true], 'ArrowRight when unchecked emits true')

    const onTree = renderTree(true)
    const onButtons = collectElements(onTree, el => el.type === 'button')
    const activeOnOption = onButtons[2]!
    const inactiveOffOption = onButtons[0]!
    const checkedSwitchControl = onButtons[1]!

    ;(activeOnOption.props['onClick'] as () => void)()
    assert.deepEqual(calls, [true, true, true], 'Clicking already active on option is idempotent')

    ;(inactiveOffOption.props['onClick'] as () => void)()
    assert.deepEqual(calls, [true, true, true, false])

    ;(checkedSwitchControl.props['onKeyDown'] as (e: { key: string; preventDefault: () => void }) => void)({
        key: 'ArrowLeft',
        preventDefault: () => {}
    })
    assert.deepEqual(calls, [true, true, true, false, false])

    const disabledTree = renderTree(false, true)
    const disabledButtons = collectElements(disabledTree, el => el.type === 'button')
    ;(disabledButtons[1]!.props['onClick'] as () => void)()
    ;(disabledButtons[2]!.props['onClick'] as () => void)()
    ;(disabledButtons[1]!.props['onKeyDown'] as (e: { key: string; preventDefault: () => void }) => void)({
        key: 'ArrowRight',
        preventDefault: () => {}
    })
    assert.deepEqual(calls, [true, true, true, false, false], 'Disabled switch ignores interactions')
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
    assert.equal(publicAnonHtml.includes('© 2023 FHOOE'), false)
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
    assert.equal(privateAuthedHtml.includes('© 2023 FHOOE'), false)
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
