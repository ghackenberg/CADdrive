import { Matrix4 } from 'three'

import {
    createLDrawMatrix4,
    customDocumentToLDrawText,
    CustomLDrawDocument,
    CustomLDrawModel,
    CustomLDrawModelPart,
    CustomLDrawSubmodel,
    ldrawModelToCustomDocument,
    matrix4ToLDrawOrientation,
    normalizeCustomLDrawModel
} from './custom'
import { toDocumentPartId } from './instanceId'
import { Parser } from './parser'

export type UvrTier = 'configuration' | 'feature' | 'constraint' | 'part' | 'other'
export type UvrFeaturePresence = 'mandatory' | 'optional' | 'derived'
export type UvrFeatureNature = 'abstract' | 'concrete'
export type UvrGroupLogic = 'none' | 'xor' | 'or'
export type UvrLocalConstraintType = 'REQ' | 'EXCL'

export interface UvrLocalConstraint {
    type: UvrLocalConstraintType
    targets: string[]
}

export interface UvrConfiguration {
    id: string
    name: string
    submodelName: string
    formulaRaw: string
    requiredFeatures: string[]
}

export interface UvrFeatureNode {
    id: string
    label: string
    submodelName: string
    presence: UvrFeaturePresence
    nature: UvrFeatureNature
    groupLogic: UvrGroupLogic
    localConstraints: UvrLocalConstraint[]
    parentIds: string[]
    childFeatureIds: string[]
    partModuleRefs: { moduleId: string; count: number }[]
    directLeafCount: number
}

export interface UvrGlobalConstraint {
    id: string
    name: string
    submodelName: string
    expression: string
    referencedFeatures: string[]
    syntaxError?: string
}

export interface UvrPartModule {
    id: string
    label: string
    submodelName: string
    leafPartCount: number
    subPartRefs: string[]
    usedByFeatures: string[]
    instanceCount: number
}

export interface UvrModel {
    isUvrModel: boolean
    is150Percent: boolean
    document: CustomLDrawDocument
    configurations: UvrConfiguration[]
    features: Record<string, UvrFeatureNode>
    rootFeatureIds: string[]
    globalConstraints: UvrGlobalConstraint[]
    parts: Record<string, UvrPartModule>
    unassignedRootParts: CustomLDrawModelPart[]
}

export type UvrViolationKind =
    | 'unknown_feature'
    | 'group_xor'
    | 'group_or'
    | 'mandatory_missing'
    | 'local_req'
    | 'local_excl'
    | 'global_cst'
    | 'syntax_error'
    | 'cycle_detected'

export interface UvrConstraintViolation {
    kind: UvrViolationKind
    message: string
    sourceFeatureId?: string
    targetFeatureIds: string[]
    conflictingFeatureIds: string[]
}

export interface UvrBomEntry {
    moduleId: string
    label: string
    submodelName: string
    instances: number
    leafPartsPerInstance: number
    totalLeafParts: number
}

export interface UvrValidationResult {
    valid: boolean
    activeFeatureIds: string[]
    activePartIds: string[]
    violations: UvrConstraintViolation[]
    bom: UvrBomEntry[]
}

export interface UvrDerivationResult {
    validation: UvrValidationResult
    derivedDocument: CustomLDrawDocument
    ldrawText: string
    activeSubmodelNames: string[]
}

export type UvrParsedName =
    | {
        tier: 'configuration'
        id: string
        name: string
        submodelName: string
        formulaRaw: string
        requiredFeatures: string[]
    }
    | {
        tier: 'constraint'
        id: string
        name: string
        submodelName: string
        expression: string
    }
    | {
        tier: 'feature'
        id: string
        label: string
        submodelName: string
        presence: UvrFeaturePresence
        nature: UvrFeatureNature
        groupLogic: UvrGroupLogic
        localConstraints: UvrLocalConstraint[]
    }
    | {
        tier: 'part'
        id: string
        label: string
        submodelName: string
    }
    | {
        tier: 'other'
        id: string
        label: string
        submodelName: string
    }

function stripModelExtension(value: string): string {
    return value.trim().replace(/\.(ldr|mpd)$/i, '').trim()
}

function toDisplayLabel(raw: string): string {
    const cleaned = raw
        .replace(/^_+|_+$/g, '')
        .replace(/[_-]+/g, ' ')
        .trim()
    if (!cleaned) {
        return raw
    }
    return cleaned.replace(/\b\w/g, char => char.toUpperCase())
}

export function canonicalizeUvrId(raw: string): string {
    let text = stripModelExtension(raw)
    if (!text) {
        return ''
    }
    const lower = text.toLowerCase()
    if (lower.startsWith('ct_') || lower.startsWith('ft_cst_')) {
        const parenIdx = text.indexOf('(')
        if (parenIdx !== -1) {
            text = text.slice(0, parenIdx).trim()
        }
        return text
    }
    if (lower.startsWith('ft_')) {
        const suffixIdx = text.search(/\s*\(\s*(?:REQ|EXCL)\s*:/i)
        if (suffixIdx !== -1) {
            text = text.slice(0, suffixIdx).trim()
        }
        return text
    }
    return text
}

function parseLocalConstraints(suffixText: string): UvrLocalConstraint[] {
    const constraints: UvrLocalConstraint[] = []
    const regex = /\(\s*(REQ|EXCL)\s*:\s*([^)]+)\)/gi
    let match: RegExpExecArray | null
    while ((match = regex.exec(suffixText)) !== null) {
        const type = match[1].toUpperCase() as UvrLocalConstraintType
        const rawBody = match[2].replace(/[[\]]/g, '')
        const targets = rawBody
            .split(/[,+]|\s+/)
            .map(token => canonicalizeUvrId(token))
            .filter(Boolean)
        if (targets.length > 0) {
            constraints.push({ type, targets })
        }
    }
    return constraints
}

