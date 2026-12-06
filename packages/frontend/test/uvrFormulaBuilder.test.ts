import assert from 'node:assert/strict'
import test from 'node:test'

import { parseUvrBooleanExpression, validateUvrFormula } from 'productboard-ldraw'

import {
    analyzeFormulaSemantics,
    areFormulaTokensEqual,
    canonicalizeFormulaExpression,
    clearFormula,
    closeUnclosedParens,
    cycleOperator,
    deleteBackward,
    deleteForward,
    deleteToken,
    describeCaretPosition,
    explicitlyParenthesizeFormula,
    findMatchingParen,
    formatFormulaTokenChipLabel,
    FormulaBuilderState,
    FormulaFeatureOption,
    FormulaToken,
    getReferencedFeatureIdsFromTokens,
    groupFormulaFeatureOptions,
    insertFeature,
    insertGroup,
    insertOperator,
    mapIssueToMessage,
    moveCaret,
    pushHistory,
    stepOutOfGroup,
    toggleNot,
    tokensFromExpression,
    tokensToExpression,
    toReadableFormula,
    undo,
    validateFormulaBuilder
} from '../src/scripts/functions/uvrFormulaBuilder'

const LABELS: Record<string, string> = {
    ft_c_frame_large: 'Frame Large',
    ft_c_frame_medium: 'Frame Medium',
    ft_c_prop_small: 'Prop Small',
    ft_c_prop_large: 'Prop Large',
    ft_c_camera_hd: 'Camera HD'
}

const labelOf = (id: string): string => LABELS[id] ?? ''

test('tokensFromExpression and tokensToExpression roundtrip complete and incomplete formulas', () => {
    assert.deepEqual(tokensFromExpression(''), { ok: true, tokens: [] })
    assert.equal(tokensToExpression([]), '')

    const expressions = [
        'ft_c_frame_large',
        'ft_c_frame_large & ft_c_prop_large',
        'ft_c_frame_large | ft_c_frame_medium',
        '!(ft_c_frame_large & ft_c_prop_small)',
        '(ft_c_frame_large | ft_c_frame_medium) & !ft_c_prop_small',
        'ft_c_frame_large -> ft_c_prop_large',
        'ft_c_frame_large <-> ft_c_prop_large',
        '!!ft_c_frame_large',
        'ft_c_frame_large &',
        '(ft_c_frame_large',
        'ft_c_frame_large ft_c_prop_small',
        '()'
    ]
    for (const expr of expressions) {
        const first = tokensFromExpression(expr)
        assert.equal(first.ok, true, `Expected tokenization success for "${expr}"`)
        if (!first.ok) {
            continue
        }
        const serialized = tokensToExpression(first.tokens)
        assert.equal(serialized, expr)
        const second = tokensFromExpression(serialized)
        assert.equal(second.ok, true)
        if (second.ok) {
            assert.deepEqual(second.tokens, first.tokens)
        }
    }

    const normalized = tokensFromExpression('ft_c_frame_large.ldr && !ft_c_prop_small || ft_c_camera_hd')
    assert.equal(normalized.ok, true)
    if (normalized.ok) {
        assert.equal(
            tokensToExpression(normalized.tokens),
            'ft_c_frame_large & !ft_c_prop_small | ft_c_camera_hd'
        )
    }

    const invalidChar = tokensFromExpression('ft_c_frame_large & #')
    assert.equal(invalidChar.ok, false)
    if (invalidChar.ok === false) {
        assert.equal(invalidChar.error.code, 'unexpected_char')
        assert.equal(invalidChar.error.index, 19)
    }

    assert.equal(canonicalizeFormulaExpression('ft_c_frame_large|ft_c_prop_small&ft_c_camera_hd'), 'ft_c_frame_large | (ft_c_prop_small & ft_c_camera_hd)')
    assert.deepEqual(
        parseUvrBooleanExpression(canonicalizeFormulaExpression('ft_c_frame_large&&ft_c_prop_large')),
        parseUvrBooleanExpression('ft_c_frame_large & ft_c_prop_large')
    )
})

