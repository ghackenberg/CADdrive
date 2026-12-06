import {
    canonicalizeUvrId,
    formatUvrBooleanExpression,
    parseUvrBooleanExpression,
    tokenizeUvrBooleanExpression,
    UvrExprNode,
    UvrExprOp,
    UvrFormulaError,
    UvrFormulaErrorCode,
    UvrFormulaIssue,
    validateUvrFormula
} from 'productboard-ldraw'

import { humanizeUvrIdentifier } from './plainLabels'

export type FormulaOp = UvrExprOp

export type FormulaToken =
    | { kind: 'feature'; id: string }
    | { kind: 'op'; op: FormulaOp }
    | { kind: 'not' }
    | { kind: 'lparen' }
    | { kind: 'rparen' }

export interface FormulaBuilderState {
    tokens: FormulaToken[]
    caret: number
}

export type FormulaLabelLookup =
    | ((id: string) => string | undefined)
    | ReadonlyMap<string, string>
    | Readonly<Record<string, string>>

export interface FormulaFeatureOption {
    id: string
    label: string
    groupLabel?: string
}

export interface FormulaDisplayFeatureOption extends FormulaFeatureOption {
    canonicalId: string
    displayLabel: string
    resolvedGroupLabel: string
}

export interface FormulaFeatureGroup {
    groupLabel: string
    options: FormulaDisplayFeatureOption[]
}

export type FormulaIssueCode =
    | UvrFormulaErrorCode
    | 'mixed_and_or'
    | 'duplicate_name'
    | 'tautology'
    | 'unsatisfiable'

export interface FormulaIssueInput {
    code: FormulaIssueCode
    message: string
    tokenIndex?: number
    featureId?: string
    index?: number
}

export interface FormulaIssueContext {
    tokens?: readonly FormulaToken[]
    expression?: string
    ruleName?: string
}

export interface FormulaMappedIssue {
    code: FormulaIssueCode
    message: string
    rawMessage: string
    tokenIndex?: number
    featureId?: string
    index?: number
    invalidTokenIndices: number[]
}

export interface FormulaValidationResult {
    valid: boolean
    isEmpty: boolean
    canSwitchToBuilder: boolean
    hint: string | null
    firstError: FormulaMappedIssue | null
    alertError: FormulaMappedIssue | null
    errors: FormulaMappedIssue[]
    warnings: FormulaMappedIssue[]
    invalidTokenIndices: number[]
    unknownTokenIndices: number[]
    referencedFeatures: string[]
    unknownFeatures: string[]
}

export interface FormulaOperatorMeta {
    op: FormulaOp
    symbol: string
    readable: string
    chipLabel: string
    shortLabel: string
    tooltip?: string
}

export const FORMULA_OPERATOR_META: Readonly<Record<FormulaOp, FormulaOperatorMeta>> = {
    and: {
        op: 'and',
        symbol: '&',
        readable: 'AND',
        chipLabel: 'AND',
        shortLabel: 'AND'
    },
    or: {
        op: 'or',
        symbol: '|',
        readable: 'OR',
        chipLabel: 'OR',
        shortLabel: 'OR'
    },
    implies: {
        op: 'implies',
        symbol: '->',
        readable: 'REQUIRES',
        chipLabel: '→ REQUIRES',
        shortLabel: 'REQUIRES'
    },
    iff: {
        op: 'iff',
        symbol: '<->',
        readable: 'IF AND ONLY IF',
        chipLabel: '↔ IFF',
        shortLabel: 'IFF',
        tooltip: 'both or neither'
    }
}

export const FORMULA_MAX_HISTORY = 50
export const FORMULA_MAX_SEMANTIC_VARS = 10

function clampCaret(caret: number, tokenCount: number): number {
    if (!Number.isFinite(caret)) {
        return tokenCount
    }
    return Math.max(0, Math.min(tokenCount, Math.trunc(caret)))
}

function cloneToken(token: FormulaToken): FormulaToken {
    return { ...token }
}

function cloneState(state: FormulaBuilderState): FormulaBuilderState {
    const tokens = state.tokens.map(cloneToken)
    return {
        tokens,
        caret: clampCaret(state.caret, tokens.length)
    }
}

export function createEmptyFormulaState(): FormulaBuilderState {
    return { tokens: [], caret: 0 }
}

export function clearFormula(): FormulaBuilderState {
    return createEmptyFormulaState()
}

export function createFormulaState(tokens: readonly FormulaToken[], caret?: number): FormulaBuilderState {
    const nextTokens = tokens.map(cloneToken)
    return {
        tokens: nextTokens,
        caret: clampCaret(caret ?? nextTokens.length, nextTokens.length)
    }
}

export function areFormulaTokensEqual(a: readonly FormulaToken[], b: readonly FormulaToken[]): boolean {
    if (a.length !== b.length) {
        return false
    }
    for (let i = 0; i < a.length; i++) {
        const left = a[i]
        const right = b[i]
        if (!left || !right || left.kind !== right.kind) {
            return false
        }
        if (left.kind === 'feature' && right.kind === 'feature' && left.id !== right.id) {
            return false
        }
        if (left.kind === 'op' && right.kind === 'op' && left.op !== right.op) {
            return false
        }
    }
    return true
}

