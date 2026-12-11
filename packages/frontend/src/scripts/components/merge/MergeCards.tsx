import * as React from 'react'

import { VersionRead } from 'productboard-common'
import { MergeStep } from 'productboard-ldraw'

import {
    canMoveMergeStep,
    MergeSideInfo,
    resolveOperationPlainSummary
} from '../../functions/mergeHelpers'
import { MergeSessionActions } from '../../hooks/useMergeSession'
import { StepMoveArrows, StepRail } from '../editor/StepRail'
import { EditorOperationIcon } from '../icons/EditorIcons'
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
    versions?: VersionRead[]
    actions: Pick<MergeSessionActions, 'inspectOperation' | 'toggleStep' | 'moveStep' | 'requestThumbnail'>
    isDimmedByReplay?: boolean
}

export const MergeStepCard: React.FC<MergeStepCardProps> = ({
    step,
    stepIndex,
    steps,
    isSelected,
    thumbnail,
    partNameIndex,
    origin,
    actions,
    isDimmedByReplay = false
}) => {
    const [isDragOver, setIsDragOver] = React.useState(false)
    const op = step.operation
    const summary = resolveOperationPlainSummary(op, partNameIndex)
    const canMoveUp = canMoveMergeStep(steps, stepIndex, 1)
    const canMoveDown = canMoveMergeStep(steps, stepIndex, -1)
    const chipTone = step.isBase ? 'start' : (origin?.tone ?? 'other')
    const laneClass = step.isBase ? 'is-lane-base' : `is-lane-${chipTone}`

    return (
        <li
            className={`merge-step-card ${laneClass}${step.isBase ? ' is-base' : ''}${isSelected ? ' selected' : ''}${step.disabled ? ' disabled' : ''}${step.isConflict ? ' has-conflict' : ''}${isDimmedByReplay ? ' is-replay-future' : ''}${isDragOver ? ' is-drag-over' : ''}`}
            role='button'
            tabIndex={0}
            aria-pressed={isSelected}
            draggable={!step.isBase}
            onDragStart={!step.isBase ? event => {
                event.dataTransfer.effectAllowed = 'move'
                event.dataTransfer.setData('application/x-caddrive-merge-step', String(stepIndex))
            } : undefined}
            onDragOver={!step.isBase ? event => {
                if (event.dataTransfer.types.includes('application/x-caddrive-merge-step')) {
                    event.preventDefault()
                    event.dataTransfer.dropEffect = 'move'
                    if (!isDragOver) {
                        setIsDragOver(true)
                    }
                }
            } : undefined}
            onDragLeave={!step.isBase ? () => {
                if (isDragOver) {
                    setIsDragOver(false)
                }
            } : undefined}
            onDrop={!step.isBase ? event => {
                setIsDragOver(false)
                const rawFrom = event.dataTransfer.getData('application/x-caddrive-merge-step')
                const fromIndex = Number(rawFrom)
                if (Number.isInteger(fromIndex) && fromIndex >= 0 && fromIndex !== stepIndex) {
                    event.preventDefault()
                    actions.moveStep(fromIndex, stepIndex)
                }
            } : undefined}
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
            {!step.isBase && (
                <StepRail
                    dotTone={chipTone}
                    isSelected={isSelected}
                    isDisabled={step.disabled}
                    onToggle={() => actions.toggleStep(step)}
                    toggleTitle={step.disabled ? 'Include step in merge' : 'Exclude step from merge'}
                    toggleAriaLabel={step.disabled ? 'Include step in merge' : 'Exclude step from merge'}
                />
            )}
            <div className='merge-step-lane-wrap'>
                <LazyObservedBlock operationId={op.operationId} onVisible={actions.requestThumbnail} className='merge-step-inner'>
                    <MergeThumb thumb={thumbnail} opType={op.type} alt={summary.headline} small={step.isBase}/>
                    <div className='merge-step-info'>
                        <div className='merge-step-row'>
                            <span className='merge-step-type'>
                                <span className='merge-step-type-icon' aria-hidden='true'>
                                    <EditorOperationIcon type={op.type}/>
                                </span>
                                <span className='merge-step-headline' title={summary.headline}>{summary.headline}</span>
                            </span>
                        </div>
                        <div className='merge-step-sub'>
                            <span className='merge-step-meta-user'>
                                <UserPictureWidget userId={op.userId} class='icon small round'/>
                                <span>{step.isBase ? 'Starting point' : summary.detail}</span>
                            </span>
                        </div>
                    </div>
                    {!step.isBase && (
                        <StepMoveArrows
                            canMoveEarlier={canMoveUp}
                            canMoveLater={canMoveDown}
                            onMoveEarlier={() => actions.moveStep(stepIndex, stepIndex + 1)}
                            onMoveLater={() => actions.moveStep(stepIndex, stepIndex - 1)}
                        />
                    )}
                </LazyObservedBlock>
            </div>
        </li>
    )
}
