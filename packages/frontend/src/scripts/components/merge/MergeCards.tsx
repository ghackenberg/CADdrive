import * as React from 'react'

import { VersionRead } from 'productboard-common'
import { MergeStep } from 'productboard-ldraw'

import {
    canMoveMergeStep,
    formatVersionSemVerLabel,
    MergeSideInfo,
    resolveOperationPlainSummary
} from '../../functions/mergeHelpers'
import { MergeSessionActions } from '../../hooks/useMergeSession'
import {
    ArrowDownIcon,
    ArrowUpIcon,
    CheckIcon,
    ConflictIcon,
    EditorOperationIcon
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

export interface MergeStepCardProps {
    step: MergeStep
    stepIndex: number
    steps: readonly MergeStep[]
    isSelected: boolean
    thumbnail?: string
    partNameIndex: ReadonlyMap<string, string>
    origin?: MergeSideInfo
    versions: VersionRead[]
    actions: Pick<MergeSessionActions, 'inspectOperation' | 'toggleStep' | 'moveStep' | 'requestThumbnail'>
    onJumpToConflict?: (conflictId: string) => void
}

export const MergeStepCard: React.FC<MergeStepCardProps> = ({
    step,
    stepIndex,
    steps,
    isSelected,
    thumbnail,
    partNameIndex,
    origin,
    versions,
    actions,
    onJumpToConflict
}) => {
    const op = step.operation
    const versionLabel = formatVersionSemVerLabel(op.versionId, versions, step.isBase ? 'Starting point' : 'Model')
    const summary = resolveOperationPlainSummary(op, partNameIndex)
    const canMoveEarlier = canMoveMergeStep(steps, stepIndex, -1)
    const canMoveLater = canMoveMergeStep(steps, stepIndex, 1)
    const chipTone = step.isBase ? 'start' : (origin?.tone ?? 'other')
    const chipText = step.isBase ? 'Start' : (origin?.letter ?? versionLabel)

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
                <MergeThumb thumb={thumbnail} opType={op.type} alt={summary.headline} small={step.isBase}/>
                <div className='merge-step-info'>
                    <div className='merge-step-row'>
                        <span className={`merge-role-chip is-${chipTone}`} title={versionLabel}>
                            {chipText}
                        </span>
                        <span className='merge-step-type'>
                            <EditorOperationIcon type={op.type}/>
                            <span>{summary.headline}</span>
                        </span>
                        <UserPictureWidget userId={op.userId} class='icon small round'/>
                        {step.isConflict && step.conflictId && onJumpToConflict && (
                            <button
                                type='button'
                                className='merge-conflict-jump'
                                title='Go to this choice'
                                onKeyDown={event => event.stopPropagation()}
                                onClick={event => {
                                    event.stopPropagation()
                                    onJumpToConflict(step.conflictId as string)
                                }}
                            >
                                <ConflictIcon/>
                                <span>To choose</span>
                            </button>
                        )}
                    </div>
                    <div className='merge-step-sub'>
                        {step.isBase ? 'Starting point (fixed)' : summary.detail}
                    </div>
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
                            title='Move earlier'
                            aria-label='Move earlier'
                            disabled={!canMoveEarlier}
                            onClick={() => actions.moveStep(stepIndex, stepIndex - 1)}
                        >
                            <ArrowUpIcon/>
                        </button>
                        <button
                            type='button'
                            className='button fill white editor-icon-btn'
                            title='Move later'
                            aria-label='Move later'
                            disabled={!canMoveLater}
                            onClick={() => actions.moveStep(stepIndex, stepIndex + 1)}
                        >
                            <ArrowDownIcon/>
                        </button>
                        <button
                            type='button'
                            className={`merge-step-use-toggle${step.disabled ? '' : ' is-used'}`}
                            title={step.disabled ? 'Use this change' : 'Leave out this change'}
                            aria-label={step.disabled ? 'Use this change' : 'Leave out this change'}
                            aria-pressed={!step.disabled}
                            onClick={() => actions.toggleStep(step)}
                        >
                            {step.disabled ? <span className='merge-step-use-empty' aria-hidden='true'/> : <CheckIcon/>}
                        </button>
                    </div>
                )}
            </LazyObservedBlock>
        </li>
    )
}
