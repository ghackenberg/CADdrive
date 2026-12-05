import * as React from 'react'

import { VersionRead } from 'productboard-common'
import {
    AbstractOperation,
    getVersionColorHSL,
    MergeConflict,
    MergeStep
} from 'productboard-ldraw'

import {
    canMoveMergeStep,
    formatVersionSemVerLabel,
    MergeSaveGateState,
    MergeUvrStatus,
    PlainOperationSummary,
    resolveOperationPlainSummary
} from '../../functions/mergeHelpers'
import { getPlainPartLabel, humanizeOperationType } from '../../functions/plainLabels'
import { OperationThumbnailMap } from '../../hooks/useEditorOperations'
import { MergeSessionActions } from '../../hooks/useMergeSession'
import {
    ArrowDownIcon,
    ArrowUpIcon,
    CheckIcon,
    ChevronLeftIcon,
    ConflictIcon,
    EditorOperationIcon,
    HideIcon,
    SaveIcon,
    ShowIcon
} from '../icons/EditorIcons'
import { UserPictureWidget } from '../widgets/UserPicture'

export interface LazyObservedBlockProps {
    operationId: string
    onVisible: (operationId: string) => void
    className?: string
    children: React.ReactNode
}

export const LazyObservedBlock: React.FC<LazyObservedBlockProps> = ({
    operationId,
    onVisible,
    className,
    children
}) => {
    const ref = React.useRef<HTMLDivElement>(null)

    React.useEffect(() => {
        if (typeof IntersectionObserver === 'undefined') {
            onVisible(operationId)
            return undefined
        }
        const element = ref.current
        if (!element) {
            return undefined
        }
        const observer = new IntersectionObserver(
            entries => {
                if (entries.some(entry => entry.isIntersecting)) {
                    onVisible(operationId)
                    observer.disconnect()
                }
            },
            { rootMargin: '140px' }
        )
        observer.observe(element)
        return () => observer.disconnect()
    }, [operationId, onVisible])

    return (
        <div ref={ref} className={className}>
            {children}
        </div>
    )
}

export interface MergeThumbProps {
    thumb?: string
    opType: string
    alt: string
    small?: boolean
}

export const MergeThumb: React.FC<MergeThumbProps> = ({
    thumb,
    opType,
    alt,
    small = false
}) => (
    <div className={`merge-thumb-box${small ? ' small' : ''}`}>
        {thumb ? (
            <img className='merge-thumb-img' src={thumb} alt={alt}/>
        ) : (
            <div className='merge-thumb-placeholder'>
                <EditorOperationIcon type={opType}/>
            </div>
        )}
    </div>
)

export interface MergeOperationRowProps {
    op: AbstractOperation
    versionBg: string
    versionLabel: string
    summary: PlainOperationSummary
    detail?: string
    rowExtra?: React.ReactNode
}

export const MergeOperationRow: React.FC<MergeOperationRowProps> = ({
    op,
    versionBg,
    versionLabel,
    summary,
    detail,
    rowExtra
}) => (
    <>
        <div className='merge-option-row'>
            <span className='version label' style={{ backgroundColor: versionBg }}>
                {versionLabel}
            </span>
            <span className='merge-op-type'>
                <EditorOperationIcon type={op.type}/>
                <span>{summary.headline}</span>
            </span>
            <UserPictureWidget userId={op.userId} class='icon small round'/>
            {rowExtra}
        </div>
        <div className='merge-option-sub'>
            {detail ?? summary.detail}
        </div>
    </>
)

export interface MergeChoiceCardProps {
    conflict: MergeConflict
    conflictIndex: number
    steps: readonly MergeStep[]
    isFocused: boolean
    isReviewed: boolean
    isolateIn3D: boolean
    inspectedOpId?: string
    thumbnails: OperationThumbnailMap
    partNameIndex: ReadonlyMap<string, string>
    versionColors: { [versionId: string]: number }
    versions: VersionRead[]
    actions: Pick<
        MergeSessionActions,
        'focusConflict' | 'inspectOperation' | 'resolveConflict' | 'requestThumbnail'
    >
    onFocusIn3D: (conflictId: string) => void
}

