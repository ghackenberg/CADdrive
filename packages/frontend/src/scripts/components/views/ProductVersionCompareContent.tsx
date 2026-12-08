import * as React from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { Group, Mesh, Object3D } from 'three'

import { VersionRead } from 'productboard-common'
import { canonicalizeUvrId, UvrModel, validateUvrSelection } from 'productboard-ldraw'

import { ProductVersionCompareModal } from './ProductVersionCompareModal'
import {
    formatVersionTag,
    hsl,
    orderVersionsChronological
} from './ProductVersionContent'
import {
    CompareSelectionMode,
    CompareUrlSelectionResult,
    parseCompareVersionIds,
    resolveCompareUrlSelection,
    toVariantSelection
} from '../../functions/compareHelpers'
import {
    CompareSide,
    computeRelocatedFeatureIds,
    computeSyncGaps,
    formatSyncNotice,
    hasFeature,
    otherSide,
    projectSelection,
    SyncNotice,
    syncActivateFeatures,
    syncSelectNamedVariant,
    syncToggleFeature
} from '../../functions/compareSync'
import {
    buildCompareVisibleTreePaths,
    buildFeatureDiffById,
    buildNamePathIndex,
    buildTreeDiffByNamePath,
    CompareTreeNodeDiff,
    makeCompareRowDecorator,
    mapDerivedPathToTreePath,
    NamePathIndex
} from '../../functions/compareTreeDecorations'
import {
    BASIC_PARTS_OPTION_ID,
    CompareUvrInput,
    normalizeCanonicalFeatureIds,
    OptionChangeMap,
    toCompareUvrModel,
    UnreachableChange,
    VariantSelection
} from '../../functions/compareVariants'
import {
    buildCompareDiffRoleMaps,
    CompareDiffPartRole,
    CompareDisplayMode,
    computeModelTreeDiff,
    ModelTreeDiffNode,
    ModelTreeDiffResult
} from '../../functions/modelTreeDiff'
import { humanizeUvrIdentifier } from '../../functions/plainLabels'
import { computeColor } from '../../functions/tree'
import {
    activateUvrFeatureSelection,
    defaultFeatureSelection,
    findMatchingUvrConfigurationId,
    sameFeatureSet
} from '../../functions/uvrStudioHelpers'
import {
    findConfigurationById,
    useCompareDerivedData,
    UseCompareSelectionResult
} from '../../hooks/useCompareSelection'
import { useCompareTreeModels } from '../../hooks/useCompareTreeModels'
import {
    DualSideSelection,
    SYNC_NOTICE_TIMEOUT_MS,
    UseDualCompareSelectionResult
} from '../../hooks/useDualCompareSelection'
import {
    CompareModelTreeBody,
    CompareModelTreeHeader,
    CompareTreeDiffSummary
} from '../compare/CompareModelTreePanel'
import { CompareSyncToggle } from '../compare/CompareSyncToggle'
import { NamedVariantOptionItem, NamedVariantViewModeId } from '../compare/NamedVariantSelect'
import { BackIcon, ShowIcon, TreeIcon } from '../icons/EditorIcons'
import { BorderLayout } from '../layout/BorderLayout'
import { SignatureSidebar } from '../layout/SignatureSidebar'
import { SignatureTabItem, SignatureTabs } from '../tabs/SignatureTabs'
import { Toolbar, ToolbarGroup, ToolbarSpacer } from '../toolbar/Toolbar'

const COMPARE_DISPLAY_MODE_ITEMS: SignatureTabItem[] = [
    {
        id: 'normal',
        label: 'Normal',
        title: 'Normal 3D shading'
    },
    {
        id: 'transparent',
        label: 'Transparent',
        title: 'Transparent unchanged parts with highlighted differences'
    },
    {
        id: 'outline',
        label: 'Outline',
        title: 'Outline unchanged parts with highlighted differences'
    }
]

const EMPTY_CHANGE_MAP: OptionChangeMap = {}
const ALL_MODE_DISABLED_REASON = 'Pick ‘Highlight changes’ or a variant to choose options'

export { parseCompareVersionIds }

export function clampSplitRatio(value: number): number {
    if (!Number.isFinite(value)) {
        return 0.5
    }
    return Math.min(0.95, Math.max(0.05, value))
}

export function countModelParts(group: Group | undefined): { meshes: number; nodes: number } {
    if (!group) {
        return { meshes: 0, nodes: 0 }
    }
    let meshes = 0
    let nodes = 0
    group.traverse(child => {
        if (child !== group && child.name) {
            nodes += 1
        }
        if ((child as Mesh).isMesh) {
            meshes += 1
        }
    })
    return { meshes, nodes }
}

