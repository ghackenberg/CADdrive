import * as React from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { Group, Mesh } from 'three'

import { VersionRead } from 'productboard-common'
import { canonicalizeUvrId } from 'productboard-ldraw'

import { ProductVersionCompareModal } from './ProductVersionCompareModal'
import {
    formatVersionTag,
    hsl,
    orderVersionsChronological
} from './ProductVersionContent'
import {
    CompareSelectionMode,
    CompareUrlSelectionResult,
    getCompareCandidateNotice,
    parseCompareVersionIds,
    resolveCompareUrlSelection,
    toVariantSelection
} from '../../functions/compareHelpers'
import {
    BASIC_PARTS_OPTION_ID,
    buildCompareOptionTree,
    buildUnionUvrModel,
    CompareUvrInput,
    computeOptionChangeMap,
    listUnreachableChanges,
    normalizeCanonicalFeatureIds,
    pickChangesFirstSelection,
    toCompareUvrModel,
    UnreachableChange,
    validateCompareSelection,
    VariantSelection
} from '../../functions/compareVariants'
import { formatDateHourMinute } from '../../functions/time'
import { computeColor } from '../../functions/tree'
import {
    activateUvrFeatureSelection,
    sameFeatureSet,
    toggleUvrFeatureSelection
} from '../../functions/uvrStudioHelpers'
import { useUsersMap } from '../../hooks/map'
import { UseCompareSelectionResult } from '../../hooks/useCompareSelection'
import { CompareOptionsPanel } from '../compare/CompareOptionsPanel'
import { BackIcon, PartIcon, ShowIcon, VariantsIcon } from '../icons/EditorIcons'
import { BorderLayout } from '../layout/BorderLayout'
import { SignatureSidebar } from '../layout/SignatureSidebar'
import { Toolbar, ToolbarGroup, ToolbarSpacer } from '../toolbar/Toolbar'
import { ProductUserName } from '../values/ProductUserName'
import { ProductUserPicture } from '../values/ProductUserPicture'
import { ModelTreeDiff } from '../widgets/ModelTreeDiff'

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

interface LocalSelectionState {
    mode: CompareSelectionMode
    variantId?: string
    featureIds: string[]
}