test('insertFeature handles empty, auto-AND after feature or rparen, direct after op/lparen/not, and joinOp', () => {
    // Empty -> [f]
    let state = clearFormula()
    state = insertFeature(state, 'ft_c_frame_large.ldr')
    assert.equal(tokensToExpression(state.tokens), 'ft_c_frame_large')
    assert.equal(state.caret, 1)

    // After feature -> auto-AND
    state = insertFeature(state, 'ft_c_prop_large')
    assert.equal(tokensToExpression(state.tokens), 'ft_c_frame_large & ft_c_prop_large')
    assert.equal(state.caret, 3)

    // With joinOp:'or' after feature
    state = insertFeature(state, 'ft_c_camera_hd', { joinOp: 'or' })
    assert.equal(tokensToExpression(state.tokens), 'ft_c_frame_large & ft_c_prop_large | ft_c_camera_hd')
    assert.equal(state.caret, 5)

    // After rparen -> auto-AND
    const parsedGroup = tokensFromExpression('(ft_c_frame_large | ft_c_frame_medium)')
    assert.equal(parsedGroup.ok, true)
    if (parsedGroup.ok) {
        const afterGroup = insertFeature(
            { tokens: parsedGroup.tokens, caret: parsedGroup.tokens.length },
            'ft_c_prop_small'
        )
        assert.equal(
            tokensToExpression(afterGroup.tokens),
            '(ft_c_frame_large | ft_c_frame_medium) & ft_c_prop_small'
        )
    }

    // Direct insert after operator, lparen, and not
    const afterOp = insertFeature(
        { tokens: [{ kind: 'feature', id: 'ft_a' }, { kind: 'op', op: 'or' }], caret: 2 },
        'ft_b'
    )
    assert.equal(tokensToExpression(afterOp.tokens), 'ft_a | ft_b')
    assert.equal(afterOp.caret, 3)

    const afterLparen = insertFeature(
        { tokens: [{ kind: 'lparen' }, { kind: 'rparen' }], caret: 1 },
        'ft_a'
    )
    assert.equal(tokensToExpression(afterLparen.tokens), '(ft_a)')
    assert.equal(afterLparen.caret, 2)

    const afterNot = insertFeature(
        { tokens: [{ kind: 'not' }], caret: 1 },
        'ft_a'
    )
    assert.equal(tokensToExpression(afterNot.tokens), '!ft_a')
    assert.equal(afterNot.caret, 2)

    // Mid-insert before existing feature adds trailing joinOp
    const beforeFeature = insertFeature(
        { tokens: [{ kind: 'feature', id: 'ft_b' }], caret: 0 },
        'ft_a'
    )
    assert.equal(tokensToExpression(beforeFeature.tokens), 'ft_a & ft_b')
    assert.equal(beforeFeature.caret, 1)

    // Empty feature ID is a no-op
    assert.deepEqual(insertFeature(afterNot, '   '), afterNot)
})

test('insertOperator replaces preceding operator, ignores start/lparen/not, and cycleOperator toggles and/or', () => {
    // At start -> no-op
    const empty = clearFormula()
    assert.deepEqual(insertOperator(empty, 'and'), empty)

    // After lparen or not -> no-op
    const openParen: FormulaBuilderState = { tokens: [{ kind: 'lparen' }, { kind: 'rparen' }], caret: 1 }
    assert.deepEqual(insertOperator(openParen, 'and'), openParen)
    const afterNot: FormulaBuilderState = { tokens: [{ kind: 'not' }], caret: 1 }
    assert.deepEqual(insertOperator(afterNot, 'or'), afterNot)

    // After feature -> inserts operator; subsequent insertOperator replaces it
    let s = insertFeature(empty, 'ft_a')
    s = insertOperator(s, 'and')
    assert.equal(tokensToExpression(s.tokens), 'ft_a &')
    assert.equal(s.caret, 2)

    s = insertOperator(s, 'or')
    assert.equal(tokensToExpression(s.tokens), 'ft_a |')
    assert.equal(s.caret, 2)

    s = insertOperator(s, 'implies')
    assert.equal(tokensToExpression(s.tokens), 'ft_a ->')

    s = insertOperator(s, 'iff')
    assert.equal(tokensToExpression(s.tokens), 'ft_a <->')

    //cycleOperator toggles and <-> or and supports explicit targetOp
    let bin: FormulaBuilderState = {
        tokens: [
            { kind: 'feature', id: 'ft_a' },
            { kind: 'op', op: 'and' },
            { kind: 'feature', id: 'ft_b' }
        ],
        caret: 3
    }
    bin = cycleOperator(bin, 1)
    assert.equal(tokensToExpression(bin.tokens), 'ft_a | ft_b')
    bin = cycleOperator(bin, 1)
    assert.equal(tokensToExpression(bin.tokens), 'ft_a & ft_b')
    bin = cycleOperator(bin, 1, 'implies')
    assert.equal(tokensToExpression(bin.tokens), 'ft_a -> ft_b')
    // Cycling non-and/or returns to 'and'
    bin = cycleOperator(bin, 1)
    assert.equal(tokensToExpression(bin.tokens), 'ft_a & ft_b')

    // Non-operator index is no-op
    assert.deepEqual(cycleOperator(bin, 0), bin)
})

