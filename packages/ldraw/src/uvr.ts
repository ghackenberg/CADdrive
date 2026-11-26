import {
    customDocumentToLDrawText,
    CustomLDrawDocument,
    CustomLDrawModel,
    CustomLDrawModelPart,
    CustomLDrawSubmodel,
    ldrawModelToCustomDocument,
    normalizeCustomLDrawModel
} from './custom'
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
// Boolean Expression Parser & Evaluator for ft_cst_[Name]([Expr])
// ============================================================================

type ExprToken =
    | { kind: 'not' }
    | { kind: 'and' }
    | { kind: 'or' }
    | { kind: 'implies' }
    | { kind: 'iff' }
    | { kind: 'lparen' }
    | { kind: 'rparen' }
    | { kind: 'ident'; value: string }

type ExprNode =
    | { kind: 'ident'; id: string }
    | { kind: 'not'; inner: ExprNode }
    | { kind: 'binary'; op: 'and' | 'or' | 'implies' | 'iff'; left: ExprNode; right: ExprNode }

function tokenizeBooleanExpr(input: string): ExprToken[] {
    const tokens: ExprToken[] = []
    let index = 0
    while (index < input.length) {
        const ch = input[index]
        if (/\s/.test(ch)) {
            index++
            continue
        }
        if (ch === '(') {
            tokens.push({ kind: 'lparen' })
            index++
            continue
        }
        if (ch === ')') {
            tokens.push({ kind: 'rparen' })
            index++
            continue
        }
        if (ch === '!') {
            tokens.push({ kind: 'not' })
            index++
            continue
        }
        if (ch === '&') {
            tokens.push({ kind: 'and' })
            index += input[index + 1] === '&' ? 2 : 1
            continue
        }
        if (ch === '|') {
            tokens.push({ kind: 'or' })
            index += input[index + 1] === '|' ? 2 : 1
            continue
        }
        if (input.startsWith('<->', index)) {
            tokens.push({ kind: 'iff' })
            index += 3
            continue
        }
        if (input.startsWith('->', index)) {
            tokens.push({ kind: 'implies' })
            index += 2
            continue
        }
        if (/[A-Za-z0-9_.-]/.test(ch)) {
            let end = index
            while (end < input.length && /[A-Za-z0-9_.-]/.test(input[end])) {
                end++
            }
            const ident = canonicalizeUvrId(input.slice(index, end))
            tokens.push({ kind: 'ident', value: ident })
            index = end
            continue
        }
        throw new Error(`Unexpected character "${ch}" in constraint expression`)
    }
    return tokens
}

function parseBooleanExprAst(input: string): ExprNode {
    const tokens = tokenizeBooleanExpr(input)
    if (tokens.length === 0) {
        throw new Error('Empty constraint expression')
    }
    let pos = 0

    const peek = (): ExprToken | undefined => tokens[pos]
    const consume = (): ExprToken => tokens[pos++]

    const parsePrimary = (): ExprNode => {
        const token = peek()
        if (!token) {
            throw new Error('Unexpected end of expression')
        }
        if (token.kind === 'not') {
            consume()
            return { kind: 'not', inner: parsePrimary() }
        }
        if (token.kind === 'lparen') {
            consume()
            const inner = parseIff()
            const close = consume()
            if (!close || close.kind !== 'rparen') {
                throw new Error('Missing closing parenthesis ")"')
            }
            return inner
        }
        if (token.kind === 'ident') {
            consume()
            return { kind: 'ident', id: token.value }
        }
        throw new Error(`Unexpected token "${token.kind}"`)
    }

    const parseAnd = (): ExprNode => {
        let left = parsePrimary()
        while (peek()?.kind === 'and') {
            consume()
            left = { kind: 'binary', op: 'and', left, right: parsePrimary() }
        }
        return left
    }

    const parseOr = (): ExprNode => {
        let left = parseAnd()
        while (peek()?.kind === 'or') {
            consume()
            left = { kind: 'binary', op: 'or', left, right: parseAnd() }
        }
        return left
    }

    const parseImplies = (): ExprNode => {
        const left = parseOr()
        if (peek()?.kind === 'implies') {
            consume()
            return { kind: 'binary', op: 'implies', left, right: parseImplies() }
        }
        return left
    }

    const parseIff = (): ExprNode => {
        let left = parseImplies()
        while (peek()?.kind === 'iff') {
            consume()
            left = { kind: 'binary', op: 'iff', left, right: parseImplies() }
        }
        return left
    }

    const ast = parseIff()
    if (pos < tokens.length) {
        throw new Error(`Unexpected trailing token "${tokens[pos].kind}"`)
    }
    return ast
}

function collectAstIdentifiers(node: ExprNode, out: Set<string>): void {
    if (node.kind === 'ident') {
        out.add(node.id)
    } else if (node.kind === 'not') {
        collectAstIdentifiers(node.inner, out)
    } else {
        collectAstIdentifiers(node.left, out)
        collectAstIdentifiers(node.right, out)
    }
}

function evaluateAst(node: ExprNode, isActive: (featureId: string) => boolean): boolean {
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

export function validateBooleanExpression(expression: string): {
    valid: boolean
    error?: string
    referencedFeatures: string[]
} {
    try {
        const ast = parseBooleanExprAst(expression)
        const refs = new Set<string>()
        collectAstIdentifiers(ast, refs)
        return { valid: true, referencedFeatures: Array.from(refs) }
    } catch (err) {
        return {
            valid: false,
            error: err instanceof Error ? err.message : 'Invalid expression',
            referencedFeatures: []
        }
    }
}

export function evaluateBooleanExpression(expression: string, activeFeatures: Set<string>): boolean {
    const ast = parseBooleanExprAst(expression)
    return evaluateAst(ast, id => activeFeatures.has(id))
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