export function tokensFromExpression(
    expr: string
): { ok: true; tokens: FormulaToken[] } | { ok: false; error: UvrFormulaIssue } {
    try {
        const rawTokens = tokenizeUvrBooleanExpression(expr)
        const tokens: FormulaToken[] = rawTokens.map(token => {
            switch (token.kind) {
                case 'not':
                    return { kind: 'not' }
                case 'lparen':
                    return { kind: 'lparen' }
                case 'rparen':
                    return { kind: 'rparen' }
                case 'op':
                    return { kind: 'op', op: token.op }
                case 'ident':
                    return { kind: 'feature', id: canonicalizeUvrId(token.value) || token.value }
            }
        })
        return { ok: true, tokens }
    } catch (err) {
        if (err instanceof UvrFormulaError) {
            const code: UvrFormulaErrorCode = err.code === 'duplicate_name' ? 'unexpected_char' : err.code
            return {
                ok: false,
                error: {
                    code,
                    message: err.message,
                    ...(err.index !== undefined ? { index: err.index } : {}),
                    ...(err.tokenIndex !== undefined ? { tokenIndex: err.tokenIndex } : {})
                }
            }
        }
        return {
            ok: false,
            error: {
                code: 'unexpected_char',
                message: err instanceof Error ? err.message : 'Invalid expression'
            }
        }
    }
}

function tokenToExpressionText(token: FormulaToken): string {
    switch (token.kind) {
        case 'feature':
            return canonicalizeUvrId(token.id) || token.id
        case 'op':
            return FORMULA_OPERATOR_META[token.op].symbol
        case 'not':
            return '!'
        case 'lparen':
            return '('
        case 'rparen':
            return ')'
    }
}

function needsSpaceBetweenExpressionTokens(prev: FormulaToken, curr: FormulaToken): boolean {
    if (prev.kind === 'lparen' || curr.kind === 'rparen') {
        return false
    }
    if (prev.kind === 'op' || curr.kind === 'op') {
        return true
    }
    if (prev.kind === 'not') {
        return false
    }
    return true
}

export function tokensToExpression(tokens: readonly FormulaToken[]): string {
    let out = ''
    let prev: FormulaToken | null = null
    for (const token of tokens) {
        const text = tokenToExpressionText(token)
        if (!text) {
            continue
        }
        if (prev && needsSpaceBetweenExpressionTokens(prev, token)) {
            out += ' '
        }
        out += text
        prev = token
    }
    return out
}

export function canonicalizeFormulaExpression(expr: string): string {
    const trimmed = expr.trim()
    if (!trimmed) {
        return ''
    }
    try {
        return formatUvrBooleanExpression(parseUvrBooleanExpression(trimmed))
    } catch {
        return trimmed
    }
}

export function findMatchingParen(tokens: readonly FormulaToken[], index: number): number {
    const target = tokens[index]
    if (!target) {
        return -1
    }
    if (target.kind === 'lparen') {
        let depth = 1
        for (let i = index + 1; i < tokens.length; i++) {
            const tok = tokens[i]
            if (tok?.kind === 'lparen') {
                depth++
            } else if (tok?.kind === 'rparen') {
                depth--
                if (depth === 0) {
                    return i
                }
            }
        }
        return -1
    }
    if (target.kind === 'rparen') {
        let depth = 1
        for (let i = index - 1; i >= 0; i--) {
            const tok = tokens[i]
            if (tok?.kind === 'rparen') {
                depth++
            } else if (tok?.kind === 'lparen') {
                depth--
                if (depth === 0) {
                    return i
                }
            }
        }
        return -1
    }
    return -1
}

export function getReferencedFeatureIdsFromTokens(tokens: readonly FormulaToken[]): string[] {
    const seen = new Set<string>()
    const result: string[] = []
    for (const token of tokens) {
        if (token.kind !== 'feature') {
            continue
        }
        const canonical = canonicalizeUvrId(token.id) || token.id
        if (canonical && !seen.has(canonical)) {
            seen.add(canonical)
            result.push(canonical)
        }
    }
    return result
}

export function moveCaret(state: FormulaBuilderState, nextCaret: number): FormulaBuilderState {
    const tokens = state.tokens.map(cloneToken)
    return {
        tokens,
        caret: clampCaret(nextCaret, tokens.length)
    }
}

export function insertFeature(
    state: FormulaBuilderState,
    featureId: string,
    opts?: { joinOp?: 'and' | 'or' }
): FormulaBuilderState {
    const cleanId = canonicalizeUvrId(featureId) || featureId.trim()
    if (!cleanId) {
        return cloneState(state)
    }

    const tokens = state.tokens.map(cloneToken)
    const caret = clampCaret(state.caret, tokens.length)
    const prev = caret > 0 ? tokens[caret - 1] : undefined
    const next = caret < tokens.length ? tokens[caret] : undefined
    const joinOp: FormulaOp = opts?.joinOp === 'or' ? 'or' : 'and'

    const inserted: FormulaToken[] = []
    const needsLeadingJoin = Boolean(prev && (prev.kind === 'feature' || prev.kind === 'rparen'))
    const needsTrailingJoin = Boolean(
        next && (next.kind === 'feature' || next.kind === 'lparen' || next.kind === 'not')
    )

    if (needsLeadingJoin) {
        inserted.push({ kind: 'op', op: joinOp })
    }
    inserted.push({ kind: 'feature', id: cleanId })
    if (needsTrailingJoin) {
        inserted.push({ kind: 'op', op: joinOp })
    }

    tokens.splice(caret, 0, ...inserted)
    const nextCaret = caret + (needsLeadingJoin ? 2 : 1)
    return { tokens, caret: nextCaret }
}

