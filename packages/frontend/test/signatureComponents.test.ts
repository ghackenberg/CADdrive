import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as path from 'node:path'
import test from 'node:test'

import * as React from 'react'
import * as ReactDOMServer from 'react-dom/server'
import { StaticRouter } from 'react-router-dom'
import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from 'three'

import { createFpvDroneUvrDocument, parseUvrModel } from 'productboard-ldraw'

import type { EditorDrawerTab } from '../src/scripts/components/editor/HistoryTreeDrawer'
import { PartPaletteDrawer } from '../src/scripts/components/editor/PartPaletteDrawer'
import { BurndownIcon, ChevronLeftIcon, ChevronRightIcon, HistoryIcon, PartIcon, ResetCameraIcon, ResetGridIcon, RotateIcon, TreeIcon, WorkloadIcon } from '../src/scripts/components/icons/EditorIcons'
import { BorderLayout } from '../src/scripts/components/layout/BorderLayout'
import {
    SignatureSidebar,
    SignatureSidebarEmpty,
    SignatureSidebarSearch,
    SignatureSidebarSection,
    type SignatureSidebarTab
} from '../src/scripts/components/layout/SignatureSidebar'
import { ProductFooter } from '../src/scripts/components/snippets/ProductFooter'
import {
    getSignatureTabId,
    getSignatureTabPanelId,
    SignatureTabPanel,
    SignatureTabs
} from '../src/scripts/components/tabs/SignatureTabs'
import { UvrEditorPanel } from '../src/scripts/components/uvr/UvrEditorPanel'
import type { EditorSlotBridge } from '../src/scripts/components/views/ProductVersionEditor'
import { DisplayLocationContext } from '../src/scripts/contexts/DisplayLocation'
import { collectModelColorCodes } from '../src/scripts/functions/editor'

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
                    { id: 'tree', label: 'Parts', icon: React.createElement(TreeIcon) },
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
                    { id: 'history', label: 'Steps', icon: React.createElement(HistoryIcon) },
                    { id: 'tree', label: 'Parts', icon: React.createElement(TreeIcon) }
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
    assert.ok(tabsOnlyHtml.includes('sig-tabs--segmented'))
    assert.ok(tabsOnlyHtml.includes('sig-tabs--size-sm'))
    assert.ok(tabsOnlyHtml.includes('class="sig-tab-icon"'))

    const underlineTabsHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(
            SignatureSidebar,
            {
                side: 'left',
                mode: 'docked',
                ariaLabel: 'Underline sidebar',
                tabs: [
                    { id: 'a', label: 'A', icon: React.createElement(PartIcon) },
                    { id: 'b', label: 'B', icon: React.createElement(TreeIcon) }
                ],
                activeTab: 'a',
                tabsAriaLabel: 'Underline tabs',
                tabsIdPrefix: 'sb-underline',
                tabsVariant: 'underline',
                tabsSize: 'md'
            },
            React.createElement('div', null, 'Body')
        )
    )
    assert.ok(underlineTabsHtml.includes('sig-tabs--underline'))
    assert.ok(underlineTabsHtml.includes('sig-tabs--size-md'))
    assert.ok(underlineTabsHtml.includes('class="sig-tab-icon"'))
    assert.equal(underlineTabsHtml.includes('sig-tabs--segmented'), false)

    // TypeScript contract: sidebar & editor drawer tabs require an icon
    // @ts-expect-error SignatureSidebarTab requires icon
    const missingSidebarTabIcon: SignatureSidebarTab = { id: 'missing-sidebar', label: 'Missing' }
    assert.equal(missingSidebarTabIcon.id, 'missing-sidebar')
    // @ts-expect-error EditorDrawerTab requires icon
    const missingDrawerTabIcon: EditorDrawerTab = { id: 'missing-drawer', label: 'Missing', render: () => null }
    assert.equal(missingDrawerTabIcon.id, 'missing-drawer')

    const planningIconsHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(
            'div',
            null,
            React.createElement(BurndownIcon),
            React.createElement(WorkloadIcon)
        )
    )
    assert.ok(planningIconsHtml.includes('class="icon editor-icon"'))

    const resetGridSvg = ReactDOMServer.renderToStaticMarkup(React.createElement(ResetGridIcon))
    const resetCameraSvg = ReactDOMServer.renderToStaticMarkup(React.createElement(ResetCameraIcon))
    const rotateSvg = ReactDOMServer.renderToStaticMarkup(React.createElement(RotateIcon))
    assert.ok(resetGridSvg.includes('class="icon editor-icon"'))
    assert.ok(resetGridSvg.includes('stroke="currentColor"'))
    assert.notEqual(resetGridSvg, resetCameraSvg)
    assert.notEqual(resetGridSvg, rotateSvg)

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
                leftExpanded: true,
                rightExpanded: true,
                leftSidebar: React.createElement('div', null, 'L'),
                rightSidebar: React.createElement('div', null, 'R'),
                children: React.createElement('div', null, 'C')
            }
        )
    )
    assert.ok(layoutWideHtml.includes('border-layout-sidebar border-layout-left open size-wide is-expanded'))
    assert.ok(layoutWideHtml.includes('border-layout-sidebar border-layout-right open size-compact is-expanded'))

    const chevronLeftSvg = ReactDOMServer.renderToStaticMarkup(React.createElement(ChevronLeftIcon))
    const chevronRightSvg = ReactDOMServer.renderToStaticMarkup(React.createElement(ChevronRightIcon))
    const leftCollapsedHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(SignatureSidebar, {
            side: 'left',
            ariaLabel: 'Left expandable',
            title: 'Left',
            expanded: false,
            onExpandToggle: () => {}
        })
    )
    assert.equal(leftCollapsedHtml.includes('sig-sidebar is-expanded'), false)
    assert.ok(leftCollapsedHtml.includes('sig-sidebar-icon-btn sig-sidebar-expand-btn'))
    assert.ok(leftCollapsedHtml.includes('aria-expanded="false"'))
    assert.ok(leftCollapsedHtml.includes(chevronRightSvg))
    assert.equal(leftCollapsedHtml.includes(chevronLeftSvg), false)

    const leftExpandedHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(SignatureSidebar, {
            side: 'left',
            ariaLabel: 'Left expanded',
            title: 'Left',
            expanded: true,
            onExpandToggle: () => {}
        })
    )
    assert.ok(leftExpandedHtml.includes('is-expanded'))
    assert.ok(leftExpandedHtml.includes('sig-sidebar-expand-btn is-active'))
    assert.ok(leftExpandedHtml.includes('aria-expanded="true"'))
    assert.ok(leftExpandedHtml.includes(chevronLeftSvg))
    assert.equal(leftExpandedHtml.includes(chevronRightSvg), false)

    const rightCollapsedHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(SignatureSidebar, {
            side: 'right',
            ariaLabel: 'Right expandable',
            title: 'Right',
            expanded: false,
            onExpandToggle: () => {},
            expandButtonClassName: 'custom-expand-btn'
        })
    )
    assert.ok(rightCollapsedHtml.includes('sig-sidebar-icon-btn sig-sidebar-expand-btn custom-expand-btn'))
    assert.ok(rightCollapsedHtml.includes('aria-expanded="false"'))
    assert.ok(rightCollapsedHtml.includes(chevronLeftSvg))
    assert.equal(rightCollapsedHtml.includes(chevronRightSvg), false)

    const rightExpandedHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(SignatureSidebar, {
            side: 'right',
            ariaLabel: 'Right expanded',
            title: 'Right',
            expanded: true,
            onExpandToggle: () => {},
            expandButtonClassName: 'custom-expand-btn'
        })
    )
    assert.ok(rightExpandedHtml.includes('sig-sidebar-icon-btn sig-sidebar-expand-btn is-active custom-expand-btn'))
    assert.ok(rightExpandedHtml.includes('aria-expanded="true"'))
    assert.ok(rightExpandedHtml.includes(chevronRightSvg))
    assert.equal(rightExpandedHtml.includes(chevronLeftSvg), false)

    const tabsCss = resolveFrontendSrcFile('styles', 'components', 'signature-tabs.css')
    const sidebarCss = resolveFrontendSrcFile('styles', 'components', 'signature-sidebar.css')
    const borderLayoutCss = resolveFrontendSrcFile('styles', 'widgets', 'BorderLayout.css')
    const toolbarCss = resolveFrontendSrcFile('styles', 'components', 'toolbar.css')
    assert.match(tabsCss, /max-width:\s*1023px[^@]*\.sig-tab\s*\{[^}]*min-height:\s*44px;\s*\n\s*min-width:\s*44px;/s)
    assert.ok(tabsCss.includes('.sig-tabs--segmented.sig-tabs--overflow-scroll .sig-tab'))
    assert.ok(tabsCss.includes('.sig-tabs--segmented .sig-tab:hover:not(:disabled):not(.is-disabled):not(.is-active):not(.is-done)'))
    assert.ok(tabsCss.includes('.sig-tabs--segmented .sig-tab.is-done:not(.is-active)'))
    assert.match(tabsCss, /\.app-toolbar\s+\.sig-tabs--segmented,\s*\nmain\.view\.border-layout\s+>\s+footer\.border-layout-bottom\s+\.sig-tabs--segmented,\s*\n\.sig-sidebar-header\s+\.sig-tabs--segmented\s*\{[^}]*height:\s*2\.25rem;\s*\n\s*min-height:\s*2\.25rem;/s)
    assert.match(tabsCss, /\.app-toolbar\s+\.sig-tabs--segmented\s+\.sig-tab,\s*\nmain\.view\.border-layout\s+>\s+footer\.border-layout-bottom\s+\.sig-tabs--segmented\s+\.sig-tab,\s*\n\.sig-sidebar-header\s+\.sig-tabs--segmented\s+\.sig-tab\s*\{[^}]*min-height:\s*0;\s*\n\s*height:\s*100%;/s)
    assert.match(tabsCss, /\.sig-sidebar-header\s+\.sig-tabs--underline,\s*\n\.sig-sidebar-header\s+\.sig-tabs--pill\s*\{[^}]*height:\s*2\.25rem;\s*\n\s*min-height:\s*2\.25rem;/s)
    assert.match(tabsCss, /\.sig-sidebar-header\s+\.sig-tabs--underline\s+\.sig-tab,\s*\n\.sig-sidebar-header\s+\.sig-tabs--pill\s+\.sig-tab\s*\{[^}]*min-height:\s*0;\s*\n\s*height:\s*100%;/s)
    assert.match(tabsCss, /max-width:\s*1023px[^@]*\.app-toolbar\s+\.sig-tabs--segmented,\s*\n\s*main\.view\.border-layout\s+>\s+footer\.border-layout-bottom\s+\.sig-tabs--segmented,\s*\n\s*\.sig-sidebar-header\s+\.sig-tabs--segmented,\s*\n\s*\.sig-sidebar-header\s+\.sig-tabs--underline,\s*\n\s*\.sig-sidebar-header\s+\.sig-tabs--pill\s*\{[^}]*height:\s*44px;\s*\n\s*min-height:\s*44px;/s)
    assert.match(tabsCss, /max-width:\s*1023px[^@]*\.sig-sidebar-header\s+\.sig-tabs--segmented\s+\.sig-tab,\s*\n\s*\.sig-sidebar-header\s+\.sig-tabs--underline\s+\.sig-tab,\s*\n\s*\.sig-sidebar-header\s+\.sig-tabs--pill\s+\.sig-tab\s*\{[^}]*min-height:\s*0;\s*\n\s*height:\s*100%;/s)
    assert.match(toolbarCss, /\.app-toolbar\s*\{[^}]*min-height:\s*calc\(2\.25rem \+ var\(--space-lg\) \+ 1px\);/s)
    assert.match(sidebarCss, /\.sig-sidebar-header\s*\{[^}]*flex-wrap:\s*nowrap;\s*\n\s*align-items:\s*center;[^}]*height:\s*calc\(2\.25rem \+ var\(--space-lg\) \+ 1px\);\s*\n\s*min-height:\s*calc\(2\.25rem \+ var\(--space-lg\) \+ 1px\);\s*\n\s*padding:\s*var\(--space-sm\) var\(--space-lg\);/s)
    assert.match(sidebarCss, /\.sig-sidebar-header--tabs-only\s*\{[^}]*padding:\s*var\(--space-sm\);/s)
    assert.match(sidebarCss, /\.sig-sidebar-icon-btn\s*\{[^}]*min-width:\s*2\.25rem;\s*\n\s*height:\s*2\.25rem;\s*\n\s*min-height:\s*2\.25rem;/s)
    assert.match(sidebarCss, /max-width:\s*1023px[^@]*\.sig-sidebar-header\s*\{[^}]*height:\s*calc\(44px \+ var\(--space-lg\) \+ 1px\);\s*\n\s*min-height:\s*calc\(44px \+ var\(--space-lg\) \+ 1px\);\s*\n\s*padding:\s*var\(--space-sm\);/s)
    assert.match(sidebarCss, /max-width:\s*1023px[^@]*\.sig-sidebar-icon-btn\s*\{[^}]*height:\s*44px;/s)
    assert.match(
        tabsCss,
        /\.sig-tab-badge\s*\{[^}]*border:\s*1px solid var\(--ink-muted\);[^}]*background-color:\s*var\(--surface-card\);[^}]*color:\s*var\(--ink-label\);/s
    )
    assert.match(
        tabsCss,
        /\.sig-tab:hover:not\(:disabled\):not\(\.is-disabled\):not\(\.is-active\)\s+\.sig-tab-badge\s*\{[^}]*border-color:\s*var\(--ink-secondary\);[^}]*color:\s*var\(--ink-strong\);/s
    )
    assert.match(
        tabsCss,
        /\.sig-tab\.is-active\s+\.sig-tab-badge\s*\{[^}]*background-color:\s*var\(--accent-info-bg-hover\);[^}]*border-color:\s*var\(--accent-info-ink\);[^}]*color:\s*var\(--accent-info-ink\);/s
    )
    assert.ok(sidebarCss.includes('overflow: visible;'))
    assert.match(sidebarCss, /\.sig-sidebar-tabs-bar\s*\{[^}]*padding:\s*var\(--space-sm\);/s)
    assert.match(sidebarCss, /\.sig-sidebar-header-tabs\s*\{[^}]*flex:\s*0 1 auto;[^}]*min-width:\s*0;[^}]*max-width:\s*100%;/s)
    assert.match(tabsCss, /\.sig-sidebar-header\s+\.sig-tabs,\s*\n\.sig-sidebar-tabs-bar\s+\.sig-tabs\s*\{[^}]*width:\s*fit-content;\s*\n\s*max-width:\s*100%;/s)
    assert.match(tabsCss, /\.sig-sidebar-header\s+\.sig-tabs--segmented\.sig-tabs--overflow-scroll\s+\.sig-tab,\s*\n\.sig-sidebar-tabs-bar\s+\.sig-tabs--segmented\.sig-tabs--overflow-scroll\s+\.sig-tab\s*\{[^}]*flex:\s*0 0 auto;/s)
    assert.match(sidebarCss, /\.sig-sidebar\.is-expanded\s*\{[^}]*--sig-sidebar-width:\s*clamp\(28rem,\s*38vw,\s*42rem\);/s)
    assert.match(sidebarCss, /\.sig-sidebar-expand-btn\.is-active\s*\{[^}]*background-color:\s*var\(--accent-info-bg\);/s)
    assert.match(sidebarCss, /max-width:\s*1023px[^@]*\.sig-sidebar-expand-btn\s*\{[^}]*display:\s*none;/s)
    assert.ok(borderLayoutCss.includes('main.view.border-layout:not(.product-split-view) > .border-layout-middle > aside.border-layout-sidebar.open.is-expanded'))
    assert.ok(borderLayoutCss.includes('main.view.border-layout:not(.product-split-view) > .border-layout-middle > aside.border-layout-sidebar.open:has(> .border-layout-sidebar-inner > .sig-sidebar.is-expanded)'))
    assert.match(borderLayoutCss, /max-width:\s*1023px[^@]*aside\.border-layout-sidebar\.open:has\([^)]*\.sig-sidebar\.is-expanded\)\s*\{[^}]*width:\s*min\(22rem,\s*86vw\);/s)
    assert.match(borderLayoutCss, /max-height:\s*500px\)\s*and\s*\(orientation:\s*landscape\)[^@]*aside\.border-layout-sidebar\.open:has\([^)]*\.sig-sidebar\.is-expanded\)\s*\{[^}]*width:\s*min\(20rem,\s*62vw\);/s)
})

