import { VersionRead } from 'productboard-common'
import { canonicalizeUvrId } from 'productboard-ldraw'

import { normalizeCanonicalFeatureIds, VariantSelection } from './compareVariants'
import { pickDefaultMergeTarget } from './mergeHelpers'
import { getPlainModelTypeLabel } from './plainLabels'

export type CompareSelectionMode = 'changes-first' | 'variant' | 'options' | 'all' | 'collage'

export interface CompareQuerySelectionExtras {
    optionsB?: string[]
    variantB?: string
    linked?: boolean
}

export type CompareQuerySelection = (
    | { mode: 'changes-first' }
    | { mode: 'all' }
    | { mode: 'collage' }
    | { mode: 'variant'; variantId: string }
    | { mode: 'options'; featureIds: string[] }
) & CompareQuerySelectionExtras

export interface EncodeCompareQueryExtras {
    variantB?: string | null
    optionsB?: readonly string[]
    linked?: boolean
}

export type EncodeCompareQueryInput = (
    | { mode: 'changes-first' }
    | { mode: 'all' }
    | { mode: 'collage' }
    | { mode: 'variant'; variantId?: string | null }
    | { mode: 'options'; featureIds?: readonly string[] }
) & EncodeCompareQueryExtras

export function decodeCompareSelectionQuery(search: string | undefined | null): CompareQuerySelection | null {
    if (!search) {
        return null
    }
    const params = new URLSearchParams(search)

    const linkParam = (params.get('link') || '').trim().toLowerCase()
    const isUnlinked = linkParam === 'off' || linkParam === 'false' || linkParam === '0'

    const variantBRaw = (params.get('variantB') || '').trim()
    const variantBId = variantBRaw ? canonicalizeUvrId(variantBRaw) : ''

    const optionBTokens = params
        .getAll('optionsB')
        .flatMap(entry => entry.split(','))
        .map(token => token.trim())
        .filter(Boolean)
    const optionsBIds = normalizeCanonicalFeatureIds(optionBTokens)

    const attachExtras = <T extends CompareQuerySelection>(base: T, includeSideB = true): T => {
        if (includeSideB) {
            if (variantBId) {
                base.variantB = variantBId
            } else if (optionsBIds.length > 0) {
                base.optionsB = optionsBIds
            }
        }
        if (isUnlinked) {
            base.linked = false
        }
        return base
    }

    const showParam = (params.get('show') || '').trim().toLowerCase()
    if (showParam === 'all') {
        return attachExtras({ mode: 'all' }, false)
    }
    if (showParam === 'collage') {
        return attachExtras({ mode: 'collage' }, false)
    }

    const variantRaw = (params.get('variant') || '').trim()
    if (variantRaw) {
        const variantId = canonicalizeUvrId(variantRaw)
        if (variantId) {
            return attachExtras({ mode: 'variant', variantId })
        }
    }

    const optionTokens = params
        .getAll('options')
        .flatMap(entry => entry.split(','))
        .map(token => token.trim())
        .filter(Boolean)
    const featureIds = normalizeCanonicalFeatureIds(optionTokens)
    if (featureIds.length > 0) {
        return attachExtras({ mode: 'options', featureIds })
    }

    if (variantBId || optionsBIds.length > 0 || isUnlinked) {
        return attachExtras({ mode: 'changes-first' })
    }

    return null
}

export function encodeCompareSelectionQuery(
    selection: EncodeCompareQueryInput,
    currentSearch?: string | null
): string {
    const params = new URLSearchParams(currentSearch || '')
    params.delete('show')
    params.delete('variant')
    params.delete('options')
    params.delete('variantB')
    params.delete('optionsB')
    params.delete('link')

    switch (selection.mode) {
        case 'all':
            params.set('show', 'all')
            break
        case 'collage':
            params.set('show', 'collage')
            break
        case 'variant': {
            const variantId = selection.variantId ? canonicalizeUvrId(selection.variantId) : ''
            if (variantId) {
                params.set('variant', variantId)
            }
            break
        }
        case 'options': {
            const featureIds = normalizeCanonicalFeatureIds(selection.featureIds)
            if (featureIds.length > 0) {
                params.set('options', featureIds.join(','))
            }
            break
        }
        case 'changes-first':
            break
    }

    if (selection.mode !== 'all' && selection.mode !== 'collage') {
        const variantBId = selection.variantB ? canonicalizeUvrId(selection.variantB) : ''
        if (variantBId) {
            params.set('variantB', variantBId)
        } else if (selection.optionsB) {
            const optionsBIds = normalizeCanonicalFeatureIds(selection.optionsB)
            if (optionsBIds.length > 0) {
                params.set('optionsB', optionsBIds.join(','))
            }
        }
    }

    if (selection.linked === false) {
        params.set('link', 'off')
    }

    const serialized = params.toString()
    return serialized ? `?${serialized}` : ''
}

export function toVariantSelection(
    modeOrSelection: CompareSelectionMode | { mode: CompareSelectionMode; featureIds?: readonly string[] },
    featureIds?: readonly string[]
): VariantSelection {
    const mode = typeof modeOrSelection === 'string' ? modeOrSelection : modeOrSelection.mode
    const rawFeatureIds = typeof modeOrSelection === 'string'
        ? featureIds
        : (featureIds ?? modeOrSelection.featureIds)

    if (mode === 'all') {
        return { mode: 'all' }
    }
    if (mode === 'collage') {
        return { mode: 'collage' }
    }
    return {
        mode: 'features',
        featureIds: normalizeCanonicalFeatureIds(rawFeatureIds)
    }
}

