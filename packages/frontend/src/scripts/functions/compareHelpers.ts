import { VersionRead } from 'productboard-common'

import { pickDefaultMergeTarget } from './mergeHelpers'
import { getPlainModelTypeLabel } from './plainLabels'

export function pickCompareSourceVersion<
    T extends Pick<VersionRead, 'versionId' | 'deleted'>
>(
    activeVersion: T | null | undefined,
    orderedVersions: readonly T[]
): T | undefined {
    if (activeVersion && !activeVersion.deleted) {
        return activeVersion
    }
    return orderedVersions.find(version => !version.deleted)
}

export function getCompareTargetCandidates<
    T extends Pick<VersionRead, 'versionId' | 'deleted'>
>(
    sourceVersion: Pick<VersionRead, 'versionId'> | null | undefined,
    orderedVersions: readonly T[]
): T[] {
    if (!sourceVersion) {
        return []
    }
    return orderedVersions.filter(
        version => !version.deleted && version.versionId !== sourceVersion.versionId
    )
}

export function pickDefaultCompareTarget<
    T extends Pick<VersionRead, 'versionId' | 'baseVersionIds'>
>(
    sourceVersion: Pick<VersionRead, 'versionId' | 'baseVersionIds'> | null | undefined,
    candidates: readonly T[]
): T | undefined {
    return pickDefaultMergeTarget(sourceVersion, candidates)
}

export function getCompareRelationLabel(
    sourceVersion: Pick<VersionRead, 'versionId' | 'baseVersionIds'>,
    candidate: Pick<VersionRead, 'versionId' | 'baseVersionIds'>
): string | undefined {
    if ((sourceVersion.baseVersionIds || []).includes(candidate.versionId)) {
        return 'Previous version'
    }
    if ((candidate.baseVersionIds || []).includes(sourceVersion.versionId)) {
        return 'Next version'
    }
    return undefined
}

export function haveDifferentCompareModelTypes(
    sourceVersion: Pick<VersionRead, 'modelType'>,
    candidate: Pick<VersionRead, 'modelType'>
): boolean {
    return getPlainModelTypeLabel(sourceVersion.modelType) !== getPlainModelTypeLabel(candidate.modelType)
}

export function getCompareCandidateNotice(
    sourceVersion: Pick<VersionRead, 'modelType'>,
    candidate: Pick<VersionRead, 'modelType'>
): string | undefined {
    if (haveDifferentCompareModelTypes(sourceVersion, candidate)) {
        return 'Different file type – only the 3D picture can be compared'
    }
    return undefined
}