export const MergeChoiceCard: React.FC<MergeChoiceCardProps> = ({
    conflict,
    conflictIndex,
    steps,
    isFocused,
    isReviewed,
    isolateIn3D,
    inspectedOpId,
    thumbnails,
    partNameIndex,
    versionColors,
    versions,
    actions,
    onFocusIn3D
}) => {
    const conflictSteps = steps.filter(s => s.conflictId === conflict.conflictId)
    const keptCount = conflictSteps.filter(s => !s.disabled).length
    const multiLabel = conflictSteps.length > 2 ? 'all' : 'both'
    const plainTypes = Array.from(new Set(conflict.types.map(t => humanizeOperationType(t))))
    const plainPartNames = Array.from(
        new Set(
            conflict.partIds
                .map(pid => partNameIndex.get(pid))
                .filter((name): name is string => Boolean(name))
                .map(name => getPlainPartLabel(name))
        )
    )
    const partBadge = plainPartNames.length > 0
        ? plainPartNames.slice(0, 2).join(', ')
        : `${conflict.partIds.length} part${conflict.partIds.length === 1 ? '' : 's'}`

    return (
        <section
            className={`merge-conflict-card ${isFocused ? 'focused' : ''}`}
            role='button'
            tabIndex={0}
            aria-pressed={isFocused}
            onClick={() => actions.focusConflict(conflict.conflictId)}
            onKeyDown={event => {
                if (event.key !== 'Enter' && event.key !== ' ') {
                    return
                }
                if (
                    event.target !== event.currentTarget
                    && (event.target as HTMLElement).closest('button, a, input, [role="button"]') !== event.currentTarget
                ) {
                    return
                }
                event.preventDefault()
                actions.focusConflict(conflict.conflictId)
            }}
        >
            <div className='merge-conflict-card-head'>
                <div className='merge-conflict-title-group'>
                    <span className='merge-conflict-index'>Choice #{conflictIndex + 1}</span>
                    <span className='merge-conflict-types'>{plainTypes.join(' vs ')}</span>
                    <span className='merge-conflict-parts'>{partBadge}</span>
                    <span className={`merge-review-pill ${isReviewed ? 'reviewed' : ''}`}>
                        {isReviewed ? 'Picked ✓' : `${keptCount} active`}
                    </span>
                </div>
                <div className='merge-conflict-quick-actions'>
                    <button
                        type='button'
                        className={`merge-chip ${isFocused && isolateIn3D ? 'active' : ''}`}
                        title='Focus affected part in 3D view'
                        onClick={event => {
                            event.stopPropagation()
                            onFocusIn3D(conflict.conflictId)
                        }}
                    >
                        <span>Focus 3D</span>
                    </button>
                    <button
                        type='button'
                        className='merge-chip'
                        title='Keep all competing changes in order'
                        onClick={event => {
                            event.stopPropagation()
                            actions.resolveConflict(
                                conflict.conflictId,
                                conflict.operations.map(op => op.operationId)
                            )
                        }}
                    >
                        <span>{`Keep ${multiLabel}`}</span>
                    </button>
                    <button
                        type='button'
                        className='merge-chip'
                        title='Skip all changes in this choice'
                        onClick={event => {
                            event.stopPropagation()
                            actions.resolveConflict(conflict.conflictId, [])
                        }}
                    >
                        <span>{`Skip ${multiLabel}`}</span>
                    </button>
                </div>
            </div>

            <div className='merge-conflict-options'>
                {conflictSteps.map(step => {
                    const op = step.operation
                    const thumb = thumbnails[op.operationId]
                    const isKept = !step.disabled
                    const versionBg = getVersionColorHSL(op.versionId, versionColors, versions)
                    const versionLabel = formatVersionSemVerLabel(op.versionId, versions, 'Model')
                    const summary = resolveOperationPlainSummary(op, partNameIndex)

                    return (
                        <LazyObservedBlock
                            key={op.operationId}
                            operationId={op.operationId}
                            onVisible={actions.requestThumbnail}
                            className={`merge-conflict-option ${isKept ? 'kept' : 'skipped'} ${inspectedOpId === op.operationId ? 'inspected' : ''}`}
                        >
                            <div
                                className='merge-option-body'
                                role='button'
                                tabIndex={0}
                                aria-pressed={inspectedOpId === op.operationId}
                                onClick={event => {
                                    event.stopPropagation()
                                    actions.inspectOperation(op.operationId, conflict.conflictId)
                                }}
                                onKeyDown={event => {
                                    if (event.key !== 'Enter' && event.key !== ' ') {
                                        return
                                    }
                                    if (
                                        event.target !== event.currentTarget
                                        && (event.target as HTMLElement).closest('button, a, input, [role="button"]') !== event.currentTarget
                                    ) {
                                        return
                                    }
                                    event.preventDefault()
                                    event.stopPropagation()
                                    actions.inspectOperation(op.operationId, conflict.conflictId)
                                }}
                            >
                                <MergeThumb thumb={thumb} opType={op.type} alt={summary.headline}/>
                                <div className='merge-option-meta'>
                                    <MergeOperationRow
                                        op={op}
                                        versionBg={versionBg}
                                        versionLabel={versionLabel}
                                        summary={summary}
                                    />
                                </div>
                                <button
                                    type='button'
                                    className={`button ${isKept ? 'fill green' : 'stroke green'} editor-icon-btn merge-keep-btn`}
                                    title={isKept ? `Kept ${versionLabel}` : `Keep ${versionLabel}`}
                                    onKeyDown={event => event.stopPropagation()}
                                    onClick={event => {
                                        event.stopPropagation()
                                        actions.resolveConflict(conflict.conflictId, [op.operationId], op.operationId)
                                    }}
                                >
                                    <span>{isKept ? 'Kept ✓' : 'Keep this'}</span>
                                </button>
                            </div>
                        </LazyObservedBlock>
                    )
                })}
            </div>
        </section>
    )
}

