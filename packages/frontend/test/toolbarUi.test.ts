import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as path from 'node:path'
import test from 'node:test'

import * as React from 'react'
import * as ReactDOM from 'react-dom'
import * as ReactDOMServer from 'react-dom/server'
import { StaticRouter } from 'react-router-dom'

import { IssueRead, UserRead, VersionRead } from 'productboard-common'

import { ToggleSwitch } from '../src/scripts/components/controls/ToggleSwitch'
import { EditIcon, IssueIcon, MilestoneIcon, PlusIcon } from '../src/scripts/components/icons/EditorIcons'
import { SignatureTabs } from '../src/scripts/components/tabs/SignatureTabs'
import {
    computePortalMenuPosition,
    computeToolbarOverflowIndices,
    extractOverflowMenuEntries,
    Toolbar,
    ToolbarButton,
    ToolbarDropdown,
    ToolbarDropdownItem,
    ToolbarGroup,
    ToolbarLink,
    ToolbarSelect,
    ToolbarSeparator,
    ToolbarSpacer
} from '../src/scripts/components/toolbar/Toolbar'
import { ToolbarRegisteredControlEntry } from '../src/scripts/components/toolbar/ToolbarOverflowContext'
import { ProductView } from '../src/scripts/components/views/Product'
import { buildIssueStageContextActions, IssueDetailToolbar } from '../src/scripts/components/views/ProductIssueCommentContent'
import { ProductVersionPane } from '../src/scripts/components/views/ProductVersionContent'
import { BurndownChartWidget } from '../src/scripts/components/widgets/BurndownChart'
import {
    downloadVersionFile,
    formatVersionOptionLabel,
    isLDrawEditableType,
    isWideModelGraphViewport,
    LiveModelStage,
    LiveModelStageToolbar
} from '../src/scripts/components/widgets/LiveModelStage'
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

function makeUser(): UserRead {
    return {
        userId: 'user-1',
        created: 1700000000000,
        updated: 1700000000000,
        deleted: 0,
        email: 'maker@example.test',
        name: 'Alice Maker',
        pictureId: 'pic-1',
        emailNotification: true,
        consent: true,
        admin: false
    }
}

function makeVersion(overrides: Partial<VersionRead> = {}): VersionRead {
    return {
        userId: 'user-1',
        productId: 'prod-1',
        versionId: 'ver-1',
        created: 1700000000000,
        updated: 1700000000000,
        deleted: 0,
        modelType: 'ldraw-model',
        deltaType: 'ldraw-delta',
        imageType: 'png',
        baseVersionIds: [],
        major: 1,
        minor: 2,
        patch: 3,
        description: 'Chassis assembly',
        ...overrides
    }
}

function renderWithRouter(node: React.ReactElement): string {
    return ReactDOMServer.renderToStaticMarkup(
        React.createElement(StaticRouter, { location: '/products/prod-1/issues' }, node)
    )
}

test('Toolbar primitives & ToolbarDropdown: renders semantic toolbar, button tones, select and open menu items', () => {
    const items: ToolbarDropdownItem[] = [
        {
            key: 'edit',
            label: 'Edit',
            icon: React.createElement(EditIcon, { size: 16 }),
            to: '/products/prod-1/versions/ver-1/editor',
            active: true
        },
        {
            key: 'disabled-item',
            label: 'Requires role',
            disabled: true
        },
        {
            kind: 'separator',
            key: 'sep-1'
        },
        {
            key: 'danger-item',
            label: 'Delete',
            tone: 'danger'
        }
    ]

    const closedHtml = renderWithRouter(
        React.createElement(
            Toolbar,
            { label: 'Test toolbar' },
            React.createElement(ToolbarDropdown, { label: 'Actions', items })
        )
    )
    assert.ok(closedHtml.includes('role="toolbar" aria-label="Test toolbar"'))
    assert.ok(closedHtml.includes('aria-haspopup="menu" aria-expanded="false"'))
    assert.equal(closedHtml.includes('role="menu"'), false)

    const openHtml = renderWithRouter(
        React.createElement(
            Toolbar,
            { label: 'Full toolbar', compact: true },
            React.createElement(
                ToolbarGroup,
                { label: 'Controls' },
                React.createElement(
                    ToolbarSelect,
                    { value: 'v1', ariaLabel: 'Version select', onChange: () => {} },
                    React.createElement('option', { value: 'v1' }, '1.0.0')
                ),
                React.createElement(ToolbarSeparator),
                React.createElement(ToolbarButton, {
                    label: 'Compare',
                    active: true,
                    activeTone: 'compare',
                    pressed: true
                }),
                React.createElement(ToolbarButton, {
                    label: 'Variants',
                    active: true,
                    activeTone: 'accent',
                    pressed: true
                }),
                React.createElement(ToolbarButton, {
                    label: 'Duplicate',
                    variant: 'info'
                }),
                React.createElement(ToolbarButton, {
                    label: 'Delete',
                    variant: 'danger'
                }),
                React.createElement(ToolbarButton, {
                    label: 'Color',
                    expanded: false,
                    ariaHaspopup: 'dialog'
                })
            ),
            React.createElement(ToolbarSpacer),
            React.createElement(ToolbarDropdown, {
                label: 'Actions',
                align: 'right',
                variant: 'primary',
                defaultOpen: true,
                items
            })
        )
    )

    assert.ok(openHtml.includes('class="app-toolbar is-compact"'))
    assert.ok(openHtml.includes('class="app-toolbar-group" role="group" aria-label="Controls"'))
    assert.ok(openHtml.includes('class="app-toolbar-select" aria-label="Version select"'))
    assert.ok(openHtml.includes('class="app-toolbar-separator" role="separator" aria-orientation="vertical"'))
    assert.ok(openHtml.includes('class="app-toolbar-btn selected-compare" aria-pressed="true"'))
    assert.ok(openHtml.includes('class="app-toolbar-btn selected" aria-pressed="true"'))
    assert.ok(openHtml.includes('class="app-toolbar-btn info"'))
    assert.ok(openHtml.includes('class="app-toolbar-btn danger"'))
    assert.ok(openHtml.includes('aria-expanded="false" aria-haspopup="dialog"'))
    assert.ok(openHtml.includes('<span class="app-toolbar-btn-label">Color</span>'))
    assert.ok(openHtml.includes('class="app-toolbar-spacer" aria-hidden="true"'))
    assert.ok(openHtml.includes('class="app-toolbar-btn app-toolbar-dropdown-trigger primary is-open"'))
    assert.ok(openHtml.includes('class="app-toolbar-menu align-right" role="menu"'))
    assert.ok(openHtml.includes('class="app-toolbar-menu-item is-active" role="menuitem" href="/products/prod-1/versions/ver-1/editor"'))
    assert.ok(openHtml.includes('role="menuitem" disabled="" class="app-toolbar-menu-item"'))
    assert.ok(openHtml.includes('class="app-toolbar-menu-separator" role="separator"'))
    assert.ok(openHtml.includes('role="menuitem" class="app-toolbar-menu-item is-danger"'))

    const embeddedHtml = renderWithRouter(
        React.createElement(
            Toolbar,
            { label: 'Embedded bar', embedded: true },
            React.createElement(ToolbarButton, {
                label: 'Save Snapshot',
                variant: 'success',
                expanded: true
            })
        )
    )
    assert.ok(embeddedHtml.startsWith('<div class="app-toolbar is-embedded">'))
    assert.equal(embeddedHtml.includes('role="toolbar"'), false)
    assert.ok(embeddedHtml.includes('class="app-toolbar-btn success" aria-expanded="true"'))
})