export function insertOperator(state: FormulaBuilderState, op: FormulaOp): FormulaBuilderState {
    const tokens = state.tokens.map(cloneToken)
    const caret = clampCaret(state.caret, tokens.length)
    const prev = caret > 0 ? tokens[caret - 1] : undefined
    const next = caret < tokens.length ? tokens[caret] : undefined

    if (!prev) {
        return { tokens, caret }
    }
    if (prev.kind === 'op') {
        tokens[caret - 1] = { kind: 'op', op }
        return { tokens, caret }
    }
    if (prev.kind === 'lparen' || prev.kind === 'not') {
        return { tokens, caret }
    }
    if (next && next.kind === 'op') {
        tokens[caret] = { kind: 'op', op }
        return { tokens, caret: caret + 1 }
    }

    tokens.splice(caret, 0, { kind: 'op', op })
    return { tokens, caret: caret + 1 }
}

export function cycleOperator(
    state: FormulaBuilderState,
    tokenIndex: number,
    targetOp?: FormulaOp
): FormulaBuilderState {
    const tokens = state.tokens.map(cloneToken)
    const caret = clampCaret(state.caret, tokens.length)
    const token = tokens[tokenIndex]
    if (!token || token.kind !== 'op') {
        return { tokens, caret }
    }

    const nextOp: FormulaOp = targetOp ?? (token.op === 'and' ? 'or' : 'and')
    tokens[tokenIndex] = { kind: 'op', op: nextOp }
    return { tokens, caret }
}

function toggleNotAtTargetIndex(
    tokens: FormulaToken[],
    caret: number,
    targetIndex: number
): FormulaBuilderState {
    const prevToken = targetIndex > 0 ? tokens[targetIndex - 1] : undefined
    if (prevToken?.kind === 'not') {
        const removeIndex = targetIndex - 1
        tokens.splice(removeIndex, 1)
        const nextCaret = caret > removeIndex ? caret - 1 : caret
        return { tokens, caret: clampCaret(nextCaret, tokens.length) }
    }
    tokens.splice(targetIndex, 0, { kind: 'not' })
    const nextCaret = caret >= targetIndex ? caret + 1 : caret
    return { tokens, caret: clampCaret(nextCaret, tokens.length) }
}

export function toggleNot(state: FormulaBuilderState, tokenIndex?: number): FormulaBuilderState {
    const tokens = state.tokens.map(cloneToken)
    const caret = clampCaret(state.caret, tokens.length)

    if (tokenIndex !== undefined) {
        const target = tokens[tokenIndex]
        if (!target) {
            return { tokens, caret }
        }
        if (target.kind === 'not') {
            tokens.splice(tokenIndex, 1)
            const nextCaret = caret > tokenIndex ? caret - 1 : caret
            return { tokens, caret: clampCaret(nextCaret, tokens.length) }
        }
        if (target.kind === 'feature' || target.kind === 'lparen') {
            return toggleNotAtTargetIndex(tokens, caret, tokenIndex)
        }
        if (target.kind === 'rparen') {
            const matchIdx = findMatchingParen(tokens, tokenIndex)
            if (matchIdx === -1) {
                return { tokens, caret }
            }
            return toggleNotAtTargetIndex(tokens, caret, matchIdx)
        }
        if (target.kind === 'op') {
            const after = tokens[tokenIndex + 1]
            if (after?.kind === 'not') {
                tokens.splice(tokenIndex + 1, 1)
                const nextCaret = caret > tokenIndex + 1 ? caret - 1 : caret
                return { tokens, caret: clampCaret(nextCaret, tokens.length) }
            }
            if (after && (after.kind === 'feature' || after.kind === 'lparen')) {
                tokens.splice(tokenIndex + 1, 0, { kind: 'not' })
                const nextCaret = caret > tokenIndex + 1 ? caret + 1 : caret
                return { tokens, caret: clampCaret(nextCaret, tokens.length) }
            }
        }
        return { tokens, caret }
    }

    const prev = caret > 0 ? tokens[caret - 1] : undefined
    const next = caret < tokens.length ? tokens[caret] : undefined

    if (prev?.kind === 'not') {
        tokens.splice(caret - 1, 1)
        return { tokens, caret: caret - 1 }
    }
    if (prev?.kind === 'feature') {
        return toggleNotAtTargetIndex(tokens, caret, caret - 1)
    }
    if (prev?.kind === 'rparen') {
        const matchIdx = findMatchingParen(tokens, caret - 1)
        if (matchIdx !== -1) {
            return toggleNotAtTargetIndex(tokens, caret, matchIdx)
        }
    }
    if (next?.kind === 'not') {
        tokens.splice(caret, 1)
        return { tokens, caret }
    }

    tokens.splice(caret, 0, { kind: 'not' })
    return { tokens, caret: caret + 1 }
}