test('ProductFooter renders bottom-bar SignatureTabs with real hash hrefs, active state, and deep-link replace semantics', () => {
    const footerItems = [
        { text: 'Models view', image: '/img/version.png', hash: '' },
        { text: '3D focus', image: '/img/part.png', hash: '#model' }
    ]

    const listActiveHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(
            StaticRouter,
            { location: '/products/p1/versions?tab=open' },
            React.createElement(
                DisplayLocationContext.Provider,
                { value: { pathname: '/products/p1/versions', search: '?tab=open', hash: '', state: undefined } },
                React.createElement(ProductFooter, { items: footerItems })
            )
        )
    )
    assert.ok(listActiveHtml.includes('<footer class="page">'))
    assert.ok(listActiveHtml.includes('sig-tabs sig-tabs--bottom-bar sig-tabs--mode-nav'))
    assert.ok(listActiveHtml.includes('aria-label="View switcher"'))
    assert.ok(listActiveHtml.includes('href="/products/p1/versions?tab=open"'))
    assert.ok(listActiveHtml.includes('href="/products/p1/versions?tab=open#model"'))
    assert.match(listActiveHtml, /id="product-footer-tab-base-0"[^>]*class="[^"]*is-active active[^"]*"[^>]*aria-current="page"/)
    assert.equal(listActiveHtml.includes('id="product-footer-tab--model"[^>]*aria-current="page"'), false)

    const modelActiveHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(
            StaticRouter,
            { location: '/products/p1/versions?tab=open#model' },
            React.createElement(
                DisplayLocationContext.Provider,
                { value: { pathname: '/products/p1/versions', search: '?tab=open', hash: '#model', state: undefined } },
                React.createElement(ProductFooter, { items: footerItems })
            )
        )
    )
    assert.match(modelActiveHtml, /id="product-footer-tab--model"[^>]*class="[^"]*is-active active[^"]*"[^>]*aria-current="page"/)
    assert.equal(/id="product-footer-tab-base-0"[^>]*aria-current="page"/.test(modelActiveHtml), false)

    const footerSrc = resolveFrontendSrcFile('scripts', 'components', 'snippets', 'ProductFooter.tsx')
    assert.equal(footerSrc.includes('goBack'), false)
    assert.ok(footerSrc.includes('await replace(baseUrl)'))
})

