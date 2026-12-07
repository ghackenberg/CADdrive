import * as React from 'react'

import { Group, Object3D } from 'three'

import {
    addUvrLocalConstraintTarget,
    canonicalizeUvrId,
    createUvrPartModule,
    CustomLDrawDocument,
    deriveUvrVariant,
    ensureUvrPartModuleForFeature,
    findUvrConfiguration,
    insertUvrHierarchyNode,
    isEditableModelObject,
    parseUvrModel,
    removeUvrGlobalConstraint,
    removeUvrLocalConstraintTarget,
    reparentPartsInDocument,
    toDocumentPartId,
    updateUvrFeatureConstraints,
    updateUvrGlobalConstraint,
    upsertUvrConfiguration,
    upsertUvrGlobalConstraint,
    UvrModel,
    validateUvrSelection
} from 'productboard-ldraw'

import { collectUvrSubmodelPaths, UvrEditorPanel } from './UvrEditorPanel'
import { serializeCustomLDrawGroup } from '../../functions/editor'
import { humanizeUvrIdentifier } from '../../functions/plainLabels'
import { FormulaFeatureOption } from '../../functions/uvrFormulaBuilder'
import {
    activateUvrFeatureSelection,
    defaultFeatureSelection,
    DropInsertTargetResult,
    findMatchingUvrConfigurationId,
    InsertTargetAnchor,
    resolveDropInsertTarget,
    sameFeatureSet,
    toggleUvrFeatureSelection
} from '../../functions/uvrStudioHelpers'
import { useFemSimulation } from '../../hooks/useFemSimulation'
import { useModelSimulations } from '../../hooks/useModelSimulations'
import { buildFemEditorSlotBundle } from '../editor/SimulationPanel'
import { CloseIcon, PartIcon, PinIcon, VariantsIcon } from '../icons/EditorIcons'
import { useCompactLayout } from '../layout/BorderLayout'
import { ToolbarButton, ToolbarDropdown, ToolbarDropdownItem } from '../toolbar/Toolbar'
import { EditorModelState, EditorSlotBridge, EditorSlotBundle, ProductVersionEditorView } from '../views/ProductVersionEditor'
import {
    applyModelGraphLocalConstraintUpdate,
    applyModelGraphNodeUpdate,
    ModelGraphConstraintRequest,
    ModelGraphConstraintRowModel,
    ModelGraphGroupTarget,
    ModelGraphInsertNodeRequest,
    ModelGraphUpdateConstraintRequest,
    ModelGraphUpdateNodeRequest
} from '../widgets/ModelGraph'

const EMPTY_DOC: CustomLDrawDocument = { version: 2, parts: [], submodels: [] }

export function applyVisibilityFilter(
    activeModel: Group,
    activeSubmodels: Set<string> | null,
    options?: { dryRun?: boolean }
): boolean {
    let changed = false
    const setVisible = (node: Object3D, nextVisible: boolean) => {
        if (node.visible !== nextVisible) {
            changed = true
            if (!options?.dryRun) {
                node.visible = nextVisible
            }
        }
    }

    const visit = (node: Object3D, parentVisible: boolean) => {
        for (const child of node.children) {
            if (!isEditableModelObject(child)) {
                continue
            }
            if (child.userData?.['isSubmodel']) {
                const subName = String(child.userData['submodel'] || child.name || '')
                if (activeSubmodels === null) {
                    setVisible(child, true)
                    visit(child, true)
                } else {
                    const isVisible = parentVisible && activeSubmodels.has(subName)
                    setVisible(child, isVisible)
                    visit(child, isVisible)
                }
            } else {
                setVisible(child, parentVisible)
            }
        }
    }

    visit(activeModel, true)
    return changed
}

export function collectConflictFeatureIds(uvrModel: UvrModel, selectedTarget: string | string[]): string[] {
    if (!uvrModel.isUvrModel) {
        return []
    }
    const validation = validateUvrSelection(uvrModel, selectedTarget)
    if (validation.valid) {
        return []
    }
    const ids = new Set<string>()
    for (const violation of validation.violations) {
        if (violation.sourceFeatureId) {
            ids.add(violation.sourceFeatureId)
        }
        for (const targetId of violation.targetFeatureIds) {
            ids.add(targetId)
        }
        for (const conflictId of violation.conflictingFeatureIds) {
            ids.add(conflictId)
        }
    }
    return Array.from(ids)
}

function toCustomDocument(serialized: ReturnType<typeof serializeCustomLDrawGroup>): CustomLDrawDocument {
    if (Array.isArray(serialized)) {
        return { version: 2, parts: serialized, submodels: [] }
    }
    return serialized
}

export function serializeModelWithInsertedPart(
    activeModel: Group,
    parentGroup: Group,
    submodelName: string | undefined,
    part: Object3D
): { document: CustomLDrawDocument; syncedMultiInstance: boolean } {
    const doc = toCustomDocument(serializeCustomLDrawGroup(activeModel))
    const partId = String(part.userData?.['id'] || '')
    const docPartId = toDocumentPartId(partId)
    let syncedMultiInstance = false

    if (parentGroup !== activeModel && docPartId) {
        const targetSubName = submodelName
            || String(parentGroup.userData?.['submodel'] || parentGroup.name || '')
        const targetSub = targetSubName
            ? doc.submodels.find(sub => sub.name === targetSubName)
            : undefined
        if (targetSub && !targetSub.parts.some(entry => entry.id === docPartId)) {
            const parentDoc = toCustomDocument(serializeCustomLDrawGroup(parentGroup))
            const insertedEntry = parentDoc.parts.find(entry => entry.id === docPartId)
            if (insertedEntry) {
                targetSub.parts.push(insertedEntry)
                syncedMultiInstance = true
            }
        }
    }

    return { document: doc, syncedMultiInstance }
}

