import * as React from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'

import { Group, Object3D } from 'three'

import { VersionRead } from 'productboard-common'
import {
    canonicalizeUvrId,
    deriveUvrVariant,
    findVersionForOperation,
    getVersionColorHSL,
    isEditableModelObject,
    normalizeCustomLDrawModel,
    toDocumentPartId,
    validateUvrSelection
} from 'productboard-ldraw'

import { formatVersionTag } from './ProductVersionContent'
import { ProductVersionMergeModal } from './ProductVersionMergeModal'
import { useOptionalHeaderWorkbench } from '../../contexts/HeaderWorkbench'
import { normalizeCanonicalFeatureIds, toCompareUvrModel } from '../../functions/compareVariants'
import { collectObjectPathsByIds, serializeCustomLDrawGroup } from '../../functions/editor'
import {
    buildMergeSides,
    formatVersionSemVerLabel,
    MergeReferenceKey,
    MergeUrlSelectionResult,
    mergeUvrMetadataIntoDocument,
    resolveMergeOperationOrigin
} from '../../functions/mergeHelpers'
import { isGroupNode, resolveUvrTierInfo } from '../../functions/modelNodeKind'
import { CompareDisplayMode } from '../../functions/modelTreeDiff'
import { humanizeUvrIdentifier } from '../../functions/plainLabels'
import { formatSemVer } from '../../functions/semver'
import {
    activateUvrFeatureSelection,
    applyUvrVisibilityFilter,
    defaultFeatureSelection,
    findMatchingUvrConfigurationId,
    toggleUvrFeatureSelection
} from '../../functions/uvrStudioHelpers'
import { findConfigurationById } from '../../hooks/useCompareSelection'
import { MergeSessionActions, MergeSessionState } from '../../hooks/useMergeSession'
import { CompareModelTreeBody, CompareModelTreeHeader } from '../compare/CompareModelTreePanel'
import { NamedVariantOptionItem } from '../compare/NamedVariantSelect'
import {
    AbortIcon,
    BackIcon,
    ChevronDownIcon,
    ChevronUpIcon,
    ConflictIcon,
    HistoryIcon,
    LockIcon,
    MergeIcon,
    RedoIcon,
    SaveIcon,
    TreeIcon,
    UndoIcon
} from '../icons/EditorIcons'
import { BorderLayout } from '../layout/BorderLayout'
import { SignatureSidebar } from '../layout/SignatureSidebar'
import { MergeStepCard } from '../merge/MergeCards'
import { SignatureTabItem, SignatureTabs } from '../tabs/SignatureTabs'
import { Toolbar, ToolbarButton, ToolbarGroup, ToolbarSeparator, ToolbarSpacer } from '../toolbar/Toolbar'
import { ModelGraphRowDecoration, ModelGraphRowDecorationContext } from '../widgets/ModelGraph'

export type MergePeekKey = 'new' | 'start' | string
export type MergeColorMode = 'origin' | 'real'

export interface MergeViewportParams {
    peek: MergePeekKey
    displayMode: CompareDisplayMode
    colorMode: MergeColorMode
    visibilityTick?: number
}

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

export interface ProductVersionMergeContentProps {
    productId: string
    versions: VersionRead[]
    isCompact: boolean
    selection: MergeUrlSelectionResult
    session?: MergeSessionState
    actions: MergeSessionActions
    initialShowAllSteps?: boolean
    initialPeek?: MergePeekKey
    initialDisplayMode?: CompareDisplayMode
    initialWholeModelDiffOpen?: boolean
    initialSearch?: string
    referenceKey?: MergeReferenceKey
    onReferenceKeyChange?: (key: MergeReferenceKey) => void
    onReferenceNeededChange?: (needed: boolean) => void
    initialModels?: { result?: Group; reference?: Group }
    resultModel?: Group
    referenceModel?: Group
    renderViewport?: (params: MergeViewportParams) => React.ReactNode
    renderModelTreeDiff?: (params: { modelA?: Group; modelB?: Group; labelA: string; labelB: string }) => React.ReactNode
    targetPickerOpen?: boolean
    onOpenTargetPicker?: () => void
    onCloseTargetPicker?: () => void
    onSelectTarget?: (source: VersionRead, target: VersionRead) => void
    onRequestSave: () => void
    onResetCamera?: () => void
    onLeave: () => void
    overlay?: React.ReactNode
}

