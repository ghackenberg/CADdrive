'use strict'

const fs = require('node:fs')
const path = require('node:path')

const POSITION_PROPS_CSS = new Set([
    'inset',
    'inset-inline',
    'inset-inline-start',
    'inset-inline-end',
    'inset-block',
    'inset-block-start',
    'inset-block-end',
    'top',
    'right',
    'bottom',
    'left'
])

const RADIUS_PROPS_CSS = new Set([
    'border-radius',
    'border-top-left-radius',
    'border-top-right-radius',
    'border-bottom-left-radius',
    'border-bottom-right-radius',
    'border-start-start-radius',
    'border-start-end-radius',
    'border-end-start-radius',
    'border-end-end-radius'
])

const SPACING_PROPS_CSS = new Set([
    'padding',
    'padding-top',
    'padding-right',
    'padding-bottom',
    'padding-left',
    'padding-inline',
    'padding-inline-start',
    'padding-inline-end',
    'padding-block',
    'padding-block-start',
    'padding-block-end',
    'margin',
    'margin-top',
    'margin-right',
    'margin-bottom',
    'margin-left',
    'margin-inline',
    'margin-inline-start',
    'margin-inline-end',
    'margin-block',
    'margin-block-start',
    'margin-block-end',
    'gap',
    'row-gap',
    'column-gap',
    'grid-gap',
    'border-spacing'
])

const CSS_KEYWORDS = new Set([
    '0',
    'auto',
    'inherit',
    'initial',
    'unset',
    'none',
    'normal'
])

const TS_POSITION_PROPS = new Set([
    'inset',
    'insetInline',
    'insetInlineStart',
    'insetInlineEnd',
    'insetBlock',
    'insetBlockStart',
    'insetBlockEnd',
    'top',
    'right',
    'bottom',
    'left'
])

const TS_CHECKED_PROPS = new Set([
    'fontSize',
    'padding',
    'paddingTop',
    'paddingRight',
    'paddingBottom',
    'paddingLeft',
    'paddingInline',
    'paddingInlineStart',
    'paddingInlineEnd',
    'paddingBlock',
    'paddingBlockStart',
    'paddingBlockEnd',
    'margin',
    'marginTop',
    'marginRight',
    'marginBottom',
    'marginLeft',
    'marginInline',
    'marginInlineStart',
    'marginInlineEnd',
    'marginBlock',
    'marginBlockStart',
    'marginBlockEnd',
    'gap',
    'rowGap',
    'columnGap',
    'gridGap',
    'borderSpacing',
    'borderRadius',
    'borderTopLeftRadius',
    'borderTopRightRadius',
    'borderBottomLeftRadius',
    'borderBottomRightRadius',
    'borderStartStartRadius',
    'borderStartEndRadius',
    'borderEndStartRadius',
    'borderEndEndRadius',
    ...TS_POSITION_PROPS
])

const DESIGN_TOKEN_PREFIX_RE = /var\(\s*(--(?:font-size|space|radius|safe|layout)-[a-zA-Z0-9_-]*)/g

const MAX_TOTAL_TOKENS = 12
const MIN_SPACE_TOKENS = 2
const MAX_SPACE_TOKENS = 2
const MAX_FONT_SIZE_TOKENS = 6
const MAX_RADIUS_TOKENS = 4

const DISALLOWED_TOKEN_PATTERNS = [
    /^--space-em-/,
    /^--space-rhythm-/,
    /-stroke(?:-[a-z0-9-]+)?$/,
    /^--radius-em-/,
    /^--safe-/,
    /^--layout-/
]

function walkFiles(dir, predicate) {
    if (!fs.existsSync(dir)) return []
    const out = []
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const fullPath = path.join(dir, entry.name)
        if (entry.isDirectory()) {
            out.push(...walkFiles(fullPath, predicate))
        } else if (predicate(fullPath)) {
            out.push(fullPath)
        }
    }
    return out.sort()
}

function toRel(rootDir, filePath) {
    return path.relative(rootDir, filePath).replace(/\\/g, '/')
}

function lineAt(text, index) {
    let line = 1
    for (let i = 0; i < index && i < text.length; i++) {
        if (text.charCodeAt(i) === 10) line++
    }
    return line
}

