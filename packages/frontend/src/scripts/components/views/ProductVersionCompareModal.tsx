import * as React from 'react'

import { VersionRead } from 'productboard-common'

import { ModelPickerModal } from './ModelPickerModal'
import { orderVersionsChronological, orderVersionsNewestFirst } from './ProductVersionContent'
import {
    getCompareCandidateNotice,
    getCompareRelationLabel,
    getCompareTargetCandidates,
    pickCompareSourceVersion,
    pickDefaultCompareTarget
} from '../../functions/compareHelpers'
import { computeColor } from '../../functions/tree'
import { ShowIcon } from '../icons/EditorIcons'

export interface ProductVersionCompareModalProps {
    isOpen: boolean
    sourceVersion?: VersionRead
    defaultTargetId?: string
    versions: VersionRead[]
    portal?: boolean
    confirmLabel?: string
    searchable?: boolean
    renderThumb?: (version: VersionRead) => React.ReactNode
    onConfirm: (sourceVersion: VersionRead, targetVersion: VersionRead) => void
    onClose: () => void
}

export const ProductVersionCompareModal: React.FC<ProductVersionCompareModalProps> = ({
    isOpen,
    sourceVersion,
    defaultTargetId,
    versions,
    portal = true,
    confirmLabel = 'Compare',
    searchable,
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
        () => pickCompareSourceVersion(sourceVersion, orderedVersions),
        [sourceVersion, orderedVersions]
    )
    const targetCandidates = React.useMemo(
        () => getCompareTargetCandidates(resolvedSource, orderedVersions),
        [resolvedSource, orderedVersions]
    )
    const defaultTarget = React.useMemo(
        () => pickDefaultCompareTarget(resolvedSource, targetCandidates),
        [resolvedSource, targetCandidates]
    )
    const resolvedDefaultTargetId = React.useMemo(() => {
        if (defaultTargetId && targetCandidates.some(candidate => candidate.versionId === defaultTargetId)) {
            return defaultTargetId
        }
        return defaultTarget?.versionId
    }, [defaultTargetId, targetCandidates, defaultTarget])

    return (
        <ModelPickerModal
            isOpen={isOpen}
            source={resolvedSource}
            candidates={targetCandidates}
            defaultCandidateId={resolvedDefaultTargetId}
            versionColors={versionColors}
            portal={portal}
            title='Compare models'
            titleIcon={<ShowIcon size={16}/>}
            subtitle='Pick the model you want to put next to yours.'
            closeLabel='Cancel model comparison selection'
            sourceLabel='Your model'
            sourceEmptyHint='No model is available to compare yet.'
            targetLabel='Compare with'
            emptyHint='There is no other model in this product yet.'
            confirmLabel={confirmLabel}
            confirmIcon={<ShowIcon/>}
            searchable={searchable ?? targetCandidates.length > 8}
            searchPlaceholder='Search models...'
            renderThumb={renderThumb}
            relationLabel={getCompareRelationLabel}
            candidateNotice={getCompareCandidateNotice}
            modalClassName='model-picker-modal compare-target-modal'
            classPrefix='model-picker'
            targetGroupLabelId='compare-target-group-label'
            radioName='compareTargetVersionId'
            onConfirm={onConfirm}
            onClose={onClose}
        />
    )
}