test('toggleNot toggles negation on features and groups, insertGroup places caret inside, and stepOutOfGroup exits or closes', () => {
    // Toggle via tokenIndex on feature (on / off)
    let s: FormulaBuilderState = {
        tokens: [
            { kind: 'feature', id: 'ft_a' },
            { kind: 'op', op: 'and' },
            { kind: 'feature', id: 'ft_b' }
        ],
        caret: 3
    }
    s = toggleNot(s, 0)
    assert.equal(tokensToExpression(s.tokens), '!ft_a & ft_b')
    assert.equal(s.caret, 4)

    s = toggleNot(s, 1) // ft_a is now at index 1
    assert.equal(tokensToExpression(s.tokens), 'ft_a & ft_b')
    assert.equal(s.caret, 3)

    // Toggle via caret (postfix after feature)
    s = toggleNot(s)
    assert.equal(tokensToExpression(s.tokens), 'ft_a & !ft_b')
    assert.equal(s.caret, 4)
    s = toggleNot(s)
    assert.equal(tokensToExpression(s.tokens), 'ft_a & ft_b')
    assert.equal(s.caret, 3)

    // Prefix NOT before inserting feature
    let prefix = clearFormula()
    prefix = toggleNot(prefix)
    assert.equal(tokensToExpression(prefix.tokens), '!')
    prefix = insertFeature(prefix, 'ft_a')
    assert.equal(tokensToExpression(prefix.tokens), '!ft_a')

    // insertGroup places caret between '(' and ')', and auto-ANDs after feature
    let g = insertGroup(clearFormula())
    assert.deepEqual(g.tokens, [{ kind: 'lparen' }, { kind: 'rparen' }])
    assert.equal(g.caret, 1)
    g = insertFeature(g, 'ft_a')
    g = insertOperator(g, 'or')
    g = insertFeature(g, 'ft_b')
    assert.equal(tokensToExpression(g.tokens), '(ft_a | ft_b)')
    assert.equal(g.caret, 4)

    // stepOutOfGroup moves caret right after matching ')'
    g = stepOutOfGroup(g)
    assert.equal(g.caret, 5)

    // Toggle NOT on group via lparen, rparen, and caret after rparen
    g = toggleNot(g, 0)
    assert.equal(tokensToExpression(g.tokens), '!(ft_a | ft_b)')
    assert.equal(g.caret, 6)
    g = toggleNot(g, 5) // via rparen
    assert.equal(tokensToExpression(g.tokens), '(ft_a | ft_b)')
    assert.equal(g.caret, 5)
    g = toggleNot(g) // via caret after rparen
    assert.equal(tokensToExpression(g.tokens), '!(ft_a | ft_b)')

    // Nested groups: stepOutOfGroup steps out one level at a time
    const nestedParsed = tokensFromExpression('((ft_a) | ft_b)')
    assert.equal(nestedParsed.ok, true)
    if (nestedParsed.ok) {
        const inner = stepOutOfGroup({ tokens: nestedParsed.tokens, caret: 3 })
        assert.equal(inner.caret, 4)
        const outer = stepOutOfGroup(inner)
        assert.equal(outer.caret, 7)
    }

    // Unclosed group: stepOutOfGroup closes it
    const unclosed = tokensFromExpression('(ft_a')
    assert.equal(unclosed.ok, true)
    if (unclosed.ok) {
        const closed = stepOutOfGroup({ tokens: unclosed.tokens, caret: unclosed.tokens.length })
        assert.equal(tokensToExpression(closed.tokens), '(ft_a)')
    }

    // Top-level stepOutOfGroup is a no-op
    const topLevel: FormulaBuilderState = { tokens: [{ kind: 'feature', id: 'ft_a' }], caret: 1 }
    assert.deepEqual(stepOutOfGroup(topLevel), topLevel)

    // insertGroup after feature inserts auto-AND
    const afterFeatGroup = insertGroup({ tokens: [{ kind: 'feature', id: 'ft_a' }], caret: 1 })
    assert.equal(tokensToExpression(afterFeatGroup.tokens), 'ft_a & ()')
    assert.equal(afterFeatGroup.caret, 3)
})