test('Signature rollout contracts hold across B1 (Editor), B2 (Compare/Merge), and B3 (Navigation/Split/3D)', () => {
    // B1: Editor drawers, UVR tabs, and FEM simulation groups
    const historyDrawerSrc = resolveFrontendSrcFile('scripts', 'components', 'editor', 'HistoryTreeDrawer.tsx')
    assert.ok(historyDrawerSrc.includes('<SignatureSidebar'))
    assert.ok(historyDrawerSrc.includes('<SignatureTabPanel'))
    assert.ok(historyDrawerSrc.includes('<SignatureSidebarEmpty'))
    assert.ok(historyDrawerSrc.includes("label: 'Parts'"))
    assert.ok(historyDrawerSrc.includes("ariaLabel='Steps and parts'"))
    assert.ok(historyDrawerSrc.includes('expanded={!embeddedInSheet && effectiveExpanded}'))
    assert.ok(historyDrawerSrc.includes('onExpandToggle={embeddedInSheet ? undefined : handleToggleExpanded}'))

    const editorToolbarSrc = resolveFrontendSrcFile('scripts', 'components', 'editor', 'EditorToolbar.tsx')
    assert.ok(editorToolbarSrc.includes("title='Toggle Steps & Parts drawer'"))
    assert.ok(editorToolbarSrc.includes("ariaLabel='Toggle Steps & Parts drawer'"))
    assert.ok(editorToolbarSrc.includes('<ResetGridIcon/>'))
    assert.ok(editorToolbarSrc.includes("title='Reset insertion grid to level 0'"))
    assert.ok(editorToolbarSrc.includes("ariaLabel='Reset insertion grid to level 0'"))
    assert.equal(editorToolbarSrc.includes('JumpUpIcon'), false)
    assert.equal(editorToolbarSrc.includes('JumpDownIcon'), false)
    assert.equal(editorToolbarSrc.includes('onJumpGridUp'), false)
    assert.equal(editorToolbarSrc.includes('onJumpGridDown'), false)

    const editorViewSrc = resolveFrontendSrcFile('scripts', 'components', 'views', 'ProductVersionEditor.tsx')
    assert.ok(editorViewSrc.includes('onResetGrid={() => setGridHeight(0)}'))
    assert.equal(editorViewSrc.includes('onJumpGridUp'), false)
    assert.equal(editorViewSrc.includes('onJumpGridDown'), false)
    assert.ok(editorViewSrc.includes("leftAriaLabel='Steps and parts sidebar'"))
    assert.ok(editorViewSrc.includes('onToggleDrawerExpanded={handleToggleHistoryExpanded}'))
    assert.ok(editorViewSrc.includes('isExpanded={isPaletteExpanded}'))
    assert.ok(editorViewSrc.includes('leftExpanded={Boolean(slotBundle?.isDrawerExpanded ?? localHistoryExpanded)}'))
    assert.ok(editorViewSrc.includes('rightExpanded={isPaletteExpanded}'))

    const partPaletteSrc = resolveFrontendSrcFile('scripts', 'components', 'editor', 'PartPaletteDrawer.tsx')
    assert.ok(partPaletteSrc.includes('<SignatureSidebar'))
    assert.ok(partPaletteSrc.includes('expanded={!embeddedInSheet && isExpanded}'))
    assert.ok(partPaletteSrc.includes('onExpandToggle={embeddedInSheet ? undefined : onToggleExpanded}'))
    assert.ok(partPaletteSrc.includes('<SignatureSidebarSearch'))
    assert.ok(partPaletteSrc.includes('<SignatureTabs'))
    assert.ok(partPaletteSrc.includes('<SignatureTabPanel'))
    assert.ok(partPaletteSrc.includes("idPrefix='editor-palette'"))
    assert.ok(partPaletteSrc.includes("className='editor-palette-colors'"))
    assert.ok(partPaletteSrc.includes("variant='segmented'"))
    assert.equal(partPaletteSrc.includes("variant='pill'"), false)
    assert.ok(partPaletteSrc.includes('<SignatureSidebarEmpty'))
    assert.ok(partPaletteSrc.includes('headerActions={extraHeaderSlot}'))
    assert.equal(editorViewSrc.includes("historyTab === 'simulation'"), false)
    assert.ok(editorViewSrc.includes("activeResolvedPaletteTab === FEM_SIMULATION_TAB_ID ? 'wide' : 'standard'"))
    assert.equal(historyDrawerSrc.includes("resolvedTab === 'simulation'"), false)

    const simHistorySrc = resolveFrontendSrcFile('scripts', 'components', 'editor', 'SimulationHistoryList.tsx')
    assert.ok(simHistorySrc.includes('<SignatureTabs'))
    assert.ok(simHistorySrc.includes("idPrefix='fem-history-filter'"))
    assert.ok(simHistorySrc.includes("variant='segmented'"))
    assert.ok(simHistorySrc.includes("overflow='scroll'"))
    assert.equal(simHistorySrc.includes("variant='pill'"), false)

    const uvrEditorSrc = resolveFrontendSrcFile('scripts', 'components', 'uvr', 'UvrEditorPanel.tsx')
    assert.equal(uvrEditorSrc.includes('<SignatureTabs'), false)
    assert.ok(uvrEditorSrc.includes('<SignatureSidebarEmpty'))
    assert.ok(uvrEditorSrc.includes('uvr-variants-empty'))
    assert.ok(uvrEditorSrc.includes('uvr-variants-body'))
    assert.ok(uvrEditorSrc.includes('Named Variants'))
    assert.ok(uvrEditorSrc.includes('Save Variant'))
    assert.ok(uvrEditorSrc.includes('uvr-variant-list'))
    assert.ok(uvrEditorSrc.includes('uvr-variant-card'))
    assert.ok(uvrEditorSrc.includes('uvr-variant-thumb'))
    assert.ok(uvrEditorSrc.includes('useUvrVariantPreviews('))
    assert.equal(uvrEditorSrc.includes('renderCleanPreviewBlob'), false)
    const previewHookSrc = resolveFrontendSrcFile('scripts', 'hooks', 'useUvrVariantPreviews.ts')
    assert.ok(previewHookSrc.includes('renderCleanPreviewBlob'))
    assert.ok(previewHookSrc.includes('disposeReplayGroup'))
    assert.ok(previewHookSrc.includes('URL.revokeObjectURL'))
    assert.ok(uvrEditorSrc.includes('canSaveCurrentMix'))
    assert.ok(uvrEditorSrc.includes('uvr-inline-error'))
    assert.equal(uvrEditorSrc.includes('Compare A'), false)
    assert.equal(uvrEditorSrc.includes('Export .ldr'), false)
    assert.equal(uvrEditorSrc.includes('Export .uvl'), false)
    assert.equal(uvrEditorSrc.includes('Save Copy'), false)
    assert.equal(uvrEditorSrc.includes('Parts Used'), false)
    assert.equal(uvrEditorSrc.includes('uvr-expand-btn'), false)
    assert.equal(uvrEditorSrc.includes('<SignatureTabPanel'), false)
    assert.equal(uvrEditorSrc.includes('<SignatureSidebarSearch'), false)
    assert.equal(uvrEditorSrc.includes('<UvrFeatureTreeGraph'), false)
    assert.equal(uvrEditorSrc.includes('Compatibility Rules'), false)
    assert.equal(uvrEditorSrc.includes('Brick Groups'), false)
    assert.equal(uvrEditorSrc.includes('Ready Designs'), false)
    assert.equal(uvrEditorSrc.includes('Structure'), false)
    assert.equal(uvrEditorSrc.includes('Configure'), false)
    assert.equal(uvrEditorSrc.includes('Try FPV Drone Kit'), false)
    assert.equal(uvrEditorSrc.includes('Turn Current Build into Kit'), false)
    assert.equal(uvrEditorSrc.includes('Mix &amp; Match Variants'), false)
    assert.equal(uvrEditorSrc.includes('uvr-onboarding'), false)
    assert.equal(uvrEditorSrc.includes('uvr-cta-btn'), false)
    assert.equal(uvrEditorSrc.includes('createFpvDroneUvrDocument'), false)
    assert.equal(uvrEditorSrc.includes('wrapDocumentAsVariantKit'), false)

    const simulationSrc = resolveFrontendSrcFile('scripts', 'components', 'editor', 'SimulationPanel.tsx')
    assert.ok(simulationSrc.includes('<SignatureTabs'))
    assert.ok(simulationSrc.includes("mode='tabs'"))
    assert.ok(simulationSrc.includes("variant='segmented'"))
    assert.ok(simulationSrc.includes('<SignatureTabPanel'))
    assert.ok(simulationSrc.includes('<SignatureSidebarEmpty'))
    assert.ok(simulationSrc.includes("label: 'New Run'"))
    assert.ok(simulationSrc.includes("label: 'History'"))
    assert.ok(simulationSrc.includes("label: 'Simulations'"))
    assert.ok(simulationSrc.includes('Run Strength Test'))
    assert.ok(simulationSrc.includes("className='fem-gravity-segmented'"))
    assert.ok(simulationSrc.includes("idPrefix='fem-color-mode'"))
    assert.ok(simulationSrc.includes("className='fem-color-mode-group'"))
    assert.equal(simulationSrc.includes('fem-color-mode-btn'), false)
    assert.ok(simulationSrc.includes("role='group'"))
    assert.ok(simulationSrc.includes("aria-label='Gravity pull strength'"))
    assert.ok(simulationSrc.includes("aria-label='Top push weight'"))
    assert.equal(simulationSrc.includes('Will it hold?'), false)

    const editorCssSrc = resolveFrontendSrcFile('styles', 'views', 'ProductVersionEditor.css')
    assert.equal(editorCssSrc.includes('.fem-color-mode-btn'), false)
    assert.equal(editorCssSrc.includes('.uvr-expand-btn'), false)
    assert.ok(editorCssSrc.includes('main.view.product-version-editor .editor-palette-drawer.is-expanded:not(.docked):not(.embedded)'))
    assert.ok(editorCssSrc.includes('main.view.product-version-editor .fem-gravity-segmented'))
    assert.ok(editorCssSrc.includes('background: var(--surface-muted);'))
    assert.ok(editorCssSrc.includes('border-top: 3px solid var(--accent-warning);'))
    assert.match(editorCssSrc, /main\.view\.product-version-editor\s+\.fem-gravity-segment,[^}]*min-height:\s*2\.75rem;/s)

    // B2: Compare, Merge, and MergeCards keyboard/a11y parity
    const compareContentSrc = resolveFrontendSrcFile('scripts', 'components', 'views', 'ProductVersionCompareContent.tsx')
    assert.ok(compareContentSrc.includes('<SignatureSidebar'))
    assert.equal((compareContentSrc.match(/<SignatureSidebar\b/g) ?? []).length, 2)
    assert.ok(compareContentSrc.includes("side='left'"))
    assert.ok(compareContentSrc.includes("side='right'"))
    assert.ok(compareContentSrc.includes('<CompareModelTreeHeader'))
    assert.ok(compareContentSrc.includes('<CompareModelTreeBody'))
    assert.equal(compareContentSrc.includes('<CompareSyncToggle'), false)
    assert.ok(compareContentSrc.includes('<ProductVersionCompareModal'))
    assert.equal(/<ModelTreeDiff[\s>/]/.test(compareContentSrc), false)
    assert.equal(compareContentSrc.includes('<CompareOptionsPanel'), false)
    assert.equal(compareContentSrc.includes('subHeader={namedVariantsSubHeader}'), false)
    assert.equal(compareContentSrc.includes('compare-context-bar'), false)
    const compareRightStart = compareContentSrc.indexOf('const rightSidebar = (')
    const compareBottomStart = compareContentSrc.indexOf('const bottomBar = (')
    const compareReturnStart = compareContentSrc.indexOf('return (', compareBottomStart)
    const compareViewportStart = compareContentSrc.indexOf("<div className='compare-viewport'>", compareReturnStart)
    assert.ok(compareRightStart > -1 && compareBottomStart > compareRightStart && compareReturnStart > compareBottomStart && compareViewportStart > compareReturnStart)
    assert.equal(compareContentSrc.slice(compareRightStart, compareBottomStart).includes('<SignatureTabs'), false)
    const compareBottomSlice = compareContentSrc.slice(compareBottomStart, compareReturnStart)
    assert.equal(compareBottomSlice.includes('<SignatureTabs'), false)
    assert.equal(compareBottomSlice.includes('compare-display-mode'), false)
    const compareTopbarSlice = compareContentSrc.slice(compareReturnStart, compareViewportStart)
    assert.ok(compareTopbarSlice.includes('compare-viewport-topbar'))
    assert.ok(compareTopbarSlice.includes('<SignatureTabs'))
    assert.ok(compareTopbarSlice.includes("idPrefix='compare-display-mode'"))
    assert.equal(compareContentSrc.includes('<SignatureSidebarSearch'), false)
    assert.equal(compareContentSrc.includes('<SignatureSidebarEmpty'), false)
    assert.equal(compareContentSrc.includes('emptyFilteredMessage'), false)
    assert.equal(compareContentSrc.includes('No differences'), false)
    assert.ok(compareContentSrc.includes('expanded={!isCompact && leftExpanded}'))
    assert.ok(compareContentSrc.includes('leftExpanded={!isCompact && leftExpanded}'))
    assert.ok(compareContentSrc.includes('expanded={!isCompact && rightExpanded}'))
    assert.ok(compareContentSrc.includes('rightExpanded={!isCompact && rightExpanded}'))
    assert.ok(compareContentSrc.includes('closeLabel={`Close ${tagA} model tree`}'))
    assert.ok(compareContentSrc.includes('closeLabel={`Close ${tagB} model tree`}'))

    const comparePanelSrc = resolveFrontendSrcFile('scripts', 'components', 'compare', 'CompareModelTreePanel.tsx')
    assert.ok(comparePanelSrc.includes('<NamedVariantSelect'))
    assert.ok(comparePanelSrc.includes("classPrefix='compare-tree-variants'"))
    assert.ok(comparePanelSrc.includes('<ModelGraph'))
    assert.ok(comparePanelSrc.includes('treeAriaLabel={`Model tree ${versionLabel}`}'))
    assert.equal(comparePanelSrc.includes('COMPARE_VIEW_MODES'), false)
    assert.equal(comparePanelSrc.includes('CompareTreeDiffSummary'), false)
    assert.equal(comparePanelSrc.includes('compare-tree-diff-summary'), false)
    assert.equal(comparePanelSrc.includes('compare-tree-next-btn'), false)
    assert.equal(comparePanelSrc.includes('compare-tree-show-hidden-btn'), false)
    assert.equal(comparePanelSrc.includes('emptyFilteredMessage'), false)

    const compareSidebarCssSrc = resolveFrontendSrcFile('styles', 'views', 'ProductVersionCompare.css')
    assert.ok(compareSidebarCssSrc.includes('.compare-tree-variants-toolbar'))
    assert.ok(compareSidebarCssSrc.includes('.compare-tree-variants-select'))
    assert.equal(compareSidebarCssSrc.includes('.compare-tree-diff-summary'), false)
    assert.equal(compareSidebarCssSrc.includes('.compare-tree-next-btn'), false)
    assert.equal(compareSidebarCssSrc.includes('.compare-tree-show-hidden-btn'), false)
    assert.equal(compareSidebarCssSrc.includes('.compare-sync-toggle'), false)
    assert.equal(compareSidebarCssSrc.includes('.compare-sync-gap-badge'), false)
    assert.equal(compareSidebarCssSrc.includes('.compare-tree-unlinked-hint'), false)
    assert.ok(compareSidebarCssSrc.includes('.compare-diff-badge'))

    const mergeContentSrc = resolveFrontendSrcFile('scripts', 'components', 'views', 'ProductVersionMergeContent.tsx')
    assert.ok(mergeContentSrc.includes('<SignatureSidebar'))
    assert.ok(mergeContentSrc.includes('<SignatureTabs'))
    assert.ok(mergeContentSrc.includes('expanded={!isCompact && leftExpanded}'))
    assert.ok(mergeContentSrc.includes('expanded={!isCompact && rightExpanded}'))
    assert.ok(mergeContentSrc.includes('leftExpanded={!isCompact && leftExpanded}'))
    assert.ok(mergeContentSrc.includes('rightExpanded={!isCompact && rightExpanded}'))
    assert.ok(mergeContentSrc.includes("idPrefix='merge-display-mode'"))
    assert.equal(mergeContentSrc.includes("idPrefix='merge-color-mode'"), false)
    assert.ok(mergeContentSrc.includes("variant='segmented'"))
    assert.equal(mergeContentSrc.includes("variant='pill'"), false)
    assert.equal(mergeContentSrc.includes("tabClassName='merge-chip'"), false)
    assert.ok(mergeContentSrc.includes('merge-overlapping-lanes'))
    assert.ok(mergeContentSrc.includes('useOptionalHeaderWorkbench'))
    assert.ok(mergeContentSrc.includes('<CompareModelTreeHeader'))
    assert.ok(mergeContentSrc.includes('<CompareModelTreeBody'))

    const mergeCssSrc = resolveFrontendSrcFile('styles', 'views', 'ProductVersionMerge.css')
    assert.ok(mergeCssSrc.includes('.merge-chip:not(.sig-tab)'))

    const mergeTreeSrc = resolveFrontendSrcFile('scripts', 'components', 'merge', 'MergeResultTree.tsx')
    assert.ok(mergeTreeSrc.includes('aria-selected={isSelected}'))
    assert.ok(mergeTreeSrc.includes('aria-pressed={isSelected}'))
    const mergeCardsSrc = resolveFrontendSrcFile('scripts', 'components', 'merge', 'MergeCards.tsx')
    assert.ok(mergeCardsSrc.includes('aria-pressed={isSelected}'))

    // B3: Footer, ProductNav, Landscape Rails, FileView3D & CSS tokenization
    const footerSrc = resolveFrontendSrcFile('scripts', 'components', 'snippets', 'ProductFooter.tsx')
    assert.ok(footerSrc.includes('<SignatureTabs'))
    assert.ok(footerSrc.includes("variant='bottom-bar'"))

    const navTabsSrc = resolveFrontendSrcFile('scripts', 'components', 'layout', 'ProductNavTabsContent.tsx')
    assert.ok(navTabsSrc.includes('<SignatureTabs'))
    assert.ok(navTabsSrc.includes("variant='underline'"))
    assert.ok(navTabsSrc.includes("tone='accent-header'"))
    assert.ok(navTabsSrc.includes("containerAs='div'"))

    const productVersionSrc = resolveFrontendSrcFile('scripts', 'components', 'views', 'ProductVersion.tsx')
    assert.ok(productVersionSrc.includes('<SignatureTabs'))
    assert.ok(productVersionSrc.includes("idPrefix='models-rail'"))
    assert.ok(productVersionSrc.includes("variant='rail'"))
    assert.ok(productVersionSrc.includes("orientation='vertical'"))
    assert.equal(productVersionSrc.includes('NavLink'), false)

    const legacyVariantFiles = [
        ['scripts', 'components', 'views', 'ProductVersionVariant.tsx'],
        ['styles', 'views', 'ProductVersionVariant.css'],
        ['scripts', 'hooks', 'useVariantStudio.ts']
    ]
    for (const rel of legacyVariantFiles) {
        assert.equal(
            fs.existsSync(path.resolve(__dirname, '..', '..', '..', 'src', ...rel))
                || fs.existsSync(path.resolve(__dirname, '..', 'src', ...rel)),
            false,
            `Legacy file should be removed: ${rel.join('/')}`
        )
    }

    const productRouterSrc = resolveFrontendSrcFile('scripts', 'components', 'routers', 'Product.tsx')
    assert.ok(productRouterSrc.includes('path="/products/:productId/versions/:versionId/variants"'))
    assert.ok(productRouterSrc.includes("params.set('tab', 'tree')"))
    assert.ok(productRouterSrc.includes('component={ProductVersionEditorWithUvr}'))

    assert.equal(uvrEditorSrc.includes("idPrefix='uvr-mode'"), false)
    assert.equal(uvrEditorSrc.includes("idPrefix='uvr-display'"), false)
    assert.equal(uvrEditorSrc.includes("variant='segmented'"), false)
    assert.equal(uvrEditorSrc.includes('<SignatureSidebarSearch'), false)
    assert.equal(uvrEditorSrc.includes('<UvrFeatureTreeGraph'), false)

    const editorWithUvrSrc = resolveFrontendSrcFile('scripts', 'components', 'uvr', 'ProductVersionEditorWithUvr.tsx')
    assert.equal(editorWithUvrSrc.includes("id: 'variants'"), false)
    assert.equal(editorWithUvrSrc.includes('extraHistoryTabs'), false)
    assert.ok(editorWithUvrSrc.includes('useUvrVariantPreviews(currentUvr, resolvedTheme)'))
    assert.ok(editorWithUvrSrc.includes('onReparentParts: handleReparentParts'))
    assert.equal(editorWithUvrSrc.includes('showDesignRules'), false)
    assert.equal(editorWithUvrSrc.includes('onMoveSelectionToGroup:'), false)
    assert.equal(editorWithUvrSrc.includes('activeTierTab'), false)
    assert.equal(editorWithUvrSrc.includes('panelMode'), false)
    assert.equal(editorWithUvrSrc.includes('handleRevealInVariants'), false)
    assert.ok(editorWithUvrSrc.includes('handleMoveSelectionToGroup'))
    assert.ok(editorWithUvrSrc.includes('insertUvrHierarchyNode'))
    assert.ok(editorWithUvrSrc.includes('updateUvrGlobalConstraint'))
    assert.ok(editorWithUvrSrc.includes('upsertUvrConfiguration'))
    assert.ok(editorWithUvrSrc.includes('canSaveCurrentVariant'))
    assert.ok(editorWithUvrSrc.includes('onSaveCurrentVariant'))
    assert.ok(editorWithUvrSrc.includes('namedVariants'))
    assert.ok(editorWithUvrSrc.includes('selectedVariantId: uvrModel.isUvrModel ? matchingConfigId : undefined'))
    assert.ok(editorWithUvrSrc.includes('onSelectNamedVariant:'))
    assert.ok(editorWithUvrSrc.includes('setPreviewConfigId(findMatchingUvrConfigurationId(uvrModel, nextIds))'))
    assert.ok(editorWithUvrSrc.includes('sameFeatureSet(resolvedPreviewCfg.requiredFeatures, activeSelectedFeatureIds)'))
    assert.ok(editorWithUvrSrc.includes('isPreparingSaveRef'))
    assert.ok(editorWithUvrSrc.includes('onInsertNode: !bridge.isReadOnly ? handleInsertHierarchyNode : undefined'))
    assert.ok(editorWithUvrSrc.includes('applyModelGraphNodeUpdate'))
    assert.ok(editorWithUvrSrc.includes('applyModelGraphLocalConstraintUpdate'))
    assert.ok(editorWithUvrSrc.includes("request.scope === 'local'"))
    assert.ok(editorWithUvrSrc.includes('handleUpdateHierarchyNode'))
    assert.ok(editorWithUvrSrc.includes('onUpdateNode: !bridge.isReadOnly ? handleUpdateHierarchyNode : undefined'))
    const uvrStudioHelpersSrc = resolveFrontendSrcFile('scripts', 'functions', 'uvrStudioHelpers.ts')
    assert.ok(editorWithUvrSrc.includes('uvrFeatureOptions'))
    assert.ok(editorWithUvrSrc.includes('buildUvrFeatureOptions'))
    assert.ok(uvrStudioHelpersSrc.includes('groupLabel'))
    assert.ok(editorWithUvrSrc.includes('constraintViolations: validation?.violations'))
    assert.ok(editorWithUvrSrc.includes('onInsertConstraint: uvrModel.isUvrModel && !bridge.isReadOnly ? handleInsertConstraint : undefined'))
    assert.ok(editorWithUvrSrc.includes('onUpdateConstraint: uvrModel.isUvrModel && !bridge.isReadOnly ? handleUpdateConstraint : undefined'))
    assert.ok(editorWithUvrSrc.includes('onRemoveConstraint: uvrModel.isUvrModel && !bridge.isReadOnly ? handleRemoveConstraint : undefined'))
    assert.ok(editorWithUvrSrc.includes('onFocusFeature: uvrModel.isUvrModel ? handleFocusFeatureFromGraph : undefined'))
    assert.ok(editorWithUvrSrc.includes('bridge.revealInsertedNode'))
    assert.ok(editorWithUvrSrc.includes('bridge.selectPartById(partId)'))
    assert.match(editorWithUvrSrc, /const handleMakeBrickGroup = \(\) => \{[\s\S]*?bridge\.openInspectorTab\('tree'\)/)

    assert.ok(historyDrawerSrc.includes('onInsertNode'))
    assert.ok(historyDrawerSrc.includes('onUpdateNode'))
    assert.ok(historyDrawerSrc.includes('onUpdateNode={onUpdateNode}'))
    assert.ok(historyDrawerSrc.includes('(!readOnly && Boolean(onInsertNode))'))
    assert.ok(historyDrawerSrc.includes('revealInsertedNode?: ModelGraphRevealTarget | null'))
    assert.ok(historyDrawerSrc.includes('revealInsertedNode={revealInsertedNode}'))
    assert.ok(historyDrawerSrc.includes('isDrawerVisible={isOpen || embeddedInSheet}'))
    assert.ok(historyDrawerSrc.includes('uvrVariantSelectionEnabled={uvrVariantSelectionEnabled}'))
    assert.ok(historyDrawerSrc.includes('export interface NamedVariantOption'))
    assert.ok(historyDrawerSrc.includes('namedVariants?: ReadonlyArray<NamedVariantOption>'))
    assert.ok(historyDrawerSrc.includes('selectedVariantId?: string | null'))
    assert.ok(historyDrawerSrc.includes('onSelectNamedVariant?: (variantId: string) => void'))
    assert.ok(historyDrawerSrc.includes("subHeader={resolvedTab === 'tree' && uvrVariantSelectionEnabled ? partsVariantsToolbar : undefined}"))
    assert.ok(historyDrawerSrc.includes('<NamedVariantSelect'))
    assert.ok(historyDrawerSrc.includes("classPrefix='editor-parts-variants'"))
    const namedVariantSelectSrc = resolveFrontendSrcFile('scripts', 'components', 'compare', 'NamedVariantSelect.tsx')
    assert.ok(namedVariantSelectSrc.includes('`${classPrefix}-toolbar`'))
    assert.ok(namedVariantSelectSrc.includes('${classPrefix}-select'))
    assert.equal(namedVariantSelectSrc.includes('viewModes'), false)
    assert.equal(namedVariantSelectSrc.includes('Highlight changes'), false)
    assert.ok(historyDrawerSrc.includes('editor-parts-variants-save-btn'))
    assert.ok(historyDrawerSrc.includes('editor-parts-variants-delete-btn'))
    assert.ok(historyDrawerSrc.includes('<span>Save</span>'))
    assert.ok(historyDrawerSrc.includes('onDeleteNamedVariant?: (variantId: string) => Promise<void> | void'))
    assert.ok(historyDrawerSrc.includes('<ConfirmDialog'))
    assert.ok(historyDrawerSrc.includes('editor-save-variant-modal'))
    assert.ok(historyDrawerSrc.includes('<Modal'))
    assert.equal(historyDrawerSrc.includes('<span>Save as Named Variant</span>'), false)
    assert.equal(historyDrawerSrc.includes('editor-parts-variants-form'), false)
    assert.equal(historyDrawerSrc.includes("resolvedTab === 'variants'"), false)
    assert.equal(/<ModelGraph[\s\S]*?(canSaveCurrentVariant|onSaveCurrentVariant)[\s\S]*?\/>/.test(historyDrawerSrc), false)
    assert.ok(historyDrawerSrc.includes('onToggleFeatureSelection={onToggleFeatureSelection}'))
    assert.ok(historyDrawerSrc.includes('uvrFeatureOptions={uvrFeatureOptions}'))
    assert.ok(historyDrawerSrc.includes('constraintViolations={constraintViolations}'))
    assert.ok(historyDrawerSrc.includes('onInsertConstraint={onInsertConstraint}'))
    assert.ok(historyDrawerSrc.includes('onUpdateConstraint={onUpdateConstraint}'))
    assert.ok(historyDrawerSrc.includes('onRemoveConstraint={onRemoveConstraint}'))
    assert.ok(historyDrawerSrc.includes('onFocusFeature={onFocusFeature}'))

    const productVersionEditorSrc = resolveFrontendSrcFile('scripts', 'components', 'views', 'ProductVersionEditor.tsx')
    assert.ok(productVersionEditorSrc.includes("tab: rawTab === 'variants' ? 'tree' : rawTab"))
    assert.ok(productVersionEditorSrc.includes("leftSize='standard'"))
    assert.equal(productVersionEditorSrc.includes("historyTab === 'variants'"), false)
    assert.ok(productVersionEditorSrc.includes('insertUvrHierarchyNode'))
    assert.ok(productVersionEditorSrc.includes('handleDefaultInsertHierarchyNode'))
    assert.ok(productVersionEditorSrc.includes('handleDefaultUpdateHierarchyNode'))
    assert.ok(productVersionEditorSrc.includes('revealInsertedNode'))
    assert.ok(productVersionEditorSrc.includes('handleHistoryTabChange'))
    assert.ok(productVersionEditorSrc.includes('keepStageFocusOnCompact'))
    assert.ok(productVersionEditorSrc.includes('revealInsertedNode={revealedInsertedNode}'))
    assert.ok(productVersionEditorSrc.includes('onTabChange={handleHistoryTabChange}'))
    assert.ok(productVersionEditorSrc.includes('onUpdateNode={slotBundle?.onUpdateNode ?? (!isReadOnly ? handleDefaultUpdateHierarchyNode : undefined)}'))
    assert.ok(productVersionEditorSrc.includes('uvrFeatureOptions={slotBundle?.uvrFeatureOptions}'))
    assert.ok(productVersionEditorSrc.includes('constraintViolations={slotBundle?.constraintViolations}'))
    assert.ok(productVersionEditorSrc.includes('onInsertConstraint={slotBundle?.onInsertConstraint}'))
    assert.ok(productVersionEditorSrc.includes('onUpdateConstraint={slotBundle?.onUpdateConstraint}'))
    assert.ok(productVersionEditorSrc.includes('onRemoveConstraint={slotBundle?.onRemoveConstraint}'))
    assert.ok(productVersionEditorSrc.includes('onFocusFeature={slotBundle?.onFocusFeature}'))
    assert.ok(productVersionEditorSrc.includes('NamedVariantOption'))
    assert.ok(productVersionEditorSrc.includes('namedVariants?: ReadonlyArray<NamedVariantOption>'))
    assert.ok(productVersionEditorSrc.includes('selectedVariantId?: string | null'))
    assert.ok(productVersionEditorSrc.includes('onSelectNamedVariant?: (variantId: string) => void'))
    assert.ok(productVersionEditorSrc.includes('onDeleteNamedVariant?: (variantId: string) => Promise<void> | void'))
    assert.ok(productVersionEditorSrc.includes('namedVariants={slotBundle?.namedVariants}'))
    assert.ok(productVersionEditorSrc.includes('selectedVariantId={slotBundle?.selectedVariantId}'))
    assert.ok(productVersionEditorSrc.includes('onSelectNamedVariant={slotBundle?.onSelectNamedVariant}'))
    assert.ok(productVersionEditorSrc.includes('onDeleteNamedVariant={slotBundle?.onDeleteNamedVariant}'))

    const modelGraphSrc = resolveFrontendSrcFile('scripts', 'components', 'widgets', 'ModelGraph.tsx')
    assert.equal(modelGraphSrc.includes('model-graph-variants-btn'), false)
    assert.equal(modelGraphSrc.includes('model-graph-inline-btn'), false)
    assert.equal(modelGraphSrc.includes('model-graph-move-btn'), false)
    assert.equal(modelGraphSrc.includes('model-graph-move-menu'), false)
    assert.equal(modelGraphSrc.includes('model-graph-badge'), false)
    assert.equal(modelGraphSrc.includes('/src/images/types/'), false)
    assert.ok(modelGraphSrc.includes('model-graph-node-btn'))
    assert.ok(modelGraphSrc.includes('model-graph-type-icon'))
    assert.ok(modelGraphSrc.includes('choice-xor'))
    assert.ok(modelGraphSrc.includes('choice-or'))
    assert.ok(modelGraphSrc.includes('choice-mandatory'))
    assert.ok(modelGraphSrc.includes('choice-optional'))
    assert.ok(modelGraphSrc.includes('VariantXorIcon'))
    assert.ok(modelGraphSrc.includes('VariantOrIcon'))
    assert.ok(modelGraphSrc.includes('VariantOptionalIcon'))
    assert.ok(modelGraphSrc.includes('RequiresIcon'))
    assert.ok(modelGraphSrc.includes('ExcludesIcon'))
    assert.ok(modelGraphSrc.includes('ConstraintRow'))
    assert.ok(modelGraphSrc.includes('constraint-requires'))
    assert.ok(modelGraphSrc.includes('constraint-excludes'))
    assert.ok(modelGraphSrc.includes('constraint-formula'))
    assert.ok(modelGraphSrc.includes('MODEL_GRAPH_BRICK_DRAG_MIME'))
    assert.ok(modelGraphSrc.includes('is-drop-eligible'))
    assert.ok(modelGraphSrc.includes('is-drop-target'))
    assert.ok(modelGraphSrc.includes('is-dragging-node'))
    assert.equal(modelGraphSrc.includes('Show Design Rules'), false)
    assert.equal(modelGraphSrc.includes('emptyFilteredMessage'), false)
    assert.equal(modelGraphSrc.includes('model-graph-rules-toggle'), false)
    assert.equal(modelGraphSrc.includes('model-graph-add-trigger'), false)
    assert.equal(modelGraphSrc.includes('model-graph-selection-move-select'), false)
    assert.ok(modelGraphSrc.includes('MODEL_GRAPH_INSERT_NODE_OPTIONS'))
    assert.ok(modelGraphSrc.includes('getCompatibleInsertParents'))
    assert.ok(modelGraphSrc.includes('model-graph-row-add-btn'))
    assert.ok(modelGraphSrc.includes('<Modal'))
    assert.ok(modelGraphSrc.includes('ModelGraphInsertDialog'))
    assert.ok(modelGraphSrc.includes('model-graph-insert-modal'))
    assert.equal(modelGraphSrc.includes('model-graph-insert-composer'), false)
    assert.ok(modelGraphSrc.includes('PlusIcon'))
    assert.ok(modelGraphSrc.includes('model-graph-variant-selector'))
    assert.equal(modelGraphSrc.includes('model-graph-variant-mode-select'), false)
    assert.equal(modelGraphSrc.includes('model-graph-save-variant-btn'), false)
    assert.equal(modelGraphSrc.includes('model-graph-save-variant-form'), false)
    assert.equal(modelGraphSrc.includes('model-graph-toolbar'), false)
    assert.ok(modelGraphSrc.includes('is-variant-inactive'))
    assert.ok(modelGraphSrc.includes('ModelGraphFormulaBuilder'))
    assert.ok(modelGraphSrc.includes('validateFormulaBuilder'))
    assert.ok(modelGraphSrc.includes('canonicalizeFormulaExpression'))
    assert.ok(modelGraphSrc.includes('toReadableFormula'))
    assert.ok(modelGraphSrc.includes('model-graph-constraint-edit-btn'))
    assert.ok(modelGraphSrc.includes('model-graph-row-edit-btn'))
    assert.ok(modelGraphSrc.includes('model-graph-edit-type-badge'))
    assert.ok(modelGraphSrc.includes('model-graph-edit-group-logic'))
    assert.ok(modelGraphSrc.includes('model-graph-edit-rule-type'))
    assert.ok(modelGraphSrc.includes('applyModelGraphNodeUpdate'))
    assert.ok(modelGraphSrc.includes('applyModelGraphLocalConstraintUpdate'))
    assert.ok(modelGraphSrc.includes('onOpenEditLocalConstraint'))
    assert.equal(modelGraphSrc.includes('onFocusFeature?.(row.targetFeatureId)'), false)
    assert.ok(modelGraphSrc.includes("'Edit Node'"))
    assert.ok(modelGraphSrc.includes("'Save Changes'"))
    assert.ok(modelGraphSrc.includes('Edit Compatibility Rule'))
    assert.ok(modelGraphSrc.includes('ModelGraphRevealTarget'))
    assert.ok(modelGraphSrc.includes('pathsByPartId'))
    assert.ok(modelGraphSrc.includes('pathsBySubmodelName'))
    assert.ok(modelGraphSrc.includes('resolveRevealMatchingPaths'))
    assert.ok(modelGraphSrc.includes('collectRevealExpandKeys'))
    assert.ok(modelGraphSrc.includes('scrollIntoView'))

    const formulaBuilderSrc = resolveFrontendSrcFile('scripts', 'components', 'widgets', 'ModelGraphFormulaBuilder.tsx')
    assert.ok(formulaBuilderSrc.includes('model-graph-formula-tokens'))
    assert.ok(formulaBuilderSrc.includes("role='toolbar'"))
    assert.ok(formulaBuilderSrc.includes('aria-live'))
    assert.ok(formulaBuilderSrc.includes('model-graph-insert-formula'))

    const rootCss = resolveFrontendSrcFile('styles', 'root.css')
    assert.ok(rootCss.includes('@import url(./components/uvr-feature-tree.css);'))
    assert.equal(rootCss.includes('ProductVersionVariant.css'), false)

    const uvrTreeCss = resolveFrontendSrcFile('styles', 'components', 'uvr-feature-tree.css')
    assert.ok(uvrTreeCss.includes('.uvr-ft-graph'))
    assert.ok(uvrTreeCss.includes('.uvr-ft-card'))
    assert.ok(uvrTreeCss.includes('.uvr-ft-gate-bar'))
    assert.ok(editorCssSrc.includes('.uvr-editor-panel'))
    assert.equal(editorCssSrc.includes('.uvr-mode-panel'), false)
    assert.equal(editorCssSrc.includes('.uvr-onboarding'), false)
    assert.equal(editorCssSrc.includes('.uvr-cta-btn'), false)
    assert.ok(editorCssSrc.includes('.uvr-variants-body'))
    assert.ok(editorCssSrc.includes('.uvr-variants-empty'))
    assert.ok(editorCssSrc.includes('.uvr-variant-list'))
    assert.ok(editorCssSrc.includes('.uvr-variant-card'))
    assert.ok(editorCssSrc.includes('.uvr-variant-thumb'))
    assert.ok(editorCssSrc.includes('.uvr-variant-delete'))
    assert.ok(editorCssSrc.includes('.uvr-custom-mix-banner'))
    assert.ok(editorCssSrc.includes('.editor-parts-variants-toolbar'))
    assert.ok(editorCssSrc.includes('.editor-parts-variants-select'))
    assert.ok(editorCssSrc.includes('.editor-parts-variants-save-btn'))
    assert.ok(editorCssSrc.includes('.editor-parts-variants-delete-btn'))
    assert.equal(editorCssSrc.includes('.editor-parts-variants-form'), false)
    assert.equal(editorCssSrc.includes('.editor-parts-variants-input'), false)
    assert.equal(editorCssSrc.includes('.editor-parts-variants-error'), false)
    assert.equal(editorCssSrc.includes('.editor-parts-variants-actions'), false)
    assert.match(editorCssSrc, /\.editor-parts-variants-row\s*\{[^}]*flex-wrap:\s*nowrap;[^}]*width:\s*100%;/s)
    assert.match(editorCssSrc, /\.editor-parts-variants-select-wrap\s*\{[^}]*flex:\s*1 1 0;[^}]*min-width:\s*0;/s)
    assert.match(editorCssSrc, /\.editor-parts-variants-select\s*\{[^}]*flex:\s*1 1 0;[^}]*min-width:\s*0;[^}]*overflow:\s*hidden;[^}]*text-overflow:\s*ellipsis;[^}]*white-space:\s*nowrap;/s)
    assert.match(editorCssSrc, /\.editor-parts-variants-save-btn\s*\{[^}]*flex:\s*0 0 auto;[^}]*white-space:\s*nowrap;/s)
    assert.match(editorCssSrc, /\.editor-parts-variants-delete-btn\s*\{[^}]*flex:\s*0 0 auto;[^}]*white-space:\s*nowrap;/s)
    assert.equal(editorCssSrc.includes('.uvr-panel-header'), false)
    assert.equal(editorCssSrc.includes('.uvr-compare-panel'), false)
    assert.equal(editorCssSrc.includes('.uvr-bom-section'), false)

    const modelGraphCss = resolveFrontendSrcFile('styles', 'widgets', 'ModelGraph.css')
    assert.equal(modelGraphCss.includes('.model-graph-variants-btn'), false)
    assert.equal(modelGraphCss.includes('.model-graph-inline-btn'), false)
    assert.ok(modelGraphCss.includes('.model-graph-node-btn'))
    assert.ok(modelGraphCss.includes('.model-graph-type-icon'))
    assert.ok(modelGraphCss.includes('.type-choice-xor'))
    assert.ok(modelGraphCss.includes('.type-choice-or'))
    assert.ok(modelGraphCss.includes('.type-choice-mandatory'))
    assert.ok(modelGraphCss.includes('.type-choice-optional'))
    assert.ok(modelGraphCss.includes('.type-requires'))
    assert.ok(modelGraphCss.includes('.type-excludes'))
    assert.ok(modelGraphCss.includes('.model-graph-constraint-row'))
    assert.equal(modelGraphCss.includes('.model-graph-toggle-spacer'), false)
    assert.ok(modelGraphCss.includes('.model-graph-row.is-violated'))
    assert.ok(modelGraphCss.includes('.model-graph-constraint-edit-btn'))
    assert.ok(modelGraphCss.includes('.model-graph-constraint-remove-btn'))
    assert.ok(modelGraphCss.includes('.is-drop-eligible'))
    assert.ok(modelGraphCss.includes('.is-drop-target'))
    assert.ok(modelGraphCss.includes('.is-dragging-node'))
    assert.equal(modelGraphCss.includes('.model-graph-rules-toggle'), false)
    assert.equal(modelGraphCss.includes('.model-graph-add-trigger'), false)
    assert.equal(modelGraphCss.includes('.model-graph-selection-move-select'), false)
    assert.ok(modelGraphCss.includes('.model-graph-row-add-btn'))
    assert.ok(modelGraphCss.includes('.model-graph-row-edit-btn'))
    assert.ok(modelGraphCss.includes('.model-graph-edit-type-badge'))
    assert.equal(modelGraphCss.includes('.model-graph-insert-composer'), false)
    assert.ok(modelGraphCss.includes('.app-modal.model-graph-insert-modal'))
    assert.ok(modelGraphCss.includes('.model-graph-insert-chip'))
    assert.ok(modelGraphCss.includes('.model-graph-variant-selector'))
    assert.equal(modelGraphCss.includes('.model-graph-variant-mode-select'), false)
    assert.equal(modelGraphCss.includes('.model-graph-save-variant-btn'), false)
    assert.equal(modelGraphCss.includes('.model-graph-save-variant-form'), false)
    assert.equal(modelGraphCss.includes('.model-graph-toolbar'), false)
    assert.ok(modelGraphCss.includes('.is-variant-inactive'))
    assert.equal(modelGraphCss.includes('.model-graph-move-btn'), false)
    assert.equal(modelGraphCss.includes('.model-graph-move-menu'), false)
    assert.equal(modelGraphCss.includes('.model-graph-badge'), false)
    assert.ok(modelGraphCss.includes('.model-graph-formula-token'))
    assert.ok(modelGraphCss.includes('.model-graph-formula-palette'))
    assert.ok(modelGraphCss.includes('#model-graph-insert-formula[readonly]'))
    assert.match(modelGraphCss, /div\.widget\.model_graph\s*\{[^}]*box-sizing:\s*border-box;[^}]*min-width:\s*100%;[^}]*width:\s*fit-content;/s)
    assert.match(modelGraphCss, /div\.widget\.model_graph\s+\.model-graph-row\s*\{[^}]*display:\s*flex;[^}]*width:\s*100%;[^}]*min-width:\s*max-content;[^}]*white-space:\s*nowrap;/s)
    assert.match(modelGraphCss, /div\.widget\.model_graph\s+\.model-graph-row\.is-choice-clickable\s*\{[^}]*cursor:\s*pointer;/s)

    const fileViewCss = resolveFrontendSrcFile('styles', 'widgets', 'FileView3D.css')
    assert.match(fileViewCss, /div\.widget\.file_view_3d\s*>\s*aside\.file-view-graph-sidebar\s+\.sig-sidebar-body\.is-scrollable\s*\{[^}]*overflow:\s*auto;/s)
    assert.match(fileViewCss, /div\.widget\.file_view_3d\s*>\s*aside\.file-view-graph-sidebar\s+div\.widget\.model_graph\s*\{[^}]*width:\s*fit-content;[^}]*min-width:\s*100%;/s)

    const fileViewSrc = resolveFrontendSrcFile('scripts', 'components', 'widgets', 'FileView3D.tsx')
    assert.ok(fileViewSrc.includes('<SignatureSidebar'))
    assert.ok(fileViewSrc.includes("className='file-view-graph-sidebar'"))
    assert.ok(fileViewSrc.includes("className='file-view-graph-toggle'"))
    assert.ok(fileViewSrc.includes('aria-expanded={effectiveGraphOpen}'))
    assert.ok(fileViewSrc.includes('expanded={effectiveGraphExpanded}'))
    assert.ok(fileViewSrc.includes('onExpandToggle={() => setIsGraphExpanded(prev => !prev)}'))
    assert.ok(fileViewSrc.includes("effectiveGraphExpanded ? 'graph-expanded' : ''"))

    const footerCss = resolveFrontendSrcFile('styles', 'elements', 'footer.css')
    assert.equal(footerCss.includes('rgb(245, 245, 245)'), false)
    assert.equal(footerCss.includes('rgb(215, 215, 215)'), false)
    assert.equal(footerCss.includes('orange'), false)
    assert.ok(footerCss.includes('body:has(main.view.persistent-split) footer.page'))

    const mainCss = resolveFrontendSrcFile('styles', 'elements', 'main.css')
    assert.equal(mainCss.includes('#0f172a'), false)
    assert.equal(mainCss.includes('#2563eb'), false)
    assert.equal(mainCss.includes('#ffffff'), false)
    assert.equal(mainCss.includes('filter: invert(1)'), false)
    assert.ok(mainCss.includes('var(--surface-subtle)'))
    assert.ok(mainCss.includes('var(--ink-primary)'))
    assert.ok(mainCss.includes('var(--border-default)'))

    // Unified segmented tabs across ModelTreeDiff, IssueThreadWorkspace, and WysiwygCommentEditor
    const modelTreeDiffSrc = resolveFrontendSrcFile('scripts', 'components', 'widgets', 'ModelTreeDiff.tsx')
    assert.ok(modelTreeDiffSrc.includes('<SignatureTabs'))
    assert.ok(modelTreeDiffSrc.includes("idPrefix='model-tree-diff-filter'"))
    assert.ok(modelTreeDiffSrc.includes("variant='segmented'"))
    assert.ok(modelTreeDiffSrc.includes("className='model-tree-diff-filter-group'"))
    const compareCssSrc = resolveFrontendSrcFile('styles', 'views', 'ProductVersionCompare.css')
    assert.equal(compareCssSrc.includes('.model-tree-diff-filter-group'), false)

    const issueThreadSrc = resolveFrontendSrcFile('scripts', 'components', 'widgets', 'IssueThreadWorkspace.tsx')
    assert.ok(issueThreadSrc.includes('<SignatureTabs'))
    assert.ok(issueThreadSrc.includes("idPrefix='composer-drop-mode'"))
    assert.ok(issueThreadSrc.includes("variant='segmented'"))
    assert.ok(issueThreadSrc.includes("className='composer-drop-mode-switch'"))
    assert.equal(issueThreadSrc.includes('composer-mode-pill'), false)

    const wysiwygSrc = resolveFrontendSrcFile('scripts', 'components', 'widgets', 'WysiwygCommentEditor.tsx')
    assert.ok(wysiwygSrc.includes('<SignatureTabs'))
    assert.ok(wysiwygSrc.includes("idPrefix='wysiwyg-part-mode'"))
    assert.ok(wysiwygSrc.includes("variant='segmented'"))
    assert.ok(wysiwygSrc.includes("className='wysiwyg-part-mode-switch'"))
    assert.equal(wysiwygSrc.includes('wysiwyg-mode-pill'), false)

    const issueThreadCss = resolveFrontendSrcFile('styles', 'widgets', 'IssueThread.css')
    assert.equal(issueThreadCss.includes('.composer-mode-pill'), false)
    assert.equal(issueThreadCss.includes('.wysiwyg-mode-pill'), false)
    assert.ok(issueThreadCss.includes('.composer-drop-mode-switch'))
    assert.ok(issueThreadCss.includes('.wysiwyg-part-mode-switch'))
})

