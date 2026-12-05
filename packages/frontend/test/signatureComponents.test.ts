import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as path from 'node:path'
import test from 'node:test'

import * as React from 'react'
import * as ReactDOMServer from 'react-dom/server'
import { StaticRouter } from 'react-router-dom'

import { HistoryIcon, PartIcon, TreeIcon } from '../src/scripts/components/icons/EditorIcons'
import { BorderLayout } from '../src/scripts/components/layout/BorderLayout'
import {
    SignatureSidebar,
    SignatureSidebarEmpty,
    SignatureSidebarSearch,
    SignatureSidebarSection
} from '../src/scripts/components/layout/SignatureSidebar'
import {
    getSignatureTabId,
    getSignatureTabPanelId,
    SignatureTabPanel,
    SignatureTabs
} from '../src/scripts/components/tabs/SignatureTabs'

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

test('SignatureTabs: renders WAI-ARIA tablist/tabpanel wiring, roving tabIndex, variants, and modes', () => {
    const tabsHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(
            'div',
            null,
            React.createElement(SignatureTabs, {
                idPrefix: 'inspector',
                ariaLabel: 'Inspector tabs',
                mode: 'tabs',
                variant: 'underline',
                activeId: 'tree',
                items: [
                    { id: 'history', label: 'Steps', icon: React.createElement(HistoryIcon), badge: 4 },
                    { id: 'tree', label: 'Model Parts', icon: React.createElement(TreeIcon) },
                    { id: 'locked', label: 'Locked', disabled: true }
                ]
            }),
            React.createElement(
                SignatureTabPanel,
                { tabId: 'tree', activeId: 'tree', idPrefix: 'inspector', className: 'tree-body' },
                React.createElement('span', null, 'Parts content')
            ),
            React.createElement(
                SignatureTabPanel,
                { tabId: 'history', activeId: 'tree', idPrefix: 'inspector' },
                React.createElement('span', null, 'History content')
            )
        )
    )

    assert.ok(tabsHtml.includes('role="tablist"'))
    assert.ok(tabsHtml.includes('aria-orientation="horizontal"'))
    assert.ok(tabsHtml.includes(`id="${getSignatureTabId('inspector', 'tree')}"`))
    assert.ok(tabsHtml.includes(`aria-controls="${getSignatureTabPanelId('inspector', 'tree')}"`))
    assert.ok(tabsHtml.includes('aria-selected="true"'))
    assert.ok(tabsHtml.includes('tabindex="0"'))
    assert.ok(tabsHtml.includes('tabindex="-1"'))
    assert.ok(tabsHtml.includes('role="tabpanel"'))
    assert.ok(tabsHtml.includes(`id="${getSignatureTabPanelId('inspector', 'tree')}"`))
    assert.ok(tabsHtml.includes(`aria-labelledby="${getSignatureTabId('inspector', 'tree')}"`))
    assert.ok(tabsHtml.includes('Parts content'))
    assert.equal(tabsHtml.includes('History content'), false)

    const segmentedHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(SignatureTabs, {
            idPrefix: 'slot',
            ariaLabel: 'Target slot',
            mode: 'tabs',
            variant: 'segmented',
            activeId: 'a',
            items: [
                { id: 'a', label: 'Pick A', tone: 'focus', done: true },
                { id: 'b', label: 'Pick B', tone: 'primary' }
            ]
        })
    )
    assert.ok(segmentedHtml.includes('sig-tabs--segmented'))
    assert.ok(segmentedHtml.includes('sig-tabs--overflow-stretch'))
    assert.ok(segmentedHtml.includes('sig-tab--tone-focus'))
    assert.ok(segmentedHtml.includes('sig-tab--tone-primary'))
    assert.ok(segmentedHtml.includes('is-done'))

    const filterHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(SignatureTabs, {
            idPrefix: 'cat',
            ariaLabel: 'Brick categories',
            mode: 'filter',
            variant: 'pill',
            activeId: 'all',
            items: [
                { id: 'all', label: 'All' },
                { id: 'brick', label: 'Bricks' }
            ]
        })
    )
    assert.ok(filterHtml.includes('role="group"'))
    assert.equal(filterHtml.includes('role="tablist"'), false)
    assert.ok(filterHtml.includes('aria-pressed="true"'))
    assert.ok(filterHtml.includes('aria-pressed="false"'))

    const navHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(
            StaticRouter,
            { location: '/products/p1/issues#model' },
            React.createElement(SignatureTabs, {
                idPrefix: 'footer',
                ariaLabel: 'View switcher',
                mode: 'nav',
                variant: 'bottom-bar',
                items: [
                    { id: 'list', label: 'List', href: '/products/p1/issues', active: false },
                    { id: 'model', label: '3D Model', href: '/products/p1/issues#model', active: true }
                ]
            })
        )
    )
    assert.ok(navHtml.includes('<nav class="sig-tabs sig-tabs--bottom-bar'))
    assert.ok(navHtml.includes('href="/products/p1/issues#model"'))
    assert.ok(navHtml.includes('aria-current="page"'))

    const railHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(SignatureTabs, {
            idPrefix: 'rail',
            ariaLabel: 'Workspace rail',
            mode: 'nav',
            variant: 'rail',
            items: [
                { id: 'models', label: 'Models', href: '/products/p1/versions', active: true }
            ]
        })
    )
    assert.ok(railHtml.includes('sig-tabs--rail'))
    assert.ok(railHtml.includes('sig-tabs--vertical'))
})