test('deleteBackward, deleteForward, and deleteToken remove matching parentheses pairwise while preserving inner content and respecting caret bounds', () => {
    const parsed = tokensFromExpression('ft_a & (ft_b | ft_c)')
    assert.equal(parsed.ok, true)
    if (!parsed.ok) {
        return
    }
    const tokens = parsed.tokens
    assert.equal(findMatchingParen(tokens, 2), 6)
    assert.equal(findMatchingParen(tokens, 6), 2)
    assert.equal(findMatchingParen(tokens, 0), -1)

    // deleteToken on '(' deletes '(' and partner ')', keeps inner content
    const afterDeleteLparen = deleteToken({ tokens, caret: 4 }, 2)
    assert.equal(tokensToExpression(afterDeleteLparen.tokens), 'ft_a & ft_b | ft_c')
    assert.equal(afterDeleteLparen.caret, 3)

    // deleteBackward right after '(' deletes '(' and partner ')'
    const afterBackLparen = deleteBackward({ tokens, caret: 3 })
    assert.equal(tokensToExpression(afterBackLparen.tokens), 'ft_a & ft_b | ft_c')
    assert.equal(afterBackLparen.caret, 2)

    // deleteForward right before '(' deletes '(' and partner ')'
    const afterFwdLparen = deleteForward({ tokens, caret: 2 })
    assert.equal(tokensToExpression(afterFwdLparen.tokens), 'ft_a & ft_b | ft_c')
    assert.equal(afterFwdLparen.caret, 2)

    // deleteBackward right after ')' deletes ')' and partner '('
    const afterBackRparen = deleteBackward({ tokens, caret: 7 })
    assert.equal(tokensToExpression(afterBackRparen.tokens), 'ft_a & ft_b | ft_c')
    assert.equal(afterBackRparen.caret, 5)

    // Caret boundaries: 0 for deleteBackward, len for deleteForward
    const atStart: FormulaBuilderState = { tokens: [...tokens], caret: 0 }
    assert.deepEqual(deleteBackward(atStart), atStart)
    const atEnd: FormulaBuilderState = { tokens: [...tokens], caret: tokens.length }
    assert.deepEqual(deleteForward(atEnd), atEnd)

    // Unmatched '(' or ')' deletes only itself
    const unmatchedOpen = deleteBackward({ tokens: [{ kind: 'lparen' }, { kind: 'feature', id: 'ft_a' }], caret: 1 })
    assert.equal(tokensToExpression(unmatchedOpen.tokens), 'ft_a')
    assert.equal(unmatchedOpen.caret, 0)

    const unmatchedClose = deleteForward({ tokens: [{ kind: 'feature', id: 'ft_a' }, { kind: 'rparen' }], caret: 1 })
    assert.equal(tokensToExpression(unmatchedClose.tokens), 'ft_a')
    assert.equal(unmatchedClose.caret, 1)
})

test('undo stack caps history at 50 entries and restores state after clearFormula', () => {
    let stack: FormulaBuilderState[] = []
    for (let i = 1; i <= 60; i++) {
        stack = pushHistory(stack, { tokens: [{ kind: 'feature', id: `ft_${i}` }], caret: 1 })
    }
    assert.equal(stack.length, 50)
    assert.equal((stack[0]?.tokens[0] as Extract<FormulaToken, { kind: 'feature' }>).id, 'ft_11')
    assert.equal((stack[49]?.tokens[0] as Extract<FormulaToken, { kind: 'feature' }>).id, 'ft_60')

    // Clear is undoable
    let current = insertFeature(clearFormula(), 'ft_c_frame_large')
    current = insertFeature(current, 'ft_c_prop_small')
    const savedBeforeClear = current
    const undoStack = pushHistory([], current)
    current = clearFormula()
    assert.equal(current.tokens.length, 0)

    const undone = undo(undoStack)
    assert.ok(undone.state)
    assert.equal(areFormulaTokensEqual(undone.state.tokens, savedBeforeClear.tokens), true)
    assert.equal(undone.state.caret, savedBeforeClear.caret)
    assert.equal(undone.stack.length, 0)

    const emptyUndo = undo(undone.stack)
    assert.equal(emptyUndo.state, null)
    assert.deepEqual(emptyUndo.stack, [])
})

