import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import { createRequire } from 'node:module'
import * as os from 'node:os'
import * as path from 'node:path'
import test from 'node:test'

interface DesignTokenLintError {
    file: string
    line: number
    rule: string
    property: string
    value: string
    message: string
}

interface DesignTokenLintResult {
    errors: DesignTokenLintError[]
    checkedCssFiles: number
    checkedScriptFiles: number
    definedTokens: string[]
}

interface LintDesignTokensModule {
    lintDesignTokens: (options?: { rootDir?: string }) => DesignTokenLintResult
    MAX_TOTAL_TOKENS: number
    MIN_SPACE_TOKENS: number
    MAX_SPACE_TOKENS: number
    MAX_FONT_SIZE_TOKENS: number
    MAX_RADIUS_TOKENS: number
}

function resolveFrontendRoot(): string {
    const candidates = [
        path.resolve(__dirname, '..', '..', '..'),
        path.resolve(__dirname, '..'),
        process.cwd()
    ]
    for (const candidate of candidates) {
        const linterPath = path.join(candidate, 'scripts', 'lint-design-tokens.cjs')
        if (fs.existsSync(linterPath)) {
            return candidate
        }
    }
    throw new Error(`Could not locate scripts/lint-design-tokens.cjs from ${__dirname}`)
}

const frontendRoot = resolveFrontendRoot()
const nodeRequire = createRequire(__filename)
const {
    lintDesignTokens,
    MAX_TOTAL_TOKENS,
    MIN_SPACE_TOKENS,
    MAX_SPACE_TOKENS,
    MAX_FONT_SIZE_TOKENS,
    MAX_RADIUS_TOKENS
} = nodeRequire(
    path.join(frontendRoot, 'scripts', 'lint-design-tokens.cjs')
) as LintDesignTokensModule

const BASE_TOKENS_CSS = `:root {
    --font-size-xs: 0.75rem;
    --font-size-sm: 0.8125rem;
    --font-size-md: 0.875rem;
    --space-sm: 0.5rem;
    --space-lg: 1rem;
    --radius-sm: 0.5rem;
    --radius-pill: 999px;
}
`

function withFixture(
    files: Record<string, string>,
    run: (rootDir: string) => void
): void {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'caddrive-design-tokens-'))
    try {
        const defaults: Record<string, string> = {
            'src/styles/tokens.css': BASE_TOKENS_CSS,
            'src/styles/root.css': '@import url(./tokens.css);\n'
        }
        const merged = { ...defaults, ...files }
        for (const [relPath, content] of Object.entries(merged)) {
            const fullPath = path.join(tempDir, relPath)
            fs.mkdirSync(path.dirname(fullPath), { recursive: true })
            fs.writeFileSync(fullPath, content, 'utf8')
        }
        run(tempDir)
    } finally {
        fs.rmSync(tempDir, { recursive: true, force: true })
    }
}

test('1. Repo audit gate: packages/frontend/src passes design token linter with 0 errors and exactly 12 tokens (2 space tokens)', () => {
    const result = lintDesignTokens({ rootDir: frontendRoot })
    assert.equal(result.errors.length, 0, result.errors.map(err => err.message).join('\n'))
    assert.ok(result.checkedCssFiles >= 42)
    assert.ok(result.checkedScriptFiles >= 139)
    assert.equal(result.definedTokens.length, 12)
    assert.equal(MAX_TOTAL_TOKENS, 12)
    assert.equal(MIN_SPACE_TOKENS, 2)
    assert.equal(MAX_SPACE_TOKENS, 2)
    assert.equal(MAX_FONT_SIZE_TOKENS, 6)
    assert.equal(MAX_RADIUS_TOKENS, 4)
    const spaceTokens = result.definedTokens.filter(t => t.startsWith('--space-'))
    assert.deepEqual(spaceTokens, ['--space-lg', '--space-sm'])
    assert.ok(result.definedTokens.includes('--font-size-md'))
    assert.ok(result.definedTokens.includes('--radius-pill'))
})

test('2. CSS negative tests: rejects raw spacing, font-size, radius, and % font-size outside tokens.css', () => {
    withFixture(
        {
            'src/styles/bad.css': `
.bad-box {
    padding: 0.45rem;
    font-size: 0.78rem;
    gap: 12px;
    border-radius: 0.65rem;
}
.bad-heading {
    font-size: 150%;
}
`
        },
        rootDir => {
            const result = lintDesignTokens({ rootDir })
            assert.equal(result.errors.length, 5, result.errors.map(err => err.message).join('\n'))
            assert.deepEqual(
                result.errors.map(err => err.property),
                ['padding', 'font-size', 'gap', 'border-radius', 'font-size']
            )
            assert.ok(result.errors.every(err => err.rule === 'css-design-token'))
        }
    )
})

