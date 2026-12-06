import * as React from 'react'

import { canonicalizeUvrId } from 'productboard-ldraw'

import {
    areFormulaTokensEqual,
    clearFormula,
    closeUnclosedParens,
    createEmptyFormulaState,
    createFormulaState,
    cycleOperator,
    deleteBackward,
    deleteForward,
    deleteToken,
    describeCaretPosition,
    explicitlyParenthesizeFormula,
    FORMULA_OPERATOR_META,
    FormulaBuilderState,
    FormulaFeatureOption,
    FormulaOp,
    FormulaToken,
    FormulaValidationResult,
    formatFormulaTokenChipLabel,
    getReferencedFeatureIdsFromTokens,
    groupFormulaFeatureOptions,
    insertFeature,
    insertGroup,
    insertOperator,
    moveCaret,
    pushHistory,
    resolveFeatureLabel,
    stepOutOfGroup,
    toggleNot,
    tokensFromExpression,
    tokensToExpression,
    toReadableFormula,
    undo as undoFormulaHistory,
    validateFormulaBuilder
} from '../../functions/uvrFormulaBuilder'
import {
    CheckIcon,
    CloseIcon,
    CodeIcon,
    ConflictIcon,
    SearchIcon,
    UndoIcon
} from '../icons/EditorIcons'

export interface ModelGraphFormulaBuilderProps {
    value: string
    featureOptions: readonly FormulaFeatureOption[]
    validation?: FormulaValidationResult
    disabled?: boolean
    open?: boolean
    inputId?: string
    showInlineError?: boolean
    tokenRowRef?: React.RefObject<HTMLDivElement>
    onChange: (nextExpression: string) => void
}

const FORMULA_STATUS_ID = 'model-graph-formula-status'
const FORMULA_PALETTE_ID = 'model-graph-formula-palette'
const FORMULA_USED_HINT_ID = 'model-graph-formula-used-hint'

function initializeBuilderFromValue(value: string): {
    builderState: FormulaBuilderState
    isExpertMode: boolean
} {
    const parsed = tokensFromExpression(value)
    if (parsed.ok) {
        return {
            builderState: createFormulaState(parsed.tokens),
            isExpertMode: false
        }
    }
    return {
        builderState: createEmptyFormulaState(),
        isExpertMode: Boolean(value.trim())
    }
}