export function insertGroup(state: FormulaBuilderState): FormulaBuilderState {
    const tokens = state.tokens.map(cloneToken)
    const caret = clampCaret(state.caret, tokens.length)
    const prev = caret > 0 ? tokens[caret - 1] : undefined
    const next = caret < tokens.length ? tokens[caret] : undefined

    const needsLeadingJoin = Boolean(prev && (prev.kind === 'feature' || prev.kind === 'rparen'))
    const needsTrailingJoin = Boolean(
        next && (next.kind === 'feature' || next.kind === 'lparen' || next.kind === 'not')
    )

    const inserted: FormulaToken[] = []
    if (needsLeadingJoin) {
        inserted.push({ kind: 'op', op: 'and' })
    }
    inserted.push({ kind: 'lparen' }, { kind: 'rparen' })
    if (needsTrailingJoin) {
        inserted.push({ kind: 'op', op: 'and' })
    }

    tokens.splice(caret, 0, ...inserted)
    const lparenPos = caret + (needsLeadingJoin ? 1 : 0)
    return { tokens, caret: lparenPos + 1 }
}

function findEnclosingLparenIndex(tokens: readonly FormulaToken[], caret: number): number {
    let balance = 0
    for (let i = caret - 1; i >= 0; i--) {
        const token = tokens[i]
        if (token?.kind === 'rparen') {
            balance++
        } else if (token?.kind === 'lparen') {
            if (balance === 0) {
                return i
            }
            balance--
        }
    }
    return -1
}

export function stepOutOfGroup(state: FormulaBuilderState): FormulaBuilderState {
    const tokens = state.tokens.map(cloneToken)
    const caret = clampCaret(state.caret, tokens.length)

    const enclosingLparen = findEnclosingLparenIndex(tokens, caret)
    if (enclosingLparen === -1) {
        return { tokens, caret }
    }

    const matchIdx = findMatchingParen(tokens, enclosingLparen)
    if (matchIdx !== -1 && matchIdx >= caret) {
        return { tokens, caret: matchIdx + 1 }
    }
    if (matchIdx === -1) {
        tokens.splice(caret, 0, { kind: 'rparen' })
        return { tokens, caret: caret + 1 }
    }
    return { tokens, caret }
}

export function deleteToken(state: FormulaBuilderState, index: number): FormulaBuilderState {
    const tokens = state.tokens.map(cloneToken)
    const caret = clampCaret(state.caret, tokens.length)
    const target = tokens[index]
    if (!target) {
        return { tokens, caret }
    }

    if (target.kind === 'lparen' || target.kind === 'rparen') {
        const matchIdx = findMatchingParen(tokens, index)
        if (matchIdx !== -1) {
            const firstIdx = Math.min(index, matchIdx)
            const secondIdx = Math.max(index, matchIdx)
            tokens.splice(secondIdx, 1)
            tokens.splice(firstIdx, 1)
            const removedBeforeCaret = (firstIdx < caret ? 1 : 0) + (secondIdx < caret ? 1 : 0)
            return {
                tokens,
                caret: clampCaret(caret - removedBeforeCaret, tokens.length)
            }
        }
    }

    tokens.splice(index, 1)
    const nextCaret = index < caret ? caret - 1 : caret
    return {
        tokens,
        caret: clampCaret(nextCaret, tokens.length)
    }
}

export function deleteBackward(state: FormulaBuilderState): FormulaBuilderState {
    const caret = clampCaret(state.caret, state.tokens.length)
    if (caret <= 0) {
        return cloneState(state)
    }
    return deleteToken(state, caret - 1)
}

export function deleteForward(state: FormulaBuilderState): FormulaBuilderState {
    const caret = clampCaret(state.caret, state.tokens.length)
    if (caret >= state.tokens.length) {
        return cloneState(state)
    }
    return deleteToken(state, caret)
}

export function closeUnclosedParens(state: FormulaBuilderState): FormulaBuilderState {
    const tokens = state.tokens.map(cloneToken)
    let openDepth = 0
    for (const token of tokens) {
        if (token.kind === 'lparen') {
            openDepth++
        } else if (token.kind === 'rparen' && openDepth > 0) {
            openDepth--
        }
    }
    if (openDepth === 0) {
        return { tokens, caret: clampCaret(state.caret, tokens.length) }
    }
    for (let i = 0; i < openDepth; i++) {
        tokens.push({ kind: 'rparen' })
    }
    return { tokens, caret: tokens.length }
}

export function explicitlyParenthesizeFormula(state: FormulaBuilderState): FormulaBuilderState {
    const expr = tokensToExpression(state.tokens).trim()
    if (!expr) {
        return cloneState(state)
    }
    try {
        const formatted = formatUvrBooleanExpression(parseUvrBooleanExpression(expr))
        const reparsed = tokensFromExpression(formatted)
        if (reparsed.ok) {
            return { tokens: reparsed.tokens, caret: reparsed.tokens.length }
        }
    } catch {
        // Keep current state when expression is not yet valid
    }
    return cloneState(state)
}

