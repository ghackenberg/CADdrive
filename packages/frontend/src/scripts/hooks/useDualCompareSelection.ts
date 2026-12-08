import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useHistory } from 'react-router'

import {
    canonicalizeUvrId,
    UvrConfiguration,
    UvrModel,
    validateUvrSelection
} from 'productboard-ldraw'

import {
    COMPARE_OPTIONS_RESET_NOTICE,
    findConfigurationById,
    useCompareDerivedData,
    variantSelectionEquals
} from './useCompareSelection'
import { useDisplayLocation } from '../contexts/DisplayLocation'
import {
    CompareQuerySelection,
    CompareSelectionMode,
    decodeCompareSelectionQuery,
    encodeCompareSelectionQuery,
    EncodeCompareQueryInput,
    toVariantSelection
} from '../functions/compareHelpers'
import {
    CompareSide,
    computeRelocatedFeatureIds,
    computeSyncGaps,
    hasFeature,
    otherSide,
    projectSelection,
    SyncGap,
    SyncNotice,
    syncActivateFeatures,
    syncSelectNamedVariant,
    syncToggleFeature
} from '../functions/compareSync'
import {
    BASIC_PARTS_OPTION_ID,
    CompareOptionTree,
    CompareUvrInput,
    listUnreachableChanges,
    normalizeCanonicalFeatureIds,
    OptionChangeMap,
    UnreachableChange,
    VariantSelection
} from '../functions/compareVariants'
import { humanizeUvrIdentifier } from '../functions/plainLabels'
import {
    activateUvrFeatureSelection,
    defaultFeatureSelection,
    findMatchingUvrConfigurationId,
    sameFeatureSet
} from '../functions/uvrStudioHelpers'

export const COMPARE_LINK_STORAGE_KEY = 'caddrive.compare.linkChoices'
export const SYNC_NOTICE_TIMEOUT_MS = 2500

export interface UseDualCompareSelectionOptions {
    pairKey?: string
    uvrA: CompareUvrInput
    uvrB?: CompareUvrInput
    search?: string
    onSearchChange?: (nextSearch: string) => void
    debounceMs?: number
    onOptionsReset?: (notice: string) => void
}

export interface DualSideSelection {
    featureIds: string[]
    matchingVariantId: string | null
    variantSelection: VariantSelection
    unreachableChanges: UnreachableChange[]
}

export interface UseDualCompareSelectionResult {
    pairKey: string
    mode: CompareSelectionMode
    linked: boolean
    lastEditedSide: CompareSide
    hasOptionsA: boolean
    hasOptionsB: boolean
    uvrA: UvrModel | null
    uvrB: UvrModel | null
    optionTree: CompareOptionTree
    changeMap: OptionChangeMap
    configurationsA: UvrConfiguration[]
    configurationsB: UvrConfiguration[]
    a: DualSideSelection
    b: DualSideSelection
    gaps: SyncGap[]
    notice: SyncNotice | null
    relocatedFeatureIds: ReadonlySet<string>
    resetNotice: string | null
    setLinked: (linked: boolean) => void
    setMode: (mode: 'changes-first' | 'all' | 'collage') => void
    selectVariant: (side: CompareSide, variantId: string) => void
    toggleFeature: (side: CompareSide, featureId: string) => void
    activateFeatures: (side: CompareSide, featureIds: readonly string[]) => void
    nextUnreachableChange: (side: CompareSide) => UnreachableChange | null
    dismissNotice: () => void
    dismissResetNotice: () => void
}

interface InternalDualState {
    mode: CompareSelectionMode
    variantIdA?: string
    variantIdB?: string
    featureIdsA: string[]
    featureIdsB: string[]
    linkedOverride?: boolean
}

function readStoredLinkPreference(): boolean {
    if (typeof window === 'undefined') {
        return true
    }
    try {
        const raw = window.localStorage?.getItem(COMPARE_LINK_STORAGE_KEY)
        if (raw === 'false' || raw === '0' || raw === 'off') {
            return false
        }
        if (raw === 'true' || raw === '1' || raw === 'on') {
            return true
        }
        return true
    } catch {
        return true
    }
}

function writeStoredLinkPreference(linked: boolean): void {
    if (typeof window === 'undefined') {
        return
    }
    try {
        window.localStorage?.setItem(COMPARE_LINK_STORAGE_KEY, linked ? 'true' : 'false')
    } catch {
        // Ignore storage errors (SSR / restricted privacy storage)
    }
}

function getFeatureLabel(uvr: UvrModel | null, rawId: string): string {
    const canon = canonicalizeUvrId(rawId) || rawId
    const node = uvr?.features[canon] ?? uvr?.features[rawId]
    return humanizeUvrIdentifier(node?.label || node?.submodelName || canon) || node?.label || canon
}

