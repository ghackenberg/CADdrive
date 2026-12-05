import * as React from 'react'

import { VersionRead } from 'productboard-common'

import {
    formatVersionTag,
    hsl,
    orderVersionsChronological,
    orderVersionsNewestFirst
} from './ProductVersionContent'
import {
    getMergeableTargetCandidates,
    pickDefaultMergeTarget,
    pickMergeSourceVersion
} from '../../functions/mergeHelpers'
import { formatDateHourMinute } from '../../functions/time'
import { computeColor } from '../../functions/tree'
import { useAuthorizedFileUrl } from '../../hooks/useAuthorizedFileUrl'
import { AbortIcon, MergeIcon, PartIcon } from '../icons/EditorIcons'
import { Modal } from '../modal/Modal'

export interface ProductVersionMergeModalProps {
    isOpen: boolean
    sourceVersion?: VersionRead
    versions: VersionRead[]
    portal?: boolean
    confirmLabel?: string
    renderThumb?: (version: VersionRead) => React.ReactNode
    onConfirm: (sourceVersion: VersionRead, targetVersion: VersionRead) => void
    onClose: () => void
}

const MergeVersionThumb: React.FC<{ version: VersionRead }> = ({ version }) => {
    const fileId = version.imageType ? `${version.versionId}.${version.imageType}` : ''
    const objectUrl = useAuthorizedFileUrl(fileId)
    if (!objectUrl) {
        return (
            <span className='merge-modal-thumb-fallback' aria-hidden='true'>
                <PartIcon size={16}/>
            </span>
        )
    }
    return <img src={objectUrl} alt='' className='merge-modal-thumb'/>
}