export function parseUvrSubmodelName(submodelName: string): UvrParsedName {
    const trimmed = submodelName.trim()
    const withoutExt = stripModelExtension(trimmed)

    // Tier 1: ct_[VariantName] ([Formula])
    if (/^ct_/i.test(withoutExt)) {
        const match = /^ct_([^\s(]+)(?:\s*\(([^)]*)\))?$/i.exec(withoutExt)
        const name = match ? match[1] : withoutExt.slice(3)
        const formulaRaw = match && match[2] ? match[2].trim() : ''
        const requiredFeatures = formulaRaw
            ? formulaRaw
                .split(/\s*\+\s*|,/)
                .map(token => canonicalizeUvrId(token))
                .filter(Boolean)
            : []
        const id = `ct_${name}`
        return {
            tier: 'configuration',
            id,
            name,
            submodelName: trimmed,
            formulaRaw,
            requiredFeatures
        }
    }

    // Tier 2 Global Constraint: ft_cst_[Name]([Expr])
    if (/^ft_cst_/i.test(withoutExt)) {
        const match = /^ft_cst_([^\s(]+)\s*\((.*)\)$/i.exec(withoutExt)
        const name = match ? match[1] : withoutExt.slice(7)
        const expression = match ? match[2].trim() : ''
        const id = `ft_cst_${name}`
        return {
            tier: 'constraint',
            id,
            name,
            submodelName: trimmed,
            expression
        }
    }

    // Tier 2 Feature: ft_[m|o][a|c][_xor|_or]_[Desc] (REQ:...) (EXCL:...)
    if (/^ft_/i.test(withoutExt)) {
        const suffixIdx = withoutExt.search(/\s*\(\s*(?:REQ|EXCL)\s*:/i)
        const baseId = (suffixIdx !== -1 ? withoutExt.slice(0, suffixIdx) : withoutExt).trim()
        const suffixText = suffixIdx !== -1 ? withoutExt.slice(suffixIdx) : ''
        const localConstraints = parseLocalConstraints(suffixText)

        let presence: UvrFeaturePresence = 'derived'
        let nature: UvrFeatureNature = 'concrete'
        let groupLogic: UvrGroupLogic = 'none'
        let desc = baseId.slice(3)

        const fullMatch = /^ft_([mo])([ac])(?:_(xor|or))?_(.+)$/i.exec(baseId)
        if (fullMatch) {
            presence = fullMatch[1].toLowerCase() === 'm' ? 'mandatory' : 'optional'
            nature = fullMatch[2].toLowerCase() === 'a' ? 'abstract' : 'concrete'
            const logicToken = fullMatch[3]?.toLowerCase()
            groupLogic = logicToken === 'xor' ? 'xor' : logicToken === 'or' ? 'or' : 'none'
            desc = fullMatch[4]
        } else {
            const derivedMatch = /^ft_([ac])(?:_(xor|or))?_(.+)$/i.exec(baseId)
            if (derivedMatch) {
                presence = 'derived'
                nature = derivedMatch[1].toLowerCase() === 'a' ? 'abstract' : 'concrete'
                const logicToken = derivedMatch[2]?.toLowerCase()
                groupLogic = logicToken === 'xor' ? 'xor' : logicToken === 'or' ? 'or' : 'none'
                desc = derivedMatch[3]
            }
        }

        return {
            tier: 'feature',
            id: baseId,
            label: toDisplayLabel(desc),
            submodelName: trimmed,
            presence,
            nature,
            groupLogic,
            localConstraints
        }
    }

    // Tier 3 Part: pt_[Description]
    if (/^pt_/i.test(withoutExt)) {
        return {
            tier: 'part',
            id: withoutExt,
            label: toDisplayLabel(withoutExt.slice(3)),
            submodelName: trimmed
        }
    }

    return {
        tier: 'other',
        id: withoutExt,
        label: toDisplayLabel(withoutExt),
        submodelName: trimmed
    }
}

export function formatUvrConfigName(variantName: string, requiredFeatures: string[], withExtension = true): string {
    const cleanName = variantName.trim().replace(/^ct_/i, '').replace(/\s+/g, '_') || 'variant'
    const uniqueFeatures = Array.from(new Set(requiredFeatures.map(f => canonicalizeUvrId(f)).filter(Boolean)))
    const base = uniqueFeatures.length > 0
        ? `ct_${cleanName} (${uniqueFeatures.join(' + ')})`
        : `ct_${cleanName}`
    return withExtension ? `${base}.ldr` : base
}

export function formatUvrGlobalConstraintName(name: string, expression: string, withExtension = true): string {
    const cleanName = name.trim().replace(/^ft_cst_/i, '').replace(/\s+/g, '_') || 'rule'
    const base = `ft_cst_${cleanName}(${expression.trim()})`
    return withExtension ? `${base}.ldr` : base
}

export function formatUvrFeatureName(options: {
    desc: string
    presence: UvrFeaturePresence
    nature: UvrFeatureNature
    groupLogic?: UvrGroupLogic
    localConstraints?: UvrLocalConstraint[]
    withExtension?: boolean
}): string {
    const cleanDesc = options.desc.trim().replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'feature'
    const presenceToken = options.presence === 'mandatory' ? 'm' : options.presence === 'optional' ? 'o' : ''
    const natureToken = options.nature === 'abstract' ? 'a' : 'c'
    const logicToken = options.nature === 'abstract' && options.groupLogic && options.groupLogic !== 'none'
        ? `_${options.groupLogic}`
        : ''
    let name = `ft_${presenceToken}${natureToken}${logicToken}_${cleanDesc}`
    if (options.localConstraints) {
        for (const constraint of options.localConstraints) {
            if (constraint.targets.length > 0) {
                name += ` (${constraint.type}: ${constraint.targets.join(', ')})`
            }
        }
    }
    return options.withExtension !== false ? `${name}.ldr` : name
}

// ============================================================================
// Boolean Expression Tokenizer, Parser, Formatter, Validator for ft_cst_[Name]([Expr])
// ============================================================================

export type UvrExprOp = 'and' | 'or' | 'implies' | 'iff'

export type UvrExprToken =
    | { kind: 'not'; start: number; end: number }
    | { kind: 'op'; op: UvrExprOp; start: number; end: number }
    | { kind: 'lparen' | 'rparen'; start: number; end: number }
    | { kind: 'ident'; value: string; start: number; end: number }

export type UvrExprNode =
    | { kind: 'ident'; id: string }
    | { kind: 'not'; inner: UvrExprNode }
    | { kind: 'binary'; op: UvrExprOp; left: UvrExprNode; right: UvrExprNode }

export type UvrFormulaErrorCode =
    | 'empty'
    | 'unexpected_char'
    | 'missing_operand'
    | 'missing_operator'
    | 'unclosed_paren'
    | 'unexpected_rparen'
    | 'empty_group'
    | 'unknown_feature'

export type UvrFormulaThrownCode = UvrFormulaErrorCode | 'duplicate_name'

export interface UvrFormulaIssue {
    code: UvrFormulaErrorCode | 'mixed_and_or'
    message: string
    tokenIndex?: number
    featureId?: string
    index?: number
}

export class UvrFormulaError extends Error {
    readonly code: UvrFormulaThrownCode
    readonly tokenIndex?: number
    readonly index?: number

    constructor(
        code: UvrFormulaThrownCode,
        message: string,
        opts?: { tokenIndex?: number; index?: number }
    ) {
        super(message)
        this.name = 'UvrFormulaError'
        this.code = code
        if (opts?.tokenIndex !== undefined) {
            this.tokenIndex = opts.tokenIndex
        }
        if (opts?.index !== undefined) {
            this.index = opts.index
        }
        Object.setPrototypeOf(this, UvrFormulaError.prototype)
    }
}

function getExprTokenKindLabel(token: UvrExprToken): string {
    return token.kind === 'op' ? token.op : token.kind
}

export function tokenizeUvrBooleanExpression(input: string): UvrExprToken[] {
    const tokens: UvrExprToken[] = []
    let index = 0
    while (index < input.length) {
        const ch = input[index]
        if (/\s/.test(ch)) {
            index++
            continue
        }
        if (ch === '(') {
            tokens.push({ kind: 'lparen', start: index, end: index + 1 })
            index++
            continue
        }
        if (ch === ')') {
            tokens.push({ kind: 'rparen', start: index, end: index + 1 })
            index++
            continue
        }
        if (ch === '!') {
            tokens.push({ kind: 'not', start: index, end: index + 1 })
            index++
            continue
        }
        if (ch === '&') {
            const end = input[index + 1] === '&' ? index + 2 : index + 1
            tokens.push({ kind: 'op', op: 'and', start: index, end })
            index = end
            continue
        }
        if (ch === '|') {
            const end = input[index + 1] === '|' ? index + 2 : index + 1
            tokens.push({ kind: 'op', op: 'or', start: index, end })
            index = end
            continue
        }
        if (input.startsWith('<->', index)) {
            tokens.push({ kind: 'op', op: 'iff', start: index, end: index + 3 })
            index += 3
            continue
        }
        if (input.startsWith('->', index)) {
            tokens.push({ kind: 'op', op: 'implies', start: index, end: index + 2 })
            index += 2
            continue
        }
        if (/[A-Za-z0-9_.-]/.test(ch)) {
            let end = index
            while (end < input.length && /[A-Za-z0-9_.-]/.test(input[end])) {
                if (input[end] === '-' && input[end + 1] === '>') {
                    break
                }
                end++
            }
            const ident = canonicalizeUvrId(input.slice(index, end))
            tokens.push({ kind: 'ident', value: ident, start: index, end })
            index = end
            continue
        }
        throw new UvrFormulaError('unexpected_char', `Unexpected character "${ch}" in constraint expression`, { index })
    }
    return tokens
}

function parseUvrBooleanTokens(tokens: UvrExprToken[]): UvrExprNode {
    if (tokens.length === 0) {
        throw new UvrFormulaError('empty', 'Empty constraint expression')
    }
    let pos = 0
    let parenDepth = 0

    const peek = (): UvrExprToken | undefined => tokens[pos]
    const consume = (): UvrExprToken | undefined => tokens[pos++]
    const isBinaryOp = (tok: UvrExprToken | undefined, op: UvrExprOp): boolean =>
        Boolean(tok && tok.kind === 'op' && tok.op === op)

    const parsePrimary = (): UvrExprNode => {
        const token = peek()
        if (!token) {
            throw new UvrFormulaError('missing_operand', 'Unexpected end of expression', {
                tokenIndex: pos > 0 ? pos - 1 : 0
            })
        }
        if (token.kind === 'not') {
            consume()
            return { kind: 'not', inner: parsePrimary() }
        }
        if (token.kind === 'lparen') {
            const lparenIndex = pos
            consume()
            if (peek()?.kind === 'rparen') {
                throw new UvrFormulaError('empty_group', 'Unexpected token "rparen"', { tokenIndex: lparenIndex })
            }
            parenDepth++
            const inner = parseIff()
            parenDepth--
            const close = peek()
            if (!close) {
                throw new UvrFormulaError('unclosed_paren', 'Missing closing parenthesis ")"', { tokenIndex: lparenIndex })
            }
            if (close.kind !== 'rparen') {
                throw new UvrFormulaError('missing_operator', `Unexpected trailing token "${getExprTokenKindLabel(close)}"`, {
                    tokenIndex: pos
                })
            }
            consume()
            return inner
        }
        if (token.kind === 'ident') {
            consume()
            return { kind: 'ident', id: token.value }
        }
        if (token.kind === 'rparen') {
            const prev = pos > 0 ? tokens[pos - 1] : undefined
            if (parenDepth > 0 && prev && (prev.kind === 'op' || prev.kind === 'not')) {
                throw new UvrFormulaError('missing_operand', 'Unexpected token "rparen"', { tokenIndex: pos - 1 })
            }
            throw new UvrFormulaError('unexpected_rparen', 'Unexpected token "rparen"', { tokenIndex: pos })
        }
        throw new UvrFormulaError('missing_operand', `Unexpected token "${getExprTokenKindLabel(token)}"`, {
            tokenIndex: pos
        })
    }

    const parseAnd = (): UvrExprNode => {
        let left = parsePrimary()
        while (isBinaryOp(peek(), 'and')) {
            consume()
            left = { kind: 'binary', op: 'and', left, right: parsePrimary() }
        }
        return left
    }

    const parseOr = (): UvrExprNode => {
        let left = parseAnd()
        while (isBinaryOp(peek(), 'or')) {
            consume()
            left = { kind: 'binary', op: 'or', left, right: parseAnd() }
        }
        return left
    }

    const parseImplies = (): UvrExprNode => {
        const left = parseOr()
        if (isBinaryOp(peek(), 'implies')) {
            consume()
            return { kind: 'binary', op: 'implies', left, right: parseImplies() }
        }
        return left
    }

    const parseIff = (): UvrExprNode => {
        let left = parseImplies()
        while (isBinaryOp(peek(), 'iff')) {
            consume()
            left = { kind: 'binary', op: 'iff', left, right: parseImplies() }
        }
        return left
    }

    const ast = parseIff()
    const trailing = tokens[pos]
    if (pos < tokens.length && trailing) {
        const code: UvrFormulaErrorCode = trailing.kind === 'rparen' ? 'unexpected_rparen' : 'missing_operator'
        throw new UvrFormulaError(code, `Unexpected trailing token "${getExprTokenKindLabel(trailing)}"`, {
            tokenIndex: pos
        })
    }
    return ast
}

export function parseUvrBooleanExpression(input: string): UvrExprNode {
    return parseUvrBooleanTokens(tokenizeUvrBooleanExpression(input))
}

function getBinaryOpPrecedence(op: UvrExprOp): number {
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

function formatBinaryOpSymbol(op: UvrExprOp): string {
    switch (op) {
        case 'and':
            return ' & '
        case 'or':
            return ' | '
        case 'implies':
            return ' -> '
        case 'iff':
            return ' <-> '
    }
}

function needsBinaryChildParens(parentOp: UvrExprOp, child: UvrExprNode, side: 'left' | 'right'): boolean {
    if (child.kind !== 'binary') {
        return false
    }
    const parentPrec = getBinaryOpPrecedence(parentOp)
    const childPrec = getBinaryOpPrecedence(child.op)
    if (childPrec < parentPrec) {
        return true
    }
    // Explicit grouping when mixing AND and OR for readability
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

export function formatUvrBooleanExpression(ast: UvrExprNode): string {
    switch (ast.kind) {
        case 'ident':
            return canonicalizeUvrId(ast.id) || ast.id
        case 'not': {
            const innerStr = formatUvrBooleanExpression(ast.inner)
            return ast.inner.kind === 'binary' ? `!(${innerStr})` : `!${innerStr}`
        }
        case 'binary': {
            const leftStr = formatUvrBooleanExpression(ast.left)
            const rightStr = formatUvrBooleanExpression(ast.right)
            const wrappedLeft = needsBinaryChildParens(ast.op, ast.left, 'left') ? `(${leftStr})` : leftStr
            const wrappedRight = needsBinaryChildParens(ast.op, ast.right, 'right') ? `(${rightStr})` : rightStr
            return `${wrappedLeft}${formatBinaryOpSymbol(ast.op)}${wrappedRight}`
        }
    }
}

function detectUnparenthesizedMixedAndOrToken(tokens: UvrExprToken[]): number | undefined {
    const stack: { hasAnd: boolean; hasOr: boolean; firstSwitchIndex?: number }[] = [{ hasAnd: false, hasOr: false }]
    for (let i = 0; i < tokens.length; i++) {
        const token = tokens[i]
        if (!token) {
            continue
        }
        if (token.kind === 'lparen') {
            stack.push({ hasAnd: false, hasOr: false })
        } else if (token.kind === 'rparen') {
            if (stack.length > 1) {
                stack.pop()
            }
        } else if (token.kind === 'op') {
            const top = stack[stack.length - 1]
            if (!top) {
                continue
            }
            if (token.op === 'implies' || token.op === 'iff') {
                top.hasAnd = false
                top.hasOr = false
                top.firstSwitchIndex = undefined
            } else if (token.op === 'and') {
                if (top.hasOr && top.firstSwitchIndex === undefined) {
                    top.firstSwitchIndex = i
                }
                top.hasAnd = true
            } else if (token.op === 'or') {
                if (top.hasAnd && top.firstSwitchIndex === undefined) {
                    top.firstSwitchIndex = i
                }
                top.hasOr = true
            }
            if (top.hasAnd && top.hasOr) {
                return top.firstSwitchIndex ?? i
            }
        }
    }
    return undefined
}

function collectAstIdentifiers(node: UvrExprNode, out: Set<string>): void {
    if (node.kind === 'ident') {
        out.add(node.id)
    } else if (node.kind === 'not') {
        collectAstIdentifiers(node.inner, out)
    } else {
        collectAstIdentifiers(node.left, out)
        collectAstIdentifiers(node.right, out)
    }
}

function evaluateAst(node: UvrExprNode, isActive: (featureId: string) => boolean): boolean {
    switch (node.kind) {
        case 'ident':
            return isActive(node.id)
        case 'not':
            return !evaluateAst(node.inner, isActive)
        case 'binary': {
            const left = evaluateAst(node.left, isActive)
            if (node.op === 'and') {
                return left && evaluateAst(node.right, isActive)
            }
            if (node.op === 'or') {
                return left || evaluateAst(node.right, isActive)
            }
            if (node.op === 'implies') {
                return !left || evaluateAst(node.right, isActive)
            }
            return left === evaluateAst(node.right, isActive)
        }
    }
}

export function validateUvrFormula(
    expression: string,
    opts?: { knownFeatureIds?: Iterable<string> }
): {
    valid: boolean
    errors: UvrFormulaIssue[]
    warnings: UvrFormulaIssue[]
    referencedFeatures: string[]
    unknownFeatures: string[]
} {
    let tokens: UvrExprToken[]
    try {
        tokens = tokenizeUvrBooleanExpression(expression)
    } catch (err) {
        if (err instanceof UvrFormulaError) {
            return {
                valid: false,
                errors: [{
                    code: err.code as UvrFormulaErrorCode,
                    message: err.message,
                    ...(err.index !== undefined ? { index: err.index } : {})
                }],
                warnings: [],
                referencedFeatures: [],
                unknownFeatures: []
            }
        }
        return {
            valid: false,
            errors: [{
                code: 'unexpected_char',
                message: err instanceof Error ? err.message : 'Invalid expression'
            }],
            warnings: [],
            referencedFeatures: [],
            unknownFeatures: []
        }
    }

    let ast: UvrExprNode
    try {
        ast = parseUvrBooleanTokens(tokens)
    } catch (err) {
        if (err instanceof UvrFormulaError) {
            return {
                valid: false,
                errors: [{
                    code: err.code as UvrFormulaErrorCode,
                    message: err.message,
                    ...(err.tokenIndex !== undefined ? { tokenIndex: err.tokenIndex } : {})
                }],
                warnings: [],
                referencedFeatures: [],
                unknownFeatures: []
            }
        }
        return {
            valid: false,
            errors: [{
                code: 'empty',
                message: err instanceof Error ? err.message : 'Invalid expression'
            }],
            warnings: [],
            referencedFeatures: [],
            unknownFeatures: []
        }
    }

    const refs = new Set<string>()
    collectAstIdentifiers(ast, refs)
    const referencedFeatures = Array.from(refs)

    const errors: UvrFormulaIssue[] = []
    const unknownFeatures: string[] = []
    if (opts?.knownFeatureIds !== undefined) {
        const known = new Set<string>()
        for (const id of Array.from(opts.knownFeatureIds)) {
            const canonical = canonicalizeUvrId(id)
            if (canonical) {
                known.add(canonical)
            }
        }
        const seenUnknown = new Set<string>()
        for (let i = 0; i < tokens.length; i++) {
            const token = tokens[i]
            if (!token || token.kind !== 'ident') {
                continue
            }
            if (!known.has(token.value)) {
                if (!seenUnknown.has(token.value)) {
                    seenUnknown.add(token.value)
                    unknownFeatures.push(token.value)
                }
                errors.push({
                    code: 'unknown_feature',
                    message: `Unknown feature "${token.value}"`,
                    tokenIndex: i,
                    featureId: token.value
                })
            }
        }
    }

    const warnings: UvrFormulaIssue[] = []
    const mixedTokenIndex = detectUnparenthesizedMixedAndOrToken(tokens)
    if (mixedTokenIndex !== undefined) {
        warnings.push({
            code: 'mixed_and_or',
            message: 'AND is evaluated before OR; add parentheses to make grouping explicit',
            tokenIndex: mixedTokenIndex
        })
    }

    return {
        valid: errors.length === 0,
        errors,
        warnings,
        referencedFeatures,
        unknownFeatures
    }
}

export function validateBooleanExpression(expression: string): {
    valid: boolean
    error?: string
    referencedFeatures: string[]
} {
    const result = validateUvrFormula(expression)
    if (result.valid) {
        return { valid: true, referencedFeatures: result.referencedFeatures }
    }
    return {
        valid: false,
        error: result.errors[0]?.message ?? 'Invalid expression',
        referencedFeatures: []
    }
}

export function evaluateBooleanExpression(expression: string, activeFeatures: Set<string>): boolean {
    const ast = parseUvrBooleanExpression(expression)
    return evaluateAst(ast, id => activeFeatures.has(id))
}

export interface UvrSimpleConstraint {
    type: UvrLocalConstraintType
    sourceId: string
    targetId: string
}

/**
 * Classifies simple global boolean constraints (`a -> b` as REQ, `a -> !b` or
 * `!(a & b)` as EXCL). Complex formulas return `null`.
 */
export function classifyUvrConstraintExpression(expression: string): UvrSimpleConstraint | null {
    const trimmed = expression.trim()
    if (!trimmed) {
        return null
    }
    try {
        const ast = parseUvrBooleanExpression(trimmed)
        if (ast.kind === 'binary' && ast.op === 'implies' && ast.left.kind === 'ident') {
            if (ast.right.kind === 'ident') {
                const sourceId = canonicalizeUvrId(ast.left.id)
                const targetId = canonicalizeUvrId(ast.right.id)
                return sourceId && targetId ? { type: 'REQ', sourceId, targetId } : null
            }
            if (ast.right.kind === 'not' && ast.right.inner.kind === 'ident') {
                const sourceId = canonicalizeUvrId(ast.left.id)
                const targetId = canonicalizeUvrId(ast.right.inner.id)
                return sourceId && targetId ? { type: 'EXCL', sourceId, targetId } : null
            }
        }
        if (
            ast.kind === 'not'
            && ast.inner.kind === 'binary'
            && ast.inner.op === 'and'
            && ast.inner.left.kind === 'ident'
            && ast.inner.right.kind === 'ident'
        ) {
            const sourceId = canonicalizeUvrId(ast.inner.left.id)
            const targetId = canonicalizeUvrId(ast.inner.right.id)
            return sourceId && targetId ? { type: 'EXCL', sourceId, targetId } : null
        }
        return null
    } catch {
        return null
    }
}

// ============================================================================
// Hierarchy Parser (Step 1 of 5-Step Derivation)
// ============================================================================

function getSubmodelTargetName(part: CustomLDrawModelPart, submodelNames: Set<string>): string | undefined {
    if (part.submodel && submodelNames.has(part.submodel)) {
        return part.submodel
    }
    if (!part.name.toLowerCase().endsWith('.dat') && submodelNames.has(part.name)) {
        return part.name
    }
    return part.submodel
}

export function parseUvrModel(input: CustomLDrawModel | string): UvrModel {
    const doc = typeof input === 'string'
        ? ldrawModelToCustomDocument(new Parser().parse(input))
        : normalizeCustomLDrawModel(input)

    const submodelMap = new Map<string, CustomLDrawSubmodel>()
    const submodelNames = new Set<string>()
    for (const submodel of doc.submodels) {
        submodelMap.set(submodel.name, submodel)
        submodelNames.add(submodel.name)
    }

    const configurations: UvrConfiguration[] = []
    const seenConfigIds = new Set<string>()
    const features: Record<string, UvrFeatureNode> = {}
    const globalConstraints: UvrGlobalConstraint[] = []
    const seenConstraintIds = new Set<string>()
    const parts: Record<string, UvrPartModule> = {}

    // Pass 1: Register all submodel definitions by tier
    for (const submodel of doc.submodels) {
        const parsed = parseUvrSubmodelName(submodel.name)
        if (parsed.tier === 'configuration' && !seenConfigIds.has(parsed.id)) {
            seenConfigIds.add(parsed.id)
            configurations.push({
                id: parsed.id,
                name: parsed.name,
                submodelName: parsed.submodelName,
                formulaRaw: parsed.formulaRaw,
                requiredFeatures: parsed.requiredFeatures
            })
        } else if (parsed.tier === 'constraint' && !seenConstraintIds.has(parsed.id)) {
            seenConstraintIds.add(parsed.id)
            const check = validateBooleanExpression(parsed.expression)
            globalConstraints.push({
                id: parsed.id,
                name: parsed.name,
                submodelName: parsed.submodelName,
                expression: parsed.expression,
                referencedFeatures: check.referencedFeatures,
                syntaxError: check.valid ? undefined : check.error
            })
        } else if (parsed.tier === 'feature' && !features[parsed.id]) {
            features[parsed.id] = {
                id: parsed.id,
                label: parsed.label,
                submodelName: parsed.submodelName,
                presence: parsed.presence,
                nature: parsed.nature,
                groupLogic: parsed.groupLogic,
                localConstraints: parsed.localConstraints,
                parentIds: [],
                childFeatureIds: [],
                partModuleRefs: [],
                directLeafCount: 0
            }
        } else if (parsed.tier === 'part' && !parts[parsed.id]) {
            const subPartRefs: string[] = []
            let leafPartCount = 0
            for (const entry of submodel.parts) {
                const target = getSubmodelTargetName(entry, submodelNames)
                if (target) {
                    const targetParsed = parseUvrSubmodelName(target)
                    if (targetParsed.tier === 'part' && !subPartRefs.includes(targetParsed.id)) {
                        subPartRefs.push(targetParsed.id)
                    }
                } else {
                    leafPartCount++
                }
            }
            parts[parsed.id] = {
                id: parsed.id,
                label: parsed.label,
                submodelName: parsed.submodelName,
                leafPartCount,
                subPartRefs,
                usedByFeatures: [],
                instanceCount: 0
            }
        }
    }

    // Pass 2: Extract directed hierarchy edges (FT -> FT, FT -> PT)
    for (const feature of Object.values(features)) {
        const submodel = submodelMap.get(feature.submodelName)
        if (!submodel) {
            continue
        }
        const moduleCountMap = new Map<string, number>()
        for (const entry of submodel.parts) {
            const target = getSubmodelTargetName(entry, submodelNames)
            if (!target) {
                feature.directLeafCount++
                continue
            }
            const targetParsed = parseUvrSubmodelName(target)
            if (targetParsed.tier === 'feature' && features[targetParsed.id]) {
                if (!feature.childFeatureIds.includes(targetParsed.id)) {
                    feature.childFeatureIds.push(targetParsed.id)
                }
                if (!features[targetParsed.id].parentIds.includes(feature.id)) {
                    features[targetParsed.id].parentIds.push(feature.id)
                }
            } else if (targetParsed.tier === 'part' && parts[targetParsed.id]) {
                moduleCountMap.set(targetParsed.id, (moduleCountMap.get(targetParsed.id) || 0) + 1)
                parts[targetParsed.id].instanceCount++
                if (!parts[targetParsed.id].usedByFeatures.includes(feature.id)) {
                    parts[targetParsed.id].usedByFeatures.push(feature.id)
                }
            }
        }
        feature.partModuleRefs = Array.from(moduleCountMap.entries()).map(([moduleId, count]) => ({ moduleId, count }))
    }

    const unassignedRootParts: CustomLDrawModelPart[] = []
    for (const rootPart of doc.parts) {
        const target = getSubmodelTargetName(rootPart, submodelNames)
        if (!target) {
            unassignedRootParts.push(rootPart)
        } else {
            const targetParsed = parseUvrSubmodelName(target)
            if (targetParsed.tier === 'other') {
                // Organizational wrapper submodels like "Configurations" / "Features" / "Parts"
                const wrapper = submodelMap.get(target)
                if (wrapper) {
                    for (const child of wrapper.parts) {
                        const childTarget = getSubmodelTargetName(child, submodelNames)
                        if (childTarget) {
                            const childParsed = parseUvrSubmodelName(childTarget)
                            if (childParsed.tier === 'configuration' && !seenConfigIds.has(childParsed.id)) {
                                seenConfigIds.add(childParsed.id)
                                configurations.push({
                                    id: childParsed.id,
                                    name: childParsed.name,
                                    submodelName: childParsed.submodelName,
                                    formulaRaw: childParsed.formulaRaw,
                                    requiredFeatures: childParsed.requiredFeatures
                                })
                            }
                        }
                    }
                }
            }
        }
    }

    const rootFeatureIds = Object.values(features)
        .filter(f => f.parentIds.length === 0)
        .map(f => f.id)

    const hasUvrTiers =
        configurations.length > 0 ||
        Object.keys(features).length > 0 ||
        globalConstraints.length > 0 ||
        Object.keys(parts).length > 0

    const hasXorVariants = Object.values(features).some(f => f.groupLogic === 'xor' && f.childFeatureIds.length > 1)
    const isDerived100Suffix = Boolean(doc.rootName && /_100\.(ldr|mpd)$/i.test(doc.rootName))

    const is150Percent =
        configurations.length > 0 ||
        hasXorVariants ||
        (!isDerived100Suffix &&
            Object.values(features).some(f => f.childFeatureIds.length > 1 || f.presence === 'optional'))

    return {
        isUvrModel: hasUvrTiers,
        is150Percent,
        document: doc,
        configurations,
        features,
        rootFeatureIds,
        globalConstraints,
        parts,
        unassignedRootParts
    }
}

// ============================================================================
// 5-Step Subtractive Derivation & Constraint Verification Engine
// ============================================================================

export function findUvrConfiguration(model: UvrModel, idOrName: string): UvrConfiguration | undefined {
    const canonical = canonicalizeUvrId(idOrName)
    return model.configurations.find(
        c => c.id === canonical || c.submodelName === idOrName || c.name === idOrName
    )
}

export function validateUvrSelection(
    model: UvrModel,
    target: string | string[]
): UvrValidationResult {
    const violations: UvrConstraintViolation[] = []
    let seedFeatureIds: string[] = []

    if (typeof target === 'string') {
        const config = findUvrConfiguration(model, target)
        if (!config) {
            return {
                valid: false,
                activeFeatureIds: [],
                activePartIds: [],
                violations: [{
                    kind: 'unknown_feature',
                    message: `Configuration "${target}" not found`,
                    targetFeatureIds: [],
                    conflictingFeatureIds: []
                }],
                bom: []
            }
        }
        seedFeatureIds = config.requiredFeatures
    } else {
        seedFeatureIds = target.map(item => canonicalizeUvrId(item)).filter(Boolean)
    }

    const activeFeatures = new Set<string>()

    // Validate requested concrete/seed features exist
    for (const featureId of seedFeatureIds) {
        if (!model.features[featureId]) {
            violations.push({
                kind: 'unknown_feature',
                message: `Referenced feature "${featureId}" does not exist in Tier 2`,
                targetFeatureIds: [featureId],
                conflictingFeatureIds: []
            })
        } else {
            activeFeatures.add(featureId)
        }
    }

    // Step 3a: Mandatory downward propagation from roots + active parents (cycle-safe)
    const reportedCycles = new Set<string>()
    const detectFeatureCycle = (featureId: string, visitedAll: Set<string>, activeStack: Set<string>) => {
        if (visitedAll.has(featureId)) {
            return
        }
        visitedAll.add(featureId)
        activeStack.add(featureId)
        const node = model.features[featureId]
        if (node) {
            for (const childId of node.childFeatureIds) {
                if (activeStack.has(childId)) {
                    const edgeKey = `${featureId}->${childId}`
                    if (!reportedCycles.has(edgeKey)) {
                        reportedCycles.add(edgeKey)
                        violations.push({
                            kind: 'cycle_detected',
                            message: `Feature hierarchy cycle detected between ${featureId} and ${childId}`,
                            sourceFeatureId: featureId,
                            targetFeatureIds: [childId],
                            conflictingFeatureIds: [featureId, childId]
                        })
                    }
                } else if (model.features[childId]) {
                    detectFeatureCycle(childId, visitedAll, activeStack)
                }
            }
        }
        activeStack.delete(featureId)
    }

    const cycleVisited = new Set<string>()
    for (const rootId of model.rootFeatureIds) {
        detectFeatureCycle(rootId, cycleVisited, new Set<string>())
    }
    for (const featureId of Object.keys(model.features)) {
        if (!cycleVisited.has(featureId)) {
            detectFeatureCycle(featureId, cycleVisited, new Set<string>())
        }
    }

    const mandatoryVisited = new Set<string>()
    const activateMandatoryFrom = (featureId: string) => {
        if (mandatoryVisited.has(featureId)) {
            return
        }
        const node = model.features[featureId]
        if (!node) {
            return
        }
        mandatoryVisited.add(featureId)
        activeFeatures.add(featureId)
        for (const childId of node.childFeatureIds) {
            const child = model.features[childId]
            if (child && child.presence === 'mandatory') {
                activateMandatoryFrom(childId)
            }
        }
    }

    for (const rootId of model.rootFeatureIds) {
        const root = model.features[rootId]
        if (root && root.presence === 'mandatory') {
            activateMandatoryFrom(rootId)
        }
    }

    // Step 3b: Upward propagation from explicitly selected features to abstract parents
    const activateParents = (featureId: string, visited: Set<string>) => {
        if (visited.has(featureId)) {
            return
        }
        visited.add(featureId)
        const node = model.features[featureId]
        if (!node) {
            return
        }
        for (const parentId of node.parentIds) {
            if (model.features[parentId]) {
                activeFeatures.add(parentId)
                activateParents(parentId, visited)
            }
        }
    }

    for (const featureId of Array.from(activeFeatures)) {
        activateParents(featureId, new Set<string>())
    }

    // Ensure mandatory children of any newly activated parents are also active
    for (const featureId of Array.from(activeFeatures)) {
        const node = model.features[featureId]
        if (node) {
            for (const childId of node.childFeatureIds) {
                const child = model.features[childId]
                if (child && child.presence === 'mandatory' && !activeFeatures.has(childId)) {
                    activateMandatoryFrom(childId)
                }
            }
        }
    }

    // Step 3c: Verify group rules (_xor = [1..1], _or = [1..n]) on active abstract nodes
    for (const featureId of Array.from(activeFeatures)) {
        const node = model.features[featureId]
        if (!node || node.nature !== 'abstract') {
            continue
        }
        const activeChildren = node.childFeatureIds.filter(childId => activeFeatures.has(childId))
        if (node.groupLogic === 'xor' && activeChildren.length !== 1) {
            violations.push({
                kind: 'group_xor',
                message: activeChildren.length === 0
                    ? `${node.label} requires exactly 1 selection (none selected)`
                    : `${node.label} allows only 1 selection (${activeChildren.join(', ')} selected)`,
                sourceFeatureId: node.id,
                targetFeatureIds: node.childFeatureIds,
                conflictingFeatureIds: activeChildren
            })
        } else if (node.groupLogic === 'or' && activeChildren.length < 1) {
            violations.push({
                kind: 'group_or',
                message: `${node.label} requires at least 1 selection`,
                sourceFeatureId: node.id,
                targetFeatureIds: node.childFeatureIds,
                conflictingFeatureIds: []
            })
        }
    }

    // Step 4: Validate local REQ / EXCL suffixes and global ft_cst_* constraints
    for (const featureId of Array.from(activeFeatures)) {
        const node = model.features[featureId]
        if (!node) {
            continue
        }
        for (const constraint of node.localConstraints) {
            for (const targetId of constraint.targets) {
                const targetNode = model.features[targetId]
                const targetLabel = targetNode ? targetNode.label : targetId
                if (constraint.type === 'REQ' && !activeFeatures.has(targetId)) {
                    violations.push({
                        kind: 'local_req',
                        message: `${node.label} requires ${targetLabel} (REQ: ${targetId})`,
                        sourceFeatureId: node.id,
                        targetFeatureIds: [targetId],
                        conflictingFeatureIds: [node.id]
                    })
                } else if (constraint.type === 'EXCL' && activeFeatures.has(targetId)) {
                    violations.push({
                        kind: 'local_excl',
                        message: `${node.label} excludes ${targetLabel} (EXCL: ${targetId})`,
                        sourceFeatureId: node.id,
                        targetFeatureIds: [targetId],
                        conflictingFeatureIds: [node.id, targetId]
                    })
                }
            }
        }
    }

    for (const cst of model.globalConstraints) {
        if (cst.syntaxError) {
            violations.push({
                kind: 'syntax_error',
                message: `Constraint ${cst.name} has syntax error: ${cst.syntaxError}`,
                sourceFeatureId: cst.id,
                targetFeatureIds: cst.referencedFeatures,
                conflictingFeatureIds: []
            })
            continue
        }
        if (!evaluateBooleanExpression(cst.expression, activeFeatures)) {
            const conflictingActive = cst.referencedFeatures.filter(id => activeFeatures.has(id))
            violations.push({
                kind: 'global_cst',
                message: `Global constraint "${cst.name}" violated: ${cst.expression}`,
                sourceFeatureId: cst.id,
                targetFeatureIds: cst.referencedFeatures,
                conflictingFeatureIds: conflictingActive
            })
        }
    }

    // Collect active Tier-3 PT modules & BOM
    const moduleInstances = new Map<string, number>()
    const collectPartRefsTransitively = (moduleId: string, multiplier: number, stack: Set<string>) => {
        if (stack.has(moduleId)) {
            return
        }
        const mod = model.parts[moduleId]
        if (!mod) {
            return
        }
        moduleInstances.set(moduleId, (moduleInstances.get(moduleId) || 0) + multiplier)
        stack.add(moduleId)
        for (const subPartId of mod.subPartRefs) {
            collectPartRefsTransitively(subPartId, multiplier, stack)
        }
        stack.delete(moduleId)
    }

    for (const featureId of Array.from(activeFeatures)) {
        const node = model.features[featureId]
        if (!node) {
            continue
        }
        for (const ref of node.partModuleRefs) {
            collectPartRefsTransitively(ref.moduleId, ref.count, new Set<string>())
        }
    }

    const activePartIds = Array.from(moduleInstances.keys())
    const bom: UvrBomEntry[] = activePartIds.map(moduleId => {
        const mod = model.parts[moduleId]
        const instances = moduleInstances.get(moduleId) || 0
        return {
            moduleId,
            label: mod.label,
            submodelName: mod.submodelName,
            instances,
            leafPartsPerInstance: mod.leafPartCount,
            totalLeafParts: instances * mod.leafPartCount
        }
    })

    return {
        valid: violations.length === 0,
        activeFeatureIds: Array.from(activeFeatures),
        activePartIds,
        violations,
        bom
    }
}

export function deriveUvrVariant(
    model: UvrModel,
    target: string | string[],
    options?: { allowInvalid?: boolean }
): UvrDerivationResult {
    const validation = validateUvrSelection(model, target)
    const activeFeatureSet = new Set(validation.activeFeatureIds)
    const activePartSet = new Set(validation.activePartIds)

    if (!validation.valid && !options?.allowInvalid) {
        const emptyDoc: CustomLDrawDocument = {
            version: 2,
            rootName: model.document.rootName || 'derived.ldr',
            parts: [],
            submodels: []
        }
        return {
            validation,
            derivedDocument: emptyDoc,
            ldrawText: '',
            activeSubmodelNames: []
        }
    }

    const submodelMap = new Map(model.document.submodels.map(sub => [sub.name, sub]))
    const submodelNames = new Set(model.document.submodels.map(sub => sub.name))

    const isSubmodelActive = (subName: string, stack: Set<string> = new Set()): boolean => {
        if (stack.has(subName)) {
            return false
        }
        const parsed = parseUvrSubmodelName(subName)
        if (parsed.tier === 'configuration' || parsed.tier === 'constraint') {
            return false
        }
        if (parsed.tier === 'feature') {
            return activeFeatureSet.has(parsed.id)
        }
        if (parsed.tier === 'part') {
            return activePartSet.has(parsed.id)
        }
        // Organizational container submodels remain active only if they contain active descendants/leaves
        const container = submodelMap.get(subName)
        if (!container || container.parts.length === 0) {
            return false
        }
        stack.add(subName)
        const hasActiveChild = container.parts.some(entry => {
            const childSub = getSubmodelTargetName(entry, submodelNames)
            return childSub ? isSubmodelActive(childSub, stack) : true
        })
        stack.delete(subName)
        return hasActiveChild
    }

    const filterParts = (parts: CustomLDrawModelPart[]): CustomLDrawModelPart[] => {
        return parts
            .filter(entry => {
                const subName = getSubmodelTargetName(entry, submodelNames)
                if (!subName) {
                    return true
                }
                return isSubmodelActive(subName)
            })
            .map(entry => ({ ...entry, orientation: [...entry.orientation], position: { ...entry.position } }))
    }

    const derivedParts = filterParts(model.document.parts)
    const derivedSubmodels: CustomLDrawSubmodel[] = []
    const activeSubmodelNames: string[] = []

    for (const sub of model.document.submodels) {
        if (!isSubmodelActive(sub.name)) {
            continue
        }
        activeSubmodelNames.push(sub.name)
        derivedSubmodels.push({
            name: sub.name,
            ...(sub.comments ? { comments: [...sub.comments] } : {}),
            parts: filterParts(sub.parts)
        })
    }

    const targetName = typeof target === 'string'
        ? findUvrConfiguration(model, target)?.name || target
        : 'custom'

    const derivedDocument: CustomLDrawDocument = {
        version: 2,
        rootName: `${targetName}_100.ldr`,
        parts: derivedParts,
        submodels: derivedSubmodels
    }

    return {
        validation,
        derivedDocument,
        ldrawText: customDocumentToLDrawText(derivedDocument),
        activeSubmodelNames
    }
}

// ============================================================================
// Immutable Authoring Helpers & UVL Export
// ============================================================================

function cloneDocument(doc: CustomLDrawDocument): CustomLDrawDocument {
    return {
        version: 2,
        rootName: doc.rootName,
        parts: doc.parts.map(p => ({ ...p, position: { ...p.position }, orientation: [...p.orientation] })),
        submodels: doc.submodels.map(sub => ({
            name: sub.name,
            ...(sub.comments ? { comments: [...sub.comments] } : {}),
            parts: sub.parts.map(p => ({ ...p, position: { ...p.position }, orientation: [...p.orientation] }))
        }))
    }
}

const IDENTITY_ORIENTATION = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

export function upsertUvrConfiguration(
    input: CustomLDrawModel,
    variantName: string,
    requiredFeatures: string[],
    createId: () => string = () => `uvr-${Math.random().toString(36).slice(2, 10)}`
): CustomLDrawDocument {
    const doc = cloneDocument(normalizeCustomLDrawModel(input))
    const newSubName = formatUvrConfigName(variantName, requiredFeatures, true)
    const canonicalTargetId = `ct_${variantName.trim().replace(/^ct_/i, '').replace(/\s+/g, '_')}`

    // Remove existing config with same canonical ID
    const removedSubNames = new Set<string>()
    doc.submodels = doc.submodels.filter(sub => {
        const parsed = parseUvrSubmodelName(sub.name)
        if (parsed.tier === 'configuration' && parsed.id === canonicalTargetId) {
            removedSubNames.add(sub.name)
            return false
        }
        return true
    })
    doc.parts = doc.parts.filter(p => !removedSubNames.has(p.submodel || p.name))

    doc.submodels.push({ name: newSubName, parts: [] })
    doc.parts.unshift({
        id: createId(),
        name: newSubName,
        submodel: newSubName,
        color: '16',
        position: { x: 0, y: 0, z: 0 },
        orientation: [...IDENTITY_ORIENTATION]
    })
    return doc
}

export function removeUvrConfiguration(input: CustomLDrawModel, configIdOrSubmodel: string): CustomLDrawDocument {
    const doc = cloneDocument(normalizeCustomLDrawModel(input))
    const canonical = canonicalizeUvrId(configIdOrSubmodel)
    const removed = new Set<string>()
    doc.submodels = doc.submodels.filter(sub => {
        const parsed = parseUvrSubmodelName(sub.name)
        if (parsed.tier === 'configuration' && (parsed.id === canonical || sub.name === configIdOrSubmodel)) {
            removed.add(sub.name)
            return false
        }
        return true
    })
    doc.parts = doc.parts.filter(p => !removed.has(p.submodel || p.name))
    return doc
}

export function addUvrFeatureNode(
    input: CustomLDrawModel,
    options: {
        desc: string
        presence: UvrFeaturePresence
        nature: UvrFeatureNature
        groupLogic?: UvrGroupLogic
        parentFeatureId?: string
        localConstraints?: UvrLocalConstraint[]
    },
    createId: () => string = () => `uvr-${Math.random().toString(36).slice(2, 10)}`
): CustomLDrawDocument {
    const doc = cloneDocument(normalizeCustomLDrawModel(input))
    const subName = formatUvrFeatureName({
        desc: options.desc,
        presence: options.presence,
        nature: options.nature,
        groupLogic: options.groupLogic,
        localConstraints: options.localConstraints,
        withExtension: true
    })

    if (!doc.submodels.some(s => s.name === subName)) {
        doc.submodels.push({ name: subName, parts: [] })
    }

    const refEntry: CustomLDrawModelPart = {
        id: createId(),
        name: subName,
        submodel: subName,
        color: '16',
        position: { x: 0, y: 0, z: 0 },
        orientation: [...IDENTITY_ORIENTATION]
    }

    if (options.parentFeatureId) {
        const canonicalParent = canonicalizeUvrId(options.parentFeatureId)
        const parentSub = doc.submodels.find(s => canonicalizeUvrId(s.name) === canonicalParent)
        if (parentSub) {
            parentSub.parts.push(refEntry)
            return doc
        }
    }

    doc.parts.push(refEntry)
    return doc
}

export function updateUvrFeatureConstraints(
    input: CustomLDrawModel,
    featureId: string,
    localConstraints: UvrLocalConstraint[]
): CustomLDrawDocument {
    const doc = cloneDocument(normalizeCustomLDrawModel(input))
    const canonical = canonicalizeUvrId(featureId)
    const targetSub = doc.submodels.find(s => canonicalizeUvrId(s.name) === canonical)
    if (!targetSub) {
        return doc
    }
    const oldName = targetSub.name
    const parsed = parseUvrSubmodelName(oldName)
    if (parsed.tier !== 'feature') {
        return doc
    }

    let newName = parsed.id
    for (const cst of localConstraints) {
        const cleanTargets = cst.targets.map(t => canonicalizeUvrId(t)).filter(Boolean)
        if (cleanTargets.length > 0) {
            newName += ` (${cst.type}: ${cleanTargets.join(', ')})`
        }
    }
    if (oldName.toLowerCase().endsWith('.ldr')) {
        newName += '.ldr'
    }

    targetSub.name = newName
    const renameRefs = (parts: CustomLDrawModelPart[]) => {
        for (const part of parts) {
            if (part.submodel === oldName) {
                part.submodel = newName
            }
            if (part.name === oldName) {
                part.name = newName
            }
        }
    }
    renameRefs(doc.parts)
    for (const sub of doc.submodels) {
        renameRefs(sub.parts)
    }
    return doc
}

/**
 * Merges a canonicalized target feature into a feature's local constraints without duplicates.
 */
export function addUvrLocalConstraintTarget(
    constraints: UvrLocalConstraint[],
    type: UvrLocalConstraintType,
    targetId: string
): UvrLocalConstraint[] {
    const cleanTarget = canonicalizeUvrId(targetId)
    const merged = new Map<UvrLocalConstraintType, string[]>()
    for (const cst of constraints) {
        const list = merged.get(cst.type) ?? []
        for (const raw of cst.targets) {
            const clean = canonicalizeUvrId(raw)
            if (clean && !list.includes(clean)) {
                list.push(clean)
            }
        }
        if (list.length > 0) {
            merged.set(cst.type, list)
        }
    }
    if (cleanTarget) {
        const list = merged.get(type) ?? []
        if (!list.includes(cleanTarget)) {
            list.push(cleanTarget)
        }
        merged.set(type, list)
    }
    const result: UvrLocalConstraint[] = []
    merged.forEach((targets, entryType) => {
        if (targets.length > 0) {
            result.push({ type: entryType, targets })
        }
    })
    return result
}

/**
 * Removes a canonicalized target feature from a specific local constraint type and prunes empty entries.
 */
export function removeUvrLocalConstraintTarget(
    constraints: UvrLocalConstraint[],
    type: UvrLocalConstraintType,
    targetId: string
): UvrLocalConstraint[] {
    const cleanTarget = canonicalizeUvrId(targetId)
    return constraints
        .map(cst => ({
            type: cst.type,
            targets: cst.targets
                .map(t => canonicalizeUvrId(t))
                .filter((t, idx, arr) => Boolean(t) && arr.indexOf(t) === idx && !(cst.type === type && t === cleanTarget))
        }))
        .filter(cst => cst.targets.length > 0)
}

export function findUvrGlobalConstraintByName(
    model: Pick<UvrModel, 'globalConstraints'> | CustomLDrawModel,
    name: string
): UvrGlobalConstraint | undefined {
    const cleanName = name.trim().replace(/^ft_cst_/i, '').replace(/\s+/g, '_')
    if (!cleanName) {
        return undefined
    }
    const targetIdLower = `ft_cst_${cleanName}`.toLowerCase()
    const cleanNameLower = cleanName.toLowerCase()
    const constraints = 'globalConstraints' in model
        ? model.globalConstraints
        : parseUvrModel(model).globalConstraints
    return constraints.find(
        cst => cst.id.toLowerCase() === targetIdLower || cst.name.toLowerCase() === cleanNameLower
    )
}

export function upsertUvrGlobalConstraint(
    input: CustomLDrawModel,
    name: string,
    expression: string,
    createId: () => string = () => `uvr-${Math.random().toString(36).slice(2, 10)}`
): CustomLDrawDocument {
    const doc = cloneDocument(normalizeCustomLDrawModel(input))
    const subName = formatUvrGlobalConstraintName(name, expression, true)
    const canonicalId = `ft_cst_${name.trim().replace(/^ft_cst_/i, '').replace(/\s+/g, '_')}`

    const removed = new Set<string>()
    doc.submodels = doc.submodels.filter(sub => {
        const parsed = parseUvrSubmodelName(sub.name)
        if (parsed.tier === 'constraint' && parsed.id === canonicalId) {
            removed.add(sub.name)
            return false
        }
        return true
    })
    doc.parts = doc.parts.filter(p => !removed.has(p.submodel || p.name))

    doc.submodels.push({ name: subName, parts: [] })
    doc.parts.push({
        id: createId(),
        name: subName,
        submodel: subName,
        color: '16',
        position: { x: 0, y: 0, z: 0 },
        orientation: [...IDENTITY_ORIENTATION]
    })
    return doc
}

export function updateUvrGlobalConstraint(
    input: CustomLDrawModel,
    constraintId: string,
    next: { name: string; expression: string }
): CustomLDrawDocument {
    const ast = parseUvrBooleanExpression(next.expression)
    const canonicalExpr = formatUvrBooleanExpression(ast)
    const doc = cloneDocument(normalizeCustomLDrawModel(input))

    const canonicalInput = canonicalizeUvrId(constraintId)
    const normalizedInputNoPrefix = constraintId.trim().replace(/^ft_cst_/i, '').replace(/\s+/g, '_')
    const targetSub = doc.submodels.find(sub => {
        const parsed = parseUvrSubmodelName(sub.name)
        if (parsed.tier !== 'constraint') {
            return false
        }
        return sub.name === constraintId
            || parsed.id === constraintId
            || parsed.id === canonicalInput
            || (normalizedInputNoPrefix.length > 0 && parsed.name === normalizedInputNoPrefix)
    })
    if (!targetSub) {
        return doc
    }

    const cleanName = next.name.trim().replace(/^ft_cst_/i, '').replace(/\s+/g, '_') || 'rule'
    const nextIdLower = `ft_cst_${cleanName}`.toLowerCase()
    const collision = doc.submodels.some(sub => {
        if (sub === targetSub) {
            return false
        }
        const parsed = parseUvrSubmodelName(sub.name)
        return parsed.tier === 'constraint' && parsed.id.toLowerCase() === nextIdLower
    })
    if (collision) {
        throw new UvrFormulaError('duplicate_name', `A rule named "${cleanName}" already exists`)
    }

    const ext = getSubmodelExtension(targetSub.name)
    const baseName = formatUvrGlobalConstraintName(cleanName, canonicalExpr, false)
    const newSubName = ext ? `${baseName}${ext}` : baseName
    return applySubmodelRenameAndPropagate(doc, targetSub, newSubName)
}

export function removeUvrGlobalConstraint(input: CustomLDrawModel, constraintId: string): CustomLDrawDocument {
    const doc = cloneDocument(normalizeCustomLDrawModel(input))
    const canonical = canonicalizeUvrId(constraintId)
    const removed = new Set<string>()
    doc.submodels = doc.submodels.filter(sub => {
        const parsed = parseUvrSubmodelName(sub.name)
        if (parsed.tier === 'constraint' && (parsed.id === canonical || sub.name === constraintId)) {
            removed.add(sub.name)
            return false
        }
        return true
    })
    doc.parts = doc.parts.filter(p => !removed.has(p.submodel || p.name))
    return doc
}

export function createUvrPartModule(
    input: CustomLDrawModel,
    moduleName: string,
    moduleParts: CustomLDrawModelPart[] = [],
    attachAtRoot = true,
    createId: () => string = () => `uvr-${Math.random().toString(36).slice(2, 10)}`
): CustomLDrawDocument {
    const doc = cloneDocument(normalizeCustomLDrawModel(input))
    const cleanDesc = moduleName.trim().replace(/^pt_/i, '').replace(/\.(ldr|mpd)$/i, '').replace(/[^a-zA-Z0-9_-]+/g, '_') || 'module'
    const subName = `pt_${cleanDesc}.ldr`

    const existing = doc.submodels.find(s => s.name === subName)
    if (existing) {
        existing.parts.push(...moduleParts.map(p => ({ ...p, position: { ...p.position }, orientation: [...p.orientation] })))
    } else {
        doc.submodels.push({
            name: subName,
            parts: moduleParts.map(p => ({ ...p, position: { ...p.position }, orientation: [...p.orientation] }))
        })
    }

    if (attachAtRoot && !doc.parts.some(p => (p.submodel || p.name) === subName)) {
        doc.parts.push({
            id: createId(),
            name: subName,
            submodel: subName,
            color: '16',
            position: { x: 0, y: 0, z: 0 },
            orientation: [...IDENTITY_ORIENTATION]
        })
    }
    return doc
}

export function assignPartModuleToFeature(
    input: CustomLDrawModel,
    featureId: string,
    partModuleIdOrName: string,
    position: { x: number; y: number; z: number } = { x: 0, y: 0, z: 0 },
    createId: () => string = () => `uvr-${Math.random().toString(36).slice(2, 10)}`
): CustomLDrawDocument {
    const doc = cloneDocument(normalizeCustomLDrawModel(input))
    const canonicalFeature = canonicalizeUvrId(featureId)
    const canonicalPart = canonicalizeUvrId(partModuleIdOrName)

    const featureSub = doc.submodels.find(s => canonicalizeUvrId(s.name) === canonicalFeature)
    const partSub = doc.submodels.find(s => canonicalizeUvrId(s.name) === canonicalPart)
    if (!featureSub || !partSub) {
        return doc
    }

    // Remove loose root proxy reference if this pt_* was previously unattached at root
    doc.parts = doc.parts.filter(p => (p.submodel || p.name) !== partSub.name)

    featureSub.parts.push({
        id: createId(),
        name: partSub.name,
        submodel: partSub.name,
        color: '16',
        position: { ...position },
        orientation: [...IDENTITY_ORIENTATION]
    })
    return doc
}

function getSubmodelExtension(name: string): string {
    const match = /\.(ldr|mpd)$/i.exec(name.trim())
    return match ? match[0] : ''
}

function renameSubmodelReferences(doc: CustomLDrawDocument, oldName: string, newName: string): void {
    if (oldName === newName) {
        return
    }
    const updateParts = (parts: CustomLDrawModelPart[]) => {
        for (const part of parts) {
            if (part.submodel === oldName) {
                part.submodel = newName
            }
            if (part.name === oldName) {
                part.name = newName
            }
        }
    }
    updateParts(doc.parts)
    for (const sub of doc.submodels) {
        updateParts(sub.parts)
    }
}

function formatFeatureSubmodelFromParts(
    baseId: string,
    localConstraints: UvrLocalConstraint[],
    ext: string
): string {
    let name = baseId
    for (const cst of localConstraints) {
        const cleanTargets = Array.from(new Set(cst.targets.map(t => canonicalizeUvrId(t)).filter(Boolean)))
        if (cleanTargets.length > 0) {
            name += ` (${cst.type}: ${cleanTargets.join(', ')})`
        }
    }
    return ext ? `${name}${ext}` : name
}

function replaceExpressionTokenSafe(expression: string, oldId: string, newId: string): string {
    return expression.replace(/[A-Za-z0-9_.-]+/g, token => (canonicalizeUvrId(token) === oldId ? newId : token))
}

function findSubmodelByNameOrId(doc: CustomLDrawDocument, idOrName: string): CustomLDrawSubmodel | undefined {
    const exact = doc.submodels.find(s => s.name === idOrName)
    if (exact) {
        return exact
    }
    const canonical = canonicalizeUvrId(idOrName)
    if (!canonical) {
        return undefined
    }
    return doc.submodels.find(s => canonicalizeUvrId(s.name) === canonical)
}

function resolveUniqueSubmodelName(
    doc: CustomLDrawDocument,
    excludeSub: CustomLDrawSubmodel | undefined,
    buildName: (suffix: string) => string
): string {
    const others = doc.submodels.filter(s => s !== excludeSub)
    const rootLower = doc.rootName?.trim().toLowerCase()
    for (let index = 1; index <= others.length + 2; index++) {
        const suffix = index === 1 ? '' : `_${index}`
        const candidate = buildName(suffix)
        const candidateId = canonicalizeUvrId(candidate)
        const collides = (rootLower !== undefined && candidate.toLowerCase() === rootLower) || others.some(
            s => s.name === candidate || (candidateId.length > 0 && canonicalizeUvrId(s.name) === candidateId)
        )
        if (!collides) {
            return candidate
        }
    }
    return buildName(`_${others.length + 3}`)
}

function applySubmodelRenameAndPropagate(
    doc: CustomLDrawDocument,
    targetSub: CustomLDrawSubmodel,
    newSubName: string
): CustomLDrawDocument {
    const oldSubName = targetSub.name
    if (oldSubName === newSubName) {
        return doc
    }
    const oldParsed = parseUvrSubmodelName(oldSubName)
    const newParsed = parseUvrSubmodelName(newSubName)

    targetSub.name = newSubName
    renameSubmodelReferences(doc, oldSubName, newSubName)

    const oldId = oldParsed.id
    const newId = newParsed.id
    if (oldId !== newId && oldParsed.tier === 'feature' && /^ft_/i.test(oldId) && !/^ft_cst_/i.test(oldId)) {
        for (const sub of doc.submodels) {
            if (sub === targetSub) {
                continue
            }
            const subParsed = parseUvrSubmodelName(sub.name)
            const ext = getSubmodelExtension(sub.name)
            if (subParsed.tier === 'configuration') {
                if (subParsed.requiredFeatures.includes(oldId)) {
                    const nextReq = subParsed.requiredFeatures.map(req => (req === oldId ? newId : req))
                    const formattedBase = formatUvrConfigName(subParsed.name, nextReq, false)
                    const updatedName = ext ? `${formattedBase}${ext}` : formattedBase
                    const prevName = sub.name
                    sub.name = updatedName
                    renameSubmodelReferences(doc, prevName, updatedName)
                }
            } else if (subParsed.tier === 'feature') {
                let changed = false
                const nextConstraints = subParsed.localConstraints.map(cst => {
                    if (!cst.targets.includes(oldId)) {
                        return cst
                    }
                    changed = true
                    return {
                        type: cst.type,
                        targets: Array.from(new Set(cst.targets.map(t => (t === oldId ? newId : t))))
                    }
                })
                if (changed) {
                    const updatedName = formatFeatureSubmodelFromParts(subParsed.id, nextConstraints, ext)
                    const prevName = sub.name
                    sub.name = updatedName
                    renameSubmodelReferences(doc, prevName, updatedName)
                }
            } else if (subParsed.tier === 'constraint') {
                const nextExpr = replaceExpressionTokenSafe(subParsed.expression, oldId, newId)
                if (nextExpr !== subParsed.expression) {
                    const formattedBase = formatUvrGlobalConstraintName(subParsed.name, nextExpr, false)
                    const updatedName = ext ? `${formattedBase}${ext}` : formattedBase
                    const prevName = sub.name
                    sub.name = updatedName
                    renameSubmodelReferences(doc, prevName, updatedName)
                }
            }
        }
    }
    return doc
}

function computeFirstSubmodelWorldMatrices(doc: CustomLDrawDocument): Map<string, Matrix4> {
    const submodelMap = new Map<string, CustomLDrawSubmodel>()
    const submodelNames = new Set<string>()
    for (const sub of doc.submodels) {
        submodelMap.set(sub.name, sub)
        submodelNames.add(sub.name)
    }

    const firstWorldMatrix = new Map<string, Matrix4>()
    const visit = (parts: CustomLDrawModelPart[], parentMatrix: Matrix4, stack: Set<string>) => {
        for (const part of parts) {
            const localMatrix = createLDrawMatrix4(part)
            const worldMatrix = new Matrix4().multiplyMatrices(parentMatrix, localMatrix)
            const targetName = getSubmodelTargetName(part, submodelNames)
            if (targetName && submodelMap.has(targetName)) {
                if (!firstWorldMatrix.has(targetName)) {
                    firstWorldMatrix.set(targetName, worldMatrix.clone())
                }
                if (!stack.has(targetName)) {
                    stack.add(targetName)
                    const sub = submodelMap.get(targetName)
                    if (sub) {
                        visit(sub.parts, worldMatrix, stack)
                    }
                    stack.delete(targetName)
                }
            }
        }
    }

    visit(doc.parts, new Matrix4(), new Set<string>())
    return firstWorldMatrix
}

function composeTransformedPart(
    part: CustomLDrawModelPart,
    sourceMatrix: Matrix4,
    invTargetMatrix: Matrix4
): CustomLDrawModelPart {
    const localMatrix = createLDrawMatrix4(part)
    const worldMatrix = new Matrix4().multiplyMatrices(sourceMatrix, localMatrix)
    const newLocalMatrix = new Matrix4().multiplyMatrices(invTargetMatrix, worldMatrix)
    const e = newLocalMatrix.elements
    return {
        ...part,
        position: { x: e[12], y: e[13], z: e[14] },
        orientation: matrix4ToLDrawOrientation(newLocalMatrix)
    }
}

function invertMatrixGuarded(matrix: Matrix4): Matrix4 {
    const det = matrix.determinant()
    if (Math.abs(det) < 1e-10) {
        return new Matrix4()
    }
    return matrix.clone().invert()
}

export function renameUvrSubmodel(
    input: CustomLDrawModel,
    oldSubmodelName: string,
    newLabel: string
): CustomLDrawDocument {
    const doc = cloneDocument(normalizeCustomLDrawModel(input))
    const targetSub = findSubmodelByNameOrId(doc, oldSubmodelName)
    const trimmedLabel = newLabel.trim()
    if (!targetSub || !trimmedLabel) {
        return doc
    }

    const parsed = parseUvrSubmodelName(targetSub.name)
    const ext = getSubmodelExtension(targetSub.name)
    const strippedLabel = stripModelExtension(trimmedLabel)
    if (!strippedLabel) {
        return doc
    }

    const newSubName = resolveUniqueSubmodelName(doc, targetSub, suffix => {
        if (parsed.tier === 'feature') {
            const rawDesc = strippedLabel.replace(/^ft_(?:[mo]?[ac](?:_(?:xor|or))?_)?/i, '') || strippedLabel
            const cleanDesc = rawDesc.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'feature'
            const baseName = formatUvrFeatureName({
                desc: `${cleanDesc}${suffix}`,
                presence: parsed.presence,
                nature: parsed.nature,
                groupLogic: parsed.groupLogic,
                localConstraints: parsed.localConstraints,
                withExtension: false
            })
            return ext ? `${baseName}${ext}` : baseName
        }
        if (parsed.tier === 'part') {
            const cleanPart = strippedLabel
                .replace(/^pt_/i, '')
                .replace(/[^a-zA-Z0-9_-]+/g, '_')
                .replace(/^_+|_+$/g, '') || 'module'
            const baseName = `pt_${cleanPart}${suffix}`
            return ext ? `${baseName}${ext}` : baseName
        }
        if (parsed.tier === 'configuration') {
            const cleanCfg = strippedLabel
                .replace(/^ct_/i, '')
                .replace(/\s+/g, '_')
                .replace(/^_+|_+$/g, '') || 'variant'
            const baseName = formatUvrConfigName(`${cleanCfg}${suffix}`, parsed.requiredFeatures, false)
            return ext ? `${baseName}${ext}` : baseName
        }
        if (parsed.tier === 'constraint') {
            const cleanCst = strippedLabel
                .replace(/^ft_cst_/i, '')
                .replace(/\s+/g, '_')
                .replace(/^_+|_+$/g, '') || 'rule'
            const baseName = formatUvrGlobalConstraintName(`${cleanCst}${suffix}`, parsed.expression, false)
            return ext ? `${baseName}${ext}` : baseName
        }
        const cleanOther = strippedLabel
            .replace(/[^a-zA-Z0-9_-]+/g, '_')
            .replace(/^_+|_+$/g, '') || 'submodel'
        const baseName = `${cleanOther}${suffix}`
        return ext ? `${baseName}${ext}` : baseName
    })

    return applySubmodelRenameAndPropagate(doc, targetSub, newSubName)
}

export function updateUvrFeatureMetadata(
    input: CustomLDrawModel,
    featureIdOrSubmodel: string,
    updates: {
        desc?: string
        label?: string
        presence?: UvrFeaturePresence
        nature?: UvrFeatureNature
        groupLogic?: UvrGroupLogic
        localConstraints?: UvrLocalConstraint[]
    }
): CustomLDrawDocument {
    const doc = cloneDocument(normalizeCustomLDrawModel(input))
    const targetSub = findSubmodelByNameOrId(doc, featureIdOrSubmodel)
    if (!targetSub) {
        return doc
    }
    const parsed = parseUvrSubmodelName(targetSub.name)
    if (parsed.tier !== 'feature') {
        return doc
    }

    const fullMatch = /^ft_[mo][ac](?:_(?:xor|or))?_(.+)$/i.exec(parsed.id)
    const derivedMatch = /^ft_[ac](?:_(?:xor|or))?_(.+)$/i.exec(parsed.id)
    const existingDesc = fullMatch?.[1] || derivedMatch?.[1] || parsed.id.replace(/^ft_/i, '')

    const requestedDescRaw = updates.desc ?? updates.label
    const cleanedRequested = requestedDescRaw !== undefined
        ? stripModelExtension(requestedDescRaw)
            .replace(/^ft_(?:[mo]?[ac](?:_(?:xor|or))?_)?/i, '')
            .replace(/[^a-zA-Z0-9_-]+/g, '_')
            .replace(/^_+|_+$/g, '')
        : ''
    const baseDesc = cleanedRequested || existingDesc

    const nextPresence = updates.presence ?? parsed.presence
    const nextNature = updates.nature ?? parsed.nature
    const nextGroupLogic: UvrGroupLogic = nextNature === 'abstract'
        ? (updates.groupLogic ?? parsed.groupLogic)
        : 'none'
    const nextConstraints: UvrLocalConstraint[] = updates.localConstraints !== undefined
        ? updates.localConstraints
            .map(c => ({
                type: c.type,
                targets: Array.from(new Set(c.targets.map(t => canonicalizeUvrId(t)).filter(Boolean)))
            }))
            .filter(c => c.targets.length > 0)
        : parsed.localConstraints

    const ext = getSubmodelExtension(targetSub.name)
    const newSubName = resolveUniqueSubmodelName(doc, targetSub, suffix => {
        const baseName = formatUvrFeatureName({
            desc: `${baseDesc}${suffix}`,
            presence: nextPresence,
            nature: nextNature,
            groupLogic: nextGroupLogic,
            localConstraints: nextConstraints,
            withExtension: false
        })
        return ext ? `${baseName}${ext}` : baseName
    })

    return applySubmodelRenameAndPropagate(doc, targetSub, newSubName)
}

export function reparentUvrFeatureNode(
    input: CustomLDrawModel,
    featureId: string,
    newParentFeatureId: string | null,
    createId: () => string = () => `uvr-${Math.random().toString(36).slice(2, 10)}`
): CustomLDrawDocument {
    const doc = cloneDocument(normalizeCustomLDrawModel(input))
    const canonicalFeature = canonicalizeUvrId(featureId)
    if (!canonicalFeature) {
        return doc
    }
    const featureSub = doc.submodels.find(s => canonicalizeUvrId(s.name) === canonicalFeature)
    if (!featureSub || parseUvrSubmodelName(featureSub.name).tier !== 'feature') {
        return doc
    }

    const submodelNames = new Set(doc.submodels.map(s => s.name))
    let newParentSub: CustomLDrawSubmodel | undefined

    if (newParentFeatureId !== null) {
        const canonicalNewParent = canonicalizeUvrId(newParentFeatureId)
        if (!canonicalNewParent || canonicalNewParent === canonicalFeature) {
            return doc
        }
        newParentSub = doc.submodels.find(s => canonicalizeUvrId(s.name) === canonicalNewParent)
        if (!newParentSub || parseUvrSubmodelName(newParentSub.name).tier !== 'feature') {
            return doc
        }

        // Cycle guard: check if canonicalNewParent is reachable from canonicalFeature
        const featureChildren = new Map<string, string[]>()
        for (const sub of doc.submodels) {
            const subParsed = parseUvrSubmodelName(sub.name)
            if (subParsed.tier !== 'feature') {
                continue
            }
            const children: string[] = []
            for (const entry of sub.parts) {
                const targetName = getSubmodelTargetName(entry, submodelNames)
                if (targetName && submodelNames.has(targetName)) {
                    const targetParsed = parseUvrSubmodelName(targetName)
                    if (targetParsed.tier === 'feature') {
                        children.push(targetParsed.id)
                    }
                }
            }
            featureChildren.set(subParsed.id, children)
        }

        const visited = new Set<string>()
        const queue: string[] = [canonicalFeature]
        while (queue.length > 0) {
            const current = queue.shift()
            if (!current || visited.has(current)) {
                continue
            }
            visited.add(current)
            if (current === canonicalNewParent) {
                return doc
            }
            for (const childId of featureChildren.get(current) || []) {
                if (!visited.has(childId)) {
                    queue.push(childId)
                }
            }
        }
    }

    let preservedRef: CustomLDrawModelPart | undefined
    const matchesFeature = (p: CustomLDrawModelPart): boolean => {
        const refName = p.submodel || p.name
        return refName === featureSub.name || canonicalizeUvrId(refName) === canonicalFeature
    }

    doc.parts = doc.parts.filter(p => {
        if (matchesFeature(p)) {
            if (!preservedRef) {
                preservedRef = p
            }
            return false
        }
        return true
    })

    for (const sub of doc.submodels) {
        if (parseUvrSubmodelName(sub.name).tier === 'feature') {
            sub.parts = sub.parts.filter(p => {
                if (matchesFeature(p)) {
                    if (!preservedRef) {
                        preservedRef = p
                    }
                    return false
                }
                return true
            })
        }
    }

    const entry: CustomLDrawModelPart = preservedRef
        ? {
            ...preservedRef,
            name: featureSub.name,
            submodel: featureSub.name,
            position: { ...preservedRef.position },
            orientation: [...preservedRef.orientation]
        }
        : {
            id: createId(),
            name: featureSub.name,
            submodel: featureSub.name,
            color: '16',
            position: { x: 0, y: 0, z: 0 },
            orientation: [...IDENTITY_ORIENTATION]
        }

    if (newParentSub) {
        newParentSub.parts.push(entry)
    } else {
        doc.parts.push(entry)
    }
    return doc
}

export function deleteUvrFeatureNode(
    input: CustomLDrawModel,
    featureId: string,
    options?: {
        childStrategy?: 'reparent-to-parent' | 'move-to-root' | 'cascade'
        preserveBricks?: boolean
    }
): CustomLDrawDocument {
    const doc = cloneDocument(normalizeCustomLDrawModel(input))
    const canonicalTarget = canonicalizeUvrId(featureId)
    if (!canonicalTarget) {
        return doc
    }
    const targetSub = doc.submodels.find(s => canonicalizeUvrId(s.name) === canonicalTarget)
    if (!targetSub || parseUvrSubmodelName(targetSub.name).tier !== 'feature') {
        return doc
    }

    const childStrategy = options?.childStrategy ?? 'reparent-to-parent'
    const preserveBricks = options?.preserveBricks !== false
    const submodelNames = new Set(doc.submodels.map(s => s.name))
    const worldMatrices = computeFirstSubmodelWorldMatrices(doc)

    // Locate parent feature (if any) before deleting
    let parentFeatureSub: CustomLDrawSubmodel | undefined
    for (const sub of doc.submodels) {
        if (sub === targetSub || parseUvrSubmodelName(sub.name).tier !== 'feature') {
            continue
        }
        const hasTarget = sub.parts.some(p => {
            const ref = getSubmodelTargetName(p, submodelNames)
            return ref === targetSub.name || canonicalizeUvrId(ref || '') === canonicalTarget
        })
        if (hasTarget) {
            parentFeatureSub = sub
            break
        }
    }

    // Collect deleted features (cycle-safe DFS for cascade)
    const deletedSubs: CustomLDrawSubmodel[] = []
    const deletedSubNames = new Set<string>()
    const deletedFeatureIds = new Set<string>()

    if (childStrategy === 'cascade') {
        const subById = new Map<string, CustomLDrawSubmodel>()
        for (const sub of doc.submodels) {
            const parsed = parseUvrSubmodelName(sub.name)
            if (parsed.tier === 'feature') {
                subById.set(parsed.id, sub)
            }
        }
        const stack: CustomLDrawSubmodel[] = [targetSub]
        while (stack.length > 0) {
            const current = stack.pop()
            if (!current || deletedSubNames.has(current.name)) {
                continue
            }
            const parsed = parseUvrSubmodelName(current.name)
            if (parsed.tier !== 'feature') {
                continue
            }
            deletedSubs.push(current)
            deletedSubNames.add(current.name)
            deletedFeatureIds.add(parsed.id)
            for (const entry of current.parts) {
                const ref = getSubmodelTargetName(entry, submodelNames)
                if (ref && submodelNames.has(ref)) {
                    const childParsed = parseUvrSubmodelName(ref)
                    if (childParsed.tier === 'feature') {
                        const childSub = subById.get(childParsed.id) || doc.submodels.find(s => s.name === ref)
                        if (childSub && !deletedSubNames.has(childSub.name)) {
                            stack.push(childSub)
                        }
                    }
                }
            }
        }
    } else {
        deletedSubs.push(targetSub)
        deletedSubNames.add(targetSub.name)
        deletedFeatureIds.add(canonicalTarget)
    }

    const parentFeatureParsed = parentFeatureSub ? parseUvrSubmodelName(parentFeatureSub.name) : undefined
    const concreteParentDest = childStrategy === 'reparent-to-parent'
        && parentFeatureSub
        && parentFeatureParsed?.tier === 'feature'
        && parentFeatureParsed.nature === 'concrete'
        ? parentFeatureSub
        : undefined
    const brickDestParts = concreteParentDest ? concreteParentDest.parts : doc.parts
    const brickDestMatrix = concreteParentDest
        ? (worldMatrices.get(concreteParentDest.name) ?? new Matrix4())
        : new Matrix4()
    const invBrickDestMatrix = invertMatrixGuarded(brickDestMatrix)

    // Determine pt_* modules referenced outside deleted features
    const ptReferencedElsewhere = new Set<string>()
    for (const part of doc.parts) {
        const ref = getSubmodelTargetName(part, submodelNames)
        if (ref && submodelNames.has(ref) && parseUvrSubmodelName(ref).tier === 'part') {
            ptReferencedElsewhere.add(ref)
        }
    }
    for (const sub of doc.submodels) {
        if (deletedSubNames.has(sub.name)) {
            continue
        }
        for (const part of sub.parts) {
            const ref = getSubmodelTargetName(part, submodelNames)
            if (ref && submodelNames.has(ref) && parseUvrSubmodelName(ref).tier === 'part') {
                ptReferencedElsewhere.add(ref)
            }
        }
    }

    // Preserve bricks & unshared pt_* modules, and promote child features when non-cascading
    for (const delSub of deletedSubs) {
        const delSourceMatrix = worldMatrices.get(delSub.name) ?? new Matrix4()
        for (const entry of delSub.parts) {
            const ref = getSubmodelTargetName(entry, submodelNames)
            const refParsed = ref && submodelNames.has(ref) ? parseUvrSubmodelName(ref) : undefined

            if (ref && refParsed?.tier === 'feature') {
                if (childStrategy !== 'cascade' && !deletedSubNames.has(ref)) {
                    const featureDestSub = childStrategy === 'reparent-to-parent' ? parentFeatureSub : undefined
                    const featureDestParts = featureDestSub ? featureDestSub.parts : doc.parts
                    const featureDestMatrix = featureDestSub
                        ? (worldMatrices.get(featureDestSub.name) ?? new Matrix4())
                        : new Matrix4()
                    const invFeatureDestMatrix = invertMatrixGuarded(featureDestMatrix)
                    const alreadyLinked = featureDestParts.some(
                        p => (p.submodel || p.name) === ref || canonicalizeUvrId(p.submodel || p.name) === refParsed.id
                    )
                    if (!alreadyLinked) {
                        featureDestParts.push(composeTransformedPart(entry, delSourceMatrix, invFeatureDestMatrix))
                    }
                }
                continue
            }

            if (!preserveBricks) {
                continue
            }

            if (ref && refParsed?.tier === 'part') {
                if (!ptReferencedElsewhere.has(ref)) {
                    brickDestParts.push(composeTransformedPart(entry, delSourceMatrix, invBrickDestMatrix))
                }
            } else if (!ref || !submodelNames.has(ref)) {
                brickDestParts.push(composeTransformedPart(entry, delSourceMatrix, invBrickDestMatrix))
            }
        }
    }

    // Remove deleted feature submodels and references
    doc.submodels = doc.submodels.filter(sub => !deletedSubNames.has(sub.name))
    const isDeletedFeatureRef = (part: CustomLDrawModelPart): boolean => {
        const ref = part.submodel || part.name
        return deletedSubNames.has(ref) || deletedFeatureIds.has(canonicalizeUvrId(ref))
    }
    doc.parts = doc.parts.filter(p => !isDeletedFeatureRef(p))
    for (const sub of doc.submodels) {
        sub.parts = sub.parts.filter(p => !isDeletedFeatureRef(p))
    }

    // When preserveBricks is false, also prune pt_* modules that are no longer referenced anywhere
    if (!preserveBricks) {
        const survivingSubNames = new Set(doc.submodels.map(s => s.name))
        const stillReferencedPt = new Set<string>()
        for (const p of doc.parts) {
            const ref = getSubmodelTargetName(p, survivingSubNames)
            if (ref && survivingSubNames.has(ref) && parseUvrSubmodelName(ref).tier === 'part') {
                stillReferencedPt.add(ref)
            }
        }
        for (const sub of doc.submodels) {
            for (const p of sub.parts) {
                const ref = getSubmodelTargetName(p, survivingSubNames)
                if (ref && survivingSubNames.has(ref) && parseUvrSubmodelName(ref).tier === 'part') {
                    stillReferencedPt.add(ref)
                }
            }
        }
        doc.submodels = doc.submodels.filter(sub => {
            const parsed = parseUvrSubmodelName(sub.name)
            return parsed.tier !== 'part' || stillReferencedPt.has(sub.name)
        })
    }

    // Clean up ct_*, local REQ/EXCL, and remove affected ft_cst_*
    const removedConstraintSubNames = new Set<string>()
    const survivingSubmodels: CustomLDrawSubmodel[] = []
    for (const sub of doc.submodels) {
        const subParsed = parseUvrSubmodelName(sub.name)
        const ext = getSubmodelExtension(sub.name)
        if (subParsed.tier === 'configuration') {
            if (subParsed.requiredFeatures.some(id => deletedFeatureIds.has(id))) {
                const nextReq = subParsed.requiredFeatures.filter(id => !deletedFeatureIds.has(id))
                const formattedBase = formatUvrConfigName(subParsed.name, nextReq, false)
                const updatedName = ext ? `${formattedBase}${ext}` : formattedBase
                const prevName = sub.name
                sub.name = updatedName
                renameSubmodelReferences(doc, prevName, updatedName)
            }
            survivingSubmodels.push(sub)
        } else if (subParsed.tier === 'feature') {
            let changed = false
            const nextConstraints = subParsed.localConstraints
                .map(cst => {
                    const filtered = cst.targets.filter(t => !deletedFeatureIds.has(t))
                    if (filtered.length !== cst.targets.length) {
                        changed = true
                    }
                    return { type: cst.type, targets: filtered }
                })
                .filter(cst => cst.targets.length > 0)
            if (changed) {
                const updatedName = formatFeatureSubmodelFromParts(subParsed.id, nextConstraints, ext)
                const prevName = sub.name
                sub.name = updatedName
                renameSubmodelReferences(doc, prevName, updatedName)
            }
            survivingSubmodels.push(sub)
        } else if (subParsed.tier === 'constraint') {
            const check = validateBooleanExpression(subParsed.expression)
            const refs = check.referencedFeatures.length > 0
                ? check.referencedFeatures
                : (subParsed.expression.match(/[A-Za-z0-9_.-]+/g) || []).map(tok => canonicalizeUvrId(tok))
            if (refs.some(id => deletedFeatureIds.has(id))) {
                removedConstraintSubNames.add(sub.name)
                continue
            }
            survivingSubmodels.push(sub)
        } else {
            survivingSubmodels.push(sub)
        }
    }

    if (removedConstraintSubNames.size > 0) {
        doc.submodels = survivingSubmodels
        const isRemovedCst = (p: CustomLDrawModelPart): boolean =>
            removedConstraintSubNames.has(p.submodel || p.name)
        doc.parts = doc.parts.filter(p => !isRemovedCst(p))
        for (const sub of doc.submodels) {
            sub.parts = sub.parts.filter(p => !isRemovedCst(p))
        }
    }

    return doc
}

export function reparentPartsInDocument(
    input: CustomLDrawModel,
    partIds: string[],
    targetSubmodelName: string | null
): CustomLDrawDocument {
    const doc = cloneDocument(normalizeCustomLDrawModel(input))
    const partIdSet = new Set(partIds.map(toDocumentPartId).filter(Boolean))
    if (partIdSet.size === 0) {
        return doc
    }

    const targetSub = targetSubmodelName === null
        ? null
        : findSubmodelByNameOrId(doc, targetSubmodelName)
    if (targetSubmodelName !== null && !targetSub) {
        return doc
    }

    const submodelMap = new Map<string, CustomLDrawSubmodel>()
    const submodelNames = new Set<string>()
    for (const sub of doc.submodels) {
        submodelMap.set(sub.name, sub)
        submodelNames.add(sub.name)
    }

    const wouldCreateSubmodelCycle = (part: CustomLDrawModelPart, destSubName: string): boolean => {
        const movedSubName = getSubmodelTargetName(part, submodelNames)
        if (!movedSubName || !submodelMap.has(movedSubName)) {
            return false
        }
        const visited = new Set<string>()
        const queue: string[] = [movedSubName]
        while (queue.length > 0) {
            const current = queue.shift()
            if (!current || visited.has(current)) {
                continue
            }
            if (current === destSubName) {
                return true
            }
            visited.add(current)
            const sub = submodelMap.get(current)
            if (sub) {
                for (const child of sub.parts) {
                    const childSub = getSubmodelTargetName(child, submodelNames)
                    if (childSub && submodelMap.has(childSub) && !visited.has(childSub)) {
                        queue.push(childSub)
                    }
                }
            }
        }
        return false
    }

    const worldMatrices = computeFirstSubmodelWorldMatrices(doc)
    const targetWorldMatrix = targetSub ? (worldMatrices.get(targetSub.name) ?? new Matrix4()) : new Matrix4()
    const invTargetMatrix = invertMatrixGuarded(targetWorldMatrix)

    const targetContainerName = targetSub ? targetSub.name : null
    const destParts = targetSub ? targetSub.parts : doc.parts
    const containers: Array<{ name: string | null; parts: CustomLDrawModelPart[] }> = [
        { name: null, parts: doc.parts },
        ...doc.submodels.map(sub => ({ name: sub.name as string | null, parts: sub.parts }))
    ]

    for (const container of containers) {
        if (container.name === targetContainerName) {
            continue
        }
        const sourceMatrix = container.name === null
            ? new Matrix4()
            : (worldMatrices.get(container.name) ?? new Matrix4())
        const remaining: CustomLDrawModelPart[] = []
        for (const part of container.parts) {
            if (!partIdSet.has(part.id)) {
                remaining.push(part)
                continue
            }
            if (targetSub && wouldCreateSubmodelCycle(part, targetSub.name)) {
                remaining.push(part)
                continue
            }
            destParts.push(composeTransformedPart(part, sourceMatrix, invTargetMatrix))
        }
        container.parts.splice(0, container.parts.length, ...remaining)
    }

    return doc
}

export function ensureUvrPartModuleForFeature(
    input: CustomLDrawModel,
    featureId: string,
    preferredModuleName?: string,
    createId: () => string = () => `uvr-${Math.random().toString(36).slice(2, 10)}`
): { document: CustomLDrawDocument; moduleSubmodelName: string; created: boolean } {
    const doc = cloneDocument(normalizeCustomLDrawModel(input))
    const canonicalFeature = canonicalizeUvrId(featureId)
    const featureSub = doc.submodels.find(s => canonicalizeUvrId(s.name) === canonicalFeature)
    if (!featureSub || parseUvrSubmodelName(featureSub.name).tier !== 'feature') {
        return { document: doc, moduleSubmodelName: '', created: false }
    }

    const submodelNames = new Set(doc.submodels.map(s => s.name))
    for (const entry of featureSub.parts) {
        const target = getSubmodelTargetName(entry, submodelNames)
        if (target && submodelNames.has(target) && parseUvrSubmodelName(target).tier === 'part') {
            return { document: doc, moduleSubmodelName: target, created: false }
        }
    }

    let moduleSubmodelName = ''
    const trimmedPreferred = preferredModuleName?.trim()
    if (trimmedPreferred) {
        const cleanPref = stripModelExtension(trimmedPreferred)
            .replace(/^pt_/i, '')
            .replace(/[^a-zA-Z0-9_-]+/g, '_')
            .replace(/^_+|_+$/g, '') || 'module'
        const candidatePref = `pt_${cleanPref}.ldr`
        const existingPref = doc.submodels.find(
            s => s.name === trimmedPreferred
                || s.name === candidatePref
                || canonicalizeUvrId(s.name) === canonicalizeUvrId(candidatePref)
        )
        if (existingPref) {
            moduleSubmodelName = existingPref.name
            doc.parts = doc.parts.filter(p => (p.submodel || p.name) !== existingPref.name)
        } else {
            moduleSubmodelName = candidatePref
            doc.submodels.push({ name: moduleSubmodelName, parts: [] })
        }
    } else {
        const parsedFeature = parseUvrSubmodelName(featureSub.name)
        const fullMatch = /^ft_[mo][ac](?:_(?:xor|or))?_(.+)$/i.exec(parsedFeature.id)
        const derivedMatch = /^ft_[ac](?:_(?:xor|or))?_(.+)$/i.exec(parsedFeature.id)
        const rawDesc = fullMatch?.[1] || derivedMatch?.[1] || parsedFeature.id.replace(/^ft_/i, '')
        const cleanDesc = rawDesc.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'module'
        moduleSubmodelName = resolveUniqueSubmodelName(doc, undefined, suffix => `pt_${cleanDesc}${suffix}.ldr`)
        doc.submodels.push({ name: moduleSubmodelName, parts: [] })
    }

    featureSub.parts.push({
        id: createId(),
        name: moduleSubmodelName,
        submodel: moduleSubmodelName,
        color: '16',
        position: { x: 0, y: 0, z: 0 },
        orientation: [...IDENTITY_ORIENTATION]
    })

    return { document: doc, moduleSubmodelName, created: true }
}

export type ModelGraphInsertNodeKind =
    | 'feature-mandatory'
    | 'feature-optional'
    | 'feature-choice'
    | 'component'
    | 'group-brick'
    | 'group-xor'
    | 'group-or'
    | 'group-feature'

export interface InsertHierarchyNodeOptions {
    kind: ModelGraphInsertNodeKind
    name: string
    parentSubmodelName?: string | null
    presence?: Extract<UvrFeaturePresence, 'mandatory' | 'optional'>
}

export interface InsertHierarchyNodeResult {
    document: CustomLDrawDocument
    submodelName: string
    canonicalId: string
    partId: string
    parentSubmodelName: string | null
}

function isHierarchyFeatureKind(kind: ModelGraphInsertNodeKind): boolean {
    return kind === 'feature-mandatory'
        || kind === 'feature-optional'
        || kind === 'feature-choice'
        || kind === 'group-xor'
        || kind === 'group-or'
        || kind === 'group-feature'
}

function sanitizeHierarchyNodeBaseName(rawName: string, kind: ModelGraphInsertNodeKind): string {
    let text = rawName.trim()
    while (/\.(?:dat|ldr|mpd)$/i.test(text)) {
        text = text.replace(/\.(?:dat|ldr|mpd)$/i, '').trim()
    }
    let prev = ''
    while (text !== prev) {
        prev = text
        text = text
            .replace(/^ft_cst_/i, '')
            .replace(/^ft_(?:[mo][ac](?:_(?:xor|or))?|[ac](?:_(?:xor|or))?)_/i, '')
            .replace(/^(?:ft|pt|ct)_/i, '')
            .trim()
    }
    let cleaned = text
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
        .replace(/^_+|_+$/g, '')

    if (!cleaned) {
        if (kind === 'component') {
            cleaned = 'component'
        } else if (kind === 'group-brick') {
            cleaned = 'brick_group'
        } else if (kind === 'group-xor' || kind === 'group-or' || kind === 'group-feature') {
            cleaned = 'variant_group'
        } else {
            cleaned = 'feature'
        }
    }

    if (kind === 'component' && /^(?:ft|pt|ct)_/i.test(cleaned)) {
        cleaned = `comp_${cleaned}`
    }

    return cleaned
}

function canHierarchyParentHostKind(parentSubmodelName: string, kind: ModelGraphInsertNodeKind): boolean {
    const parsedParent = parseUvrSubmodelName(parentSubmodelName)
    if (isHierarchyFeatureKind(kind)) {
        return parsedParent.tier === 'feature'
    }
    return parsedParent.tier === 'feature' || parsedParent.tier === 'part' || parsedParent.tier === 'other'
}

export function insertUvrHierarchyNode(
    input: CustomLDrawModel,
    options: InsertHierarchyNodeOptions,
    createId: () => string = () => `uvr-${Math.random().toString(36).slice(2, 10)}`
): InsertHierarchyNodeResult {
    const doc = cloneDocument(normalizeCustomLDrawModel(input))
    const cleanBase = sanitizeHierarchyNodeBaseName(options.name, options.kind)
    const groupPresence: UvrFeaturePresence = options.presence === 'optional' ? 'optional' : 'mandatory'

    const submodelName = resolveUniqueSubmodelName(doc, undefined, suffix => {
        const desc = `${cleanBase}${suffix}`
        switch (options.kind) {
            case 'feature-mandatory':
                return formatUvrFeatureName({ desc, presence: 'mandatory', nature: 'concrete', withExtension: true })
            case 'feature-optional':
                return formatUvrFeatureName({ desc, presence: 'optional', nature: 'concrete', withExtension: true })
            case 'feature-choice':
                return formatUvrFeatureName({ desc, presence: 'derived', nature: 'concrete', withExtension: true })
            case 'group-xor':
                return formatUvrFeatureName({ desc, presence: groupPresence, nature: 'abstract', groupLogic: 'xor', withExtension: true })
            case 'group-or':
                return formatUvrFeatureName({ desc, presence: groupPresence, nature: 'abstract', groupLogic: 'or', withExtension: true })
            case 'group-feature':
                return formatUvrFeatureName({ desc, presence: groupPresence, nature: 'abstract', groupLogic: 'none', withExtension: true })
            case 'group-brick':
                return `pt_${desc}.ldr`
            case 'component':
                return `${desc}.ldr`
        }
    })

    let parentSub: CustomLDrawSubmodel | null = null
    if (options.parentSubmodelName) {
        const candidate = findSubmodelByNameOrId(doc, options.parentSubmodelName)
        if (candidate && canHierarchyParentHostKind(candidate.name, options.kind)) {
            parentSub = candidate
        }
    }

    doc.submodels.push({ name: submodelName, parts: [] })

    const partId = createId()
    const refEntry: CustomLDrawModelPart = {
        id: partId,
        name: submodelName,
        submodel: submodelName,
        color: '16',
        position: { x: 0, y: 0, z: 0 },
        orientation: [...IDENTITY_ORIENTATION]
    }

    if (parentSub) {
        parentSub.parts.push(refEntry)
    } else {
        doc.parts.push(refEntry)
    }

    return {
        document: doc,
        submodelName,
        canonicalId: canonicalizeUvrId(submodelName),
        partId,
        parentSubmodelName: parentSub ? parentSub.name : null
    }
}

export function exportUvrToUvl(model: UvrModel): string {
    const lines: string[] = ['features']
    const visited = new Set<string>()

    const writeFeature = (featureId: string, indent: number) => {
        if (visited.has(featureId)) {
            return
        }
        visited.add(featureId)
        const node = model.features[featureId]
        if (!node) {
            return
        }
        const pad = ' '.repeat(indent)
        const abstractSuffix = node.nature === 'abstract' ? ' {abstract}' : ''
        lines.push(`${pad}${node.id}${abstractSuffix}`)

        if (node.childFeatureIds.length > 0) {
            if (node.groupLogic === 'xor') {
                lines.push(`${pad}    alternative`)
                for (const childId of node.childFeatureIds) {
                    writeFeature(childId, indent + 8)
                }
            } else if (node.groupLogic === 'or') {
                lines.push(`${pad}    or`)
                for (const childId of node.childFeatureIds) {
                    writeFeature(childId, indent + 8)
                }
            } else {
                const mandatory = node.childFeatureIds.filter(id => model.features[id]?.presence === 'mandatory')
                const optional = node.childFeatureIds.filter(id => model.features[id]?.presence !== 'mandatory')
                if (mandatory.length > 0) {
                    lines.push(`${pad}    mandatory`)
                    for (const childId of mandatory) {
                        writeFeature(childId, indent + 8)
                    }
                }
                if (optional.length > 0) {
                    lines.push(`${pad}    optional`)
                    for (const childId of optional) {
                        writeFeature(childId, indent + 8)
                    }
                }
            }
        }
    }

    const mandatoryRoots = model.rootFeatureIds.filter(id => model.features[id]?.presence === 'mandatory')
    const optionalRoots = model.rootFeatureIds.filter(id => model.features[id]?.presence !== 'mandatory')

    if (mandatoryRoots.length > 0) {
        lines.push('    mandatory')
        for (const id of mandatoryRoots) {
            writeFeature(id, 8)
        }
    }
    if (optionalRoots.length > 0) {
        lines.push('    optional')
        for (const id of optionalRoots) {
            writeFeature(id, 8)
        }
    }

    const constraintLines: string[] = []
    for (const node of Object.values(model.features)) {
        for (const cst of node.localConstraints) {
            for (const target of cst.targets) {
                if (cst.type === 'REQ') {
                    constraintLines.push(`    ${node.id} => ${target}`)
                } else {
                    constraintLines.push(`    !(${node.id} & ${target})`)
                }
            }
        }
    }
    for (const cst of model.globalConstraints) {
        const uvlExpr = cst.expression.replace(/->/g, '=>')
        constraintLines.push(`    ${uvlExpr}`)
    }

    if (constraintLines.length > 0) {
        lines.push('constraints')
        lines.push(...constraintLines)
    }

    return lines.join('\n')
}

// ============================================================================
// FPV Drone 150% Case Study Template (VARIABILITY 2026 Paper)
// ============================================================================

function makePart(
    id: string,
    name: string,
    color: string,
    x: number,
    y: number,
    z: number,
    orientation: number[] = IDENTITY_ORIENTATION,
    submodel?: string
): CustomLDrawModelPart {
    return {
        id,
        name,
        color,
        position: { x, y, z },
        orientation: [...orientation],
        ...(submodel ? { submodel } : {})
    }
}

const ROT_Y_90 = [0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 0, 1]
const ROT_Y_45 = [0.7071, 0, 0.7071, 0, 0, 1, 0, 0, -0.7071, 0, 0.7071, 0, 0, 0, 0, 1]
const ROT_Y_N45 = [0.7071, 0, -0.7071, 0, 0, 1, 0, 0, 0.7071, 0, 0.7071, 0, 0, 0, 0, 1]

export function createFpvDroneUvrDocument(): CustomLDrawDocument {
    // Verified LDConfig.ldr color codes:
    // 27 = Lime, 272 = Dark_Blue, 73 = Medium_Blue, 9 = Light_Blue,
    // 308 = Dark_Brown, 72 = Dark_Bluish_Gray, 71 = Light_Bluish_Gray, 0 = Black
    const C_LIME = '27'
    const C_DARK_BLUE = '272'
    const C_FRAME = '73'
    const C_LIGHT_BLUE = '9'
    const C_LEG = '308'
    const C_PCB = '72'
    const C_SCREW = '71'
    const C_MOTOR = '0'

    const armCoordsSmall: [number, number][] = [
        [80, 80],
        [-80, 80],
        [80, -80],
        [-80, -80]
    ]
    const armCoordsLarge: [number, number][] = [
        [100, 100],
        [-100, 100],
        [100, -100],
        [-100, -100]
    ]

    const submodels: CustomLDrawSubmodel[] = [
        // ------------------------------------------------------------------
        // Tier 1: Configuration Tier (ct_*) - Empty Proxy Assemblies
        // ------------------------------------------------------------------
        {
            name: 'ct_ultralight (ft_c_frame_small + ft_c_cover_small + ft_c_batt_small + ft_c_prop_small).ldr',
            parts: []
        },
        {
            name: 'ct_freestyle (ft_c_frame_small + ft_c_cover_small + ft_c_batt_medium + ft_c_prop_medium).ldr',
            parts: []
        },
        {
            name: 'ct_long-range (ft_c_frame_large + ft_c_cover_large + ft_c_batt_large + ft_c_prop_large).ldr',
            parts: []
        },

        // ------------------------------------------------------------------
        // Tier 2: Feature Tier (ft_*) + Global Constraints (ft_cst_*)
        // ------------------------------------------------------------------
        {
            name: 'ft_mc_flight_controller.ldr',
            parts: [
                makePart('fc-ref-1', 'pt_fc_board.ldr', '16', 0, -8, 0, IDENTITY_ORIENTATION, 'pt_fc_board.ldr')
            ]
        },
        {
            name: 'ft_ma_xor_frame_size.ldr',
            parts: [
                makePart(
                    'f-frame-sm',
                    'ft_c_frame_small (EXCL: ft_c_batt_large, ft_c_prop_large) (REQ: ft_c_cover_small).ldr',
                    '16',
                    0, 0, 0,
                    IDENTITY_ORIENTATION,
                    'ft_c_frame_small (EXCL: ft_c_batt_large, ft_c_prop_large) (REQ: ft_c_cover_small).ldr'
                ),
                makePart(
                    'f-frame-lg',
                    'ft_c_frame_large (REQ: ft_c_cover_large, ft_c_prop_large).ldr',
                    '16',
                    0, 0, 0,
                    IDENTITY_ORIENTATION,
                    'ft_c_frame_large (REQ: ft_c_cover_large, ft_c_prop_large).ldr'
                )
            ]
        },
        {
            name: 'ft_c_frame_small (EXCL: ft_c_batt_large, ft_c_prop_large) (REQ: ft_c_cover_small).ldr',
            parts: [
                makePart('ref-arm-sm', 'pt_arm_sm.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'pt_arm_sm.ldr'),
                ...armCoordsSmall.map(([x, z], idx) =>
                    makePart(`ref-screw-sm-${idx + 1}`, 'pt_m2_screw.ldr', '16', x * 0.5, -8, z * 0.5, IDENTITY_ORIENTATION, 'pt_m2_screw.ldr')
                )
            ]
        },
        {
            name: 'ft_c_frame_large (REQ: ft_c_cover_large, ft_c_prop_large).ldr',
            parts: [
                makePart('ref-arm-lg', 'pt_arm_lg.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'pt_arm_lg.ldr'),
                ...armCoordsLarge.map(([x, z], idx) =>
                    makePart(`ref-screw-lg-${idx + 1}`, 'pt_m2_screw.ldr', '16', x * 0.5, -8, z * 0.5, IDENTITY_ORIENTATION, 'pt_m2_screw.ldr')
                )
            ]
        },
        {
            name: 'ft_ma_xor_cover_size.ldr',
            parts: [
                makePart('f-cov-sm', 'ft_c_cover_small (REQ: ft_c_frame_small).ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_c_cover_small (REQ: ft_c_frame_small).ldr'),
                makePart('f-cov-lg', 'ft_c_cover_large (REQ: ft_c_frame_large).ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_c_cover_large (REQ: ft_c_frame_large).ldr')
            ]
        },
        {
            name: 'ft_c_cover_small (REQ: ft_c_frame_small).ldr',
            parts: [
                makePart('ref-cover-sm', 'pt_cover_sm.ldr', '16', 0, -24, 0, IDENTITY_ORIENTATION, 'pt_cover_sm.ldr')
            ]
        },
        {
            name: 'ft_c_cover_large (REQ: ft_c_frame_large).ldr',
            parts: [
                makePart('ref-cover-lg', 'pt_cover_lg.ldr', '16', 0, -24, 0, IDENTITY_ORIENTATION, 'pt_cover_lg.ldr')
            ]
        },
        {
            name: 'ft_ma_xor_battery_size.ldr',
            parts: [
                makePart('f-bat-sm', 'ft_c_batt_small.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_c_batt_small.ldr'),
                makePart('f-bat-md', 'ft_c_batt_medium.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_c_batt_medium.ldr'),
                makePart('f-bat-lg', 'ft_c_batt_large.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_c_batt_large.ldr')
            ]
        },
        {
            name: 'ft_c_batt_small.ldr',
            parts: [
                makePart('ref-lipo-450', 'pt_lipo_450mAh.ldr', '16', 0, 8, 0, IDENTITY_ORIENTATION, 'pt_lipo_450mAh.ldr')
            ]
        },
        {
            name: 'ft_c_batt_medium.ldr',
            parts: [
                makePart('ref-lipo-850', 'pt_lipo_850mAh.ldr', '16', 0, 8, 0, IDENTITY_ORIENTATION, 'pt_lipo_850mAh.ldr')
            ]
        },
        {
            name: 'ft_c_batt_large.ldr',
            parts: [
                makePart('ref-lipo-1300', 'pt_lipo_1300mAh.ldr', '16', 0, 8, 0, IDENTITY_ORIENTATION, 'pt_lipo_1300mAh.ldr')
            ]
        },
        {
            name: 'ft_ma_xor_propeller_type.ldr',
            parts: [
                makePart('f-prp-sm', 'ft_c_prop_small.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_c_prop_small.ldr'),
                makePart('f-prp-md', 'ft_c_prop_medium.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_c_prop_medium.ldr'),
                makePart('f-prp-lg', 'ft_c_prop_large.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_c_prop_large.ldr')
            ]
        },
        {
            name: 'ft_c_prop_small.ldr',
            parts: armCoordsSmall.map(([x, z], idx) =>
                makePart(`ref-prop-2in-${idx + 1}`, 'pt_blade_2in.ldr', '16', x, -32, z, idx % 2 === 0 ? ROT_Y_45 : ROT_Y_N45, 'pt_blade_2in.ldr')
            )
        },
        {
            name: 'ft_c_prop_medium.ldr',
            parts: armCoordsSmall.map(([x, z], idx) =>
                makePart(`ref-prop-3in-${idx + 1}`, 'pt_blade_3in.ldr', '16', x, -32, z, idx % 2 === 0 ? ROT_Y_45 : ROT_Y_N45, 'pt_blade_3in.ldr')
            )
        },
        {
            name: 'ft_c_prop_large.ldr',
            parts: armCoordsLarge.map(([x, z], idx) =>
                makePart(`ref-prop-5in-${idx + 1}`, 'pt_blade_5in.ldr', '16', x, -32, z, idx % 2 === 0 ? ROT_Y_45 : ROT_Y_N45, 'pt_blade_5in.ldr')
            )
        },
        {
            name: 'ft_cst_lift_rule(ft_c_frame_large -> ft_c_prop_large).ldr',
            parts: []
        },
        {
            name: 'ft_cst_small_clearance(!(ft_c_frame_small & ft_c_prop_large)).ldr',
            parts: []
        },

        // ------------------------------------------------------------------
        // Tier 3: Part Tier (pt_*) - Logic-Free Physical Baukasten
        // ------------------------------------------------------------------
        {
            name: 'pt_fc_board.ldr',
            parts: [
                makePart('fc-pcb', '3022.dat', C_PCB, 0, 0, 0),
                makePart('fc-gyro', '3070b.dat', '4', 0, -8, 0)
            ]
        },
        {
            name: 'pt_m2_screw.ldr',
            parts: [
                makePart('m2-head', '4073.dat', C_SCREW, 0, 0, 0)
            ]
        },
        {
            name: 'pt_arm_sm.ldr',
            parts: [
                makePart('sm-hub', '3031.dat', C_FRAME, 0, 0, 0),
                makePart('sm-arm-a', '3034.dat', C_FRAME, 0, 0, 0, ROT_Y_45),
                makePart('sm-arm-b', '3034.dat', C_FRAME, 0, 0, 0, ROT_Y_N45),
                ...armCoordsSmall.flatMap(([x, z], idx) => [
                    makePart(`sm-motor-${idx + 1}`, '3062b.dat', C_MOTOR, x, -24, z),
                    makePart(`sm-leg-${idx + 1}`, '3062b.dat', C_LEG, x * 0.5, 8, z * 0.5)
                ])
            ]
        },
        {
            name: 'pt_arm_lg.ldr',
            parts: [
                makePart('lg-hub', '3035.dat', C_FRAME, 0, 0, 0),
                makePart('lg-arm-a1', '3034.dat', C_FRAME, 45, 0, 45, ROT_Y_45),
                makePart('lg-arm-a2', '3034.dat', C_FRAME, -45, 0, -45, ROT_Y_45),
                makePart('lg-arm-b1', '3034.dat', C_FRAME, 45, 0, -45, ROT_Y_N45),
                makePart('lg-arm-b2', '3034.dat', C_FRAME, -45, 0, 45, ROT_Y_N45),
                ...armCoordsLarge.flatMap(([x, z], idx) => [
                    makePart(`lg-motor-${idx + 1}`, '3062b.dat', C_MOTOR, x, -24, z),
                    makePart(`lg-leg-top-${idx + 1}`, '3062b.dat', C_LEG, x * 0.6, 8, z * 0.6),
                    makePart(`lg-leg-bot-${idx + 1}`, '3062b.dat', C_LEG, x * 0.6, 32, z * 0.6)
                ])
            ]
        },
        {
            name: 'pt_cover_sm.ldr',
            parts: [
                makePart('cov-sm-base', '3022.dat', C_FRAME, 0, 0, 0),
                makePart('cov-sm-tile', '3068b.dat', C_LIGHT_BLUE, 0, -8, 0)
            ]
        },
        {
            name: 'pt_cover_lg.ldr',
            parts: [
                makePart('cov-lg-base', '3031.dat', C_FRAME, 0, 0, 0),
                makePart('cov-lg-tile-1', '3068b.dat', C_LIGHT_BLUE, -20, -8, 0),
                makePart('cov-lg-tile-2', '3068b.dat', C_LIGHT_BLUE, 20, -8, 0)
            ]
        },
        {
            name: 'pt_lipo_450mAh.ldr',
            parts: [
                makePart('bat-450-cell', '3004.dat', C_DARK_BLUE, 0, 0, 0),
                makePart('bat-450-front', '3023.dat', C_LIGHT_BLUE, 0, 0, 30)
            ]
        },
        {
            name: 'pt_lipo_850mAh.ldr',
            parts: [
                makePart('bat-850-cell', '3002.dat', C_DARK_BLUE, 0, 0, 0),
                makePart('bat-850-front', '3021.dat', C_LIGHT_BLUE, 0, 0, 40)
            ]
        },
        {
            name: 'pt_lipo_1300mAh.ldr',
            parts: [
                makePart('bat-1300-cell-1', '3001.dat', C_DARK_BLUE, 0, 0, 0),
                makePart('bat-1300-cell-2', '3001.dat', C_DARK_BLUE, 0, 24, 0),
                makePart('bat-1300-front', '3020.dat', C_LIGHT_BLUE, 0, 0, 50)
            ]
        },
        {
            name: 'pt_blade_2in.ldr',
            parts: [
                makePart('b2-hub', '4073.dat', C_MOTOR, 0, -8, 0),
                makePart('b2-foil', '2431.dat', C_LIME, 0, 0, 0)
            ]
        },
        {
            name: 'pt_blade_3in.ldr',
            parts: [
                makePart('b3-hub', '4073.dat', C_MOTOR, 0, -8, 0),
                makePart('b3-foil-1', '3710.dat', C_LIME, 0, 0, 0),
                makePart('b3-foil-2', '3710.dat', C_LIME, 0, 0, 0, ROT_Y_90),
                makePart('b3-foil-3', '3023.dat', C_LIME, 0, -8, 0, ROT_Y_45)
            ]
        },
        {
            name: 'pt_blade_5in.ldr',
            parts: [
                makePart('b5-hub', '4073.dat', C_MOTOR, 0, -8, 0),
                makePart('b5-foil', '3832.dat', C_LIME, 0, 0, 0)
            ]
        }
    ]

    const rootParts: CustomLDrawModelPart[] = [
        // Tier 1 Configurations
        makePart(
            'ct-ultralight',
            'ct_ultralight (ft_c_frame_small + ft_c_cover_small + ft_c_batt_small + ft_c_prop_small).ldr',
            '16', 0, 0, 0, IDENTITY_ORIENTATION,
            'ct_ultralight (ft_c_frame_small + ft_c_cover_small + ft_c_batt_small + ft_c_prop_small).ldr'
        ),
        makePart(
            'ct-freestyle',
            'ct_freestyle (ft_c_frame_small + ft_c_cover_small + ft_c_batt_medium + ft_c_prop_medium).ldr',
            '16', 0, 0, 0, IDENTITY_ORIENTATION,
            'ct_freestyle (ft_c_frame_small + ft_c_cover_small + ft_c_batt_medium + ft_c_prop_medium).ldr'
        ),
        makePart(
            'ct-long-range',
            'ct_long-range (ft_c_frame_large + ft_c_cover_large + ft_c_batt_large + ft_c_prop_large).ldr',
            '16', 0, 0, 0, IDENTITY_ORIENTATION,
            'ct_long-range (ft_c_frame_large + ft_c_cover_large + ft_c_batt_large + ft_c_prop_large).ldr'
        ),
        // Tier 2 Feature Tree Roots & Global Constraints
        makePart('ft-root-fc', 'ft_mc_flight_controller.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_mc_flight_controller.ldr'),
        makePart('ft-root-frame', 'ft_ma_xor_frame_size.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_ma_xor_frame_size.ldr'),
        makePart('ft-root-cover', 'ft_ma_xor_cover_size.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_ma_xor_cover_size.ldr'),
        makePart('ft-root-batt', 'ft_ma_xor_battery_size.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_ma_xor_battery_size.ldr'),
        makePart('ft-root-prop', 'ft_ma_xor_propeller_type.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_ma_xor_propeller_type.ldr'),
        makePart('cst-lift', 'ft_cst_lift_rule(ft_c_frame_large -> ft_c_prop_large).ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_cst_lift_rule(ft_c_frame_large -> ft_c_prop_large).ldr'),
        makePart('cst-clear', 'ft_cst_small_clearance(!(ft_c_frame_small & ft_c_prop_large)).ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_cst_small_clearance(!(ft_c_frame_small & ft_c_prop_large)).ldr')
    ]

    return {
        version: 2,
        rootName: 'FPV_Drone.ldr',
        parts: rootParts,
        submodels
    }
}

export function createModularAutomationCellUvrDocument(): CustomLDrawDocument {
    // Verified LDConfig.ldr palette codes:
    // 72 = Dark_Bluish_Gray, 71 = Light_Bluish_Gray, 4 = Red, 14 = Yellow,
    // 1 = Blue, 27 = Lime, 47 = Trans_Clear, 0 = Black
    const C_BASE = '72'
    const C_FRAME = '71'
    const C_SAFETY = '14'
    const C_ALERT = '4'
    const C_ACTUATOR = '1'
    const C_SENSOR = '27'
    const C_HOOD = '47'
    const C_MOTOR = '0'

    const submodels: CustomLDrawSubmodel[] = [
        // Tier 1: Configuration Tier (6 product variants across gantry, tooling, sensor & power combinations)
        {
            name: 'ct_compact_pick_place (ft_c_gantry_compact + ft_c_tool_gripper + ft_c_sens_curtain + ft_c_psu_24v).ldr',
            parts: []
        },
        {
            name: 'ct_compact_vacuum_pack (ft_c_gantry_compact + ft_c_tool_vacuum + ft_c_sens_vision + ft_c_sens_curtain + ft_c_psu_24v).ldr',
            parts: []
        },
        {
            name: 'ct_compact_torque_screw (ft_c_gantry_compact + ft_c_tool_spindle + ft_c_sens_torque + ft_c_sens_curtain + ft_c_psu_24v + ft_oc_enclosure).ldr',
            parts: []
        },
        {
            name: 'ct_extended_palletizer (ft_c_gantry_extended + ft_c_tool_vacuum + ft_c_sens_vision + ft_c_sens_curtain + ft_c_psu_48v).ldr',
            parts: []
        },
        {
            name: 'ct_extended_assembly (ft_c_gantry_extended + ft_c_tool_gripper + ft_c_sens_vision + ft_c_sens_torque + ft_c_sens_curtain + ft_c_psu_48v + ft_oc_enclosure).ldr',
            parts: []
        },
        {
            name: 'ct_extended_cleanroom (ft_c_gantry_extended + ft_c_tool_spindle + ft_c_sens_vision + ft_c_sens_torque + ft_c_sens_curtain + ft_c_psu_48v + ft_oc_enclosure).ldr',
            parts: []
        },

        // Tier 2: Feature Tier (Mandatory, XOR, OR, Optional + Local & Global Constraints)
        {
            name: 'ft_mc_cell_base.ldr',
            parts: [
                makePart('ac-ref-base', 'pt_cell_base_plate.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'pt_cell_base_plate.ldr')
            ]
        },
        {
            name: 'ft_ma_xor_gantry_span.ldr',
            parts: [
                makePart(
                    'ac-f-gantry-sm',
                    'ft_c_gantry_compact (EXCL: ft_c_psu_48v).ldr',
                    '16', 0, 0, 0, IDENTITY_ORIENTATION,
                    'ft_c_gantry_compact (EXCL: ft_c_psu_48v).ldr'
                ),
                makePart(
                    'ac-f-gantry-lg',
                    'ft_c_gantry_extended (REQ: ft_c_psu_48v).ldr',
                    '16', 0, 0, 0, IDENTITY_ORIENTATION,
                    'ft_c_gantry_extended (REQ: ft_c_psu_48v).ldr'
                )
            ]
        },
        {
            name: 'ft_c_gantry_compact (EXCL: ft_c_psu_48v).ldr',
            parts: [
                makePart('ac-ref-gantry-sm', 'pt_gantry_400.ldr', '16', 0, -24, 0, IDENTITY_ORIENTATION, 'pt_gantry_400.ldr')
            ]
        },
        {
            name: 'ft_c_gantry_extended (REQ: ft_c_psu_48v).ldr',
            parts: [
                makePart('ac-ref-gantry-lg', 'pt_gantry_800.ldr', '16', 0, -24, 0, IDENTITY_ORIENTATION, 'pt_gantry_800.ldr')
            ]
        },
        {
            name: 'ft_ma_xor_end_effector.ldr',
            parts: [
                makePart('ac-f-grip', 'ft_c_tool_gripper.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_c_tool_gripper.ldr'),
                makePart('ac-f-vac', 'ft_c_tool_vacuum.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_c_tool_vacuum.ldr'),
                makePart(
                    'ac-f-spin',
                    'ft_c_tool_spindle (REQ: ft_c_sens_torque).ldr',
                    '16', 0, 0, 0, IDENTITY_ORIENTATION,
                    'ft_c_tool_spindle (REQ: ft_c_sens_torque).ldr'
                )
            ]
        },
        {
            name: 'ft_c_tool_gripper.ldr',
            parts: [
                makePart('ac-ref-grip', 'pt_parallel_gripper.ldr', '16', 0, -72, 0, IDENTITY_ORIENTATION, 'pt_parallel_gripper.ldr')
            ]
        },
        {
            name: 'ft_c_tool_vacuum.ldr',
            parts: [
                makePart('ac-ref-vac', 'pt_vacuum_manifold.ldr', '16', 0, -72, 0, IDENTITY_ORIENTATION, 'pt_vacuum_manifold.ldr')
            ]
        },
        {
            name: 'ft_c_tool_spindle (REQ: ft_c_sens_torque).ldr',
            parts: [
                makePart('ac-ref-spin', 'pt_servo_spindle.ldr', '16', 0, -72, 0, IDENTITY_ORIENTATION, 'pt_servo_spindle.ldr')
            ]
        },
        {
            name: 'ft_ma_or_sensor_suite.ldr',
            parts: [
                makePart('ac-f-curtain', 'ft_c_sens_curtain.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_c_sens_curtain.ldr'),
                makePart('ac-f-vision', 'ft_c_sens_vision.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_c_sens_vision.ldr'),
                makePart('ac-f-torque', 'ft_c_sens_torque.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_c_sens_torque.ldr')
            ]
        },
        {
            name: 'ft_c_sens_curtain.ldr',
            parts: [
                makePart('ac-ref-curtain-l', 'pt_light_curtain.ldr', '16', -80, -8, 80, IDENTITY_ORIENTATION, 'pt_light_curtain.ldr'),
                makePart('ac-ref-curtain-r', 'pt_light_curtain.ldr', '16', 80, -8, 80, IDENTITY_ORIENTATION, 'pt_light_curtain.ldr')
            ]
        },
        {
            name: 'ft_c_sens_vision.ldr',
            parts: [
                makePart('ac-ref-vision', 'pt_vision_camera.ldr', '16', 0, -104, -20, IDENTITY_ORIENTATION, 'pt_vision_camera.ldr')
            ]
        },
        {
            name: 'ft_c_sens_torque.ldr',
            parts: [
                makePart('ac-ref-torque', 'pt_torque_transducer.ldr', '16', 0, -56, 0, IDENTITY_ORIENTATION, 'pt_torque_transducer.ldr')
            ]
        },
        {
            name: 'ft_ma_xor_power_cabinet.ldr',
            parts: [
                makePart(
                    'ac-f-psu24',
                    'ft_c_psu_24v (EXCL: ft_c_gantry_extended).ldr',
                    '16', 0, 0, 0, IDENTITY_ORIENTATION,
                    'ft_c_psu_24v (EXCL: ft_c_gantry_extended).ldr'
                ),
                makePart('ac-f-psu48', 'ft_c_psu_48v.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_c_psu_48v.ldr')
            ]
        },
        {
            name: 'ft_c_psu_24v (EXCL: ft_c_gantry_extended).ldr',
            parts: [
                makePart('ac-ref-psu24', 'pt_plc_24v.ldr', '16', 100, -8, -60, IDENTITY_ORIENTATION, 'pt_plc_24v.ldr')
            ]
        },
        {
            name: 'ft_c_psu_48v.ldr',
            parts: [
                makePart('ac-ref-psu48', 'pt_plc_48v.ldr', '16', 100, -8, -60, IDENTITY_ORIENTATION, 'pt_plc_48v.ldr')
            ]
        },
        {
            name: 'ft_oc_enclosure.ldr',
            parts: [
                makePart('ac-ref-hood', 'pt_safety_hood.ldr', '16', 0, -8, 0, IDENTITY_ORIENTATION, 'pt_safety_hood.ldr')
            ]
        },
        {
            name: 'ft_cst_spindle_torque(ft_c_tool_spindle -> ft_c_sens_torque).ldr',
            parts: []
        },
        {
            name: 'ft_cst_extended_power(ft_c_gantry_extended -> ft_c_psu_48v).ldr',
            parts: []
        },
        {
            name: 'ft_cst_safety_perimeter(ft_oc_enclosure -> ft_c_sens_curtain).ldr',
            parts: []
        },

        // Tier 3: Physical Baukasten Part Modules (12 reusable logic-free assemblies)
        {
            name: 'pt_cell_base_plate.ldr',
            parts: [
                makePart('ac-base-1', '3035.dat', C_BASE, 0, 0, 0),
                makePart('ac-base-2', '3031.dat', C_BASE, 0, -8, 0),
                makePart('ac-base-pad-l', '3022.dat', C_FRAME, -60, 8, 0),
                makePart('ac-base-pad-r', '3022.dat', C_FRAME, 60, 8, 0)
            ]
        },
        {
            name: 'pt_gantry_400.ldr',
            parts: [
                makePart('ac-g4-col-l', '3005.dat', C_FRAME, -60, -24, 0),
                makePart('ac-g4-col-r', '3005.dat', C_FRAME, 60, -24, 0),
                makePart('ac-g4-beam', '3034.dat', C_ACTUATOR, 0, -48, 0)
            ]
        },
        {
            name: 'pt_gantry_800.ldr',
            parts: [
                makePart('ac-g8-col-l', '3004.dat', C_FRAME, -80, -24, 0),
                makePart('ac-g8-col-r', '3004.dat', C_FRAME, 80, -24, 0),
                makePart('ac-g8-beam', '3832.dat', C_ACTUATOR, 0, -48, 0),
                makePart('ac-g8-rail', '3020.dat', C_FRAME, 0, -56, 0)
            ]
        },
        {
            name: 'pt_parallel_gripper.ldr',
            parts: [
                makePart('ac-gr-body', '3023.dat', C_MOTOR, 0, 0, 0),
                makePart('ac-gr-jaw-l', '3024.dat', C_ALERT, -10, 16, 0),
                makePart('ac-gr-jaw-r', '3024.dat', C_ALERT, 10, 16, 0)
            ]
        },
        {
            name: 'pt_vacuum_manifold.ldr',
            parts: [
                makePart('ac-va-bar', '3710.dat', C_ACTUATOR, 0, 0, 0),
                makePart('ac-va-cup-1', '4073.dat', C_SAFETY, -20, 8, 0),
                makePart('ac-va-cup-2', '4073.dat', C_SAFETY, 20, 8, 0)
            ]
        },
        {
            name: 'pt_servo_spindle.ldr',
            parts: [
                makePart('ac-sp-drive', '3062b.dat', C_MOTOR, 0, 0, 0),
                makePart('ac-sp-chuck', '4073.dat', C_FRAME, 0, 24, 0)
            ]
        },
        {
            name: 'pt_light_curtain.ldr',
            parts: [
                makePart('ac-lc-post', '3062b.dat', C_SAFETY, 0, -24, 0),
                makePart('ac-lc-cap', '3070b.dat', C_MOTOR, 0, -48, 0)
            ]
        },
        {
            name: 'pt_vision_camera.ldr',
            parts: [
                makePart('ac-vis-body', '3004.dat', C_MOTOR, 0, 0, 0),
                makePart('ac-vis-lens', '4073.dat', C_SENSOR, 0, 8, 20)
            ]
        },
        {
            name: 'pt_torque_transducer.ldr',
            parts: [
                makePart('ac-trq-ring', '3022.dat', C_SENSOR, 0, 0, 0),
                makePart('ac-trq-chip', '3069b.dat', C_ACTUATOR, 0, -8, 0)
            ]
        },
        {
            name: 'pt_plc_24v.ldr',
            parts: [
                makePart('ac-p24-box', '3001.dat', C_FRAME, 0, -12, 0),
                makePart('ac-p24-led', '3070b.dat', C_SENSOR, 0, -24, 0)
            ]
        },
        {
            name: 'pt_plc_48v.ldr',
            parts: [
                makePart('ac-p48-box-1', '3001.dat', C_FRAME, 0, -12, 0),
                makePart('ac-p48-box-2', '3001.dat', C_MOTOR, 0, -36, 0),
                makePart('ac-p48-led', '3070b.dat', C_ALERT, 0, -48, 0)
            ]
        },
        {
            name: 'pt_safety_hood.ldr',
            parts: [
                makePart('ac-hd-l', '3065.dat', C_HOOD, -80, -32, 0),
                makePart('ac-hd-r', '3065.dat', C_HOOD, 80, -32, 0),
                makePart('ac-hd-top', '3068b.dat', C_HOOD, 0, -64, 0)
            ]
        }
    ]

    const rootParts: CustomLDrawModelPart[] = [
        makePart(
            'ac-ct-1',
            'ct_compact_pick_place (ft_c_gantry_compact + ft_c_tool_gripper + ft_c_sens_curtain + ft_c_psu_24v).ldr',
            '16', 0, 0, 0, IDENTITY_ORIENTATION,
            'ct_compact_pick_place (ft_c_gantry_compact + ft_c_tool_gripper + ft_c_sens_curtain + ft_c_psu_24v).ldr'
        ),
        makePart(
            'ac-ct-2',
            'ct_compact_vacuum_pack (ft_c_gantry_compact + ft_c_tool_vacuum + ft_c_sens_vision + ft_c_sens_curtain + ft_c_psu_24v).ldr',
            '16', 0, 0, 0, IDENTITY_ORIENTATION,
            'ct_compact_vacuum_pack (ft_c_gantry_compact + ft_c_tool_vacuum + ft_c_sens_vision + ft_c_sens_curtain + ft_c_psu_24v).ldr'
        ),
        makePart(
            'ac-ct-3',
            'ct_compact_torque_screw (ft_c_gantry_compact + ft_c_tool_spindle + ft_c_sens_torque + ft_c_sens_curtain + ft_c_psu_24v + ft_oc_enclosure).ldr',
            '16', 0, 0, 0, IDENTITY_ORIENTATION,
            'ct_compact_torque_screw (ft_c_gantry_compact + ft_c_tool_spindle + ft_c_sens_torque + ft_c_sens_curtain + ft_c_psu_24v + ft_oc_enclosure).ldr'
        ),
        makePart(
            'ac-ct-4',
            'ct_extended_palletizer (ft_c_gantry_extended + ft_c_tool_vacuum + ft_c_sens_vision + ft_c_sens_curtain + ft_c_psu_48v).ldr',
            '16', 0, 0, 0, IDENTITY_ORIENTATION,
            'ct_extended_palletizer (ft_c_gantry_extended + ft_c_tool_vacuum + ft_c_sens_vision + ft_c_sens_curtain + ft_c_psu_48v).ldr'
        ),
        makePart(
            'ac-ct-5',
            'ct_extended_assembly (ft_c_gantry_extended + ft_c_tool_gripper + ft_c_sens_vision + ft_c_sens_torque + ft_c_sens_curtain + ft_c_psu_48v + ft_oc_enclosure).ldr',
            '16', 0, 0, 0, IDENTITY_ORIENTATION,
            'ct_extended_assembly (ft_c_gantry_extended + ft_c_tool_gripper + ft_c_sens_vision + ft_c_sens_torque + ft_c_sens_curtain + ft_c_psu_48v + ft_oc_enclosure).ldr'
        ),
        makePart(
            'ac-ct-6',
            'ct_extended_cleanroom (ft_c_gantry_extended + ft_c_tool_spindle + ft_c_sens_vision + ft_c_sens_torque + ft_c_sens_curtain + ft_c_psu_48v + ft_oc_enclosure).ldr',
            '16', 0, 0, 0, IDENTITY_ORIENTATION,
            'ct_extended_cleanroom (ft_c_gantry_extended + ft_c_tool_spindle + ft_c_sens_vision + ft_c_sens_torque + ft_c_sens_curtain + ft_c_psu_48v + ft_oc_enclosure).ldr'
        ),
        makePart('ac-ft-base', 'ft_mc_cell_base.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_mc_cell_base.ldr'),
        makePart('ac-ft-gantry', 'ft_ma_xor_gantry_span.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_ma_xor_gantry_span.ldr'),
        makePart('ac-ft-tool', 'ft_ma_xor_end_effector.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_ma_xor_end_effector.ldr'),
        makePart('ac-ft-sens', 'ft_ma_or_sensor_suite.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_ma_or_sensor_suite.ldr'),
        makePart('ac-ft-psu', 'ft_ma_xor_power_cabinet.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_ma_xor_power_cabinet.ldr'),
        makePart('ac-ft-hood', 'ft_oc_enclosure.ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_oc_enclosure.ldr'),
        makePart('ac-cst-1', 'ft_cst_spindle_torque(ft_c_tool_spindle -> ft_c_sens_torque).ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_cst_spindle_torque(ft_c_tool_spindle -> ft_c_sens_torque).ldr'),
        makePart('ac-cst-2', 'ft_cst_extended_power(ft_c_gantry_extended -> ft_c_psu_48v).ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_cst_extended_power(ft_c_gantry_extended -> ft_c_psu_48v).ldr'),
        makePart('ac-cst-3', 'ft_cst_safety_perimeter(ft_oc_enclosure -> ft_c_sens_curtain).ldr', '16', 0, 0, 0, IDENTITY_ORIENTATION, 'ft_cst_safety_perimeter(ft_oc_enclosure -> ft_c_sens_curtain).ldr')
    ]

    return {
        version: 2,
        rootName: 'Modular_Automation_Cell.ldr',
        parts: rootParts,
        submodels
    }
}
