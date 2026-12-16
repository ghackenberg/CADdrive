import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as path from 'node:path'
import test from 'node:test'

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

test('ProductList CSS grid keeps uniform tile widths without stretching sparse last-row items', () => {
    const css = resolveFrontendSrcFile('styles', 'widgets', 'ProductList.css')
    const rootCss = resolveFrontendSrcFile('styles', 'root.css')
    const productTsx = resolveFrontendSrcFile('scripts', 'components', 'views', 'Product.tsx')

    assert.ok(rootCss.includes('@import url(./widgets/ProductList.css);'))
    assert.ok(productTsx.includes("className='widget product_list'"))

    const listBlockMatch = css.match(/\.widget\.product_list\s*\{([^}]*)\}/)
    assert.ok(listBlockMatch, 'Expected .widget.product_list rule')
    const listBlock = listBlockMatch[1]
    assert.match(listBlock, /display:\s*grid;/)
    assert.match(listBlock, /grid-template-columns:\s*repeat\(\s*auto-fill\s*,\s*minmax\(\s*min\(\s*100%\s*,\s*28em\s*\)\s*,\s*1fr\s*\)\s*\);/)
    assert.match(listBlock, /align-items:\s*stretch;/)
    assert.match(listBlock, /gap:\s*var\(--space-lg\);/)
    assert.equal(/flex-wrap\s*:/.test(listBlock), false)

    const itemBlockMatch = css.match(/\.widget\.product_list\s*>\s*a\s*\{([^}]*)\}/)
    assert.ok(itemBlockMatch, 'Expected .widget.product_list > a rule')
    const itemBlock = itemBlockMatch[1]
    assert.match(itemBlock, /container-type:\s*inline-size;/)
    assert.match(itemBlock, /min-width:\s*0;/)
    assert.equal(/flex-grow\s*:/.test(itemBlock), false)
    assert.equal(/flex-basis\s*:/.test(itemBlock), false)
    assert.equal(/max-width\s*:/.test(itemBlock), false)

    const modelBlockMatch = css.match(/\.widget\.product_list\s*>\s*a\s+div\.model\s*\{([^}]*)\}/)
    assert.ok(modelBlockMatch, 'Expected .widget.product_list > a div.model rule')
    assert.match(modelBlockMatch[1], /width:\s*100%;/)
    assert.match(modelBlockMatch[1], /background-size:\s*contain;/)
    assert.match(modelBlockMatch[1], /aspect-ratio:\s*16\/9;/)

    const containerQueryMatch = css.match(/@container\s*\(min-width:\s*400px\)\s*\{([\s\S]*?)\n\}/)
    assert.ok(containerQueryMatch, 'Expected @container (min-width: 400px) rule')
    assert.match(containerQueryMatch[1], /flex-direction:\s*row;/)
    assert.match(containerQueryMatch[1], /aspect-ratio:\s*1\/1;/)

    const productBlockMatch = css.match(/\.widget\.product_list\s*>\s*a\s+div\.product\s*\{([^}]*)\}/)
    assert.ok(productBlockMatch, 'Expected .widget.product_list > a div.product rule')
    assert.match(productBlockMatch[1], /min-width:\s*0;/)
    assert.match(productBlockMatch[1], /overflow-wrap:\s*break-word;/)
})