test('UvrEditorPanel: renders vertical Named Variants cards with previews, gates Save Variant on unsaved mix, and removes Compare/Export/BOM controls', () => {
    const droneDoc = createFpvDroneUvrDocument()
    const droneUvr = parseUvrModel(droneDoc)

    const createBridge = (isReadOnly: boolean): EditorSlotBridge => ({
        productId: 'prod-uvr',
        versionId: 'ver-1',
        model: new Group(),
        revision: 1,
        modelRevision: 1,
        selection: { parts: [], part: undefined },
        availableMaterials: undefined,
        selectedMaterial: undefined,
        activeInspectorTab: 'variants',
        isInspectorOpen: true,
        isCompactLayout: false,
        isReadOnly,
        applyDocument: async () => {},
        mutateModel: () => {},
        clearSelection: () => {},
        selectPartById: () => {},
        openInspectorTab: () => {},
        toggleInspectorTab: () => {},
        closeInspector: () => {},
        resetCamera: () => {},
        currentUserId: 'eng-1'
    })

    const droneHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(UvrEditorPanel, {
            bridge: createBridge(false),
            uvrModel: droneUvr
        })
    )
    assert.ok(droneHtml.includes('uvr-variants-body'))
    assert.ok(droneHtml.includes('Named Variants'))
    assert.ok(droneHtml.includes('uvr-variant-list'))
    assert.ok(droneHtml.includes('uvr-variant-card'))
    assert.ok(droneHtml.includes('uvr-variant-thumb'))
    assert.ok(droneHtml.includes('uvr-variant-delete'))
    assert.equal(droneHtml.includes('Save Variant'), false)
    assert.equal(droneHtml.includes('uvr-custom-mix-banner'), false)
    assert.equal(droneHtml.includes('uvr-panel-header'), false)
    assert.equal(droneHtml.includes('Compare A⇄B'), false)
    assert.equal(droneHtml.includes('Export .ldr'), false)
    assert.equal(droneHtml.includes('Export .uvl'), false)
    assert.equal(droneHtml.includes('Save Copy…'), false)
    assert.equal(droneHtml.includes('Parts Used ('), false)
    assert.equal(droneHtml.includes('Compatibility Rules'), false)
    assert.equal(droneHtml.includes('Brick Groups'), false)
    assert.equal(droneHtml.includes('Structure'), false)
    assert.equal(droneHtml.includes('uvr-mode-'), false)

    const unsavedMixHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(UvrEditorPanel, {
            bridge: createBridge(false),
            uvrModel: droneUvr,
            selectedFeatureIds: ['ft_oa_or_sensors', 'ft_oc_gps_module']
        })
    )
    assert.ok(unsavedMixHtml.includes('Save Variant'))
    assert.ok(unsavedMixHtml.includes('uvr-custom-mix-banner'))
    assert.ok(unsavedMixHtml.includes('Unsaved custom mix'))
    assert.equal(unsavedMixHtml.includes('aria-pressed="true"'), false)

    const emptyVariantsUvr: ReturnType<typeof parseUvrModel> = {
        ...droneUvr,
        configurations: []
    }
    const emptyVariantsHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(UvrEditorPanel, {
            bridge: createBridge(false),
            uvrModel: emptyVariantsUvr
        })
    )
    assert.ok(emptyVariantsHtml.includes('uvr-variants-empty'))
    assert.ok(emptyVariantsHtml.includes('No named variants yet'))
    assert.ok(emptyVariantsHtml.includes('Save current mix as variant'))
    assert.equal(emptyVariantsHtml.includes('uvr-variant-delete'), false)

    const readOnlyDroneHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(UvrEditorPanel, {
            bridge: createBridge(true),
            uvrModel: droneUvr,
            selectedFeatureIds: ['ft_oa_or_sensors', 'ft_oc_gps_module']
        })
    )
    assert.ok(readOnlyDroneHtml.includes('Named Variants'))
    assert.equal(readOnlyDroneHtml.includes('Save Variant'), false)
    assert.equal(readOnlyDroneHtml.includes('uvr-variant-delete'), false)

    const nonUvrModel = parseUvrModel({ version: 2, parts: [], submodels: [] })
    const nonUvrHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(UvrEditorPanel, {
            bridge: createBridge(false),
            uvrModel: nonUvrModel
        })
    )
    assert.ok(nonUvrHtml.includes('uvr-variants-body'))
    assert.ok(nonUvrHtml.includes('Named Variants'))
    assert.ok(nonUvrHtml.includes('Save Variant'))
    assert.ok(nonUvrHtml.includes('uvr-variants-empty'))
    assert.ok(nonUvrHtml.includes('No named variants yet'))
    assert.ok(nonUvrHtml.includes('Create Named Variant'))
    assert.equal(nonUvrHtml.includes('Try FPV Drone Kit'), false)
    assert.equal(nonUvrHtml.includes('Turn Current Build into Kit'), false)
    assert.equal(nonUvrHtml.includes('Mix &amp; Match Variants'), false)
    assert.equal(nonUvrHtml.includes('uvr-onboarding'), false)
    assert.equal(nonUvrHtml.includes('uvr-cta-btn'), false)
    assert.equal(nonUvrHtml.includes('uvr-panel-header'), false)
    assert.equal(nonUvrHtml.includes('uvr-validation-banner'), false)
    assert.equal(nonUvrHtml.includes('uvr-bom-section'), false)

    const readOnlyNonUvrHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(UvrEditorPanel, {
            bridge: createBridge(true),
            uvrModel: nonUvrModel
        })
    )
    assert.ok(readOnlyNonUvrHtml.includes('uvr-variants-empty'))
    assert.ok(readOnlyNonUvrHtml.includes('No named variants yet'))
    assert.equal(readOnlyNonUvrHtml.includes('Save Variant'), false)
    assert.equal(readOnlyNonUvrHtml.includes('Create Named Variant'), false)
    assert.equal(readOnlyNonUvrHtml.includes('Try FPV Drone Kit'), false)
    assert.equal(readOnlyNonUvrHtml.includes('Turn Current Build into Kit'), false)
    assert.equal(readOnlyNonUvrHtml.includes('uvr-onboarding'), false)
})

