import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useHistory } from 'react-router'

import {
    canonicalizeUvrId,
    UvrConfiguration,
    UvrConstraintViolation,
    UvrModel
} from 'productboard-ldraw'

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
    BASIC_PARTS_OPTION_ID,
    buildCompareOptionTree,
    buildUnionUvrModel,
    CompareOptionTree,
    CompareUvrInput,
    computeOptionChangeMap,
    listUnreachableChanges,
    normalizeCanonicalFeatureIds,
    OptionChangeMap,
    pickChangesFirstSelection,
    toCompareUvrModel,
    UnreachableChange,
    validateCompareSelection,
    VariantSelection
} from '../functions/compareVariants'
import {
    activateUvrFeatureSelection,
    sameFeatureSet,
    toggleUvrFeatureSelection
} from '../functions/uvrStudioHelpers'

export {
    CompareQuerySelection,
    CompareSelectionMode,
    decodeCompareSelectionQuery,
    encodeCompareSelectionQuery,
    EncodeCompareQueryInput,
    toVariantSelection
}

export const COMPARE_OPTIONS_RESET_NOTICE = "Some options don't exist in this model and were reset."

export interface UseCompareSelectionOptions {
    pairKey?: string
    uvrA: CompareUvrInput
    uvrB?: CompareUvrInput
    search?: string
    onSearchChange?: (nextSearch: string) => void
    debounceMs?: number
    onOptionsReset?: (notice: string) => void
}

export interface UseCompareSelectionResult {
    pairKey: string
    mode: CompareSelectionMode
    optionTree: CompareOptionTree
    changeMap: OptionChangeMap
    unionUvr: UvrModel
    configurations: UvrConfiguration[]
    changesFirstFeatureIds: string[]
    selectedFeatureIds: string[]
    matchingVariantId: string | null
    variantSelection: VariantSelection
    immediateVariantSelection: VariantSelection
    unreachableChanges: UnreachableChange[]
    violations: UvrConstraintViolation[]
    resetNotice: string | null
    hasOptionsA: boolean
    hasOptionsB: boolean
    setMode: (mode: CompareSelectionMode) => void
    selectVariant: (variantId: string) => void
    setSelectedFeatures: (featureIds: readonly string[]) => void
    toggleOption: (featureId: string) => void
    revealOption: (featureId: string) => void
    nextUnreachableChange: () => UnreachableChange | null
    resetToChangesFirst: () => void
    dismissResetNotice: () => void
}

interface InternalSelectionState {
    mode: CompareSelectionMode
    variantId?: string
    featureIds: string[]
}

export function variantSelectionEquals(a: VariantSelection, b: VariantSelection): boolean {
    if (a.mode !== b.mode) {
        return false
    }
    if (a.mode !== 'features') {
        return true
    }
    const idsA = normalizeCanonicalFeatureIds(a.featureIds)
    const idsB = normalizeCanonicalFeatureIds(b.featureIds)
    if (idsA.length !== idsB.length) {
        return false
    }
    return idsA.every((id, index) => id === idsB[index])
}

export function findConfigurationById(
    configurations: readonly UvrConfiguration[],
    rawId: string
): UvrConfiguration | undefined {
    const canon = canonicalizeUvrId(rawId) || rawId
    return configurations.find(cfg => (canonicalizeUvrId(cfg.id) || cfg.id) === canon)
}

export interface CompareDerivedData {
    uvrAObj: UvrModel | null
    uvrBObj: UvrModel | null
    hasOptionsA: boolean
    hasOptionsB: boolean
    hasLoadedAnyModel: boolean
    optionTree: CompareOptionTree
    changeMap: OptionChangeMap
    unionUvr: UvrModel
    changesFirstFeatureIds: string[]
    configurations: UvrConfiguration[]
}

export function useCompareDerivedData(
    uvrA: CompareUvrInput,
    uvrB?: CompareUvrInput
): CompareDerivedData {
    const uvrAObj = useMemo(() => toCompareUvrModel(uvrA), [uvrA])
    const uvrBObj = useMemo(() => toCompareUvrModel(uvrB), [uvrB])
    const hasOptionsA = Boolean(uvrAObj?.isUvrModel)
    const hasOptionsB = Boolean(uvrBObj?.isUvrModel)
    const hasLoadedAnyModel = Boolean(uvrAObj || uvrBObj)

    const { optionTree, changeMap, unionUvr, changesFirstFeatureIds, configurations } = useMemo(() => {
        const tree = buildCompareOptionTree(uvrAObj, uvrBObj)
        const map = computeOptionChangeMap(uvrAObj, uvrBObj)
        const union = buildUnionUvrModel(uvrAObj, uvrBObj)
        const changesFirst = pickChangesFirstSelection(uvrAObj, uvrBObj, map)
        return {
            optionTree: tree,
            changeMap: map,
            unionUvr: union,
            changesFirstFeatureIds: changesFirst,
            configurations: union.configurations
        }
    }, [uvrAObj, uvrBObj])

    return {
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
    }
}