function useLocalFallbackCompareSelection(
    pairKey: string,
    uvrA: CompareUvrInput,
    uvrB: CompareUvrInput,
    enabled: boolean
): UseCompareSelectionResult | undefined {
    const uvrAObj = useMemo(() => (enabled ? toCompareUvrModel(uvrA) : null), [enabled, uvrA])
    const uvrBObj = useMemo(() => (enabled ? toCompareUvrModel(uvrB) : null), [enabled, uvrB])
    const hasOptionsA = Boolean(uvrAObj?.isUvrModel)
    const hasOptionsB = Boolean(uvrBObj?.isUvrModel)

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

    const [localState, setLocalState] = useState<LocalSelectionState>({
        mode: 'changes-first',
        featureIds: []
    })
    const prevPairKeyRef = useRef(pairKey)
    const lastSteppedFeatureIdRef = useRef<string | null>(null)

    useEffect(() => {
        if (prevPairKeyRef.current !== pairKey) {
            prevPairKeyRef.current = pairKey
            lastSteppedFeatureIdRef.current = null
            setLocalState({ mode: 'changes-first', featureIds: [] })
        }
    }, [pairKey])

    const selectedFeatureIds = useMemo(() => {
        if (localState.mode === 'all' || localState.mode === 'collage') {
            return []
        }
        if (localState.mode === 'changes-first') {
            return changesFirstFeatureIds
        }
        if (localState.mode === 'variant') {
            if (localState.featureIds.length > 0) {
                return localState.featureIds
            }
            if (localState.variantId) {
                const canonVariant = canonicalizeUvrId(localState.variantId) || localState.variantId
                const cfg = configurations.find(c => (canonicalizeUvrId(c.id) || c.id) === canonVariant)
                if (cfg) {
                    return normalizeCanonicalFeatureIds(cfg.requiredFeatures)
                }
            }
            return []
        }
        return normalizeCanonicalFeatureIds(localState.featureIds)
    }, [changesFirstFeatureIds, configurations, localState])

    const matchingVariantId = useMemo(() => {
        if (localState.mode === 'all' || localState.mode === 'collage') {
            return null
        }
        if (localState.mode === 'variant' && localState.variantId) {
            const canonVariant = canonicalizeUvrId(localState.variantId) || localState.variantId
            const cfg = configurations.find(c => (canonicalizeUvrId(c.id) || c.id) === canonVariant)
            if (cfg && sameFeatureSet(cfg.requiredFeatures, selectedFeatureIds)) {
                return canonicalizeUvrId(cfg.id) || cfg.id
            }
        }
        const match = configurations.find(cfg => sameFeatureSet(cfg.requiredFeatures, selectedFeatureIds))
        return match ? (canonicalizeUvrId(match.id) || match.id) : null
    }, [configurations, localState.mode, localState.variantId, selectedFeatureIds])

    const variantSelection = useMemo(
        () => toVariantSelection(localState.mode, selectedFeatureIds),
        [localState.mode, selectedFeatureIds]
    )

    const unreachableChanges = useMemo(() => {
        if (localState.mode === 'all' || localState.mode === 'collage') {
            return []
        }
        return listUnreachableChanges(uvrAObj, uvrBObj, changeMap, selectedFeatureIds)
    }, [changeMap, localState.mode, selectedFeatureIds, uvrAObj, uvrBObj])

    const violations = useMemo(() => {
        if (localState.mode === 'all' || localState.mode === 'collage') {
            return []
        }
        return validateCompareSelection(uvrAObj, uvrBObj, selectedFeatureIds).violations
    }, [localState.mode, selectedFeatureIds, uvrAObj, uvrBObj])

    const resetToChangesFirst = useCallback(() => {
        lastSteppedFeatureIdRef.current = null
        setLocalState({ mode: 'changes-first', featureIds: [] })
    }, [])

    const selectVariant = useCallback((variantId: string) => {
        const canon = canonicalizeUvrId(variantId) || variantId
        const cfg = configurations.find(c => (canonicalizeUvrId(c.id) || c.id) === canon)
        if (!cfg) {
            return
        }
        const canonicalId = canonicalizeUvrId(cfg.id) || cfg.id
        setLocalState({
            mode: 'variant',
            variantId: canonicalId,
            featureIds: normalizeCanonicalFeatureIds(cfg.requiredFeatures)
        })
    }, [configurations])

    const setSelectedFeatures = useCallback((featureIds: readonly string[]) => {
        const normalized = normalizeCanonicalFeatureIds(featureIds)
        const filtered = unionUvr.isUvrModel
            ? normalized.filter(fid => Boolean(unionUvr.features[fid]))
            : normalized
        setLocalState({ mode: 'options', featureIds: filtered })
    }, [unionUvr])

    const setMode = useCallback((nextMode: CompareSelectionMode) => {
        if (nextMode === 'all') {
            setLocalState({ mode: 'all', featureIds: [] })
            return
        }
        if (nextMode === 'collage') {
            setLocalState({ mode: 'collage', featureIds: [] })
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
        const seedFeatures = (localState.mode === 'all' || localState.mode === 'collage')
            ? changesFirstFeatureIds
            : selectedFeatureIds
        setSelectedFeatures(seedFeatures)
    }, [
        changesFirstFeatureIds,
        configurations,
        localState.mode,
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
        const baseSelection = (localState.mode === 'all' || localState.mode === 'collage')
            ? changesFirstFeatureIds
            : selectedFeatureIds
        const nextFeatures = normalizeCanonicalFeatureIds(
            toggleUvrFeatureSelection(unionUvr, baseSelection, canonId)
        )
        setLocalState({ mode: 'options', featureIds: nextFeatures })
    }, [changesFirstFeatureIds, localState.mode, selectedFeatureIds, unionUvr])

    const revealOption = useCallback((featureId: string) => {
        const canonId = canonicalizeUvrId(featureId) || featureId
        if (!canonId || canonId === BASIC_PARTS_OPTION_ID || !unionUvr.features[canonId]) {
            return
        }
        const baseSelection = (localState.mode === 'all' || localState.mode === 'collage')
            ? changesFirstFeatureIds
            : selectedFeatureIds
        const nextFeatures = normalizeCanonicalFeatureIds(
            activateUvrFeatureSelection(unionUvr, baseSelection, canonId)
        )
        setLocalState({ mode: 'options', featureIds: nextFeatures })
    }, [changesFirstFeatureIds, localState.mode, selectedFeatureIds, unionUvr])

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
        // Local router-less fallback has no query notice
    }, [])

    if (!enabled) {
        return undefined
    }

    return {
        pairKey,
        mode: localState.mode,
        optionTree,
        changeMap,
        unionUvr,
        configurations,
        changesFirstFeatureIds,
        selectedFeatureIds,
        matchingVariantId,
        variantSelection,
        immediateVariantSelection: variantSelection,
        unreachableChanges,
        violations,
        resetNotice: null,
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

export interface ProductVersionCompareContentProps {
    productId: string
    versionIdParam?: string
    versions: VersionRead[]
    selection?: CompareUrlSelectionResult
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
        variantSelection?: VariantSelection
        isUvrLoading?: boolean
        onModelsLoaded: (models: { model?: Group; compareModel?: Group }) => void
    }) => React.ReactNode
    initialModels?: { model?: Group; compareModel?: Group }
    renderModelTreeDiff?: (params: {
        modelA?: Group
        modelB?: Group
        versionA: VersionRead
        versionB: VersionRead
        unreachableChanges?: UnreachableChange[]
        onRevealOption?: (featureId: string) => void
    }) => React.ReactNode
    onSelectVersionPair?: (versionA: VersionRead, versionB: VersionRead) => void
    onClose: () => void
}