export function pushHistory(
    stack: readonly FormulaBuilderState[],
    state: FormulaBuilderState,
    max = FORMULA_MAX_HISTORY
): FormulaBuilderState[] {
    if (max <= 0) {
        return []
    }
    const next = [...stack.map(cloneState), cloneState(state)]
    if (next.length > max) {
        return next.slice(next.length - max)
    }
    return next
}

export function undo(
    stack: readonly FormulaBuilderState[]
): { state: FormulaBuilderState | null; stack: FormulaBuilderState[] } {
    if (stack.length === 0) {
        return { state: null, stack: [] }
    }
    const nextStack = stack.slice(0, stack.length - 1).map(cloneState)
    const previous = cloneState(stack[stack.length - 1])
    return { state: previous, stack: nextStack }
}

export function resolveFeatureLabel(id: string, labelOf?: FormulaLabelLookup): string {
    const canonical = canonicalizeUvrId(id) || id.trim()
    if (!canonical) {
        return ''
    }
    const lower = canonical.toLowerCase()
    let custom = ''
    if (typeof labelOf === 'function') {
        custom = (labelOf(canonical) || labelOf(lower) || labelOf(id) || '').trim()
    } else if (labelOf instanceof Map) {
        custom = (labelOf.get(canonical) || labelOf.get(lower) || labelOf.get(id) || '').trim()
    } else if (labelOf && typeof labelOf === 'object') {
        const record = labelOf as Readonly<Record<string, string>>
        custom = (record[canonical] || record[lower] || record[id] || '').trim()
    }
    if (custom) {
        return custom
    }
    return humanizeUvrIdentifier(canonical) || canonical
}

function getAstBinaryPrecedence(op: FormulaOp): number {
    switch (op) {
        case 'iff':
            return 1
        case 'implies':
            return 2
        case 'or':
            return 3
        case 'and':
            return 4
    }
}

function needsReadableChildParens(parentOp: FormulaOp, child: UvrExprNode, side: 'left' | 'right'): boolean {
    if (child.kind !== 'binary') {
        return false
    }
    const parentPrec = getAstBinaryPrecedence(parentOp)
    const childPrec = getAstBinaryPrecedence(child.op)
    if (childPrec < parentPrec) {
        return true
    }
    if (parentOp === 'or' && child.op === 'and') {
        return true
    }
    if (child.op === parentOp) {
        if (parentOp === 'implies') {
            return side === 'left'
        }
        return side === 'right'
    }
    return false
}

function formatReadableAst(node: UvrExprNode, labelOf?: FormulaLabelLookup): string {
    switch (node.kind) {
        case 'ident':
            return resolveFeatureLabel(node.id, labelOf)
        case 'not': {
            const inner = formatReadableAst(node.inner, labelOf)
            return node.inner.kind === 'binary' ? `NOT (${inner})` : `NOT ${inner}`
        }
        case 'binary': {
            const left = formatReadableAst(node.left, labelOf)
            const right = formatReadableAst(node.right, labelOf)
            const wrappedLeft = needsReadableChildParens(node.op, node.left, 'left') ? `(${left})` : left
            const wrappedRight = needsReadableChildParens(node.op, node.right, 'right') ? `(${right})` : right
            const opWord = FORMULA_OPERATOR_META[node.op].readable
            return `${wrappedLeft} ${opWord} ${wrappedRight}`
        }
    }
}

function formatReadableTokens(tokens: readonly FormulaToken[], labelOf?: FormulaLabelLookup): string {
    let out = ''
    let prev: FormulaToken | null = null
    for (const token of tokens) {
        let part = ''
        switch (token.kind) {
            case 'feature':
                part = resolveFeatureLabel(token.id, labelOf)
                break
            case 'op':
                part = FORMULA_OPERATOR_META[token.op].readable
                break
            case 'not':
                part = 'NOT'
                break
            case 'lparen':
                part = '('
                break
            case 'rparen':
                part = ')'
                break
        }
        if (!part) {
            continue
        }
        if (prev && prev.kind !== 'lparen' && token.kind !== 'rparen') {
            out += ' '
        }
        out += part
        prev = token
    }
    return out
}

export function toReadableFormula(
    input: readonly FormulaToken[] | string,
    labelOf?: FormulaLabelLookup
): string {
    let tokens: readonly FormulaToken[]
    if (typeof input === 'string') {
        const trimmed = input.trim()
        if (!trimmed) {
            return ''
        }
        const parsed = tokensFromExpression(trimmed)
        if (!parsed.ok) {
            return trimmed.replace(/ft_[A-Za-z0-9_.-]+/gi, id => resolveFeatureLabel(id, labelOf))
        }
        tokens = parsed.tokens
    } else {
        tokens = input
    }

    if (tokens.length === 0) {
        return ''
    }

    const expr = tokensToExpression(tokens)
    try {
        const ast = parseUvrBooleanExpression(expr)
        return formatReadableAst(ast, labelOf)
    } catch {
        return formatReadableTokens(tokens, labelOf)
    }
}

function normalizeIssueContext(
    context?: FormulaIssueContext | readonly FormulaToken[]
): FormulaIssueContext {
    if (!context) {
        return {}
    }
    if (Array.isArray(context)) {
        return { tokens: context }
    }
    return context as FormulaIssueContext
}