test('toReadableFormula formats labels, humanizeUvrIdentifier fallback, explicit mixed AND/OR parens, and REQUIRES/IFF', () => {
    // Labels + NOT + group
    assert.equal(
        toReadableFormula('(ft_c_frame_large | ft_c_frame_medium) & !ft_c_prop_small', labelOf),
        '(Frame Large OR Frame Medium) AND NOT Prop Small'
    )

    // Fallback to humanizeUvrIdentifier when labelOf returns empty
    assert.equal(
        toReadableFormula('ft_c_frame_large -> ft_c_landing_gear', labelOf),
        'Frame Large REQUIRES Landing Gear'
    )

    // Explicit parentheses when mixing AND and OR
    assert.equal(
        toReadableFormula('ft_c_frame_large | ft_c_prop_small & ft_c_camera_hd', labelOf),
        'Frame Large OR (Prop Small AND Camera HD)'
    )
    assert.equal(
        toReadableFormula('ft_c_frame_large & ft_c_prop_small | ft_c_camera_hd', labelOf),
        '(Frame Large AND Prop Small) OR Camera HD'
    )

    // IFF and negated group
    assert.equal(
        toReadableFormula('!(ft_c_frame_large & ft_c_prop_small)', labelOf),
        'NOT (Frame Large AND Prop Small)'
    )
    assert.equal(
        toReadableFormula('ft_c_frame_large <-> ft_c_prop_large', labelOf),
        'Frame Large IF AND ONLY IF Prop Large'
    )

    // Token array input for incomplete formula falls back cleanly
    const incomplete = tokensFromExpression('(ft_c_frame_large |')
    assert.equal(incomplete.ok, true)
    if (incomplete.ok) {
        assert.equal(toReadableFormula(incomplete.tokens, labelOf), '(Frame Large OR')
    }
    assert.equal(toReadableFormula([], labelOf), '')
})

