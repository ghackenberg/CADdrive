import * as React from 'react'

import { VersionRead } from 'productboard-common'
import { AbstractOperation } from 'productboard-ldraw'

import { SimulationCommentsThread } from './SimulationCommentsThread'
import { humanizeOperationType } from '../../functions/plainLabels'
import { formatSemVer } from '../../functions/semver'
import { formatDateHourMinute } from '../../functions/time'
import { GRAVITY_PRESETS, PUSH_LOAD_PRESETS } from '../../hooks/useFemSimulation'
import { SimulationListItem } from '../../hooks/useModelSimulations'
import { BackIcon, DeleteIcon, HistoryIcon, PlayIcon, ShowIcon } from '../icons/EditorIcons'
import { ProductUserName } from '../values/ProductUserName'
import { ProductUserPicture } from '../values/ProductUserPicture'

export interface SimulationDetailViewProps {
    item: SimulationListItem
    versions?: VersionRead[]
    currentVersionId: string
    currentModelSignature: string
    currentPartCount: number
    operations?: AbstractOperation[]
    effectiveOperationIndex?: number
    selectedPartIds?: string[]
    partLabels?: Map<string, string>
    canCreateSimulation?: boolean
    canComment?: boolean
    canModerateComments?: boolean
    currentUserId?: string
    isLoadingArtifact?: boolean
    artifactError?: string | null
    onBack: () => void
    onApplyOverlay: (item: SimulationListItem) => void
    onRerun: (item: SimulationListItem) => void
    onDelete: (item: SimulationListItem) => Promise<void> | void
    onSelectPartById?: (partId: string) => void
    onHoverPartId?: (partId: string | null) => void
    onJumpToOperation?: (operationId: string | null, operationIndex?: number | null) => void
    onOpenSnapshot?: (versionId: string) => void
}

function normalizeVersionId(versionId: string | null | undefined): string | null {
    if (!versionId || versionId === 'new') {
        return null
    }
    return versionId
}