function projectChangesFirstForSide(
    uvr: UvrModel | null,
    changesFirstIds: readonly string[]
): string[] {
    if (!uvr || !uvr.isUvrModel) {
        return []
    }
    const defaults = normalizeCanonicalFeatureIds(defaultFeatureSelection(uvr))
    const targets = normalizeCanonicalFeatureIds(changesFirstIds).filter(id => hasFeature(uvr, id))
    if (targets.length === 0) {
        return defaults
    }
    const candidate = normalizeCanonicalFeatureIds(activateUvrFeatureSelection(uvr, defaults, targets))
    if (validateUvrSelection(uvr, candidate).valid) {
        return candidate
    }
    let current = defaults
    for (const targetId of targets) {
        const next = normalizeCanonicalFeatureIds(activateUvrFeatureSelection(uvr, current, targetId))
        if (validateUvrSelection(uvr, next).valid) {
            current = next
        }
    }
    return current
}

function resolveMatchingVariantId(
    uvr: UvrModel | null,
    selectedFeatureIds: readonly string[],
    preferredVariantId?: string
): string | null {
    if (!uvr || !uvr.isUvrModel) {
        return null
    }
    if (preferredVariantId) {
        const cfg = findConfigurationById(uvr.configurations, preferredVariantId)
        if (cfg && sameFeatureSet(cfg.requiredFeatures, selectedFeatureIds)) {
            return canonicalizeUvrId(cfg.id) || cfg.id
        }
    }
    const matchId = findMatchingUvrConfigurationId(uvr, selectedFeatureIds)
    return matchId ? (canonicalizeUvrId(matchId) || matchId) : null
}

function buildDualStateFromDecodedQuery(
    decoded: CompareQuerySelection | null,
    hasLoadedAnyModel: boolean,
    uvrAObj: UvrModel | null,
    uvrBObj: UvrModel | null,
    unionUvr: UvrModel,
    configurations: readonly UvrConfiguration[],
    configurationsA: readonly UvrConfiguration[],
    configurationsB: readonly UvrConfiguration[],
    changesFirstA: readonly string[],
    changesFirstB: readonly string[]
): { state: InternalDualState; stale: boolean } {
    if (!decoded) {
        return {
            state: {
                mode: 'changes-first',
                featureIdsA: [],
                featureIdsB: []
            },
            stale: false
        }
    }

    const linkedOverride = decoded.linked === false ? false : undefined

    if (decoded.mode === 'all') {
        return {
            state: {
                mode: 'all',
                featureIdsA: [],
                featureIdsB: [],
                linkedOverride
            },
            stale: false
        }
    }

    if (decoded.mode === 'collage') {
        return {
            state: {
                mode: 'collage',
                featureIdsA: [],
                featureIdsB: [],
                linkedOverride
            },
            stale: false
        }
    }

    if (!hasLoadedAnyModel) {
        return {
            state: {
                mode: decoded.mode,
                ...(decoded.mode === 'variant' ? { variantIdA: decoded.variantId } : {}),
                ...(decoded.variantB ? { variantIdB: decoded.variantB } : {}),
                featureIdsA: decoded.mode === 'options' ? decoded.featureIds : [],
                featureIdsB: decoded.optionsB ?? [],
                linkedOverride
            },
            stale: false
        }
    }

    const hasExplicitB = Boolean(decoded.variantB || (decoded.optionsB && decoded.optionsB.length > 0))
    let staleA = false
    let staleB = false
    let variantIdA: string | undefined
    let variantIdB: string | undefined
    let featureIdsA: string[] = [...changesFirstA]
    let featureIdsB: string[] = [...changesFirstB]

    if (decoded.mode === 'variant') {
        const cfgA = uvrAObj?.isUvrModel
            ? findConfigurationById(configurationsA, decoded.variantId)
            : undefined
        const cfgAny = findConfigurationById(configurations, decoded.variantId)

        if (!hasExplicitB) {
            if (!cfgAny) {
                staleA = true
            } else if (cfgA) {
                variantIdA = canonicalizeUvrId(cfgA.id) || cfgA.id
                featureIdsA = normalizeCanonicalFeatureIds(cfgA.requiredFeatures)
            } else if (uvrAObj?.isUvrModel) {
                featureIdsA = projectSelection(uvrBObj, uvrAObj, cfgAny.requiredFeatures, changesFirstA).sel
            } else {
                featureIdsA = []
            }
        } else {
            const validForA = uvrAObj?.isUvrModel ? Boolean(cfgA) : Boolean(cfgAny)
            if (!validForA) {
                staleA = true
            } else if (cfgA) {
                variantIdA = canonicalizeUvrId(cfgA.id) || cfgA.id
                featureIdsA = normalizeCanonicalFeatureIds(cfgA.requiredFeatures)
            } else {
                featureIdsA = []
            }
        }
    } else if (decoded.mode === 'options') {
        if (!hasExplicitB) {
            const hasUnknown = decoded.featureIds.some(fid => !unionUvr.features[fid])
            if (hasUnknown) {
                staleA = true
            } else if (uvrAObj?.isUvrModel) {
                featureIdsA = decoded.featureIds.filter(fid => hasFeature(uvrAObj, fid))
            } else {
                featureIdsA = decoded.featureIds
            }
        } else {
            const hasUnknownA = uvrAObj?.isUvrModel
                ? decoded.featureIds.some(fid => !hasFeature(uvrAObj, fid))
                : decoded.featureIds.some(fid => !unionUvr.features[fid])
            if (hasUnknownA) {
                staleA = true
            } else {
                featureIdsA = uvrAObj?.isUvrModel ? decoded.featureIds : []
            }
        }
    }

    if (decoded.variantB) {
        const cfgB = uvrBObj?.isUvrModel
            ? findConfigurationById(configurationsB, decoded.variantB)
            : findConfigurationById(configurations, decoded.variantB)
        if (!cfgB) {
            staleB = true
        } else {
            variantIdB = canonicalizeUvrId(cfgB.id) || cfgB.id
            featureIdsB = uvrBObj?.isUvrModel
                ? normalizeCanonicalFeatureIds(cfgB.requiredFeatures)
                : []
        }
    } else if (decoded.optionsB && decoded.optionsB.length > 0) {
        const hasUnknownB = uvrBObj?.isUvrModel
            ? decoded.optionsB.some(fid => !hasFeature(uvrBObj, fid))
            : decoded.optionsB.some(fid => !unionUvr.features[fid])
        if (hasUnknownB) {
            staleB = true
        } else {
            featureIdsB = uvrBObj?.isUvrModel ? decoded.optionsB : []
        }
    } else if (!staleA) {
        if (decoded.mode === 'variant') {
            const cfgB = uvrBObj?.isUvrModel
                ? findConfigurationById(configurationsB, decoded.variantId)
                : undefined
            if (cfgB) {
                variantIdB = canonicalizeUvrId(cfgB.id) || cfgB.id
                featureIdsB = normalizeCanonicalFeatureIds(cfgB.requiredFeatures)
            } else if (uvrBObj?.isUvrModel) {
                const sourceSel = uvrAObj?.isUvrModel
                    ? featureIdsA
                    : (findConfigurationById(configurations, decoded.variantId)?.requiredFeatures ?? [])
                const sourceModel = uvrAObj?.isUvrModel ? uvrAObj : unionUvr
                featureIdsB = projectSelection(sourceModel, uvrBObj, sourceSel, changesFirstB).sel
            } else {
                featureIdsB = []
            }
        } else if (decoded.mode === 'options') {
            if (uvrBObj?.isUvrModel) {
                featureIdsB = uvrAObj?.isUvrModel
                    ? projectSelection(uvrAObj, uvrBObj, featureIdsA, changesFirstB).sel
                    : decoded.featureIds.filter(fid => hasFeature(uvrBObj, fid))
            } else {
                featureIdsB = []
            }
        }
    }

    let resolvedMode: CompareSelectionMode = decoded.mode
    if (staleA && (!hasExplicitB || staleB)) {
        resolvedMode = 'changes-first'
        variantIdA = undefined
        variantIdB = undefined
        featureIdsA = [...changesFirstA]
        featureIdsB = [...changesFirstB]
    } else if (staleA) {
        resolvedMode = 'changes-first'
        variantIdA = undefined
        featureIdsA = [...changesFirstA]
    } else if (staleB) {
        variantIdB = undefined
        featureIdsB = [...changesFirstB]
    }

    return {
        state: {
            mode: resolvedMode,
            ...(variantIdA ? { variantIdA } : {}),
            ...(variantIdB ? { variantIdB } : {}),
            featureIdsA,
            featureIdsB,
            linkedOverride
        },
        stale: staleA || staleB
    }
}