test('3. CSS positive tests: accepts design tokens, 0/auto, safe-area max(), border compensation, -1*, container offsets & 50% radii', () => {
    withFixture(
        {
            'src/styles/good.css': `
.good-box {
    padding: var(--space-sm);
    padding-top: max(var(--space-lg), env(safe-area-inset-top));
    padding-bottom: env(safe-area-inset-bottom);
    padding-left: calc(var(--space-sm) - 1px);
    margin: 0 auto;
    margin-top: -1px;
    margin-bottom: calc(-1 * var(--space-lg));
    margin-left: calc(-1 * var(--space-lg) + 0.5px);
    border-radius: var(--radius-pill);
}
.good-table {
    border-spacing: var(--space-lg);
}
.good-centered {
    position: relative;
    top: 50%;
    left: 50%;
    border-radius: 50%;
}
.good-container-offsets {
    position: absolute;
    right: calc(20em + var(--space-lg));
    left: calc(60px + var(--space-sm));
    bottom: calc(52% + var(--space-sm));
    top: 4.05rem;
}
.good-landscape-sheet {
    position: absolute;
    right: calc(min(21rem, 48vw) + var(--space-lg));
}
.good-uvr-row {
    padding: var(--space-sm) var(--space-sm) var(--space-sm) calc(var(--space-sm) + var(--uvr-depth, 0) * var(--space-lg));
}
`
        },
        rootDir => {
            const result = lintDesignTokens({ rootDir })
            assert.equal(result.errors.length, 0, result.errors.map(err => err.message).join('\n'))
        }
    )
})

test('4. TSX negative tests: rejects static unit strings, template literals, CSSProperties & imperative DOM styles', () => {
    withFixture(
        {
            'src/scripts/BadComponent.tsx': `
import * as React from 'react'

const cardStyle: React.CSSProperties = {
    padding: '0.5rem'
}

export const BadComponent = ({ depth }: { depth: number }) => {
    const applyDom = (el: HTMLElement) => {
        el.style.paddingTop = '12px'
        el.style.setProperty('margin-left', '1rem')
    }
    return (
        <div style={cardStyle} ref={el => { if (el) applyDom(el) }}>
            <p style={{ fontSize: '0.88rem' }}>Alert</p>
            <span style={{ marginLeft: '0.5em' }}>Label</span>
            <div style={{ paddingLeft: \`\${0.5 + depth * 0.85}rem\` }}/>
        </div>
    )
}
`
        },
        rootDir => {
            const result = lintDesignTokens({ rootDir })
            assert.equal(result.errors.length, 6, result.errors.map(err => err.message).join('\n'))
            const props = result.errors.map(err => err.property).sort()
            assert.deepEqual(
                props,
                ['fontSize', 'margin-left', 'marginLeft', 'padding', 'paddingLeft', 'paddingTop']
            )
        }
    )
})

test('5. TSX positive tests: accepts dynamic runtime coordinates/splits, non-spacing styles, CSS vars & Recharts margin', () => {
    withFixture(
        {
            'src/scripts/GoodComponent.tsx': `
import * as React from 'react'

export const GoodComponent = ({
    splitRatio,
    touchGhost,
    color,
    depth,
    progressPct
}: {
    splitRatio: number
    touchGhost: { x: number; y: number }
    color: string
    depth: number
    progressPct: number
}) => (
    <div style={{ backgroundColor: color, paddingLeft: 'var(--space-sm)', margin: 0 }}>
        <div style={{ left: \`\${splitRatio * 100}%\` }}/>
        <div style={{ left: touchGhost.x, top: touchGhost.y }}/>
        <div style={{ width: \`\${progressPct}%\`, padding: 0, margin: 'auto' }}/>
        <div style={{ '--uvr-depth': depth } as React.CSSProperties}/>
        <LineChart margin={{ top: 20, right: 20, bottom: 20, left: 20 }}/>
    </div>
)
`
        },
        rootDir => {
            const result = lintDesignTokens({ rootDir })
            assert.equal(result.errors.length, 0, result.errors.map(err => err.message).join('\n'))
        }
    )
})

test('6. Undefined tokens: detects missing token references and missing tokens.css import order', () => {
    withFixture(
        {
            'src/styles/root.css': '@import url(./other.css);\n@import url(./tokens.css);\n',
            'src/styles/other.css': '.bad-token { padding: var(--space-does-not-exist); }\n',
            'src/scripts/BadToken.tsx': `
export const BadToken = () => <div style={{ fontSize: 'var(--font-size-missing)' }}/>
`
        },
        rootDir => {
            const result = lintDesignTokens({ rootDir })
            const rules = result.errors.map(err => err.rule)
            assert.ok(rules.includes('tokens-import-first'))
            assert.ok(rules.includes('undefined-token'))
            const undefinedValues = result.errors
                .filter(err => err.rule === 'undefined-token')
                .map(err => err.value)
            assert.deepEqual(undefinedValues, ['--space-does-not-exist', '--font-size-missing'])
        }
    )
})