function findDiffNodeByKey(node: ModelTreeDiffNode | undefined, key: string): ModelTreeDiffNode | null {
    if (!node) {
        return null
    }
    if (node.key === key) {
        return node
    }
    for (const child of node.children) {
        const match = findDiffNodeByKey(child, key)
        if (match) {
            return match
        }
    }
    return null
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

function resolveMatchingVariantIdForSide(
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

function getLocalFeatureLabel(uvr: UvrModel | null, rawId: string): string {
    const canon = canonicalizeUvrId(rawId) || rawId
    const node = uvr?.features[canon] ?? uvr?.features[rawId]
    return humanizeUvrIdentifier(node?.label || node?.submodelName || canon) || node?.label || canon
}

interface LocalDualSelectionState {
    mode: CompareSelectionMode
    variantIdA?: string
    variantIdB?: string
    featureIdsA: string[]
    featureIdsB: string[]
    linked: boolean
}

function useLocalFallbackDualSelection(
    pairKey: string,
    uvrA: CompareUvrInput,
    uvrB: CompareUvrInput,
    enabled: boolean
): UseDualCompareSelectionResult | undefined {
    const {
        uvrAObj,
        uvrBObj,
        hasOptionsA,
        hasOptionsB,
        optionTree,
        changeMap,
        changesFirstFeatureIds
    } = useCompareDerivedData(enabled ? uvrA : null, enabled ? uvrB : null)

    const configurationsA = useMemo(() => uvrAObj?.configurations ?? [], [uvrAObj])
    const configurationsB = useMemo(() => uvrBObj?.configurations ?? [], [uvrBObj])
    const relocatedFeatureIds = useMemo(
        () => computeRelocatedFeatureIds(uvrAObj, uvrBObj),
        [uvrAObj, uvrBObj]
    )

    const { changesFirstA, changesFirstB } = useMemo(() => ({
        changesFirstA: projectChangesFirstForSide(uvrAObj, changesFirstFeatureIds),
        changesFirstB: projectChangesFirstForSide(uvrBObj, changesFirstFeatureIds)
    }), [changesFirstFeatureIds, uvrAObj, uvrBObj])

    const [localState, setLocalState] = useState<LocalDualSelectionState>({
        mode: 'changes-first',
        featureIdsA: [],
        featureIdsB: [],
        linked: true
    })
    const [lastEditedSide, setLastEditedSide] = useState<CompareSide>('a')
    const [notice, setNotice] = useState<SyncNotice | null>(null)
    const prevPairKeyRef = useRef(pairKey)
    const lastSteppedFeatureIdRef = useRef<{ a: string | null; b: string | null }>({ a: null, b: null })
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

    useEffect(() => {
        if (prevPairKeyRef.current !== pairKey) {
            prevPairKeyRef.current = pairKey
            lastSteppedFeatureIdRef.current = { a: null, b: null }
            setLastEditedSide('a')
            clearNoticeTimer()
            setNotice(null)
            setLocalState(prev => ({
                mode: 'changes-first',
                featureIdsA: [],
                featureIdsB: [],
                linked: prev.linked
            }))
        }
    }, [clearNoticeTimer, pairKey])

    const featureIdsA = useMemo(() => {
        if (localState.mode === 'all' || localState.mode === 'collage') {
            return []
        }
        if (localState.mode === 'changes-first') {
            return changesFirstA
        }
        return normalizeCanonicalFeatureIds(localState.featureIdsA)
    }, [changesFirstA, localState.featureIdsA, localState.mode])

    const featureIdsB = useMemo(() => {
        if (localState.mode === 'all' || localState.mode === 'collage') {
            return []
        }
        if (localState.mode === 'changes-first') {
            return changesFirstB
        }
        return normalizeCanonicalFeatureIds(localState.featureIdsB)
    }, [changesFirstB, localState.featureIdsB, localState.mode])

    const matchingVariantIdA = useMemo(() => {
        if (localState.mode === 'all' || localState.mode === 'collage') {
            return null
        }
        return resolveMatchingVariantIdForSide(uvrAObj, featureIdsA, localState.variantIdA)
    }, [featureIdsA, localState.mode, localState.variantIdA, uvrAObj])

    const matchingVariantIdB = useMemo(() => {
        if (localState.mode === 'all' || localState.mode === 'collage') {
            return null
        }
        return resolveMatchingVariantIdForSide(uvrBObj, featureIdsB, localState.variantIdB)
    }, [featureIdsB, localState.mode, localState.variantIdB, uvrBObj])

    const variantSelectionA = useMemo(
        () => toVariantSelection(localState.mode, featureIdsA),
        [featureIdsA, localState.mode]
    )
    const variantSelectionB = useMemo(
        () => toVariantSelection(localState.mode, featureIdsB),
        [featureIdsB, localState.mode]
    )

    const combinedSelected = useMemo(
        () => normalizeCanonicalFeatureIds([...featureIdsA, ...featureIdsB]),
        [featureIdsA, featureIdsB]
    )

    const allUnreachableChanges = useMemo(() => {
        if (localState.mode === 'all' || localState.mode === 'collage') {
            return []
        }
        return listUnreachableChangesForFallback(uvrAObj, uvrBObj, changeMap, combinedSelected)
    }, [changeMap, combinedSelected, localState.mode, uvrAObj, uvrBObj])

    const unreachableChangesA = useMemo(
        () => (uvrAObj?.isUvrModel ? allUnreachableChanges.filter(item => hasFeature(uvrAObj, item.featureId)) : []),
        [allUnreachableChanges, uvrAObj]
    )
    const unreachableChangesB = useMemo(
        () => (uvrBObj?.isUvrModel ? allUnreachableChanges.filter(item => hasFeature(uvrBObj, item.featureId)) : []),
        [allUnreachableChanges, uvrBObj]
    )

    const gaps = useMemo(() => {
        if (localState.mode === 'all' || localState.mode === 'collage') {
            return []
        }
        return computeSyncGaps({ uvrA: uvrAObj, uvrB: uvrBObj }, featureIdsA, featureIdsB)
    }, [featureIdsA, featureIdsB, localState.mode, uvrAObj, uvrBObj])

    const setMode = useCallback((nextMode: 'changes-first' | 'all' | 'collage') => {
        if (nextMode === 'changes-first') {
            lastSteppedFeatureIdRef.current = { a: null, b: null }
        }
        showNotice(null)
        setLocalState(prev => ({
            mode: nextMode,
            featureIdsA: nextMode === 'changes-first' ? changesFirstA : [],
            featureIdsB: nextMode === 'changes-first' ? changesFirstB : [],
            linked: prev.linked
        }))
    }, [changesFirstA, changesFirstB, showNotice])

    const selectVariant = useCallback((side: CompareSide, variantId: string) => {
        const sideConfigs = side === 'a' ? configurationsA : configurationsB
        const cfg = findConfigurationById(sideConfigs, variantId)
        if (!cfg) {
            return
        }
        const seedA = (localState.mode === 'all' || localState.mode === 'collage') ? changesFirstA : featureIdsA
        const seedB = (localState.mode === 'all' || localState.mode === 'collage') ? changesFirstB : featureIdsB
        const res = syncSelectNamedVariant(
            { uvrA: uvrAObj, uvrB: uvrBObj },
            { a: seedA, b: seedB },
            side,
            variantId,
            localState.linked
        )
        setLastEditedSide(side)
        showNotice(res.notice)
        const nextVariantIdA = resolveMatchingVariantIdForSide(
            uvrAObj,
            res.selA,
            side === 'a' ? (canonicalizeUvrId(cfg.id) || cfg.id) : localState.variantIdA
        ) ?? undefined
        const nextVariantIdB = resolveMatchingVariantIdForSide(
            uvrBObj,
            res.selB,
            side === 'b' ? (canonicalizeUvrId(cfg.id) || cfg.id) : localState.variantIdB
        ) ?? undefined
        setLocalState(prev => ({
            mode: 'variant',
            ...(nextVariantIdA ? { variantIdA: nextVariantIdA } : {}),
            ...(nextVariantIdB ? { variantIdB: nextVariantIdB } : {}),
            featureIdsA: res.selA,
            featureIdsB: res.selB,
            linked: prev.linked
        }))
    }, [
        changesFirstA,
        changesFirstB,
        configurationsA,
        configurationsB,
        featureIdsA,
        featureIdsB,
        localState.linked,
        localState.mode,
        localState.variantIdA,
        localState.variantIdB,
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
        const seedA = (localState.mode === 'all' || localState.mode === 'collage') ? changesFirstA : featureIdsA
        const seedB = (localState.mode === 'all' || localState.mode === 'collage') ? changesFirstB : featureIdsB
        const res = syncToggleFeature(
            { uvrA: uvrAObj, uvrB: uvrBObj },
            { a: seedA, b: seedB },
            side,
            canonId,
            localState.linked
        )
        setLastEditedSide(side)
        showNotice(res.notice)
        setLocalState(prev => ({
            mode: 'options',
            featureIdsA: res.selA,
            featureIdsB: res.selB,
            linked: prev.linked
        }))
    }, [
        changesFirstA,
        changesFirstB,
        featureIdsA,
        featureIdsB,
        localState.linked,
        localState.mode,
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
        const seedA = (localState.mode === 'all' || localState.mode === 'collage') ? changesFirstA : featureIdsA
        const seedB = (localState.mode === 'all' || localState.mode === 'collage') ? changesFirstB : featureIdsB
        const res = syncActivateFeatures(
            { uvrA: uvrAObj, uvrB: uvrBObj },
            { a: seedA, b: seedB },
            side,
            cleanIds,
            localState.linked
        )
        setLastEditedSide(side)
        showNotice(res.notice)
        setLocalState(prev => ({
            mode: 'options',
            featureIdsA: res.selA,
            featureIdsB: res.selB,
            linked: prev.linked
        }))
    }, [
        changesFirstA,
        changesFirstB,
        featureIdsA,
        featureIdsB,
        localState.linked,
        localState.mode,
        showNotice,
        uvrAObj,
        uvrBObj
    ])

    const setLinked = useCallback((nextLinked: boolean) => {
        if (!nextLinked) {
            showNotice(null)
            setLocalState(prev => ({
                ...prev,
                featureIdsA: (prev.mode === 'all' || prev.mode === 'collage') ? [] : featureIdsA,
                featureIdsB: (prev.mode === 'all' || prev.mode === 'collage') ? [] : featureIdsB,
                linked: false
            }))
            return
        }

        if (localState.mode === 'all' || localState.mode === 'collage') {
            showNotice(null)
            setLocalState(prev => ({
                mode: prev.mode,
                featureIdsA: [],
                featureIdsB: [],
                linked: true
            }))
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
                featureLabel: getLocalFeatureLabel(uvrSrc ?? uvrDst, projected.blocked[0])
            })
        } else {
            showNotice(null)
        }

        const nextVariantIdA = resolveMatchingVariantIdForSide(uvrAObj, nextSelA, localState.variantIdA) ?? undefined
        const nextVariantIdB = resolveMatchingVariantIdForSide(uvrBObj, nextSelB, localState.variantIdB) ?? undefined
        const nextMode: CompareSelectionMode = localState.mode === 'changes-first'
            && sameFeatureSet(nextSelA, changesFirstA)
            && sameFeatureSet(nextSelB, changesFirstB)
            ? 'changes-first'
            : localState.mode === 'variant' && (nextVariantIdA || nextVariantIdB)
                ? 'variant'
                : 'options'

        setLocalState({
            mode: nextMode,
            ...(nextMode === 'variant' && nextVariantIdA ? { variantIdA: nextVariantIdA } : {}),
            ...(nextMode === 'variant' && nextVariantIdB ? { variantIdB: nextVariantIdB } : {}),
            featureIdsA: nextSelA,
            featureIdsB: nextSelB,
            linked: true
        })
    }, [
        changesFirstA,
        changesFirstB,
        featureIdsA,
        featureIdsB,
        lastEditedSide,
        localState.mode,
        localState.variantIdA,
        localState.variantIdB,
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
        // Local router-less fallback has no query notice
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

    if (!enabled) {
        return undefined
    }

    return {
        pairKey,
        mode: localState.mode,
        linked: localState.linked,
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
        resetNotice: null,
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

function listUnreachableChangesForFallback(
    uvrA: UvrModel | null,
    uvrB: UvrModel | null,
    changeMap: OptionChangeMap,
    selectedIds: readonly string[]
): UnreachableChange[] {
    const normalized = normalizeCanonicalFeatureIds(selectedIds)
    const selectedSet = new Set(normalized)
    if (uvrA?.isUvrModel) {
        for (const id of validateUvrSelection(uvrA, normalized).activeFeatureIds) {
            const canon = canonicalizeUvrId(id) || id
            selectedSet.add(canon)
        }
    }
    if (uvrB?.isUvrModel) {
        for (const id of validateUvrSelection(uvrB, normalized).activeFeatureIds) {
            const canon = canonicalizeUvrId(id) || id
            selectedSet.add(canon)
        }
    }
    const items: UnreachableChange[] = []
    for (const [rawId, status] of Object.entries(changeMap)) {
        if (status === 'same') {
            continue
        }
        const fid = canonicalizeUvrId(rawId) || rawId
        const nodeA = uvrA?.features[fid]
        const nodeB = uvrB?.features[fid]
        if (!nodeA && !nodeB) {
            continue
        }
        if (selectedSet.has(fid)) {
            continue
        }
        const node = nodeA ?? nodeB
        if (node?.nature === 'abstract' && (node.childFeatureIds?.length ?? 0) > 0) {
            continue
        }
        items.push({
            featureId: fid,
            label: getLocalFeatureLabel(nodeA ? uvrA : uvrB, fid),
            status,
            presence: nodeA && nodeB ? 'both' : (nodeA ? 'only-a' : 'only-b'),
            reason: 'unselected',
            conflictingFeatureIds: []
        })
    }
    return items
}

function useAdaptedCompareSelection(
    legacy: UseCompareSelectionResult | undefined,
    uvrA: CompareUvrInput,
    uvrB: CompareUvrInput
): UseDualCompareSelectionResult | undefined {
    const uvrAObj = useMemo(() => (legacy ? toCompareUvrModel(uvrA) : null), [legacy, uvrA])
    const uvrBObj = useMemo(() => (legacy ? toCompareUvrModel(uvrB) : null), [legacy, uvrB])

    return useMemo(() => {
        if (!legacy) {
            return undefined
        }
        const resolvedUvrA = uvrAObj ?? (legacy.hasOptionsA ? legacy.unionUvr : null)
        const resolvedUvrB = uvrBObj ?? (legacy.hasOptionsB ? legacy.unionUvr : null)
        const emptySelection = toVariantSelection(legacy.mode, [])

        const a: DualSideSelection = legacy.hasOptionsA
            ? {
                featureIds: legacy.selectedFeatureIds,
                matchingVariantId: legacy.matchingVariantId,
                variantSelection: legacy.variantSelection,
                unreachableChanges: legacy.unreachableChanges
            }
            : {
                featureIds: [],
                matchingVariantId: null,
                variantSelection: emptySelection,
                unreachableChanges: []
            }

        const b: DualSideSelection = legacy.hasOptionsB
            ? {
                featureIds: legacy.selectedFeatureIds,
                matchingVariantId: legacy.matchingVariantId,
                variantSelection: legacy.variantSelection,
                unreachableChanges: legacy.unreachableChanges
            }
            : {
                featureIds: [],
                matchingVariantId: null,
                variantSelection: emptySelection,
                unreachableChanges: []
            }

        return {
            pairKey: legacy.pairKey,
            mode: legacy.mode,
            linked: true,
            lastEditedSide: 'a',
            hasOptionsA: legacy.hasOptionsA,
            hasOptionsB: legacy.hasOptionsB,
            uvrA: resolvedUvrA,
            uvrB: resolvedUvrB,
            optionTree: legacy.optionTree,
            changeMap: legacy.changeMap,
            configurationsA: uvrAObj?.isUvrModel
                ? uvrAObj.configurations
                : (legacy.hasOptionsA ? legacy.configurations : []),
            configurationsB: uvrBObj?.isUvrModel
                ? uvrBObj.configurations
                : (legacy.hasOptionsB ? legacy.configurations : []),
            a,
            b,
            gaps: [],
            notice: null,
            relocatedFeatureIds: computeRelocatedFeatureIds(resolvedUvrA, resolvedUvrB),
            resetNotice: legacy.resetNotice,
            setLinked: () => {
                // Legacy compareSelection is single-selection only
            },
            setMode: nextMode => {
                legacy.setMode(nextMode)
            },
            selectVariant: (_side, variantId) => {
                legacy.selectVariant(variantId)
            },
            toggleFeature: (_side, featureId) => {
                legacy.toggleOption(featureId)
            },
            activateFeatures: (_side, featureIds) => {
                if (featureIds.length === 1) {
                    legacy.revealOption(featureIds[0])
                    return
                }
                if (featureIds.length > 1) {
                    legacy.setSelectedFeatures(
                        normalizeCanonicalFeatureIds([...legacy.selectedFeatureIds, ...featureIds])
                    )
                }
            },
            nextUnreachableChange: () => legacy.nextUnreachableChange(),
            dismissNotice: () => {
                // Legacy compareSelection has no sync notice
            },
            dismissResetNotice: legacy.dismissResetNotice
        }
    }, [legacy, uvrAObj, uvrBObj])
}

function buildVariantOptionItems(
    configurations: UseDualCompareSelectionResult['configurationsA'] | undefined,
    changeMap: OptionChangeMap
): NamedVariantOptionItem[] {
    if (!configurations || configurations.length === 0) {
        return []
    }
    return configurations.map(cfg => {
        const cfgId = canonicalizeUvrId(cfg.id) || cfg.id
        const name = humanizeUvrIdentifier(cfg.name) || cfg.name
        const hasChange = cfg.requiredFeatures.some(fid => {
            const canonFid = canonicalizeUvrId(fid) || fid
            const status = changeMap[canonFid]
            return Boolean(status && status !== 'same')
        })
        return {
            id: cfgId,
            name,
            hasChange
        }
    })
}

function buildRelocatedParentLabels(
    relocatedFeatureIds: ReadonlySet<string> | undefined,
    otherUvr: UvrModel | null | undefined
): Map<string, string> {
    const map = new Map<string, string>()
    if (!relocatedFeatureIds || relocatedFeatureIds.size === 0 || !otherUvr || !otherUvr.isUvrModel) {
        return map
    }
    for (const fid of relocatedFeatureIds) {
        const canonFid = canonicalizeUvrId(fid) || fid
        const node = otherUvr.features[canonFid] ?? otherUvr.features[fid]
        const rawPid = node?.parentIds?.[0]
        if (!rawPid) {
            continue
        }
        const canonPid = canonicalizeUvrId(rawPid) || rawPid
        const parentNode = otherUvr.features[canonPid] ?? otherUvr.features[rawPid]
        const rawLabel = parentNode?.label || parentNode?.submodelName || canonPid
        const label = humanizeUvrIdentifier(rawLabel) || rawLabel
        if (label) {
            map.set(canonFid, label)
        }
    }
    return map
}

function buildHiddenFeatureIdSet(changes: readonly UnreachableChange[] | undefined): Set<string> {
    const set = new Set<string>()
    if (!changes) {
        return set
    }
    for (const item of changes) {
        const canon = canonicalizeUvrId(item.featureId) || item.featureId
        if (canon) {
            set.add(canon)
        }
    }
    return set
}

function computeSideDiffSummary(
    nodeDiffByNamePath: ReadonlyMap<string, CompareTreeNodeDiff>,
    ownOnlyStatus: 'only-a' | 'only-b',
    hiddenCount: number,
    isCollageMode: boolean
): CompareTreeDiffSummary {
    if (isCollageMode) {
        return {
            onlyHere: 0,
            changed: 0,
            hiddenInOtherOptions: 0
        }
    }
    let onlyHere = 0
    let changed = 0
    for (const nodeDiff of nodeDiffByNamePath.values()) {
        if (nodeDiff.status === ownOnlyStatus && nodeDiff.isOneSidedTop) {
            onlyHere += 1
        } else if (nodeDiff.status === 'modified' && nodeDiff.hasOwnChanges) {
            changed += 1
        }
    }
    return {
        onlyHere,
        changed,
        hiddenInOtherOptions: hiddenCount
    }
}

function collectInitialExpandedPaths(
    treeIndex: NamePathIndex,
    nodeDiffByNamePath: ReadonlyMap<string, CompareTreeNodeDiff>,
    ownOnlyStatus: 'only-a' | 'only-b'
): string[] {
    const paths: string[] = []
    for (const [namePath, nodeDiff] of nodeDiffByNamePath) {
        if (
            (nodeDiff.status === ownOnlyStatus && nodeDiff.isOneSidedTop)
            || (nodeDiff.status === 'modified' && nodeDiff.hasOwnChanges)
        ) {
            const treePath = treeIndex.byNamePath.get(namePath)
            if (treePath) {
                paths.push(treePath)
            }
        }
    }
    return paths
}

export interface ProductVersionCompareContentProps {
    productId: string
    versionIdParam?: string
    versions: VersionRead[]
    selection?: CompareUrlSelectionResult
    dualSelection?: UseDualCompareSelectionResult
    /** @deprecated Use dualSelection instead */
    compareSelection?: UseCompareSelectionResult
    uvrA?: CompareUvrInput
    uvrB?: CompareUvrInput
    isUvrLoading?: boolean
    isCompact: boolean
    targetPickerOpen?: boolean
    onOpenTargetPicker?: () => void
    onCloseTargetPicker?: () => void
    renderViewport?: (params: {
        versionA: VersionRead
        versionB: VersionRead
        splitRatio: number
        compareDisplayMode: CompareDisplayMode
        compareRoleMap: Record<string, CompareDiffPartRole>
        compareCompareRoleMap: Record<string, CompareDiffPartRole>
        variantSelection?: VariantSelection
        compareVariantSelection?: VariantSelection
        selected?: string[]
        compareSelected?: string[]
        isUvrLoading?: boolean
        onModelsLoaded: (models: { model?: Group; compareModel?: Group }) => void
    }) => React.ReactNode
    initialModels?: { model?: Group; compareModel?: Group }
    treeModels?: { a?: Group; b?: Group; loading: boolean }
    renderModelTree?: (params: {
        side: CompareSide
        version: VersionRead
        otherVersion: VersionRead
        treeModel?: Group
        model?: Group
        diffResult?: ModelTreeDiffResult
        selectedTreePaths: string[]
        initialExpandedPaths: string[]
        visibleTreePaths?: ReadonlySet<string>
        isCollageMode: boolean
        isAllMode: boolean
        hasOptions: boolean
        dualSelection?: UseDualCompareSelectionResult
        onTreeObjectClick: (object: Object3D) => void
    }) => React.ReactNode
    onSelectVersionPair?: (versionA: VersionRead, versionB: VersionRead) => void
    onClose: () => void
}

export const ProductVersionCompareContent: React.FC<ProductVersionCompareContentProps> = ({
    versionIdParam,
    versions,
    selection,
    dualSelection,
    compareSelection,
    uvrA,
    uvrB,
    isUvrLoading = false,
    isCompact,
    targetPickerOpen,
    onOpenTargetPicker,
    onCloseTargetPicker,
    renderViewport,
    initialModels,
    treeModels,
    renderModelTree,
    onSelectVersionPair,
    onClose
}) => {
    const visibleVersions = useMemo(
        () => versions.filter(v => !v.deleted),
        [versions]
    )
    const chronologicalVersions = useMemo(
        () => orderVersionsChronological(visibleVersions),
        [visibleVersions]
    )
    const versionColors = useMemo(
        () => computeColor(chronologicalVersions),
        [chronologicalVersions]
    )

    const resolvedSelection = useMemo(
        () => selection ?? resolveCompareUrlSelection(versionIdParam, versions),
        [selection, versionIdParam, versions]
    )
    const versionA = resolvedSelection.valid ? resolvedSelection.source : undefined
    const versionB = resolvedSelection.valid ? resolvedSelection.target : undefined

    const [splitRatio, setSplitRatio] = useState(0.5)
    const [displayMode, setDisplayMode] = useState<CompareDisplayMode>('transparent')
    const [isDraggingSplit, setIsDraggingSplit] = useState(false)
    const [leftOpen, setLeftOpen] = useState(() => !isCompact)
    const [leftExpanded, setLeftExpanded] = useState(false)
    const [rightOpen, setRightOpen] = useState(() => !isCompact)
    const [rightExpanded, setRightExpanded] = useState(false)
    const [localTargetPickerOpen, setLocalTargetPickerOpen] = useState<boolean>(
        () => Boolean(resolvedSelection.needsTarget)
    )
    const [loadedModels, setLoadedModels] = useState<{ model?: Group; compareModel?: Group }>(
        () => initialModels ?? {}
    )
    const [selectedDiffKey, setSelectedDiffKey] = useState<string | null>(null)
    const [followNotice, setFollowNotice] = useState<{ side: CompareSide; text: string } | null>(null)

    const pairKey = `${versionA?.versionId ?? ''}+${versionB?.versionId ?? ''}`
    const fallbackSelection = useLocalFallbackDualSelection(
        pairKey,
        uvrA,
        uvrB,
        !dualSelection && !compareSelection && Boolean(uvrA || uvrB)
    )
    const adaptedCompareSelection = useAdaptedCompareSelection(
        !dualSelection ? compareSelection : undefined,
        uvrA,
        uvrB
    )
    const effectiveSelection = dualSelection ?? adaptedCompareSelection ?? fallbackSelection

    const hasOptionsA = Boolean(effectiveSelection?.hasOptionsA)
    const hasOptionsB = Boolean(effectiveSelection?.hasOptionsB)
    const hasOptions = hasOptionsA || hasOptionsB
    const bothHaveOptions = hasOptionsA && hasOptionsB
    const isAllMode = effectiveSelection?.mode === 'all'
    const isCollageMode = effectiveSelection?.mode === 'collage'

    const tagA = versionA ? formatVersionTag(versionA) : ''
    const tagB = versionB ? formatVersionTag(versionB) : ''

    const pathA = versionA ? `${versionA.versionId}.${versionA.modelType}` : undefined
    const pathB = versionB ? `${versionB.versionId}.${versionB.modelType}` : undefined

    const internalTreeModels = useCompareTreeModels({
        pathA,
        pathB,
        uvrDocA: uvrA ?? effectiveSelection?.uvrA,
        uvrDocB: uvrB ?? effectiveSelection?.uvrB,
        loadedModels
    })

    const treeModelA = treeModels ? treeModels.a : internalTreeModels.treeModelA
    const treeModelB = treeModels ? treeModels.b : internalTreeModels.treeModelB
    const treeModelsLoading = treeModels ? treeModels.loading : internalTreeModels.loading

    const prevPairKeyRef = useRef(pairKey)
    const splitStageRef = useRef<HTMLDivElement | null>(null)
    const pendingSelectRef = useRef<{ side: CompareSide; namePath: string } | null>(null)
    const lastSteppedKeyRef = useRef<{ a: string | null; b: string | null }>({ a: null, b: null })
    const prevSyncRef = useRef<{ pairKey: string; linked: boolean } | null>(null)
    const followTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

    useEffect(() => {
        setLeftOpen(!isCompact)
        setRightOpen(!isCompact)
        if (isCompact) {
            setLeftExpanded(false)
            setRightExpanded(false)
        }
    }, [isCompact])

    useEffect(() => {
        setLocalTargetPickerOpen(Boolean(resolvedSelection.needsTarget))
    }, [versionIdParam, resolvedSelection.needsTarget, resolvedSelection.valid])

    useEffect(() => {
        if (prevPairKeyRef.current !== pairKey) {
            prevPairKeyRef.current = pairKey
            setLoadedModels({})
            setSelectedDiffKey(null)
            pendingSelectRef.current = null
            lastSteppedKeyRef.current = { a: null, b: null }
        }
    }, [pairKey])

    useEffect(() => {
        if (isCollageMode) {
            pendingSelectRef.current = null
            setSelectedDiffKey(null)
        } else if (isAllMode) {
            pendingSelectRef.current = null
        }
    }, [isAllMode, isCollageMode])

    useEffect(() => () => {
        if (followTimerRef.current !== null) {
            clearTimeout(followTimerRef.current)
            followTimerRef.current = null
        }
    }, [])

    const currentLinked = effectiveSelection?.linked ?? true
    const currentSelectionMode = effectiveSelection?.mode
    const currentNoticeKind = effectiveSelection?.notice?.kind
    const lastEditedSide = effectiveSelection?.lastEditedSide ?? 'a'

    useEffect(() => {
        const prev = prevSyncRef.current
        prevSyncRef.current = { pairKey, linked: currentLinked }

        if (!prev || prev.pairKey !== pairKey) {
            if (followTimerRef.current !== null) {
                clearTimeout(followTimerRef.current)
                followTimerRef.current = null
            }
            setFollowNotice(null)
            return
        }

        if (
            !prev.linked
            && currentLinked
            && currentSelectionMode !== 'all'
            && currentSelectionMode !== 'collage'
            && currentNoticeKind !== 'rule-blocked'
        ) {
            const dstSide = otherSide(lastEditedSide)
            const dstLabel = dstSide === 'a' ? tagA : tagB
            const srcLabel = lastEditedSide === 'a' ? tagA : tagB
            if (dstLabel && srcLabel) {
                if (followTimerRef.current !== null) {
                    clearTimeout(followTimerRef.current)
                }
                setFollowNotice({
                    side: dstSide,
                    text: `${dstLabel} now follows ${srcLabel}`
                })
                followTimerRef.current = setTimeout(() => {
                    followTimerRef.current = null
                    setFollowNotice(null)
                }, SYNC_NOTICE_TIMEOUT_MS)
            }
        } else if (!currentLinked || currentNoticeKind === 'rule-blocked') {
            if (followTimerRef.current !== null) {
                clearTimeout(followTimerRef.current)
                followTimerRef.current = null
            }
            setFollowNotice(null)
        }
    }, [
        currentLinked,
        currentNoticeKind,
        currentSelectionMode,
        lastEditedSide,
        pairKey,
        tagA,
        tagB
    ])

    const updateSplitFromClientX = useCallback((clientX: number) => {
        const stageEl = splitStageRef.current
        if (!stageEl) {
            return
        }
        const rect = stageEl.getBoundingClientRect()
        if (rect.width <= 0) {
            return
        }
        setSplitRatio(clampSplitRatio((clientX - rect.left) / rect.width))
    }, [])

    useEffect(() => {
        if (!isDraggingSplit) {
            return undefined
        }
        const handlePointerMove = (event: PointerEvent) => {
            updateSplitFromClientX(event.clientX)
        }
        const stopDragging = () => {
            setIsDraggingSplit(false)
        }
        window.addEventListener('pointermove', handlePointerMove)
        window.addEventListener('pointerup', stopDragging)
        window.addEventListener('pointercancel', stopDragging)
        return () => {
            window.removeEventListener('pointermove', handlePointerMove)
            window.removeEventListener('pointerup', stopDragging)
            window.removeEventListener('pointercancel', stopDragging)
        }
    }, [isDraggingSplit, updateSplitFromClientX])

    const handleModelsLoaded = useCallback((models: { model?: Group; compareModel?: Group }) => {
        setLoadedModels(models)
    }, [])

    const diffResult = useMemo(
        () => (!isCollageMode && loadedModels.model && loadedModels.compareModel
            ? computeModelTreeDiff(loadedModels.model, loadedModels.compareModel)
            : undefined),
        [isCollageMode, loadedModels]
    )

    const prevDiffResultRef = useRef<ModelTreeDiffResult | undefined>(diffResult)

    useEffect(() => {
        const prevDiff = prevDiffResultRef.current
        prevDiffResultRef.current = diffResult
        if (prevDiff !== diffResult && selectedDiffKey && !findDiffNodeByKey(diffResult?.root, selectedDiffKey)) {
            setSelectedDiffKey(null)
        }
    }, [diffResult, selectedDiffKey])

    const selectedDiffNode = useMemo(
        () => (!isCollageMode && diffResult && selectedDiffKey ? findDiffNodeByKey(diffResult.root, selectedDiffKey) : null),
        [diffResult, isCollageMode, selectedDiffKey]
    )

    const compareRoleMaps = useMemo(
        () => buildCompareDiffRoleMaps(diffResult),
        [diffResult]
    )

    const derivedIndexA = useMemo(
        () => buildNamePathIndex(loadedModels.model),
        [loadedModels]
    )
    const derivedIndexB = useMemo(
        () => buildNamePathIndex(loadedModels.compareModel),
        [loadedModels]
    )
    const treeIndexA = useMemo(
        () => (treeModelA === loadedModels.model ? derivedIndexA : buildNamePathIndex(treeModelA)),
        [derivedIndexA, loadedModels, treeModelA]
    )
    const treeIndexB = useMemo(
        () => (treeModelB === loadedModels.compareModel ? derivedIndexB : buildNamePathIndex(treeModelB)),
        [derivedIndexB, loadedModels, treeModelB]
    )

    const nodeDiffByNamePathA = useMemo(
        () => buildTreeDiffByNamePath(diffResult, 'a', derivedIndexA, derivedIndexB),
        [derivedIndexA, derivedIndexB, diffResult]
    )
    const nodeDiffByNamePathB = useMemo(
        () => buildTreeDiffByNamePath(diffResult, 'b', derivedIndexB, derivedIndexA),
        [derivedIndexA, derivedIndexB, diffResult]
    )

    useEffect(() => {
        const pending = pendingSelectRef.current
        if (!pending || !diffResult) {
            return
        }
        const map = pending.side === 'a' ? nodeDiffByNamePathA : nodeDiffByNamePathB
        const found = map.get(pending.namePath)
        if (found) {
            pendingSelectRef.current = null
            setSelectedDiffKey(found.diffKey)
        }
    }, [diffResult, nodeDiffByNamePathA, nodeDiffByNamePathB])

    const changeMap = effectiveSelection?.changeMap ?? EMPTY_CHANGE_MAP
    const featureDiffByIdA = useMemo(
        () => buildFeatureDiffById(changeMap, 'a'),
        [changeMap]
    )
    const featureDiffByIdB = useMemo(
        () => buildFeatureDiffById(changeMap, 'b'),
        [changeMap]
    )

    const hiddenChangeFeatureIdsA = useMemo(
        () => buildHiddenFeatureIdSet(isAllMode || isCollageMode ? undefined : effectiveSelection?.a.unreachableChanges),
        [effectiveSelection?.a.unreachableChanges, isAllMode, isCollageMode]
    )
    const hiddenChangeFeatureIdsB = useMemo(
        () => buildHiddenFeatureIdSet(isAllMode || isCollageMode ? undefined : effectiveSelection?.b.unreachableChanges),
        [effectiveSelection?.b.unreachableChanges, isAllMode, isCollageMode]
    )

    const relocatedParentLabelsA = useMemo(
        () => buildRelocatedParentLabels(effectiveSelection?.relocatedFeatureIds, effectiveSelection?.uvrB),
        [effectiveSelection?.relocatedFeatureIds, effectiveSelection?.uvrB]
    )
    const relocatedParentLabelsB = useMemo(
        () => buildRelocatedParentLabels(effectiveSelection?.relocatedFeatureIds, effectiveSelection?.uvrA),
        [effectiveSelection?.relocatedFeatureIds, effectiveSelection?.uvrA]
    )

    const rowDecoratorA = useMemo(
        () => (isCollageMode
            ? undefined
            : makeCompareRowDecorator({
                side: 'a',
                otherLabel: tagB,
                treeIndex: treeIndexA,
                nodeDiffByNamePath: nodeDiffByNamePathA,
                featureDiffById: featureDiffByIdA,
                hiddenChangeFeatureIds: hiddenChangeFeatureIdsA,
                relocatedFeatureIds: effectiveSelection?.relocatedFeatureIds,
                relocatedParentLabels: relocatedParentLabelsA
            })),
        [
            effectiveSelection?.relocatedFeatureIds,
            featureDiffByIdA,
            hiddenChangeFeatureIdsA,
            isCollageMode,
            nodeDiffByNamePathA,
            relocatedParentLabelsA,
            tagB,
            treeIndexA
        ]
    )
    const rowDecoratorB = useMemo(
        () => (isCollageMode
            ? undefined
            : makeCompareRowDecorator({
                side: 'b',
                otherLabel: tagA,
                treeIndex: treeIndexB,
                nodeDiffByNamePath: nodeDiffByNamePathB,
                featureDiffById: featureDiffByIdB,
                hiddenChangeFeatureIds: hiddenChangeFeatureIdsB,
                relocatedFeatureIds: effectiveSelection?.relocatedFeatureIds,
                relocatedParentLabels: relocatedParentLabelsB
            })),
        [
            effectiveSelection?.relocatedFeatureIds,
            featureDiffByIdB,
            hiddenChangeFeatureIdsB,
            isCollageMode,
            nodeDiffByNamePathB,
            relocatedParentLabelsB,
            tagA,
            treeIndexB
        ]
    )

    const selectedPathsA = useMemo(
        () => (!isCollageMode && loadedModels.model && selectedDiffNode?.snapshotA?.path
            ? [selectedDiffNode.snapshotA.path]
            : []),
        [isCollageMode, loadedModels, selectedDiffNode]
    )
    const selectedPathsB = useMemo(
        () => (!isCollageMode && loadedModels.compareModel && selectedDiffNode?.snapshotB?.path
            ? [selectedDiffNode.snapshotB.path]
            : []),
        [isCollageMode, loadedModels, selectedDiffNode]
    )

    const selectedTreePathsA = useMemo(() => {
        if (isCollageMode || !treeModelA || !selectedDiffNode?.snapshotA?.path) {
            return []
        }
        const mapped = mapDerivedPathToTreePath(selectedDiffNode.snapshotA.path, derivedIndexA, treeIndexA)
        return mapped ? [mapped] : []
    }, [derivedIndexA, isCollageMode, selectedDiffNode, treeIndexA, treeModelA])

    const selectedTreePathsB = useMemo(() => {
        if (isCollageMode || !treeModelB || !selectedDiffNode?.snapshotB?.path) {
            return []
        }
        const mapped = mapDerivedPathToTreePath(selectedDiffNode.snapshotB.path, derivedIndexB, treeIndexB)
        return mapped ? [mapped] : []
    }, [derivedIndexB, isCollageMode, selectedDiffNode, treeIndexB, treeModelB])

    const initialExpandedPathsA = useMemo(
        () => (isCollageMode ? [] : collectInitialExpandedPaths(treeIndexA, nodeDiffByNamePathA, 'only-a')),
        [isCollageMode, nodeDiffByNamePathA, treeIndexA]
    )
    const initialExpandedPathsB = useMemo(
        () => (isCollageMode ? [] : collectInitialExpandedPaths(treeIndexB, nodeDiffByNamePathB, 'only-b')),
        [isCollageMode, nodeDiffByNamePathB, treeIndexB]
    )

    const diffSummaryA = useMemo(
        () => computeSideDiffSummary(
            nodeDiffByNamePathA,
            'only-a',
            isAllMode ? 0 : (effectiveSelection?.a.unreachableChanges.length ?? 0),
            isCollageMode
        ),
        [effectiveSelection?.a.unreachableChanges.length, isAllMode, isCollageMode, nodeDiffByNamePathA]
    )
    const diffSummaryB = useMemo(
        () => computeSideDiffSummary(
            nodeDiffByNamePathB,
            'only-b',
            isAllMode ? 0 : (effectiveSelection?.b.unreachableChanges.length ?? 0),
            isCollageMode
        ),
        [effectiveSelection?.b.unreachableChanges.length, isAllMode, isCollageMode, nodeDiffByNamePathB]
    )

    const visibleTreePathsA = useMemo(
        () => buildCompareVisibleTreePaths({
            treeModel: treeModelA,
            diffResult,
            side: 'a',
            treeIndex: treeIndexA,
            derivedIndex: derivedIndexA,
            nodeDiffByNamePath: nodeDiffByNamePathA,
            featureDiffById: featureDiffByIdA,
            hiddenChangeFeatureIds: hiddenChangeFeatureIdsA,
            relocatedFeatureIds: effectiveSelection?.relocatedFeatureIds,
            isCollageMode
        }),
        [
            derivedIndexA,
            diffResult,
            effectiveSelection?.relocatedFeatureIds,
            featureDiffByIdA,
            hiddenChangeFeatureIdsA,
            isCollageMode,
            nodeDiffByNamePathA,
            treeIndexA,
            treeModelA
        ]
    )
    const visibleTreePathsB = useMemo(
        () => buildCompareVisibleTreePaths({
            treeModel: treeModelB,
            diffResult,
            side: 'b',
            treeIndex: treeIndexB,
            derivedIndex: derivedIndexB,
            nodeDiffByNamePath: nodeDiffByNamePathB,
            featureDiffById: featureDiffByIdB,
            hiddenChangeFeatureIds: hiddenChangeFeatureIdsB,
            relocatedFeatureIds: effectiveSelection?.relocatedFeatureIds,
            isCollageMode
        }),
        [
            derivedIndexB,
            diffResult,
            effectiveSelection?.relocatedFeatureIds,
            featureDiffByIdB,
            hiddenChangeFeatureIdsB,
            isCollageMode,
            nodeDiffByNamePathB,
            treeIndexB,
            treeModelB
        ]
    )

    const uvrModelA = effectiveSelection?.uvrA ?? null
    const uvrModelB = effectiveSelection?.uvrB ?? null

    const validationA = useMemo(() => {
        if (isAllMode || isCollageMode || !uvrModelA?.isUvrModel || !effectiveSelection) {
            return null
        }
        return validateUvrSelection(uvrModelA, effectiveSelection.a.featureIds)
    }, [effectiveSelection, isAllMode, isCollageMode, uvrModelA])

    const validationB = useMemo(() => {
        if (isAllMode || isCollageMode || !uvrModelB?.isUvrModel || !effectiveSelection) {
            return null
        }
        return validateUvrSelection(uvrModelB, effectiveSelection.b.featureIds)
    }, [effectiveSelection, isAllMode, isCollageMode, uvrModelB])

    const allFeatureIdsA = useMemo(
        () => (uvrModelA?.isUvrModel ? normalizeCanonicalFeatureIds(Object.keys(uvrModelA.features)) : []),
        [uvrModelA]
    )
    const allFeatureIdsB = useMemo(
        () => (uvrModelB?.isUvrModel ? normalizeCanonicalFeatureIds(Object.keys(uvrModelB.features)) : []),
        [uvrModelB]
    )

    const variantsA = useMemo(
        () => buildVariantOptionItems(effectiveSelection?.configurationsA, changeMap),
        [changeMap, effectiveSelection?.configurationsA]
    )
    const variantsB = useMemo(
        () => buildVariantOptionItems(effectiveSelection?.configurationsB, changeMap),
        [changeMap, effectiveSelection?.configurationsB]
    )

    const activeViewMode: NamedVariantViewModeId | null = useMemo(() => {
        if (effectiveSelection?.mode === 'changes-first'
            || effectiveSelection?.mode === 'all'
            || effectiveSelection?.mode === 'collage') {
            return effectiveSelection.mode
        }
        return null
    }, [effectiveSelection?.mode])

    const handleTreeObjectClick = useCallback((side: CompareSide, object: Object3D) => {
        if (isCollageMode) {
            return
        }
        const treeIndex = side === 'a' ? treeIndexA : treeIndexB
        const derivedIndex = side === 'a' ? derivedIndexA : derivedIndexB
        const nodeDiffByNamePath = side === 'a' ? nodeDiffByNamePathA : nodeDiffByNamePathB
        const hasOptionsSide = side === 'a' ? hasOptionsA : hasOptionsB

        const namePath = treeIndex.byObject.get(object)
        const nodeDiff = namePath !== undefined ? nodeDiffByNamePath.get(namePath) : undefined
        if (nodeDiff) {
            pendingSelectRef.current = null
            setSelectedDiffKey(prev => (prev === nodeDiff.diffKey ? null : nodeDiff.diffKey))
            return
        }
        if (
            namePath !== undefined
            && !derivedIndex.byNamePath.has(namePath)
            && hasOptionsSide
            && !isAllMode
        ) {
            pendingSelectRef.current = { side, namePath }
            setSelectedDiffKey(null)
        }
    }, [
        derivedIndexA,
        derivedIndexB,
        hasOptionsA,
        hasOptionsB,
        isAllMode,
        isCollageMode,
        nodeDiffByNamePathA,
        nodeDiffByNamePathB,
        treeIndexA,
        treeIndexB
    ])

    const handleStepNextDiff = useCallback((side: CompareSide) => {
        const treeIndex = side === 'a' ? treeIndexA : treeIndexB
        const nodeDiffByNamePath = side === 'a' ? nodeDiffByNamePathA : nodeDiffByNamePathB
        const ownOnlyStatus: 'only-a' | 'only-b' = side === 'a' ? 'only-a' : 'only-b'

        const orderedKeys: string[] = []
        for (const namePath of treeIndex.byNamePath.keys()) {
            const nd = nodeDiffByNamePath.get(namePath)
            if (
                nd
                && ((nd.status === ownOnlyStatus && nd.isOneSidedTop)
                    || (nd.status === 'modified' && nd.hasOwnChanges))
            ) {
                orderedKeys.push(nd.diffKey)
            }
        }
        if (orderedKeys.length === 0) {
            return
        }
        const prevKey = lastSteppedKeyRef.current[side]
        const prevIdx = prevKey ? orderedKeys.indexOf(prevKey) : -1
        const nextKey = orderedKeys[(prevIdx + 1) % orderedKeys.length]
        lastSteppedKeyRef.current = {
            ...lastSteppedKeyRef.current,
            [side]: nextKey
        }
        pendingSelectRef.current = null
        setSelectedDiffKey(nextKey)
    }, [nodeDiffByNamePathA, nodeDiffByNamePathB, treeIndexA, treeIndexB])

    const handleToggleLeft = () => {
        setLeftOpen(prev => {
            const next = !prev
            if (isCompact && next) {
                setRightOpen(false)
            }
            return next
        })
    }

    const handleToggleRight = () => {
        setRightOpen(prev => {
            const next = !prev
            if (isCompact && next) {
                setLeftOpen(false)
            }
            return next
        })
    }

    const handleCloseOverlays = () => {
        setLeftOpen(false)
        setRightOpen(false)
    }

    const effectiveTargetPickerOpen = targetPickerOpen ?? localTargetPickerOpen
    const openTargetPicker = () => {
        if (onOpenTargetPicker) {
            onOpenTargetPicker()
        } else {
            setLocalTargetPickerOpen(true)
        }
    }
    const closeTargetPicker = () => {
        if (onCloseTargetPicker) {
            onCloseTargetPicker()
        } else {
            setLocalTargetPickerOpen(false)
        }
    }

    if (!resolvedSelection.valid || !versionA || !versionB) {
        const singleSource = resolvedSelection.singleSourceCandidate
        const canPickTarget = Boolean(singleSource) && visibleVersions.length >= 2
        const handleGuardModalClose = () => {
            closeTargetPicker()
            if (resolvedSelection.needsTarget) {
                onClose()
            }
        }
        const guardModal = canPickTarget && singleSource ? (
            <ProductVersionCompareModal
                isOpen={effectiveTargetPickerOpen}
                sourceVersion={singleSource}
                versions={visibleVersions}
                onConfirm={(source, target) => {
                    closeTargetPicker()
                    onSelectVersionPair?.(source, target)
                }}
                onClose={handleGuardModalClose}
            />
        ) : undefined

        const guardTitle = resolvedSelection.needsTarget
            ? 'Pick a model to compare with'
            : resolvedSelection.reasonCode === 'unavailable'
                ? 'Model unavailable'
                : 'Compare models'
        const guardMessage = resolvedSelection.reason || 'Pick two models to compare side by side.'

        return (
            <BorderLayout
                className='product-version-compare compare-guard-view'
                isCompact={isCompact}
                leftOpen={false}
                rightOpen={false}
                overlay={guardModal}
            >
                <div className='compare-empty-state'>
                    <div className='compare-empty-card' role='alert'>
                        <h2>{guardTitle}</h2>
                        <p>{guardMessage}</p>
                        <div className='compare-empty-actions'>
                            {canPickTarget && (
                                <button
                                    type='button'
                                    className='button fill blue editor-icon-btn'
                                    onClick={openTargetPicker}
                                >
                                    <ShowIcon/>
                                    <span>{resolvedSelection.needsTarget ? 'Pick a model' : 'Pick another model'}</span>
                                </button>
                            )}
                            <button
                                type='button'
                                className={canPickTarget ? 'button stroke gray editor-icon-btn' : 'button fill blue editor-icon-btn'}
                                onClick={onClose}
                            >
                                <BackIcon/>
                                <span>Back to models</span>
                            </button>
                        </div>
                    </div>
                </div>
            </BorderLayout>
        )
    }

    const handleResetSplit = () => {
        setSplitRatio(0.5)
    }

    const hueA = versionColors[versionA.versionId] ?? 240
    const hueB = versionColors[versionB.versionId] ?? 240
    const isComparingModels = Boolean(
        isUvrLoading
        || treeModelsLoading
        || !loadedModels.model
        || !loadedModels.compareModel
    )

    const rawSyncNotice = effectiveSelection?.notice
        ? formatSyncNotice(
            effectiveSelection.notice,
            effectiveSelection.notice.side === 'a' ? tagB : tagA
        )
        : null
    const baseNoticeA = effectiveSelection?.notice?.side === 'a' && rawSyncNotice
        ? rawSyncNotice
        : (followNotice?.side === 'a' ? followNotice.text : null)
    const baseNoticeB = effectiveSelection?.notice?.side === 'b' && rawSyncNotice
        ? rawSyncNotice
        : (followNotice?.side === 'b' ? followNotice.text : null)

    let displayNoticeA = baseNoticeA
    let displayNoticeB = baseNoticeB
    if (isCompact) {
        if (leftOpen && !rightOpen && !displayNoticeA && baseNoticeB) {
            displayNoticeA = `${tagB}: ${baseNoticeB}`
        } else if (rightOpen && !leftOpen && !displayNoticeB && baseNoticeA) {
            displayNoticeB = `${tagA}: ${baseNoticeA}`
        }
    }

    const resetNoticeForA = (hasOptionsA || !hasOptionsB)
        ? (effectiveSelection?.resetNotice ?? null)
        : null
    const resetNoticeForB = (!hasOptionsA && hasOptionsB)
        ? (effectiveSelection?.resetNotice ?? null)
        : null

    const syncDisabledTitle = !hasOptionsA && !hasOptionsB
        ? 'No choices to link'
        : (!hasOptionsA
            ? `${tagA} has no choices to link`
            : (!hasOptionsB ? `${tagB} has no choices to link` : undefined))

    const leftSidebar = (
        <SignatureSidebar
            side='left'
            mode='docked'
            size='standard'
            open={leftOpen}
            keepMounted
            ariaLabel={`Model tree ${tagA} sidebar`}
            title={(
                <span
                    className='badge version-badge'
                    style={{ backgroundColor: hsl(hueA) }}
                >
                    {tagA}
                </span>
            )}
            titleTag='h3'
            expanded={!isCompact && leftExpanded}
            onExpandToggle={() => setLeftExpanded(prev => !prev)}
            onClose={() => setLeftOpen(false)}
            closeLabel={`Close ${tagA} model tree`}
            closeTitle={`Close ${tagA} model tree`}
            subHeader={(
                <CompareModelTreeHeader
                    versionLabel={tagA}
                    otherVersionLabel={tagB}
                    hasOptions={hasOptionsA}
                    bothHaveOptions={bothHaveOptions}
                    linked={effectiveSelection?.linked ?? true}
                    variants={variantsA}
                    selectedVariantId={effectiveSelection?.a.matchingVariantId ?? null}
                    activeViewMode={activeViewMode}
                    onSelectVariant={id => effectiveSelection?.selectVariant('a', id)}
                    onSelectViewMode={nextMode => effectiveSelection?.setMode(nextMode)}
                    diffSummary={diffSummaryA}
                    isLoadingModels={isComparingModels}
                    isCollageMode={isCollageMode}
                    onStepNextDiff={() => handleStepNextDiff('a')}
                    onRevealHiddenChange={() => {
                        effectiveSelection?.nextUnreachableChange('a')
                    }}
                    syncNotice={displayNoticeA}
                    resetNotice={resetNoticeForA}
                    onDismissResetNotice={() => effectiveSelection?.dismissResetNotice()}
                />
            )}
            bodyScrollable={false}
            bodyClassName='compare-tree-sidebar-shell-body'
        >
            {renderModelTree ? renderModelTree({
                side: 'a',
                version: versionA,
                otherVersion: versionB,
                treeModel: treeModelA,
                model: loadedModels.model,
                diffResult,
                selectedTreePaths: selectedTreePathsA,
                initialExpandedPaths: initialExpandedPathsA,
                visibleTreePaths: visibleTreePathsA,
                isCollageMode,
                isAllMode,
                hasOptions: hasOptionsA,
                dualSelection: effectiveSelection,
                onTreeObjectClick: object => handleTreeObjectClick('a', object)
            }) : (
                <CompareModelTreeBody
                    versionLabel={tagA}
                    treeModel={treeModelA}
                    hasOptions={hasOptionsA && !isCollageMode}
                    selectedTreePaths={selectedTreePathsA}
                    initialExpandedPaths={initialExpandedPathsA}
                    visiblePaths={visibleTreePathsA}
                    emptyFilteredMessage={diffSummaryA.hiddenInOtherOptions > 0 ? 'No differences in this selection' : 'No differences'}
                    rowDecorator={rowDecoratorA}
                    uvrVariantSelectionDisabledReason={isAllMode ? ALL_MODE_DISABLED_REASON : undefined}
                    selectedFeatureIds={isAllMode ? allFeatureIdsA : effectiveSelection?.a.featureIds}
                    activeFeatureIds={isAllMode ? allFeatureIdsA : validationA?.activeFeatureIds}
                    onToggleFeature={id => effectiveSelection?.toggleFeature('a', id)}
                    onActivateFeatures={ids => effectiveSelection?.activateFeatures('a', ids)}
                    constraintViolations={!isAllMode && !isCollageMode ? validationA?.violations : undefined}
                    onTreeObjectClick={object => handleTreeObjectClick('a', object)}
                />
            )}
        </SignatureSidebar>
    )

    const rightSidebar = (
        <SignatureSidebar
            side='right'
            mode='docked'
            size='standard'
            open={rightOpen}
            keepMounted
            ariaLabel={`Model tree ${tagB} sidebar`}
            title={(
                <span
                    className='badge version-badge'
                    style={{ backgroundColor: hsl(hueB) }}
                >
                    {tagB}
                </span>
            )}
            titleTag='h3'
            expanded={!isCompact && rightExpanded}
            onExpandToggle={() => setRightExpanded(prev => !prev)}
            onClose={() => setRightOpen(false)}
            closeLabel={`Close ${tagB} model tree`}
            closeTitle={`Close ${tagB} model tree`}
            subHeader={(
                <CompareModelTreeHeader
                    versionLabel={tagB}
                    otherVersionLabel={tagA}
                    hasOptions={hasOptionsB}
                    bothHaveOptions={bothHaveOptions}
                    linked={effectiveSelection?.linked ?? true}
                    variants={variantsB}
                    selectedVariantId={effectiveSelection?.b.matchingVariantId ?? null}
                    activeViewMode={activeViewMode}
                    onSelectVariant={id => effectiveSelection?.selectVariant('b', id)}
                    onSelectViewMode={nextMode => effectiveSelection?.setMode(nextMode)}
                    diffSummary={diffSummaryB}
                    isLoadingModels={isComparingModels}
                    isCollageMode={isCollageMode}
                    onStepNextDiff={() => handleStepNextDiff('b')}
                    onRevealHiddenChange={() => {
                        effectiveSelection?.nextUnreachableChange('b')
                    }}
                    syncNotice={displayNoticeB}
                    resetNotice={resetNoticeForB}
                    onDismissResetNotice={() => effectiveSelection?.dismissResetNotice()}
                />
            )}
            bodyScrollable={false}
            bodyClassName='compare-tree-sidebar-shell-body'
        >
            {renderModelTree ? renderModelTree({
                side: 'b',
                version: versionB,
                otherVersion: versionA,
                treeModel: treeModelB,
                model: loadedModels.compareModel,
                diffResult,
                selectedTreePaths: selectedTreePathsB,
                initialExpandedPaths: initialExpandedPathsB,
                visibleTreePaths: visibleTreePathsB,
                isCollageMode,
                isAllMode,
                hasOptions: hasOptionsB,
                dualSelection: effectiveSelection,
                onTreeObjectClick: object => handleTreeObjectClick('b', object)
            }) : (
                <CompareModelTreeBody
                    versionLabel={tagB}
                    treeModel={treeModelB}
                    hasOptions={hasOptionsB && !isCollageMode}
                    selectedTreePaths={selectedTreePathsB}
                    initialExpandedPaths={initialExpandedPathsB}
                    visiblePaths={visibleTreePathsB}
                    emptyFilteredMessage={diffSummaryB.hiddenInOtherOptions > 0 ? 'No differences in this selection' : 'No differences'}
                    rowDecorator={rowDecoratorB}
                    uvrVariantSelectionDisabledReason={isAllMode ? ALL_MODE_DISABLED_REASON : undefined}
                    selectedFeatureIds={isAllMode ? allFeatureIdsB : effectiveSelection?.b.featureIds}
                    activeFeatureIds={isAllMode ? allFeatureIdsB : validationB?.activeFeatureIds}
                    onToggleFeature={id => effectiveSelection?.toggleFeature('b', id)}
                    onActivateFeatures={ids => effectiveSelection?.activateFeatures('b', ids)}
                    constraintViolations={!isAllMode && !isCollageMode ? validationB?.violations : undefined}
                    onTreeObjectClick={object => handleTreeObjectClick('b', object)}
                />
            )}
        </SignatureSidebar>
    )

    const bottomBar = (
        <Toolbar embedded={true} label='Compare bottom toolbar'>
            <ToolbarGroup className='border-layout-bottom-group' label={`${tagA} model tree toggle`}>
                <button
                    type='button'
                    className={`border-layout-toggle-btn${leftOpen ? ' active' : ''}`}
                    aria-expanded={leftOpen}
                    onClick={handleToggleLeft}
                    title={`Toggle ${tagA} model tree`}
                >
                    <TreeIcon/>
                    <span>{tagA}</span>
                </button>
            </ToolbarGroup>

            <ToolbarSpacer/>

            <ToolbarGroup className='border-layout-bottom-group compare-split-controls' label='Comparison split controls'>
                <span
                    className='badge version-badge'
                    style={{ backgroundColor: hsl(hueA) }}
                >
                    {tagA}
                </span>
                <input
                    type='range'
                    min={5}
                    max={95}
                    aria-label={`3D split slider between ${tagA} and ${tagB}`}
                    value={Math.round(splitRatio * 100)}
                    onChange={event => setSplitRatio(clampSplitRatio(Number(event.currentTarget.value) / 100))}
                />
                <CompareSyncToggle
                    linked={effectiveSelection?.linked ?? true}
                    disabled={!bothHaveOptions}
                    disabledTitle={syncDisabledTitle}
                    labelA={tagA}
                    labelB={tagB}
                    gaps={effectiveSelection?.gaps ?? []}
                    onToggle={() => effectiveSelection?.setLinked(!(effectiveSelection?.linked ?? true))}
                />
                <span
                    className='badge version-badge'
                    style={{ backgroundColor: hsl(hueB) }}
                >
                    {tagB}
                </span>
                <button
                    type='button'
                    className='compare-toolbar-btn'
                    onClick={handleResetSplit}
                    title='Reset split to 50%'
                >
                    50%
                </button>
            </ToolbarGroup>

            <ToolbarSpacer/>

            <ToolbarGroup className='border-layout-bottom-group' label={`${tagB} model tree toggle`}>
                <button
                    type='button'
                    className={`border-layout-toggle-btn${rightOpen ? ' active' : ''}`}
                    aria-expanded={rightOpen}
                    onClick={handleToggleRight}
                    title={`Toggle ${tagB} model tree`}
                >
                    <TreeIcon/>
                    <span>{tagB}</span>
                </button>
            </ToolbarGroup>
        </Toolbar>
    )

    return (
        <BorderLayout
            className='product-version-compare'
            bottomClassName='compare-bottom-bar'
            bottomAriaLabel='Compare bottom toolbar'
            leftAriaLabel={`${tagA} sidebar container`}
            rightAriaLabel={`${tagB} sidebar container`}
            centerAriaLabel='3D split comparison viewport'
            bottomBar={bottomBar}
            leftSidebar={leftSidebar}
            rightSidebar={rightSidebar}
            leftOpen={leftOpen}
            rightOpen={rightOpen}
            leftExpanded={!isCompact && leftExpanded}
            rightExpanded={!isCompact && rightExpanded}
            isCompact={isCompact}
            onBackdropClick={handleCloseOverlays}
            overlay={(
                <ProductVersionCompareModal
                    isOpen={effectiveTargetPickerOpen}
                    sourceVersion={versionA}
                    defaultTargetId={versionB.versionId}
                    versions={visibleVersions}
                    onConfirm={(source, target) => {
                        closeTargetPicker()
                        onSelectVersionPair?.(source, target)
                    }}
                    onClose={closeTargetPicker}
                />
            )}
        >
            <Toolbar
                label='3D display mode toolbar'
                compact={isCompact}
                className='compare-viewport-topbar'
            >
                <ToolbarSpacer/>
                <SignatureTabs
                    idPrefix='compare-display-mode'
                    mode='filter'
                    variant='segmented'
                    size='sm'
                    ariaLabel='3D display mode'
                    items={COMPARE_DISPLAY_MODE_ITEMS}
                    activeId={displayMode}
                    onChange={id => setDisplayMode(id as CompareDisplayMode)}
                    className='compare-display-mode-tabs'
                    tabClassName='compare-toolbar-btn'
                    activeTabClassName='active'
                />
                <ToolbarSpacer/>
            </Toolbar>
            <div className='compare-viewport'>
                {renderViewport ? (
                    renderViewport({
                        versionA,
                        versionB,
                        splitRatio,
                        compareDisplayMode: displayMode,
                        compareRoleMap: compareRoleMaps.roleMapA,
                        compareCompareRoleMap: compareRoleMaps.roleMapB,
                        variantSelection: hasOptions ? effectiveSelection?.a.variantSelection : undefined,
                        compareVariantSelection: hasOptions ? effectiveSelection?.b.variantSelection : undefined,
                        selected: selectedPathsA,
                        compareSelected: selectedPathsB,
                        isUvrLoading,
                        onModelsLoaded: handleModelsLoaded
                    })
                ) : (
                    <div className='compare-viewport-placeholder'/>
                )}
                <div ref={splitStageRef} className='version-split-stage'>
                    <div
                        role='slider'
                        tabIndex={0}
                        aria-label='3D split comparison divider'
                        aria-valuemin={5}
                        aria-valuemax={95}
                        aria-valuenow={Math.round(splitRatio * 100)}
                        className={`version-split-divider${isDraggingSplit ? ' dragging' : ''}`}
                        style={{ left: `${splitRatio * 100}%` }}
                        onPointerDown={event => {
                            event.stopPropagation()
                            event.preventDefault()
                            setIsDraggingSplit(true)
                            updateSplitFromClientX(event.clientX)
                        }}
                        onKeyDown={event => {
                            if (event.key === 'ArrowLeft') {
                                event.preventDefault()
                                setSplitRatio(prev => clampSplitRatio(prev - 0.05))
                            } else if (event.key === 'ArrowRight') {
                                event.preventDefault()
                                setSplitRatio(prev => clampSplitRatio(prev + 0.05))
                            }
                        }}
                    >
                        <span className='version-split-handle' aria-hidden='true'>⇄</span>
                    </div>
                </div>
            </div>
        </BorderLayout>
    )
}