export const ProductVersionCompareContent: React.FC<ProductVersionCompareContentProps> = ({
    productId,
    versionIdParam,
    versions,
    selection,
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
    renderModelTreeDiff,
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
    const userIds = useMemo(
        () => [versionA?.userId, versionB?.userId].filter((id): id is string => Boolean(id)),
        [versionA?.userId, versionB?.userId]
    )
    const usersById = useUsersMap(userIds)
    const pairKey = `${versionA?.versionId ?? ''}+${versionB?.versionId ?? ''}`
    const fallbackSelection = useLocalFallbackCompareSelection(
        pairKey,
        uvrA,
        uvrB,
        !compareSelection && Boolean(uvrA || uvrB)
    )
    const effectiveSelection = compareSelection ?? fallbackSelection
    const hasOptions = Boolean(
        effectiveSelection && (effectiveSelection.hasOptionsA || effectiveSelection.hasOptionsB)
    )
    const prevPairKeyRef = useRef(pairKey)
    const splitStageRef = useRef<HTMLDivElement | null>(null)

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
        }
    }, [pairKey])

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

    const handleSwap = () => {
        onSelectVersionPair?.(versionB, versionA)
    }

    const handleResetSplit = () => {
        setSplitRatio(0.5)
    }

    const hueA = versionColors[versionA.versionId] ?? 240
    const hueB = versionColors[versionB.versionId] ?? 240
    const crossTypeNotice = getCompareCandidateNotice(versionA, versionB)

    const leftSidebar = hasOptions && effectiveSelection ? (
        <SignatureSidebar
            side='left'
            mode='docked'
            size='standard'
            open={leftOpen}
            keepMounted
            ariaLabel='Options'
            title='Options'
            titleTag='h3'
            expanded={!isCompact && leftExpanded}
            onExpandToggle={() => setLeftExpanded(prev => !prev)}
            onClose={() => setLeftOpen(false)}
            closeLabel='Close Options sidebar'
            closeTitle='Close Options sidebar'
            bodyScrollable={false}
            bodyClassName='compare-options-sidebar-body'
        >
            <CompareOptionsPanel
                labelA={formatVersionTag(versionA)}
                labelB={formatVersionTag(versionB)}
                hasOptionsA={effectiveSelection.hasOptionsA}
                hasOptionsB={effectiveSelection.hasOptionsB}
                selection={effectiveSelection}
            />
        </SignatureSidebar>
    ) : undefined

    const rightSidebar = (
        <SignatureSidebar
            side='right'
            mode='docked'
            size='standard'
            open={rightOpen}
            keepMounted
            ariaLabel='Changes'
            title='Changes'
            titleTag='h3'
            expanded={!isCompact && rightExpanded}
            onExpandToggle={() => setRightExpanded(prev => !prev)}
            onClose={() => setRightOpen(false)}
            closeLabel='Close Changes sidebar'
            closeTitle='Close Changes sidebar'
            bodyScrollable={false}
            bodyClassName='compare-details-body'
        >
            {renderModelTreeDiff ? (
                renderModelTreeDiff({
                    modelA: loadedModels.model,
                    modelB: loadedModels.compareModel,
                    versionA,
                    versionB,
                    unreachableChanges: hasOptions ? effectiveSelection?.unreachableChanges : undefined,
                    onRevealOption: hasOptions ? effectiveSelection?.revealOption : undefined
                })
            ) : (
                <ModelTreeDiff
                    modelA={loadedModels.model}
                    modelB={loadedModels.compareModel}
                    versionA={versionA}
                    versionB={versionB}
                    unreachableChanges={hasOptions ? effectiveSelection?.unreachableChanges : undefined}
                    onRevealOption={hasOptions ? effectiveSelection?.revealOption : undefined}
                />
            )}
        </SignatureSidebar>
    )

    const bottomBar = (
        <Toolbar embedded={true} label='Compare bottom toolbar'>
            {hasOptions && (
                <ToolbarGroup className='border-layout-bottom-group' label='Options sidebar toggle'>
                    <button
                        type='button'
                        className={`border-layout-toggle-btn${leftOpen ? ' active' : ''}`}
                        aria-expanded={leftOpen}
                        onClick={handleToggleLeft}
                        title='Toggle Options sidebar'
                    >
                        <VariantsIcon/>
                        <span>Options</span>
                    </button>
                </ToolbarGroup>
            )}

            <ToolbarSpacer/>

            <ToolbarGroup className='border-layout-bottom-group compare-split-controls' label='Comparison split controls'>
                <span
                    className='badge version-badge'
                    style={{ backgroundColor: hsl(hueA) }}
                >
                    {formatVersionTag(versionA)}
                </span>
                <input
                    type='range'
                    min={5}
                    max={95}
                    aria-label={`3D split slider between ${formatVersionTag(versionA)} and ${formatVersionTag(versionB)}`}
                    value={Math.round(splitRatio * 100)}
                    onChange={event => setSplitRatio(clampSplitRatio(Number(event.currentTarget.value) / 100))}
                />
                <span
                    className='badge version-badge'
                    style={{ backgroundColor: hsl(hueB) }}
                >
                    {formatVersionTag(versionB)}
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

            <ToolbarGroup className='border-layout-bottom-group' label='Changes sidebar toggle'>
                <button
                    type='button'
                    className={`border-layout-toggle-btn${rightOpen ? ' active' : ''}`}
                    aria-expanded={rightOpen}
                    onClick={handleToggleRight}
                    title='Toggle Changes sidebar'
                >
                    <PartIcon/>
                    <span>Changes</span>
                </button>
            </ToolbarGroup>
        </Toolbar>
    )

    return (
        <BorderLayout
            className='product-version-compare'
            bottomClassName='compare-bottom-bar'
            bottomAriaLabel='Compare bottom toolbar'
            leftAriaLabel='Options sidebar'
            rightAriaLabel='Changes sidebar'
            centerAriaLabel='3D split comparison viewport'
            bottomBar={bottomBar}
            leftSidebar={leftSidebar}
            rightSidebar={rightSidebar}
            leftOpen={hasOptions ? leftOpen : false}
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
            <div className='compare-context-bar' role='region' aria-label='Compared models'>
                <div className='compare-context-models'>
                    <div
                        className='compare-context-model is-source'
                        title={versionA.description || formatVersionTag(versionA)}
                    >
                        <span
                            className='badge version-badge'
                            style={{ backgroundColor: hsl(hueA) }}
                        >
                            {formatVersionTag(versionA)}
                        </span>
                        <span className='compare-context-role'>Your model</span>
                        <span className='compare-context-meta'>
                            <ProductUserPicture
                                userId={versionA.userId}
                                productId={productId}
                                user={usersById[versionA.userId]}
                                class='icon small round middle'
                            />
                            <ProductUserName
                                userId={versionA.userId}
                                productId={productId}
                            />
                            <span className='compare-context-sep' aria-hidden='true'>·</span>
                            <span className='compare-context-time'>
                                {formatDateHourMinute(new Date(versionA.created))}
                            </span>
                        </span>
                    </div>

                    <span className='compare-context-vs' aria-hidden='true'>⇄</span>

                    <div
                        className='compare-context-model is-target'
                        title={versionB.description || formatVersionTag(versionB)}
                    >
                        <span
                            className='badge version-badge'
                            style={{ backgroundColor: hsl(hueB) }}
                        >
                            {formatVersionTag(versionB)}
                        </span>
                        <span className='compare-context-role'>Compared with</span>
                        <span className='compare-context-meta'>
                            <ProductUserPicture
                                userId={versionB.userId}
                                productId={productId}
                                user={usersById[versionB.userId]}
                                class='icon small round middle'
                            />
                            <ProductUserName
                                userId={versionB.userId}
                                productId={productId}
                            />
                            <span className='compare-context-sep' aria-hidden='true'>·</span>
                            <span className='compare-context-time'>
                                {formatDateHourMinute(new Date(versionB.created))}
                            </span>
                        </span>
                    </div>

                    {crossTypeNotice && (
                        <span className='compare-context-notice' role='note'>
                            {crossTypeNotice}
                        </span>
                    )}
                </div>

                <div className='compare-context-actions'>
                    <button
                        type='button'
                        className='compare-toolbar-btn'
                        onClick={openTargetPicker}
                    >
                        Change...
                    </button>
                    <button
                        type='button'
                        className='compare-toolbar-btn'
                        onClick={handleSwap}
                        title='Swap Your model and Compared with'
                    >
                        Swap sides
                    </button>
                </div>
            </div>

            <div className='compare-viewport'>
                {renderViewport ? (
                    renderViewport({
                        versionA,
                        versionB,
                        splitRatio,
                        variantSelection: hasOptions ? effectiveSelection?.variantSelection : undefined,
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