function findSelectionTierTag(selectionPart: Object3D | undefined): { tierLabel: string; friendlyName: string } | null {
    let cur: Object3D | null | undefined = selectionPart
    while (cur) {
        if (cur.userData?.['isSubmodel']) {
            const subName = String(cur.userData['submodel'] || cur.name || '')
            const id = canonicalizeUvrId(subName)
            if (id.startsWith('pt_')) {
                return { tierLabel: 'Brick Group', friendlyName: humanizeUvrIdentifier(id) }
            }
            if (id.startsWith('ft_')) {
                return { tierLabel: 'Part Choice', friendlyName: humanizeUvrIdentifier(id) }
            }
            if (id.startsWith('ct_')) {
                return { tierLabel: 'Design', friendlyName: humanizeUvrIdentifier(id) }
            }
        }
        cur = cur.parent
    }
    return null
}

function getInsertTargetLabel(target: InsertTargetAnchor | null): string {
    if (!target) {
        return ''
    }
    return target.label || humanizeUvrIdentifier(target.submodelName || target.id)
}

function arraysEqual(a: string[], b: string[]): boolean {
    return a.length === b.length && a.every((item, idx) => item === b[idx])
}

export const ProductVersionEditorWithUvr: React.FC = () => {
    const isCompactLayout = useCompactLayout()
    const [previewConfigId, setPreviewConfigId] = React.useState<string | null>(null)
    const [selectedFeatureIds, setSelectedFeatureIds] = React.useState<string[]>([])
    const [hasUserEditedSelection, setHasUserEditedSelection] = React.useState(false)
    const [highlightedIds, setHighlightedIds] = React.useState<string[]>([])
    const [activeInsertTarget, setActiveInsertTarget] = React.useState<InsertTargetAnchor | null>(null)
    const [lastEditedFeatureId, setLastEditedFeatureId] = React.useState<string | null>(null)
    const [focusedPartModuleId, setFocusedPartModuleId] = React.useState<string | null>(null)
    const [showConflictsIn3D, setShowConflictsIn3D] = React.useState(false)
    const [isDrawerExpanded, setIsDrawerExpanded] = React.useState(false)
    React.useEffect(() => {
        if (isCompactLayout) {
            setIsDrawerExpanded(false)
        }
    }, [isCompactLayout])
    const handleToggleDrawerExpanded = React.useCallback(() => {
        setIsDrawerExpanded(prev => !prev)
    }, [])
    const [stageNotice, setStageNotice] = React.useState<string | null>(null)

    const [editorState, setEditorState] = React.useState<{
        productId: string
        versionId: string
        model: Group | undefined
        revision: number
        modelRevision: number
        hasUnsavedChanges: boolean
        canCreateSimulation: boolean
        requestedVariantPreset?: string | null
    }>({
        productId: '',
        versionId: '',
        model: undefined,
        revision: 0,
        modelRevision: 0,
        hasUnsavedChanges: false,
        canCreateSimulation: false
    })

    const handleModelStateChange = React.useCallback((next: EditorModelState) => {
        setEditorState(prev => (
            prev.productId === next.productId
            && prev.versionId === next.versionId
            && prev.model === next.model
            && prev.revision === next.revision
            && prev.modelRevision === next.modelRevision
            && prev.hasUnsavedChanges === next.hasUnsavedChanges
            && prev.canCreateSimulation === next.canCreateSimulation
            && prev.requestedVariantPreset === next.requestedVariantPreset
                ? prev
                : {
                    productId: next.productId,
                    versionId: next.versionId,
                    model: next.model,
                    revision: next.revision,
                    modelRevision: next.modelRevision,
                    hasUnsavedChanges: next.hasUnsavedChanges,
                    canCreateSimulation: next.canCreateSimulation,
                    requestedVariantPreset: next.requestedVariantPreset
                }
        ))
    }, [])

    const femSimulation = useFemSimulation({
        model: editorState.model,
        revision: editorState.modelRevision
    })

    const modelSimulations = useModelSimulations(editorState.productId, editorState.versionId, {
        hasUnsavedModelChanges: editorState.hasUnsavedChanges,
        canCreateSimulation: editorState.canCreateSimulation
    })

    const parsedCacheRef = React.useRef<{ model: Group | undefined; revision: number; uvr: UvrModel }>({
        model: undefined,
        revision: -1,
        uvr: parseUvrModel(EMPTY_DOC)
    })

    const mutateModelRef = React.useRef<EditorSlotBridge['mutateModel'] | null>(null)
    const lastDropResolutionRef = React.useRef<DropInsertTargetResult | null>(null)
    const isPreparingSaveRef = React.useRef(false)
    const lastSyncedModelRef = React.useRef<Group | undefined>(undefined)
    const lastSyncedQueryKeyRef = React.useRef<string>('')
    const wasUvrModelRef = React.useRef(false)

    const getUvrForModel = React.useCallback((model: Group | undefined, revision: number): UvrModel => {
        if (!model) {
            return parseUvrModel(EMPTY_DOC)
        }
        if (parsedCacheRef.current.model === model && parsedCacheRef.current.revision === revision) {
            return parsedCacheRef.current.uvr
        }
        const doc = serializeCustomLDrawGroup(model)
        const uvr = parseUvrModel(doc)
        parsedCacheRef.current = {
            model,
            revision,
            uvr
        }
        return uvr
    }, [])

    const getUvrForBridge = React.useCallback(
        (bridge: EditorSlotBridge): UvrModel => getUvrForModel(bridge.model, bridge.revision),
        [getUvrForModel]
    )

    const currentUvr = React.useMemo(
        () => getUvrForModel(editorState.model, editorState.revision),
        [editorState.model, editorState.revision, getUvrForModel]
    )

    // Sync query params (?preset=...), model switches, and stale selection IDs
    React.useEffect(() => {
        const modelChanged = editorState.model !== lastSyncedModelRef.current
        if (modelChanged) {
            isPreparingSaveRef.current = false
            lastSyncedModelRef.current = editorState.model
            lastSyncedQueryKeyRef.current = ''
            lastDropResolutionRef.current = null
            setActiveInsertTarget(null)
            setLastEditedFeatureId(null)
            setFocusedPartModuleId(null)
            setHighlightedIds([])
            setStageNotice(null)
        }

        if (!editorState.model || !currentUvr.isUvrModel) {
            if (wasUvrModelRef.current) {
                wasUvrModelRef.current = false
                setPreviewConfigId(null)
                setSelectedFeatureIds([])
                setHasUserEditedSelection(false)
                setActiveInsertTarget(null)
                setLastEditedFeatureId(null)
                setFocusedPartModuleId(null)
            }
            return
        }

        const queryKey = editorState.requestedVariantPreset || ''
        const queryChanged = queryKey !== lastSyncedQueryKeyRef.current
        const transitionedToUvr = !wasUvrModelRef.current
        wasUvrModelRef.current = true

        if (queryChanged) {
            lastSyncedQueryKeyRef.current = queryKey
            if (editorState.requestedVariantPreset) {
                const matched = findUvrConfiguration(currentUvr, editorState.requestedVariantPreset)
                if (matched) {
                    setPreviewConfigId(matched.id)
                    setSelectedFeatureIds([...matched.requiredFeatures])
                    return
                }
            }
        }

        if (modelChanged || transitionedToUvr) {
            const defaults = defaultFeatureSelection(currentUvr)
            const matchedCfg = currentUvr.configurations.find(c => sameFeatureSet(c.requiredFeatures, defaults))
            setHasUserEditedSelection(false)
            setSelectedFeatureIds(defaults)
            setPreviewConfigId(matchedCfg ? matchedCfg.id : null)
            return
        }

        setSelectedFeatureIds(prev => {
            const validIds = prev.filter(id => Boolean(currentUvr.features[id]))
            if (arraysEqual(validIds, prev)) {
                return prev
            }
            if (validIds.length > 0) {
                return validIds
            }
            return defaultFeatureSelection(currentUvr)
        })
    }, [
        currentUvr,
        editorState.model,
        editorState.requestedVariantPreset
    ])

    // Auto-clear transient stage notices
    React.useEffect(() => {
        if (!stageNotice || typeof window === 'undefined') {
            return undefined
        }
        const timerId = window.setTimeout(() => {
            setStageNotice(null)
        }, 4000)
        return () => window.clearTimeout(timerId)
    }, [stageNotice])

    // Synchronize 3D visibility filter whenever selection or model revision changes (always Design Only)
    React.useEffect(() => {
        const activeModel = editorState.model
        if (!activeModel || isPreparingSaveRef.current) {
            return
        }
        let targetSubmodels: Set<string> | null = null
        if (currentUvr.isUvrModel) {
            const target = (hasUserEditedSelection || selectedFeatureIds.length > 0)
                ? selectedFeatureIds
                : (previewConfigId || defaultFeatureSelection(currentUvr))
            const derived = deriveUvrVariant(currentUvr, target, { allowInvalid: true })
            targetSubmodels = new Set(derived.activeSubmodelNames)
        }

        if (applyVisibilityFilter(activeModel, targetSubmodels, { dryRun: true })) {
            mutateModelRef.current?.(model => {
                applyVisibilityFilter(model, targetSubmodels)
                return false
            })
        }
    }, [
        currentUvr,
        editorState.model,
        editorState.revision,
        hasUserEditedSelection,
        previewConfigId,
        selectedFeatureIds
    ])

    const slotProvider = React.useCallback((bridge: EditorSlotBridge): EditorSlotBundle => {
        mutateModelRef.current = bridge.mutateModel
        const uvrModel = getUvrForBridge(bridge)

        const activeConfigFallback = previewConfigId
            ? findUvrConfiguration(uvrModel, previewConfigId)
            : undefined
        const activeSelectedFeatureIds: string[] = (hasUserEditedSelection || selectedFeatureIds.length > 0)
            ? selectedFeatureIds
            : (activeConfigFallback
                ? [...activeConfigFallback.requiredFeatures]
                : (uvrModel.isUvrModel ? defaultFeatureSelection(uvrModel) : []))
        const activeTarget: string | string[] = (hasUserEditedSelection || selectedFeatureIds.length > 0 || activeConfigFallback)
            ? activeSelectedFeatureIds
            : (previewConfigId || activeSelectedFeatureIds)
        const validation = uvrModel.isUvrModel
            ? validateUvrSelection(uvrModel, activeTarget)
            : null

        const handlePreviewChange = (nextConfigId: string | null) => {
            isPreparingSaveRef.current = false
            setPreviewConfigId(nextConfigId)
            if (nextConfigId) {
                const cfg = findUvrConfiguration(uvrModel, nextConfigId)
                if (cfg) {
                    setHasUserEditedSelection(true)
                    setSelectedFeatureIds([...cfg.requiredFeatures])
                }
            }
        }

        const handleToggleFeatureFromParts = (featureId: string) => {
            if (!uvrModel.isUvrModel) {
                return
            }
            isPreparingSaveRef.current = false
            const canonId = canonicalizeUvrId(featureId)
            if (!uvrModel.features[canonId] && !uvrModel.features[featureId]) {
                return
            }
            const nextIds = toggleUvrFeatureSelection(uvrModel, activeSelectedFeatureIds, canonId || featureId)
            setHasUserEditedSelection(true)
            setSelectedFeatureIds(nextIds)
            setPreviewConfigId(findMatchingUvrConfigurationId(uvrModel, nextIds))
        }

        const handleActivateFeatureFromParts = (featureIds: readonly string[]) => {
            if (!uvrModel.isUvrModel || featureIds.length === 0) {
                return
            }
            const resolvedIds = featureIds
                .map(id => {
                    const canonId = canonicalizeUvrId(id)
                    if (canonId && uvrModel.features[canonId]) {
                        return canonId
                    }
                    return uvrModel.features[id] ? id : ''
                })
                .filter(Boolean)
            if (resolvedIds.length === 0) {
                return
            }
            const nextIds = activateUvrFeatureSelection(uvrModel, activeSelectedFeatureIds, resolvedIds)
            if (sameFeatureSet(nextIds, activeSelectedFeatureIds)) {
                return
            }
            isPreparingSaveRef.current = false
            setHasUserEditedSelection(true)
            setSelectedFeatureIds(nextIds)
            setPreviewConfigId(findMatchingUvrConfigurationId(uvrModel, nextIds))
        }

        const handlePrepareSave = () => {
            isPreparingSaveRef.current = true
            setHighlightedIds([])
            if (bridge.model) {
                applyVisibilityFilter(bridge.model, null)
            }
        }

        const matchingConfigId = uvrModel.isUvrModel
            ? findMatchingUvrConfigurationId(uvrModel, activeSelectedFeatureIds)
            : null
        const canSaveCurrentVariant = Boolean(uvrModel.isUvrModel && !bridge.isReadOnly && !matchingConfigId)

        const handleSaveCurrentVariant = async (name: string) => {
            if (bridge.isReadOnly || !bridge.model || !uvrModel.isUvrModel) {
                return
            }
            const trimmed = name.trim()
            const cleanBase = trimmed.replace(/^ct_/i, '').replace(/\s+/g, '_')
            if (!cleanBase) {
                throw new Error('Enter a valid variant name.')
            }
            const canonicalId = `ct_${cleanBase}`
            if (uvrModel.configurations.some(c => c.id.toLowerCase() === canonicalId.toLowerCase())) {
                throw new Error(`Named variant "${humanizeUvrIdentifier(canonicalId)}" already exists.`)
            }
            const doc = toCustomDocument(serializeCustomLDrawGroup(bridge.model))
            const nextDoc = upsertUvrConfiguration(doc, trimmed, activeSelectedFeatureIds)
            await bridge.applyDocument(nextDoc, { markModified: true })
            setPreviewConfigId(canonicalId)
            setHasUserEditedSelection(true)
            setSelectedFeatureIds([...activeSelectedFeatureIds])
            setStageNotice(`Saved variant "${humanizeUvrIdentifier(canonicalId)}"`)
        }

        const handleReparentParts = (partIds: string[], targetSubmodelName: string | null) => {
            const normalizedPartIds = Array.from(
                new Set(partIds.map(toDocumentPartId).filter(Boolean))
            )
            if (bridge.isReadOnly || !bridge.model || normalizedPartIds.length === 0) {
                return
            }
            const doc = toCustomDocument(serializeCustomLDrawGroup(bridge.model))
            const nextDoc = reparentPartsInDocument(doc, normalizedPartIds, targetSubmodelName)
            const targetLabel = targetSubmodelName
                ? humanizeUvrIdentifier(targetSubmodelName)
                : 'Build Root'
            void bridge.applyDocument(nextDoc, { markModified: true }).then(() => {
                setFocusedPartModuleId(targetSubmodelName ? canonicalizeUvrId(targetSubmodelName) : null)
                setStageNotice(`Moved ${normalizedPartIds.length} brick${normalizedPartIds.length === 1 ? '' : 's'} to ${targetLabel}`)
            })
        }

        const handleMoveSelectionToGroup = (targetSubmodelName: string | null) => {
            const selectedIds = Array.from(
                new Set(
                    bridge.selection.parts
                        .map(part => toDocumentPartId(String(part.userData?.['id'] || '')))
                        .filter(Boolean)
                )
            )
            handleReparentParts(selectedIds, targetSubmodelName)
        }

        const handleInsertHierarchyNode = async (request: ModelGraphInsertNodeRequest) => {
            if (bridge.isReadOnly || !bridge.model) {
                return
            }
            const doc = toCustomDocument(serializeCustomLDrawGroup(bridge.model))
            const result = insertUvrHierarchyNode(doc, request)
            const nodeLabel = humanizeUvrIdentifier(result.submodelName) || result.submodelName
            const parentLabel = result.parentSubmodelName
                ? (humanizeUvrIdentifier(result.parentSubmodelName) || result.parentSubmodelName)
                : 'Build Root'
            await bridge.applyDocument(result.document, { markModified: true })
            if (result.submodelName.toLowerCase().startsWith('pt_') || result.submodelName.toLowerCase().startsWith('ft_')) {
                setFocusedPartModuleId(result.canonicalId)
            } else {
                setFocusedPartModuleId(null)
            }
            if (bridge.revealInsertedNode) {
                bridge.revealInsertedNode({
                    partId: result.partId,
                    submodelName: result.submodelName,
                    canonicalId: result.canonicalId
                })
            } else {
                bridge.openInspectorTab('tree')
            }
            setStageNotice(`Added ${nodeLabel} under ${parentLabel}`)
        }

        const handleUpdateHierarchyNode = async (request: ModelGraphUpdateNodeRequest) => {
            if (bridge.isReadOnly || !bridge.model) {
                return
            }
            const doc = toCustomDocument(serializeCustomLDrawGroup(bridge.model))
            const result = applyModelGraphNodeUpdate(doc, request)
            if (result.changed) {
                await bridge.applyDocument(result.document, { markModified: true })
            }
            if (result.previousCanonicalId && result.canonicalId && result.previousCanonicalId !== result.canonicalId) {
                setSelectedFeatureIds(prev => prev.map(
                    id => (canonicalizeUvrId(id) === result.previousCanonicalId ? result.canonicalId : id)
                ))
                setLastEditedFeatureId(prev => (
                    prev && canonicalizeUvrId(prev) === result.previousCanonicalId ? result.canonicalId : prev
                ))
                setHighlightedIds(prev => prev.map(
                    id => (canonicalizeUvrId(id) === result.previousCanonicalId ? result.canonicalId : id)
                ))
            }
            const updatedLabel = humanizeUvrIdentifier(result.submodelName) || result.submodelName
            const lowerSub = result.submodelName.toLowerCase()
            if (lowerSub.startsWith('pt_') || lowerSub.startsWith('ft_')) {
                setFocusedPartModuleId(result.canonicalId)
            }
            if (result.changed) {
                setStageNotice(`Updated "${updatedLabel}"`)
            }
        }

        const handleFocusFeatureFromGraph = (featureId: string) => {
            const canonical = canonicalizeUvrId(featureId)
            if (!canonical) {
                return
            }
            setFocusedPartModuleId(canonical)
            setHighlightedIds([canonical])
        }

        const handleInsertConstraint = async (request: ModelGraphConstraintRequest) => {
            if (bridge.isReadOnly || !bridge.model) {
                return
            }
            const doc = toCustomDocument(serializeCustomLDrawGroup(bridge.model))
            if (request.scope === 'local') {
                const sourceId = canonicalizeUvrId(request.sourceFeatureId)
                const targetId = canonicalizeUvrId(request.targetFeatureId || '')
                const feat = uvrModel.features[sourceId]
                if (!feat || !targetId) {
                    return
                }
                const nextConstraints = addUvrLocalConstraintTarget(feat.localConstraints, request.type, targetId)
                const nextDoc = updateUvrFeatureConstraints(doc, feat.id, nextConstraints)
                await bridge.applyDocument(nextDoc, { markModified: true })
                setFocusedPartModuleId(feat.id)
                const sourceLabel = humanizeUvrIdentifier(feat.label || feat.id)
                const targetLabel = humanizeUvrIdentifier(uvrModel.features[targetId]?.label || targetId)
                const relationWord = request.type === 'EXCL' ? 'excludes' : 'requires'
                setStageNotice(`Added rule: ${sourceLabel} ${relationWord} ${targetLabel}`)
                return
            }

            const sourceId = canonicalizeUvrId(request.sourceFeatureId)
            const targetId = canonicalizeUvrId(request.targetFeatureId || '')
            const expr = request.expression?.trim()
                || (sourceId && targetId
                    ? (request.type === 'EXCL' ? `${sourceId} -> !${targetId}` : `${sourceId} -> ${targetId}`)
                    : '')
            if (!expr) {
                return
            }
            const fallbackName = sourceId && targetId
                ? `${sourceId}_${request.type.toLowerCase()}_${targetId}`
                : 'rule'
            const ruleName = request.name?.trim() || fallbackName
            const nextDoc = upsertUvrGlobalConstraint(doc, ruleName, expr)
            await bridge.applyDocument(nextDoc, { markModified: true })
            const canonicalRuleId = `ft_cst_${ruleName.replace(/^ft_cst_/i, '').replace(/\s+/g, '_')}`
            setFocusedPartModuleId(canonicalRuleId)
            setStageNotice(`Added rule "${humanizeUvrIdentifier(ruleName)}"`)
        }

        const handleUpdateConstraint = async (request: ModelGraphUpdateConstraintRequest) => {
            if (bridge.isReadOnly || !bridge.model) {
                return
            }
            const doc = toCustomDocument(serializeCustomLDrawGroup(bridge.model))
            if (request.scope === 'local') {
                const result = applyModelGraphLocalConstraintUpdate(doc, request)
                if (result.changed) {
                    await bridge.applyDocument(result.document, { markModified: true })
                }
                setFocusedPartModuleId(result.sourceFeatureId)
                const refreshedUvr = result.changed ? parseUvrModel(result.document) : uvrModel
                const sourceFeat = refreshedUvr.features[result.sourceFeatureId]
                const targetFeat = refreshedUvr.features[result.targetFeatureId]
                const sourceLabel = humanizeUvrIdentifier(sourceFeat?.label || result.sourceFeatureId)
                const targetLabel = humanizeUvrIdentifier(targetFeat?.label || result.targetFeatureId)
                const relationWord = result.type === 'EXCL' ? 'excludes' : 'requires'
                if (result.changed) {
                    setStageNotice(`Updated rule: ${sourceLabel} ${relationWord} ${targetLabel}`)
                }
                return
            }
            const nextDoc = updateUvrGlobalConstraint(doc, request.constraintId, {
                name: request.name,
                expression: request.expression
            })
            await bridge.applyDocument(nextDoc, { markModified: true })
            const canonicalRuleId = `ft_cst_${request.name.trim().replace(/^ft_cst_/i, '').replace(/\s+/g, '_')}`
            setFocusedPartModuleId(canonicalRuleId)
            setStageNotice(`Updated rule "${humanizeUvrIdentifier(request.name)}"`)
        }

        const handleRemoveConstraint = async (row: ModelGraphConstraintRowModel) => {
            if (bridge.isReadOnly || !bridge.model) {
                return
            }
            const doc = toCustomDocument(serializeCustomLDrawGroup(bridge.model))
            if (row.scope === 'local') {
                const sourceId = canonicalizeUvrId(row.sourceFeatureId)
                const feat = uvrModel.features[sourceId]
                if (!feat) {
                    return
                }
                const nextConstraints = removeUvrLocalConstraintTarget(feat.localConstraints, row.type, row.targetFeatureId)
                const nextDoc = updateUvrFeatureConstraints(doc, feat.id, nextConstraints)
                await bridge.applyDocument(nextDoc, { markModified: true })
                setFocusedPartModuleId(feat.id)
                setStageNotice(`Removed rule from "${humanizeUvrIdentifier(feat.label || feat.id)}"`)
                return
            }

            const constraintId = row.constraintId || row.key
            if (!constraintId) {
                return
            }
            const nextDoc = removeUvrGlobalConstraint(doc, constraintId)
            await bridge.applyDocument(nextDoc, { markModified: true })
            setStageNotice(`Removed rule "${humanizeUvrIdentifier(constraintId)}"`)
        }

        const handleInspectUvrFeature = (featureId: string) => {
            const canonical = canonicalizeUvrId(featureId)
            setFocusedPartModuleId(canonical)
            setHighlightedIds([canonical])
            bridge.openInspectorTab('tree')
        }

        const resolveInsertParent = (hoveredObject?: Object3D | null, activeModel?: Group): DropInsertTargetResult | null => {
            const targetModel = activeModel ?? bridge.model
            if (!targetModel) {
                return null
            }
            const resolved = resolveDropInsertTarget({
                activeModel: targetModel,
                hoveredObject,
                uvrModel,
                activeInsertTarget,
                selectedFeatureIds,
                activeFeatureIds: validation?.activeFeatureIds,
                previewConfigId,
                lastEditedFeatureId
            })
            lastDropResolutionRef.current = resolved
            return resolved
        }

        const onPartInsertedIntoSubmodel = (details: {
            part: Object3D
            parentGroup: Group
            submodelName?: string
            resolvedTarget?: DropInsertTargetResult
        }) => {
            if (!bridge.model || bridge.isReadOnly) {
                return
            }
            const resolved = details.resolvedTarget ?? lastDropResolutionRef.current ?? undefined
            const partId = String(details.part.userData?.['id'] || '')
            const { document: docWithPart, syncedMultiInstance } = serializeModelWithInsertedPart(
                bridge.model,
                details.parentGroup,
                details.submodelName,
                details.part
            )

            if (resolved?.needsAutoPartModuleForFeatureId && partId) {
                const featureId = resolved.needsAutoPartModuleForFeatureId
                const ensured = ensureUvrPartModuleForFeature(docWithPart, featureId)
                if (ensured.moduleSubmodelName) {
                    const reparented = reparentPartsInDocument(ensured.document, [partId], ensured.moduleSubmodelName)
                    const choiceLabel = resolved.label || humanizeUvrIdentifier(featureId)
                    void bridge.applyDocument(reparented, { markModified: true }).then(() => {
                        setLastEditedFeatureId(resolved.featureId ?? featureId)
                        setFocusedPartModuleId(canonicalizeUvrId(ensured.moduleSubmodelName))
                        bridge.selectPartById(partId)
                        if (bridge.revealInsertedNode) {
                            bridge.revealInsertedNode({
                                partId,
                                submodelName: ensured.moduleSubmodelName
                            })
                        } else {
                            bridge.openInspectorTab('tree')
                        }
                        setStageNotice(
                            resolved.pinnedTargetHiddenFallback
                                ? `Pinned target hidden — created Brick Group in "${choiceLabel}"`
                                : `Created Brick Group and added brick to "${choiceLabel}"`
                        )
                    })
                    return
                }
            }

            if (syncedMultiInstance) {
                void bridge.applyDocument(docWithPart, { markModified: true }).then(() => {
                    if (partId) {
                        bridge.selectPartById(partId)
                        if (bridge.revealInsertedNode) {
                            bridge.revealInsertedNode({
                                partId,
                                submodelName: details.submodelName
                            })
                        } else {
                            bridge.openInspectorTab('tree')
                        }
                    }
                })
            }

            if (resolved?.featureId) {
                setLastEditedFeatureId(resolved.featureId)
            }

            const targetName = resolved?.label
                || (details.submodelName ? humanizeUvrIdentifier(details.submodelName) : '')

            if (resolved?.pinnedTargetHiddenFallback) {
                setStageNotice(
                    details.parentGroup === bridge.model || !targetName
                        ? 'Pinned target hidden — added brick to build root'
                        : `Pinned target hidden — added brick to "${targetName}"`
                )
            } else if (details.parentGroup !== bridge.model && targetName) {
                setStageNotice(`Added brick to "${targetName}"`)
            }
        }

        const femBundle = buildFemEditorSlotBundle(bridge, femSimulation, modelSimulations)

        const conflictIds = showConflictsIn3D && uvrModel.isUvrModel
            ? collectConflictFeatureIds(uvrModel, activeTarget)
            : []
        const uvrHighlightedPaths = collectUvrSubmodelPaths(bridge.model, [...highlightedIds, ...conflictIds])
        const femHighlightedPaths = femBundle.highlightedPaths ?? []
        const mergedHighlightedPaths = Array.from(new Set([...uvrHighlightedPaths, ...femHighlightedPaths]))
        const highlightedPaths = mergedHighlightedPaths.length > 0 ? mergedHighlightedPaths : undefined

        const partGroupTargets: ModelGraphGroupTarget[] = uvrModel.isUvrModel
            ? Object.values(uvrModel.parts).map(part => ({
                id: part.id,
                label: humanizeUvrIdentifier(part.label || part.id),
                submodelName: part.submodelName
            }))
            : []

        const extraHistoryTabs = [
            {
                id: 'variants',
                label: 'Variants',
                icon: <VariantsIcon/>,
                render: () => (
                    <UvrEditorPanel
                        bridge={bridge}
                        uvrModel={uvrModel}
                        previewConfigId={previewConfigId}
                        onPreviewConfigChange={handlePreviewChange}
                        onHighlightIdsChange={setHighlightedIds}
                        selectedFeatureIds={activeSelectedFeatureIds}
                        onSelectedFeatureIdsChange={nextIds => {
                            isPreparingSaveRef.current = false
                            setHasUserEditedSelection(true)
                            setSelectedFeatureIds(nextIds)
                            setPreviewConfigId(findMatchingUvrConfigurationId(uvrModel, nextIds))
                        }}
                        showConflictsIn3D={showConflictsIn3D}
                        onShowConflictsIn3DChange={setShowConflictsIn3D}
                    />
                )
            }
        ]

        const resolvedPreviewCfg = previewConfigId
            ? findUvrConfiguration(uvrModel, previewConfigId)
            : undefined
        const activePreviewCfg = (
            resolvedPreviewCfg
            && sameFeatureSet(resolvedPreviewCfg.requiredFeatures, activeSelectedFeatureIds)
        )
            ? resolvedPreviewCfg
            : (matchingConfigId ? findUvrConfiguration(uvrModel, matchingConfigId) : undefined)

        const isFemStateSynced = Boolean(bridge.model && editorState.model === bridge.model)
        const targetLabel = getInsertTargetLabel(activeInsertTarget)
        const showStatusPill = Boolean(
            bridge.model && (uvrModel.isUvrModel || isFemStateSynced || activeInsertTarget || stageNotice)
        )

        const stageStatusPill = showStatusPill ? (
            <div className='editor-stage-status-pill' role='status'>
                {uvrModel.isUvrModel ? (
                    activePreviewCfg ? (
                        <span>Viewing Design: {humanizeUvrIdentifier(activePreviewCfg.name)}</span>
                    ) : (
                        <span>Custom mix</span>
                    )
                ) : femSimulation.status === 'done' && femSimulation.feedback ? (
                    <span>Strength: {femSimulation.feedback.headline}</span>
                ) : (
                    <span>
                        {femSimulation.partCount === 0
                            ? 'Empty mat · Drag bricks to build'
                            : `${femSimulation.partCount} brick${femSimulation.partCount === 1 ? '' : 's'} · Ready to build`}
                    </span>
                )}

                {activeInsertTarget && (
                    <span className='editor-stage-pill-target' title={`Adding bricks to ${targetLabel}`}>
                        <PinIcon/>
                        <span>Target: {targetLabel}</span>
                        <button
                            type='button'
                            className='editor-stage-pill-clear'
                            title='Unpin brick target'
                            aria-label='Unpin brick target'
                            onClick={() => setActiveInsertTarget(null)}
                        >
                            <CloseIcon/>
                        </button>
                    </span>
                )}

                {stageNotice && (
                    <span className='editor-stage-pill-notice'>{stageNotice}</span>
                )}
            </div>
        ) : undefined

        const tierInfo = findSelectionTierTag(bridge.selection.part)
        const selectedPartIds = Array.from(
            new Set(
                bridge.selection.parts
                    .map(part => toDocumentPartId(String(part.userData?.['id'] || '')))
                    .filter(Boolean)
            )
        )
        const selectionHasNonRootPart = Boolean(
            bridge.model && bridge.selection.parts.some(part => part.parent && part.parent !== bridge.model)
        )

        const moveDropdownItems: ToolbarDropdownItem[] = [
            ...partGroupTargets.map(target => ({
                key: target.id,
                label: target.label,
                icon: <PartIcon/>,
                onSelect: () => handleMoveSelectionToGroup(target.submodelName)
            })),
            ...(partGroupTargets.length > 0 && selectionHasNonRootPart
                ? [{ kind: 'separator' as const, key: 'sep-root' }]
                : []),
            ...(selectionHasNonRootPart
                ? [{
                    key: 'move-to-root',
                    label: 'Root (Unassigned)',
                    onSelect: () => handleMoveSelectionToGroup(null)
                }]
                : [])
        ]

        const handleMakeBrickGroup = () => {
            if (bridge.isReadOnly || !bridge.model || selectedPartIds.length === 0) {
                bridge.openInspectorTab('tree')
                return
            }
            let nextIdx = Object.keys(uvrModel.parts).length + 1
            while (uvrModel.parts[canonicalizeUvrId(`pt_group_${nextIdx}`)]) {
                nextIdx++
            }
            const rawName = `group_${nextIdx}`
            const targetSubName = `pt_${rawName}.ldr`
            const doc = toCustomDocument(serializeCustomLDrawGroup(bridge.model))
            const withModule = createUvrPartModule(doc, rawName, [], true)
            const reparented = reparentPartsInDocument(withModule, selectedPartIds, targetSubName)
            const friendlyLabel = humanizeUvrIdentifier(targetSubName)
            void bridge.applyDocument(reparented, { markModified: true }).then(() => {
                setFocusedPartModuleId(canonicalizeUvrId(targetSubName))
                setStageNotice(`Created Brick Group "${friendlyLabel}"`)
                bridge.openInspectorTab('tree')
            })
        }

        const uvrSelectionActions = bridge.selection.parts.length > 0 ? (
            <>
                {tierInfo && (
                    <span className='uvr-selection-tier' title={`${tierInfo.tierLabel}: ${tierInfo.friendlyName}`}>
                        {tierInfo.tierLabel}: {tierInfo.friendlyName}
                    </span>
                )}
                {!bridge.isReadOnly && moveDropdownItems.length > 0 && (
                    <ToolbarDropdown
                        label='Move to Brick Group'
                        icon={<PartIcon/>}
                        ariaLabel='Move to Brick Group'
                        title='Move selected bricks into a Brick Group'
                        className='uvr-selection-move-dropdown'
                        items={moveDropdownItems}
                    />
                )}
                {(!bridge.isReadOnly || !tierInfo) && (
                    <ToolbarButton
                        label='Make Brick Group'
                        icon={<VariantsIcon/>}
                        variant='info'
                        className='uvr-selection-wrap-btn'
                        title='Group selected bricks into a reusable Brick Group'
                        ariaLabel='Make Brick Group'
                        onClick={handleMakeBrickGroup}
                    />
                )}
            </>
        ) : null

        const extraSelectionActions = (femBundle.extraSelectionActions || uvrSelectionActions) ? (
            <>
                {femBundle.extraSelectionActions}
                {uvrSelectionActions}
            </>
        ) : undefined

        const uvrFeatureOptions: FormulaFeatureOption[] | undefined = uvrModel.isUvrModel
            ? Object.values(uvrModel.features).map(feat => {
                const parentId = feat.parentIds[0]
                const parentFeat = parentId ? uvrModel.features[parentId] : undefined
                const groupLabel = parentFeat
                    ? humanizeUvrIdentifier(parentFeat.label || parentFeat.id)
                    : undefined
                return {
                    id: feat.id,
                    label: humanizeUvrIdentifier(feat.label || feat.id),
                    ...(groupLabel ? { groupLabel } : {})
                }
            })
            : undefined

        const namedVariants = uvrModel.isUvrModel
            ? uvrModel.configurations.map(cfg => ({
                id: cfg.id,
                name: humanizeUvrIdentifier(cfg.name)
            }))
            : undefined

        return {
            extraHistoryTabs,
            extraPaletteTabs: femBundle.extraPaletteTabs,
            extraSelectionActions,
            highlightedPaths,
            resolveInsertParent: uvrModel.isUvrModel ? resolveInsertParent : undefined,
            onPartInsertedIntoSubmodel: uvrModel.isUvrModel ? onPartInsertedIntoSubmodel : undefined,
            isDrawerExpanded,
            onToggleDrawerExpanded: handleToggleDrawerExpanded,
            onReparentParts: handleReparentParts,
            onInsertNode: !bridge.isReadOnly ? handleInsertHierarchyNode : undefined,
            onUpdateNode: !bridge.isReadOnly ? handleUpdateHierarchyNode : undefined,
            focusedPartModuleId,
            onInspectUvrFeature: handleInspectUvrFeature,
            uvrVariantSelectionEnabled: uvrModel.isUvrModel,
            namedVariants,
            selectedVariantId: uvrModel.isUvrModel ? matchingConfigId : undefined,
            onSelectNamedVariant: uvrModel.isUvrModel
                ? (variantId: string) => {
                    if (variantId) {
                        handlePreviewChange(variantId)
                    }
                }
                : undefined,
            selectedFeatureIds: uvrModel.isUvrModel ? activeSelectedFeatureIds : undefined,
            activeFeatureIds: validation?.activeFeatureIds,
            onToggleFeatureSelection: uvrModel.isUvrModel ? handleToggleFeatureFromParts : undefined,
            onActivateFeatureSelection: uvrModel.isUvrModel ? handleActivateFeatureFromParts : undefined,
            canSaveCurrentVariant,
            onSaveCurrentVariant: canSaveCurrentVariant ? handleSaveCurrentVariant : undefined,
            uvrFeatureOptions,
            constraintViolations: validation?.violations,
            onInsertConstraint: uvrModel.isUvrModel && !bridge.isReadOnly ? handleInsertConstraint : undefined,
            onUpdateConstraint: uvrModel.isUvrModel && !bridge.isReadOnly ? handleUpdateConstraint : undefined,
            onRemoveConstraint: uvrModel.isUvrModel && !bridge.isReadOnly ? handleRemoveConstraint : undefined,
            onFocusFeature: uvrModel.isUvrModel ? handleFocusFeatureFromGraph : undefined,
            stageStatusPill,
            simulations: femBundle.simulations,
            onSelectSimulation: femBundle.onSelectSimulation,
            onPrepareSave: () => {
                handlePrepareSave()
                femBundle.onPrepareSave?.()
            },
            onVersionSaved: async version => {
                isPreparingSaveRef.current = false
                await femBundle.onVersionSaved?.(version)
            },
            onDisposeOverlay: femBundle.onDisposeOverlay
        }
    }, [
        activeInsertTarget,
        editorState.model,
        femSimulation,
        focusedPartModuleId,
        getUvrForBridge,
        hasUserEditedSelection,
        highlightedIds,
        handleToggleDrawerExpanded,
        isDrawerExpanded,
        lastEditedFeatureId,
        modelSimulations,
        previewConfigId,
        selectedFeatureIds,
        showConflictsIn3D,
        stageNotice
    ])

    return (
        <ProductVersionEditorView
            slotProvider={slotProvider}
            onModelStateChange={handleModelStateChange}
        />
    )
}
