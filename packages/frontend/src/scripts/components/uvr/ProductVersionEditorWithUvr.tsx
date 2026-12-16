import * as React from 'react'

import shortid from 'shortid'
import { Group, Object3D } from 'three'

import {
    addUvrLocalConstraintTarget,
    canonicalizeUvrId,
    computeDocumentPatch,
    ConstraintOperation,
    CustomLDrawDocument,
    deriveUvrVariant,
    findUvrConfiguration,
    insertUvrHierarchyNode,
    parseUvrModel,
    removeUvrConfiguration,
    removeUvrGlobalConstraint,
    removeUvrLocalConstraintTarget,
    SubmodelOperation,
    toDocumentPartId,
    updateUvrFeatureConstraints,
    updateUvrGlobalConstraint,
    upsertUvrConfiguration,
    upsertUvrGlobalConstraint,
    UvrModel,
    VariantOperation,
    validateUvrSelection
} from 'productboard-ldraw'

import { collectUvrSubmodelPaths } from './UvrEditorPanel'
import { getInitialResolvedTheme, useOptionalTheme } from '../../contexts/Theme'
import { serializeCustomLDrawGroup } from '../../functions/editor'
import { humanizeUvrIdentifier } from '../../functions/plainLabels'
import {
    activateUvrFeatureSelection,
    applyUvrVisibilityFilter,
    buildUvrFeatureOptions,
    buildUvrNamedVariantOptions,
    defaultFeatureSelection,
    DropInsertTargetResult,
    findMatchingUvrConfigurationId,
    resolveDropInsertTarget,
    sameFeatureSet,
    toggleUvrFeatureSelection
} from '../../functions/uvrStudioHelpers'
import { useFemSimulation } from '../../hooks/useFemSimulation'
import { useModelSimulations } from '../../hooks/useModelSimulations'
import { useUvrVariantPreviews } from '../../hooks/useUvrVariantPreviews'
import { buildFemEditorSlotBundle } from '../editor/SimulationPanel'
import { useCompactLayout } from '../layout/BorderLayout'
import { EditorModelState, EditorSlotBridge, EditorSlotBundle, ProductVersionEditorView } from '../views/ProductVersionEditor'
import {
    applyModelGraphLocalConstraintUpdate,
    applyModelGraphNodeUpdate,
    ModelGraphConstraintRequest,
    ModelGraphConstraintRowModel,
    ModelGraphInsertNodeRequest,
    ModelGraphUpdateConstraintRequest,
    ModelGraphUpdateNodeRequest
} from '../widgets/ModelGraph'

const EMPTY_DOC: CustomLDrawDocument = { version: 2, parts: [], submodels: [] }

export const applyVisibilityFilter = applyUvrVisibilityFilter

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

function arraysEqual(a: string[], b: string[]): boolean {
    return a.length === b.length && a.every((item, idx) => item === b[idx])
}

