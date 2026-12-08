import * as React from 'react'

import { AbstractOperation, MergeConflict, MergePlan } from 'productboard-ldraw'

import { LazyObservedBlock, MergeThumb } from './MergeCards'
import {
    describeMergeStartState,
    getConflictOutcomeKeepIds,
    MergeChangeCounts,
    MergeChangeEntry,
    MergeConflictOutcome,
    MergeConflictSide,
    MergeSideInfo,
    resolveOperationDeltaDetail,
    resolveOperationPlainSummary
} from '../../functions/mergeHelpers'
import { MergeSessionActions, MergeSessionState } from '../../hooks/useMergeSession'
import { ChevronDownIcon, ChevronUpIcon, PartIcon } from '../icons/EditorIcons'
import { UserPictureWidget } from '../widgets/UserPicture'

export interface MergeDecisionPanelProps {
    plan: MergePlan | null
    sides?: readonly MergeSideInfo[]
    entry?: MergeChangeEntry
    conflict?: MergeConflict
    conflictSides: MergeConflictSide[]
    outcome?: MergeConflictOutcome
    previewedSide?: MergeConflictSide
    canCombine: boolean
    groupLabel?: string
    session?: MergeSessionState
    actions: Pick<MergeSessionActions, 'resolveConflict' | 'toggleStep' | 'focusIn3D' | 'setIsolateIn3D' | 'requestThumbnail'>
    counts: MergeChangeCounts
    hasPrevious: boolean
    hasNextOpen: boolean
    onPrevious: () => void
    onNextOpen: () => void
    onFocusIn3D?: (conflictId: string) => void
    wholeModelDiff: React.ReactNode
    wholeDiffOpen: boolean
    onToggleWholeDiff: () => void
}

