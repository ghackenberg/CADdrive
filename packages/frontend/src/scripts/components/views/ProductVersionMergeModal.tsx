import * as React from 'react'

import { VersionRead } from 'productboard-common'

import { ModelPickerModal } from './ModelPickerModal'
import { orderVersionsChronological, orderVersionsNewestFirst } from './ProductVersionContent'
import {
    getMergeableTargetCandidates,
    pickDefaultMergeTarget,
    pickMergeSourceVersion
} from '../../functions/mergeHelpers'
import { computeColor } from '../../functions/tree'
import { MergeIcon } from '../icons/EditorIcons'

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

function getMergeRelationLabel(
    source: VersionRead,
    candidate: VersionRead
): string | undefined {
    const isBasePartner =
        (source.baseVersionIds || []).includes(candidate.versionId) ||
        (candidate.baseVersionIds || []).includes(source.versionId)
    return isBasePartner ? 'Base model' : undefined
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

    return (
        <ModelPickerModal
            isOpen={isOpen}
            source={resolvedSource}
            candidates={targetCandidates}
            defaultCandidateId={defaultTarget?.versionId}
            versionColors={versionColors}
            portal={portal}
            title='Merge Models'
            titleIcon={<MergeIcon size={16}/>}
            subtitle='Choose the target brick model to merge with the active model.'
            closeLabel='Cancel merge model selection'
            sourceLabel='Source model (active)'
            sourceEmptyHint='No brick model created with the 3D editor is selected.'
            targetLabel='Target model to merge'
            emptyHint='No compatible brick models are available to merge with this model.'
            confirmLabel={confirmLabel}
            confirmIcon={<MergeIcon/>}
            renderThumb={renderThumb}
            relationLabel={getMergeRelationLabel}
            modalClassName='merge-target-modal'
            classPrefix='merge-modal'
            targetGroupLabelId='merge-target-group-label'
            radioName='mergeTargetVersionId'
            onConfirm={onConfirm}
            onClose={onClose}
        />
    )
}