test('PartPaletteDrawer SSR: renders Simulations tab in right sidebar and places ColorSwatchPopover beside quick colors in Bricks body', () => {
    const redMat = new MeshBasicMaterial({ color: 0xdc2626 })
    redMat.name = 'Bright Red'
    redMat.userData = { code: '4' }

    const blueMat = new MeshBasicMaterial({ color: 0x2563eb })
    blueMat.name = 'Bright Blue'
    blueMat.userData = { code: '1' }

    const simTab: EditorDrawerTab = {
        id: 'simulation',
        label: 'Simulations',
        icon: React.createElement(PartIcon),
        badge: '✓',
        render: () => React.createElement('div', { className: 'sim-tab-stub' }, 'Strength Test Panel')
    }

    const bricksHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(PartPaletteDrawer, {
            isOpen: true,
            docked: true,
            activeTab: 'bricks',
            extraTabs: [simTab],
            availableMaterials: [redMat, blueMat],
            selectedMaterial: redMat,
            onSelectColor: () => {},
            onNewPartDragStart: () => {},
            onTogglePlacement: () => {}
        })
    )

    // Header has tabs (Bricks + Simulations) and NO ColorSwatchPopover inside .sig-sidebar-header
    const headerSplit = bricksHtml.split('class="sig-sidebar-subheader"')
    assert.equal(headerSplit.length, 2)
    assert.ok(headerSplit[0].includes('editor-palette-tab-bricks'))
    assert.ok(headerSplit[0].includes('editor-palette-tab-simulation'))
    assert.equal(headerSplit[0].includes('editor-swatch-wrapper'), false)

    // Subheader (Bricks area) has .editor-palette-colors containing both .editor-quick-colors and ColorSwatchPopover
    assert.ok(headerSplit[1].includes('class="editor-palette-colors"'))
    assert.match(
        headerSplit[1],
        /<div class="editor-palette-colors">[\s\S]*class="editor-quick-colors"[\s\S]*class="editor-swatch-wrapper"[\s\S]*title="More colors: Bright Red"/
    )
    assert.ok(headerSplit[0].includes('sig-sidebar--size-standard'))
    assert.ok(headerSplit[1].includes('class="editor-parts-scroll"'))

    // When Simulations tab is active, sidebar widens and hides Bricks palette controls
    const simulationHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(PartPaletteDrawer, {
            isOpen: true,
            docked: true,
            activeTab: 'simulation',
            extraTabs: [simTab],
            availableMaterials: [redMat, blueMat],
            selectedMaterial: redMat,
            onSelectColor: () => {},
            onNewPartDragStart: () => {},
            onTogglePlacement: () => {}
        })
    )
    assert.ok(simulationHtml.includes('sig-sidebar--size-wide'))
    assert.equal(simulationHtml.includes('sig-sidebar-subheader'), false)
    assert.equal(simulationHtml.includes('editor-palette-colors'), false)
    assert.ok(simulationHtml.includes('class="editor-extra-tab-panel"'))
    assert.ok(simulationHtml.includes('Strength Test Panel'))
})