export type CompareUrlInvalidReason =
    | 'loading'
    | 'too_few_versions'
    | 'missing_versions'
    | 'missing_target'
    | 'duplicate_target'
    | 'unavailable'

export interface CompareUrlSelectionResult<T extends VersionRead = VersionRead> {
    valid: boolean
    isLoading: boolean
    versionIds: string[]
    source?: T
    target?: T
    reasonCode?: CompareUrlInvalidReason
    reason?: string
    needsTarget: boolean
    singleSourceCandidate?: T
}

export function parseCompareVersionIds<
    T extends Pick<VersionRead, 'versionId'>
>(
    versionIdParam: string | undefined,
    orderedVersions: readonly T[]
): { versionA?: T; versionB?: T } {
    if (orderedVersions.length === 0) {
        return {}
    }
    const rawIds = (versionIdParam ?? '')
        .split('+')
        .map(part => part.trim())
        .filter(Boolean)
    if (rawIds.length === 0) {
        return {}
    }

    const versionA = rawIds[0] ? orderedVersions.find(v => v.versionId === rawIds[0]) : undefined
    const versionB = rawIds[1] && rawIds[1] !== rawIds[0]
        ? orderedVersions.find(v => v.versionId === rawIds[1])
        : undefined

    return { versionA, versionB }
}

export function resolveCompareUrlSelection<T extends VersionRead = VersionRead>(
    versionIdParam: string | undefined,
    versions: readonly T[] | null | undefined
): CompareUrlSelectionResult<T> {
    if (!versions) {
        return {
            valid: false,
            isLoading: true,
            versionIds: [],
            needsTarget: false,
            reasonCode: 'loading'
        }
    }

    const visibleVersions = versions.filter(version => !version.deleted)
    const rawIds = (versionIdParam ?? '')
        .split('+')
        .map(part => part.trim())
        .filter(Boolean)

    const uniqueIds: string[] = []
    const seenIds = new Set<string>()
    for (const id of rawIds) {
        if (!seenIds.has(id)) {
            seenIds.add(id)
            uniqueIds.push(id)
        }
    }
    const hasDuplicateIds = uniqueIds.length !== rawIds.length

    const visibleById = new Map(visibleVersions.map(version => [version.versionId, version]))
    const matchedA = rawIds[0] ? visibleById.get(rawIds[0]) : undefined
    const matchedB = rawIds[1] && rawIds[1] !== rawIds[0] ? visibleById.get(rawIds[1]) : undefined

    if (visibleVersions.length < 2) {
        return {
            valid: false,
            isLoading: false,
            source: matchedA,
            target: matchedB,
            versionIds: uniqueIds,
            needsTarget: false,
            reasonCode: 'too_few_versions',
            reason: 'At least two models in this product are needed to compare side by side.'
        }
    }

    if (rawIds.length === 0) {
        return {
            valid: false,
            isLoading: false,
            versionIds: [],
            needsTarget: false,
            reasonCode: 'missing_versions',
            reason: 'Pick two models to compare side by side.'
        }
    }

    if (rawIds.length === 1) {
        if (matchedA) {
            return {
                valid: false,
                isLoading: false,
                source: matchedA,
                versionIds: [matchedA.versionId],
                needsTarget: true,
                singleSourceCandidate: matchedA,
                reasonCode: 'missing_target',
                reason: 'Pick a model to compare with.'
            }
        }
        return {
            valid: false,
            isLoading: false,
            versionIds: uniqueIds,
            needsTarget: false,
            reasonCode: 'unavailable',
            reason: 'This model is no longer available.'
        }
    }

    if (hasDuplicateIds && uniqueIds.length === 1) {
        if (matchedA) {
            return {
                valid: false,
                isLoading: false,
                source: matchedA,
                versionIds: [matchedA.versionId],
                needsTarget: true,
                singleSourceCandidate: matchedA,
                reasonCode: 'duplicate_target',
                reason: 'Pick a model to compare with.'
            }
        }
        return {
            valid: false,
            isLoading: false,
            versionIds: uniqueIds,
            needsTarget: false,
            reasonCode: 'unavailable',
            reason: 'This model is no longer available.'
        }
    }

    if (rawIds.length === 2) {
        if (matchedA && matchedB) {
            return {
                valid: true,
                isLoading: false,
                source: matchedA,
                target: matchedB,
                versionIds: [matchedA.versionId, matchedB.versionId],
                needsTarget: false
            }
        }
        const remainingValid = matchedA ?? matchedB
        return {
            valid: false,
            isLoading: false,
            source: matchedA,
            target: matchedB,
            versionIds: uniqueIds,
            needsTarget: false,
            singleSourceCandidate: remainingValid,
            reasonCode: 'unavailable',
            reason: 'This model is no longer available.'
        }
    }

    const remainingValid = matchedA ?? matchedB
    return {
        valid: false,
        isLoading: false,
        source: matchedA,
        target: matchedB,
        versionIds: uniqueIds,
        needsTarget: Boolean(remainingValid),
        singleSourceCandidate: remainingValid,
        reasonCode: remainingValid ? 'missing_target' : 'unavailable',
        reason: remainingValid ? 'Pick a model to compare with.' : 'This model is no longer available.'
    }
}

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