export const ProductVersionEditorWithUvr: React.FC = () => {
    const isCompactLayout = useCompactLayout()
    const [previewConfigId, setPreviewConfigId] = React.useState<string | null>(null)
    const [selectedFeatureIds, setSelectedFeatureIds] = React.useState<string[]>([])
    const [hasUserEditedSelection, setHasUserEditedSelection] = React.useState(false)
    const [highlightedIds, setHighlightedIds] = React.useState<string[]>([])
    const [lastEditedFeatureId, setLastEditedFeatureId] = React.useState<string | null>(null)
    const [focusedPartModuleId, setFocusedPartModuleId] = React.useState<string | null>(null)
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

    const applyVisibilityRef = React.useRef<EditorSlotBridge['applyDisplayVisibility'] | null>(null)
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
    const resolvedTheme = useOptionalTheme()?.resolvedTheme ?? getInitialResolvedTheme()
    useUvrVariantPreviews(currentUvr, resolvedTheme)

    // Sync query params (?preset=...), model switches, and stale selection IDs
    React.useEffect(() => {
        const modelChanged = editorState.model !== lastSyncedModelRef.current
        if (modelChanged) {
            isPreparingSaveRef.current = false
            lastSyncedModelRef.current = editorState.model
            lastSyncedQueryKeyRef.current = ''
            lastDropResolutionRef.current = null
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
            applyVisibilityRef.current?.(model => {
                applyVisibilityFilter(model, targetSubmodels)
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
        applyVisibilityRef.current = bridge.applyDisplayVisibility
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
            const patch = computeDocumentPatch(doc, nextDoc, [canonicalId])
            await bridge.commitDocumentOperation(
                nextDoc,
                new VariantOperation(shortid(), bridge.currentUserId || '', '', Date.now(), 'upsert', patch)
            )
            setPreviewConfigId(canonicalId)
            setHasUserEditedSelection(true)
            setSelectedFeatureIds([...activeSelectedFeatureIds])
            setStageNotice(`Saved variant "${humanizeUvrIdentifier(canonicalId)}"`)
        }

        const handleDeleteNamedVariant = async (variantId: string) => {
            if (bridge.isReadOnly || !bridge.model || !uvrModel.isUvrModel) {
                return
            }
            const targetCfg = findUvrConfiguration(uvrModel, variantId)
            if (!targetCfg) {
                return
            }
            const friendlyName = humanizeUvrIdentifier(targetCfg.name)
            const doc = toCustomDocument(serializeCustomLDrawGroup(bridge.model))
            const nextDoc = removeUvrConfiguration(doc, targetCfg.id)
            const patch = computeDocumentPatch(doc, nextDoc, [targetCfg.id])
            await bridge.commitDocumentOperation(
                nextDoc,
                new VariantOperation(shortid(), bridge.currentUserId || '', '', Date.now(), 'delete', patch)
            )
            setPreviewConfigId(prev => (prev && canonicalizeUvrId(prev) === targetCfg.id ? null : prev))
            setHasUserEditedSelection(true)
            setSelectedFeatureIds([...activeSelectedFeatureIds])
            setStageNotice(`Removed variant "${friendlyName}"`)
        }

        const handleReparentParts = (partIds: string[], targetSubmodelName: string | null) => {
            const normalizedPartIds = Array.from(
                new Set(partIds.map(toDocumentPartId).filter(Boolean))
            )
            if (bridge.isReadOnly || !bridge.model || normalizedPartIds.length === 0) {
                return
            }
            const targetLabel = targetSubmodelName
                ? humanizeUvrIdentifier(targetSubmodelName)
                : 'Build Root'
            bridge.reparentParts(normalizedPartIds, targetSubmodelName)
            setFocusedPartModuleId(targetSubmodelName ? canonicalizeUvrId(targetSubmodelName) : null)
            setStageNotice(`Moved ${normalizedPartIds.length} brick${normalizedPartIds.length === 1 ? '' : 's'} to ${targetLabel}`)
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
            const patch = computeDocumentPatch(doc, result.document, [result.canonicalId, result.submodelName])
            await bridge.commitDocumentOperation(
                result.document,
                new SubmodelOperation(shortid(), bridge.currentUserId || '', '', Date.now(), 'insert', patch)
            )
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
                const action = result.previousCanonicalId && result.canonicalId && result.previousCanonicalId !== result.canonicalId
                    ? 'rename'
                    : 'update'
                const patch = computeDocumentPatch(doc, result.document, [result.canonicalId, result.submodelName])
                await bridge.commitDocumentOperation(
                    result.document,
                    new SubmodelOperation(shortid(), bridge.currentUserId || '', '', Date.now(), action, patch)
                )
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
                const patch = computeDocumentPatch(doc, nextDoc, [feat.id, targetId])
                await bridge.commitDocumentOperation(
                    nextDoc,
                    new ConstraintOperation(shortid(), bridge.currentUserId || '', '', Date.now(), 'local', patch)
                )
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
            const canonicalRuleId = `ft_cst_${ruleName.replace(/^ft_cst_/i, '').replace(/\s+/g, '_')}`
            const patch = computeDocumentPatch(doc, nextDoc, [canonicalRuleId])
            await bridge.commitDocumentOperation(
                nextDoc,
                new ConstraintOperation(shortid(), bridge.currentUserId || '', '', Date.now(), 'global', patch)
            )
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
                    const patch = computeDocumentPatch(doc, result.document, [result.sourceFeatureId, result.targetFeatureId])
                    await bridge.commitDocumentOperation(
                        result.document,
                        new ConstraintOperation(shortid(), bridge.currentUserId || '', '', Date.now(), 'local', patch)
                    )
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
            const canonicalRuleId = `ft_cst_${request.name.trim().replace(/^ft_cst_/i, '').replace(/\s+/g, '_')}`
            const patch = computeDocumentPatch(doc, nextDoc, [request.constraintId, canonicalRuleId])
            await bridge.commitDocumentOperation(
                nextDoc,
                new ConstraintOperation(shortid(), bridge.currentUserId || '', '', Date.now(), 'global', patch)
            )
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
                const patch = computeDocumentPatch(doc, nextDoc, [feat.id, row.targetFeatureId])
                await bridge.commitDocumentOperation(
                    nextDoc,
                    new ConstraintOperation(shortid(), bridge.currentUserId || '', '', Date.now(), 'local', patch)
                )
                setFocusedPartModuleId(feat.id)
                setStageNotice(`Removed rule from "${humanizeUvrIdentifier(feat.label || feat.id)}"`)
                return
            }

            const constraintId = row.constraintId || row.key
            if (!constraintId) {
                return
            }
            const nextDoc = removeUvrGlobalConstraint(doc, constraintId)
            const patch = computeDocumentPatch(doc, nextDoc, [constraintId])
            await bridge.commitDocumentOperation(
                nextDoc,
                new ConstraintOperation(shortid(), bridge.currentUserId || '', '', Date.now(), 'global', patch)
            )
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

            if (syncedMultiInstance) {
                const currentDoc = toCustomDocument(serializeCustomLDrawGroup(bridge.model))
                const patch = computeDocumentPatch(currentDoc, docWithPart, [partId])
                void bridge.commitDocumentOperation(
                    docWithPart,
                    new SubmodelOperation(shortid(), bridge.currentUserId || '', '', Date.now(), 'update', patch)
                ).then(() => {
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

            if (details.parentGroup !== bridge.model && targetName) {
                setStageNotice(`Added brick to "${targetName}"`)
            }
        }

        const femBundle = buildFemEditorSlotBundle(bridge, femSimulation, modelSimulations)

        const uvrHighlightedPaths = collectUvrSubmodelPaths(bridge.model, highlightedIds)
        const femHighlightedPaths = femBundle.highlightedPaths ?? []
        const mergedHighlightedPaths = Array.from(new Set([...uvrHighlightedPaths, ...femHighlightedPaths]))
        const highlightedPaths = mergedHighlightedPaths.length > 0 ? mergedHighlightedPaths : undefined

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
        const showStatusPill = Boolean(
            bridge.model && (uvrModel.isUvrModel || isFemStateSynced || stageNotice)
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

                {stageNotice && (
                    <span className='editor-stage-pill-notice'>{stageNotice}</span>
                )}
            </div>
        ) : undefined

        const uvrFeatureOptions = buildUvrFeatureOptions(uvrModel)

        const namedVariants = buildUvrNamedVariantOptions(uvrModel)

        return {
            extraPaletteTabs: femBundle.extraPaletteTabs,
            extraSelectionActions: femBundle.extraSelectionActions,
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
            onDeleteNamedVariant: uvrModel.isUvrModel && !bridge.isReadOnly ? handleDeleteNamedVariant : undefined,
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
        stageNotice
    ])

    return (
        <ProductVersionEditorView
            slotProvider={slotProvider}
            onModelStateChange={handleModelStateChange}
        />
    )
}