test('7. Token budget caps: rejects >12 total, >2 space, <2 space, >6 font-size, and >4 radius tokens', () => {
    withFixture(
        {
            'src/styles/tokens.css': `:root {
    --font-size-a: 0.75rem;
    --font-size-b: 0.8125rem;
    --font-size-c: 0.875rem;
    --font-size-d: 1rem;
    --font-size-e: 1.125rem;
    --font-size-f: 1.5rem;
    --font-size-g: 2rem;
    --space-a: 0.25rem;
    --space-b: 0.5rem;
    --space-c: 1rem;
    --radius-a: 0.25rem;
    --radius-b: 0.5rem;
    --radius-c: 0.75rem;
    --radius-d: 1rem;
    --radius-e: 999px;
    --extra-token: 1;
}
`
        },
        rootDir => {
            const result = lintDesignTokens({ rootDir })
            const budgetErrors = result.errors.filter(err => err.rule === 'token-budget-exceeded')
            assert.deepEqual(
                budgetErrors.map(err => err.property).sort(),
                ['font-size', 'radius', 'space', 'total']
            )
        }
    )

    withFixture(
        {
            'src/styles/tokens.css': `:root {
    --font-size-sm: 0.8125rem;
    --space-sm: 0.5rem;
    --radius-sm: 0.5rem;
}
`
        },
        rootDir => {
            const result = lintDesignTokens({ rootDir })
            const minErrors = result.errors.filter(err => err.rule === 'token-budget-minimum')
            assert.equal(minErrors.length, 1)
            assert.equal(minErrors[0].property, 'space')
        }
    )
})

test('8. Disallowed token prefixes: rejects --space-em-*, --space-rhythm-*, --*-stroke, --radius-em-*, --safe-*, --layout-*', () => {
    withFixture(
        {
            'src/styles/tokens.css': `:root {
    --space-em-sm: 0.5em;
    --space-rhythm-y: 0.5rem;
    --space-md-stroke: calc(var(--space-sm) - 1px);
    --space-sm: 0.5rem;
    --radius-em-sm: 0.5em;
    --safe-top: env(safe-area-inset-top);
    --layout-sidebar-width: 20em;
}
`
        },
        rootDir => {
            const result = lintDesignTokens({ rootDir })
            const disallowed = result.errors
                .filter(err => err.rule === 'disallowed-token-definition')
                .map(err => err.value)
                .sort()
            assert.deepEqual(disallowed, [
                '--layout-sidebar-width',
                '--radius-em-sm',
                '--safe-top',
                '--space-em-sm',
                '--space-md-stroke',
                '--space-rhythm-y'
            ])
        }
    )
})

test('9. CSS negative border-compensation & position offset tests: rejects raw px/rem offsets and invalid math', () => {
    withFixture(
        {
            'src/styles/bad-math.css': `
.bad-math {
    padding: calc(var(--space-sm) + 12px);
    padding-left: calc(10px - 1px);
    padding-right: -1px;
    margin: 1px;
    top: 12px;
    left: 0.75rem;
    right: 1em;
    bottom: calc(20em + 16px);
}
`
        },
        rootDir => {
            const result = lintDesignTokens({ rootDir })
            assert.equal(result.errors.length, 8, result.errors.map(err => err.message).join('\n'))
            assert.deepEqual(
                result.errors.map(err => err.property),
                ['padding', 'padding-left', 'padding-right', 'margin', 'top', 'left', 'right', 'bottom']
            )
            assert.ok(result.errors.every(err => err.rule === 'css-design-token'))
        }
    )
})

test('10. Strict 2-step negative tests: rejects raw border-spacing, multipliers/divisors on --space-*, and multi-space calc()', () => {
    withFixture(
        {
            'src/styles/bad-2step.css': `
.bad-2step {
    border-spacing: 1.5em;
    padding: calc(var(--space-lg) * 2);
    padding-left: calc(2 * var(--space-sm));
    padding-right: calc(var(--space-lg) / 2);
    margin: calc(var(--space-lg) + var(--space-sm));
    gap: calc(var(--space-lg) + var(--space-sm) - 0.5px);
    top: calc(var(--space-lg) * 1.5);
    left: max(var(--space-sm), var(--space-lg));
}
`
        },
        rootDir => {
            const result = lintDesignTokens({ rootDir })
            assert.equal(result.errors.length, 8, result.errors.map(err => err.message).join('\n'))
            assert.deepEqual(
                result.errors.map(err => err.property),
                ['border-spacing', 'padding', 'padding-left', 'padding-right', 'margin', 'gap', 'top', 'left']
            )
            assert.ok(result.errors.every(err => err.rule === 'css-design-token'))
        }
    )
})