function resolveOperatorDisplayName(op: FormulaOp): string {
    return FORMULA_OPERATOR_META[op].readable
}

export function mapIssueToMessage(
    issue: FormulaIssueInput,
    labelOf?: FormulaLabelLookup,
    context?: FormulaIssueContext | readonly FormulaToken[]
): string {
    const ctx = normalizeIssueContext(context)
    const tokens = ctx.tokens

    switch (issue.code) {
        case 'empty':
            return 'Pick a feature to start the formula.'
        case 'unclosed_paren':
            return 'Close the open parenthesis.'
        case 'unexpected_rparen':
            return 'Remove the extra closing parenthesis.'
        case 'empty_group':
            return 'Parentheses are empty — add a feature inside.'
        case 'mixed_and_or':
            return 'AND is evaluated before OR. Add parentheses to make the grouping explicit.'
        case 'tautology':
            return 'This rule is always true.'
        case 'unsatisfiable':
            return 'This rule can never be satisfied.'
        case 'duplicate_name': {
            const ruleName = (ctx.ruleName || issue.featureId || '').trim()
            return ruleName
                ? `A rule named "${ruleName}" already exists.`
                : 'A rule with this name already exists.'
        }
        case 'unknown_feature': {
            const tok = issue.tokenIndex !== undefined && tokens ? tokens[issue.tokenIndex] : undefined
            const featureId = issue.featureId || (tok?.kind === 'feature' ? tok.id : '') || 'unknown'
            return `Unknown feature "${featureId}" — pick it from the list or remove it.`
        }
        case 'unexpected_char': {
            const idx = issue.index
            const fromExpr = idx !== undefined && ctx.expression ? ctx.expression[idx] : undefined
            const fromMsg = /Unexpected character "([^"]*)"/.exec(issue.message)?.[1]
            const ch = fromExpr || fromMsg
            if (ch && idx !== undefined) {
                return `Unsupported character "${ch}" at position ${idx + 1}.`
            }
            if (ch) {
                return `Unsupported character "${ch}".`
            }
            return 'Unsupported character in formula.'
        }
        case 'missing_operand': {
            const idx = issue.tokenIndex
            const tok = idx !== undefined && tokens ? tokens[idx] : undefined
            if (tok?.kind === 'not') {
                return 'Add a feature after "NOT".'
            }
            if (tok?.kind === 'op') {
                const opName = resolveOperatorDisplayName(tok.op)
                const prev = idx !== undefined && idx > 0 && tokens ? tokens[idx - 1] : undefined
                const missingLeft = idx === 0 || prev?.kind === 'lparen' || prev?.kind === 'op' || prev?.kind === 'not'
                return missingLeft
                    ? `Add a feature before "${opName}".`
                    : `Add a feature after "${opName}".`
            }
            return 'Add a feature to complete the formula.'
        }
        case 'missing_operator': {
            const idx = issue.tokenIndex
            if (idx !== undefined && tokens) {
                const prev = idx > 0 ? tokens[idx - 1] : undefined
                const curr = tokens[idx]
                if (prev?.kind === 'feature' && curr?.kind === 'feature') {
                    return `Add AND or OR between "${resolveFeatureLabel(prev.id, labelOf)}" and "${resolveFeatureLabel(curr.id, labelOf)}".`
                }
                if (prev?.kind === 'feature') {
                    return `Add AND or OR after "${resolveFeatureLabel(prev.id, labelOf)}".`
                }
                if (curr?.kind === 'feature') {
                    return `Add AND or OR before "${resolveFeatureLabel(curr.id, labelOf)}".`
                }
                if (prev?.kind === 'rparen' && curr?.kind === 'lparen') {
                    return 'Add AND or OR between groups.'
                }
                if (prev?.kind === 'rparen') {
                    return 'Add AND or OR after ")".'
                }
            }
            return 'Add AND or OR between features.'
        }
    }
}

function computeInvalidTokenIndices(issue: FormulaIssueInput, tokens: readonly FormulaToken[]): number[] {
    const idx = issue.tokenIndex
    if (idx === undefined || idx < 0 || idx >= tokens.length) {
        return []
    }
    if (issue.code === 'empty_group') {
        if (tokens[idx]?.kind === 'lparen' && tokens[idx + 1]?.kind === 'rparen') {
            return [idx, idx + 1]
        }
        return [idx]
    }
    if (
        issue.code === 'missing_operand'
        || issue.code === 'missing_operator'
        || issue.code === 'unclosed_paren'
        || issue.code === 'unexpected_rparen'
        || issue.code === 'unknown_feature'
    ) {
        return [idx]
    }
    return []
}

function evaluateAstNode(node: UvrExprNode, activeFeatures: ReadonlySet<string>): boolean {
    switch (node.kind) {
        case 'ident':
            return activeFeatures.has(node.id)
        case 'not':
            return !evaluateAstNode(node.inner, activeFeatures)
        case 'binary': {
            const left = evaluateAstNode(node.left, activeFeatures)
            if (node.op === 'and') {
                return left && evaluateAstNode(node.right, activeFeatures)
            }
            if (node.op === 'or') {
                return left || evaluateAstNode(node.right, activeFeatures)
            }
            if (node.op === 'implies') {
                return !left || evaluateAstNode(node.right, activeFeatures)
            }
            return left === evaluateAstNode(node.right, activeFeatures)
        }
    }
}