test('LiveModelStage helpers & container: handles SSR viewport detection, labels, LDraw editability, download & canvas slots', async () => {
    assert.equal(isWideModelGraphViewport(), false)

    const v1 = makeVersion({ versionId: 'ver-1', major: 1, minor: 2, patch: 3, description: 'Base frame' })
    const vNoDesc = makeVersion({ versionId: 'ver-2', major: 2, minor: 0, patch: 0, description: '   ', modelType: 'stp' })
    assert.equal(formatVersionOptionLabel(v1), '1.2.3: Base frame')
    assert.equal(formatVersionOptionLabel(vNoDesc), '2.0.0')

    assert.equal(isLDrawEditableType('ldraw-model'), true)
    assert.equal(isLDrawEditableType('ldr'), true)
    assert.equal(isLDrawEditableType('mpd'), true)
    assert.equal(isLDrawEditableType('stp'), false)
    assert.equal(isLDrawEditableType('stl'), false)

    const stageHtml = renderWithRouter(
        React.createElement(
            LiveModelStage,
            {
                toolbar: React.createElement('div', { className: 'test-toolbar' }, 'Bar'),
                overlays: React.createElement('div', { className: 'test-overlay' }, 'Hud')
            },
            React.createElement('div', { className: 'test-viewer' }, 'Canvas')
        )
    )
    assert.ok(stageHtml.includes('class="widget live_model_stage"'))
    assert.ok(stageHtml.includes('<div class="test-toolbar">Bar</div><div class="live-model-stage-canvas"><div class="test-viewer">Canvas</div><div class="test-overlay">Hud</div></div>'))

    // Verify downloadVersionFile invokes anchor download and cleans up DOM node
    const originalDocument = (globalThis as { document?: unknown }).document
    const appended: unknown[] = []
    const removed: unknown[] = []
    let clicked = false
    const fakeAnchor = {
        href: '',
        download: '',
        rel: '',
        click() {
            clicked = true
        }
    }
    ;(globalThis as { document?: unknown }).document = {
        createElement: (tag: string) => {
            assert.equal(tag, 'a')
            return fakeAnchor
        },
        body: {
            appendChild: (node: unknown) => appended.push(node),
            removeChild: (node: unknown) => removed.push(node)
        }
    }
    try {
        let requestedFile = ''
        let requestedProduct: string | undefined
        await downloadVersionFile('prod-9', v1, async (fileId, productHint) => {
            requestedFile = fileId
            requestedProduct = productHint
            return 'blob:https://example.test/model-1'
        })
        assert.equal(requestedFile, 'ver-1.ldraw-model')
        assert.equal(requestedProduct, 'prod-9')
        assert.equal(fakeAnchor.href, 'blob:https://example.test/model-1')
        assert.equal(fakeAnchor.download, 'ver-1.ldraw-model')
        assert.equal(clicked, true)
        assert.equal(appended.length, 1)
        assert.equal(removed.length, 1)
    } finally {
        if (originalDocument === undefined) {
            delete (globalThis as { document?: unknown }).document
        } else {
            ;(globalThis as { document?: unknown }).document = originalDocument
        }
    }
})

test('LiveModelStageToolbar: renders Version Select, Model Tree state, Actions menu & page contextActions', () => {
    const ldrawVersion = makeVersion({ versionId: 'ver-2', major: 0, minor: 2, patch: 0, description: 'Drone frame' })
    const stepVersion = makeVersion({ versionId: 'ver-1', major: 0, minor: 1, patch: 0, description: 'CAD export', modelType: 'stp', deltaType: null })

    const contextActions: ToolbarDropdownItem[] = [
        {
            key: 'new-issue',
            label: 'New issue',
            icon: React.createElement(PlusIcon, { size: 16 }),
            onSelect: () => {}
        },
        {
            key: 'milestones',
            label: 'Milestones',
            icon: React.createElement(MilestoneIcon, { size: 16 }),
            to: '/products/prod-1/milestones'
        }
    ]

    const html = renderWithRouter(
        React.createElement(LiveModelStageToolbar, {
            productId: 'prod-1',
            versions: [ldrawVersion, stepVersion],
            activeVersion: ldrawVersion,
            graphOpen: true,
            actionsMenuOpen: true,
            contextActions
        })
    )

    assert.ok(html.includes('role="toolbar" aria-label="3D model toolbar"'))
    assert.ok(html.includes('class="app-toolbar-select" aria-label="Select 3D model version"'))
    assert.ok(html.includes('<option selected="" value="ver-2">'))
    assert.ok(html.includes('>0.2.0: Drone frame</option>'))
    assert.ok(html.includes('>0.1.0: CAD export</option>'))
    assert.ok(html.includes('class="app-toolbar-btn is-active" title="Hide model tree" aria-pressed="true"'))
    assert.ok(html.includes('>Model Tree<'))
    assert.ok(html.includes('class="app-toolbar-menu align-right" role="menu"'))
    assert.ok(html.includes('>New issue<'))
    assert.ok(html.includes('href="/products/prod-1/milestones"'))
    assert.ok(html.includes('>Milestones<'))
    assert.ok(html.includes('class="app-toolbar-menu-separator" role="separator"'))
    assert.ok(html.includes('href="/products/prod-1/versions/ver-2/editor"'))
    assert.ok(html.includes('>Open in Editor<'))
    assert.ok(html.includes('href="/products/prod-1/versions"'))
    assert.ok(html.includes('>Browse Models<'))
    assert.ok(html.includes('>Model Settings<'))
    assert.ok(html.includes('>Download<'))

    const nonLdrawHiddenSelectHtml = renderWithRouter(
        React.createElement(LiveModelStageToolbar, {
            productId: 'prod-1',
            versions: [stepVersion],
            activeVersion: stepVersion,
            hideVersionSelect: true,
            graphOpen: false,
            actionsMenuOpen: true
        })
    )
    assert.equal(nonLdrawHiddenSelectHtml.includes('app-toolbar-select'), false)
    assert.ok(nonLdrawHiddenSelectHtml.includes('class="app-toolbar-btn" title="Show model tree" aria-pressed="false"'))
    assert.equal(nonLdrawHiddenSelectHtml.includes('>Open in Editor<'), false)
    assert.ok(nonLdrawHiddenSelectHtml.includes('>Browse Models<'))
    assert.ok(nonLdrawHiddenSelectHtml.includes('>Model Settings<'))
    assert.ok(nonLdrawHiddenSelectHtml.includes('>Download<'))

    const hiddenGraphHtml = renderWithRouter(
        React.createElement(LiveModelStageToolbar, {
            productId: 'prod-1',
            versions: [ldrawVersion],
            activeVersion: ldrawVersion,
            hideGraph: true,
            graphOpen: true,
            actionsMenuOpen: true
        })
    )
    assert.equal(hiddenGraphHtml.includes('>Model Tree<'), false)
    assert.equal(hiddenGraphHtml.includes('Hide model tree'), false)
    assert.equal(hiddenGraphHtml.includes('Show model tree'), false)
    assert.ok(hiddenGraphHtml.includes('>Actions<'))
    assert.ok(hiddenGraphHtml.includes('>Open in Editor<'))
    assert.ok(hiddenGraphHtml.includes('>Browse Models<'))
    assert.ok(hiddenGraphHtml.includes('>Model Settings<'))
    assert.ok(hiddenGraphHtml.includes('>Download<'))
})

test('BurndownChartWidget: hides toolbar by default for modal compactness and renders chart controls + actions when showToolbar=true', () => {
    const start = 1700000000000
    const end = 1700604800000
    const actual = [{ time: start, actual: 4 }, { time: start + 86400000, actual: 2 }]

    const compactHtml = renderWithRouter(
        React.createElement(BurndownChartWidget, {
            start,
            end,
            total: 4,
            actual
        })
    )
    assert.ok(compactHtml.includes('class="widget burndown_chart"'))
    assert.ok(compactHtml.includes('class="burndown-chart-canvas"'))
    assert.equal(compactHtml.includes('role="toolbar"'), false)
    assert.equal(compactHtml.includes('>Target<'), false)
    assert.equal(compactHtml.includes('>Actual<'), false)
    assert.equal(compactHtml.includes('>Guides<'), false)

    const toolbarHtml = renderWithRouter(
        React.createElement(BurndownChartWidget, {
            start,
            end,
            total: 4,
            actual,
            showToolbar: true,
            actionsMenuOpen: true,
            toolbarActions: [
                {
                    key: 'edit-milestone',
                    label: 'Edit milestone',
                    icon: React.createElement(EditIcon, { size: 16 }),
                    onSelect: () => {}
                },
                {
                    key: 'all-milestones',
                    label: 'All milestones',
                    icon: React.createElement(IssueIcon, { size: 16 }),
                    to: '/products/prod-1/milestones'
                }
            ]
        })
    )
    assert.ok(toolbarHtml.includes('role="toolbar" aria-label="Burndown chart toolbar"'))
    assert.ok(toolbarHtml.includes('class="app-toolbar-btn is-active" title="Hide target burndown line" aria-pressed="true"'))
    assert.ok(toolbarHtml.includes('>Target<'))
    assert.ok(toolbarHtml.includes('class="app-toolbar-btn is-active" title="Hide actual burndown line" aria-pressed="true"'))
    assert.ok(toolbarHtml.includes('>Actual<'))
    assert.ok(toolbarHtml.includes('class="app-toolbar-btn is-active" title="Hide milestone guide lines" aria-pressed="true"'))
    assert.ok(toolbarHtml.includes('>Guides<'))
    assert.ok(toolbarHtml.includes('>Actions<'))
    assert.ok(toolbarHtml.includes('>Reset chart view<'))
    assert.ok(toolbarHtml.includes('class="app-toolbar-menu-separator" role="separator"'))
    assert.ok(toolbarHtml.includes('>Edit milestone<'))
    assert.ok(toolbarHtml.includes('href="/products/prod-1/milestones"'))
    assert.ok(toolbarHtml.includes('>All milestones<'))

    const burndownCss = resolveFrontendSrcFile('styles', 'widgets', 'BurndownChart.css')
    assert.ok(/div\.widget\.burndown_chart\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*column;/s.test(burndownCss))
    assert.ok(/div\.widget\.burndown_chart\s*>\s*div\.burndown-chart-canvas\s*\{[^}]*flex:\s*1 1 auto;[^}]*min-height:\s*0;/s.test(burndownCss))
})