export const SimulationDetailView: React.FC<SimulationDetailViewProps> = ({
    item,
    versions,
    currentVersionId,
    currentModelSignature,
    currentPartCount,
    operations,
    effectiveOperationIndex,
    selectedPartIds,
    partLabels,
    canCreateSimulation = true,
    canComment = true,
    canModerateComments = false,
    currentUserId,
    isLoadingArtifact = false,
    artifactError,
    onBack,
    onApplyOverlay,
    onRerun,
    onDelete,
    onSelectPartById,
    onHoverPartId,
    onJumpToOperation,
    onOpenSnapshot
}) => {
    const [confirmDelete, setConfirmDelete] = React.useState(false)
    const [isDeleting, setIsDeleting] = React.useState(false)
    const [deleteError, setDeleteError] = React.useState<string | null>(null)

    React.useEffect(() => {
        setConfirmDelete(false)
        setIsDeleting(false)
        setDeleteError(null)
    }, [item.id])

    const normalizedCurrentVersionId = normalizeVersionId(currentVersionId)
    const isSameSnapshot = (item.versionId ?? null) === normalizedCurrentVersionId
    const matchedVersion = React.useMemo(
        () => (item.versionId && versions ? versions.find(v => v.versionId === item.versionId) : undefined),
        [item.versionId, versions]
    )

    const canDelete = Boolean(
        item.source === 'draft'
        || canModerateComments
        || (canCreateSimulation && currentUserId && item.userId === currentUserId)
    )

    const isCurrentLayout = Boolean(
        currentModelSignature
        && item.modelSignature
        && item.modelSignature === currentModelSignature
    )

    const gravityOption = GRAVITY_PRESETS.find(option => option.id === item.gravityPreset)
    const pushLoadOption = PUSH_LOAD_PRESETS.find(option => option.id === item.pushLoadPreset)
    const gravityLabel = gravityOption ? gravityOption.label : item.gravityPreset
    const pushLoadLabel = pushLoadOption
        ? (pushLoadOption.id === 'none' ? 'No top load' : `${pushLoadOption.label} (${pushLoadOption.weightLabel})`)
        : item.pushLoadPreset

    const matchedByIdIndex = item.operationId && operations
        ? operations.findIndex(op => op.operationId === item.operationId)
        : -1
    const fallbackLocalIndex = (
        matchedByIdIndex < 0
        && isSameSnapshot
        && typeof item.operationIndex === 'number'
        && operations
        && item.operationIndex >= 0
        && item.operationIndex < operations.length
    )
        ? item.operationIndex
        : -1
    const resolvedStepIndex = matchedByIdIndex >= 0 ? matchedByIdIndex : fallbackLocalIndex

    const stepDisplayLabel = React.useMemo(() => {
        if (resolvedStepIndex >= 0 && operations && operations[resolvedStepIndex]) {
            return `Step ${resolvedStepIndex + 1}: ${humanizeOperationType(operations[resolvedStepIndex].type)}`
        }
        return item.operationLabel || null
    }, [item.operationLabel, operations, resolvedStepIndex])

    const canJumpToStep = Boolean(onJumpToOperation && resolvedStepIndex >= 0)
    const canOpenSnapshot = Boolean(
        onOpenSnapshot
        && item.versionId
        && item.versionId !== normalizedCurrentVersionId
        && !matchedVersion?.deleted
    )

    const handleConfirmDelete = async () => {
        if (isDeleting) {
            return
        }
        setIsDeleting(true)
        setDeleteError(null)
        try {
            await onDelete(item)
        } catch (err) {
            setDeleteError(err instanceof Error ? err.message : 'Failed to delete saved simulation')
            setIsDeleting(false)
        }
    }

    const activeError = deleteError || artifactError

    return (
        <div className='fem-detail-view'>
            <div className='fem-detail-topbar'>
                <button
                    type='button'
                    className='fem-detail-back-btn'
                    onClick={onBack}
                >
                    <BackIcon/>
                    <span>History</span>
                </button>

                {canDelete && (
                    <button
                        type='button'
                        className='fem-detail-delete-btn'
                        title='Delete saved simulation'
                        aria-label='Delete saved simulation'
                        disabled={isDeleting}
                        onClick={() => {
                            setDeleteError(null)
                            setConfirmDelete(prev => !prev)
                        }}
                    >
                        <DeleteIcon/>
                        <span>Delete</span>
                    </button>
                )}
            </div>

            {confirmDelete && (
                <div className='fem-detail-delete-confirm' role='region' aria-label='Confirm delete simulation'>
                    <span>Delete this saved simulation?</span>
                    <div className='fem-detail-delete-actions'>
                        <button
                            type='button'
                            className='button fill red fem-detail-confirm-btn'
                            disabled={isDeleting}
                            onClick={() => { void handleConfirmDelete() }}
                        >
                            {isDeleting ? 'Deleting…' : 'Delete'}
                        </button>
                        <button
                            type='button'
                            className='button stroke gray fem-detail-cancel-btn'
                            disabled={isDeleting}
                            onClick={() => setConfirmDelete(false)}
                        >
                            Cancel
                        </button>
                    </div>
                </div>
            )}

            {activeError && (
                <div className='fem-detail-error' role='alert'>
                    {activeError}
                </div>
            )}

            <section className='fem-detail-meta-card' aria-label='Simulation details'>
                <h4 className='fem-detail-title'>{item.title}</h4>

                <div className='fem-detail-author-row'>
                    {item.source === 'cloud' && item.userId ? (
                        <>
                            <ProductUserPicture
                                productId={item.productId}
                                userId={item.userId}
                                className='fem-detail-avatar'
                            />
                            <ProductUserName
                                productId={item.productId}
                                userId={item.userId}
                                class='fem-detail-author-name'
                            />
                        </>
                    ) : (
                        <span className='fem-detail-draft-author'>Local Draft</span>
                    )}
                    <span className='fem-detail-time'>
                        {formatDateHourMinute(new Date(item.created))}
                    </span>
                </div>

                <div className='fem-detail-pills'>
                    {item.source === 'draft' && (
                        <span className='fem-history-badge is-draft'>Draft</span>
                    )}
                    {matchedVersion && (
                        <span className='fem-history-badge is-version'>
                            v{formatSemVer(matchedVersion)}
                        </span>
                    )}
                    <span className={`fem-detail-status-pill ${isCurrentLayout ? 'is-current' : 'is-stale'}`}>
                        {isCurrentLayout ? 'Current layout' : 'Earlier layout'}
                    </span>
                    <span className='fem-detail-preset-pill'>{gravityLabel}</span>
                    <span className='fem-detail-preset-pill'>{pushLoadLabel}</span>
                    {item.fixedPartIds.length > 0 && (
                        <span className='fem-detail-preset-pill'>
                            {item.fixedPartIds.length} pinned
                        </span>
                    )}
                </div>

                {stepDisplayLabel && (
                    <p className='fem-detail-step-note'>
                        Build step: {stepDisplayLabel}
                    </p>
                )}
            </section>

            <section className={`fem-verdict level-${item.verdictLevel} fem-detail-verdict`} aria-label='Saved test verdict'>
                <div className='fem-verdict-top'>
                    <div className='fem-ampel' aria-hidden='true'>
                        <span className={`fem-ampel-lamp red ${item.verdictLevel === 'red' ? 'lit' : ''}`}/>
                        <span className={`fem-ampel-lamp yellow ${item.verdictLevel === 'yellow' ? 'lit' : ''}`}/>
                        <span className={`fem-ampel-lamp green ${item.verdictLevel === 'green' ? 'lit' : ''}`}/>
                    </div>
                    <div className='fem-verdict-copy'>
                        <strong>{item.headline}</strong>
                    </div>
                </div>

                <div className='fem-detail-metrics' aria-label='Simulation summary metrics'>
                    <div className='fem-detail-metric'>
                        <span className='fem-detail-metric-label'>Bricks</span>
                        <span className='fem-detail-metric-value'>{item.summary.partCount}</span>
                    </div>
                    <div className='fem-detail-metric'>
                        <span className='fem-detail-metric-label'>Max Bend</span>
                        <span className='fem-detail-metric-value'>
                            {item.summary.maxDisplacementMm.toFixed(2)} mm
                        </span>
                    </div>
                    <div className='fem-detail-metric'>
                        <span className='fem-detail-metric-label'>Overloaded</span>
                        <span className='fem-detail-metric-value'>{item.summary.overloadedPartCount}</span>
                    </div>
                </div>

                {item.hints.length > 0 && (
                    <ul className='fem-hints-list'>
                        {item.hints.map((hint, idx) => (
                            <li key={idx}>{hint}</li>
                        ))}
                    </ul>
                )}
            </section>

            <div className='fem-detail-actions'>
                {item.hasArtifact && (
                    <button
                        type='button'
                        className='button fill blue fem-detail-action-btn'
                        disabled={isLoadingArtifact}
                        onClick={() => onApplyOverlay(item)}
                    >
                        <ShowIcon/>
                        <span>{isLoadingArtifact ? 'Loading 3D Overlay…' : 'Apply 3D Overlay'}</span>
                    </button>
                )}

                {currentPartCount > 0 && (
                    <button
                        type='button'
                        className='button fill green fem-detail-action-btn'
                        onClick={() => onRerun(item)}
                    >
                        <PlayIcon/>
                        <span>Re-run on current build</span>
                    </button>
                )}

                {canJumpToStep && (
                    <button
                        type='button'
                        className='button stroke blue fem-detail-action-btn'
                        onClick={() => onJumpToOperation?.(item.operationId, resolvedStepIndex)}
                    >
                        <HistoryIcon/>
                        <span>Jump to Step</span>
                    </button>
                )}

                {canOpenSnapshot && item.versionId && (
                    <button
                        type='button'
                        className='button stroke blue fem-detail-action-btn'
                        onClick={() => onOpenSnapshot?.(item.versionId as string)}
                    >
                        <HistoryIcon/>
                        <span>
                            {matchedVersion ? `Open Snapshot (v${formatSemVer(matchedVersion)})` : 'Open Snapshot'}
                        </span>
                    </button>
                )}
            </div>

            <SimulationCommentsThread
                productId={item.productId}
                simulationId={item.simulationId}
                isDraft={item.source === 'draft'}
                canComment={canComment}
                canModerateComments={canModerateComments}
                currentUserId={currentUserId}
                selectedPartIds={selectedPartIds}
                partLabels={partLabels}
                operations={operations}
                effectiveOperationIndex={effectiveOperationIndex}
                onSelectPartById={onSelectPartById}
                onHoverPartId={onHoverPartId}
                onJumpToOperation={onJumpToOperation}
            />
        </div>
    )
}