export const ProductVersionMergeModal: React.FC<ProductVersionMergeModalProps> = ({
    isOpen,
    sourceVersion,
    versions,
    portal = true,
    confirmLabel = 'Start Merge',
    renderThumb,
    onConfirm,
    onClose
}) => {
    const visibleVersions = React.useMemo(
        () => versions.filter(version => !version.deleted),
        [versions]
    )
    const chronologicalVersions = React.useMemo(
        () => orderVersionsChronological(visibleVersions),
        [visibleVersions]
    )
    const orderedVersions = React.useMemo(
        () => orderVersionsNewestFirst(visibleVersions),
        [visibleVersions]
    )
    const versionColors = React.useMemo(
        () => computeColor(chronologicalVersions),
        [chronologicalVersions]
    )
    const resolvedSource = React.useMemo(
        () => pickMergeSourceVersion(sourceVersion, orderedVersions),
        [sourceVersion, orderedVersions]
    )
    const targetCandidates = React.useMemo(
        () => getMergeableTargetCandidates(resolvedSource, orderedVersions),
        [resolvedSource, orderedVersions]
    )
    const defaultTarget = React.useMemo(
        () => pickDefaultMergeTarget(resolvedSource, targetCandidates),
        [resolvedSource, targetCandidates]
    )

    const defaultTargetIdRef = React.useRef<string>('')
    defaultTargetIdRef.current = defaultTarget?.versionId ?? ''

    const [selectedTargetId, setSelectedTargetId] = React.useState<string>(
        () => defaultTarget?.versionId ?? ''
    )

    React.useEffect(() => {
        if (isOpen) {
            setSelectedTargetId(defaultTargetIdRef.current)
        }
    }, [isOpen, resolvedSource?.versionId])

    const selectedTarget = React.useMemo(
        () => targetCandidates.find(candidate => candidate.versionId === selectedTargetId) ?? defaultTarget,
        [targetCandidates, selectedTargetId, defaultTarget]
    )

    const sourceBaseIds = React.useMemo(
        () => new Set(resolvedSource?.baseVersionIds || []),
        [resolvedSource]
    )

    const renderVersionThumb = (version: VersionRead) => (
        renderThumb ? renderThumb(version) : <MergeVersionThumb version={version}/>
    )

    const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault()
        if (!resolvedSource || !selectedTarget) {
            return
        }
        onConfirm(resolvedSource, selectedTarget)
    }

    const sourceColorHue = resolvedSource ? (versionColors[resolvedSource.versionId] ?? 240) : 240

    return (
        <Modal
            open={isOpen}
            onClose={onClose}
            as='form'
            onSubmit={handleSubmit}
            variant='dialog'
            size='md'
            surface='form'
            tone='primary'
            portal={portal}
            className='merge-target-modal'
            title='Merge Models'
            titleIcon={
                <span className='app-confirm-header-icon app-confirm-header-icon--primary' aria-hidden='true'>
                    <MergeIcon size={16}/>
                </span>
            }
            titleAdornment={resolvedSource ? (
                <span
                    className='badge merge-modal-version-badge'
                    style={{ backgroundColor: hsl(sourceColorHue) }}
                >
                    {formatVersionTag(resolvedSource)}
                </span>
            ) : undefined}
            subtitle='Choose the target brick model to merge with the active model.'
            closeLabel='Cancel merge model selection'
            footer={
                <>
                    <button
                        type='button'
                        className='button stroke gray editor-icon-btn'
                        onClick={onClose}
                    >
                        <AbortIcon/>
                        <span>Cancel</span>
                    </button>
                    <button
                        type='submit'
                        className='button fill green editor-icon-btn'
                        disabled={!resolvedSource || !selectedTarget}
                    >
                        <MergeIcon/>
                        <span>{confirmLabel}</span>
                    </button>
                </>
            }
        >
            <div className='app-modal-fields'>
                <div className='app-modal-field'>
                    <span className='app-modal-label'>Source model (active)</span>
                    {resolvedSource ? (
                        <div className='merge-modal-source-card'>
                            {renderVersionThumb(resolvedSource)}
                            <div className='merge-modal-card-body'>
                                <div className='merge-modal-target-header'>
                                    <span
                                        className='badge merge-modal-target-badge'
                                        style={{ backgroundColor: hsl(sourceColorHue) }}
                                    >
                                        {formatVersionTag(resolvedSource)}
                                    </span>
                                    <span className='merge-modal-target-meta'>
                                        {formatDateHourMinute(new Date(resolvedSource.created))}
                                    </span>
                                </div>
                                <span className='merge-modal-target-desc'>
                                    {resolvedSource.description || 'Model snapshot'}
                                </span>
                            </div>
                        </div>
                    ) : (
                        <p className='app-modal-hint'>
                            No brick model created with the 3D editor is selected.
                        </p>
                    )}
                </div>

                <div className='app-modal-field'>
                    <span className='app-modal-label' id='merge-target-group-label'>
                        Target model to merge
                    </span>
                    {targetCandidates.length === 0 ? (
                        <p className='app-modal-hint'>
                            No compatible brick models are available to merge with this model.
                        </p>
                    ) : (
                        <div
                            className='merge-modal-target-list'
                            role='radiogroup'
                            aria-labelledby='merge-target-group-label'
                        >
                            {targetCandidates.map(candidate => {
                                const isSelected = selectedTarget?.versionId === candidate.versionId
                                const candidateHue = versionColors[candidate.versionId] ?? 240
                                const isBasePartner = Boolean(
                                    resolvedSource && (
                                        sourceBaseIds.has(candidate.versionId) ||
                                        (candidate.baseVersionIds || []).includes(resolvedSource.versionId)
                                    )
                                )
                                return (
                                    <label
                                        key={candidate.versionId}
                                        className={`merge-modal-target-option${isSelected ? ' is-selected' : ''}`}
                                    >
                                        <input
                                            type='radio'
                                            className='merge-modal-target-radio'
                                            name='mergeTargetVersionId'
                                            value={candidate.versionId}
                                            checked={isSelected}
                                            onChange={() => setSelectedTargetId(candidate.versionId)}
                                        />
                                        {renderVersionThumb(candidate)}
                                        <div className='merge-modal-card-body'>
                                            <div className='merge-modal-target-header'>
                                                <span
                                                    className='badge merge-modal-target-badge'
                                                    style={{ backgroundColor: hsl(candidateHue) }}
                                                >
                                                    {formatVersionTag(candidate)}
                                                </span>
                                                {isBasePartner && (
                                                    <span className='merge-modal-target-relation'>Base model</span>
                                                )}
                                                <span className='merge-modal-target-meta'>
                                                    {formatDateHourMinute(new Date(candidate.created))}
                                                </span>
                                            </div>
                                            <span className='merge-modal-target-desc'>
                                                {candidate.description || 'Model snapshot'}
                                            </span>
                                        </div>
                                    </label>
                                )
                            })}
                        </div>
                    )}
                </div>
            </div>
        </Modal>
    )
}
