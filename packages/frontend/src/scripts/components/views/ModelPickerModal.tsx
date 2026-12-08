import * as React from 'react'

import { VersionRead } from 'productboard-common'

import { formatVersionTag, hsl, orderVersionsChronological } from './ProductVersionContent'
import { getPlainModelTypeLabel } from '../../functions/plainLabels'
import { formatDateHourMinute } from '../../functions/time'
import { computeColor } from '../../functions/tree'
import { useAuthorizedFileUrl } from '../../hooks/useAuthorizedFileUrl'
import { AbortIcon, PartIcon } from '../icons/EditorIcons'
import { SignatureSidebarSearch } from '../layout/SignatureSidebar'
import { Modal } from '../modal/Modal'

export function filterModelPickerCandidates<
    T extends Pick<VersionRead, 'major' | 'minor' | 'patch' | 'description' | 'modelType'>
>(
    candidates: readonly T[],
    searchQuery: string
): readonly T[] {
    const normalizedQuery = searchQuery.trim().toLowerCase()
    if (!normalizedQuery) {
        return candidates
    }
    return candidates.filter(candidate => {
        const tag = formatVersionTag(candidate).toLowerCase()
        const desc = (candidate.description || '').toLowerCase()
        const modelType = getPlainModelTypeLabel(candidate.modelType).toLowerCase()
        return tag.includes(normalizedQuery)
            || desc.includes(normalizedQuery)
            || modelType.includes(normalizedQuery)
    })
}

export interface ModelPickerModalProps {
    isOpen: boolean
    source?: VersionRead
    candidates: readonly VersionRead[]
    defaultCandidateId?: string
    versionColors?: Record<string, number>
    portal?: boolean
    title: string
    titleIcon: React.ReactNode
    subtitle: string
    closeLabel?: string
    sourceLabel: string
    sourceEmptyHint?: string
    targetLabel: string
    emptyHint: string
    confirmLabel: string
    confirmIcon: React.ReactNode
    searchable?: boolean
    searchPlaceholder?: string
    renderThumb?: (version: VersionRead) => React.ReactNode
    relationLabel?: (source: VersionRead, candidate: VersionRead) => string | undefined
    candidateNotice?: (source: VersionRead, candidate: VersionRead) => string | undefined
    modalClassName?: string
    classPrefix?: 'model-picker' | 'merge-modal'
    targetGroupLabelId?: string
    radioName?: string
    onConfirm: (source: VersionRead, target: VersionRead) => void
    onClose: () => void
}

const ModelPickerThumb: React.FC<{ version: VersionRead; classPrefix: string }> = ({
    version,
    classPrefix
}) => {
    const fileId = version.imageType ? `${version.versionId}.${version.imageType}` : ''
    const objectUrl = useAuthorizedFileUrl(fileId)
    const [failedUrl, setFailedUrl] = React.useState<string>()
    if (!objectUrl || failedUrl === objectUrl) {
        return (
            <span className={`${classPrefix}-thumb-fallback`} aria-hidden='true'>
                <PartIcon size={22}/>
            </span>
        )
    }
    return (
        <img
            src={objectUrl}
            alt=''
            className={`${classPrefix}-thumb`}
            onError={() => setFailedUrl(objectUrl)}
        />
    )
}