test('Overview top toolbars: ProductView, ProductVersionPane, CSS sticky/badge rules, and overview view contracts', () => {
    const anonProductHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(
            StaticRouter,
            { location: '/products?public=true' },
            React.createElement(ProductView)
        )
    )
    assert.ok(anonProductHtml.includes('<div class="app-toolbar" role="toolbar" aria-label="Products toolbar">'))
    assert.ok(anonProductHtml.includes('class="app-toolbar-btn success" title="Sign in to create a product" href="/auth/email"'))
    assert.ok(anonProductHtml.includes('<strong>New</strong> product'))
    assert.ok(anonProductHtml.includes('<span class="badge">requires login</span>'))
    assert.ok(anonProductHtml.includes('<div class="app-toolbar-spacer" aria-hidden="true"></div>'))
    assert.ok(anonProductHtml.includes('role="switch"'))

    const authedProductHtml = ReactDOMServer.renderToStaticMarkup(
        React.createElement(
            StaticRouter,
            { location: '/products?public=false' },
            React.createElement(
                UserContext.Provider,
                { value: { contextUser: makeUser(), setContextUser: () => {} } },
                React.createElement(ProductView)
            )
        )
    )
    assert.ok(authedProductHtml.includes('role="toolbar" aria-label="Products toolbar"'))
    assert.ok(authedProductHtml.includes('href="/products/new/settings?public=false"'))
    assert.equal(authedProductHtml.includes('requires login'), false)

    const renderAuthor = (v: VersionRead) => React.createElement('span', { className: 'test-author' }, `Maker-${v.userId}`)
    const renderPreview = (v: VersionRead) => React.createElement('img', { className: 'image', src: `/thumb/${v.versionId}.png`, alt: v.versionId })

    const authorPaneHtml = renderWithRouter(
        React.createElement(ProductVersionPane, {
            productId: 'prod-1',
            versions: [makeVersion({ versionId: 'ver-1', major: 0, minor: 1, patch: 0 })],
            hasUser: true,
            canAuthor: true,
            contextVersionId: 'ver-1',
            renderAuthor,
            renderPreview,
            onSelectVersion: () => {}
        })
    )
    assert.ok(authorPaneHtml.includes('role="toolbar" aria-label="Models toolbar"'))
    assert.ok(authorPaneHtml.includes('class="app-toolbar-btn success" href="/products/prod-1/versions/new/editor"'))
    assert.ok(authorPaneHtml.includes('<strong>New</strong> model'))
    assert.ok(authorPaneHtml.includes('class="app-toolbar-btn" href="/products/prod-1/versions/new/settings"'))
    assert.ok(authorPaneHtml.includes('<strong>Upload</strong> model'))
    assert.equal(/\bbuild(s)?\b/i.test(authorPaneHtml), false)

    const roleGatedPaneHtml = renderWithRouter(
        React.createElement(ProductVersionPane, {
            productId: 'prod-1',
            versions: [],
            hasUser: true,
            canAuthor: false,
            renderAuthor,
            renderPreview,
            onSelectVersion: () => {}
        })
    )
    assert.ok(roleGatedPaneHtml.includes('role="toolbar" aria-label="Models toolbar"'))
    assert.ok(roleGatedPaneHtml.includes('disabled="" class="app-toolbar-btn success" title="Requires project member role"'))
    assert.ok(roleGatedPaneHtml.includes('<span class="badge">requires role</span>'))
    assert.equal(/\bbuild(s)?\b/i.test(roleGatedPaneHtml), false)

    const anonPaneHtml = renderWithRouter(
        React.createElement(ProductVersionPane, {
            productId: 'prod-1',
            versions: [],
            hasUser: false,
            canAuthor: false,
            renderAuthor,
            renderPreview,
            onSelectVersion: () => {}
        })
    )
    assert.ok(anonPaneHtml.includes('role="toolbar" aria-label="Models toolbar"'))
    assert.ok(anonPaneHtml.includes('class="app-toolbar-btn success" title="Sign in to create a model" href="/auth/email"'))
    assert.ok(anonPaneHtml.includes('<span class="badge">requires login</span>'))
    assert.equal(/\bbuild(s)?\b/i.test(anonPaneHtml), false)

    const mainCss = resolveFrontendSrcFile('styles', 'elements', 'main.css')
    assert.ok(mainCss.includes('main.view > div:nth-child(1) > div:not(.app-toolbar)'))
    assert.ok(/main\.view\s*>\s*div:nth-child\(1\)\s*>\s*\.app-toolbar\s*\{[^}]*position:\s*sticky;[^}]*top:\s*0;/s.test(mainCss))
    assert.ok(/main\.view\s*>\s*div:nth-child\(1\)\s*>\s*\.app-toolbar\s*\+\s*div\.header\s*\{[^}]*padding-top:\s*var\(--space-sm\);/s.test(mainCss))
    assert.equal(mainCss.includes('div.header > a.button'), false)

    const badgeCss = resolveFrontendSrcFile('styles', 'classes', 'badge.css')
    assert.ok(badgeCss.includes('.app-toolbar-btn span.badge'))
    assert.ok(/\.app-toolbar-btn\.success\s+span\.badge[^{]*\{[^}]*color:\s*(?:#ffffff|var\(--ink-on-accent\));/s.test(badgeCss))

    const productCss = resolveFrontendSrcFile('styles', 'views', 'Product.css')
    const productVersionCss = resolveFrontendSrcFile('styles', 'views', 'ProductVersion.css')
    assert.equal(productCss.includes('product-header-actions'), false)
    assert.equal(productVersionCss.includes('div.header > a.button'), false)

    const overviewViews = [
        { file: 'ProductIssue.tsx', label: 'Issues toolbar', keepHeader: false },
        { file: 'ProductMember.tsx', label: 'Members toolbar', keepHeader: false },
        { file: 'ProductIssueCommentContent.tsx', label: 'Issue toolbar', keepHeader: true }
    ]
    for (const view of overviewViews) {
        const src = resolveFrontendSrcFile('scripts', 'components', 'views', view.file)
        assert.ok(src.includes(`<Toolbar label='${view.label}'>`), `Expected <Toolbar> in ${view.file}`)
        assert.ok(src.includes('<ToolbarButton'), `Expected <ToolbarButton> in ${view.file}`)
        assert.equal(src.includes('NavLink'), false, `Unexpected legacy NavLink in ${view.file}`)
        assert.equal(src.includes("className='button"), false, `Unexpected legacy button link in ${view.file}`)
        if (!view.keepHeader) {
            assert.equal(src.includes("<div className='header'>"), false, `Unexpected empty header wrapper in ${view.file}`)
        }
    }
    const issueCommentViewSrc = resolveFrontendSrcFile('scripts', 'components', 'views', 'ProductIssueComment.tsx')
    assert.ok(issueCommentViewSrc.includes('<IssueDetailToolbar'), 'Expected <IssueDetailToolbar> in ProductIssueComment.tsx')
    assert.ok(issueCommentViewSrc.includes("<div className='header'>"), 'Expected header wrapper in ProductIssueComment.tsx')
    assert.equal(issueCommentViewSrc.includes('NavLink'), false, 'Unexpected legacy NavLink in ProductIssueComment.tsx')
    assert.equal(issueCommentViewSrc.includes("className='button"), false, 'Unexpected legacy button link in ProductIssueComment.tsx')
})

function makeIssue(overrides: Partial<IssueRead> = {}): IssueRead {
    return {
        userId: 'user-1',
        productId: 'prod-1',
        issueId: 'issue-7',
        created: 1700000000000,
        updated: 1700000000000,
        deleted: 0,
        number: 7,
        label: 'Steering gear clearance',
        milestoneId: '',
        state: 'open',
        assignedUserIds: [],
        commentCount: 2,
        ...overrides
    }
}

test('IssueDetailToolbar and buildIssueStageContextActions expose Close/Re-open, Edit, and Delete issue actions by role and state', () => {
    const openIssue = makeIssue({ state: 'open' })
    const closedIssue = makeIssue({ state: 'closed' })

    const openHtml = renderWithRouter(
        React.createElement(IssueDetailToolbar, {
            issue: openIssue,
            hasUser: true,
            canEdit: true,
            editTo: '/products/prod-1/issues/issue-7/settings'
        })
    )
    assert.ok(openHtml.includes('role="toolbar" aria-label="Issue toolbar"'))
    assert.ok(openHtml.includes('aria-label="Close issue #7"'))
    assert.ok(openHtml.includes('<strong>Close</strong> issue'))
    assert.equal(openHtml.includes('Re-open'), false)
    assert.ok(openHtml.includes('aria-label="Edit issue #7"'))
    assert.ok(openHtml.includes('href="/products/prod-1/issues/issue-7/settings"'))
    assert.ok(openHtml.includes('<div class="app-toolbar-spacer" aria-hidden="true"></div>'))
    assert.ok(openHtml.includes('class="app-toolbar-btn danger"'))
    assert.ok(openHtml.includes('aria-label="Delete issue #7"'))
    assert.ok(openHtml.includes('<strong>Delete</strong> issue'))

    const closedHtml = renderWithRouter(
        React.createElement(IssueDetailToolbar, {
            issue: closedIssue,
            hasUser: true,
            canEdit: true,
            editTo: '/products/prod-1/issues/issue-7/settings'
        })
    )
    assert.ok(closedHtml.includes('aria-label="Re-open issue #7"'))
    assert.ok(closedHtml.includes('<strong>Re-open</strong> issue'))
    assert.equal(closedHtml.includes('Close issue'), false)
    assert.ok(closedHtml.includes('aria-label="Delete issue #7"'))

    const busyHtml = renderWithRouter(
        React.createElement(IssueDetailToolbar, {
            issue: openIssue,
            hasUser: true,
            canEdit: true,
            editTo: '/products/prod-1/issues/issue-7/settings',
            busy: true
        })
    )
    assert.ok(busyHtml.includes('disabled="" class="app-toolbar-btn subtle" title="Close issue"'))
    assert.ok(busyHtml.includes('disabled="" class="app-toolbar-btn danger" title="Delete issue"'))

    const roleGatedHtml = renderWithRouter(
        React.createElement(IssueDetailToolbar, {
            issue: openIssue,
            hasUser: true,
            canEdit: false,
            editTo: '/products/prod-1/issues/issue-7/settings'
        })
    )
    assert.ok(roleGatedHtml.includes('disabled="" class="app-toolbar-btn subtle" title="Requires project member role"'))
    assert.ok(roleGatedHtml.includes('<span class="badge">requires role</span>'))
    assert.equal(roleGatedHtml.includes('Close issue'), false)
    assert.equal(roleGatedHtml.includes('Delete issue'), false)

    const anonHtml = renderWithRouter(
        React.createElement(IssueDetailToolbar, {
            issue: openIssue,
            hasUser: false,
            canEdit: false,
            editTo: '/products/prod-1/issues/issue-7/settings'
        })
    )
    assert.ok(anonHtml.includes('href="/auth/email"'))
    assert.ok(anonHtml.includes('<span class="badge">requires login</span>'))
    assert.equal(anonHtml.includes('Close issue'), false)
    assert.equal(anonHtml.includes('Delete issue'), false)

    const events: string[] = []
    const openContextActions = buildIssueStageContextActions({
        productId: 'prod-1',
        issue: openIssue,
        hasUser: true,
        canEdit: true,
        backMilestoneScope: 'ms-2',
        onEditIssue: () => events.push('edit'),
        onRequestToggle: action => events.push(`toggle:${action}`),
        onRequestDelete: () => events.push('delete')
    })
    assert.deepEqual(
        openContextActions.map(item => item.key),
        ['toggle-issue', 'edit-issue', 'delete-issue', 'issue-actions-sep', 'all-issues']
    )
    const openToggleItem = openContextActions[0]
    const editItem = openContextActions[1]
    const deleteItem = openContextActions[2]
    const milestoneListItem = openContextActions[4]
    assert.ok(openToggleItem.kind !== 'separator' && openToggleItem.label === 'Close issue')
    assert.ok(editItem.kind !== 'separator' && editItem.label === 'Edit issue')
    assert.ok(deleteItem.kind !== 'separator' && deleteItem.label === 'Delete issue' && deleteItem.tone === 'danger')
    assert.ok(milestoneListItem.kind !== 'separator' && milestoneListItem.label === 'Milestone issues' && milestoneListItem.to === '/products/prod-1/issues?scope=ms-2')
    openToggleItem.onSelect?.()
    editItem.onSelect?.()
    deleteItem.onSelect?.()
    assert.deepEqual(events, ['toggle:close', 'edit', 'delete'])

    const closedContextActions = buildIssueStageContextActions({
        productId: 'prod-1',
        issue: closedIssue,
        hasUser: true,
        canEdit: true,
        onEditIssue: () => events.push('edit-2'),
        onRequestToggle: action => events.push(`toggle:${action}`),
        onRequestDelete: () => events.push('delete-2')
    })
    const closedToggleItem = closedContextActions[0]
    const allIssuesItem = closedContextActions[4]
    assert.ok(closedToggleItem.kind !== 'separator' && closedToggleItem.label === 'Re-open issue')
    assert.ok(allIssuesItem.kind !== 'separator' && allIssuesItem.label === 'All issues' && allIssuesItem.to === '/products/prod-1/issues')
    closedToggleItem.onSelect?.()
    assert.equal(events[events.length - 1], 'toggle:reopen')

    const roleGatedContextActions = buildIssueStageContextActions({
        productId: 'prod-1',
        issue: openIssue,
        hasUser: true,
        canEdit: false,
        onEditIssue: () => {}
    })
    assert.deepEqual(roleGatedContextActions.map(item => item.key), ['edit-issue', 'issue-actions-sep', 'all-issues'])
    assert.ok(roleGatedContextActions[0].kind !== 'separator' && roleGatedContextActions[0].disabled === true)

    const anonContextActions = buildIssueStageContextActions({
        productId: 'prod-1',
        issue: openIssue,
        hasUser: false,
        canEdit: false,
        onEditIssue: () => {}
    })
    assert.deepEqual(anonContextActions.map(item => item.key), ['edit-issue', 'issue-actions-sep', 'all-issues'])
    assert.ok(anonContextActions[0].kind !== 'separator' && anonContextActions[0].to === '/auth/email')
})

test('computeToolbarOverflowIndices: handles empty, fit-all, spacer collapse, priority order & separator deduplication', () => {
    assert.deepEqual(computeToolbarOverflowIndices(400, []), {
        hiddenIndices: [],
        showMoreTrigger: false,
        collapsedSpacerIndices: []
    })

    // Fit-all keeps everything visible without collapsing spacers
    assert.deepEqual(
        computeToolbarOverflowIndices(
            300,
            [
                { index: 0, kind: 'item', width: 80, priority: 0 },
                { index: 1, kind: 'spacer', width: 0, priority: 0 },
                { index: 2, kind: 'item', width: 100, priority: 0 }
            ],
            8
        ),
        {
            hiddenIndices: [],
            showMoreTrigger: false,
            collapsedSpacerIndices: []
        }
    )

    // Spacer-only collapse: 100 + 100 + 2*8 = 216 > 210, but without spacer 100 + 100 + 8 = 208 <= 210
    assert.deepEqual(
        computeToolbarOverflowIndices(
            210,
            [
                { index: 0, kind: 'item', width: 100, priority: 0 },
                { index: 1, kind: 'spacer', width: 0, priority: 0 },
                { index: 2, kind: 'item', width: 100, priority: 0 }
            ],
            8
        ),
        {
            hiddenIndices: [],
            showMoreTrigger: false,
            collapsedSpacerIndices: [1]
        }
    )

    // Priority (-1 before 0 before +1) and right-to-left tie-breaking
    // Items: idx 0 (60, p:+1), idx 1 (60, p:0), idx 2 (60, p:0), idx 3 (50, p:-1)
    // With width 185, gap 8, more 44:
    // - hide idx 3 (p:-1): 60+60+60 + 44 + 3*8 = 248 > 185
    // - hide idx 2 (p:0, rightmost): 60+60 + 44 + 2*8 = 180 <= 185
    assert.deepEqual(
        computeToolbarOverflowIndices(
            185,
            [
                { index: 0, kind: 'item', width: 60, priority: 1 },
                { index: 1, kind: 'item', width: 60, priority: 0 },
                { index: 2, kind: 'item', width: 60, priority: 0 },
                { index: 3, kind: 'item', width: 50, priority: -1 }
            ],
            8,
            44
        ),
        {
            hiddenIndices: [2, 3],
            showMoreTrigger: true,
            collapsedSpacerIndices: []
        }
    )

    // Width 120 hides idx 1 as well, keeping priority +1 item 0 visible
    assert.deepEqual(
        computeToolbarOverflowIndices(
            120,
            [
                { index: 0, kind: 'item', width: 60, priority: 1 },
                { index: 1, kind: 'item', width: 60, priority: 0 },
                { index: 2, kind: 'item', width: 60, priority: 0 },
                { index: 3, kind: 'item', width: 50, priority: -1 }
            ],
            8,
            44
        ),
        {
            hiddenIndices: [1, 2, 3],
            showMoreTrigger: true,
            collapsedSpacerIndices: []
        }
    )

    // Separator deduplication: leading, double, and trailing separators are hidden alongside overflowed items
    assert.deepEqual(
        computeToolbarOverflowIndices(
            130,
            [
                { index: 0, kind: 'separator', width: 1 },
                { index: 1, kind: 'item', width: 80, priority: -1 },
                { index: 2, kind: 'separator', width: 1 },
                { index: 3, kind: 'separator', width: 1 },
                { index: 4, kind: 'item', width: 80, priority: 1 },
                { index: 5, kind: 'separator', width: 1 }
            ],
            0,
            44
        ),
        {
            hiddenIndices: [0, 1, 2, 3, 5],
            showMoreTrigger: true,
            collapsedSpacerIndices: []
        }
    )

    // Keeps one separator between two remaining visible items while dropping duplicate separator
    assert.deepEqual(
        computeToolbarOverflowIndices(
            160,
            [
                { index: 0, kind: 'item', width: 50, priority: 1 },
                { index: 1, kind: 'separator', width: 1 },
                { index: 2, kind: 'separator', width: 1 },
                { index: 3, kind: 'item', width: 50, priority: 1 },
                { index: 4, kind: 'item', width: 80, priority: 0 }
            ],
            0,
            44
        ),
        {
            hiddenIndices: [2, 4],
            showMoreTrigger: true,
            collapsedSpacerIndices: []
        }
    )
})

test('computePortalMenuPosition: places below, flips above near bottom edge, and clamps to viewport', () => {
    // Plenty of space below -> opens below at trigger.bottom + gap
    assert.deepEqual(
        computePortalMenuPosition({
            triggerRect: { top: 40, left: 100, right: 180, bottom: 76, width: 80, height: 36 },
            menuWidth: 200,
            menuScrollHeight: 160,
            viewportWidth: 1024,
            viewportHeight: 768,
            align: 'left'
        }),
        {
            top: 80,
            left: 100,
            maxHeight: 400,
            placement: 'bottom'
        }
    )

    // Near bottom edge -> auto-flips above trigger
    assert.deepEqual(
        computePortalMenuPosition({
            triggerRect: { top: 680, left: 100, right: 180, bottom: 716, width: 80, height: 36 },
            menuWidth: 200,
            menuScrollHeight: 200,
            viewportWidth: 1024,
            viewportHeight: 768,
            align: 'left'
        }),
        {
            top: 476,
            left: 100,
            maxHeight: 400,
            placement: 'top'
        }
    )

    // Near right edge -> clamps left within viewportWidth - edgeMargin - menuWidth
    const rightClamped = computePortalMenuPosition({
        triggerRect: { top: 20, left: 900, right: 980, bottom: 56, width: 80, height: 36 },
        menuWidth: 220,
        menuScrollHeight: 500,
        viewportWidth: 1024,
        viewportHeight: 300,
        align: 'left'
    })
    assert.deepEqual(rightClamped, {
        top: 60,
        left: 796,
        maxHeight: 232,
        placement: 'bottom'
    })

    // Near left edge with align='right' -> clamps left to edgeMargin (8)
    const leftClamped = computePortalMenuPosition({
        triggerRect: { top: 40, left: 10, right: 90, bottom: 76, width: 80, height: 36 },
        menuWidth: 220,
        menuScrollHeight: 120,
        viewportWidth: 1024,
        viewportHeight: 768,
        align: 'right'
    })
    assert.deepEqual(leftClamped, {
        top: 80,
        left: 8,
        maxHeight: 400,
        placement: 'bottom'
    })
})

test('computePortalMenuPosition: clamps to enclosing boundsRect and tight spaces (<40px) without overflow', () => {
    // Container bounds narrower & shorter than viewport -> clamps maxHeight, left & maxWidth inside bounds
    assert.deepEqual(
        computePortalMenuPosition({
            triggerRect: { top: 64, left: 696, right: 776, bottom: 100, width: 80, height: 36 },
            menuWidth: 340,
            menuScrollHeight: 420,
            viewportWidth: 1024,
            viewportHeight: 768,
            align: 'left',
            boundsRect: { top: 56, left: 680, right: 1000, bottom: 300 }
        }),
        {
            top: 104,
            left: 680,
            maxHeight: 196,
            placement: 'bottom',
            maxWidth: 320
        }
    )

    // Near bottom of container bounds -> flips above inside boundsRect
    assert.deepEqual(
        computePortalMenuPosition({
            triggerRect: { top: 260, left: 710, right: 790, bottom: 296, width: 80, height: 36 },
            menuWidth: 220,
            menuScrollHeight: 240,
            viewportWidth: 1024,
            viewportHeight: 768,
            align: 'left',
            boundsRect: { top: 60, left: 700, right: 980, bottom: 320 }
        }),
        {
            top: 60,
            left: 710,
            maxHeight: 196,
            placement: 'top',
            maxWidth: 280
        }
    )

    // Tight space below (<40px) -> never forces >=40px or overflows container bottom
    const tightBelow = computePortalMenuPosition({
        triggerRect: { top: 112, left: 708, right: 788, bottom: 148, width: 80, height: 36 },
        menuWidth: 240,
        menuScrollHeight: 180,
        viewportWidth: 1024,
        viewportHeight: 768,
        align: 'left',
        boundsRect: { top: 100, left: 700, right: 860, bottom: 180 }
    })
    assert.deepEqual(tightBelow, {
        top: 152,
        left: 700,
        maxHeight: 28,
        placement: 'bottom',
        maxWidth: 160
    })
    assert.ok(tightBelow.top + tightBelow.maxHeight <= 180)

    // Tight space above (<40px) -> never forces >=40px or overflows container top
    const tightAbove = computePortalMenuPosition({
        triggerRect: { top: 128, left: 710, right: 790, bottom: 164, width: 80, height: 36 },
        menuWidth: 200,
        menuScrollHeight: 200,
        viewportWidth: 1024,
        viewportHeight: 768,
        align: 'left',
        boundsRect: { top: 100, left: 700, right: 900, bottom: 175 }
    })
    assert.deepEqual(tightAbove, {
        top: 100,
        left: 700,
        maxHeight: 24,
        placement: 'top',
        maxWidth: 200
    })
    assert.ok(tightAbove.top + tightAbove.maxHeight <= 124)
})

test('extractOverflowMenuEntries: maps toolbar primitives, SignatureTabs, ToggleSwitch, stepper, range, pills & deduplicates separators', () => {
    const events: string[] = []
    let tabValue = 'roadmap'
    let dualChecked = false
    let singleChecked = true
    let selectValue = 'open'
    let splitPercent = 50

    const fakeTabWrapperEl = { id: 'tab-wrapper' } as unknown as HTMLElement
    const fakeTabInnerEl = { id: 'tab-inner' } as unknown as HTMLElement
    const fakePlanningDomEl = {
        className: 'planning-stage-tabs',
        classList: { contains: () => false },
        contains: (target: unknown) => target === fakeTabInnerEl
    } as unknown as HTMLElement
    const registeredControls: ToolbarRegisteredControlEntry[] = [
        {
            kind: 'tabs',
            element: fakeTabInnerEl,
            ariaLabel: 'Registered stage view',
            items: [
                { id: 'burndown', label: 'Burndown' },
                { id: 'roadmap', label: 'Roadmap' }
            ],
            activeId: 'burndown',
            onChange: id => events.push(`reg-tab:${id}`)
        }
    ]
    void fakeTabWrapperEl

    const entries = extractOverflowMenuEntries({
        elements: [
            React.createElement(ToolbarSeparator, { key: 'leading-sep' }),
            React.createElement(ToolbarButton, {
                key: 'btn',
                label: 'Reset',
                onClick: () => events.push('btn-click')
            }),
            React.createElement(ToolbarLink, {
                key: 'lnk',
                label: 'Docs',
                to: '/docs',
                active: true,
                variant: 'danger'
            }),
            React.createElement(ToolbarDropdown, {
                key: 'dd',
                label: 'More',
                ariaLabel: 'Export actions',
                items: [
                    { key: 'csv', label: 'Export CSV', onSelect: () => events.push('dd-csv') },
                    { kind: 'separator', key: 'dd-sep' },
                    { key: 'png', label: 'Export PNG', onSelect: () => events.push('dd-png') }
                ]
            }),
            React.createElement(
                ToolbarSelect,
                {
                    key: 'sel',
                    value: selectValue,
                    ariaLabel: 'Issue filter',
                    onChange: event => {
                        selectValue = event.target.value
                        events.push(`select:${selectValue}`)
                    }
                },
                React.createElement('option', { value: 'open' }, 'Open'),
                React.createElement('option', { value: 'closed' }, 'Closed')
            ),
            React.createElement(SignatureTabs, {
                key: 'direct-tabs',
                idPrefix: 'direct-stage',
                mode: 'tabs',
                variant: 'segmented',
                ariaLabel: 'Direct stage tabs',
                items: [
                    { id: 'roadmap', label: 'Roadmap', badge: 3 },
                    { id: 'matrix', label: 'Matrix' },
                    { id: 'locked', label: 'Locked', disabled: true }
                ],
                activeId: tabValue,
                onChange: id => {
                    tabValue = id
                    events.push(`direct-tab:${id}`)
                }
            }),
            React.createElement(
                'div',
                { key: 'wrapped-planning', className: 'planning-stage-tabs' },
                React.createElement(SignatureTabs, {
                    idPrefix: 'wrapped-stage',
                    mode: 'tabs',
                    variant: 'segmented',
                    ariaLabel: 'Planning view',
                    items: [
                        { id: 'burndown', label: 'Burndown' },
                        { id: 'roadmap', label: 'Roadmap' }
                    ],
                    activeId: 'roadmap',
                    onChange: id => events.push(`wrapped-tab:${id}`)
                })
            ),
            React.createElement(
                'div',
                { key: 'wrapped-members', className: 'members-metric-tabs' },
                React.createElement(SignatureTabs, {
                    idPrefix: 'wrapped-members-tabs',
                    mode: 'tabs',
                    variant: 'segmented',
                    ariaLabel: 'Member metric',
                    items: [
                        { id: 'assigned', label: 'Assigned' },
                        { id: 'authored', label: 'Authored' }
                    ],
                    activeId: 'assigned',
                    onChange: id => events.push(`members-tab:${id}`)
                })
            ),
            React.createElement(ToggleSwitch, {
                key: 'dual-toggle',
                checked: dualChecked,
                offLabel: 'Public',
                onLabel: 'Private',
                ariaLabel: 'Visibility mode',
                onChange: next => {
                    dualChecked = next
                    events.push(`dual:${next}`)
                }
            }),
            React.createElement(ToggleSwitch, {
                key: 'single-toggle',
                checked: singleChecked,
                label: 'Show guides',
                onChange: next => {
                    singleChecked = next
                    events.push(`single:${next}`)
                }
            }),
            React.createElement(
                'button',
                {
                    key: 'raw-btn',
                    type: 'button',
                    className: 'border-layout-toggle-btn active',
                    onClick: () => events.push('raw-btn')
                },
                'Isolate'
            ),
            React.createElement(
                'div',
                { key: 'stepper', className: 'merge-bottom-stepper' },
                React.createElement(
                    'button',
                    { type: 'button', title: 'Previous choice', onClick: () => events.push('prev-choice') },
                    '<'
                ),
                React.createElement('span', { className: 'merge-bottom-stepper-label' }, '2 open'),
                React.createElement(
                    'button',
                    { type: 'button', title: 'Next choice', onClick: () => events.push('next-choice') },
                    '>'
                )
            ),
            React.createElement('input', {
                key: 'range',
                type: 'range',
                min: 5,
                max: 95,
                value: splitPercent,
                'aria-label': 'Split ratio',
                onChange: event => {
                    splitPercent = Number(event.currentTarget.value)
                    events.push(`range:${splitPercent}`)
                }
            }),
            React.createElement('span', { key: 'autosave', className: 'editor-autosave-pill' }, 'Saved'),
            React.createElement('span', { key: 'badge-pill', className: 'badge blue' }, 'A: v1.0.0'),
            React.createElement(ToolbarSpacer, { key: 'spacer' }),
            React.createElement(ToolbarSeparator, { key: 'dup-sep-1' }),
            React.createElement(ToolbarSeparator, { key: 'dup-sep-2' }),
            undefined,
            React.createElement(ToolbarSeparator, { key: 'trailing-sep' })
        ],
        domElements: [
            undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined,
            undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined,
            fakePlanningDomEl,
            undefined
        ],
        registeredControls
    })

    // No leading or trailing separator, and no consecutive separators
    assert.notEqual(entries[0]?.kind, 'separator')
    assert.notEqual(entries[entries.length - 1]?.kind, 'separator')
    for (let i = 1; i < entries.length; i++) {
        assert.equal(
            entries[i - 1].kind === 'separator' && entries[i].kind === 'separator',
            false,
            'Consecutive separators must be deduplicated'
        )
    }

    const resetBtn = entries.find(e => e.kind === 'action' && e.label === 'Reset')
    const docsLink = entries.find(e => e.kind === 'action' && e.label === 'Docs')
    assert.ok(resetBtn && resetBtn.kind === 'action')
    assert.ok(docsLink && docsLink.kind === 'action' && docsLink.to === '/docs' && docsLink.active && docsLink.tone === 'danger')
    resetBtn.onSelect?.()

    const ddHeading = entries.find(e => e.kind === 'heading' && e.label === 'Export actions')
    const csvEntry = entries.find(e => e.kind === 'action' && e.label === 'Export CSV')
    assert.ok(ddHeading)
    assert.ok(csvEntry && csvEntry.kind === 'action')
    csvEntry.onSelect?.()

    const selectHeading = entries.find(e => e.kind === 'heading' && e.label === 'Issue filter')
    const closedOpt = entries.find(e => e.kind === 'radio' && e.label === 'Closed')
    assert.ok(selectHeading)
    assert.ok(closedOpt && closedOpt.kind === 'radio' && !closedOpt.checked)
    closedOpt.onSelect?.()

    const directTabHeading = entries.find(e => e.kind === 'heading' && e.label === 'Direct stage tabs')
    const matrixRadio = entries.find(e => e.kind === 'radio' && e.label === 'Matrix')
    const lockedRadio = entries.find(e => e.kind === 'radio' && e.label === 'Locked')
    assert.ok(directTabHeading)
    assert.ok(matrixRadio && matrixRadio.kind === 'radio' && !matrixRadio.checked)
    assert.ok(lockedRadio && lockedRadio.kind === 'radio' && lockedRadio.disabled)
    matrixRadio.onSelect?.()
    lockedRadio.onSelect?.()

    const planningHeading = entries.find(e => e.kind === 'heading' && e.label === 'Planning view')
    const membersHeading = entries.find(e => e.kind === 'heading' && e.label === 'Member metric')
    const regHeading = entries.find(e => e.kind === 'heading' && e.label === 'Registered stage view')
    assert.ok(planningHeading)
    assert.ok(membersHeading)
    assert.ok(regHeading)

    const privateRadio = entries.find(e => e.kind === 'radio' && e.label === 'Private')
    const guidesCheckbox = entries.find(e => e.kind === 'checkbox' && e.label === 'Show guides')
    assert.ok(privateRadio && privateRadio.kind === 'radio' && !privateRadio.checked)
    assert.ok(guidesCheckbox && guidesCheckbox.kind === 'checkbox' && guidesCheckbox.checked)
    privateRadio.onSelect?.()
    guidesCheckbox.onSelect?.()

    const rawIsolate = entries.find(e => e.kind === 'action' && e.label === 'Isolate')
    assert.ok(rawIsolate && rawIsolate.kind === 'action' && rawIsolate.active)
    rawIsolate.onSelect?.()

    const stepperPrev = entries.find(e => e.kind === 'action' && e.title === 'Previous choice')
    const stepperInfo = entries.find(e => e.kind === 'info' && e.label === '2 open')
    const stepperNext = entries.find(e => e.kind === 'action' && e.title === 'Next choice')
    assert.ok(stepperPrev && stepperPrev.kind === 'action')
    assert.ok(stepperInfo)
    assert.ok(stepperNext && stepperNext.kind === 'action')
    stepperPrev.onSelect?.()
    stepperNext.onSelect?.()

    const rangeEntry = entries.find(e => e.kind === 'control' && e.ariaLabel === 'Split ratio')
    assert.ok(rangeEntry && rangeEntry.kind === 'control' && rangeEntry.min === 5 && rangeEntry.max === 95)
    rangeEntry.onValueChange?.(75)

    const autosaveInfo = entries.find(e => e.kind === 'info' && e.label === 'Saved')
    const badgeInfo = entries.find(e => e.kind === 'info' && e.label === 'A: v1.0.0')
    assert.ok(autosaveInfo)
    assert.ok(badgeInfo)

    assert.deepEqual(events, [
        'btn-click',
        'dd-csv',
        'select:closed',
        'direct-tab:matrix',
        'dual:true',
        'single:false',
        'raw-btn',
        'prev-choice',
        'next-choice',
        'range:75'
    ])
})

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

interface MockListener {
    (event: MockEvent): void
}

interface MockElementStyle {
    top?: string | number
    left?: string | number
    maxHeight?: string | number
    maxWidth?: string | number
    minWidth?: string | number
    display?: string
    [key: string]: string | number | undefined
}

interface MockGlobalEnv {
    document?: unknown
    window?: unknown
    Node?: unknown
    navigator?: unknown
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
    style: MockElementStyle = {}
    clientWidth = 1024
    clientHeight = 0
    offsetWidth = 200
    offsetHeight = 0
    scrollHeight = 160
    scrollTop = 0
    private _disabled = false

    constructor(tagName: string, ownerDocument: MockDocument, namespaceURI = 'http://www.w3.org/1999/xhtml') {
        super(1, ownerDocument)
        this.namespaceURI = namespaceURI
        this.tagName = namespaceURI === 'http://www.w3.org/1999/xhtml' ? tagName.toUpperCase() : tagName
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

    get classList() {
        return {
            contains: (cls: string) => this.className.split(/\s+/).filter(Boolean).includes(cls),
            add: (...classes: string[]) => {
                const next = new Set(this.className.split(/\s+/).filter(Boolean))
                classes.forEach(c => next.add(c))
                this.className = Array.from(next).join(' ')
            },
            remove: (...classes: string[]) => {
                const drop = new Set(classes)
                this.className = this.className.split(/\s+/).filter(c => c && !drop.has(c)).join(' ')
            },
            toggle: (cls: string, force?: boolean) => {
                const has = this.classList.contains(cls)
                const shouldAdd = force !== undefined ? force : !has
                if (shouldAdd) {
                    this.classList.add(cls)
                } else {
                    this.classList.remove(cls)
                }
                return shouldAdd
            }
        }
    }

    setAttribute(name: string, value: string): void {
        if (name === 'disabled') {
            this._disabled = true
        }
        this.attributes.set(name, String(value))
    }

    setAttributeNS(_namespace: string | null, name: string, value: string): void {
        this.setAttribute(name, value)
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

    removeAttributeNS(_namespace: string | null, name: string): void {
        this.removeAttribute(name)
    }

    matches(selector: string): boolean {
        const parts = selector.split(',').map(s => s.trim()).filter(Boolean)
        return parts.some(part => {
            if (part.startsWith('.')) {
                return part.slice(1).split('.').every(cls => this.classList.contains(cls))
            }
            const roleMatch = /^\[role="([^"]+)"\]$/.exec(part)
            if (roleMatch) {
                return this.getAttribute('role') === roleMatch[1]
            }
            return this.tagName.toLowerCase() === part.toLowerCase()
        })
    }

    closest(selector: string): MockDomElement | null {
        let cur: MockDomElement | null = this
        while (cur) {
            if (cur.matches(selector)) {
                return cur
            }
            cur = cur.parentElement
        }
        return null
    }

    querySelector(selector: string): MockDomElement | null {
        return this.querySelectorAll(selector)[0] ?? null
    }

    querySelectorAll(selector: string): MockDomElement[] {
        const out: MockDomElement[] = []
        const walk = (el: MockDomElement) => {
            for (const child of el.children) {
                if (child.matches(selector)) {
                    out.push(child)
                }
                walk(child)
            }
        }
        walk(this)
        return out
    }

    getBoundingClientRect() {
        return { top: 40, left: 100, right: 180, bottom: 76, width: 80, height: 36 }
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

    createElementNS(namespaceURI: string, tag: string): MockDomElement {
        return new MockDomElement(tag, this, namespaceURI)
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

async function withMockDom(run: (doc: MockDocument, root: MockDomElement) => Promise<void> | void): Promise<void> {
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
        cancelAnimationFrame: () => {},
        getComputedStyle: () => ({
            display: 'flex',
            paddingLeft: '0px',
            paddingRight: '0px',
            columnGap: '8px',
            gap: '8px',
            gridTemplateColumns: ''
        })
    }

    try {
        await run(doc, root)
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

test('ToolbarDropdown portal, keyboard navigation, outside click & toolbar.css contracts', async () => {
    const selected: string[] = []
    await withMockDom(async (doc, root) => {
        ReactDOM.render(
            React.createElement(
                StaticRouter,
                { location: '/products/prod-1' },
                React.createElement(ToolbarDropdown, {
                    label: 'Actions',
                    align: 'left',
                    items: [
                        { key: 'first', label: 'First action', onSelect: () => selected.push('first') },
                        { key: 'disabled', label: 'Disabled action', disabled: true },
                        { key: 'last', label: 'Last action', onSelect: () => selected.push('last') }
                    ]
                })
            ),
            root as unknown as Element
        )
        await new Promise(resolve => setTimeout(resolve, 25))

        const trigger = root.querySelector('.app-toolbar-dropdown-trigger')
        assert.ok(trigger)
        assert.equal(doc.body.querySelector('.app-toolbar-menu.is-portal'), null)

        // Click trigger -> opens portal menu directly inside document.body
        trigger.click()
        await new Promise(resolve => setTimeout(resolve, 25))

        const portalMenu = doc.body.querySelector('.app-toolbar-menu.is-portal')
        assert.ok(portalMenu, 'Expected dropdown menu rendered via React portal in document.body')
        assert.equal(portalMenu.parentElement, doc.body)
        assert.equal(root.querySelector('.app-toolbar-menu'), null)
        assert.equal(typeof portalMenu.style.top, 'string')
        assert.equal(typeof portalMenu.style.left, 'string')
        assert.equal(typeof portalMenu.style.maxHeight, 'string')

        const enabledItems = portalMenu.querySelectorAll('[role="menuitem"]').filter(el => !el.hasAttribute('disabled'))
        assert.equal(enabledItems.length, 2)

        // ArrowDown -> moves to first enabled item; ArrowDown -> skips disabled item to last; ArrowUp -> back to first
        doc.dispatchEvent({ type: 'keydown', key: 'ArrowDown', preventDefault: () => {} })
        assert.equal(doc.activeElement, enabledItems[0])
        doc.dispatchEvent({ type: 'keydown', key: 'ArrowDown', preventDefault: () => {} })
        assert.equal(doc.activeElement, enabledItems[1])
        doc.dispatchEvent({ type: 'keydown', key: 'ArrowUp', preventDefault: () => {} })
        assert.equal(doc.activeElement, enabledItems[0])
        doc.dispatchEvent({ type: 'keydown', key: 'End', preventDefault: () => {} })
        assert.equal(doc.activeElement, enabledItems[1])
        doc.dispatchEvent({ type: 'keydown', key: 'Home', preventDefault: () => {} })
        assert.equal(doc.activeElement, enabledItems[0])

        // Escape closes menu and restores focus to trigger
        doc.dispatchEvent({ type: 'keydown', key: 'Escape', preventDefault: () => {} })
        await new Promise(resolve => setTimeout(resolve, 25))
        assert.equal(doc.body.querySelector('.app-toolbar-menu.is-portal'), null)
        assert.equal(doc.activeElement, trigger)

        // Re-open and test outside pointerdown closes menu (while inside pointerdown keeps it open)
        trigger.click()
        await new Promise(resolve => setTimeout(resolve, 25))
        const reopenedMenu = doc.body.querySelector('.app-toolbar-menu.is-portal')
        assert.ok(reopenedMenu)

        doc.dispatchEvent({ type: 'pointerdown', target: reopenedMenu })
        await new Promise(resolve => setTimeout(resolve, 15))
        assert.ok(doc.body.querySelector('.app-toolbar-menu.is-portal'))

        const outsideEl = doc.createElement('div')
        doc.body.appendChild(outsideEl)
        doc.dispatchEvent({ type: 'pointerdown', target: outsideEl })
        await new Promise(resolve => setTimeout(resolve, 25))
        assert.equal(doc.body.querySelector('.app-toolbar-menu.is-portal'), null)

        // Re-open and verify Tab closes menu
        trigger.click()
        await new Promise(resolve => setTimeout(resolve, 25))
        assert.ok(doc.body.querySelector('.app-toolbar-menu.is-portal'))
        doc.dispatchEvent({ type: 'keydown', key: 'Tab', preventDefault: () => {} })
        await new Promise(resolve => setTimeout(resolve, 25))
        assert.equal(doc.body.querySelector('.app-toolbar-menu.is-portal'), null)
    })

    const toolbarCss = resolveFrontendSrcFile('styles', 'components', 'toolbar.css')
    assert.ok(/\.app-toolbar\s*\{[^}]*flex-wrap:\s*nowrap;/s.test(toolbarCss))
    assert.ok(/\.app-toolbar\.is-embedded\s*\{[^}]*height:\s*2\.25rem;\s*\n\s*min-height:\s*2\.25rem;/s.test(toolbarCss))
    assert.ok(/\.app-toolbar-btn\s*\{[^}]*height:\s*2\.25rem;\s*\n\s*min-height:\s*2\.25rem;/s.test(toolbarCss))
    assert.ok(/\.app-toolbar-select\s*\{[^}]*height:\s*2\.25rem;\s*\n\s*min-height:\s*2\.25rem;/s.test(toolbarCss))
    assert.ok(/max-width:\s*1023px[^@]*\.app-toolbar\.is-embedded\s*\{[^}]*height:\s*44px;\s*\n\s*min-height:\s*44px;/s.test(toolbarCss))
    assert.ok(/max-width:\s*1023px[^@]*\.app-toolbar-btn,\s*\n\s*\.app-toolbar-select\s*\{[^}]*height:\s*44px;/s.test(toolbarCss))
    assert.ok(toolbarCss.includes('.app-toolbar-more-dropdown.has-spacer'))
    assert.ok(/\.app-toolbar-menu\.is-portal\s*\{[^}]*position:\s*fixed;/s.test(toolbarCss))
    assert.ok(/\.is-toolbar-overflow-hidden\s*\{[^}]*display:\s*none\s*!important;/s.test(toolbarCss))

    const toolbarTsx = resolveFrontendSrcFile('scripts', 'components', 'toolbar', 'Toolbar.tsx')
    assert.ok(toolbarTsx.includes('app-toolbar-more-trigger'))
    assert.ok(toolbarTsx.includes('ReactDOM.createPortal'))
})

test('ToolbarDropdown: bounds inside enclosing sidebar container, hides scrollbar, and toggles Top/Bottom scroll arrows on vertical overflow', async () => {
    await withMockDom(async (doc, root) => {
        const stagePane = doc.createElement('div')
        stagePane.className = 'version-stage-pane'
        stagePane.getBoundingClientRect = () => ({
            top: 48,
            left: 720,
            right: 960,
            bottom: 280,
            width: 240,
            height: 232
        })
        root.appendChild(stagePane)

        const items: ToolbarDropdownItem[] = Array.from({ length: 8 }, (_, idx) => ({
            key: `action-${idx + 1}`,
            label: `Action item ${idx + 1} with long descriptive text`,
            onSelect: () => {}
        }))

        ReactDOM.render(
            React.createElement(
                StaticRouter,
                { location: '/products/prod-1/versions' },
                React.createElement(ToolbarDropdown, {
                    label: 'Actions',
                    align: 'left',
                    defaultOpen: true,
                    items
                })
            ),
            stagePane as unknown as Element
        )
        await new Promise(resolve => setTimeout(resolve, 25))

        const portalMenu = doc.body.querySelector('.app-toolbar-menu.is-portal')
        assert.ok(portalMenu)
        // Bounded to enclosing .version-stage-pane (width 240 - 2*4 = 232, bottom 280 - 4 - trigger.bottom 76 - 4 = 196)
        assert.equal(portalMenu.style.maxWidth, '232px')
        assert.equal(portalMenu.style.maxHeight, '196px')

        const listEl = portalMenu.querySelector('.app-toolbar-menu-items')
        assert.ok(listEl)

        // When everything fits -> no scroll arrow buttons rendered
        listEl.clientHeight = 200
        listEl.scrollHeight = 160
        listEl.scrollTop = 0
        listEl.dispatchEvent({ type: 'scroll' })
        await new Promise(resolve => setTimeout(resolve, 25))
        assert.equal(portalMenu.querySelector('.app-toolbar-menu-scroll-up'), null)
        assert.equal(portalMenu.querySelector('.app-toolbar-menu-scroll-down'), null)

        // When vertical overflow occurs -> renders Top & Bottom scroll arrows, Up disabled initially, Down enabled
        listEl.clientHeight = 120
        listEl.scrollHeight = 320
        listEl.scrollTop = 0
        listEl.dispatchEvent({ type: 'scroll' })
        await new Promise(resolve => setTimeout(resolve, 25))

        const upBtn = portalMenu.querySelector('.app-toolbar-menu-scroll-up')
        const downBtn = portalMenu.querySelector('.app-toolbar-menu-scroll-down')
        assert.ok(upBtn, 'Expected top scroll arrow button on vertical overflow')
        assert.ok(downBtn, 'Expected bottom scroll arrow button on vertical overflow')
        assert.equal(upBtn.getAttribute('role'), null)
        assert.equal(downBtn.getAttribute('role'), null)
        assert.equal(upBtn.disabled, true)
        assert.equal(downBtn.disabled, false)

        // Click Bottom arrow -> scrolls down and enables Top arrow
        downBtn.click()
        await new Promise(resolve => setTimeout(resolve, 25))
        assert.ok(listEl.scrollTop > 0)
        assert.equal(upBtn.disabled, false)
        assert.equal(downBtn.disabled, false)

        // Scroll to bottom -> Bottom arrow disables while Top arrow stays active
        downBtn.click()
        await new Promise(resolve => setTimeout(resolve, 25))
        downBtn.click()
        await new Promise(resolve => setTimeout(resolve, 25))
        assert.equal(listEl.scrollTop, 200)
        assert.equal(upBtn.disabled, false)
        assert.equal(downBtn.disabled, true)

        // Click Top arrow -> scrolls back up and re-enables Bottom arrow
        upBtn.click()
        await new Promise(resolve => setTimeout(resolve, 25))
        assert.ok(listEl.scrollTop < 200)
        assert.equal(downBtn.disabled, false)

        // Keyboard ArrowDown continues to cycle only real menu items (ignoring scroll arrow buttons)
        doc.dispatchEvent({ type: 'keydown', key: 'ArrowDown', preventDefault: () => {} })
        assert.equal(doc.activeElement?.getAttribute('role'), 'menuitem')

        // Overflow disappears -> scrollTop resets and arrows hide cleanly
        listEl.clientHeight = 360
        listEl.scrollHeight = 320
        listEl.dispatchEvent({ type: 'scroll' })
        await new Promise(resolve => setTimeout(resolve, 25))
        assert.equal(portalMenu.querySelector('.app-toolbar-menu-scroll-up'), null)
        assert.equal(portalMenu.querySelector('.app-toolbar-menu-scroll-down'), null)
        assert.equal(listEl.scrollTop, 0)
    })

    const toolbarCss = resolveFrontendSrcFile('styles', 'components', 'toolbar.css')
    assert.ok(/\.app-toolbar-menu\s*\{[^}]*height:\s*auto;[^}]*overflow:\s*hidden;/s.test(toolbarCss))
    assert.ok(/\.app-toolbar-menu-items\s*\{[^}]*overflow-y:\s*auto;[^}]*overflow-x:\s*hidden;[^}]*scrollbar-width:\s*none;[^}]*-ms-overflow-style:\s*none;/s.test(toolbarCss))
    assert.ok(/\.app-toolbar-menu-items::-webkit-scrollbar\s*\{[^}]*display:\s*none;/s.test(toolbarCss))
    assert.ok(/\.app-toolbar-menu-scroll-btn\s*\{/s.test(toolbarCss))
    assert.ok(/\.app-toolbar-menu-scroll-up\s*\{/s.test(toolbarCss))
    assert.ok(/\.app-toolbar-menu-scroll-down\s*\{/s.test(toolbarCss))
    assert.ok(/\.app-toolbar-menu-item\s*\{[^}]*min-width:\s*0;[^}]*max-width:\s*100%;[^}]*overflow:\s*hidden;/s.test(toolbarCss))
    assert.ok(/\.app-toolbar-menu-heading\s*\{[^}]*overflow:\s*hidden;[^}]*text-overflow:\s*ellipsis;/s.test(toolbarCss))
    assert.ok(/\.app-toolbar-menu-info\s*\{[^}]*overflow:\s*hidden;[^}]*text-overflow:\s*ellipsis;/s.test(toolbarCss))
    assert.ok(/\.app-toolbar-menu-control\s*\{[^}]*overflow:\s*hidden;/s.test(toolbarCss))
})