export const ProductVersionMergeContent: React.FC<ProductVersionMergeContentProps> = ({
    versions,
    isCompact,
    selection,
    session,
    actions,
    initialShowAllSteps = false,
    initialPeek = 'new',
    initialDisplayMode = 'transparent',
    initialWholeModelDiffOpen = false,
    initialSearch = '',
    onReferenceKeyChange,
    onReferenceNeededChange,
    initialModels,
    resultModel,
    referenceModel,
    renderViewport,
    renderModelTreeDiff,
    targetPickerOpen,
    onOpenTargetPicker,
    onCloseTargetPicker,
    onSelectTarget,
    onRequestSave,
    onResetCamera,
    onLeave,
    overlay
}) => {
    const visibleVersions = useMemo(
        () => versions.filter(v => !v.deleted),
        [versions]
    )

    const [leftOpen, setLeftOpen] = useState<boolean>(() => !isCompact)
    const [rightOpen, setRightOpen] = useState<boolean>(() => !isCompact)
    const [leftExpanded, setLeftExpanded] = useState<boolean>(false)
    const [rightExpanded, setRightExpanded] = useState<boolean>(false)
    const [displayMode, setDisplayMode] = useState<CompareDisplayMode>(initialDisplayMode)
    const [expandedBaseGroups, setExpandedBaseGroups] = useState<Record<string, boolean>>({})
    const [collapsedBranchRuns, setCollapsedBranchRuns] = useState<Record<string, boolean>>({})
    const [localTargetPickerOpen, setLocalTargetPickerOpen] = useState<boolean>(false)
    const [selectedFeatureIds, setSelectedFeatureIds] = useState<string[]>([])
    const [selectedTreePaths, setSelectedTreePaths] = useState<string[]>([])
    const [visibilityTick, setVisibilityTick] = useState<number>(0)
    void initialShowAllSteps
    void initialPeek
    void initialWholeModelDiffOpen
    void initialSearch
    void renderModelTreeDiff

    const plan = session?.plan ?? null
    const conflicts = useMemo(() => (plan ? plan.conflicts : []), [plan])
    const baseStepsWithIndex = useMemo(
        () => (plan ? plan.steps.map((step, stepIndex) => ({ step, stepIndex })).filter(entry => entry.step.isBase) : []),
        [plan]
    )
    const versionColors = session?.versionColors
    const baseVersionGroups = useMemo(() => {
        const groups: Array<{ key: string; versionLabel: string; description: string; color: string; entries: typeof baseStepsWithIndex }> = []
        const byKey = new Map<string, (typeof groups)[number]>()
        for (const entry of baseStepsWithIndex) {
            const label = formatVersionSemVerLabel(entry.step.operation.versionId, visibleVersions, 'Starting point')
            const key = entry.step.operation.versionId || label
            let group = byKey.get(key)
            if (!group) {
                const color = getVersionColorHSL(entry.step.operation.versionId, versionColors, visibleVersions)
                const matchedVersion = findVersionForOperation(entry.step.operation.versionId, visibleVersions)
                const description = (matchedVersion?.description || '').trim()
                group = { key, versionLabel: label, description, color, entries: [] }
                byKey.set(key, group)
                groups.push(group)
            }
            group.entries.push(entry)
        }
        return groups
    }, [baseStepsWithIndex, visibleVersions, versionColors])
    const branchStepsWithIndex = useMemo(
        () => (plan ? plan.steps.map((step, stepIndex) => ({ step, stepIndex })).filter(entry => !entry.step.isBase) : []),
        [plan]
    )
    void branchStepsWithIndex
    const saveGate = session?.saveGate ?? {
        allowed: false,
        totalConflicts: 0,
        reviewedConflicts: 0,
        openConflicts: 0,
        statusLabel: 'Loading...'
    }
    const partNameIndex = useMemo(
        () => session?.partNameIndex ?? new Map<string, string>(),
        [session?.partNameIndex]
    )

    const effectiveResultModel = resultModel ?? initialModels?.result
    void referenceModel
    void initialModels?.reference
    void onResetCamera

    const sides = useMemo(
        () => buildMergeSides(selection.selectedVersions),
        [selection.selectedVersions]
    )
    const sideByVersionId = useMemo(
        () => new Map(sides.map(side => [side.versionId, side])),
        [sides]
    )
    const operationOrigins = useMemo(
        () => session?.operationOrigins ?? new Map<string, string>(),
        [session?.operationOrigins]
    )

    const partsTreeModel = useMemo(() => {
        if (!effectiveResultModel) {
            return undefined
        }
        const treeGroup = new Group()
        treeGroup.name = effectiveResultModel.name
        treeGroup.userData = effectiveResultModel.userData
        treeGroup.children = effectiveResultModel.children.filter(isEditableModelObject)
        return treeGroup
    }, [effectiveResultModel, session?.sceneTick])

    const initialFeatureExpandPaths = useMemo(() => {
        if (!partsTreeModel) {
            return []
        }
        const paths: string[] = []
        const visit = (node: Object3D, path: string, isRoot: boolean) => {
            const tierInfo = resolveUvrTierInfo(node, isRoot)
            if (!isRoot && tierInfo.tier === 'configuration') {
                return
            }
            if (!isRoot && tierInfo.tier === 'feature') {
                paths.push(path)
            }
            if (isGroupNode(node, isRoot)) {
                node.children.forEach((child, index) => {
                    if (child.name) {
                        visit(child, `${path}-${index}`, false)
                    }
                })
            }
        }
        visit(partsTreeModel, '0', true)
        return paths
    }, [partsTreeModel])

    const uvrModel = useMemo(() => {
        if (!effectiveResultModel) {
            return null
        }
        const liveDoc = normalizeCustomLDrawModel(serializeCustomLDrawGroup(effectiveResultModel))
        const refDocs = session?.referenceDocs ?? []
        const mergedDoc = refDocs.length > 0 ? mergeUvrMetadataIntoDocument(liveDoc, refDocs) : liveDoc
        return toCompareUvrModel(mergedDoc)
    }, [effectiveResultModel, session?.referenceDocs, session?.sceneTick])
    const hasOptions = Boolean(uvrModel?.isUvrModel)
    const variants = useMemo<NamedVariantOptionItem[]>(
        () => (uvrModel?.isUvrModel
            ? uvrModel.configurations.map(cfg => ({
                id: canonicalizeUvrId(cfg.id) || cfg.id,
                name: humanizeUvrIdentifier(cfg.name) || cfg.name
            }))
            : []),
        [uvrModel]
    )

    useEffect(() => {
        if (!uvrModel || !uvrModel.isUvrModel) {
            setSelectedFeatureIds([])
            return
        }
        setSelectedFeatureIds(prev => {
            const validPrev = prev.filter(id => Boolean(uvrModel.features[id]))
            if (validPrev.length > 0) {
                return validPrev
            }
            return normalizeCanonicalFeatureIds(defaultFeatureSelection(uvrModel))
        })
    }, [uvrModel])

    const selectedVariantId = useMemo(
        () => (uvrModel?.isUvrModel ? (findMatchingUvrConfigurationId(uvrModel, selectedFeatureIds) ?? null) : null),
        [uvrModel, selectedFeatureIds]
    )
    const uvrValidation = useMemo(
        () => (uvrModel?.isUvrModel ? validateUvrSelection(uvrModel, selectedFeatureIds) : undefined),
        [uvrModel, selectedFeatureIds]
    )
    const activeFeatureIds = uvrValidation?.activeFeatureIds ?? selectedFeatureIds
    const constraintViolations = uvrValidation?.violations

    useEffect(() => {
        if (!effectiveResultModel) {
            return
        }
        let targetSubmodels: Set<string> | null = null
        if (uvrModel && uvrModel.isUvrModel) {
            const target = selectedFeatureIds.length > 0
                ? selectedFeatureIds
                : defaultFeatureSelection(uvrModel)
            const derived = deriveUvrVariant(uvrModel, target, { allowInvalid: true })
            targetSubmodels = new Set(derived.activeSubmodelNames)
        }
        if (applyUvrVisibilityFilter(effectiveResultModel, targetSubmodels, { dryRun: true })) {
            applyUvrVisibilityFilter(effectiveResultModel, targetSubmodels)
            setVisibilityTick(prev => prev + 1)
        }
    }, [effectiveResultModel, uvrModel, selectedFeatureIds, session?.sceneTick])

    const handleSelectVariant = useCallback((variantId: string) => {
        if (!uvrModel || !uvrModel.isUvrModel) {
            return
        }
        const cfg = findConfigurationById(uvrModel.configurations, variantId)
        if (!cfg) {
            return
        }
        setSelectedFeatureIds(normalizeCanonicalFeatureIds(cfg.requiredFeatures))
    }, [uvrModel])

    const handleToggleFeature = useCallback((featureId: string) => {
        if (!uvrModel || !uvrModel.isUvrModel) {
            return
        }
        setSelectedFeatureIds(prev => normalizeCanonicalFeatureIds(toggleUvrFeatureSelection(uvrModel, prev, featureId)))
    }, [uvrModel])

    const handleActivateFeatures = useCallback((featureIds: readonly string[]) => {
        if (!uvrModel || !uvrModel.isUvrModel) {
            return
        }
        setSelectedFeatureIds(prev => normalizeCanonicalFeatureIds(activateUvrFeatureSelection(uvrModel, prev, featureIds)))
    }, [uvrModel])

    const handleTreeObjectClick = useCallback((object: Object3D) => {
        if (!effectiveResultModel) {
            return
        }
        const id = object.userData?.['id']
        if (!id) {
            return
        }
        const paths = collectObjectPathsByIds(effectiveResultModel, [String(id)])
        const path = paths[0]
        if (!path) {
            return
        }
        setSelectedTreePaths(prev => (prev.length === 1 && prev[0] === path ? [] : [path]))
    }, [effectiveResultModel])

    const workbench = useOptionalHeaderWorkbench()
    const setHasCenterContent = workbench?.setHasCenterContent
    const centerSlotEl = workbench?.centerSlotEl ?? null

    useEffect(() => {
        setHasCenterContent?.(selection.valid)
        return () => {
            setHasCenterContent?.(false)
        }
    }, [setHasCenterContent, selection.valid])

    const stepCountsBySide = useMemo(() => {
        const map = new Map<string, number>()
        if (!plan) {
            return map
        }
        for (const step of plan.steps) {
            if (step.isBase) {
                continue
            }
            const originId = resolveMergeOperationOrigin(step.operation, operationOrigins, selection.selectedVersions)
            if (originId) {
                map.set(originId, (map.get(originId) ?? 0) + 1)
            }
        }
        return map
    }, [plan, operationOrigins, selection.selectedVersions])

    const stepCardActions = useMemo(() => ({
        ...actions,
        inspectOperation: (opId: string, cid?: string) => {
            const matchedConflictId = cid ?? plan?.steps.find(s => s.operation.operationId === opId)?.conflictId ?? ''
            actions.inspectOperation(opId, matchedConflictId)
        }
    }), [actions, plan?.steps])
    const displayModeItems = useMemo<SignatureTabItem[]>(() => COMPARE_DISPLAY_MODE_ITEMS, [])

    useEffect(() => {
        setLeftOpen(!isCompact)
        setRightOpen(!isCompact)
        if (isCompact) {
            setLeftExpanded(false)
            setRightExpanded(false)
        }
    }, [isCompact])

    useEffect(() => {
        onReferenceNeededChange?.(false)
    }, [onReferenceNeededChange])

    useEffect(() => {
        onReferenceKeyChange?.('start')
    }, [onReferenceKeyChange])

    useEffect(() => {
        if (!session || session.isLoading) {
            return
        }
        if (session.stage !== 'matching') {
            actions.setStage('matching')
        }
    }, [session, actions])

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

    const handleFocusIn3D = useCallback((conflictId: string) => {
        actions.focusIn3D(conflictId)
        if (isCompact) {
            setLeftOpen(false)
            setRightOpen(false)
        } else {
            onResetCamera?.()
        }
    }, [actions, isCompact, onResetCamera])
    void handleFocusIn3D
    void conflicts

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

    if (!selection.valid) {
        const singleSource = selection.singleSourceCandidate
        const effectiveTargetPickerOpen = targetPickerOpen ?? localTargetPickerOpen
        const guardModalProps: React.ComponentProps<typeof ProductVersionMergeModal> | undefined = singleSource
            ? {
                isOpen: effectiveTargetPickerOpen,
                sourceVersion: singleSource,
                versions: visibleVersions,
                onConfirm: (source, target) => {
                    closeTargetPicker()
                    onSelectTarget?.(source, target)
                },
                onClose: closeTargetPicker
            }
            : undefined

        return (
            <BorderLayout
                className='product-version-merge merge-guard-view'
                isCompact={isCompact}
                leftOpen={false}
                rightOpen={false}
                overlay={guardModalProps ? <ProductVersionMergeModal {...guardModalProps}/> : undefined}
            >
                <div className='merge-guard-card' role='alert'>
                    <ConflictIcon size={36}/>
                    <h2>{singleSource ? 'Choose a second model to combine' : 'Cannot Combine Selected Models'}</h2>
                    <p>
                        {selection.reason || 'Select two brick models created with the 3D editor to combine them.'}
                    </p>
                    <div className='merge-guard-actions'>
                        {singleSource && (
                            <button
                                type='button'
                                className='button fill green editor-icon-btn'
                                onClick={openTargetPicker}
                            >
                                <MergeIcon/>
                                <span>Choose Target Model</span>
                            </button>
                        )}
                        <button
                            type='button'
                            className={singleSource ? 'button stroke gray editor-icon-btn' : 'button fill green editor-icon-btn'}
                            onClick={onLeave}
                        >
                            <BackIcon/>
                            <span>Back to models</span>
                        </button>
                    </div>
                </div>
            </BorderLayout>
        )
    }

    const nextDraftLabel = session?.nextSemVer ? `v${formatSemVer(session.nextSemVer)} · draft` : 'draft'

    const replayLimit = session?.replayLimit ?? branchStepsWithIndex.length
    const maxReplayLimit = session?.maxReplayLimit ?? branchStepsWithIndex.length

    const partHighlightMap = useMemo(() => {
        const map = new Map<string, { labels: string[]; tones: Set<string>; isConflict: boolean }>()
        const typeLabelMap: Record<string, string> = {
            insert: 'Added',
            move: 'Moved',
            rotate: 'Rotated',
            'color change': 'Recolored',
            delete: 'Removed'
        }
        let branchCounter = 0
        for (const { step } of branchStepsWithIndex) {
            branchCounter += 1
            if (branchCounter > replayLimit || step.disabled) {
                continue
            }
            const originVersionId = resolveMergeOperationOrigin(
                step.operation,
                operationOrigins,
                selection.selectedVersions
            )
            const originSide = originVersionId ? sideByVersionId.get(originVersionId) : undefined
            const tone = originSide?.tone ?? 'other'
            const label = typeLabelMap[step.operation.type] || 'Changed'
            for (const rawId of step.operation.getIds()) {
                const docId = toDocumentPartId(rawId) || rawId
                for (const key of [rawId, docId]) {
                    if (!key) {
                        continue
                    }
                    let entry = map.get(key)
                    if (!entry) {
                        entry = { labels: [], tones: new Set(), isConflict: false }
                        map.set(key, entry)
                    }
                    if (!entry.labels.includes(label)) {
                        entry.labels.push(label)
                    }
                    entry.tones.add(tone)
                    if (step.isConflict) {
                        entry.isConflict = true
                    }
                }
            }
        }
        return map
    }, [branchStepsWithIndex, replayLimit, operationOrigins, selection.selectedVersions, sideByVersionId])

    const resolveCompareDiffClasses = (tones: Set<string>, isConflict: boolean): { rowClass: string; badgeClass: string } => {
        if (!isConflict && tones.size === 1) {
            if (tones.has('a')) {
                return { rowClass: 'is-diff-only-here is-side-a', badgeClass: 'only-here is-side-a' }
            }
            if (tones.has('b')) {
                return { rowClass: 'is-diff-only-here is-side-b', badgeClass: 'only-here is-side-b' }
            }
        }
        return { rowClass: 'is-diff-changed', badgeClass: 'changed' }
    }

    const descendantHighlightMap = useMemo(() => {
        const map = new WeakMap<Object3D, { count: number; tones: Set<string>; isConflict: boolean }>()
        if (!partsTreeModel || partHighlightMap.size === 0) {
            return map
        }
        const visit = (node: Object3D): { count: number; tones: Set<string>; isConflict: boolean } => {
            let childCount = 0
            const childTones = new Set<string>()
            let childConflict = false
            for (const child of node.children) {
                const sub = visit(child)
                childCount += sub.count
                sub.tones.forEach(t => childTones.add(t))
                if (sub.isConflict) {
                    childConflict = true
                }
            }
            if (childCount > 0) {
                map.set(node, { count: childCount, tones: childTones, isConflict: childConflict })
            }
            const rawId = String(node.userData?.['id'] || '')
            const docId = toDocumentPartId(rawId) || rawId
            const direct = (rawId ? partHighlightMap.get(rawId) : undefined) || (docId ? partHighlightMap.get(docId) : undefined)
            if (!direct) {
                return { count: childCount, tones: childTones, isConflict: childConflict }
            }
            const totalTones = new Set<string>(childTones)
            direct.tones.forEach(t => totalTones.add(t))
            return {
                count: childCount + 1,
                tones: totalTones,
                isConflict: childConflict || direct.isConflict
            }
        }
        visit(partsTreeModel)
        return map
    }, [partsTreeModel, partHighlightMap])

    const partsRowDecorator = useCallback((ctx: ModelGraphRowDecorationContext): ModelGraphRowDecoration | undefined => {
        if (ctx.isRoot) {
            return undefined
        }
        const rawId = String(ctx.object.userData?.['id'] || '')
        const docId = toDocumentPartId(rawId) || rawId
        const direct = (rawId ? partHighlightMap.get(rawId) : undefined) || (docId ? partHighlightMap.get(docId) : undefined)
        const descendant = descendantHighlightMap.get(ctx.object)
        if (direct) {
            const { rowClass, badgeClass } = resolveCompareDiffClasses(direct.tones, direct.isConflict)
            const text = direct.labels.join(' · ')
            const childCountLabel = descendant ? `${descendant.count} change${descendant.count === 1 ? '' : 's'}` : undefined
            return {
                rowClassName: descendant ? `${rowClass} is-diff-ancestor` : rowClass,
                badges: (
                    <>
                        <span className={`compare-diff-badge ${badgeClass}`}>
                            {text}
                        </span>
                        {childCountLabel && (
                            <span
                                className='compare-diff-badge child-diffs'
                                title={`${childCountLabel} inside`}
                            >
                                {childCountLabel}
                            </span>
                        )}
                    </>
                ),
                title: childCountLabel ? `Changed in merge: ${text} (${childCountLabel} inside)` : `Changed in merge: ${text}`
            }
        }
        if (descendant) {
            const countLabel = `${descendant.count} change${descendant.count === 1 ? '' : 's'}`
            const sideClass = !descendant.isConflict && descendant.tones.size === 1
                ? (descendant.tones.has('a') ? ' is-side-a' : descendant.tones.has('b') ? ' is-side-b' : '')
                : ''
            return {
                rowClassName: `is-diff-ancestor${sideClass}`,
                badges: (
                    <span
                        className='compare-diff-badge child-diffs'
                        title={`${countLabel} inside`}
                    >
                        {countLabel}
                    </span>
                ),
                title: `${countLabel} inside`
            }
        }
        return undefined
    }, [partHighlightMap, descendantHighlightMap])

    const renderBuildSteps = () => {
        if (!plan || !session) {
            return null
        }

        const branchVersionRuns: Array<{
            runKey: string
            versionLabel: string
            description: string
            laneTone: 'a' | 'b' | 'other'
            entries: Array<{
                step: (typeof branchStepsWithIndex)[number]['step']
                stepIndex: number
                branchOrder: number
                originVersionId: string | undefined
                originSide: ReturnType<typeof sideByVersionId.get>
            }>
        }> = []
        let branchCounter = 0
        for (const { step, stepIndex } of branchStepsWithIndex) {
            branchCounter += 1
            const originVersionId = resolveMergeOperationOrigin(
                step.operation,
                operationOrigins,
                selection.selectedVersions
            )
            const originSide = originVersionId ? sideByVersionId.get(originVersionId) : undefined
            const opVersionLabel = formatVersionSemVerLabel(step.operation.versionId, visibleVersions, originSide?.letter || 'Model')
            const laneTone = originSide?.tone ?? 'other'
            const lastRun = branchVersionRuns[branchVersionRuns.length - 1]
            if (lastRun && lastRun.laneTone === laneTone && lastRun.versionLabel === opVersionLabel) {
                lastRun.entries.push({ step, stepIndex, branchOrder: branchCounter, originVersionId, originSide })
            } else {
                const matchedVersion = findVersionForOperation(step.operation.versionId, visibleVersions)
                    ?? (originVersionId ? visibleVersions.find(v => v.versionId === originVersionId) : undefined)
                const description = (matchedVersion?.description || '').trim()
                branchVersionRuns.push({
                    runKey: `${laneTone}:${opVersionLabel}:${branchVersionRuns.length}`,
                    versionLabel: opVersionLabel,
                    description,
                    laneTone,
                    entries: [{ step, stepIndex, branchOrder: branchCounter, originVersionId, originSide }]
                })
            }
        }

        return (
            <div className='merge-steps-panel'>
                {branchStepsWithIndex.length === 0 ? (
                    <div className='merge-empty-state compact'>
                        <p>No changes recorded from {sides.map(s => s.letter).join(' and ') || 'A and B'}.</p>
                    </div>
                ) : (
                    [...branchVersionRuns].reverse().map(run => {
                        const isExpanded = !collapsedBranchRuns[run.runKey]
                        return (
                            <div key={run.runKey} className={`merge-base-section merge-branch-group is-${run.laneTone}`}>
                                <button
                                    type='button'
                                    className='merge-base-toggle'
                                    aria-expanded={isExpanded}
                                    onClick={() => setCollapsedBranchRuns(prev => ({
                                        ...prev,
                                        [run.runKey]: isExpanded
                                    }))}
                                >
                                    {isExpanded ? <ChevronUpIcon/> : <ChevronDownIcon/>}
                                    <span className={`merge-version-pill is-${run.laneTone}`}>
                                        {run.versionLabel}
                                    </span>
                                    {run.description && (
                                        <span className='history-version-desc' title={run.description}>
                                            {run.description}
                                        </span>
                                    )}
                                    <span className='merge-base-count'>
                                        {run.entries.length} {run.entries.length === 1 ? 'step' : 'steps'}
                                    </span>
                                </button>
                                {isExpanded && (
                                    <ol className='merge-steps-list base-list merge-overlapping-lanes'>
                                        {[...run.entries].reverse().map(({ step, stepIndex, branchOrder, originSide }) => (
                                            <MergeStepCard
                                                key={step.operation.operationId}
                                                step={step}
                                                stepIndex={stepIndex}
                                                steps={plan.steps}
                                                isSelected={session.inspectedOpId === step.operation.operationId}
                                                thumbnail={session.thumbnails[step.operation.operationId]}
                                                partNameIndex={partNameIndex}
                                                origin={originSide}
                                                versions={visibleVersions}
                                                actions={stepCardActions}
                                                isDimmedByReplay={branchOrder > replayLimit}
                                            />
                                        ))}
                                    </ol>
                                )}
                            </div>
                        )
                    })
                )}

                {[...baseVersionGroups].reverse().map(group => {
                    const isExpanded = Boolean(expandedBaseGroups[group.key])
                    return (
                        <div key={group.key} className='merge-base-section'>
                            <button
                                type='button'
                                className='merge-base-toggle'
                                aria-expanded={isExpanded}
                                onClick={() => setExpandedBaseGroups(prev => ({
                                    ...prev,
                                    [group.key]: !isExpanded
                                }))}
                            >
                                {isExpanded ? <ChevronUpIcon/> : <ChevronDownIcon/>}
                                <span
                                    className='merge-version-pill is-base'
                                    style={{ backgroundColor: group.color }}
                                >
                                    {group.versionLabel}
                                </span>
                                {group.description && (
                                    <span className='history-version-desc' title={group.description}>
                                        {group.description}
                                    </span>
                                )}
                                <span className='merge-base-count'>
                                    {group.entries.length} {group.entries.length === 1 ? 'step' : 'steps'}
                                </span>
                            </button>
                            {isExpanded && (
                                <ol className='merge-steps-list base-list'>
                                    {[...group.entries].reverse().map(({ step, stepIndex }) => (
                                        <MergeStepCard
                                            key={step.operation.operationId}
                                            step={step}
                                            stepIndex={stepIndex}
                                            steps={plan.steps}
                                            isSelected={session.inspectedOpId === step.operation.operationId}
                                            thumbnail={session.thumbnails[step.operation.operationId]}
                                            partNameIndex={partNameIndex}
                                            versions={visibleVersions}
                                            actions={stepCardActions}
                                        />
                                    ))}
                                </ol>
                            )}
                        </div>
                    )
                })}
            </div>
        )
    }

    const saveReasonText = saveGate.openConflicts > 0
        ? (saveGate.openConflicts === 1 ? 'Resolve 1 choice to save' : `Resolve ${saveGate.openConflicts} items to save`)
        : (session?.friendlySaveStatus || '')
    const showSaveReason = Boolean(plan && session && !session.isLoading && !saveGate.allowed && saveReasonText)

    const headerToolbar = (
        <Toolbar
            label='Merge actions toolbar'
            embedded={true}
            className='editor-top-toolbar editor-header-toolbar'
        >
            <ToolbarGroup label='Save merge result'>
                <ToolbarButton
                    label={session?.nextSemVer ? `Save v${formatSemVer(session.nextSemVer)}` : 'Save'}
                    icon={saveGate.allowed ? <SaveIcon/> : <LockIcon/>}
                    variant='success'
                    className='merge-save-btn'
                    title={saveGate.allowed
                        ? (session?.nextSemVer ? `Save as v${formatSemVer(session.nextSemVer)}` : 'Save')
                        : (saveReasonText || 'Save')}
                    ariaLabel={session?.nextSemVer ? `Save as v${formatSemVer(session.nextSemVer)}` : 'Save'}
                    disabled={!session || session.isLoading || Boolean(session.loadError) || !plan || !saveGate.allowed}
                    onClick={onRequestSave}
                />
            </ToolbarGroup>

            <ToolbarSeparator/>

            <ToolbarGroup label='Undo and redo'>
                <ToolbarButton
                    icon={<UndoIcon/>}
                    title='Undo (Ctrl+Z)'
                    ariaLabel='Undo'
                    disabled={!session?.canUndo || session?.isLoading}
                    onClick={actions.undo}
                />
                <ToolbarButton
                    icon={<RedoIcon/>}
                    title='Redo (Ctrl+Y)'
                    ariaLabel='Redo'
                    disabled={!session?.canRedo || session?.isLoading}
                    onClick={actions.redo}
                />
            </ToolbarGroup>
        </Toolbar>
    )

    const leftSidebar = (
        <SignatureSidebar
            side='left'
            mode='docked'
            size='wide'
            tone={saveGate.openConflicts > 0 ? 'warning' : 'neutral'}
            open={leftOpen}
            keepMounted
            ariaLabel='Build steps'
            title='Steps'
            titleTag='h3'
            statusBadge={<span className='merge-role-chip is-new'>{nextDraftLabel}</span>}
            className='merge-left-panel'
            expanded={!isCompact && leftExpanded}
            onExpandToggle={() => setLeftExpanded(prev => !prev)}
            onClose={() => setLeftOpen(false)}
            closeLabel='Close Steps sidebar'
            closeTitle='Close Steps sidebar'
            bodyScrollable={true}
        >
            {session?.replayError && (
                <div className='merge-alert error' role='alert'>
                    <ConflictIcon/>
                    <span>{session.replayError}</span>
                    <button
                        type='button'
                        className='merge-alert-close'
                        aria-label='Dismiss warning'
                        onClick={actions.dismissReplayError}
                    >
                        <AbortIcon/>
                    </button>
                </div>
            )}
            {showSaveReason && (
                <div id='merge-save-reason' className='merge-save-banner' role='status'>
                    <LockIcon/>
                    <span>{saveReasonText}</span>
                </div>
            )}

            {session?.isLoading ? (
                <div className='merge-empty-state'>
                    <p>Preparing build steps...</p>
                </div>
            ) : session?.loadError ? (
                <div className='merge-empty-state error' role='alert'>
                    <ConflictIcon size={32}/>
                    <p>{session.loadError}</p>
                    <div className='merge-empty-actions'>
                        <button type='button' className='button fill blue editor-icon-btn' onClick={actions.retry}>
                            <span>Retry</span>
                        </button>
                        <button type='button' className='button stroke gray editor-icon-btn' onClick={onLeave}>
                            <BackIcon/>
                            <span>Go back</span>
                        </button>
                    </div>
                </div>
            ) : renderBuildSteps()}
        </SignatureSidebar>
    )

    const rightSidebar = (
        <SignatureSidebar
            side='right'
            mode='docked'
            size='standard'
            open={rightOpen}
            keepMounted
            ariaLabel='Parts sidebar'
            title='Parts'
            titleTag='h3'
            className='merge-right-panel'
            expanded={!isCompact && rightExpanded}
            onExpandToggle={() => setRightExpanded(prev => !prev)}
            onClose={() => setRightOpen(false)}
            closeLabel='Close Parts sidebar'
            closeTitle='Close Parts sidebar'
            subHeader={hasOptions ? (
                <CompareModelTreeHeader
                    versionLabel='Merge result'
                    hasOptions={hasOptions}
                    variants={variants}
                    selectedVariantId={selectedVariantId}
                    onSelectVariant={handleSelectVariant}
                />
            ) : undefined}
            bodyScrollable={false}
        >
            <CompareModelTreeBody
                versionLabel='Merge result'
                treeModel={partsTreeModel}
                loading={Boolean(session?.isLoading)}
                hasOptions={hasOptions}
                selectedTreePaths={selectedTreePaths}
                initialExpandedPaths={initialFeatureExpandPaths}
                initialCollapseMode='all-groups'
                rowDecorator={partsRowDecorator}
                selectedFeatureIds={selectedFeatureIds}
                activeFeatureIds={activeFeatureIds}
                constraintViolations={constraintViolations}
                onToggleFeature={handleToggleFeature}
                onActivateFeatures={handleActivateFeatures}
                onTreeObjectClick={handleTreeObjectClick}
            />
        </SignatureSidebar>
    )

    const bottomBar = (
        <Toolbar embedded={true} label='Combine bottom toolbar'>
            <ToolbarGroup className='border-layout-bottom-group' label='Steps sidebar toggle'>
                <button
                    type='button'
                    className={`border-layout-toggle-btn${leftOpen ? ' active' : ''}`}
                    aria-expanded={leftOpen}
                    onClick={handleToggleLeft}
                    title='Toggle Steps sidebar'
                >
                    <HistoryIcon/>
                    <span>Steps</span>
                </button>
            </ToolbarGroup>

            <ToolbarSpacer/>

            <ToolbarGroup className='border-layout-bottom-group merge-replay-controls' label='Replay steps controls'>
                <span className='merge-replay-edge'>Basis</span>
                <input
                    type='range'
                    min={0}
                    max={maxReplayLimit}
                    step={1}
                    value={replayLimit}
                    disabled={!plan || maxReplayLimit === 0 || session?.isLoading}
                    aria-label='Replay merge steps slider'
                    className='merge-replay-slider'
                    onChange={event => actions.setReplayLimit?.(Number(event.target.value))}
                />
                <span className='merge-replay-readout'>
                    Step {replayLimit}/{maxReplayLimit}
                </span>
            </ToolbarGroup>

            <ToolbarSpacer/>

            <ToolbarGroup className='border-layout-bottom-group' label='Parts sidebar toggle'>
                <button
                    type='button'
                    className={`border-layout-toggle-btn${rightOpen ? ' active' : ''}`}
                    aria-expanded={rightOpen}
                    onClick={handleToggleRight}
                    title='Toggle Parts sidebar'
                >
                    <TreeIcon/>
                    <span>Parts</span>
                </button>
            </ToolbarGroup>
        </Toolbar>
    )

    const sideProcessParts = sides
        .map(side => `${side.letter} ${formatVersionTag(side.version)} (${stepCountsBySide.get(side.versionId) ?? 0})`)
        .join(' + ')

    return (
        <BorderLayout
            className='product-version-merge'
            bottomClassName='merge-bottom-bar'
            bottomAriaLabel='Combine bottom toolbar'
            leftAriaLabel='Build steps'
            rightAriaLabel='Parts sidebar'
            centerAriaLabel='New version 3D viewport'
            leftSize='wide'
            isCompact={isCompact}
            leftOpen={leftOpen}
            rightOpen={rightOpen}
            leftExpanded={!isCompact && leftExpanded}
            rightExpanded={!isCompact && rightExpanded}
            onBackdropClick={handleCloseOverlays}
            bottomBar={bottomBar}
            leftSidebar={leftSidebar}
            rightSidebar={rightSidebar}
            overlay={overlay}
        >
            <Toolbar
                label='3D display mode toolbar'
                compact={isCompact}
                className='compare-viewport-topbar merge-viewport-topbar'
            >
                <ToolbarSpacer/>
                <SignatureTabs
                    idPrefix='merge-display-mode'
                    mode='filter'
                    variant='segmented'
                    size='sm'
                    ariaLabel='3D display mode'
                    items={displayModeItems}
                    activeId={displayMode}
                    onChange={id => setDisplayMode(id as CompareDisplayMode)}
                    className='compare-display-mode-tabs'
                    tabClassName='compare-toolbar-btn'
                    activeTabClassName='active'
                />
                <ToolbarSpacer/>
            </Toolbar>

            <div className='compare-viewport merge-viewport'>
                {renderViewport ? (
                    renderViewport({ peek: 'new', displayMode, colorMode: 'real', visibilityTick })
                ) : (
                    <div className='compare-viewport-placeholder'/>
                )}

                <div className='merge-top-pill' role='status'>
                    <span>
                        {plan && plan.baseCount > 0 ? 'Starting point + ' : ''}
                        {sideProcessParts}
                        {` → New ${nextDraftLabel}`}
                    </span>
                </div>
            </div>
            {centerSlotEl ? createPortal(headerToolbar, centerSlotEl) : null}
        </BorderLayout>
    )
}
