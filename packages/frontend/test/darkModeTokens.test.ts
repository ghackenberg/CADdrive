import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import { createRequire } from 'node:module'
import * as path from 'node:path'
import test from 'node:test'

interface LintDesignTokensModule {
    lintDesignTokens: (options?: { rootDir?: string }) => {
        errors: Array<{ message: string }>
        definedTokens: string[]
    }
    MAX_TOTAL_TOKENS: number
}

function resolveFrontendRoot(): string {
    const candidates = [
        path.resolve(__dirname, '..', '..', '..'),
        path.resolve(__dirname, '..'),
        process.cwd()
    ]
    for (const candidate of candidates) {
        if (fs.existsSync(path.join(candidate, 'src', 'styles', 'root.css'))) {
            return candidate
        }
    }
    throw new Error(`Could not locate packages/frontend root from ${__dirname}`)
}

const frontendRoot = resolveFrontendRoot()
const nodeRequire = createRequire(__filename)
const { lintDesignTokens, MAX_TOTAL_TOKENS } = nodeRequire(
    path.join(frontendRoot, 'scripts', 'lint-design-tokens.cjs')
) as LintDesignTokensModule

function readFrontendFile(...segments: string[]): string {
    return fs.readFileSync(path.join(frontendRoot, ...segments), 'utf8')
}

function extractCssBlock(css: string, selectorPrefix: string): string {
    const idx = css.indexOf(selectorPrefix)
    assert.notEqual(idx, -1, `Expected block ${selectorPrefix} in root.css`)
    const start = css.indexOf('{', idx)
    assert.notEqual(start, -1, `Expected opening brace for ${selectorPrefix}`)
    let depth = 0
    for (let i = start; i < css.length; i++) {
        if (css[i] === '{') {
            depth += 1
        } else if (css[i] === '}') {
            depth -= 1
            if (depth === 0) {
                return css.slice(start + 1, i)
            }
        }
    }
    throw new Error(`Unclosed CSS block for ${selectorPrefix}`)
}

function parseCssCustomProps(blockBody: string): Record<string, string> {
    const props: Record<string, string> = {}
    for (const match of blockBody.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
        props[match[1]] = match[2].trim()
    }
    return props
}