test('collectModelColorCodes: collects deduplicated model colors sorted by frequency and first appearance, ignoring transient/non-editable objects', () => {
    assert.deepEqual(collectModelColorCodes(undefined), [])

    const makeMat = (code: string) => {
        const mat = new MeshBasicMaterial()
        mat.userData = { code }
        return mat
    }
    const makePart = (name: string, code: string, extraUserData?: Record<string, unknown>) => {
        const partGroup = new Group()
        partGroup.name = name
        if (extraUserData) {
            partGroup.userData = { ...extraUserData }
        }
        partGroup.add(new Mesh(new BoxGeometry(1, 1, 1), makeMat(code)))
        return partGroup
    }

    const emptyModel = new Group()
    assert.deepEqual(collectModelColorCodes(emptyModel), [])

    const model = new Group()
    // Non-editable helpers and transient drag part must be ignored
    const boxHelper = new Group()
    boxHelper.name = 'box'
    boxHelper.add(new Mesh(new BoxGeometry(1, 1, 1), makeMat('99')))
    model.add(boxHelper)

    const manipulator = new Group()
    manipulator.name = 'manipulator'
    manipulator.add(new Mesh(new BoxGeometry(1, 1, 1), makeMat('88')))
    model.add(manipulator)

    model.add(makePart('3005.dat', '71', { isTransientNewPart: true }))

    // First appearance: '4' (2 parts), then '14' (2 parts), then '1' (3 parts)
    model.add(makePart('3005.dat', '4'))
    model.add(makePart('3004.dat', '14'))
    model.add(makePart('3001.dat', '1'))
    model.add(makePart('3002.dat', '14'))

    // Submodel containing 2x '1' and 1x '4'
    const submodel = new Group()
    submodel.name = 'submodel-1'
    submodel.userData = { isSubmodel: true }
    submodel.add(makePart('3024.dat', '1'))
    submodel.add(makePart('3023b.dat', '1'))
    submodel.add(makePart('3020.dat', '4'))
    model.add(submodel)

    // Expected order: '1' (count 3), then '4' (count 2, appeared before '14'), then '14' (count 2)
    assert.deepEqual(collectModelColorCodes(model), ['1', '4', '14'])
})