export const ModelGraphFormulaBuilder: React.FC<ModelGraphFormulaBuilderProps> = ({
    value,
    featureOptions,
    validation: validationProp,
    disabled = false,
    open = true,
    inputId = 'model-graph-insert-formula',
    showInlineError = true,
    tokenRowRef,
    onChange
}) => {
    const [initial] = React.useState(() => initializeBuilderFromValue(value))
    const [builderState, setBuilderState] = React.useState<FormulaBuilderState>(initial.builderState)
    const [history, setHistory] = React.useState<FormulaBuilderState[]>([])
    const [isExpertMode, setIsExpertMode] = React.useState<boolean>(initial.isExpertMode)
    const [searchQuery, setSearchQuery] = React.useState('')
    const [showMoreOps, setShowMoreOps] = React.useState<boolean>(() =>
        initial.builderState.tokens.some(
            token => token.kind === 'op' && (token.op === 'implies' || token.op === 'iff')
        )
    )
    const [focusedChipIndex, setFocusedChipIndex] = React.useState<number>(() =>
        Math.max(0, initial.builderState.tokens.length - 1)
    )

    const lastEmittedRef = React.useRef<string>(value)
    const prevOpenRef = React.useRef<boolean>(open)
    const internalTokenRowRef = React.useRef<HTMLDivElement>(null)
    const resolvedTokenRowRef = tokenRowRef ?? internalTokenRowRef
    const searchInputRef = React.useRef<HTMLInputElement>(null)
    const toolbarRef = React.useRef<HTMLDivElement>(null)
    const chipRefs = React.useRef<Array<HTMLButtonElement | null>>([])
    const pendingFocusIndexRef = React.useRef<number | null>(null)

    React.useEffect(() => {
        if (open && !prevOpenRef.current) {
            const nextInit = initializeBuilderFromValue(value)
            setBuilderState(nextInit.builderState)
            setIsExpertMode(nextInit.isExpertMode)
            setHistory([])
            setSearchQuery('')
            setShowMoreOps(
                nextInit.builderState.tokens.some(
                    token => token.kind === 'op' && (token.op === 'implies' || token.op === 'iff')
                )
            )
            setFocusedChipIndex(Math.max(0, nextInit.builderState.tokens.length - 1))
            lastEmittedRef.current = value
        }
        prevOpenRef.current = open
    }, [open, value])

    React.useEffect(() => {
        if (value === lastEmittedRef.current) {
            return
        }
        lastEmittedRef.current = value
        const parsed = tokensFromExpression(value)
        if (parsed.ok) {
            setBuilderState(prev => {
                if (areFormulaTokensEqual(parsed.tokens, prev.tokens)) {
                    return prev
                }
                setFocusedChipIndex(Math.max(0, parsed.tokens.length - 1))
                return createFormulaState(parsed.tokens)
            })
            if (parsed.tokens.some(token => token.kind === 'op' && (token.op === 'implies' || token.op === 'iff'))) {
                setShowMoreOps(true)
            }
        } else if (value.trim()) {
            setIsExpertMode(true)
        }
    }, [value])

    React.useEffect(() => {
        const pendingIdx = pendingFocusIndexRef.current
        if (pendingIdx === null) {
            return
        }
        pendingFocusIndexRef.current = null
        if (pendingIdx === -1 || builderState.tokens.length === 0) {
            resolvedTokenRowRef.current?.focus?.()
            return
        }
        const bounded = Math.max(0, Math.min(builderState.tokens.length - 1, pendingIdx))
        chipRefs.current[bounded]?.focus?.()
    }, [builderState.tokens.length, resolvedTokenRowRef])

    const groupedOptions = React.useMemo(
        () => groupFormulaFeatureOptions(featureOptions, ''),
        [featureOptions]
    )

    const filteredGroups = React.useMemo(
        () => (searchQuery.trim() ? groupFormulaFeatureOptions(featureOptions, searchQuery) : groupedOptions),
        [featureOptions, groupedOptions, searchQuery]
    )

    const displayLabelById = React.useMemo(() => {
        const map = new Map<string, string>()
        for (const group of groupedOptions) {
            for (const option of group.options) {
                map.set(option.canonicalId, option.displayLabel)
                map.set(option.canonicalId.toLowerCase(), option.displayLabel)
                map.set(option.id, option.displayLabel)
            }
        }
        return map
    }, [groupedOptions])

    const knownFeatureIds = React.useMemo(
        () => featureOptions.map(opt => canonicalizeUvrId(opt.id) || opt.id.trim()).filter(Boolean),
        [featureOptions]
    )

    const validation = React.useMemo(() => {
        if (validationProp) {
            return validationProp
        }
        return validateFormulaBuilder(value, {
            knownFeatureIds,
            labelOf: displayLabelById,
            checkSemantics: true
        })
    }, [displayLabelById, knownFeatureIds, validationProp, value])

    const invalidIndexSet = React.useMemo(
        () => new Set<number>(validation.invalidTokenIndices),
        [validation.invalidTokenIndices]
    )
    const unknownIndexSet = React.useMemo(
        () => new Set<number>(validation.unknownTokenIndices),
        [validation.unknownTokenIndices]
    )

    const referencedFeatureSet = React.useMemo(() => {
        if (isExpertMode) {
            return new Set(validation.referencedFeatures.map(id => canonicalizeUvrId(id) || id))
        }
        return new Set(getReferencedFeatureIdsFromTokens(builderState.tokens))
    }, [builderState.tokens, isExpertMode, validation.referencedFeatures])

    const readablePreview = React.useMemo(() => {
        if (isExpertMode) {
            return toReadableFormula(value, displayLabelById)
        }
        return toReadableFormula(builderState.tokens, displayLabelById)
    }, [builderState.tokens, displayLabelById, isExpertMode, value])

    const caretAnnouncement = React.useMemo(
        () => describeCaretPosition(builderState.tokens, builderState.caret, displayLabelById),
        [builderState.caret, builderState.tokens, displayLabelById]
    )

    const commitState = React.useCallback((nextState: FormulaBuilderState, nextFocusIdx?: number) => {
        const tokensChanged = !areFormulaTokensEqual(nextState.tokens, builderState.tokens)
        if (tokensChanged) {
            setHistory(prev => pushHistory(prev, builderState))
        }
        setBuilderState(nextState)
        const resolvedFocus = nextFocusIdx !== undefined
            ? Math.max(0, Math.min(Math.max(0, nextState.tokens.length - 1), nextFocusIdx))
            : Math.max(0, nextState.caret > 0 ? nextState.caret - 1 : 0)
        setFocusedChipIndex(resolvedFocus)
        if (nextFocusIdx !== undefined) {
            pendingFocusIndexRef.current = nextState.tokens.length === 0 ? -1 : resolvedFocus
        }
        if (tokensChanged) {
            const nextExpr = tokensToExpression(nextState.tokens)
            if (nextExpr !== value) {
                lastEmittedRef.current = nextExpr
                onChange(nextExpr)
            }
        }
    }, [builderState, onChange, value])

    const handleUndo = React.useCallback(() => {
        if (disabled || isExpertMode || history.length === 0) {
            return
        }
        const { state: prevState, stack: nextStack } = undoFormulaHistory(history)
        if (!prevState) {
            return
        }
        setHistory(nextStack)
        setBuilderState(prevState)
        setFocusedChipIndex(Math.max(0, prevState.caret > 0 ? prevState.caret - 1 : prevState.tokens.length - 1))
        const nextExpr = tokensToExpression(prevState.tokens)
        if (nextExpr !== value) {
            lastEmittedRef.current = nextExpr
            onChange(nextExpr)
        }
    }, [disabled, history, isExpertMode, onChange, value])

    const handleClear = React.useCallback(() => {
        if (disabled) {
            return
        }
        const parsedCurrent = isExpertMode ? tokensFromExpression(value) : null
        const prevSnapshot = parsedCurrent && parsedCurrent.ok
            ? createFormulaState(parsedCurrent.tokens)
            : builderState
        if (prevSnapshot.tokens.length > 0) {
            setHistory(prev => pushHistory(prev, prevSnapshot))
        }
        const empty = clearFormula()
        setIsExpertMode(false)
        setBuilderState(empty)
        setFocusedChipIndex(0)
        if (value !== '') {
            lastEmittedRef.current = ''
            onChange('')
        }
    }, [builderState, disabled, isExpertMode, onChange, value])

    const handleInsertFeature = React.useCallback((featureId: string) => {
        if (disabled || isExpertMode) {
            return
        }
        commitState(insertFeature(builderState, featureId))
    }, [builderState, commitState, disabled, isExpertMode])

    const handleInsertOperator = React.useCallback((op: FormulaOp) => {
        if (disabled || isExpertMode) {
            return
        }
        commitState(insertOperator(builderState, op))
    }, [builderState, commitState, disabled, isExpertMode])

    const handleCycleOperator = React.useCallback((tokenIndex: number) => {
        if (disabled || isExpertMode) {
            return
        }
        commitState(cycleOperator(builderState, tokenIndex), tokenIndex)
    }, [builderState, commitState, disabled, isExpertMode])

    const handleToggleNot = React.useCallback((tokenIndex?: number) => {
        if (disabled || isExpertMode) {
            return
        }
        commitState(toggleNot(builderState, tokenIndex))
    }, [builderState, commitState, disabled, isExpertMode])

    const handleInsertGroup = React.useCallback(() => {
        if (disabled || isExpertMode) {
            return
        }
        commitState(insertGroup(builderState))
    }, [builderState, commitState, disabled, isExpertMode])

    const handleStepOutOfGroup = React.useCallback(() => {
        if (disabled || isExpertMode) {
            return
        }
        commitState(stepOutOfGroup(builderState))
    }, [builderState, commitState, disabled, isExpertMode])

    const handleDeleteToken = React.useCallback((tokenIndex: number, moveFocus = true) => {
        if (disabled || isExpertMode) {
            return
        }
        const next = deleteToken(builderState, tokenIndex)
        const nextFocus = next.tokens.length === 0
            ? -1
            : Math.max(0, Math.min(next.tokens.length - 1, tokenIndex - 1 >= 0 ? tokenIndex - 1 : 0))
        commitState(next, moveFocus ? nextFocus : undefined)
    }, [builderState, commitState, disabled, isExpertMode])

    const handleToggleExpertMode = React.useCallback(() => {
        if (disabled) {
            return
        }
        if (!isExpertMode) {
            setIsExpertMode(true)
            return
        }
        const parsed = tokensFromExpression(value)
        if (!parsed.ok) {
            return
        }
        if (!areFormulaTokensEqual(parsed.tokens, builderState.tokens)) {
            setHistory(prev => pushHistory(prev, builderState))
        }
        const nextState = createFormulaState(parsed.tokens)
        setBuilderState(nextState)
        setFocusedChipIndex(Math.max(0, nextState.tokens.length - 1))
        setIsExpertMode(false)
        if (parsed.tokens.some(token => token.kind === 'op' && (token.op === 'implies' || token.op === 'iff'))) {
            setShowMoreOps(true)
        }
    }, [builderState, disabled, isExpertMode, value])

    const applyQuickFixState = React.useCallback((transform: (state: FormulaBuilderState) => FormulaBuilderState) => {
        if (disabled) {
            return
        }
        const baseState = isExpertMode
            ? (() => {
                const parsed = tokensFromExpression(value)
                return parsed.ok ? createFormulaState(parsed.tokens) : null
            })()
            : builderState
        if (!baseState) {
            return
        }
        const next = transform(baseState)
        if (!areFormulaTokensEqual(next.tokens, baseState.tokens)) {
            setHistory(prev => pushHistory(prev, baseState))
        }
        setIsExpertMode(false)
        setBuilderState(next)
        setFocusedChipIndex(Math.max(0, next.tokens.length - 1))
        const nextExpr = tokensToExpression(next.tokens)
        if (nextExpr !== value) {
            lastEmittedRef.current = nextExpr
            onChange(nextExpr)
        }
    }, [builderState, disabled, isExpertMode, onChange, value])

    const handleTokenRowKeyDown = React.useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
        if (disabled || isExpertMode) {
            return
        }
        const { key, ctrlKey, metaKey, altKey } = event
        if (key === 'Escape') {
            return
        }
        if ((ctrlKey || metaKey) && key.toLowerCase() === 'z' && !event.shiftKey) {
            event.preventDefault()
            handleUndo()
            return
        }

        const total = builderState.tokens.length
        const activeIdx = Math.max(0, Math.min(Math.max(0, total - 1), focusedChipIndex))

        if (key === 'ArrowLeft') {
            event.preventDefault()
            if (total === 0) {
                return
            }
            const nextCaret = Math.max(0, builderState.caret - 1)
            const nextFocus = Math.max(0, Math.min(total - 1, nextCaret > 0 ? nextCaret - 1 : 0))
            commitState(moveCaret(builderState, nextCaret), nextFocus)
            return
        }
        if (key === 'ArrowRight') {
            event.preventDefault()
            if (total === 0) {
                return
            }
            const nextCaret = Math.min(total, builderState.caret + 1)
            const nextFocus = Math.max(0, Math.min(total - 1, nextCaret > 0 ? nextCaret - 1 : 0))
            commitState(moveCaret(builderState, nextCaret), nextFocus)
            return
        }
        if (key === 'Home') {
            event.preventDefault()
            commitState(moveCaret(builderState, 0), total === 0 ? -1 : 0)
            return
        }
        if (key === 'End') {
            event.preventDefault()
            commitState(moveCaret(builderState, total), total === 0 ? -1 : total - 1)
            return
        }
        if (key === 'Backspace') {
            event.preventDefault()
            if (builderState.caret > 0) {
                const next = deleteBackward(builderState)
                const nextFocus = next.tokens.length === 0 ? -1 : Math.max(0, next.caret - 1)
                commitState(next, nextFocus)
            }
            return
        }
        if (key === 'Delete') {
            event.preventDefault()
            if (total === 0) {
                return
            }
            if (builderState.caret < total) {
                const next = deleteForward(builderState)
                const nextFocus = next.tokens.length === 0 ? -1 : Math.min(next.tokens.length - 1, builderState.caret)
                commitState(next, nextFocus)
            } else {
                handleDeleteToken(activeIdx, true)
            }
            return
        }
        if (!ctrlKey && !metaKey && !altKey) {
            if (key === '!') {
                event.preventDefault()
                const tok = builderState.tokens[activeIdx]
                if (tok && (tok.kind === 'feature' || tok.kind === 'lparen' || tok.kind === 'rparen' || tok.kind === 'not')) {
                    commitState(toggleNot(builderState, activeIdx), activeIdx)
                } else {
                    commitState(toggleNot(builderState))
                }
                return
            }
            if (key === '&') {
                event.preventDefault()
                handleInsertOperator('and')
                return
            }
            if (key === '|') {
                event.preventDefault()
                handleInsertOperator('or')
                return
            }
            if (key === '(') {
                event.preventDefault()
                handleInsertGroup()
                return
            }
            if (key === ')') {
                event.preventDefault()
                handleStepOutOfGroup()
                return
            }
            if (/^[a-zA-Z0-9]$/.test(key)) {
                event.preventDefault()
                setSearchQuery(prev => prev + key)
                searchInputRef.current?.focus?.()
            }
        }
    }, [
        builderState,
        commitState,
        disabled,
        focusedChipIndex,
        handleDeleteToken,
        handleInsertGroup,
        handleInsertOperator,
        handleStepOutOfGroup,
        handleUndo,
        isExpertMode
    ])

    const handleToolbarKeyDown = React.useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'Home' && event.key !== 'End') {
            return
        }
        const container = toolbarRef.current
        if (!container) {
            return
        }
        const buttons = Array.from(container.querySelectorAll('button')).filter(
            btn => !btn.disabled
        )
        if (buttons.length === 0) {
            return
        }
        const active = typeof document !== 'undefined' ? document.activeElement : null
        const currentIndex = buttons.findIndex(btn => btn === active)
        let targetIndex = currentIndex >= 0 ? currentIndex : 0
        if (event.key === 'ArrowRight') {
            targetIndex = (targetIndex + 1) % buttons.length
        } else if (event.key === 'ArrowLeft') {
            targetIndex = (targetIndex - 1 + buttons.length) % buttons.length
        } else if (event.key === 'Home') {
            targetIndex = 0
        } else if (event.key === 'End') {
            targetIndex = buttons.length - 1
        }
        event.preventDefault()
        buttons[targetIndex]?.focus?.()
    }, [])

    const renderTokenChip = (token: FormulaToken, idx: number): React.ReactNode => {
        const isInvalid = invalidIndexSet.has(idx)
        const isUnknown = unknownIndexSet.has(idx)
        const isRovingActive = focusedChipIndex === idx || (focusedChipIndex >= builderState.tokens.length && idx === builderState.tokens.length - 1)
        const chipTabIndex = isRovingActive ? 0 : -1
        const ariaLabel = formatFormulaTokenChipLabel(token, idx, builderState.tokens.length, displayLabelById)

        if (token.kind === 'feature') {
            const label = resolveFeatureLabel(token.id, displayLabelById)
            const wrapperClass = [
                'model-graph-formula-token',
                'is-feature',
                isInvalid ? 'is-invalid' : '',
                isUnknown ? 'is-unknown' : ''
            ].filter(Boolean).join(' ')
            return (
                <span
                    key={`tok-${idx}`}
                    className={wrapperClass}
                    title={isUnknown ? `Unknown feature (${token.id})` : label}
                >
                    <button
                        type='button'
                        ref={el => { chipRefs.current[idx] = el }}
                        tabIndex={chipTabIndex}
                        className='model-graph-formula-token-main'
                        aria-label={ariaLabel}
                        disabled={disabled || isExpertMode}
                        onFocus={() => setFocusedChipIndex(idx)}
                        onClick={event => {
                            event.stopPropagation()
                            commitState(moveCaret(builderState, idx + 1))
                            setFocusedChipIndex(idx)
                        }}
                    >
                        <span>{label}</span>
                    </button>
                    <button
                        type='button'
                        tabIndex={-1}
                        className='model-graph-formula-token-remove'
                        aria-label={`Remove ${label}`}
                        title={`Remove ${label}`}
                        disabled={disabled || isExpertMode}
                        onClick={event => {
                            event.stopPropagation()
                            handleDeleteToken(idx, true)
                        }}
                    >
                        ×
                    </button>
                </span>
            )
        }

        if (token.kind === 'op') {
            const opMeta = FORMULA_OPERATOR_META[token.op]
            const opClass = [
                'model-graph-formula-token',
                'is-operator',
                isInvalid ? 'is-invalid' : ''
            ].filter(Boolean).join(' ')
            return (
                <button
                    key={`tok-${idx}`}
                    type='button'
                    ref={el => { chipRefs.current[idx] = el }}
                    tabIndex={chipTabIndex}
                    className={opClass}
                    aria-label={ariaLabel}
                    title='Click to switch between AND and OR'
                    disabled={disabled || isExpertMode}
                    onFocus={() => setFocusedChipIndex(idx)}
                    onClick={event => {
                        event.stopPropagation()
                        handleCycleOperator(idx)
                    }}
                >
                    {opMeta.shortLabel}
                </button>
            )
        }

        if (token.kind === 'not') {
            const notClass = [
                'model-graph-formula-token',
                'is-not',
                isInvalid ? 'is-invalid' : ''
            ].filter(Boolean).join(' ')
            return (
                <button
                    key={`tok-${idx}`}
                    type='button'
                    ref={el => { chipRefs.current[idx] = el }}
                    tabIndex={chipTabIndex}
                    className={notClass}
                    aria-label={ariaLabel}
                    title='Click to remove NOT'
                    disabled={disabled || isExpertMode}
                    onFocus={() => setFocusedChipIndex(idx)}
                    onClick={event => {
                        event.stopPropagation()
                        handleToggleNot(idx)
                    }}
                >
                    NOT
                </button>
            )
        }

        const parenChar = token.kind === 'lparen' ? '(' : ')'
        const parenClass = [
            'model-graph-formula-token',
            'is-paren',
            isInvalid ? 'is-invalid' : ''
        ].filter(Boolean).join(' ')
        return (
            <button
                key={`tok-${idx}`}
                type='button'
                ref={el => { chipRefs.current[idx] = el }}
                tabIndex={chipTabIndex}
                className={parenClass}
                aria-label={ariaLabel}
                disabled={disabled || isExpertMode}
                onFocus={() => setFocusedChipIndex(idx)}
                onClick={event => {
                    event.stopPropagation()
                    commitState(moveCaret(builderState, idx + 1))
                    setFocusedChipIndex(idx)
                }}
            >
                {parenChar}
            </button>
        )
    }

    const canUndo = !disabled && !isExpertMode && history.length > 0
    const canClear = !disabled && (builderState.tokens.length > 0 || value.trim().length > 0)

    return (
        <fieldset className='model-graph-formula-builder'>
            <legend className='model-graph-formula-legend'>Formula</legend>

            <div className='model-graph-formula-header'>
                <span className='app-modal-label'>Visual formula builder</span>
                <div className='model-graph-formula-actions'>
                    <button
                        type='button'
                        className='model-graph-formula-action-btn'
                        aria-label='Undo formula edit'
                        title='Undo (Ctrl+Z)'
                        disabled={!canUndo}
                        onClick={handleUndo}
                    >
                        <UndoIcon/>
                        <span>Undo</span>
                    </button>
                    <button
                        type='button'
                        className='model-graph-formula-action-btn'
                        aria-label='Clear formula'
                        title='Clear formula'
                        disabled={!canClear}
                        onClick={handleClear}
                    >
                        <CloseIcon/>
                        <span>Clear</span>
                    </button>
                </div>
            </div>

            <div
                ref={resolvedTokenRowRef}
                role='group'
                className={`model-graph-formula-tokens${isExpertMode ? ' is-expert-readonly' : ''}`}
                aria-label='Formula tokens'
                aria-describedby={FORMULA_STATUS_ID}
                tabIndex={!isExpertMode && builderState.tokens.length === 0 ? 0 : -1}
                onKeyDown={handleTokenRowKeyDown}
                onClick={() => {
                    if (!disabled && !isExpertMode) {
                        commitState(moveCaret(builderState, builderState.tokens.length))
                    }
                }}
            >
                {builderState.tokens.length === 0 ? (
                    <>
                        {!isExpertMode && (
                            <span className='model-graph-formula-caret' aria-hidden='true'/>
                        )}
                        <span className='model-graph-formula-placeholder'>
                            {isExpertMode
                                ? 'Editing formula syntax directly below.'
                                : 'Pick a feature below to start building.'}
                        </span>
                    </>
                ) : (
                    <>
                        {builderState.tokens.map((token, idx) => (
                            <React.Fragment key={`frag-${idx}`}>
                                {!isExpertMode && builderState.caret === idx && (
                                    <span className='model-graph-formula-caret' aria-hidden='true'/>
                                )}
                                {renderTokenChip(token, idx)}
                            </React.Fragment>
                        ))}
                        {!isExpertMode && builderState.caret >= builderState.tokens.length && (
                            <span className='model-graph-formula-caret' aria-hidden='true'/>
                        )}
                    </>
                )}
            </div>

            <div
                ref={toolbarRef}
                className='model-graph-formula-toolbar'
                role='toolbar'
                aria-label='Insert operator'
                onKeyDown={handleToolbarKeyDown}
            >
                <span className='model-graph-formula-toolbar-label'>Insert:</span>
                <button
                    type='button'
                    className='model-graph-formula-op'
                    aria-label='Insert AND operator'
                    aria-keyshortcuts='&'
                    disabled={disabled || isExpertMode}
                    onClick={() => handleInsertOperator('and')}
                >
                    AND
                </button>
                <button
                    type='button'
                    className='model-graph-formula-op'
                    aria-label='Insert OR operator'
                    aria-keyshortcuts='|'
                    disabled={disabled || isExpertMode}
                    onClick={() => handleInsertOperator('or')}
                >
                    OR
                </button>
                <button
                    type='button'
                    className='model-graph-formula-op'
                    aria-label='Toggle NOT'
                    aria-keyshortcuts='!'
                    disabled={disabled || isExpertMode}
                    onClick={() => handleToggleNot()}
                >
                    NOT
                </button>
                <button
                    type='button'
                    className='model-graph-formula-op'
                    aria-label='Insert parentheses group'
                    aria-keyshortcuts='('
                    disabled={disabled || isExpertMode}
                    onClick={handleInsertGroup}
                >
                    ( )
                </button>
                <button
                    type='button'
                    className='model-graph-formula-op'
                    aria-label='Step out of parentheses'
                    aria-keyshortcuts=')'
                    disabled={disabled || isExpertMode}
                    onClick={handleStepOutOfGroup}
                >
                    )
                </button>
                <button
                    type='button'
                    className='model-graph-formula-op is-more'
                    aria-expanded={showMoreOps}
                    disabled={disabled || isExpertMode}
                    onClick={() => setShowMoreOps(prev => !prev)}
                >
                    {showMoreOps ? 'Less' : 'More'}
                </button>
                {showMoreOps && (
                    <>
                        <button
                            type='button'
                            className='model-graph-formula-op'
                            aria-label='Insert REQUIRES operator'
                            disabled={disabled || isExpertMode}
                            onClick={() => handleInsertOperator('implies')}
                        >
                            {FORMULA_OPERATOR_META.implies.chipLabel}
                        </button>
                        <button
                            type='button'
                            className='model-graph-formula-op'
                            aria-label='Insert IFF operator'
                            title={FORMULA_OPERATOR_META.iff.tooltip}
                            disabled={disabled || isExpertMode}
                            onClick={() => handleInsertOperator('iff')}
                        >
                            {FORMULA_OPERATOR_META.iff.chipLabel}
                        </button>
                    </>
                )}
            </div>

            <div className='model-graph-formula-palette-section'>
                <div className='model-graph-formula-search-wrap'>
                    <SearchIcon className='model-graph-formula-search-icon'/>
                    <input
                        ref={searchInputRef}
                        type='search'
                        className='app-modal-input model-graph-formula-search'
                        aria-label='Search features'
                        aria-controls={FORMULA_PALETTE_ID}
                        placeholder='Search features…'
                        value={searchQuery}
                        onChange={event => setSearchQuery(event.currentTarget.value)}
                        disabled={disabled || isExpertMode}
                    />
                </div>

                <div
                    id={FORMULA_PALETTE_ID}
                    className='model-graph-formula-palette'
                    role='group'
                    aria-label='Features'
                >
                    <span id={FORMULA_USED_HINT_ID} className='model-graph-formula-sr-only'>
                        used in formula
                    </span>
                    {filteredGroups.length === 0 ? (
                        <p className='app-modal-hint model-graph-formula-empty-palette'>
                            {featureOptions.length === 0
                                ? 'No features available in this model.'
                                : 'No features match your search.'}
                        </p>
                    ) : (
                        filteredGroups.map(group => (
                            <div
                                key={group.groupLabel}
                                className='model-graph-formula-palette-group'
                                role='group'
                                aria-label={group.groupLabel}
                            >
                                <span className='model-graph-formula-palette-group-label'>
                                    {group.groupLabel}
                                </span>
                                <div className='model-graph-formula-palette-items'>
                                    {group.options.map(option => {
                                        const isUsed = referencedFeatureSet.has(option.canonicalId)
                                        return (
                                            <button
                                                key={option.canonicalId}
                                                type='button'
                                                className={`model-graph-formula-palette-item${isUsed ? ' is-used' : ''}`}
                                                aria-label={`Insert feature ${option.displayLabel}`}
                                                aria-describedby={isUsed ? FORMULA_USED_HINT_ID : undefined}
                                                disabled={disabled || isExpertMode}
                                                onClick={() => handleInsertFeature(option.canonicalId)}
                                            >
                                                <span>{option.displayLabel}</span>
                                                {isUsed && <CheckIcon className='model-graph-formula-palette-check'/>}
                                            </button>
                                        )
                                    })}
                                </div>
                            </div>
                        ))
                    )}
                </div>
            </div>

            <div className='model-graph-formula-mirrors'>
                <p className='model-graph-formula-preview-readable'>
                    <span className='model-graph-formula-preview-label'>Reads as:</span>{' '}
                    <span>{readablePreview || '—'}</span>
                </p>

                <div className='model-graph-formula-syntax-row'>
                    <label htmlFor={inputId} className='model-graph-formula-syntax-label'>
                        Syntax
                    </label>
                    <div className='model-graph-formula-syntax-controls'>
                        <input
                            id={inputId}
                            type='text'
                            className='app-modal-input model-graph-formula-syntax-input'
                            aria-label='Boolean formula'
                            aria-readonly={!isExpertMode ? 'true' : undefined}
                            readOnly={!isExpertMode}
                            placeholder='e.g. ft_c_frame_large -> ft_c_prop_large'
                            value={value}
                            onChange={event => {
                                if (!isExpertMode) {
                                    return
                                }
                                const nextExpr = event.currentTarget.value
                                lastEmittedRef.current = nextExpr
                                onChange(nextExpr)
                            }}
                            disabled={disabled}
                        />
                        <button
                            type='button'
                            className={`model-graph-formula-mode-switch${isExpertMode ? ' is-active' : ''}`}
                            aria-pressed={isExpertMode}
                            aria-controls={inputId}
                            disabled={disabled || (isExpertMode && !validation.canSwitchToBuilder)}
                            title={
                                isExpertMode && !validation.canSwitchToBuilder
                                    ? 'Fix unsupported characters before switching back to the builder.'
                                    : (isExpertMode ? 'Back to builder' : 'Edit syntax as text')
                            }
                            onClick={handleToggleExpertMode}
                        >
                            <CodeIcon/>
                            <span>{isExpertMode ? 'Back to builder' : 'Edit as text'}</span>
                        </button>
                    </div>
                </div>
            </div>

            <div id={FORMULA_STATUS_ID} className='model-graph-formula-status' aria-live='polite'>
                <span className='model-graph-formula-sr-only'>{caretAnnouncement}</span>
                {validation.isEmpty ? (
                    <span className='model-graph-formula-hint'>{validation.hint}</span>
                ) : validation.valid ? (
                    <span className='model-graph-formula-valid'>
                        <CheckIcon/>
                        <span>Formula is valid.</span>
                    </span>
                ) : (
                    <>
                        {showInlineError && validation.alertError && (
                            <div className='app-modal-error' role='alert'>
                                <ConflictIcon/>
                                <span>{validation.alertError.message}</span>
                            </div>
                        )}
                        {validation.alertError?.code === 'unclosed_paren' && validation.canSwitchToBuilder && (
                            <div className='model-graph-formula-quickfix-row'>
                                <button
                                    type='button'
                                    className='model-graph-formula-quickfix'
                                    disabled={disabled}
                                    onClick={() => applyQuickFixState(closeUnclosedParens)}
                                >
                                    Close it
                                </button>
                            </div>
                        )}
                    </>
                )}
                {validation.warnings.map(warning => (
                    <div key={warning.code} className='app-modal-notice model-graph-formula-notice'>
                        <span>{warning.message}</span>
                        {warning.code === 'mixed_and_or' && validation.canSwitchToBuilder && (
                            <button
                                type='button'
                                className='model-graph-formula-quickfix'
                                disabled={disabled}
                                onClick={() => applyQuickFixState(explicitlyParenthesizeFormula)}
                            >
                                Add parentheses
                            </button>
                        )}
                    </div>
                ))}
            </div>
        </fieldset>
    )
}