function collectAstFeatureIds(node: UvrExprNode, out: Set<string>): void {
    if (node.kind === 'ident') {
        out.add(node.id)
    } else if (node.kind === 'not') {
        collectAstFeatureIds(node.inner, out)
    } else {
        collectAstFeatureIds(node.left, out)
        collectAstFeatureIds(node.right, out)
    }
}

export function analyzeFormulaSemantics(
    expr: string,
    maxVariables = FORMULA_MAX_SEMANTIC_VARS
): 'tautology' | 'unsatisfiable' | null {
    const trimmed = expr.trim()
    if (!trimmed) {
        return null
    }
    let ast: UvrExprNode
    try {
        ast = parseUvrBooleanExpression(trimmed)
    } catch {
        return null
    }

    const varsSet = new Set<string>()
    collectAstFeatureIds(ast, varsSet)
    const vars = Array.from(varsSet)
    if (vars.length === 0 || vars.length > maxVariables) {
        return null
    }

    const total = 1 << vars.length
    let seenTrue = false
    let seenFalse = false
    for (let mask = 0; mask < total; mask++) {
        const active = new Set<string>()
        for (let bit = 0; bit < vars.length; bit++) {
            if ((mask & (1 << bit)) !== 0) {
                active.add(vars[bit])
            }
        }
        if (evaluateAstNode(ast, active)) {
            seenTrue = true
        } else {
            seenFalse = true
        }
        if (seenTrue && seenFalse) {
            return null
        }
    }
    if (!seenFalse) {
        return 'tautology'
    }
    if (!seenTrue) {
        return 'unsatisfiable'
    }
    return null
}

export function validateFormulaBuilder(
    expr: string,
    opts?: {
        knownFeatureIds?: Iterable<string>
        labelOf?: FormulaLabelLookup
        ruleName?: string
        duplicateName?: boolean
        checkSemantics?: boolean
    }
): FormulaValidationResult {
    const trimmed = expr.trim()
    const isEmpty = trimmed.length === 0
    const tokenized = tokensFromExpression(expr)
    const canSwitchToBuilder = tokenized.ok
    const tokens = tokenized.ok ? tokenized.tokens : []

    const raw = validateUvrFormula(
        expr,
        opts?.knownFeatureIds !== undefined ? { knownFeatureIds: opts.knownFeatureIds } : undefined
    )

    const ctx: FormulaIssueContext = {
        tokens,
        expression: expr,
        ruleName: opts?.ruleName
    }

    const unknownTokenIndices: number[] = []
    if (opts?.knownFeatureIds !== undefined && tokenized.ok) {
        const known = new Set<string>()
        for (const id of Array.from(opts.knownFeatureIds)) {
            const canonical = canonicalizeUvrId(id)
            if (canonical) {
                known.add(canonical)
            }
        }
        for (let i = 0; i < tokens.length; i++) {
            const tok = tokens[i]
            if (tok?.kind === 'feature' && !known.has(tok.id)) {
                unknownTokenIndices.push(i)
            }
        }
    }

    const errors: FormulaMappedIssue[] = raw.errors.map(issue => ({
        code: issue.code,
        message: mapIssueToMessage(issue, opts?.labelOf, ctx),
        rawMessage: issue.message,
        ...(issue.tokenIndex !== undefined ? { tokenIndex: issue.tokenIndex } : {}),
        ...(issue.featureId !== undefined ? { featureId: issue.featureId } : {}),
        ...(issue.index !== undefined ? { index: issue.index } : {}),
        invalidTokenIndices: computeInvalidTokenIndices(issue, tokens)
    }))

    if (opts?.duplicateName) {
        const dupIssue: FormulaIssueInput = {
            code: 'duplicate_name',
            message: 'Duplicate rule name'
        }
        errors.push({
            code: 'duplicate_name',
            message: mapIssueToMessage(dupIssue, opts.labelOf, ctx),
            rawMessage: dupIssue.message,
            invalidTokenIndices: []
        })
    }

    const warnings: FormulaMappedIssue[] = raw.warnings.map(issue => ({
        code: issue.code,
        message: mapIssueToMessage(issue, opts?.labelOf, ctx),
        rawMessage: issue.message,
        ...(issue.tokenIndex !== undefined ? { tokenIndex: issue.tokenIndex } : {}),
        invalidTokenIndices: []
    }))

    if (raw.valid && opts?.checkSemantics) {
        const semantic = analyzeFormulaSemantics(expr)
        if (semantic) {
            const semIssue: FormulaIssueInput = {
                code: semantic,
                message: semantic === 'tautology'
                    ? 'This rule is always true.'
                    : 'This rule can never be satisfied.'
            }
            warnings.push({
                code: semantic,
                message: mapIssueToMessage(semIssue, opts.labelOf, ctx),
                rawMessage: semIssue.message,
                invalidTokenIndices: []
            })
        }
    }

    const invalidSet = new Set<number>(unknownTokenIndices)
    for (const error of errors) {
        for (const index of error.invalidTokenIndices) {
            invalidSet.add(index)
        }
    }
    const invalidTokenIndices = Array.from(invalidSet).sort((a, b) => a - b)

    const hint = isEmpty ? 'Pick a feature to start the formula.' : null
    const firstError = errors[0] ?? null
    const alertError = errors.find(err => err.code !== 'empty') ?? null

    return {
        valid: errors.length === 0,
        isEmpty,
        canSwitchToBuilder,
        hint,
        firstError,
        alertError,
        errors,
        warnings,
        invalidTokenIndices,
        unknownTokenIndices,
        referencedFeatures: raw.referencedFeatures,
        unknownFeatures: raw.unknownFeatures
    }
}