function stripCssComments(text) {
    return text.replace(/\/\*[\s\S]*?\*\//g, match => match.replace(/[^\n]/g, ' '))
}

function maskJsCommentsPreserveLines(text) {
    const out = new Array(text.length)
    let i = 0
    while (i < text.length) {
        const ch = text[i]
        const next = text[i + 1]
        if (ch === "'" || ch === '"') {
            const quote = ch
            out[i++] = quote
            while (i < text.length) {
                const c = text[i]
                if (c === '\n') {
                    // Single/double quoted JS strings cannot span unescaped newlines; prevents JSX text apostrophes from poisoning rest of file
                    out[i++] = c
                    break
                }
                out[i++] = c
                if (c === '\\' && i < text.length) {
                    out[i] = text[i]
                    i++
                } else if (c === quote) {
                    break
                }
            }
            continue
        }
        if (ch === '`') {
            out[i++] = '`'
            const stack = ['template']
            while (i < text.length && stack.length > 0) {
                const top = stack[stack.length - 1]
                const c = text[i]
                if (top === 'template') {
                    if (c === '\\' && i + 1 < text.length) {
                        out[i] = c
                        out[i + 1] = text[i + 1]
                        i += 2
                        continue
                    }
                    if (c === '$' && text[i + 1] === '{') {
                        out[i++] = '$'
                        out[i++] = '{'
                        stack.push('interp')
                        continue
                    }
                    out[i++] = c
                    if (c === '`') stack.pop()
                    continue
                }
                if (c === "'" || c === '"') {
                    const q = c
                    out[i++] = q
                    while (i < text.length) {
                        const sc = text[i]
                        if (sc === '\n') {
                            out[i++] = sc
                            break
                        }
                        out[i++] = sc
                        if (sc === '\\' && i < text.length) {
                            out[i] = text[i]
                            i++
                        } else if (sc === q) {
                            break
                        }
                    }
                    continue
                }
                if (c === '`') {
                    out[i++] = '`'
                    stack.push('template')
                    continue
                }
                if (c === '{') {
                    out[i++] = '{'
                    stack.push('brace')
                    continue
                }
                if (c === '}') {
                    out[i++] = '}'
                    stack.pop()
                    continue
                }
                out[i++] = c
            }
            continue
        }
        if (ch === '/' && next === '/') {
            out[i++] = ' '
            out[i++] = ' '
            while (i < text.length && text[i] !== '\n') {
                out[i++] = ' '
            }
            continue
        }
        if (ch === '/' && next === '*') {
            out[i++] = ' '
            out[i++] = ' '
            while (i < text.length) {
                if (text[i] === '*' && text[i + 1] === '/') {
                    out[i++] = ' '
                    out[i++] = ' '
                    break
                }
                out[i] = text[i] === '\n' ? '\n' : ' '
                i++
            }
            continue
        }
        out[i++] = ch
    }
    return out.join('')
}

function getCssPropCategory(prop) {
    if (prop === 'font-size') return 'font-size'
    if (POSITION_PROPS_CSS.has(prop)) return 'position'
    if (RADIUS_PROPS_CSS.has(prop)) return 'radius'
    if (SPACING_PROPS_CSS.has(prop)) return 'spacing'
    return null
}

function splitTopLevelCssTokens(value) {
    const tokens = []
    let current = ''
    let parenDepth = 0
    let quote = null
    for (let i = 0; i < value.length; i++) {
        const ch = value[i]
        if (quote) {
            current += ch
            if (ch === '\\' && i + 1 < value.length) {
                current += value[++i]
            } else if (ch === quote) {
                quote = null
            }
            continue
        }
        if (ch === "'" || ch === '"') {
            quote = ch
            current += ch
            continue
        }
        if (ch === '(') {
            parenDepth++
            current += ch
            continue
        }
        if (ch === ')') {
            if (parenDepth > 0) parenDepth--
            current += ch
            continue
        }
        if (parenDepth === 0 && (/\s/.test(ch) || ch === '/')) {
            if (current.trim()) tokens.push(current.trim())
            current = ''
            continue
        }
        current += ch
    }
    if (current.trim()) tokens.push(current.trim())
    return tokens
}

function findMatchingParen(str, openIdx) {
    let depth = 0
    let quote = null
    for (let i = openIdx; i < str.length; i++) {
        const ch = str[i]
        if (quote) {
            if (ch === '\\') i++
            else if (ch === quote) quote = null
            continue
        }
        if (ch === "'" || ch === '"') {
            quote = ch
            continue
        }
        if (ch === '(') depth++
        else if (ch === ')') {
            depth--
            if (depth === 0) return i
        }
    }
    return -1
}

function splitFirstTopLevelComma(inner) {
    let depth = 0
    let quote = null
    for (let i = 0; i < inner.length; i++) {
        const ch = inner[i]
        if (quote) {
            if (ch === '\\') i++
            else if (ch === quote) quote = null
            continue
        }
        if (ch === "'" || ch === '"') {
            quote = ch
            continue
        }
        if (ch === '(') depth++
        else if (ch === ')') depth--
        else if (ch === ',' && depth === 0) {
            return [inner.slice(0, i).trim(), inner.slice(i + 1).trim()]
        }
    }
    return [inner.trim(), null]
}

function stripBalancedCalls(expr, fnNames, onArg) {
    let result = ''
    let i = 0
    while (i < expr.length) {
        let matched = null
        for (const fn of fnNames) {
            if (expr.slice(i, i + fn.length + 1).toLowerCase() === `${fn}(`) {
                const prev = i > 0 ? expr[i - 1] : ''
                if (!/[a-zA-Z0-9_-]/.test(prev)) {
                    matched = fn
                    break
                }
            }
        }
        if (matched) {
            const openIdx = i + matched.length
            const closeIdx = findMatchingParen(expr, openIdx)
            if (closeIdx === -1) return { valid: false, stripped: expr }
            const inner = expr.slice(openIdx + 1, closeIdx)
            const replacement = onArg ? onArg(matched, inner) : ' __FN__ '
            if (!replacement) {
                return { valid: false, stripped: expr }
            }
            result += typeof replacement === 'string' ? replacement : ' __FN__ '
            i = closeIdx + 1
            continue
        }
        result += expr[i++]
    }
    return { valid: true, stripped: result }
}

function isAllowedContainerUnit(numStr, unit, { allowPercent = false } = {}) {
    const val = Number(numStr)
    if (!Number.isFinite(val)) return false
    const lowerUnit = unit.toLowerCase()
    if (lowerUnit === 'rem' || lowerUnit === 'em') return val >= 3
    if (lowerUnit === 'px') return val >= 48
    if (/^(?:d|s|l)?v[wh]$/.test(lowerUnit)) return true
    if (allowPercent && lowerUnit === '%') return true
    return false
}

function validateCssToken(token, category, prop = '') {
    if (CSS_KEYWORDS.has(token)) return true

    if ((category === 'position' || category === 'radius') && (token === '50%' || token === '100%')) {
        return true
    }

    if (
        category === 'spacing' &&
        (prop === 'margin' || prop.startsWith('margin-')) &&
        /^-(?:0\.5|1|2)px$/i.test(token)
    ) {
        return true
    }

    if (category === 'position') {
        const containerMatch = token.match(/^((?:\d+(?:\.\d+)?|\.\d+))(rem|em|px|(?:d|s|l)?v[wh])$/i)
        if (containerMatch && isAllowedContainerUnit(containerMatch[1], containerMatch[2])) {
            return true
        }
    }

    if (/^var\(/i.test(token) && token.endsWith(')')) {
        const closeIdx = findMatchingParen(token, 3)
        if (closeIdx !== token.length - 1) return false
        const inner = token.slice(4, -1)
        const [name, fallback] = splitFirstTopLevelComma(inner)
        if (!/^--[a-zA-Z0-9_-]+$/.test(name)) return false
        if (fallback === null) return true
        return validateCssValue(fallback, category, prop)
    }

    if (/^env\(/i.test(token) && token.endsWith(')')) {
        const closeIdx = findMatchingParen(token, 3)
        if (closeIdx !== token.length - 1) return false
        const inner = token.slice(4, -1)
        const [name, fallback] = splitFirstTopLevelComma(inner)
        if (!/^safe-area-inset-(?:top|right|bottom|left)$/i.test(name)) return false
        if (fallback === null) return true
        return validateCssValue(fallback, category, prop)
    }

    const mathMatch = token.match(/^(calc|min|max|clamp)\(/i)
    if (mathMatch && token.endsWith(')')) {
        const fnName = mathMatch[1]
        const closeIdx = findMatchingParen(token, fnName.length)
        if (closeIdx !== token.length - 1) return false
        const inner = token.slice(fnName.length + 1, -1)

        let hasTokenOrEnv = false
        let hasUvrDepth = false
        let spaceTokenCount = 0
        const { valid, stripped } = stripBalancedCalls(inner, ['var', 'env'], (fn, arg) => {
            if (fn === 'var') {
                hasTokenOrEnv = true
                const [name, fallback] = splitFirstTopLevelComma(arg)
                if (!/^--[a-zA-Z0-9_-]+$/.test(name)) return false
                if (name === '--uvr-depth') hasUvrDepth = true
                const isSpace = name.startsWith('--space-')
                if (isSpace) spaceTokenCount++
                if (fallback !== null && !validateCssValue(fallback, category, prop)) return false
                return isSpace ? ' __SPACE__ ' : ' __FN__ '
            }
            if (fn === 'env') {
                hasTokenOrEnv = true
                const [name, fallback] = splitFirstTopLevelComma(arg)
                if (!/^safe-area-inset-(?:top|right|bottom|left)$/i.test(name)) return false
                if (fallback !== null && !validateCssValue(fallback, category, prop)) return false
                return ' __FN__ '
            }
            return false
        })
        if (!valid) return false

        if (!hasUvrDepth && spaceTokenCount > 0) {
            if (spaceTokenCount > 1) return false
            let mathCheck = stripped.replace(/\s+/g, ' ').trim()
            mathCheck = mathCheck.replace(
                /(^|[+\-(,]\s*)(?:-1|\(\s*-1\s*\))\s*\*\s*__SPACE__(?=\s*(?:$|[+\-),]))/g,
                '$1__SPACE__'
            )
            mathCheck = mathCheck.replace(
                /(^|[+\-(,]\s*)__SPACE__\s*\*\s*(?:-1|\(\s*-1\s*\))(?=\s*(?:$|[+\-),]))/g,
                '$1__SPACE__'
            )
            if (/[*/]/.test(mathCheck)) return false
        }

        // Allow nested calc/min/max/clamp names as pure math wrappers
        let remainder = stripped
            .replace(/__(?:FN|SPACE)__/g, '')
            .replace(/\b(?:calc|min|max|clamp)\b/gi, '')
        if (category === 'position' || category === 'radius') {
            remainder = remainder.replace(/\b(?:50|100)%/g, '')
        }
        if ((category === 'spacing' || category === 'position') && hasTokenOrEnv) {
            remainder = remainder.replace(/(?<![.\d])(?:0\.5|1|2)px\b/gi, '')
        }
        if (category === 'position') {
            let invalidPositionUnit = false
            remainder = remainder.replace(
                /((?:\d+(?:\.\d+)?|\.\d+))(rem|em|px|(?:d|s|l)?v[wh]|%)/gi,
                (match, numStr, unit) => {
                    if (isAllowedContainerUnit(numStr, unit, { allowPercent: true })) {
                        return ''
                    }
                    invalidPositionUnit = true
                    return match
                }
            )
            if (invalidPositionUnit) return false
        }
        // Reject any remaining length/percentage/keyword letters (e.g. rem, em, px, pt, %)
        if (/[a-zA-Z%]/.test(remainder)) return false
        return /^[\s+\-*/(),.\d]*$/.test(remainder)
    }

    return false
}

function validateCssValue(rawValue, category, prop = '') {
    const cleaned = rawValue.replace(/\s*!important\s*$/i, '').trim()
    if (!cleaned) return false
    const tokens = splitTopLevelCssTokens(cleaned)
    if (tokens.length === 0) return false
    return tokens.every(tok => validateCssToken(tok, category, prop))
}

function extractCssDeclarations(cssNoComments) {
    const declarations = []
    let buf = ''
    let bufStart = 0
    let parenDepth = 0
    let quote = null

    const flush = () => {
        const trimmed = buf.trim()
        if (trimmed) {
            const colonIdx = trimmed.indexOf(':')
            if (colonIdx > 0) {
                const prop = trimmed.slice(0, colonIdx).trim().toLowerCase()
                const value = trimmed.slice(colonIdx + 1).replace(/\s+/g, ' ').trim()
                const leadOffset = buf.length - buf.trimStart().length
                declarations.push({
                    prop,
                    value,
                    line: lineAt(cssNoComments, bufStart + leadOffset)
                })
            }
        }
        buf = ''
    }

    for (let i = 0; i < cssNoComments.length; i++) {
        const ch = cssNoComments[i]
        if (quote) {
            buf += ch
            if (ch === '\\' && i + 1 < cssNoComments.length) {
                buf += cssNoComments[++i]
            } else if (ch === quote) {
                quote = null
            }
            continue
        }
        if (ch === "'" || ch === '"') {
            if (!buf) bufStart = i
            quote = ch
            buf += ch
            continue
        }
        if (ch === '(') {
            if (!buf) bufStart = i
            parenDepth++
            buf += ch
            continue
        }
        if (ch === ')') {
            if (parenDepth > 0) parenDepth--
            buf += ch
            continue
        }
        if (parenDepth === 0 && ch === '{') {
            // Buffer held selector or @rule prelude, discard
            buf = ''
            bufStart = i + 1
            continue
        }
        if (parenDepth === 0 && (ch === ';' || ch === '}')) {
            flush()
            bufStart = i + 1
            continue
        }
        if (!buf && /\s/.test(ch)) {
            bufStart = i + 1
            continue
        }
        if (!buf) bufStart = i
        buf += ch
    }
    return declarations
}

function kebabToCamel(str) {
    return str.replace(/-([a-z])/g, (_, ch) => ch.toUpperCase())
}

function findMatchingBrace(text, openIdx) {
    const stack = []
    for (let i = openIdx; i < text.length; i++) {
        const ch = text[i]
        const top = stack[stack.length - 1]
        if (top === 'template') {
            if (ch === '\\') {
                i++
            } else if (ch === '$' && text[i + 1] === '{') {
                stack.push('interp')
                i++
            } else if (ch === '`') {
                stack.pop()
            }
            continue
        }
        if (ch === "'" || ch === '"') {
            const q = ch
            i++
            while (i < text.length) {
                if (text[i] === '\n') break
                if (text[i] === '\\') i += 2
                else if (text[i] === q) break
                else i++
            }
            continue
        }
        if (ch === '`') {
            stack.push('template')
            continue
        }
        if (ch === '{') {
            stack.push('brace')
        } else if (ch === '}') {
            stack.pop()
            if (stack.length === 0) return i
        }
    }
    return -1
}

function extractObjectProperties(objLiteralBody, baseOffset, fullText) {
    const props = []
    let i = 0

    const skipWs = idx => {
        while (idx < objLiteralBody.length && /\s/.test(objLiteralBody[idx])) idx++
        return idx
    }

    const scanExprEnd = startIdx => {
        let idx = startIdx
        const stack = []
        while (idx < objLiteralBody.length) {
            const ch = objLiteralBody[idx]
            const top = stack[stack.length - 1]
            if (top === 'template') {
                if (ch === '\\') idx += 2
                else if (ch === '$' && objLiteralBody[idx + 1] === '{') {
                    stack.push('interp')
                    idx += 2
                } else if (ch === '`') {
                    stack.pop()
                    idx++
                } else {
                    idx++
                }
                continue
            }
            if (ch === "'" || ch === '"') {
                const q = ch
                idx++
                while (idx < objLiteralBody.length) {
                    if (objLiteralBody[idx] === '\n') break
                    if (objLiteralBody[idx] === '\\') idx += 2
                    else if (objLiteralBody[idx] === q) {
                        idx++
                        break
                    } else idx++
                }
                continue
            }
            if (ch === '`') {
                stack.push('template')
                idx++
                continue
            }
            if (ch === '(' || ch === '[' || ch === '{') {
                stack.push(ch)
                idx++
                continue
            }
            if (ch === ')' || ch === ']' || ch === '}') {
                if (stack.length === 0) break
                stack.pop()
                idx++
                continue
            }
            if (ch === ',' && stack.length === 0) {
                break
            }
            idx++
        }
        return idx
    }

    while (i < objLiteralBody.length) {
        i = skipWs(i)
        if (i >= objLiteralBody.length) break

        if (objLiteralBody[i] === ',') {
            i++
            continue
        }
        if (objLiteralBody.slice(i, i + 3) !== '...') {
            let key = null
            const keyStart = i
            if (objLiteralBody[i] === "'" || objLiteralBody[i] === '"') {
                const q = objLiteralBody[i++]
                const start = i
                while (i < objLiteralBody.length && objLiteralBody[i] !== q) {
                    if (objLiteralBody[i] === '\\') i++
                    i++
                }
                key = objLiteralBody.slice(start, i)
                i++
            } else if (/[a-zA-Z_$]/.test(objLiteralBody[i])) {
                const start = i
                while (i < objLiteralBody.length && /[a-zA-Z0-9_$-]/.test(objLiteralBody[i])) i++
                key = objLiteralBody.slice(start, i)
            }

            const afterKey = skipWs(i)
            if (key && objLiteralBody[afterKey] === ':') {
                i = skipWs(afterKey + 1)
                const valStart = i
                i = scanExprEnd(i)
                const valExpr = objLiteralBody.slice(valStart, i).trim()
                props.push({
                    key,
                    valueExpr: valExpr,
                    line: lineAt(fullText, baseOffset + keyStart)
                })
                if (objLiteralBody[i] === ',') i++
                continue
            }
        }

        i = scanExprEnd(i)
        if (objLiteralBody[i] === ',') i++
    }
    return props
}

function validateTsStyleValueExpr(propName, valueExpr) {
    const isPosition = TS_POSITION_PROPS.has(propName)
    const staticUnitRe = /\d+(?:\.\d+)?\s*(?:rem|em|px|pt|%)/i

    let i = 0
    while (i < valueExpr.length) {
        const ch = valueExpr[i]
        if (ch === "'" || ch === '"') {
            const quote = ch
            let str = ''
            i++
            while (i < valueExpr.length) {
                const c = valueExpr[i]
                if (c === '\\' && i + 1 < valueExpr.length) {
                    str += valueExpr[i + 1]
                    i += 2
                    continue
                }
                if (c === quote) {
                    i++
                    break
                }
                str += c
                i++
            }
            if (staticUnitRe.test(str)) {
                return `Disallowed static unit in ${propName}: ${quote}${str}${quote}`
            }
            continue
        }
        if (ch === '`') {
            i++
            let staticPart = ''
            let hadInterpolationBefore = false
            const checkPart = (part, precededByInterp) => {
                if (/\d+(?:\.\d+)?\s*(?:rem|em|px|pt|%)/i.test(part)) {
                    return `Disallowed static unit in ${propName} template literal`
                }
                if (precededByInterp) {
                    if (/^\s*(?:rem|em|px|pt)\b/i.test(part)) {
                        return `Disallowed length unit in ${propName} template literal`
                    }
                    if (!isPosition && /^\s*%/.test(part)) {
                        return `Disallowed '%' unit in ${propName} template literal`
                    }
                }
                return null
            }
            while (i < valueExpr.length) {
                const c = valueExpr[i]
                if (c === '\\' && i + 1 < valueExpr.length) {
                    staticPart += valueExpr[i + 1]
                    i += 2
                    continue
                }
                if (c === '$' && valueExpr[i + 1] === '{') {
                    const err = checkPart(staticPart, hadInterpolationBefore)
                    if (err) return err
                    staticPart = ''
                    hadInterpolationBefore = true
                    const closeIdx = findMatchingBrace(valueExpr, i + 1)
                    if (closeIdx === -1) break
                    i = closeIdx + 1
                    continue
                }
                if (c === '`') {
                    const err = checkPart(staticPart, hadInterpolationBefore)
                    if (err) return err
                    i++
                    break
                }
                staticPart += c
                i++
            }
            continue
        }
        i++
    }
    return null
}

function lintTsStyleObjectBody(objBody, bodyOffset, masked, relFile, rule, errors) {
    const props = extractObjectProperties(objBody, bodyOffset, masked)
    for (const p of props) {
        if (!TS_CHECKED_PROPS.has(p.key)) continue
        const errMsg = validateTsStyleValueExpr(p.key, p.valueExpr)
        if (errMsg) {
            errors.push({
                file: relFile,
                line: p.line,
                rule,
                property: p.key,
                value: p.valueExpr,
                message: `${relFile}:${p.line}: ${errMsg}`
            })
        }
    }
}

function lintTsxFile(content, relFile, errors) {
    const masked = maskJsCommentsPreserveLines(content)
    const checkedObjectOffsets = new Set()

    // 1. JSX style={...}
    const styleAttrRe = /\bstyle\s*=\s*\{/g
    let match
    while ((match = styleAttrRe.exec(masked)) !== null) {
        const outerOpen = match.index + match[0].length - 1
        const outerClose = findMatchingBrace(masked, outerOpen)
        if (outerClose === -1) continue
        const expr = masked.slice(outerOpen + 1, outerClose)
        // Find object literals inside style={...}
        for (let idx = 0; idx < expr.length; idx++) {
            const c = expr[idx]
            if (c === "'" || c === '"' || c === '`') {
                const q = c
                idx++
                while (idx < expr.length) {
                    if (expr[idx] === '\\') idx += 2
                    else if (q === '`' && expr[idx] === '$' && expr[idx + 1] === '{') {
                        const endI = findMatchingBrace(expr, idx + 1)
                        idx = endI === -1 ? expr.length : endI + 1
                    } else if (expr[idx] === q) break
                    else idx++
                }
                continue
            }
            if (c === '{') {
                const objClose = findMatchingBrace(expr, idx)
                if (objClose === -1) break
                const bodyOffset = outerOpen + 1 + idx + 1
                checkedObjectOffsets.add(bodyOffset)
                const objBody = expr.slice(idx + 1, objClose)
                lintTsStyleObjectBody(objBody, bodyOffset, masked, relFile, 'tsx-inline-style', errors)
                idx = objClose
            }
        }
    }

    // 1b. Typed CSSProperties or *style/*Style variable object literals
    const styleVarRe = /\b(?:const|let|var)\s+(?:(?:style|[a-zA-Z0-9_$]+Style)(?:\s*:\s*[^={]+)?|[a-zA-Z0-9_$]+\s*:\s*(?:React\.)?CSSProperties)\s*=\s*\{/g
    while ((match = styleVarRe.exec(masked)) !== null) {
        const objOpen = match.index + match[0].length - 1
        const objClose = findMatchingBrace(masked, objOpen)
        if (objClose === -1) continue
        const bodyOffset = objOpen + 1
        if (checkedObjectOffsets.has(bodyOffset)) continue
        checkedObjectOffsets.add(bodyOffset)
        const objBody = masked.slice(bodyOffset, objClose)
        lintTsStyleObjectBody(objBody, bodyOffset, masked, relFile, 'ts-style-object', errors)
    }

    // 2. Imperative .style.<prop> = ...
    const dotStyleRe = /\.style\.([a-zA-Z0-9_]+)\s*=\s*([^;\n]+)/g
    while ((match = dotStyleRe.exec(masked)) !== null) {
        const prop = match[1]
        const valueExpr = match[2].trim()
        if (!TS_CHECKED_PROPS.has(prop)) continue
        const errMsg = validateTsStyleValueExpr(prop, valueExpr)
        if (errMsg) {
            const line = lineAt(masked, match.index)
            errors.push({
                file: relFile,
                line,
                rule: 'ts-dom-style',
                property: prop,
                value: valueExpr,
                message: `${relFile}:${line}: ${errMsg}`
            })
        }
    }

    // 3. Imperative .style.setProperty('...', '...')
    const setPropRe = /\.style\.setProperty\(\s*(['"])([a-zA-Z0-9_-]+)\1\s*,\s*([^)]+)\)/g
    while ((match = setPropRe.exec(masked)) !== null) {
        const rawProp = match[2]
        const camelProp = kebabToCamel(rawProp)
        const valueExpr = match[3].trim()
        if (!TS_CHECKED_PROPS.has(camelProp)) continue
        const errMsg = validateTsStyleValueExpr(camelProp, valueExpr)
        if (errMsg) {
            const line = lineAt(masked, match.index)
            errors.push({
                file: relFile,
                line,
                rule: 'ts-set-property',
                property: rawProp,
                value: valueExpr,
                message: `${relFile}:${line}: ${errMsg}`
            })
        }
    }
}

function checkUndefinedTokens(textNoComments, relFile, definedTokens, errors) {
    DESIGN_TOKEN_PREFIX_RE.lastIndex = 0
    let m
    while ((m = DESIGN_TOKEN_PREFIX_RE.exec(textNoComments)) !== null) {
        const tokenName = m[1]
        if (!definedTokens.has(tokenName)) {
            const line = lineAt(textNoComments, m.index)
            errors.push({
                file: relFile,
                line,
                rule: 'undefined-token',
                property: 'var()',
                value: tokenName,
                message: `${relFile}:${line}: Undefined design token ${tokenName} (not declared in tokens.css)`
            })
        }
    }
}

function lintDesignTokens(options = {}) {
    const rootDir = path.resolve(options.rootDir || path.resolve(__dirname, '..'))
    const stylesDir = path.join(rootDir, 'src', 'styles')
    const scriptsDir = path.join(rootDir, 'src', 'scripts')
    const tokensPath = path.join(stylesDir, 'tokens.css')
    const rootCssPath = path.join(stylesDir, 'root.css')

    const errors = []
    const definedTokens = new Set()

    if (!fs.existsSync(tokensPath)) {
        errors.push({
            file: 'src/styles/tokens.css',
            line: 1,
            rule: 'missing-tokens-file',
            property: '@import',
            value: 'tokens.css',
            message: 'src/styles/tokens.css does not exist'
        })
    } else {
        const tokensRaw = stripCssComments(fs.readFileSync(tokensPath, 'utf8'))
        const defRe = /(--[a-zA-Z0-9_-]+)\s*:/g
        let m
        while ((m = defRe.exec(tokensRaw)) !== null) {
            const tokenName = m[1]
            definedTokens.add(tokenName)
            if (DISALLOWED_TOKEN_PATTERNS.some(re => re.test(tokenName))) {
                const line = lineAt(tokensRaw, m.index)
                errors.push({
                    file: 'src/styles/tokens.css',
                    line,
                    rule: 'disallowed-token-definition',
                    property: 'token-definition',
                    value: tokenName,
                    message: `src/styles/tokens.css:${line}: Disallowed legacy design token definition ${tokenName}`
                })
            }
        }
        checkUndefinedTokens(tokensRaw, 'src/styles/tokens.css', definedTokens, errors)

        const totalTokens = definedTokens.size
        const spaceTokens = [...definedTokens].filter(t => t.startsWith('--space-')).length
        const fontSizeTokens = [...definedTokens].filter(t => t.startsWith('--font-size-')).length
        const radiusTokens = [...definedTokens].filter(t => t.startsWith('--radius-')).length

        const budgets = [
            ['total', totalTokens, MAX_TOTAL_TOKENS, 'total design tokens'],
            ['space', spaceTokens, MAX_SPACE_TOKENS, '--space-* tokens'],
            ['font-size', fontSizeTokens, MAX_FONT_SIZE_TOKENS, '--font-size-* tokens'],
            ['radius', radiusTokens, MAX_RADIUS_TOKENS, '--radius-* tokens']
        ]
        for (const [prop, count, max, label] of budgets) {
            if (count > max) {
                errors.push({
                    file: 'src/styles/tokens.css',
                    line: 1,
                    rule: 'token-budget-exceeded',
                    property: prop,
                    value: String(count),
                    message: `src/styles/tokens.css:1: Token budget exceeded for ${label}: ${count} > ${max}`
                })
            }
        }
        if (spaceTokens < MIN_SPACE_TOKENS) {
            errors.push({
                file: 'src/styles/tokens.css',
                line: 1,
                rule: 'token-budget-minimum',
                property: 'space',
                value: String(spaceTokens),
                message: `src/styles/tokens.css:1: Expected at least ${MIN_SPACE_TOKENS} --space-* tokens, found ${spaceTokens}`
            })
        }
    }

    if (!fs.existsSync(rootCssPath)) {
        errors.push({
            file: 'src/styles/root.css',
            line: 1,
            rule: 'missing-root-css',
            property: '@import',
            value: 'root.css',
            message: 'src/styles/root.css does not exist'
        })
    } else {
        const rootRaw = stripCssComments(fs.readFileSync(rootCssPath, 'utf8'))
        const importRe = /@import\s+(?:url\(\s*(['"]?)([^)'"]+)\1\s*\)|(['"])([^'"]+)\3)\s*;/g
        const imports = []
        let m
        while ((m = importRe.exec(rootRaw)) !== null) {
            const target = (m[2] || m[4] || '').trim()
            imports.push({ target, line: lineAt(rootRaw, m.index) })
        }
        if (imports.length === 0 || imports[0].target !== './tokens.css') {
            const line = imports.length > 0 ? imports[0].line : 1
            errors.push({
                file: 'src/styles/root.css',
                line,
                rule: 'tokens-import-first',
                property: '@import',
                value: imports[0] ? imports[0].target : 'none',
                message: 'src/styles/root.css must import ./tokens.css as its very first @import'
            })
        }
    }

    const cssFiles = walkFiles(stylesDir, f => f.endsWith('.css'))
    for (const cssFile of cssFiles) {
        if (path.resolve(cssFile) === path.resolve(tokensPath)) continue
        const relFile = toRel(rootDir, cssFile)
        const stripped = stripCssComments(fs.readFileSync(cssFile, 'utf8'))

        checkUndefinedTokens(stripped, relFile, definedTokens, errors)

        const declarations = extractCssDeclarations(stripped)
        for (const decl of declarations) {
            const category = getCssPropCategory(decl.prop)
            if (!category) continue
            if (!validateCssValue(decl.value, category, decl.prop)) {
                errors.push({
                    file: relFile,
                    line: decl.line,
                    rule: 'css-design-token',
                    property: decl.prop,
                    value: decl.value,
                    message: `${relFile}:${decl.line}: Disallowed value "${decl.value}" for ${decl.prop}; use design tokens from tokens.css`
                })
            }
        }
    }

    const scriptFiles = walkFiles(scriptsDir, f => f.endsWith('.ts') || f.endsWith('.tsx'))
    for (const scriptFile of scriptFiles) {
        const relFile = toRel(rootDir, scriptFile)
        const raw = fs.readFileSync(scriptFile, 'utf8')
        const masked = maskJsCommentsPreserveLines(raw)
        checkUndefinedTokens(masked, relFile, definedTokens, errors)
        lintTsxFile(raw, relFile, errors)
    }

    return {
        errors,
        checkedCssFiles: cssFiles.length,
        checkedScriptFiles: scriptFiles.length,
        definedTokens: [...definedTokens].sort()
    }
}

if (require.main === module) {
    const result = lintDesignTokens()
    if (result.errors.length > 0) {
        for (const err of result.errors) {
            console.error(err.message)
        }
        console.error(
            `\nDesign token lint failed: ${result.errors.length} violation(s) across ${result.checkedCssFiles} CSS and ${result.checkedScriptFiles} TS/TSX files.`
        )
        process.exit(1)
    }
    console.log(
        `Design token lint passed: 0 violations (${result.checkedCssFiles} CSS files, ${result.checkedScriptFiles} TS/TSX files, ${result.definedTokens.length} tokens).`
    )
}

module.exports = {
    lintDesignTokens,
    MAX_TOTAL_TOKENS,
    MIN_SPACE_TOKENS,
    MAX_SPACE_TOKENS,
    MAX_FONT_SIZE_TOKENS,
    MAX_RADIUS_TOKENS
}