test('mapIssueToMessage and validateFormulaBuilder map every issue code to clean English UI text without raw token names', () => {
    const known = Object.keys(LABELS)
    const forbiddenRawTokens = /\b(?:rparen|lparen|ident)\b/i

    const expectCleanMessage = (msg: string, expectedSubstring: string) => {
        assert.ok(msg.includes(expectedSubstring), `Expected "${msg}" to include "${expectedSubstring}"`)
        assert.equal(forbiddenRawTokens.test(msg), false, `Message leaked raw token name: "${msg}"`)
    }

    // 1. empty
    const emptyRes = validateFormulaBuilder('', { knownFeatureIds: known, labelOf })
    assert.equal(emptyRes.valid, false)
    assert.equal(emptyRes.isEmpty, true)
    assert.equal(emptyRes.alertError, null)
    assert.equal(emptyRes.hint, 'Pick a feature to start the formula.')
    expectCleanMessage(emptyRes.firstError?.message || '', 'Pick a feature to start the formula.')

    // 2. missing_operand (after binary op, NOT, and leading binary op)
    const missingAfterAnd = validateFormulaBuilder('ft_c_frame_large &', { knownFeatureIds: known, labelOf })
    assert.equal(missingAfterAnd.valid, false)
    expectCleanMessage(missingAfterAnd.firstError?.message || '', 'Add a feature after "AND".')
    assert.deepEqual(missingAfterAnd.invalidTokenIndices, [1])

    const missingAfterNot = validateFormulaBuilder('!', { knownFeatureIds: known, labelOf })
    expectCleanMessage(missingAfterNot.firstError?.message || '', 'Add a feature after "NOT".')
    assert.deepEqual(missingAfterNot.invalidTokenIndices, [0])

    const missingAfterReq = validateFormulaBuilder('ft_c_frame_large ->', { knownFeatureIds: known, labelOf })
    expectCleanMessage(missingAfterReq.firstError?.message || '', 'Add a feature after "REQUIRES".')

    const missingBeforeOp = validateFormulaBuilder('& ft_c_frame_large', { knownFeatureIds: known, labelOf })
    expectCleanMessage(missingBeforeOp.firstError?.message || '', 'Add a feature before "AND".')

    // 3. missing_operator
    const missingOp = validateFormulaBuilder('ft_c_frame_large ft_c_prop_small', { knownFeatureIds: known, labelOf })
    expectCleanMessage(missingOp.firstError?.message || '', 'Add AND or OR between "Frame Large" and "Prop Small".')
    assert.deepEqual(missingOp.invalidTokenIndices, [1])

    // 4. unclosed_paren
    const unclosed = validateFormulaBuilder('(ft_c_frame_large', { knownFeatureIds: known, labelOf })
    expectCleanMessage(unclosed.firstError?.message || '', 'Close the open parenthesis.')
    assert.deepEqual(unclosed.invalidTokenIndices, [0])

    // 5. unexpected_rparen
    const extraRparen = validateFormulaBuilder('ft_c_frame_large)', { knownFeatureIds: known, labelOf })
    expectCleanMessage(extraRparen.firstError?.message || '', 'Remove the extra closing parenthesis.')
    assert.deepEqual(extraRparen.invalidTokenIndices, [1])

    // 6. empty_group
    const emptyGroup = validateFormulaBuilder('()', { knownFeatureIds: known, labelOf })
    expectCleanMessage(emptyGroup.firstError?.message || '', 'Parentheses are empty — add a feature inside.')
    assert.deepEqual(emptyGroup.invalidTokenIndices, [0, 1])

    // 7. unknown_feature
    const unknown = validateFormulaBuilder('ft_c_frame_large & ft_c_missing', { knownFeatureIds: known, labelOf })
    assert.equal(unknown.valid, false)
    expectCleanMessage(unknown.firstError?.message || '', 'Unknown feature "ft_c_missing" — pick it from the list or remove it.')
    assert.deepEqual(unknown.unknownTokenIndices, [2])
    assert.deepEqual(unknown.invalidTokenIndices, [2])

    // 8. unexpected_char
    const badChar = validateFormulaBuilder('ft_a & #', { knownFeatureIds: known, labelOf })
    assert.equal(badChar.canSwitchToBuilder, false)
    expectCleanMessage(badChar.firstError?.message || '', 'Unsupported character "#" at position 8.')

    // 9. duplicate_name
    const dup = validateFormulaBuilder('ft_c_frame_large -> ft_c_prop_large', {
        knownFeatureIds: known,
        labelOf,
        ruleName: 'Lift Rule',
        duplicateName: true
    })
    assert.equal(dup.valid, false)
    expectCleanMessage(dup.firstError?.message || '', 'A rule named "Lift Rule" already exists.')

    // 10. mixed_and_or warning (does not block valid)
    const mixed = validateFormulaBuilder('ft_c_frame_large | ft_c_prop_small & ft_c_camera_hd', {
        knownFeatureIds: known,
        labelOf
    })
    assert.equal(mixed.valid, true)
    assert.equal(mixed.warnings.length, 1)
    expectCleanMessage(
        mixed.warnings[0]?.message || '',
        'AND is evaluated before OR. Add parentheses to make the grouping explicit.'
    )

    // 11. semantic warnings: tautology & unsatisfiable
    assert.equal(analyzeFormulaSemantics('ft_c_frame_large | !ft_c_frame_large'), 'tautology')
    assert.equal(analyzeFormulaSemantics('ft_c_frame_large & !ft_c_frame_large'), 'unsatisfiable')
    assert.equal(analyzeFormulaSemantics('ft_c_frame_large -> ft_c_prop_large'), null)

    const taut = validateFormulaBuilder('ft_c_frame_large | !ft_c_frame_large', {
        knownFeatureIds: known,
        labelOf,
        checkSemantics: true
    })
    assert.equal(taut.valid, true)
    expectCleanMessage(taut.warnings[0]?.message || '', 'This rule is always true.')

    const unsat = validateFormulaBuilder('ft_c_frame_large & !ft_c_frame_large', {
        knownFeatureIds: known,
        labelOf,
        checkSemantics: true
    })
    assert.equal(unsat.valid, true)
    expectCleanMessage(unsat.warnings[0]?.message || '', 'This rule can never be satisfied.')

    // Verify mapIssueToMessage directly without token context never leaks rparen/ident
    const rawFromLdraw = validateUvrFormula('()')
    assert.equal(rawFromLdraw.valid, false)
    expectCleanMessage(mapIssueToMessage(rawFromLdraw.errors[0], labelOf), 'Parentheses are empty')
})