function buildEncodeQueryInput(
    state: InternalDualState,
    linked: boolean,
    changesFirstB: readonly string[],
    uvrAObj: UvrModel | null,
    uvrBObj: UvrModel | null
): EncodeCompareQueryInput {
    const linkedExtra = linked ? {} : { linked: false }

    if (state.mode === 'all') {
        return { mode: 'all', ...linkedExtra }
    }
    if (state.mode === 'collage') {
        return { mode: 'collage', ...linkedExtra }
    }

    const projectedB = uvrBObj?.isUvrModel
        ? (uvrAObj?.isUvrModel
            ? projectSelection(uvrAObj, uvrBObj, state.featureIdsA, changesFirstB).sel
            : changesFirstB)
        : []
    const hasDivergentB = Boolean(uvrBObj?.isUvrModel) && (
        !linked
        || Boolean(state.variantIdB && state.variantIdB !== state.variantIdA)
        || !sameFeatureSet(state.featureIdsB, projectedB)
    )

    const bExtras = hasDivergentB
        ? (state.variantIdB
            ? { variantB: state.variantIdB }
            : state.featureIdsB.length > 0
                ? { optionsB: state.featureIdsB }
                : {})
        : {}

    if (state.mode === 'changes-first') {
        const keptBExtras = state.variantIdB
            ? { variantB: state.variantIdB }
            : (!sameFeatureSet(state.featureIdsB, changesFirstB) && state.featureIdsB.length > 0
                ? { optionsB: state.featureIdsB }
                : {})
        return {
            mode: 'changes-first',
            ...keptBExtras,
            ...linkedExtra
        }
    }

    if (state.mode === 'variant' && state.variantIdA) {
        return {
            mode: 'variant',
            variantId: state.variantIdA,
            ...bExtras,
            ...linkedExtra
        }
    }

    return {
        mode: 'options',
        featureIds: state.featureIdsA,
        ...bExtras,
        ...linkedExtra
    }
}