function resolveColor(
    rawValue: string,
    vars: Record<string, string>,
    backdropRgb?: [number, number, number]
): [number, number, number] {
    let value = rawValue.trim()
    for (let pass = 0; pass < 4; pass++) {
        value = value.replace(/var\((--[a-z0-9-]+)\)/g, (_, name: string) => vars[name] || '')
    }
    const hexMatch = value.match(/^#([0-9a-f]{6})$/i)
    if (hexMatch) {
        const hex = hexMatch[1]
        return [
            parseInt(hex.slice(0, 2), 16),
            parseInt(hex.slice(2, 4), 16),
            parseInt(hex.slice(4, 6), 16)
        ]
    }
    const rgbMatch = value.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i)
    if (rgbMatch) {
        const r = Number(rgbMatch[1])
        const g = Number(rgbMatch[2])
        const b = Number(rgbMatch[3])
        const a = rgbMatch[4] !== undefined ? Number(rgbMatch[4]) : 1
        if (a < 1 && backdropRgb) {
            return [
                Math.round(r * a + backdropRgb[0] * (1 - a)),
                Math.round(g * a + backdropRgb[1] * (1 - a)),
                Math.round(b * a + backdropRgb[2] * (1 - a))
            ]
        }
        return [r, g, b]
    }
    throw new Error(`Unable to resolve CSS color value "${rawValue}" -> "${value}"`)
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
    const channel = (c: number) => {
        const s = c / 255
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
    }
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

function contrastRatio(fg: [number, number, number], bg: [number, number, number]): number {
    const l1 = relativeLuminance(fg)
    const l2 = relativeLuminance(bg)
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

test('root.css keeps exact variable parity between :root and :root[data-theme="dark"] (excluding --layer-*)', () => {
    const rootCss = readFrontendFile('src', 'styles', 'root.css')
    const lightBlock = extractCssBlock(rootCss, ':root {')
    const darkBlock = extractCssBlock(rootCss, ':root[data-theme="dark"] {')

    assert.match(lightBlock, /color-scheme:\s*light;/)
    assert.match(darkBlock, /color-scheme:\s*dark;/)

    const lightVars = parseCssCustomProps(lightBlock)
    const darkVars = parseCssCustomProps(darkBlock)

    const lightComparable = Object.keys(lightVars).filter(name => !name.startsWith('--layer-')).sort()
    const darkComparable = Object.keys(darkVars).filter(name => !name.startsWith('--layer-')).sort()

    assert.deepEqual(darkComparable, lightComparable)
    assert.equal(darkComparable.some(name => name.startsWith('--layer-')), false)
    assert.ok(lightVars['--layer-dropdown'])
    assert.ok(lightVars['--layer-modal'])
})

test('tokens.css maintains the strict 12-token budget and passes design token lint', () => {
    const result = lintDesignTokens({ rootDir: frontendRoot })
    assert.equal(result.errors.length, 0, result.errors.map(e => e.message).join('\n'))
    assert.equal(result.definedTokens.length, 12)
    assert.equal(MAX_TOTAL_TOKENS, 12)
})

test('light and dark theme color tokens satisfy WCAG AA contrast ratios across surfaces, accents, header, and HUD', () => {
    const rootCss = readFrontendFile('src', 'styles', 'root.css')
    const lightVars = parseCssCustomProps(extractCssBlock(rootCss, ':root {'))
    const darkVars = {
        ...lightVars,
        ...parseCssCustomProps(extractCssBlock(rootCss, ':root[data-theme="dark"] {'))
    }

    const textPairs: Array<[string, string, number]> = [
        ['--ink-primary', '--surface-card', 4.5],
        ['--ink-strong', '--surface-card', 4.5],
        ['--ink-label', '--surface-card', 4.5],
        ['--ink-secondary', '--surface-card', 4.5],
        ['--ink-muted', '--surface-card', 4.5],
        ['--ink-primary', '--surface-subtle', 4.5],
        ['--ink-muted', '--surface-subtle', 4.5],
        ['--ink-primary', '--surface-muted', 4.5],
        ['--ink-muted', '--surface-muted', 4.5],
        ['--ink-primary', '--surface-canvas', 4.5],
        ['--ink-muted', '--surface-canvas', 4.5],
        ['--ink-primary', '--stage-bg', 4.5],
        ['--header-ink', '--header-bg', 4.5],
        ['--header-ink-muted', '--header-bg', 4.5],
        ['--ink-inverse', '--header-ink', 4.5],
        ['--ink-inverse', '--ink-strong', 4.5],
        ['--ink-inverse', '--ink-muted', 4.5],
        ['--ink-on-accent', '--accent-primary', 4.5],
        ['--ink-on-accent', '--accent-primary-hover', 4.5],
        ['--ink-on-accent', '--accent-focus', 4.5],
        ['--ink-on-accent', '--accent-indigo', 4.5],
        ['--ink-on-accent', '--accent-danger', 4.5],
        ['--ink-inverse', '--red', 4.5],
        ['--ink-inverse', '--green', 4.5],
        ['--ink-inverse', '--blue', 4.5],
        ['--red', '--surface-card', 4.5],
        ['--green', '--surface-card', 4.5],
        ['--blue', '--surface-card', 4.5],
        ['--accent-primary-ink', '--accent-primary-tint', 4.5],
        ['--accent-primary-ink', '--accent-primary-soft', 4.5],
        ['--accent-primary-ink', '--accent-primary-tint-hover', 4.5],
        ['--accent-info-ink', '--accent-info-bg', 4.5],
        ['--accent-info-ink-strong', '--accent-info-bg', 4.5],
        ['--accent-info-ink-strong', '--accent-info-bg-hover', 4.5],
        ['--accent-info-ink-strong', '--surface-pill', 4.5],
        ['--accent-indigo-ink', '--accent-indigo-bg', 4.5],
        ['--accent-purple-ink', '--accent-purple-bg', 4.5],
        ['--accent-warning-ink', '--accent-warning-bg', 4.5],
        ['--accent-danger-ink', '--accent-danger-bg', 4.5],
        ['--accent-danger-ink', '--accent-danger-tint-hover', 4.5],
        ['--ink-inverse', '--ink-label', 4.5],
        ['--accent-primary-ink', '--surface-card', 4.5],
        ['--accent-danger-ink', '--surface-card', 4.5],
        ['--accent-info-ink-strong', '--surface-card', 4.5],
        ['--hud-ink', '--hud-bg', 4.5],
        ['--code-ink', '--code-bg', 4.5],
        ['--ink-label', '--border-subtle', 4.5],
        ['--accent-primary', '--surface-card', 3.0],
        ['--accent-focus', '--surface-card', 3.0],
        ['--accent-danger', '--surface-card', 3.0],
        ['--accent-warning', '--surface-card', 3.0]
    ]

    for (const [themeName, vars] of [['light', lightVars], ['dark', darkVars]] as const) {
        const cardBg = resolveColor(vars['--surface-card'], vars)
        for (const [fgToken, bgToken, minRatio] of textPairs) {
            const bg = resolveColor(vars[bgToken], vars, cardBg)
            const fg = resolveColor(vars[fgToken], vars, bg)
            const ratio = contrastRatio(fg, bg)
            assert.ok(
                ratio >= minRatio,
                `${themeName} contrast failed for ${fgToken} on ${bgToken}: ${ratio.toFixed(2)}:1 < ${minRatio}:1`
            )
        }
    }
})

test('Phase 6b monochrome icons use .app-mono-icon without inverting colored assets or duplicating CSS invert rules', () => {
    const monoTargets = [
        'src/scripts/main.tsx',
        'src/scripts/components/layout/AppHeader.tsx',
        'src/scripts/components/links/IssuesLink.tsx',
        'src/scripts/components/links/ProductLink.tsx',
        'src/scripts/components/links/ProductsLink.tsx',
        'src/scripts/components/links/VersionsLink.tsx',
        'src/scripts/components/snippets/ProductFooter.tsx',
        'src/scripts/components/views/AuthCode.tsx',
        'src/scripts/components/views/AuthConsent.tsx',
        'src/scripts/components/views/AuthDownload.tsx',
        'src/scripts/components/views/AuthEmail.tsx',
        'src/scripts/components/views/AuthName.tsx',
        'src/scripts/components/views/AuthPicture.tsx',
        'src/scripts/components/views/AuthWelcome.tsx',
        'src/scripts/components/views/Product.tsx',
        'src/scripts/components/views/ProductIssue.tsx',
        'src/scripts/components/views/ProductVersion.tsx',
        'src/scripts/components/views/Loading.tsx',
        'src/scripts/components/views/Missing.tsx',
        'src/scripts/components/widgets/CommentView.tsx',
        'src/scripts/components/widgets/ProductImage.tsx',
        'src/scripts/components/widgets/FileView3D.tsx',
        'src/scripts/components/widgets/ProductView3D.tsx'
    ]

    for (const relPath of monoTargets) {
        const src = readFrontendFile(relPath)
        assert.ok(src.includes('app-mono-icon'), `Expected app-mono-icon in ${relPath}`)
    }

    const coloredAssetHolders = [
        'src/scripts/components/editor/PartPaletteDrawer.tsx',
        'src/scripts/components/editor/HistoryTreeDrawer.tsx',
        'src/scripts/components/merge/MergeCards.tsx',
        'src/scripts/components/merge/MergeDecisionPanel.tsx',
        'src/scripts/components/merge/MergeResultTree.tsx',
        'src/scripts/components/views/ProductVersionMergeModal.tsx',
        'src/scripts/components/widgets/UserPicture.tsx',
        'src/scripts/components/values/ProductUserPicture.tsx'
    ]
    for (const relPath of coloredAssetHolders) {
        const src = readFrontendFile(relPath)
        assert.equal(src.includes('app-mono-icon'), false, `Colored asset holder ${relPath} must not use app-mono-icon`)
    }

    const iconCss = readFrontendFile('src', 'styles', 'classes', 'icon.css')
    assert.match(iconCss, /:root\[data-theme="dark"\]\s+\.app-mono-icon\s*\{[^}]*filter:\s*invert\(1\)/s)

    const issueThreadCss = readFrontendFile('src', 'styles', 'widgets', 'IssueThread.css')
    assert.equal(issueThreadCss.includes(':root[data-theme="dark"] .chat-action-badge img'), false)

    const editorSrc = readFrontendFile('src', 'scripts', 'components', 'views', 'ProductVersionEditor.tsx')
    assert.equal(editorSrc.includes('app-mono-icon'), false)

    const modelTreeDiffSrc = readFrontendFile('src', 'scripts', 'components', 'widgets', 'ModelTreeDiff.tsx')
    assert.equal(modelTreeDiffSrc.includes('app-mono-icon'), false)
    assert.equal(modelTreeDiffSrc.includes('/src/images/types/'), false)
    assert.ok(modelTreeDiffSrc.includes('<ModelNodeTypeIcon'))

    const badgeCss = readFrontendFile('src', 'styles', 'classes', 'badge.css')
    assert.equal(badgeCss.includes('--blue-alpha-50'), false)
    assert.equal(badgeCss.includes('--green-alpha-50'), false)
    assert.equal(badgeCss.includes('--red-alpha-50'), false)

    const modelGraphCss = readFrontendFile('src', 'styles', 'widgets', 'ModelGraph.css')
    assert.equal(modelGraphCss.includes('--green-alpha-50'), false)
    assert.equal(modelGraphCss.includes('--red-alpha-50'), false)
    assert.equal(modelGraphCss.includes('--blue-alpha-50'), false)

    assert.match(issueThreadCss, /\.chat-system-pill-icon\s*\{[^}]*background-color:\s*var\(--ink-secondary\)/s)
})