export const MergeDecisionPanel: React.FC<MergeDecisionPanelProps> = ({
    plan,
    sides,
    entry,
    conflict,
    conflictSides,
    outcome,
    previewedSide,
    canCombine,
    groupLabel,
    session,
    actions,
    counts,
    hasPrevious,
    hasNextOpen,
    onPrevious,
    onNextOpen,
    onFocusIn3D,
    wholeModelDiff,
    wholeDiffOpen,
    onToggleWholeDiff
}) => {
    const partNameIndex = session?.partNameIndex ?? new Map<string, string>()
    const uvrStatus = session?.uvrStatus

    const orderedSides = React.useMemo(() => {
        if (!plan || !conflict || conflictSides.length <= 1) {
            return conflictSides
        }
        const firstIndexByVersion = new Map<string, number>()
        plan.steps.forEach((step, idx) => {
            if (step.conflictId === conflict.conflictId && !firstIndexByVersion.has(step.operation.versionId)) {
                firstIndexByVersion.set(step.operation.versionId, idx)
            }
        })
        return [...conflictSides].sort((a, b) => (
            (firstIndexByVersion.get(a.versionId) ?? Number.MAX_SAFE_INTEGER)
            - (firstIndexByVersion.get(b.versionId) ?? Number.MAX_SAFE_INTEGER)
        ))
    }, [plan, conflictSides, conflict])

    const opById = React.useMemo(() => {
        const map = new Map<string, AbstractOperation>()
        if (conflict) {
            for (const op of conflict.operations) {
                map.set(op.operationId, op)
            }
        }
        if (plan) {
            for (const step of plan.steps) {
                if (!map.has(step.operation.operationId)) {
                    map.set(step.operation.operationId, step.operation)
                }
            }
        }
        return map
    }, [conflict, plan])

    const renderEffectOnVariants = () => {
        if (!uvrStatus || !uvrStatus.isUvrModel || uvrStatus.totalVariants <= 0) {
            return null
        }
        return (
            <section className='merge-variant-effect'>
                <h5>Effect on variants</h5>
                <ul className='merge-uvr-variant-list'>
                    {uvrStatus.variants.map(variant => (
                        <li key={variant.configId} className={`merge-uvr-variant-item ${variant.valid ? 'valid' : 'invalid'}`}>
                            <span>{variant.label}</span>
                            <span className='merge-uvr-variant-state'>
                                {variant.valid ? 'Ready' : (variant.issues[0] || 'Needs adjustment')}
                            </span>
                        </li>
                    ))}
                </ul>
                <p className='merge-decision-note'>Checked with your current picks.</p>
            </section>
        )
    }

    const renderWholeDiffSection = () => (
        <div className='merge-whole-diff-section'>
            <button
                type='button'
                className='merge-whole-diff-toggle'
                aria-expanded={wholeDiffOpen}
                onClick={onToggleWholeDiff}
            >
                {wholeDiffOpen ? <ChevronUpIcon/> : <ChevronDownIcon/>}
                <span>Compare whole model with starting point</span>
            </button>
            {wholeDiffOpen && (
                <div className='compare-details-body'>
                    {wholeModelDiff}
                </div>
            )}
        </div>
    )

    if (entry && conflict && session) {
        const partCount = Math.max(1, conflict.partIds.length || entry.partIds.length)
        const getSideOps = (side: MergeConflictSide): AbstractOperation[] => side.operationIds
            .map(id => opById.get(id))
            .filter((op): op is AbstractOperation => Boolean(op))

        const firstSideOps = conflictSides[0] ? getSideOps(conflictSides[0]) : []
        const firstConflictOp = firstSideOps[0] ?? conflict.operations[0]
        const isOpenChoice = entry.state === 'to-choose' || !outcome
        const sidesJoined = conflictSides.length > 0
            ? conflictSides.map(s => s.letter).join(' and ')
            : (sides && sides.length > 0 ? sides.map(s => s.letter).join(' and ') : 'A and B')

        const orderedLetters = orderedSides.map(s => s.letter)
        const bothOrderText = orderedLetters.length === 2
            ? `${orderedLetters[0]}'s change first, then ${orderedLetters[1]}'s on top. Where they overlap, the later one wins.`
            : `${orderedLetters.join(', then ')} in order. Where they overlap, the later one wins.`
        const bothChipText = conflictSides.length >= 2
            ? `${conflictSides[0].letter} + ${conflictSides[1].letter}`
            : 'A + B'

        return (
            <>
                <section className='merge-actions-card merge-decision-card' aria-labelledby='merge-decision-title'>
                    <div className='merge-decision-path'>
                        {groupLabel ? `${groupLabel} · ` : ''}{partCount} {partCount === 1 ? 'part' : 'parts'}
                    </div>
                    <h4 id='merge-decision-title' className='merge-decision-title'>{entry.headline}</h4>
                    <div className='merge-decision-flags'>
                        <span className={`merge-role-chip ${isOpenChoice ? 'is-decide' : 'is-new'}`}>
                            {isOpenChoice ? 'To choose' : 'Decided'}
                        </span>
                        {entry.nonGeometric && (
                            <span className='merge-flag-chip'>Not visible in 3D</span>
                        )}
                        <button
                            type='button'
                            className={`merge-chip${session.isolateIn3D ? ' active' : ''}`}
                            aria-pressed={session.isolateIn3D}
                            onClick={() => (
                                onFocusIn3D
                                    ? onFocusIn3D(conflict.conflictId)
                                    : actions.focusIn3D(conflict.conflictId)
                            )}
                        >
                            Show in 3D
                        </button>
                    </div>
                    <p className='merge-decision-question'>
                        {conflictSides.length > 2 ? 'Several versions changed this.' : 'Both versions changed this.'} Which should the new version use?
                    </p>
                    <table className='merge-compare-table'>
                        <thead>
                            <tr>
                                <th scope='col'/>
                                <th scope='col'>Start</th>
                                {conflictSides.map(side => (
                                    <th key={side.versionId} scope='col'>
                                        <span className={`merge-role-chip is-${side.tone}`}>{side.letter}</span>
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            <tr>
                                <th scope='row'>Preview</th>
                                <td>
                                    <div className='merge-thumb-box small'>
                                        <div className='merge-thumb-placeholder'>
                                            <PartIcon/>
                                        </div>
                                    </div>
                                </td>
                                {conflictSides.map(side => {
                                    const sideOps = getSideOps(side)
                                    const firstOp = sideOps[0]
                                    const firstSummary = firstOp ? resolveOperationPlainSummary(firstOp, partNameIndex) : undefined
                                    return (
                                        <td key={side.versionId}>
                                            {firstOp ? (
                                                <LazyObservedBlock operationId={firstOp.operationId} onVisible={actions.requestThumbnail}>
                                                    <MergeThumb
                                                        thumb={session.thumbnails[firstOp.operationId]}
                                                        opType={firstOp.type}
                                                        alt={firstSummary?.headline ?? side.letter}
                                                        small
                                                    />
                                                </LazyObservedBlock>
                                            ) : '—'}
                                        </td>
                                    )
                                })}
                            </tr>
                            <tr>
                                <th scope='row'>Change</th>
                                <td>No change</td>
                                {conflictSides.map(side => {
                                    const sideOps = getSideOps(side)
                                    return (
                                        <td key={side.versionId}>
                                            {sideOps.map((op, idx) => (
                                                <React.Fragment key={op.operationId}>
                                                    {idx > 0 && <br/>}
                                                    {resolveOperationPlainSummary(op, partNameIndex).headline}
                                                </React.Fragment>
                                            ))}
                                        </td>
                                    )
                                })}
                            </tr>
                            <tr>
                                <th scope='row'>Info</th>
                                <td>{firstConflictOp ? describeMergeStartState(firstConflictOp) : '—'}</td>
                                {conflictSides.map(side => {
                                    const sideOps = getSideOps(side)
                                    return (
                                        <td key={side.versionId}>
                                            {sideOps.map((op, idx) => (
                                                <React.Fragment key={op.operationId}>
                                                    {idx > 0 && <br/>}
                                                    {resolveOperationDeltaDetail(op)}
                                                </React.Fragment>
                                            ))}
                                        </td>
                                    )
                                })}
                            </tr>
                            <tr>
                                <th scope='row'>By</th>
                                <td>—</td>
                                {conflictSides.map(side => {
                                    const sideOps = getSideOps(side)
                                    const firstOp = sideOps[0]
                                    return (
                                        <td key={side.versionId}>
                                            {firstOp ? <UserPictureWidget userId={firstOp.userId} class='icon small round'/> : '—'}
                                        </td>
                                    )
                                })}
                            </tr>
                        </tbody>
                    </table>

                    <div className='merge-outcome-list' role='radiogroup' aria-label='Choose what the new version uses'>
                        <label className={`merge-outcome-option${outcome?.kind === 'start' ? ' is-checked' : ''}`}>
                            <input
                                type='radio'
                                name={`merge-outcome-${conflict.conflictId}`}
                                checked={outcome?.kind === 'start'}
                                onChange={() => actions.resolveConflict(
                                    conflict.conflictId,
                                    getConflictOutcomeKeepIds({ kind: 'start' }, conflictSides),
                                    firstConflictOp?.operationId
                                )}
                            />
                            <span className='merge-outcome-text'>
                                <strong>Keep starting point</strong>
                                <span>Leave this as it was before {sidesJoined}.</span>
                            </span>
                            <span className='merge-role-chip is-start'>Start</span>
                        </label>

                        {conflictSides.map(side => {
                            const sideOps = getSideOps(side)
                            const checked = outcome?.kind === 'use' && outcome.versionId === side.versionId
                            const headlines = sideOps
                                .map(op => resolveOperationPlainSummary(op, partNameIndex).headline)
                                .join(', ')
                            return (
                                <label
                                    key={side.versionId}
                                    className={`merge-outcome-option${checked ? ' is-checked' : ''}`}
                                >
                                    <input
                                        type='radio'
                                        name={`merge-outcome-${conflict.conflictId}`}
                                        checked={checked}
                                        onChange={() => actions.resolveConflict(
                                            conflict.conflictId,
                                            getConflictOutcomeKeepIds({ kind: 'use', versionId: side.versionId }, conflictSides),
                                            sideOps[0]?.operationId
                                        )}
                                    />
                                    <span className='merge-outcome-text'>
                                        <strong>Use {side.letter}</strong>
                                        <span>{headlines}</span>
                                    </span>
                                    <span className={`merge-role-chip is-${side.tone}`}>{side.letter}</span>
                                </label>
                            )
                        })}

                        {conflictSides.length > 1 && (
                            <label
                                className={`merge-outcome-option${outcome?.kind === 'both' ? ' is-checked' : ''}${!canCombine ? ' is-disabled' : ''}`}
                            >
                                <input
                                    type='radio'
                                    name={`merge-outcome-${conflict.conflictId}`}
                                    checked={outcome?.kind === 'both'}
                                    disabled={!canCombine}
                                    onChange={() => actions.resolveConflict(
                                        conflict.conflictId,
                                        getConflictOutcomeKeepIds({ kind: 'both' }, conflictSides),
                                        firstConflictOp?.operationId
                                    )}
                                />
                                <span className='merge-outcome-text'>
                                    <strong>Use both, one after the other</strong>
                                    <span>
                                        {canCombine ? bothOrderText : 'Not possible: one version removes this part.'}
                                    </span>
                                </span>
                                <span className='merge-role-chip is-new'>{bothChipText}</span>
                            </label>
                        )}
                    </div>

                    {outcome?.kind === 'mixed' && (
                        <p className='merge-decision-note'>Custom mix set in Build steps.</p>
                    )}
                    {!outcome && previewedSide && (
                        <p className='merge-decision-note'>
                            The 3D view shows {previewedSide.letter} for now. Pick what the new version should use.
                        </p>
                    )}

                    {renderEffectOnVariants()}

                    <div className='merge-decision-nav'>
                        <button
                            type='button'
                            className='compare-toolbar-btn'
                            disabled={!hasPrevious}
                            onClick={onPrevious}
                        >
                            ‹ Previous
                        </button>
                        <button
                            type='button'
                            className='compare-toolbar-btn is-primary'
                            disabled={!hasNextOpen}
                            onClick={onNextOpen}
                        >
                            Next to choose ›
                        </button>
                    </div>
                </section>
                {renderWholeDiffSection()}
            </>
        )
    }

    const firstOpId = entry?.operationIds[0]
    const selectedStep = plan && firstOpId
        ? plan.steps.find(s => s.operation.operationId === firstOpId)
        : undefined

    if (entry && selectedStep && session) {
        const op = selectedStep.operation
        const partCount = Math.max(1, entry.partIds.length)
        const matchedSide = entry.originVersionId
            ? sides?.find(s => s.versionId === entry.originVersionId)
            : undefined
        const chipTone = selectedStep.isBase ? 'start' : (matchedSide?.tone ?? 'other')
        const chipText = selectedStep.isBase ? 'Start' : (matchedSide?.letter ?? 'Model')
        const deltaDetail = resolveOperationDeltaDetail(op)

        return (
            <>
                <section className='merge-actions-card merge-decision-card' aria-labelledby='merge-decision-title'>
                    <div className='merge-decision-path'>
                        {groupLabel ? `${groupLabel} · ` : ''}{partCount} {partCount === 1 ? 'part' : 'parts'}
                    </div>
                    <h4 id='merge-decision-title' className='merge-decision-title'>{entry.headline}</h4>
                    <div className='merge-decision-flags'>
                        <span className={`merge-role-chip is-${chipTone}`}>{chipText}</span>
                        {entry.nonGeometric && (
                            <span className='merge-flag-chip'>Not visible in 3D</span>
                        )}
                        <button
                            type='button'
                            className={`merge-chip${session.isolateIn3D ? ' active' : ''}`}
                            aria-pressed={session.isolateIn3D}
                            onClick={() => actions.setIsolateIn3D(!session.isolateIn3D)}
                        >
                            Show in 3D
                        </button>
                    </div>
                    <div className='merge-decision-change-preview'>
                        <LazyObservedBlock operationId={op.operationId} onVisible={actions.requestThumbnail}>
                            <MergeThumb
                                thumb={session.thumbnails[op.operationId]}
                                opType={op.type}
                                alt={entry.headline}
                            />
                        </LazyObservedBlock>
                        <div className='merge-tree-text'>
                            <span className='merge-tree-label'>
                                {selectedStep.isBase ? 'Starting point (fixed)' : entry.detail}
                            </span>
                            {deltaDetail && (
                                <span className='merge-tree-detail'>{deltaDetail}</span>
                            )}
                        </div>
                    </div>
                    {!selectedStep.isBase && (
                        <div className='merge-decision-flags'>
                            <button
                                type='button'
                                className={`merge-chip${!selectedStep.disabled ? ' active' : ''}`}
                                aria-pressed={!selectedStep.disabled}
                                onClick={() => actions.toggleStep(selectedStep)}
                            >
                                {selectedStep.disabled ? 'Use this change' : 'Leave out this change'}
                            </button>
                        </div>
                    )}
                    {renderEffectOnVariants()}
                </section>
                {renderWholeDiffSection()}
            </>
        )
    }

    const openCount = counts.toChoose

    return (
        <>
            <section className='merge-actions-card merge-decision-card' aria-labelledby='merge-decision-title'>
                <h4 id='merge-decision-title' className='merge-decision-title'>
                    {openCount > 0 ? `${openCount} left to choose` : 'Everything fits together'}
                </h4>
                <p className='merge-actions-sub'>
                    {openCount > 0
                        ? 'Pick an item from the Parts list on the left or jump straight to the next choice.'
                        : 'Select any item in the Parts list to inspect it or adjust whether it is used.'}
                </p>
                {renderEffectOnVariants()}
                {openCount > 0 && (
                    <div className='merge-decision-nav'>
                        <span/>
                        <button
                            type='button'
                            className='compare-toolbar-btn is-primary'
                            disabled={!hasNextOpen}
                            onClick={onNextOpen}
                        >
                            Next to choose ›
                        </button>
                    </div>
                )}
            </section>
            {renderWholeDiffSection()}
        </>
    )
}