export interface MergeStepCardProps {
    step: MergeStep
    stepIndex: number
    steps: readonly MergeStep[]
    displayIndex?: number
    isSelected: boolean
    thumbnail?: string
    partNameIndex: ReadonlyMap<string, string>
    versionColors: { [versionId: string]: number }
    versions: VersionRead[]
    actions: Pick<MergeSessionActions, 'inspectOperation' | 'toggleStep' | 'moveStep' | 'requestThumbnail'>
    onJumpToConflict?: (conflictId: string) => void
}

export const MergeStepCard: React.FC<MergeStepCardProps> = ({
    step,
    stepIndex,
    steps,
    displayIndex,
    isSelected,
    thumbnail,
    partNameIndex,
    versionColors,
    versions,
    actions,
    onJumpToConflict
}) => {
    const op = step.operation
    const versionBg = getVersionColorHSL(op.versionId, versionColors, versions)
    const versionLabel = formatVersionSemVerLabel(op.versionId, versions, step.isBase ? 'Starter' : 'Model')
    const summary = resolveOperationPlainSummary(op, partNameIndex)
    const canMoveEarlier = canMoveMergeStep(steps, stepIndex, -1)
    const canMoveLater = canMoveMergeStep(steps, stepIndex, 1)
    const shownNumber = (displayIndex ?? stepIndex) + 1

    return (
        <li
            className={`merge-step-card${step.isBase ? ' is-base' : ''} ${isSelected ? 'selected' : ''} ${step.disabled ? 'disabled' : ''} ${step.isConflict ? 'has-conflict' : ''}`}
            role='button'
            tabIndex={0}
            aria-pressed={isSelected}
            onClick={() => actions.inspectOperation(op.operationId)}
            onKeyDown={event => {
                if (event.key !== 'Enter' && event.key !== ' ') {
                    return
                }
                if (
                    event.target !== event.currentTarget
                    && (event.target as HTMLElement).closest('button, a, input, [role="button"]') !== event.currentTarget
                ) {
                    return
                }
                event.preventDefault()
                actions.inspectOperation(op.operationId)
            }}
        >
            <LazyObservedBlock operationId={op.operationId} onVisible={actions.requestThumbnail} className='merge-step-inner'>
                <span className='merge-step-num'>#{shownNumber}</span>
                <MergeThumb thumb={thumbnail} opType={op.type} alt={summary.headline} small={step.isBase}/>
                <div className='merge-step-info'>
                    <MergeOperationRow
                        op={op}
                        versionBg={versionBg}
                        versionLabel={versionLabel}
                        summary={summary}
                        detail={step.isBase ? 'Starter part (fixed)' : summary.detail}
                        rowExtra={step.isConflict && step.conflictId && onJumpToConflict ? (
                            <button
                                type='button'
                                className='merge-conflict-jump'
                                title='Jump to choice card'
                                onKeyDown={event => event.stopPropagation()}
                                onClick={event => {
                                    event.stopPropagation()
                                    onJumpToConflict(step.conflictId as string)
                                }}
                            >
                                <ConflictIcon/>
                                <span>Choice</span>
                            </button>
                        ) : undefined}
                    />
                </div>
                {!step.isBase && (
                    <div
                        className='merge-step-actions'
                        onClick={event => event.stopPropagation()}
                        onKeyDown={event => event.stopPropagation()}
                    >
                        <button
                            type='button'
                            className='button fill white editor-icon-btn'
                            title='Move step earlier'
                            aria-label='Move step earlier'
                            disabled={!canMoveEarlier}
                            onClick={() => actions.moveStep(stepIndex, stepIndex - 1)}
                        >
                            <ArrowUpIcon/>
                        </button>
                        <button
                            type='button'
                            className='button fill white editor-icon-btn'
                            title='Move step later'
                            aria-label='Move step later'
                            disabled={!canMoveLater}
                            onClick={() => actions.moveStep(stepIndex, stepIndex + 1)}
                        >
                            <ArrowDownIcon/>
                        </button>
                        <button
                            type='button'
                            className={`button ${step.disabled ? 'fill lightgray' : 'fill blue'} editor-icon-btn`}
                            title={step.disabled ? 'Include change' : 'Exclude change'}
                            aria-label={step.disabled ? 'Include change' : 'Exclude change'}
                            aria-pressed={!step.disabled}
                            onClick={() => actions.toggleStep(step)}
                        >
                            {step.disabled ? <ShowIcon/> : <HideIcon/>}
                        </button>
                    </div>
                )}
            </LazyObservedBlock>
        </li>
    )
}