export const ModelPickerModal: React.FC<ModelPickerModalProps> = ({
    isOpen,
    source,
    candidates,
    defaultCandidateId,
    versionColors,
    portal = true,
    title,
    titleIcon,
    subtitle,
    closeLabel = 'Close',
    sourceLabel,
    sourceEmptyHint = 'No model is selected.',
    targetLabel,
    emptyHint,
    confirmLabel,
    confirmIcon,
    searchable = false,
    searchPlaceholder = 'Search models...',
    renderThumb,
    relationLabel,
    candidateNotice,
    modalClassName = 'model-picker-modal',
    classPrefix = 'model-picker',
    targetGroupLabelId = 'model-picker-target-group-label',
    radioName = 'modelPickerTargetVersionId',
    onConfirm,
    onClose
}) => {
    const fallbackColors = React.useMemo(() => {
        if (versionColors) {
            return undefined
        }
        const combined = orderVersionsChronological([...(source ? [source] : []), ...candidates])
        return computeColor(combined)
    }, [versionColors, source, candidates])

    const resolvedColors = versionColors ?? fallbackColors ?? {}

    const defaultCandidate = React.useMemo(() => {
        if (candidates.length === 0) {
            return undefined
        }
        if (defaultCandidateId) {
            const matched = candidates.find(candidate => candidate.versionId === defaultCandidateId)
            if (matched) {
                return matched
            }
        }
        return candidates[0]
    }, [candidates, defaultCandidateId])

    const [searchQuery, setSearchQuery] = React.useState('')

    React.useEffect(() => {
        if (isOpen) {
            setSearchQuery('')
        }
    }, [isOpen, source?.versionId])

    const filteredCandidates = React.useMemo(() => {
        if (!searchable) {
            return candidates
        }
        return filterModelPickerCandidates(candidates, searchQuery)
    }, [candidates, searchable, searchQuery])

    const defaultTargetIdRef = React.useRef<string>('')
    defaultTargetIdRef.current = defaultCandidate?.versionId ?? ''

    const [selectedTargetId, setSelectedTargetId] = React.useState<string>(
        () => defaultCandidate?.versionId ?? ''
    )

    React.useEffect(() => {
        if (isOpen) {
            setSelectedTargetId(defaultTargetIdRef.current)
        }
    }, [isOpen, source?.versionId, defaultCandidateId])

    const fallbackTarget = React.useMemo(() => {
        if (filteredCandidates.length === 0) {
            return undefined
        }
        if (defaultCandidate && filteredCandidates.some(candidate => candidate.versionId === defaultCandidate.versionId)) {
            return defaultCandidate
        }
        return filteredCandidates[0]
    }, [filteredCandidates, defaultCandidate])

    const selectedTarget = React.useMemo(
        () => filteredCandidates.find(candidate => candidate.versionId === selectedTargetId) ?? fallbackTarget,
        [filteredCandidates, selectedTargetId, fallbackTarget]
    )

    const renderVersionThumb = (version: VersionRead) => (
        renderThumb ? renderThumb(version) : <ModelPickerThumb version={version} classPrefix={classPrefix}/>
    )

    const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault()
        if (!source || !selectedTarget) {
            return
        }
        onConfirm(source, selectedTarget)
    }

    const sourceColorHue = source ? (resolvedColors[source.versionId] ?? 240) : 240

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
            className={modalClassName}
            title={title}
            titleIcon={
                <span className='app-confirm-header-icon app-confirm-header-icon--primary' aria-hidden='true'>
                    {titleIcon}
                </span>
            }
            titleAdornment={source ? (
                <span
                    className={`badge ${classPrefix}-version-badge`}
                    style={{ backgroundColor: hsl(sourceColorHue) }}
                >
                    {formatVersionTag(source)}
                </span>
            ) : undefined}
            subtitle={subtitle}
            closeLabel={closeLabel}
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
                        disabled={!source || !selectedTarget}
                    >
                        {confirmIcon}
                        <span>{confirmLabel}</span>
                    </button>
                </>
            }
        >
            <div className='app-modal-fields'>
                <div className='app-modal-field'>
                    <span className='app-modal-label'>{sourceLabel}</span>
                    {source ? (
                        <div className={`${classPrefix}-source-card`}>
                            {renderVersionThumb(source)}
                            <div className={`${classPrefix}-card-body`}>
                                <div className={`${classPrefix}-target-header`}>
                                    <span
                                        className={`badge ${classPrefix}-target-badge`}
                                        style={{ backgroundColor: hsl(sourceColorHue) }}
                                    >
                                        {formatVersionTag(source)}
                                    </span>
                                    <span className={`${classPrefix}-target-meta`}>
                                        {formatDateHourMinute(new Date(source.created))}
                                    </span>
                                </div>
                                <span className={`${classPrefix}-target-desc`}>
                                    {source.description || 'Model snapshot'}
                                </span>
                            </div>
                        </div>
                    ) : (
                        <p className='app-modal-hint'>
                            {sourceEmptyHint}
                        </p>
                    )}
                </div>

                <div className='app-modal-field'>
                    <span className='app-modal-label' id={targetGroupLabelId}>
                        {targetLabel}
                    </span>
                    {candidates.length === 0 ? (
                        <p className='app-modal-hint'>
                            {emptyHint}
                        </p>
                    ) : (
                        <>
                            {searchable && (
                                <SignatureSidebarSearch
                                    className={`${classPrefix}-search`}
                                    value={searchQuery}
                                    onChange={setSearchQuery}
                                    placeholder={searchPlaceholder}
                                    ariaLabel={searchPlaceholder}
                                />
                            )}
                            {filteredCandidates.length === 0 ? (
                                <p className='app-modal-hint'>
                                    No matching models found.
                                </p>
                            ) : (
                                <div
                                    className={`${classPrefix}-target-list`}
                                    role='radiogroup'
                                    aria-labelledby={targetGroupLabelId}
                                >
                                    {filteredCandidates.map(candidate => {
                                        const isSelected = selectedTarget?.versionId === candidate.versionId
                                        const candidateHue = resolvedColors[candidate.versionId] ?? 240
                                        const relation = source && relationLabel
                                            ? relationLabel(source, candidate)
                                            : undefined
                                        const notice = source && candidateNotice
                                            ? candidateNotice(source, candidate)
                                            : undefined
                                        return (
                                            <label
                                                key={candidate.versionId}
                                                className={`${classPrefix}-target-option${isSelected ? ' is-selected' : ''}`}
                                            >
                                                <input
                                                    type='radio'
                                                    className={`${classPrefix}-target-radio`}
                                                    name={radioName}
                                                    value={candidate.versionId}
                                                    checked={isSelected}
                                                    onChange={() => setSelectedTargetId(candidate.versionId)}
                                                />
                                                {renderVersionThumb(candidate)}
                                                <div className={`${classPrefix}-card-body`}>
                                                    <div className={`${classPrefix}-target-header`}>
                                                        <span
                                                            className={`badge ${classPrefix}-target-badge`}
                                                            style={{ backgroundColor: hsl(candidateHue) }}
                                                        >
                                                            {formatVersionTag(candidate)}
                                                        </span>
                                                        {relation && (
                                                            <span className={`${classPrefix}-target-relation`}>{relation}</span>
                                                        )}
                                                        <span className={`${classPrefix}-target-meta`}>
                                                            {formatDateHourMinute(new Date(candidate.created))}
                                                        </span>
                                                    </div>
                                                    <span className={`${classPrefix}-target-desc`}>
                                                        {candidate.description || 'Model snapshot'}
                                                    </span>
                                                    {notice && (
                                                        <span className={`${classPrefix}-target-notice`}>{notice}</span>
                                                    )}
                                                </div>
                                            </label>
                                        )
                                    })}
                                </div>
                            )}
                        </>
                    )}
                </div>
            </div>
        </Modal>
    )
}