function buildStateFromDecodedQuery(
    decoded: CompareQuerySelection | null,
    hasLoadedAnyModel: boolean,
    unionUvr: UvrModel,
    configurations: readonly UvrConfiguration[]
): { state: InternalSelectionState; stale: boolean } {
    if (!decoded || decoded.mode === 'changes-first') {
        return {
            state: { mode: 'changes-first', featureIds: [] },
            stale: false
        }
    }

    if (decoded.mode === 'all') {
        return {
            state: { mode: 'all', featureIds: [] },
            stale: false
        }
    }

    if (decoded.mode === 'collage') {
        return {
            state: { mode: 'collage', featureIds: [] },
            stale: false
        }
    }

    if (decoded.mode === 'variant') {
        if (!hasLoadedAnyModel) {
            return {
                state: { mode: 'variant', variantId: decoded.variantId, featureIds: [] },
                stale: false
            }
        }
        const cfg = findConfigurationById(configurations, decoded.variantId)
        if (!cfg) {
            return {
                state: { mode: 'changes-first', featureIds: [] },
                stale: true
            }
        }
        return {
            state: {
                mode: 'variant',
                variantId: canonicalizeUvrId(cfg.id) || cfg.id,
                featureIds: normalizeCanonicalFeatureIds(cfg.requiredFeatures)
            },
            stale: false
        }
    }

    if (!hasLoadedAnyModel) {
        return {
            state: { mode: 'options', featureIds: decoded.featureIds },
            stale: false
        }
    }

    const hasUnknown = decoded.featureIds.some(fid => !unionUvr.features[fid])
    if (hasUnknown) {
        return {
            state: { mode: 'changes-first', featureIds: [] },
            stale: true
        }
    }

    return {
        state: { mode: 'options', featureIds: decoded.featureIds },
        stale: false
    }
}

