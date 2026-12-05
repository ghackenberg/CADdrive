import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as path from 'node:path'
import test from 'node:test'

import * as React from 'react'
import * as ReactDOMServer from 'react-dom/server'
import { StaticRouter } from 'react-router-dom'

import { IssueRead, UserRead, VersionRead } from 'productboard-common'

import { EditIcon, IssueIcon, MilestoneIcon, PlusIcon } from '../src/scripts/components/icons/EditorIcons'
import {
    Toolbar,
    ToolbarButton,
    ToolbarDropdown,
    ToolbarDropdownItem,
    ToolbarGroup,
    ToolbarSelect,
    ToolbarSeparator,
    ToolbarSpacer
} from '../src/scripts/components/toolbar/Toolbar'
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
    assert.ok(/\.app-toolbar-btn\.success\s+span\.badge[^{]*\{[^}]*color:\s*#ffffff;/s.test(badgeCss))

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