export interface MergeFinalCheckProps {
    saveGate: MergeSaveGateState
    friendlySaveStatus: string
    compatibleCount: number
    activeCompatibleCount: number
    activeBranchCount: number
    uvrStatus: MergeUvrStatus
    hasConflicts: boolean
    onBack: () => void
    onRequestSave: () => void
}

export const MergeFinalCheck: React.FC<MergeFinalCheckProps> = ({
    saveGate,
    friendlySaveStatus,
    compatibleCount,
    activeCompatibleCount,
    activeBranchCount,
    uvrStatus,
    hasConflicts,
    onBack,
    onRequestSave
}) => (
    <div className='merge-review-checklist'>
        <h3>Final Check</h3>
        <ul className='merge-checklist-items'>
            <li className={`merge-check-item ${saveGate.allowed ? 'ok' : 'warn'}`}>
                {saveGate.allowed ? <CheckIcon/> : <ConflictIcon/>}
                <div>
                    <strong>Part Choices</strong>
                    <span>{friendlySaveStatus}</span>
                </div>
            </li>
            <li className='merge-check-item ok'>
                <CheckIcon/>
                <div>
                    <strong>Matching Changes</strong>
                    <span>{activeCompatibleCount} of {compatibleCount} included ({activeBranchCount} active edits total)</span>
                </div>
            </li>
            {uvrStatus.totalVariants > 0 && (
                <li className={`merge-check-item ${uvrStatus.allValid ? 'ok' : 'warn'}`}>
                    {uvrStatus.allValid ? <CheckIcon/> : <ConflictIcon/>}
                    <div>
                        <strong>Model variants</strong>
                        <span>
                            {uvrStatus.validVariants} / {uvrStatus.totalVariants} variants ready{uvrStatus.allValid ? ' ✓' : ''}
                        </span>
                        {uvrStatus.variants.length > 0 && (
                            <ul className='merge-uvr-variant-list'>
                                {uvrStatus.variants.map(variant => (
                                    <li key={variant.configId} className={`merge-uvr-variant-item ${variant.valid ? 'valid' : 'invalid'}`}>
                                        <span>{variant.label}</span>
                                        <span className='merge-uvr-variant-state'>
                                            {variant.valid ? 'Ready ✓' : variant.issues[0] || 'Needs adjustment'}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>
                </li>
            )}
        </ul>

        <div className='merge-wizard-nav'>
            <button
                type='button'
                className='button stroke gray editor-icon-btn'
                onClick={onBack}
            >
                <ChevronLeftIcon/>
                <span>{hasConflicts ? 'Choices' : 'Matching'}</span>
            </button>
            <button
                type='button'
                className='button fill green editor-icon-btn'
                disabled={!saveGate.allowed}
                title={saveGate.allowed ? 'Save combined model' : friendlySaveStatus}
                onClick={onRequestSave}
            >
                <SaveIcon/>
                <span>Save Combined Model</span>
            </button>
        </div>
    </div>
)