test('PartPaletteDrawer SSR: displays provided modelColorCodes in order and hides quick row when modelColorCodes is empty', () => {
    const redMat = new MeshBasicMaterial({ color: 0xdc2626 })
    redMat.name = 'Bright Red'
    redMat.userData = { code: '4' }

    const blueMat = new MeshBasicMaterial({ color: 0x2563eb })
    blueMat.name = 'Bright Blue'
    blueMat.userData = { code: '1' }

    const yellowMat = new MeshBasicMaterial({ color: 0xfacc15 })
    yellowMat.name = 'Bright Yellow'
    yellowMat.userData = { code: '14' }

    const withModelColorsHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(PartPaletteDrawer, {
            isOpen: true,
            docked: true,
            activeTab: 'bricks',
            availableMaterials: [redMat, blueMat, yellowMat],
            modelColorCodes: ['1', '4', '1', '999'],
            selectedMaterial: blueMat,
            onSelectColor: () => {},
            onNewPartDragStart: () => {},
            onTogglePlacement: () => {}
        })
    )

    assert.ok(withModelColorsHtml.includes('role="group" aria-label="Model colors"'))
    const quickBtns = withModelColorsHtml.match(/class="editor-quick-color-btn[^"]*"/g) ?? []
    assert.equal(quickBtns.length, 2)
    assert.ok(withModelColorsHtml.includes('aria-label="Color Bright Blue"'))
    assert.ok(withModelColorsHtml.includes('aria-label="Color Bright Red"'))
    assert.equal(withModelColorsHtml.includes('aria-label="Color Bright Yellow"'), false)
    assert.ok(
        withModelColorsHtml.indexOf('aria-label="Color Bright Blue"')
        < withModelColorsHtml.indexOf('aria-label="Color Bright Red"')
    )
    assert.ok(withModelColorsHtml.includes('class="editor-swatch-wrapper"'))

    const emptyModelColorsHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(PartPaletteDrawer, {
            isOpen: true,
            docked: true,
            activeTab: 'bricks',
            availableMaterials: [redMat, blueMat, yellowMat],
            modelColorCodes: [],
            selectedMaterial: redMat,
            onSelectColor: () => {},
            onNewPartDragStart: () => {},
            onTogglePlacement: () => {}
        })
    )

    assert.equal(emptyModelColorsHtml.includes('editor-quick-colors'), false)
    assert.ok(emptyModelColorsHtml.includes('class="editor-palette-colors"'))
    assert.ok(emptyModelColorsHtml.includes('class="editor-swatch-wrapper"'))
    assert.ok(emptyModelColorsHtml.includes('title="More colors: Bright Red"'))

    const partPaletteSrc = resolveFrontendSrcFile('scripts', 'components', 'editor', 'PartPaletteDrawer.tsx')
    assert.ok(partPaletteSrc.includes("align={quickColors.length > 0 ? 'right' : 'left'}"))
    const editorViewSrc = resolveFrontendSrcFile('scripts', 'components', 'views', 'ProductVersionEditor.tsx')
    assert.ok(editorViewSrc.includes('collectModelColorCodes(model)'))
    assert.ok(editorViewSrc.includes('modelColorCodes={modelColorCodes}'))

    const editorCss = resolveFrontendSrcFile('styles', 'views', 'ProductVersionEditor.css')
    assert.ok(
        /main\.view\.product-version-editor\s+\.editor-palette-colors\s*\{[^}]*flex-wrap:\s*nowrap;/s.test(editorCss)
    )
    assert.ok(
        /main\.view\.product-version-editor\s+\.editor-palette-colors\s+\.editor-quick-colors\s*\{[^}]*flex:\s*1 1 auto;[^}]*min-width:\s*0;/s.test(editorCss)
    )
    assert.ok(
        /main\.view\.product-version-editor\s+\.editor-quick-colors\s*\{[^}]*flex-wrap:\s*nowrap;[^}]*overflow:\s*hidden;/s.test(editorCss)
    )
    assert.equal(/\.editor-quick-colors\s*\{[^}]*flex-wrap:\s*wrap;/s.test(editorCss), false)
    assert.equal(/\.editor-quick-colors\s*\{[^}]*overflow-x:\s*auto;/s.test(editorCss), false)
})
