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
const { lintDesignTokens } = nodeRequire(
    path.join(frontendRoot, 'scripts', 'lint-design-tokens.cjs')
) as LintDesignTokensModule

const BASE_TOKENS_CSS = `:root {
    --font-size-xs: 0.75rem;
    --font-size-sm: 0.8125rem;
    --font-size-md: 0.875rem;
    --space-xs: 0.25rem;
    --space-sm: 0.375rem;
    --space-md: 0.5rem;
    --space-lg: 0.75rem;
    --radius-sm: 0.5rem;
    --radius-pill: 999px;
    --safe-top: max(var(--space-lg), env(safe-area-inset-top));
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

test('1. Repo audit gate: packages/frontend/src passes design token linter with 0 errors', () => {
    const result = lintDesignTokens({ rootDir: frontendRoot })
    assert.equal(result.errors.length, 0, result.errors.map(err => err.message).join('\n'))
    assert.ok(result.checkedCssFiles >= 42)
    assert.ok(result.checkedScriptFiles >= 139)
    assert.ok(result.definedTokens.includes('--space-md'))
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

test('3. CSS positive tests: accepts design tokens, 0/auto, 50% positions, and token-based calc()', () => {
    withFixture(
        {
            'src/styles/good.css': `
.good-box {
    padding: var(--space-md);
    padding-top: var(--safe-top);
    padding-bottom: env(safe-area-inset-bottom);
    margin: 0 auto;
    border-radius: var(--radius-pill);
    padding-left: calc(var(--space-lg) - var(--space-xs));
}
.good-centered {
    position: relative;
    top: 50%;
    left: 50%;
    border-radius: 50%;
}
.good-uvr-row {
    padding: var(--space-sm) var(--space-sm) var(--space-sm) calc(var(--space-md) + var(--uvr-depth, 0) * var(--space-lg));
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
    <div style={{ backgroundColor: color, paddingLeft: 'var(--space-md)', margin: 0 }}>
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