export function useCompareSelection(options: UseCompareSelectionOptions): UseCompareSelectionResult {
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

    const decodedQuery = useMemo(
        () => decodeCompareSelectionQuery(effectiveSearch),
        [effectiveSearch]
    )

    const queryResolution = useMemo(
        () => buildStateFromDecodedQuery(decodedQuery, hasLoadedAnyModel, unionUvr, configurations),
        [configurations, decodedQuery, hasLoadedAnyModel, unionUvr]
    )

    const [localOverride, setLocalOverride] = useState<{
        pairKey: string
        searchSnapshot: string
        state: InternalSelectionState
    } | null>(null)
    const [resetNotice, setResetNotice] = useState<string | null>(null)

    const isLocalOverrideActive = Boolean(
        localOverride
        && localOverride.pairKey === effectivePairKey
        && localOverride.searchSnapshot === effectiveSearch
    )

    const activeState: InternalSelectionState = isLocalOverrideActive && localOverride
        ? localOverride.state
        : queryResolution.state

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

    const prevEffectPairKeyRef = useRef(effectivePairKey)
    const lastResetSignatureRef = useRef<string | null>(null)
    const lastSteppedFeatureIdRef = useRef<string | null>(null)

    useEffect(() => {
        const pairChanged = prevEffectPairKeyRef.current !== effectivePairKey
        if (pairChanged) {
            prevEffectPairKeyRef.current = effectivePairKey
            lastSteppedFeatureIdRef.current = null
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

        const cleanedSearch = encodeCompareSelectionQuery({ mode: 'changes-first' }, effectiveSearch)
        setResetNotice(COMPARE_OPTIONS_RESET_NOTICE)
        onOptionsResetRef.current?.(COMPARE_OPTIONS_RESET_NOTICE)
        if (cleanedSearch !== effectiveSearch) {
            updateSearchRef.current(cleanedSearch)
        }
    }, [effectivePairKey, effectiveSearch, isLocalOverrideActive, queryResolution.stale])

    const selectedFeatureIds = useMemo(() => {
        if (activeState.mode === 'all' || activeState.mode === 'collage') {
            return []
        }
        if (activeState.mode === 'changes-first') {
            return changesFirstFeatureIds
        }
        if (activeState.mode === 'variant') {
            if (activeState.featureIds.length > 0) {
                return activeState.featureIds
            }
            if (activeState.variantId) {
                const cfg = findConfigurationById(configurations, activeState.variantId)
                if (cfg) {
                    return normalizeCanonicalFeatureIds(cfg.requiredFeatures)
                }
            }
            return []
        }
        return normalizeCanonicalFeatureIds(activeState.featureIds)
    }, [activeState, changesFirstFeatureIds, configurations])

    const matchingVariantId = useMemo(() => {
        if (activeState.mode === 'all' || activeState.mode === 'collage') {
            return null
        }
        if (activeState.mode === 'variant' && activeState.variantId) {
            const cfg = findConfigurationById(configurations, activeState.variantId)
            if (cfg && sameFeatureSet(cfg.requiredFeatures, selectedFeatureIds)) {
                return canonicalizeUvrId(cfg.id) || cfg.id
            }
        }
        const match = configurations.find(cfg => sameFeatureSet(cfg.requiredFeatures, selectedFeatureIds))
        return match ? (canonicalizeUvrId(match.id) || match.id) : null
    }, [activeState.mode, activeState.variantId, configurations, selectedFeatureIds])

    const immediateVariantSelection = useMemo(
        () => toVariantSelection(activeState.mode, selectedFeatureIds),
        [activeState.mode, selectedFeatureIds]
    )

    const [debouncedState, setDebouncedState] = useState<{
        pairKey: string
        hasModel: boolean
        selection: VariantSelection
    }>(() => ({
        pairKey: effectivePairKey,
        hasModel: hasLoadedAnyModel,
        selection: immediateVariantSelection
    }))

    const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

    const shouldBypassDebounce =
        debounceMs <= 0
        || debouncedState.pairKey !== effectivePairKey
        || (!debouncedState.hasModel && hasLoadedAnyModel)

    const variantSelection = (
        shouldBypassDebounce
        || variantSelectionEquals(debouncedState.selection, immediateVariantSelection)
    )
        ? immediateVariantSelection
        : debouncedState.selection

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
                || !variantSelectionEquals(debouncedState.selection, immediateVariantSelection)
            ) {
                setDebouncedState({
                    pairKey: effectivePairKey,
                    hasModel: hasLoadedAnyModel,
                    selection: immediateVariantSelection
                })
            }
            return undefined
        }

        if (variantSelectionEquals(debouncedState.selection, immediateVariantSelection)) {
            return undefined
        }

        const targetPairKey = effectivePairKey
        const targetHasModel = hasLoadedAnyModel
        const targetSelection = immediateVariantSelection
        debounceTimerRef.current = setTimeout(() => {
            debounceTimerRef.current = null
            setDebouncedState({
                pairKey: targetPairKey,
                hasModel: targetHasModel,
                selection: targetSelection
            })
        }, debounceMs)

        return () => {
            if (debounceTimerRef.current !== null) {
                clearTimeout(debounceTimerRef.current)
                debounceTimerRef.current = null
            }
        }
    }, [debounceMs, debouncedState, effectivePairKey, hasLoadedAnyModel, immediateVariantSelection])

    const unreachableChanges = useMemo(() => {
        if (activeState.mode === 'all' || activeState.mode === 'collage') {
            return []
        }
        return listUnreachableChanges(uvrAObj, uvrBObj, changeMap, selectedFeatureIds)
    }, [activeState.mode, changeMap, selectedFeatureIds, uvrAObj, uvrBObj])

    const violations = useMemo(() => {
        if (activeState.mode === 'all' || activeState.mode === 'collage') {
            return []
        }
        return validateCompareSelection(uvrAObj, uvrBObj, selectedFeatureIds).violations
    }, [activeState.mode, selectedFeatureIds, uvrAObj, uvrBObj])

    const applyNextState = useCallback((
        nextState: InternalSelectionState,
        queryInput: EncodeCompareQueryInput
    ) => {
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
    }, [effectivePairKey, effectiveSearch, updateSearch])

    const resetToChangesFirst = useCallback(() => {
        lastSteppedFeatureIdRef.current = null
        applyNextState(
            { mode: 'changes-first', featureIds: [] },
            { mode: 'changes-first' }
        )
    }, [applyNextState])

    const selectVariant = useCallback((variantId: string) => {
        const cfg = findConfigurationById(configurations, variantId)
        if (!cfg) {
            return
        }
        const canonicalId = canonicalizeUvrId(cfg.id) || cfg.id
        const features = normalizeCanonicalFeatureIds(cfg.requiredFeatures)
        applyNextState(
            { mode: 'variant', variantId: canonicalId, featureIds: features },
            { mode: 'variant', variantId: canonicalId }
        )
    }, [applyNextState, configurations])

    const setSelectedFeatures = useCallback((featureIds: readonly string[]) => {
        const normalized = normalizeCanonicalFeatureIds(featureIds)
        const filtered = unionUvr.isUvrModel
            ? normalized.filter(fid => Boolean(unionUvr.features[fid]))
            : normalized
        applyNextState(
            { mode: 'options', featureIds: filtered },
            { mode: 'options', featureIds: filtered }
        )
    }, [applyNextState, unionUvr])

    const setMode = useCallback((nextMode: CompareSelectionMode) => {
        if (nextMode === 'all') {
            applyNextState({ mode: 'all', featureIds: [] }, { mode: 'all' })
            return
        }
        if (nextMode === 'collage') {
            applyNextState({ mode: 'collage', featureIds: [] }, { mode: 'collage' })
            return
        }
        if (nextMode === 'changes-first') {
            resetToChangesFirst()
            return
        }
        if (nextMode === 'variant') {
            const targetId = matchingVariantId ?? configurations[0]?.id
            if (targetId) {
                selectVariant(targetId)
            } else {
                resetToChangesFirst()
            }
            return
        }
        const seedFeatures = (activeState.mode === 'all' || activeState.mode === 'collage')
            ? changesFirstFeatureIds
            : selectedFeatureIds
        setSelectedFeatures(seedFeatures)
    }, [
        activeState.mode,
        applyNextState,
        changesFirstFeatureIds,
        configurations,
        matchingVariantId,
        resetToChangesFirst,
        selectVariant,
        selectedFeatureIds,
        setSelectedFeatures
    ])

    const toggleOption = useCallback((featureId: string) => {
        const canonId = canonicalizeUvrId(featureId) || featureId
        if (!canonId || canonId === BASIC_PARTS_OPTION_ID || !unionUvr.features[canonId]) {
            return
        }
        const baseSelection = (activeState.mode === 'all' || activeState.mode === 'collage')
            ? changesFirstFeatureIds
            : selectedFeatureIds
        const nextFeatures = normalizeCanonicalFeatureIds(
            toggleUvrFeatureSelection(unionUvr, baseSelection, canonId)
        )
        applyNextState(
            { mode: 'options', featureIds: nextFeatures },
            { mode: 'options', featureIds: nextFeatures }
        )
    }, [activeState.mode, applyNextState, changesFirstFeatureIds, selectedFeatureIds, unionUvr])

    const revealOption = useCallback((featureId: string) => {
        const canonId = canonicalizeUvrId(featureId) || featureId
        if (!canonId || canonId === BASIC_PARTS_OPTION_ID || !unionUvr.features[canonId]) {
            return
        }
        const baseSelection = (activeState.mode === 'all' || activeState.mode === 'collage')
            ? changesFirstFeatureIds
            : selectedFeatureIds
        const nextFeatures = normalizeCanonicalFeatureIds(
            activateUvrFeatureSelection(unionUvr, baseSelection, canonId)
        )
        applyNextState(
            { mode: 'options', featureIds: nextFeatures },
            { mode: 'options', featureIds: nextFeatures }
        )
    }, [activeState.mode, applyNextState, changesFirstFeatureIds, selectedFeatureIds, unionUvr])

    const nextUnreachableChange = useCallback((): UnreachableChange | null => {
        if (unreachableChanges.length === 0) {
            return null
        }
        const orderIndexById = new Map<string, number>()
        optionTree.allOptionIds.forEach((id, idx) => {
            orderIndexById.set(id, idx)
        })
        const prevId = lastSteppedFeatureIdRef.current
        const prevOrder = prevId !== null ? (orderIndexById.get(prevId) ?? -1) : -1

        let target: UnreachableChange | undefined
        if (prevOrder >= 0) {
            target = unreachableChanges.find(item => (orderIndexById.get(item.featureId) ?? -1) > prevOrder)
        }
        if (!target) {
            target = unreachableChanges[0]
        }
        if (!target) {
            return null
        }
        lastSteppedFeatureIdRef.current = target.featureId
        revealOption(target.featureId)
        return target
    }, [optionTree.allOptionIds, revealOption, unreachableChanges])

    const dismissResetNotice = useCallback(() => {
        setResetNotice(null)
    }, [])

    return {
        pairKey: effectivePairKey,
        mode: activeState.mode,
        optionTree,
        changeMap,
        unionUvr,
        configurations,
        changesFirstFeatureIds,
        selectedFeatureIds,
        matchingVariantId,
        variantSelection,
        immediateVariantSelection,
        unreachableChanges,
        violations,
        resetNotice,
        hasOptionsA,
        hasOptionsB,
        setMode,
        selectVariant,
        setSelectedFeatures,
        toggleOption,
        revealOption,
        nextUnreachableChange,
        resetToChangesFirst,
        dismissResetNotice
    }
}