test('SignatureSidebar and BorderLayout: support anti-stacking header, subcomponents, size presets, and compact tokens', () => {
    const tabsOnlyHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(
            SignatureSidebar,
            {
                side: 'left',
                mode: 'docked',
                size: 'wide',
                tone: 'focus',
                ariaLabel: 'Inspector sidebar',
                tabs: [
                    { id: 'history', label: 'Steps' },
                    { id: 'tree', label: 'Model Parts' }
                ],
                activeTab: 'history',
                tabsAriaLabel: 'Inspector tabs',
                tabsIdPrefix: 'sb-insp',
                onClose: () => {},
                bodyScrollable: false
            },
            React.createElement('div', null, 'Body')
        )
    )
    assert.ok(tabsOnlyHtml.includes('sig-sidebar--side-left'))
    assert.ok(tabsOnlyHtml.includes('sig-sidebar--size-wide'))
    assert.ok(tabsOnlyHtml.includes('sig-sidebar--tone-focus'))
    assert.ok(tabsOnlyHtml.includes('sig-sidebar-header--tabs-only'))
    assert.ok(tabsOnlyHtml.includes('sig-sidebar-close-btn'))
    assert.ok(tabsOnlyHtml.includes('sig-sidebar-body is-fixed'))

    const titledHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(
            SignatureSidebar,
            {
                side: 'right',
                mode: 'floating',
                size: 'compact',
                passthrough: true,
                ariaLabel: 'Bricks palette',
                title: 'Bricks',
                titleIcon: React.createElement(PartIcon),
                subHeader: React.createElement(SignatureSidebarSearch, {
                    value: '2x4',
                    onChange: () => {},
                    placeholder: 'Search bricks...'
                }),
                footerHint: 'Drag onto mat',
                onClose: () => {},
                onMinimizeToggle: () => {},
                minimized: false
            },
            React.createElement(
                SignatureSidebarSection,
                { title: 'Group A', badge: 3, collapsible: true, defaultOpen: true },
                React.createElement(SignatureSidebarEmpty, { title: 'Empty here', description: 'Try clearing filter' })
            )
        )
    )
    assert.ok(titledHtml.includes('<h3>Bricks</h3>'))
    assert.ok(titledHtml.includes('sig-sidebar--mode-floating'))
    assert.ok(titledHtml.includes('sig-sidebar--size-compact'))
    assert.ok(titledHtml.includes('is-passthrough'))
    assert.ok(titledHtml.includes('sig-sidebar-search-clear'))
    assert.ok(titledHtml.includes('aria-expanded="true"'))
    assert.ok(titledHtml.includes('sig-sidebar-empty-title'))
    assert.ok(titledHtml.includes('Drag onto mat'))

    const closedHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(
            SignatureSidebar,
            { side: 'left', mode: 'floating', open: false, ariaLabel: 'Closed' },
            React.createElement('div', null, 'Hidden')
        )
    )
    assert.equal(closedHtml, '')

    const keptClosedHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(
            SignatureSidebar,
            { side: 'left', mode: 'docked', open: false, keepMounted: true, ariaLabel: 'Docked closed' },
            React.createElement('div', null, 'Kept')
        )
    )
    assert.ok(keptClosedHtml.includes('aria-hidden="true"'))
    assert.ok(keptClosedHtml.includes('is-closed'))

    const layoutWideHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(
            BorderLayout,
            {
                leftSize: 'wide',
                rightSize: 'compact',
                leftSidebar: React.createElement('div', null, 'L'),
                rightSidebar: React.createElement('div', null, 'R'),
                children: React.createElement('div', null, 'C')
            }
        )
    )
    assert.ok(layoutWideHtml.includes('border-layout-sidebar border-layout-left open size-wide'))
    assert.ok(layoutWideHtml.includes('border-layout-sidebar border-layout-right open size-compact'))

    const tabsCss = resolveFrontendSrcFile('styles', 'components', 'signature-tabs.css')
    const sidebarCss = resolveFrontendSrcFile('styles', 'components', 'signature-sidebar.css')
    assert.match(tabsCss, /max-width:\s*1023px[^@]*\.sig-tab\s*\{[^}]*min-height:\s*44px;\s*\n\s*min-width:\s*44px;/s)
    assert.ok(sidebarCss.includes('overflow: visible;'))
})