test('quick-fixes, palette grouping, caret helpers, and chip labels behave consistently', () => {
    // closeUnclosedParens quick-fix
    const unclosed = tokensFromExpression('(ft_c_frame_large & (ft_c_prop_small')
    assert.equal(unclosed.ok, true)
    if (unclosed.ok) {
        const fixed = closeUnclosedParens({ tokens: unclosed.tokens, caret: 2 })
        assert.equal(tokensToExpression(fixed.tokens), '(ft_c_frame_large & (ft_c_prop_small))')
        assert.equal(fixed.caret, fixed.tokens.length)
    }

    // explicitlyParenthesizeFormula quick-fix
    const mixed = tokensFromExpression('ft_c_frame_large | ft_c_prop_small & ft_c_camera_hd')
    assert.equal(mixed.ok, true)
    if (mixed.ok) {
        const grouped = explicitlyParenthesizeFormula({ tokens: mixed.tokens, caret: 0 })
        assert.equal(tokensToExpression(grouped.tokens), 'ft_c_frame_large | (ft_c_prop_small & ft_c_camera_hd)')
        assert.equal(validateUvrFormula(tokensToExpression(grouped.tokens)).warnings.length, 0)
    }

    // groupFormulaFeatureOptions: alphabetical groups, 'Other' last, duplicate label disambiguation, search
    const paletteOptions: FormulaFeatureOption[] = [
        { id: 'ft_c_misc', label: 'Sensor' },
        { id: 'ft_c_prop_small', label: 'Small', groupLabel: 'Propellers' },
        { id: 'ft_c_frame_small', label: 'Small', groupLabel: 'Frame Size' },
        { id: 'ft_c_frame_large', label: 'Frame Large', groupLabel: 'Frame Size' }
    ]
    const groups = groupFormulaFeatureOptions(paletteOptions)
    assert.deepEqual(groups.map(g => g.groupLabel), ['Frame Size', 'Propellers', 'Other'])
    assert.deepEqual(groups[0]?.options.map(o => o.displayLabel), ['Small (Frame Size)', 'Frame Large'])
    assert.deepEqual(groups[1]?.options.map(o => o.displayLabel), ['Small (Propellers)'])
    assert.deepEqual(groups[2]?.options.map(o => o.displayLabel), ['Sensor'])

    const filtered = groupFormulaFeatureOptions(paletteOptions, 'prop')
    assert.equal(filtered.length, 1)
    assert.equal(filtered[0]?.groupLabel, 'Propellers')

    // Caret, referenced features, and chip labels
    const seq: FormulaToken[] = [
        { kind: 'feature', id: 'ft_c_frame_large' },
        { kind: 'op', op: 'and' },
        { kind: 'feature', id: 'ft_c_prop_small' }
    ]
    assert.deepEqual(getReferencedFeatureIdsFromTokens(seq), ['ft_c_frame_large', 'ft_c_prop_small'])
    assert.equal(moveCaret({ tokens: seq, caret: 0 }, 99).caret, 3)
    assert.equal(moveCaret({ tokens: seq, caret: 2 }, -5).caret, 0)
    assert.equal(describeCaretPosition(seq, 0, labelOf), 'Insert position at start')
    assert.equal(describeCaretPosition(seq, 1, labelOf), 'Insert position after Frame Large')
    assert.equal(
        formatFormulaTokenChipLabel(seq[0], 0, 3, labelOf),
        'Feature Frame Large, position 1 of 3'
    )
    assert.equal(
        formatFormulaTokenChipLabel(seq[1], 1, 3, labelOf),
        'Operator AND, press Enter to switch to OR, position 2 of 3'
    )
})