export function useDualCompareSelection(
    options: UseDualCompareSelectionOptions
): UseDualCompareSelectionResult {
    const effectivePairKey = options.pairKey ?? ''
    const debounceMs = options.debounceMs ?? 150
    const displayLocation = useDisplayLocation()
    const history = useHistory() as {
        replace?: (target: { pathname: string; search: string; hash?: string }) => void
    } | undefined

    const effectiveSearch = options.search !== undefined ? options.search : displayLocation.search

    const {
        uvrAObj,
        uvrBObj,
        hasOptionsA,
        hasOptionsB,
        hasLoadedAnyModel,
        optionTree,
        changeMap,
        unionUvr,
        changesFirstFeatureIds,
        configurations
    } = useCompareDerivedData(options.uvrA, options.uvrB)

    const configurationsA = useMemo(
        () => uvrAObj?.configurations ?? [],
        [uvrAObj]
    )
    const configurationsB = useMemo(
        () => uvrBObj?.configurations ?? [],
        [uvrBObj]
    )
    const relocatedFeatureIds = useMemo(
        () => computeRelocatedFeatureIds(uvrAObj, uvrBObj),
        [uvrAObj, uvrBObj]
    )

    const { changesFirstA, changesFirstB } = useMemo(() => ({
        changesFirstA: projectChangesFirstForSide(uvrAObj, changesFirstFeatureIds),
        changesFirstB: projectChangesFirstForSide(uvrBObj, changesFirstFeatureIds)
    }), [changesFirstFeatureIds, uvrAObj, uvrBObj])

    const decodedQuery = useMemo(
        () => decodeCompareSelectionQuery(effectiveSearch),
        [effectiveSearch]
    )

    const queryResolution = useMemo(
        () => buildDualStateFromDecodedQuery(
            decodedQuery,
            hasLoadedAnyModel,
            uvrAObj,
            uvrBObj,
            unionUvr,
            configurations,
            configurationsA,
            configurationsB,
            changesFirstA,
            changesFirstB
        ),
        [
            changesFirstA,
            changesFirstB,
            configurations,
            configurationsA,
            configurationsB,
            decodedQuery,
            hasLoadedAnyModel,
            unionUvr,
            uvrAObj,
            uvrBObj
        ]
    )

    const [storedLinked, setStoredLinked] = useState<boolean>(() => readStoredLinkPreference())
    const [lastEditedSide, setLastEditedSide] = useState<CompareSide>('a')
    const [localOverride, setLocalOverride] = useState<{
        pairKey: string
        searchSnapshot: string
        state: InternalDualState
    } | null>(null)
    const [notice, setNotice] = useState<SyncNotice | null>(null)
    const [resetNotice, setResetNotice] = useState<string | null>(null)

    const isLocalOverrideActive = Boolean(
        localOverride
        && localOverride.pairKey === effectivePairKey
        && localOverride.searchSnapshot === effectiveSearch
    )

    const activeState: InternalDualState = isLocalOverrideActive && localOverride
        ? localOverride.state
        : queryResolution.state

    const effectiveLinked = activeState.linkedOverride !== undefined
        ? activeState.linkedOverride
        : storedLinked

    const onSearchChangeRef = useRef(options.onSearchChange)
    onSearchChangeRef.current = options.onSearchChange

    const onOptionsResetRef = useRef(options.onOptionsReset)
    onOptionsResetRef.current = options.onOptionsReset

    const updateSearch = useCallback((nextSearch: string) => {
        if (onSearchChangeRef.current) {
            onSearchChangeRef.current(nextSearch)
            return
        }
        if (history?.replace) {
            history.replace({
                pathname: displayLocation.pathname,
                search: nextSearch,
                hash: displayLocation.hash
            })
        }
    }, [displayLocation.hash, displayLocation.pathname, history])

    const updateSearchRef = useRef(updateSearch)
    updateSearchRef.current = updateSearch

    const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
    const clearNoticeTimer = useCallback(() => {
        if (noticeTimerRef.current !== null) {
            clearTimeout(noticeTimerRef.current)
            noticeTimerRef.current = null
        }
    }, [])

    const showNotice = useCallback((nextNotice: SyncNotice | null) => {
        clearNoticeTimer()
        setNotice(nextNotice)
        if (nextNotice) {
            noticeTimerRef.current = setTimeout(() => {
                noticeTimerRef.current = null
                setNotice(null)
            }, SYNC_NOTICE_TIMEOUT_MS)
        }
    }, [clearNoticeTimer])

    useEffect(() => () => {
        clearNoticeTimer()
    }, [clearNoticeTimer])

    const prevEffectPairKeyRef = useRef(effectivePairKey)
    const lastResetSignatureRef = useRef<string | null>(null)
    const lastSteppedFeatureIdRef = useRef<{ a: string | null; b: string | null }>({
        a: null,
        b: null
    })

    useEffect(() => {
        const pairChanged = prevEffectPairKeyRef.current !== effectivePairKey
        if (pairChanged) {
            prevEffectPairKeyRef.current = effectivePairKey
            lastSteppedFeatureIdRef.current = { a: null, b: null }
            setLastEditedSide('a')
            clearNoticeTimer()
            setNotice(null)
            setLocalOverride(prev => (prev && prev.pairKey === effectivePairKey ? prev : null))
            if (!isLocalOverrideActive && !queryResolution.stale) {
                setResetNotice(null)
            }
        }

        if (isLocalOverrideActive) {
            return
        }

        if (!queryResolution.stale) {
            lastResetSignatureRef.current = null
            return
        }

        const resetSignature = `${effectivePairKey}::${effectiveSearch}`
        if (lastResetSignatureRef.current === resetSignature) {
            return
        }
        lastResetSignatureRef.current = resetSignature

        const cleanedSearch = encodeCompareSelectionQuery(
            buildEncodeQueryInput(
                queryResolution.state,
                effectiveLinked,
                changesFirstB,
                uvrAObj,
                uvrBObj
            ),
            effectiveSearch
        )
        setResetNotice(COMPARE_OPTIONS_RESET_NOTICE)
        onOptionsResetRef.current?.(COMPARE_OPTIONS_RESET_NOTICE)
        if (cleanedSearch !== effectiveSearch) {
            updateSearchRef.current(cleanedSearch)
        }
    }, [
        changesFirstB,
        clearNoticeTimer,
        effectiveLinked,
        effectivePairKey,
        effectiveSearch,
        isLocalOverrideActive,
        queryResolution.stale,
        queryResolution.state,
        uvrAObj,
        uvrBObj
    ])

    const featureIdsA = useMemo(() => {
        if (activeState.mode === 'all' || activeState.mode === 'collage') {
            return []
        }
        if (activeState.mode === 'changes-first') {
            return changesFirstA
        }
        if (activeState.mode === 'variant') {
            if (activeState.featureIdsA.length > 0) {
                return activeState.featureIdsA
            }
            if (activeState.variantIdA) {
                const cfg = findConfigurationById(configurationsA, activeState.variantIdA)
                if (cfg) {
                    return normalizeCanonicalFeatureIds(cfg.requiredFeatures)
                }
            }
            return []
        }
        return normalizeCanonicalFeatureIds(activeState.featureIdsA)
    }, [activeState.featureIdsA, activeState.mode, activeState.variantIdA, changesFirstA, configurationsA])

    const featureIdsB = useMemo(() => {
        if (activeState.mode === 'all' || activeState.mode === 'collage') {
            return []
        }
        if (activeState.mode === 'changes-first') {
            if (activeState.variantIdB) {
                const cfg = findConfigurationById(configurationsB, activeState.variantIdB)
                if (cfg) {
                    return normalizeCanonicalFeatureIds(cfg.requiredFeatures)
                }
            }
            if (activeState.featureIdsB.length > 0) {
                return normalizeCanonicalFeatureIds(activeState.featureIdsB)
            }
            return changesFirstB
        }
        if (activeState.mode === 'variant') {
            if (activeState.featureIdsB.length > 0) {
                return activeState.featureIdsB
            }
            if (activeState.variantIdB) {
                const cfg = findConfigurationById(configurationsB, activeState.variantIdB)
                if (cfg) {
                    return normalizeCanonicalFeatureIds(cfg.requiredFeatures)
                }
            }
            return []
        }
        return normalizeCanonicalFeatureIds(activeState.featureIdsB)
    }, [activeState.featureIdsB, activeState.mode, activeState.variantIdB, changesFirstB, configurationsB])

    const matchingVariantIdA = useMemo(() => {
        if (activeState.mode === 'all' || activeState.mode === 'collage') {
            return null
        }
        return resolveMatchingVariantId(uvrAObj, featureIdsA, activeState.variantIdA)
    }, [activeState.mode, activeState.variantIdA, featureIdsA, uvrAObj])

    const matchingVariantIdB = useMemo(() => {
        if (activeState.mode === 'all' || activeState.mode === 'collage') {
            return null
        }
        return resolveMatchingVariantId(uvrBObj, featureIdsB, activeState.variantIdB)
    }, [activeState.mode, activeState.variantIdB, featureIdsB, uvrBObj])

    const immediateVariantSelectionA = useMemo(
        () => toVariantSelection(activeState.mode, featureIdsA),
        [activeState.mode, featureIdsA]
    )
    const immediateVariantSelectionB = useMemo(
        () => toVariantSelection(activeState.mode, featureIdsB),
        [activeState.mode, featureIdsB]
    )

    const [debouncedState, setDebouncedState] = useState<{
        pairKey: string
        hasModel: boolean
        selectionA: VariantSelection
        selectionB: VariantSelection
    }>(() => ({
        pairKey: effectivePairKey,
        hasModel: hasLoadedAnyModel,
        selectionA: immediateVariantSelectionA,
        selectionB: immediateVariantSelectionB
    }))

    const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

    const shouldBypassDebounce =
        debounceMs <= 0
        || debouncedState.pairKey !== effectivePairKey
        || (!debouncedState.hasModel && hasLoadedAnyModel)

    const variantSelectionA = (
        shouldBypassDebounce
        || variantSelectionEquals(debouncedState.selectionA, immediateVariantSelectionA)
    )
        ? immediateVariantSelectionA
        : debouncedState.selectionA

    const variantSelectionB = (
        shouldBypassDebounce
        || variantSelectionEquals(debouncedState.selectionB, immediateVariantSelectionB)
    )
        ? immediateVariantSelectionB
        : debouncedState.selectionB

    useEffect(() => {
        if (debounceTimerRef.current !== null) {
            clearTimeout(debounceTimerRef.current)
            debounceTimerRef.current = null
        }

        const immediateUpdate =
            debounceMs <= 0
            || debouncedState.pairKey !== effectivePairKey
            || (!debouncedState.hasModel && hasLoadedAnyModel)

        if (immediateUpdate) {
            if (
                debouncedState.pairKey !== effectivePairKey
                || debouncedState.hasModel !== hasLoadedAnyModel
                || !variantSelectionEquals(debouncedState.selectionA, immediateVariantSelectionA)
                || !variantSelectionEquals(debouncedState.selectionB, immediateVariantSelectionB)
            ) {
                setDebouncedState({
                    pairKey: effectivePairKey,
                    hasModel: hasLoadedAnyModel,
                    selectionA: immediateVariantSelectionA,
                    selectionB: immediateVariantSelectionB
                })
            }
            return undefined
        }

        const unchanged =
            variantSelectionEquals(debouncedState.selectionA, immediateVariantSelectionA)
            && variantSelectionEquals(debouncedState.selectionB, immediateVariantSelectionB)

        if (unchanged) {
            return undefined
        }

        const targetPairKey = effectivePairKey
        const targetHasModel = hasLoadedAnyModel
        const targetSelectionA = immediateVariantSelectionA
        const targetSelectionB = immediateVariantSelectionB
        debounceTimerRef.current = setTimeout(() => {
            debounceTimerRef.current = null
            setDebouncedState({
                pairKey: targetPairKey,
                hasModel: targetHasModel,
                selectionA: targetSelectionA,
                selectionB: targetSelectionB
            })
        }, debounceMs)

        return () => {
            if (debounceTimerRef.current !== null) {
                clearTimeout(debounceTimerRef.current)
                debounceTimerRef.current = null
            }
        }
    }, [
        debounceMs,
        debouncedState,
        effectivePairKey,
        hasLoadedAnyModel,
        immediateVariantSelectionA,
        immediateVariantSelectionB
    ])

    const combinedSelected = useMemo(
        () => normalizeCanonicalFeatureIds([...featureIdsA, ...featureIdsB]),
        [featureIdsA, featureIdsB]
    )

    const allUnreachableChanges = useMemo(() => {
        if (activeState.mode === 'all' || activeState.mode === 'collage') {
            return []
        }
        return listUnreachableChanges(uvrAObj, uvrBObj, changeMap, combinedSelected)
    }, [activeState.mode, changeMap, combinedSelected, uvrAObj, uvrBObj])

    const unreachableChangesA = useMemo(
        () => (uvrAObj?.isUvrModel
            ? allUnreachableChanges.filter(item => hasFeature(uvrAObj, item.featureId))
            : []),
        [allUnreachableChanges, uvrAObj]
    )

    const unreachableChangesB = useMemo(
        () => (uvrBObj?.isUvrModel
            ? allUnreachableChanges.filter(item => hasFeature(uvrBObj, item.featureId))
            : []),
        [allUnreachableChanges, uvrBObj]
    )

    const gaps = useMemo(() => {
        if (activeState.mode === 'all' || activeState.mode === 'collage') {
            return []
        }
        return computeSyncGaps({ uvrA: uvrAObj, uvrB: uvrBObj }, featureIdsA, featureIdsB)
    }, [activeState.mode, featureIdsA, featureIdsB, uvrAObj, uvrBObj])

    const applyNextState = useCallback((
        nextState: InternalDualState,
        nextLinked: boolean = effectiveLinked
    ) => {
        const queryInput = buildEncodeQueryInput(
            nextState,
            nextLinked,
            changesFirstB,
            uvrAObj,
            uvrBObj
        )
        const nextSearch = encodeCompareSelectionQuery(queryInput, effectiveSearch)
        setResetNotice(null)
        setLocalOverride({
            pairKey: effectivePairKey,
            searchSnapshot: effectiveSearch,
            state: nextState
        })
        if (nextSearch !== effectiveSearch) {
            updateSearch(nextSearch)
        }
    }, [changesFirstB, effectiveLinked, effectivePairKey, effectiveSearch, updateSearch, uvrAObj, uvrBObj])

    const setMode = useCallback((nextMode: 'changes-first' | 'all' | 'collage') => {
        if (nextMode === 'all') {
            showNotice(null)
            applyNextState({
                mode: 'all',
                featureIdsA: [],
                featureIdsB: [],
                linkedOverride: effectiveLinked
            })
            return
        }
        if (nextMode === 'collage') {
            showNotice(null)
            applyNextState({
                mode: 'collage',
                featureIdsA: [],
                featureIdsB: [],
                linkedOverride: effectiveLinked
            })
            return
        }
        lastSteppedFeatureIdRef.current = { a: null, b: null }
        showNotice(null)
        applyNextState({
            mode: 'changes-first',
            featureIdsA: changesFirstA,
            featureIdsB: changesFirstB,
            linkedOverride: effectiveLinked
        })
    }, [applyNextState, changesFirstA, changesFirstB, effectiveLinked, showNotice])

    const selectVariant = useCallback((side: CompareSide, variantId: string) => {
        const sideConfigs = side === 'a' ? configurationsA : configurationsB
        const cfg = findConfigurationById(sideConfigs, variantId)
        if (!cfg) {
            return
        }
        const seedA = (activeState.mode === 'all' || activeState.mode === 'collage') ? changesFirstA : featureIdsA
        const seedB = (activeState.mode === 'all' || activeState.mode === 'collage') ? changesFirstB : featureIdsB
        const res = syncSelectNamedVariant(
            { uvrA: uvrAObj, uvrB: uvrBObj },
            { a: seedA, b: seedB },
            side,
            variantId,
            effectiveLinked
        )
        setLastEditedSide(side)
        showNotice(res.notice)
        const nextVariantIdA = resolveMatchingVariantId(
            uvrAObj,
            res.selA,
            side === 'a' ? (canonicalizeUvrId(cfg.id) || cfg.id) : activeState.variantIdA
        ) ?? undefined
        const nextVariantIdB = resolveMatchingVariantId(
            uvrBObj,
            res.selB,
            side === 'b' ? (canonicalizeUvrId(cfg.id) || cfg.id) : activeState.variantIdB
        ) ?? undefined
        applyNextState({
            mode: 'variant',
            ...(nextVariantIdA ? { variantIdA: nextVariantIdA } : {}),
            ...(nextVariantIdB ? { variantIdB: nextVariantIdB } : {}),
            featureIdsA: res.selA,
            featureIdsB: res.selB,
            linkedOverride: effectiveLinked
        })
    }, [
        activeState.mode,
        activeState.variantIdA,
        activeState.variantIdB,
        applyNextState,
        changesFirstA,
        changesFirstB,
        configurationsA,
        configurationsB,
        effectiveLinked,
        featureIdsA,
        featureIdsB,
        showNotice,
        uvrAObj,
        uvrBObj
    ])

    const toggleFeature = useCallback((side: CompareSide, featureId: string) => {
        const canonId = canonicalizeUvrId(featureId) || featureId
        const uvrSide = side === 'a' ? uvrAObj : uvrBObj
        if (!canonId || canonId === BASIC_PARTS_OPTION_ID || !hasFeature(uvrSide, canonId)) {
            return
        }
        const seedA = (activeState.mode === 'all' || activeState.mode === 'collage') ? changesFirstA : featureIdsA
        const seedB = (activeState.mode === 'all' || activeState.mode === 'collage') ? changesFirstB : featureIdsB
        const res = syncToggleFeature(
            { uvrA: uvrAObj, uvrB: uvrBObj },
            { a: seedA, b: seedB },
            side,
            canonId,
            effectiveLinked
        )
        setLastEditedSide(side)
        showNotice(res.notice)
        applyNextState({
            mode: 'options',
            featureIdsA: res.selA,
            featureIdsB: res.selB,
            linkedOverride: effectiveLinked
        })
    }, [
        activeState.mode,
        applyNextState,
        changesFirstA,
        changesFirstB,
        effectiveLinked,
        featureIdsA,
        featureIdsB,
        showNotice,
        uvrAObj,
        uvrBObj
    ])

    const activateFeatures = useCallback((side: CompareSide, featureIds: readonly string[]) => {
        const uvrSide = side === 'a' ? uvrAObj : uvrBObj
        const cleanIds = normalizeCanonicalFeatureIds(featureIds).filter(
            id => id !== BASIC_PARTS_OPTION_ID && hasFeature(uvrSide, id)
        )
        if (cleanIds.length === 0) {
            return
        }
        const seedA = (activeState.mode === 'all' || activeState.mode === 'collage') ? changesFirstA : featureIdsA
        const seedB = (activeState.mode === 'all' || activeState.mode === 'collage') ? changesFirstB : featureIdsB
        const res = syncActivateFeatures(
            { uvrA: uvrAObj, uvrB: uvrBObj },
            { a: seedA, b: seedB },
            side,
            cleanIds,
            effectiveLinked
        )
        setLastEditedSide(side)
        showNotice(res.notice)
        applyNextState({
            mode: 'options',
            featureIdsA: res.selA,
            featureIdsB: res.selB,
            linkedOverride: effectiveLinked
        })
    }, [
        activeState.mode,
        applyNextState,
        changesFirstA,
        changesFirstB,
        effectiveLinked,
        featureIdsA,
        featureIdsB,
        showNotice,
        uvrAObj,
        uvrBObj
    ])

    const setLinked = useCallback((nextLinked: boolean) => {
        writeStoredLinkPreference(nextLinked)
        setStoredLinked(nextLinked)

        if (!nextLinked) {
            showNotice(null)
            const nextFeatureIdsA = (activeState.mode === 'all' || activeState.mode === 'collage') ? [] : featureIdsA
            const nextFeatureIdsB = (activeState.mode === 'all' || activeState.mode === 'collage') ? [] : featureIdsB
            applyNextState({
                mode: activeState.mode,
                ...(activeState.variantIdA ? { variantIdA: activeState.variantIdA } : {}),
                ...(activeState.variantIdB ? { variantIdB: activeState.variantIdB } : {}),
                featureIdsA: nextFeatureIdsA,
                featureIdsB: nextFeatureIdsB,
                linkedOverride: false
            }, false)
            return
        }

        if (activeState.mode === 'all' || activeState.mode === 'collage') {
            showNotice(null)
            applyNextState({
                mode: activeState.mode,
                featureIdsA: [],
                featureIdsB: [],
                linkedOverride: true
            }, true)
            return
        }

        const srcSide = lastEditedSide
        const dstSide = otherSide(srcSide)
        const uvrSrc = srcSide === 'a' ? uvrAObj : uvrBObj
        const uvrDst = srcSide === 'a' ? uvrBObj : uvrAObj
        const srcFeatures = srcSide === 'a' ? featureIdsA : featureIdsB
        const dstFeatures = srcSide === 'a' ? featureIdsB : featureIdsA
        const projected = projectSelection(uvrSrc, uvrDst, srcFeatures, dstFeatures)
        const nextSelA = srcSide === 'a' ? srcFeatures : projected.sel
        const nextSelB = srcSide === 'a' ? projected.sel : srcFeatures

        if (projected.blocked.length > 0) {
            showNotice({
                side: dstSide,
                kind: 'rule-blocked',
                featureLabel: getFeatureLabel(uvrSrc ?? uvrDst, projected.blocked[0])
            })
        } else {
            showNotice(null)
        }

        const nextVariantIdA = resolveMatchingVariantId(uvrAObj, nextSelA, activeState.variantIdA) ?? undefined
        const nextVariantIdB = resolveMatchingVariantId(uvrBObj, nextSelB, activeState.variantIdB) ?? undefined
        const nextMode: CompareSelectionMode = activeState.mode === 'changes-first'
            && sameFeatureSet(nextSelA, changesFirstA)
            && sameFeatureSet(nextSelB, changesFirstB)
            ? 'changes-first'
            : activeState.mode === 'variant' && (nextVariantIdA || nextVariantIdB)
                ? 'variant'
                : 'options'

        applyNextState({
            mode: nextMode,
            ...(nextMode === 'variant' && nextVariantIdA ? { variantIdA: nextVariantIdA } : {}),
            ...(nextMode === 'variant' && nextVariantIdB ? { variantIdB: nextVariantIdB } : {}),
            featureIdsA: nextSelA,
            featureIdsB: nextSelB,
            linkedOverride: true
        }, true)
    }, [
        activeState.mode,
        activeState.variantIdA,
        activeState.variantIdB,
        applyNextState,
        changesFirstA,
        changesFirstB,
        featureIdsA,
        featureIdsB,
        lastEditedSide,
        showNotice,
        uvrAObj,
        uvrBObj
    ])

    const nextUnreachableChange = useCallback((side: CompareSide): UnreachableChange | null => {
        const sideChanges = side === 'a' ? unreachableChangesA : unreachableChangesB
        if (sideChanges.length === 0) {
            return null
        }
        const orderIndexById = new Map<string, number>()
        optionTree.allOptionIds.forEach((id, idx) => {
            orderIndexById.set(id, idx)
        })
        const prevId = lastSteppedFeatureIdRef.current[side]
        const prevOrder = prevId !== null ? (orderIndexById.get(prevId) ?? -1) : -1

        let target: UnreachableChange | undefined
        if (prevOrder >= 0) {
            target = sideChanges.find(item => (orderIndexById.get(item.featureId) ?? -1) > prevOrder)
        }
        if (!target) {
            target = sideChanges[0]
        }
        if (!target) {
            return null
        }
        lastSteppedFeatureIdRef.current = {
            ...lastSteppedFeatureIdRef.current,
            [side]: target.featureId
        }
        activateFeatures(side, [target.featureId])
        return target
    }, [activateFeatures, optionTree.allOptionIds, unreachableChangesA, unreachableChangesB])

    const dismissNotice = useCallback(() => {
        showNotice(null)
    }, [showNotice])

    const dismissResetNotice = useCallback(() => {
        setResetNotice(null)
    }, [])

    const a = useMemo<DualSideSelection>(() => ({
        featureIds: featureIdsA,
        matchingVariantId: matchingVariantIdA,
        variantSelection: variantSelectionA,
        unreachableChanges: unreachableChangesA
    }), [featureIdsA, matchingVariantIdA, unreachableChangesA, variantSelectionA])

    const b = useMemo<DualSideSelection>(() => ({
        featureIds: featureIdsB,
        matchingVariantId: matchingVariantIdB,
        variantSelection: variantSelectionB,
        unreachableChanges: unreachableChangesB
    }), [featureIdsB, matchingVariantIdB, unreachableChangesB, variantSelectionB])

    return {
        pairKey: effectivePairKey,
        mode: activeState.mode,
        linked: effectiveLinked,
        lastEditedSide,
        hasOptionsA,
        hasOptionsB,
        uvrA: uvrAObj,
        uvrB: uvrBObj,
        optionTree,
        changeMap,
        configurationsA,
        configurationsB,
        a,
        b,
        gaps,
        notice,
        relocatedFeatureIds,
        resetNotice,
        setLinked,
        setMode,
        selectVariant,
        toggleFeature,
        activateFeatures,
        nextUnreachableChange,
        dismissNotice,
        dismissResetNotice
    }
}