export function groupFormulaFeatureOptions(
    options: readonly FormulaFeatureOption[],
    searchQuery = ''
): FormulaFeatureGroup[] {
    const labelCounts = new Map<string, number>()
    const seenIds = new Set<string>()
    const normalizedOptions: Array<FormulaFeatureOption & { canonicalId: string; resolvedGroupLabel: string }> = []

    for (const option of options) {
        const canonicalId = canonicalizeUvrId(option.id) || option.id.trim()
        if (!canonicalId || seenIds.has(canonicalId)) {
            continue
        }
        seenIds.add(canonicalId)
        const baseLabel = (option.label || '').trim() || humanizeUvrIdentifier(canonicalId) || canonicalId
        const resolvedGroupLabel = (option.groupLabel || '').trim() || 'Other'
        const labelKey = baseLabel.toLowerCase()
        labelCounts.set(labelKey, (labelCounts.get(labelKey) || 0) + 1)
        normalizedOptions.push({
            ...option,
            label: baseLabel,
            canonicalId,
            resolvedGroupLabel
        })
    }

    const query = searchQuery.trim().toLowerCase()
    const grouped = new Map<string, FormulaDisplayFeatureOption[]>()

    for (const option of normalizedOptions) {
        const hasDuplicateLabel = (labelCounts.get(option.label.toLowerCase()) || 0) > 1
        const showDisambiguation = hasDuplicateLabel
            && option.resolvedGroupLabel !== 'Other'
            && option.resolvedGroupLabel.toLowerCase() !== option.label.toLowerCase()
        const displayLabel = showDisambiguation
            ? `${option.label} (${option.resolvedGroupLabel})`
            : option.label

        if (query) {
            const haystack = `${option.label} ${displayLabel} ${option.resolvedGroupLabel} ${option.canonicalId}`.toLowerCase()
            if (!haystack.includes(query)) {
                continue
            }
        }

        const entry: FormulaDisplayFeatureOption = {
            ...option,
            displayLabel
        }
        const bucket = grouped.get(option.resolvedGroupLabel)
        if (bucket) {
            bucket.push(entry)
        } else {
            grouped.set(option.resolvedGroupLabel, [entry])
        }
    }

    const groupNames = Array.from(grouped.keys()).sort((a, b) => {
        if (a === 'Other' && b !== 'Other') {
            return 1
        }
        if (b === 'Other' && a !== 'Other') {
            return -1
        }
        return a.localeCompare(b)
    })

    return groupNames.map(groupLabel => ({
        groupLabel,
        options: grouped.get(groupLabel) || []
    }))
}

export function formatFormulaTokenChipLabel(
    token: FormulaToken,
    index: number,
    total: number,
    labelOf?: FormulaLabelLookup
): string {
    const posSuffix = `position ${index + 1} of ${total}`
    switch (token.kind) {
        case 'feature':
            return `Feature ${resolveFeatureLabel(token.id, labelOf)}, ${posSuffix}`
        case 'op': {
            const opName = FORMULA_OPERATOR_META[token.op].readable
            const hint = token.op === 'and'
                ? 'press Enter to switch to OR'
                : token.op === 'or'
                    ? 'press Enter to switch to AND'
                    : 'press Enter to switch to AND'
            return `Operator ${opName}, ${hint}, ${posSuffix}`
        }
        case 'not':
            return `Operator NOT, ${posSuffix}`
        case 'lparen':
            return `Open parenthesis, ${posSuffix}`
        case 'rparen':
            return `Close parenthesis, ${posSuffix}`
    }
}

export function describeCaretPosition(
    tokens: readonly FormulaToken[],
    caret: number,
    labelOf?: FormulaLabelLookup
): string {
    const clamped = clampCaret(caret, tokens.length)
    if (tokens.length === 0) {
        return 'Insert position at start'
    }
    if (clamped === 0) {
        return 'Insert position at start'
    }
    const prev = tokens[clamped - 1]
    if (!prev) {
        return 'Insert position at start'
    }
    switch (prev.kind) {
        case 'feature':
            return `Insert position after ${resolveFeatureLabel(prev.id, labelOf)}`
        case 'op':
            return `Insert position after ${FORMULA_OPERATOR_META[prev.op].readable}`
        case 'not':
            return 'Insert position after NOT'
        case 'lparen':
            return 'Insert position inside ('
        case 'rparen':
            return 'Insert position after )'
    }
}
