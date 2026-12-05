import * as React from 'react'

import { Group, Object3D } from 'three'

import {
    addUvrFeatureNode,
    assignPartModuleToFeature,
    canonicalizeUvrId,
    createFpvDroneUvrDocument,
    createUvrPartModule,
    CustomLDrawDocument,
    CustomLDrawModelPart,
    deleteUvrFeatureNode,
    deriveUvrVariant,
    exportUvrToUvl,
    isEditableModelObject,
    parseUvrModel,
    removeUvrConfiguration,
    removeUvrGlobalConstraint,
    renameUvrSubmodel,
    reparentUvrFeatureNode,
    updateUvrFeatureConstraints,
    updateUvrFeatureMetadata,
    upsertUvrConfiguration,
    upsertUvrGlobalConstraint,
    UvrFeatureNature,
    UvrFeaturePresence,
    UvrGroupLogic,
    UvrLocalConstraint,
    UvrLocalConstraintType,
    UvrModel,
    validateBooleanExpression,
    validateUvrSelection
} from 'productboard-ldraw'

import {
    FeatureTreeMode,
    UVR_PART_MODULE_DRAG_MIME,
    UvrFeatureTreeGraph
} from './UvrFeatureTreeGraph'
import { serializeCustomLDrawGroup } from '../../functions/editor'
import {
    getPlainPartLabel,
    humanizeGlobalConstraintExpr,
    humanizeUvrIdentifier,
    humanizeUvrViolation
} from '../../functions/plainLabels'
import {
    applyConstraintAutoFixSelection,
    computeBomDeltaLabels,
    defaultFeatureSelection,
    InsertTargetAnchor,
    sameFeatureSet,
    ViewportDisplayMode,
    wrapDocumentAsVariantKit
} from '../../functions/uvrStudioHelpers'
import { getObjectMaterialCode } from '../../loaders/ldraw'
import {
    AddIcon,
    CheckIcon,
    ChevronDownIcon,
    ChevronLeftIcon,
    ChevronRightIcon,
    CloseIcon,
    ConflictIcon,
    DeleteIcon,
    DownloadIcon,
    HideIcon,
    LinkIcon,
    PartIcon,
    PinIcon,
    PlayIcon,
    SaveIcon,
    ShowIcon,
    VariantsIcon
} from '../icons/EditorIcons'
import { SignatureSidebarSearch } from '../layout/SignatureSidebar'
import { SignatureTabItem, SignatureTabPanel, SignatureTabs } from '../tabs/SignatureTabs'
import type { EditorSlotBridge } from '../views/ProductVersionEditor'

export type UvrTierTab = 'configs' | 'features' | 'parts'
export type { FeatureTreeMode }

export interface UvrEditorPanelProps {
    bridge: EditorSlotBridge
    uvrModel: UvrModel
    activeTierTab?: UvrTierTab
    onTierTabChange?: (tab: UvrTierTab) => void
    previewConfigId?: string | null
    onPreviewConfigChange?: (configId: string | null) => void
    highlightedIds?: string[]
    onHighlightIdsChange?: (ids: string[]) => void
    mode?: FeatureTreeMode
    onModeChange?: (mode: FeatureTreeMode) => void
    previewDisplayMode?: ViewportDisplayMode
    onPreviewDisplayModeChange?: (mode: ViewportDisplayMode) => void
    selectedFeatureIds?: string[]
    onSelectedFeatureIdsChange?: (ids: string[]) => void
    activeInsertTarget?: InsertTargetAnchor | null
    onActiveInsertTargetChange?: (anchor: InsertTargetAnchor | null) => void
    focusedFeatureId?: string | null
    onFocusFeature?: (featureId: string | null) => void
    hoveredFeatureId?: string | null
    onHoverFeature?: (featureId: string | null) => void
    showConflictsIn3D?: boolean
    onShowConflictsIn3DChange?: (show: boolean) => void
    compareActive?: boolean
    onCompareActiveChange?: (active: boolean) => void
    comparePresetId?: string
    onComparePresetIdChange?: (presetId: string) => void
    splitRatio?: number
    onSplitRatioChange?: (ratio: number) => void
    isDrawerExpanded?: boolean
    onToggleExpanded?: () => void
    onInspectPartModule?: (moduleId: string) => void
    onOpenDeriveSaveModal?: (selectedFeatureIds?: string[]) => void
}

export function collectUvrSubmodelPaths(root: Group | undefined, canonicalTargetIds: string[]): string[] {
    if (!root || canonicalTargetIds.length === 0) {
        return []
    }
    const targetSet = new Set(canonicalTargetIds.map(id => canonicalizeUvrId(id)))
    const paths: string[] = []

    const visit = (node: Object3D, path: string) => {
        if (node.userData?.['isSubmodel']) {
            const subName = String(node.userData['submodel'] || node.name || '')
            if (targetSet.has(canonicalizeUvrId(subName))) {
                paths.push(path)
                return
            }
        }
        for (let idx = 0; idx < node.children.length; idx++) {
            visit(node.children[idx], `${path}-${idx}`)
        }
    }

    visit(root, '0')
    return paths
}

function downloadTextFile(filename: string, content: string, mimeType = 'text/plain;charset=utf-8'): void {
    if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof Blob === 'undefined') {
        return
    }
    const blob = new Blob([content], { type: mimeType })
    const objectUrl = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = objectUrl
    link.download = filename
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(objectUrl)
}

function sanitizeExportBaseName(rawName: string | undefined): string {
    const trimmed = (rawName || 'kit_design').replace(/\.(ldr|uvl)$/i, '').trim()
    return trimmed.replace(/[^a-zA-Z0-9._-]+/g, '_') || 'kit_design'
}

export const UvrEditorPanel: React.FC<UvrEditorPanelProps> = ({
    bridge,
    uvrModel,
    activeTierTab,
    onTierTabChange,
    previewConfigId,
    onPreviewConfigChange,
    highlightedIds,
    onHighlightIdsChange,
    mode,
    onModeChange,
    previewDisplayMode,
    onPreviewDisplayModeChange,
    selectedFeatureIds,
    onSelectedFeatureIdsChange,
    activeInsertTarget,
    onActiveInsertTargetChange,
    focusedFeatureId,
    onFocusFeature,
    hoveredFeatureId,
    onHoverFeature,
    showConflictsIn3D,
    onShowConflictsIn3DChange,
    compareActive,
    onCompareActiveChange,
    comparePresetId,
    onComparePresetIdChange,
    splitRatio,
    onSplitRatioChange,
    isDrawerExpanded,
    onToggleExpanded,
    onInspectPartModule,
    onOpenDeriveSaveModal
}) => {
    const [internalMode, setInternalMode] = React.useState<FeatureTreeMode>(
        activeTierTab === 'parts' || activeTierTab === 'features' ? 'structure' : 'configure'
    )
    const [internalDisplayMode, setInternalDisplayMode] = React.useState<ViewportDisplayMode>('150-ghost')
    const [internalSelectedFeatureIds, setInternalSelectedFeatureIds] = React.useState<string[]>(() =>
        uvrModel.isUvrModel ? defaultFeatureSelection(uvrModel) : []
    )
    const [internalPreviewConfigId, setInternalPreviewConfigId] = React.useState<string | null>(null)
    const [internalHighlightedIds, setInternalHighlightedIds] = React.useState<string[]>([])
    const [internalInsertTarget, setInternalInsertTarget] = React.useState<InsertTargetAnchor | null>(null)
    const [internalFocusedFeatureId, setInternalFocusedFeatureId] = React.useState<string | null>(null)
    const [internalHoveredFeatureId, setInternalHoveredFeatureId] = React.useState<string | null>(null)
    const [internalShowConflictsIn3D, setInternalShowConflictsIn3D] = React.useState(false)
    const [internalCompareActive, setInternalCompareActive] = React.useState(false)
    const [internalComparePresetId, setInternalComparePresetId] = React.useState('')
    const [internalSplitRatio, setInternalSplitRatio] = React.useState(50)
    const [internalExpanded, setInternalExpanded] = React.useState(false)

    const [searchQuery, setSearchQuery] = React.useState('')
    const [statusNote, setStatusNote] = React.useState<string>()

    // Ready-Designs form
    const [showNewConfig, setShowNewConfig] = React.useState(false)
    const [newConfigName, setNewConfigName] = React.useState('')
    const [newConfigFeatures, setNewConfigFeatures] = React.useState<string[]>([])

    // Structure extras: Brick Groups & Rules
    const [brickGroupsExpanded, setBrickGroupsExpanded] = React.useState(activeTierTab === 'parts')
    const [showNewPart, setShowNewPart] = React.useState(false)
    const [newPartName, setNewPartName] = React.useState('')

    const [rulesExpanded, setRulesExpanded] = React.useState(false)
    const [showNewGlobal, setShowNewGlobal] = React.useState(false)
    const [globalName, setGlobalName] = React.useState('')
    const [ruleSourceId, setRuleSourceId] = React.useState('')
    const [ruleRelation, setRuleRelation] = React.useState<'needs' | 'excludes'>('needs')
    const [ruleTargetId, setRuleTargetId] = React.useState('')
    const [showAdvancedGlobal, setShowAdvancedGlobal] = React.useState(false)
    const [globalExpr, setGlobalExpr] = React.useState('')

    // Parts Used BOM
    const [bomExpanded, setBomExpanded] = React.useState(false)

    const activeMode: FeatureTreeMode = mode ?? internalMode
    const activeDisplayMode: ViewportDisplayMode = previewDisplayMode ?? internalDisplayMode
    const effectiveSelectedFeatureIds = selectedFeatureIds ?? internalSelectedFeatureIds
    const effectivePreviewConfigId = previewConfigId !== undefined ? previewConfigId : internalPreviewConfigId
    const effectiveHighlightedIds = highlightedIds ?? internalHighlightedIds
    const effectiveInsertTarget = activeInsertTarget !== undefined ? activeInsertTarget : internalInsertTarget
    const effectiveFocusedFeatureId = focusedFeatureId !== undefined ? focusedFeatureId : internalFocusedFeatureId
    const effectiveHoveredFeatureId = hoveredFeatureId !== undefined ? hoveredFeatureId : internalHoveredFeatureId
    const effectiveShowConflictsIn3D = showConflictsIn3D ?? internalShowConflictsIn3D
    const effectiveCompareActive = compareActive ?? internalCompareActive
    const effectiveSplitRatio = splitRatio ?? internalSplitRatio
    const effectiveDrawerExpanded = isDrawerExpanded ?? internalExpanded

    const setActiveMode = React.useCallback((next: FeatureTreeMode) => {
        if (mode === undefined) {
            setInternalMode(next)
        }
        onModeChange?.(next)
        if (next === 'configure') {
            onTierTabChange?.('configs')
        } else {
            onTierTabChange?.('features')
        }
    }, [mode, onModeChange, onTierTabChange])

    const setDisplayMode = React.useCallback((next: ViewportDisplayMode) => {
        if (previewDisplayMode === undefined) {
            setInternalDisplayMode(next)
        }
        onPreviewDisplayModeChange?.(next)
    }, [onPreviewDisplayModeChange, previewDisplayMode])

    const setSelectedIds = React.useCallback((next: string[]) => {
        if (selectedFeatureIds === undefined) {
            setInternalSelectedFeatureIds(next)
        }
        onSelectedFeatureIdsChange?.(next)
    }, [onSelectedFeatureIdsChange, selectedFeatureIds])

    const setPreviewConfig = React.useCallback((next: string | null) => {
        if (previewConfigId === undefined) {
            setInternalPreviewConfigId(next)
        }
        onPreviewConfigChange?.(next)
    }, [onPreviewConfigChange, previewConfigId])

    const setHighlights = React.useCallback((next: string[]) => {
        if (highlightedIds === undefined) {
            setInternalHighlightedIds(next)
        }
        onHighlightIdsChange?.(next)
    }, [highlightedIds, onHighlightIdsChange])

    const setInsertTarget = React.useCallback((next: InsertTargetAnchor | null) => {
        if (activeInsertTarget === undefined) {
            setInternalInsertTarget(next)
        }
        onActiveInsertTargetChange?.(next)
    }, [activeInsertTarget, onActiveInsertTargetChange])

    const setFocus = React.useCallback((next: string | null) => {
        if (focusedFeatureId === undefined) {
            setInternalFocusedFeatureId(next)
        }
        onFocusFeature?.(next)
    }, [focusedFeatureId, onFocusFeature])

    const setHover = React.useCallback((next: string | null) => {
        if (hoveredFeatureId === undefined) {
            setInternalHoveredFeatureId(next)
        }
        onHoverFeature?.(next)
    }, [hoveredFeatureId, onHoverFeature])

    const setShowConflicts = React.useCallback((next: boolean) => {
        if (showConflictsIn3D === undefined) {
            setInternalShowConflictsIn3D(next)
        }
        onShowConflictsIn3DChange?.(next)
    }, [onShowConflictsIn3DChange, showConflictsIn3D])

    const setCompare = React.useCallback((next: boolean) => {
        if (compareActive === undefined) {
            setInternalCompareActive(next)
        }
        onCompareActiveChange?.(next)
    }, [compareActive, onCompareActiveChange])

    const setComparePreset = React.useCallback((next: string) => {
        if (comparePresetId === undefined) {
            setInternalComparePresetId(next)
        }
        onComparePresetIdChange?.(next)
    }, [comparePresetId, onComparePresetIdChange])

    const setRatio = React.useCallback((next: number) => {
        if (splitRatio === undefined) {
            setInternalSplitRatio(next)
        }
        onSplitRatioChange?.(next)
    }, [onSplitRatioChange, splitRatio])

    const handleToggleDrawerExpanded = React.useCallback(() => {
        if (onToggleExpanded) {
            onToggleExpanded()
            return
        }
        setInternalExpanded(prev => !prev)
    }, [onToggleExpanded])

    // Sync legacy activeTierTab transitions (e.g. "Make Brick Group" from ProductVersionEditorWithUvr before P3-D)
    const prevTierTabRef = React.useRef<UvrTierTab | undefined>(activeTierTab)
    React.useEffect(() => {
        if (activeTierTab === prevTierTabRef.current) {
            return
        }
        prevTierTabRef.current = activeTierTab
        if (activeTierTab === 'parts') {
            if (mode === undefined) {
                setInternalMode('structure')
            }
            onModeChange?.('structure')
            setBrickGroupsExpanded(true)
        } else if (activeTierTab === 'features') {
            if (mode === undefined) {
                setInternalMode('structure')
            }
            onModeChange?.('structure')
        } else if (activeTierTab === 'configs') {
            if (mode === undefined) {
                setInternalMode('configure')
            }
            onModeChange?.('configure')
        }
    }, [activeTierTab, mode, onModeChange])

    // Sync uncontrolled feature selection when UVR model transitions or IDs get stale
    const wasUvrRef = React.useRef(uvrModel.isUvrModel)
    React.useEffect(() => {
        if (selectedFeatureIds !== undefined) {
            wasUvrRef.current = uvrModel.isUvrModel
            return
        }
        if (!uvrModel.isUvrModel) {
            if (internalSelectedFeatureIds.length > 0) {
                setInternalSelectedFeatureIds([])
            }
            wasUvrRef.current = false
            return
        }
        if (!wasUvrRef.current) {
            setInternalSelectedFeatureIds(defaultFeatureSelection(uvrModel))
            wasUvrRef.current = true
            return
        }
        const validIds = internalSelectedFeatureIds.filter(id => Boolean(uvrModel.features[id]))
        if (validIds.length !== internalSelectedFeatureIds.length) {
            setInternalSelectedFeatureIds(validIds.length > 0 ? validIds : defaultFeatureSelection(uvrModel))
        }
    }, [internalSelectedFeatureIds, selectedFeatureIds, uvrModel])

    // Sync uncontrolled selection when external previewConfigId changes
    const prevPreviewConfigRef = React.useRef<string | null | undefined>(previewConfigId)
    React.useEffect(() => {
        if (previewConfigId === prevPreviewConfigRef.current) {
            return
        }
        prevPreviewConfigRef.current = previewConfigId
        if (selectedFeatureIds !== undefined || !previewConfigId) {
            return
        }
        const matchedCfg = uvrModel.configurations.find(c => c.id === previewConfigId)
        if (matchedCfg) {
            setInternalSelectedFeatureIds([...matchedCfg.requiredFeatures])
        }
    }, [previewConfigId, selectedFeatureIds, uvrModel.configurations])

    const featureById = React.useMemo(
        () => new Map(Object.entries(uvrModel.features)),
        [uvrModel.features]
    )
    const allFeatures = React.useMemo(() => Object.values(uvrModel.features), [uvrModel.features])
    const allPartModules = React.useMemo(() => Object.values(uvrModel.parts), [uvrModel.parts])

    const effectiveComparePresetId = React.useMemo(() => {
        const requested = comparePresetId ?? internalComparePresetId
        if (requested && uvrModel.configurations.some(c => c.id === requested)) {
            return requested
        }
        const alternate = uvrModel.configurations.find(c => c.id !== effectivePreviewConfigId)
        return alternate?.id ?? uvrModel.configurations[0]?.id ?? ''
    }, [comparePresetId, effectivePreviewConfigId, internalComparePresetId, uvrModel.configurations])

    const getCurrentDoc = React.useCallback((): CustomLDrawDocument => {
        if (!bridge.model) {
            return uvrModel.document
        }
        const serialized = serializeCustomLDrawGroup(bridge.model)
        return parseUvrModel(serialized).document
    }, [bridge.model, uvrModel.document])

    const applyUvrUpdate = React.useCallback(async (
        nextDoc: CustomLDrawDocument,
        options?: { resetCamera?: boolean; note?: string; preservePreview?: boolean; nextSelectedIds?: string[] }
    ) => {
        if (!options?.preservePreview) {
            setPreviewConfig(null)
        }
        setHighlights([])
        await bridge.applyDocument(nextDoc, { resetCamera: options?.resetCamera, markModified: true })
        if (options?.nextSelectedIds) {
            setSelectedIds(options.nextSelectedIds)
        }
        if (options?.note) {
            setStatusNote(options.note)
        }
    }, [bridge, setHighlights, setPreviewConfig, setSelectedIds])

    const handleLoadFpvDemo = async () => {
        const demoDoc = createFpvDroneUvrDocument()
        const parsed = parseUvrModel(demoDoc)
        const defaults = defaultFeatureSelection(parsed)
        setDisplayMode('150-ghost')
        await applyUvrUpdate(demoDoc, {
            resetCamera: true,
            nextSelectedIds: defaults,
            note: 'Loaded FPV Drone Kit (3 ready designs, 4 choice groups, 12 brick groups).'
        })
    }

    const handleInitScaffold = async () => {
        const currentDoc = getCurrentDoc()
        const wrapped = wrapDocumentAsVariantKit(currentDoc)
        const parsed = parseUvrModel(wrapped)
        const defaults = defaultFeatureSelection(parsed)
        setDisplayMode('150-ghost')
        await applyUvrUpdate(wrapped, {
            resetCamera: currentDoc.parts.length === 0 && currentDoc.submodels.length === 0,
            nextSelectedIds: defaults,
            note: 'Turned your current build into a Mix & Match starter kit.'
        })
    }

    // ------------------------------------------------------------------------
    // Non-UVR Onboarding
    // ------------------------------------------------------------------------

    if (!uvrModel.isUvrModel) {
        return (
            <div className='uvr-editor-panel uvr-onboarding'>
                <div className='uvr-onboarding-hero'>
                    <VariantsIcon/>
                    <h3>Mix &amp; Match Variants</h3>
                    <p>
                        Build one reusable kit and let makers swap parts—like different drone cameras, arms, or landing legs.
                    </p>
                </div>

                <div className='uvr-onboarding-actions'>
                    <button
                        type='button'
                        className='button fill blue uvr-cta-btn'
                        onClick={() => {
                            void handleLoadFpvDemo()
                        }}
                    >
                        <VariantsIcon/>
                        <span>Try FPV Drone Kit</span>
                    </button>

                    <button
                        type='button'
                        className='button stroke green uvr-cta-btn'
                        disabled={bridge.isReadOnly}
                        onClick={() => {
                            void handleInitScaffold()
                        }}
                    >
                        <AddIcon/>
                        <span>Turn Current Build into Kit</span>
                    </button>
                </div>

                <p className='uvr-onboarding-hint'>
                    Save a snapshot afterwards so everyone can mix and preview designs right here in the 3D editor.
                </p>
            </div>
        )
    }

    // ------------------------------------------------------------------------
    // Active UVR State Calculations
    // ------------------------------------------------------------------------

    const validation = validateUvrSelection(uvrModel, effectiveSelectedFeatureIds)
    const activeKitCount = validation.bom.length
    const activeBrickCount = validation.bom.reduce((sum, item) => sum + item.totalLeafParts, 0)
    const conflictFeatureIds = React.useMemo(() => {
        const ids = new Set<string>()
        for (const v of validation.violations) {
            if (v.sourceFeatureId) {
                ids.add(v.sourceFeatureId)
            }
            for (const tid of v.targetFeatureIds) {
                ids.add(tid)
            }
            for (const cid of v.conflictingFeatureIds) {
                ids.add(cid)
            }
        }
        return ids
    }, [validation.violations])

    const matchingConfig = uvrModel.configurations.find(cfg =>
        sameFeatureSet(cfg.requiredFeatures, effectiveSelectedFeatureIds)
    )

    const concreteSelectableFeatures = allFeatures.filter(
        f => f.nature === 'concrete' && f.presence !== 'mandatory'
    )
    const focusedFeature = effectiveFocusedFeatureId ? uvrModel.features[effectiveFocusedFeatureId] : undefined

    const canSaveDerivedCopy = validation.valid && Boolean(bridge.currentUserId || !bridge.isReadOnly)

    const modeTabItems: SignatureTabItem[] = [
        { id: 'configure', label: 'Configure' },
        { id: 'structure', label: 'Structure' }
    ]

    const displayModeItems: SignatureTabItem[] = [
        { id: '100', label: 'Design Only' },
        { id: '150-ghost', label: 'Ghost Kit' },
        { id: '150-all', label: 'Full Kit' }
    ]

    const syncMatchingPreset = (nextIds: string[]) => {
        const match = uvrModel.configurations.find(cfg => sameFeatureSet(cfg.requiredFeatures, nextIds))
        setPreviewConfig(match ? match.id : null)
    }

    const handleSelectPreset = (configId: string) => {
        const cfg = uvrModel.configurations.find(c => c.id === configId)
        if (!cfg) {
            return
        }
        const nextIds = [...cfg.requiredFeatures]
        setSelectedIds(nextIds)
        setPreviewConfig(cfg.id)
    }

    const handleToggleFeatureSelection = (featureId: string) => {
        const node = uvrModel.features[featureId]
        if (!node) {
            return
        }
        const xorParent = node.parentIds
            .map(pid => uvrModel.features[pid])
            .find(p => p && p.nature === 'abstract' && p.groupLogic === 'xor')
        const isAlreadySelected = effectiveSelectedFeatureIds.includes(featureId)

        let nextIds: string[]
        if (xorParent) {
            const siblingSet = new Set(xorParent.childFeatureIds)
            const withoutSiblings = effectiveSelectedFeatureIds.filter(id => !siblingSet.has(id))
            nextIds = [...withoutSiblings, featureId]
        } else {
            nextIds = isAlreadySelected
                ? effectiveSelectedFeatureIds.filter(id => id !== featureId)
                : [...effectiveSelectedFeatureIds, featureId]
        }

        setSelectedIds(nextIds)
        syncMatchingPreset(nextIds)
    }

    const handleToggleInsertPin = (anchor: InsertTargetAnchor) => {
        if (
            effectiveInsertTarget &&
            effectiveInsertTarget.kind === anchor.kind &&
            effectiveInsertTarget.id === anchor.id
        ) {
            setInsertTarget(null)
            return
        }
        setInsertTarget(anchor)
    }

    const handleInspectPartModule = (moduleId: string) => {
        if (onInspectPartModule) {
            onInspectPartModule(moduleId)
            return
        }
        setHighlights([moduleId])
        bridge.openInspectorTab('tree')
    }

    const toggleHighlight = (id: string) => {
        if (effectiveHighlightedIds.length === 1 && effectiveHighlightedIds[0] === id) {
            setHighlights([])
        } else {
            setHighlights([id])
        }
    }

    const handleExportLdr = () => {
        const derived = deriveUvrVariant(uvrModel, effectiveSelectedFeatureIds, { allowInvalid: true })
        const baseName = sanitizeExportBaseName(
            matchingConfig ? humanizeUvrIdentifier(matchingConfig.name) : uvrModel.document.rootName
        )
        downloadTextFile(`${baseName}.ldr`, derived.ldrawText, 'text/plain;charset=utf-8')
        setStatusNote(`Exported brick file "${baseName}.ldr".`)
    }

    const handleExportUvl = () => {
        const uvlText = exportUvrToUvl(uvrModel)
        const baseName = sanitizeExportBaseName(uvrModel.document.rootName)
        downloadTextFile(`${baseName}.uvl`, uvlText, 'text/plain;charset=utf-8')
        setStatusNote(`Exported rules file "${baseName}.uvl".`)
    }

    const handleSaveCopyClick = () => {
        if (onOpenDeriveSaveModal) {
            onOpenDeriveSaveModal(effectiveSelectedFeatureIds)
            return
        }
        setStatusNote('Save Copy is ready once the snapshot dialog is connected.')
    }

    const handleOpenSaveDesignForm = () => {
        setNewConfigFeatures(effectiveSelectedFeatureIds)
        setShowNewConfig(prev => !prev)
    }

    const handleCreateConfig = async (event: React.FormEvent) => {
        event.preventDefault()
        if (bridge.isReadOnly || !newConfigName.trim()) {
            return
        }
        const chosenFeatures = newConfigFeatures.length > 0 ? newConfigFeatures : effectiveSelectedFeatureIds
        const nextDoc = upsertUvrConfiguration(getCurrentDoc(), newConfigName.trim(), chosenFeatures)
        await applyUvrUpdate(nextDoc, {
            note: `Saved design "${humanizeUvrIdentifier(newConfigName.trim())}".`
        })
        setNewConfigName('')
        setNewConfigFeatures([])
        setShowNewConfig(false)
    }

    const handleDeleteConfig = async (configId: string) => {
        if (bridge.isReadOnly) {
            return
        }
        const nextDoc = removeUvrConfiguration(getCurrentDoc(), configId)
        await applyUvrUpdate(nextDoc, {
            note: `Removed design "${humanizeUvrIdentifier(configId)}".`
        })
    }

    const handleRenameFeature = async (featureId: string, nextLabel: string) => {
        if (bridge.isReadOnly || !nextLabel.trim()) {
            return
        }
        const nextDoc = renameUvrSubmodel(getCurrentDoc(), featureId, nextLabel.trim())
        await applyUvrUpdate(nextDoc, {
            preservePreview: true,
            note: `Renamed choice to "${humanizeUvrIdentifier(nextLabel.trim())}".`
        })
    }

    const handleUpdateFeatureMeta = async (
        featureId: string,
        updates: { presence?: UvrFeaturePresence; nature?: UvrFeatureNature; groupLogic?: UvrGroupLogic }
    ) => {
        if (bridge.isReadOnly) {
            return
        }
        const nextDoc = updateUvrFeatureMetadata(getCurrentDoc(), featureId, updates)
        await applyUvrUpdate(nextDoc, {
            preservePreview: true,
            note: `Updated choice settings for "${humanizeUvrIdentifier(featureId)}".`
        })
    }

    const handleAddChildFeature = async (
        parentFeatureId: string | null,
        payload: { desc: string; presence: UvrFeaturePresence; nature: UvrFeatureNature; groupLogic?: UvrGroupLogic }
    ) => {
        if (bridge.isReadOnly || !payload.desc.trim()) {
            return
        }
        const nextDoc = addUvrFeatureNode(getCurrentDoc(), {
            desc: payload.desc.trim(),
            presence: payload.presence,
            nature: payload.nature,
            groupLogic: payload.nature === 'abstract' ? (payload.groupLogic || 'none') : 'none',
            parentFeatureId: parentFeatureId ?? undefined
        })
        await applyUvrUpdate(nextDoc, {
            preservePreview: true,
            note: `Added part choice "${humanizeUvrIdentifier(payload.desc.trim())}".`
        })
    }

    const handleDeleteFeature = async (
        featureId: string,
        options?: { childStrategy?: 'reparent-to-parent' | 'move-to-root' | 'cascade'; preserveBricks?: boolean }
    ) => {
        if (bridge.isReadOnly) {
            return
        }
        const nextDoc = deleteUvrFeatureNode(getCurrentDoc(), featureId, {
            childStrategy: options?.childStrategy ?? 'reparent-to-parent',
            preserveBricks: options?.preserveBricks ?? true
        })
        await applyUvrUpdate(nextDoc, {
            note: `Removed part choice "${humanizeUvrIdentifier(featureId)}".`
        })
    }

    const handleReparentFeature = async (featureId: string, newParentFeatureId: string | null) => {
        if (bridge.isReadOnly) {
            return
        }
        const nextDoc = reparentUvrFeatureNode(getCurrentDoc(), featureId, newParentFeatureId)
        await applyUvrUpdate(nextDoc, {
            preservePreview: true,
            note: `Moved "${humanizeUvrIdentifier(featureId)}".`
        })
    }

    const handleLinkPartModuleToFeature = async (featureId: string, moduleIdOrSubmodel: string) => {
        if (bridge.isReadOnly) {
            return
        }
        const nextDoc = assignPartModuleToFeature(getCurrentDoc(), featureId, moduleIdOrSubmodel)
        await applyUvrUpdate(nextDoc, {
            preservePreview: true,
            note: `Attached "${humanizeUvrIdentifier(moduleIdOrSubmodel)}" to "${humanizeUvrIdentifier(featureId)}".`
        })
    }

    const handleAddLocalConstraint = async (featureId: string, type: UvrLocalConstraintType, targetId: string) => {
        if (bridge.isReadOnly) {
            return
        }
        const feat = uvrModel.features[featureId]
        if (!feat || !targetId) {
            return
        }
        const existing = feat.localConstraints
        const updated: UvrLocalConstraint[] = existing.some(c => c.type === type)
            ? existing.map(c =>
                c.type === type && !c.targets.includes(targetId)
                    ? { ...c, targets: [...c.targets, targetId] }
                    : c
            )
            : [...existing, { type, targets: [targetId] }]
        const nextDoc = updateUvrFeatureConstraints(getCurrentDoc(), featureId, updated)
        await applyUvrUpdate(nextDoc, {
            preservePreview: true,
            note: `Updated rule on "${humanizeUvrIdentifier(feat.label || featureId)}".`
        })
    }

    const handleRemoveLocalConstraint = async (featureId: string, type: UvrLocalConstraintType, targetId: string) => {
        if (bridge.isReadOnly) {
            return
        }
        const feat = uvrModel.features[featureId]
        if (!feat) {
            return
        }
        const nextConstraints = feat.localConstraints
            .map(c => (c.type === type ? { ...c, targets: c.targets.filter(t => t !== targetId) } : c))
            .filter(c => c.targets.length > 0)
        const nextDoc = updateUvrFeatureConstraints(getCurrentDoc(), featureId, nextConstraints)
        await applyUvrUpdate(nextDoc, {
            preservePreview: true,
            note: `Removed rule from "${humanizeUvrIdentifier(feat.label || featureId)}".`
        })
    }

    const effectiveGlobalExpr = showAdvancedGlobal
        ? globalExpr.trim()
        : (ruleSourceId && ruleTargetId ? `${ruleSourceId} -> ${ruleRelation === 'excludes' ? '!' : ''}${ruleTargetId}` : '')

    const globalCheck = effectiveGlobalExpr ? validateBooleanExpression(effectiveGlobalExpr) : undefined

    const handleCreateGlobalConstraint = async (event: React.FormEvent) => {
        event.preventDefault()
        if (bridge.isReadOnly || !globalName.trim() || !effectiveGlobalExpr) {
            return
        }
        const check = validateBooleanExpression(effectiveGlobalExpr)
        if (!check.valid) {
            setStatusNote(`Could not save rule: ${check.error}`)
            return
        }
        const nextDoc = upsertUvrGlobalConstraint(getCurrentDoc(), globalName.trim(), effectiveGlobalExpr)
        await applyUvrUpdate(nextDoc, {
            preservePreview: true,
            note: `Saved rule "${humanizeUvrIdentifier(globalName.trim())}".`
        })
        setGlobalName('')
        setRuleSourceId('')
        setRuleTargetId('')
        setGlobalExpr('')
        setShowNewGlobal(false)
    }

    const extractSelectedLeafParts = (): CustomLDrawModelPart[] => {
        const parts: CustomLDrawModelPart[] = []
        for (const obj of bridge.selection.parts) {
            if (!isEditableModelObject(obj) || obj.userData?.['isSubmodel']) {
                continue
            }
            let color = '16'
            try {
                color = getObjectMaterialCode(obj)
            } catch {
                // fallback default color
            }
            const worldPos = obj.position
            const m = obj.matrix
            const e = m.elements
            parts.push({
                id: String(obj.userData?.['id'] || `p-${Math.random().toString(36).slice(2, 8)}`),
                name: obj.name,
                color,
                position: { x: worldPos.x, y: worldPos.y, z: worldPos.z },
                orientation: [
                    e[0], e[4], e[8], 0,
                    e[1], e[5], e[9], 0,
                    e[2], e[6], e[10], 0,
                    0, 0, 0, 1
                ]
            })
        }
        return parts
    }

    const handleCreatePartModule = async (event: React.FormEvent, wrapSelection: boolean) => {
        event.preventDefault()
        if (bridge.isReadOnly || !newPartName.trim()) {
            return
        }
        const currentDoc = getCurrentDoc()
        let workingDoc = currentDoc
        let wrappedParts: CustomLDrawModelPart[] = []

        if (wrapSelection) {
            wrappedParts = extractSelectedLeafParts()
            const wrappedIds = new Set(wrappedParts.map(p => p.id))
            if (wrappedIds.size > 0) {
                workingDoc = {
                    ...currentDoc,
                    parts: currentDoc.parts.filter(p => !wrappedIds.has(p.id))
                }
            }
        }

        const nextDoc = createUvrPartModule(workingDoc, newPartName.trim(), wrappedParts, true)
        const friendlyGroup = humanizeUvrIdentifier(newPartName.trim())
        await applyUvrUpdate(nextDoc, {
            preservePreview: true,
            note: wrappedParts.length > 0
                ? `Created Brick Group "${friendlyGroup}" from ${wrappedParts.length} brick(s).`
                : `Created empty Brick Group "${friendlyGroup}".`
        })
        setNewPartName('')
        setShowNewPart(false)
    }

    const handleRecolorPartModule = async (moduleId: string) => {
        if (bridge.isReadOnly) {
            return
        }
        if (!bridge.selectedMaterial) {
            setStatusNote('Pick a color in the Bricks palette first.')
            return
        }
        const nextCode = String(bridge.selectedMaterial.userData?.code ?? '16')
        const currentDoc = getCurrentDoc()
        const canonicalTarget = canonicalizeUvrId(moduleId)
        let changed = 0

        const nextDoc: CustomLDrawDocument = {
            ...currentDoc,
            submodels: currentDoc.submodels.map(sub => {
                if (canonicalizeUvrId(sub.name) !== canonicalTarget) {
                    return sub
                }
                changed++
                return {
                    ...sub,
                    parts: sub.parts.map(p => ({ ...p, color: nextCode }))
                }
            })
        }

        if (changed > 0) {
            await applyUvrUpdate(nextDoc, {
                preservePreview: true,
                note: `Updated color across every "${humanizeUvrIdentifier(moduleId)}" brick group.`
            })
        }
    }

    const handleAppendSelectedToPartModule = async (moduleId: string) => {
        if (bridge.isReadOnly) {
            return
        }
        const selectedParts = extractSelectedLeafParts()
        if (selectedParts.length === 0) {
            setStatusNote('Select one or more loose bricks in 3D first.')
            return
        }
        const selectedIds = new Set(selectedParts.map(p => p.id))
        const currentDoc = getCurrentDoc()
        const cleanDoc: CustomLDrawDocument = {
            ...currentDoc,
            parts: currentDoc.parts.filter(p => !selectedIds.has(p.id))
        }
        const nextDoc = createUvrPartModule(cleanDoc, moduleId, selectedParts, false)
        await applyUvrUpdate(nextDoc, {
            preservePreview: true,
            note: `Added ${selectedParts.length} brick(s) to "${humanizeUvrIdentifier(moduleId)}".`
        })
    }

    const newConfigValidation = validateUvrSelection(
        uvrModel,
        newConfigFeatures.length > 0 ? newConfigFeatures : effectiveSelectedFeatureIds
    )

    // Compare A⇄B delta badges
    const compareConfig = uvrModel.configurations.find(c => c.id === effectiveComparePresetId)
    const compareDeltaBadges = React.useMemo(() => {
        if (!effectiveCompareActive || !compareConfig) {
            return []
        }
        const compareValidation = validateUvrSelection(uvrModel, compareConfig.id)
        return computeBomDeltaLabels(validation.bom, compareValidation.bom)
    }, [compareConfig, effectiveCompareActive, uvrModel, validation.bom])

    const renderModeContent = (panelMode: FeatureTreeMode) => (
        <>
            {/* Ready Designs Pill Strip */}
            <div className='uvr-presets-section'>
                <div className='uvr-section-head'>
                    <span>Ready Designs</span>
                    {!bridge.isReadOnly && (
                        <button
                            type='button'
                            className='button fill green uvr-mini-btn'
                            onClick={handleOpenSaveDesignForm}
                        >
                            <AddIcon/>
                            <span>Save Design</span>
                        </button>
                    )}
                </div>

                <div className='uvr-preset-pills' role='list' aria-label='Ready Designs'>
                    {uvrModel.configurations.map(cfg => {
                        const cfgValidation = validateUvrSelection(uvrModel, cfg.id)
                        const isActive = matchingConfig?.id === cfg.id || effectivePreviewConfigId === cfg.id
                        const friendlyCfgName = humanizeUvrIdentifier(cfg.name)
                        return (
                            <div key={cfg.id} className={`uvr-preset-pill ${isActive ? 'active' : ''}`} role='listitem'>
                                <button
                                    type='button'
                                    className='uvr-preset-pill-btn'
                                    aria-pressed={isActive}
                                    onClick={() => handleSelectPreset(cfg.id)}
                                >
                                    <span className={`uvr-preset-mark ${cfgValidation.valid ? 'valid' : 'invalid'}`} aria-hidden='true'>
                                        {cfgValidation.valid ? <CheckIcon/> : <ConflictIcon/>}
                                    </span>
                                    <span>{friendlyCfgName}</span>
                                </button>
                                {panelMode === 'structure' && !bridge.isReadOnly && (
                                    <button
                                        type='button'
                                        className='uvr-preset-delete'
                                        title={`Delete ${friendlyCfgName}`}
                                        aria-label={`Delete ${friendlyCfgName}`}
                                        onClick={() => {
                                            void handleDeleteConfig(cfg.id)
                                        }}
                                    >
                                        <CloseIcon/>
                                    </button>
                                )}
                            </div>
                        )
                    })}

                    {!matchingConfig && (
                        <span className='uvr-preset-pill custom active' title='Custom mix of part choices'>
                            Custom mix
                        </span>
                    )}
                </div>

                {showNewConfig && !bridge.isReadOnly && (
                    <form className='uvr-inline-form' onSubmit={event => {
                        void handleCreateConfig(event)
                    }}>
                        <input
                            type='text'
                            placeholder='Design name (e.g. Racing)'
                            value={newConfigName}
                            required={true}
                            onChange={event => setNewConfigName(event.currentTarget.value)}
                        />
                        <div className='uvr-feature-checklist'>
                            {concreteSelectableFeatures.map(feat => {
                                const checked = newConfigFeatures.includes(feat.id)
                                return (
                                    <label key={feat.id} className={`uvr-check-chip ${checked ? 'checked' : ''}`}>
                                        <input
                                            type='checkbox'
                                            checked={checked}
                                            onChange={() => {
                                                setNewConfigFeatures(prev =>
                                                    prev.includes(feat.id)
                                                        ? prev.filter(id => id !== feat.id)
                                                        : [...prev, feat.id]
                                                )
                                            }}
                                        />
                                        <span>{humanizeUvrIdentifier(feat.label || feat.id)}</span>
                                    </label>
                                )
                            })}
                        </div>
                        <div className={`uvr-inline-validation ${newConfigValidation.valid ? 'valid' : 'invalid'}`}>
                            {newConfigValidation.valid ? (
                                <>
                                    <CheckIcon/>
                                    <span>All parts fit cleanly</span>
                                </>
                            ) : (
                                <>
                                    <ConflictIcon/>
                                    <span>
                                        {newConfigValidation.violations[0]
                                            ? humanizeUvrViolation(newConfigValidation.violations[0], featureById).headline
                                            : 'Some chosen parts do not fit yet'}
                                    </span>
                                </>
                            )}
                        </div>
                        <div className='uvr-form-actions'>
                            <button type='submit' className='button fill green uvr-mini-btn' disabled={!newConfigName.trim()}>
                                Save Design
                            </button>
                            <button type='button' className='button stroke gray uvr-mini-btn' onClick={() => setShowNewConfig(false)}>
                                Cancel
                            </button>
                        </div>
                    </form>
                )}
            </div>

            {/* Persistent Validation Banner */}
            <div className={`uvr-validation-banner ${validation.valid ? 'valid' : 'invalid'}`} role='status'>
                {validation.valid ? (
                    <div className='uvr-validation-summary'>
                        <CheckIcon/>
                        <span>
                            All parts fit cleanly · {activeKitCount} {activeKitCount === 1 ? 'kit' : 'kits'} · {activeBrickCount} {activeBrickCount === 1 ? 'brick' : 'bricks'}
                        </span>
                    </div>
                ) : (
                    <div className='uvr-validation-issues'>
                        <div className='uvr-validation-summary'>
                            <div className='uvr-validation-headline'>
                                <ConflictIcon/>
                                <span>{validation.violations.length} Part Fit {validation.violations.length === 1 ? 'Issue' : 'Issues'}</span>
                            </div>
                            <label className='uvr-conflicts-toggle'>
                                <input
                                    type='checkbox'
                                    checked={effectiveShowConflictsIn3D}
                                    onChange={event => setShowConflicts(event.currentTarget.checked)}
                                />
                                <span>Show in 3D</span>
                            </label>
                        </div>
                        <ul className='uvr-violation-list'>
                            {validation.violations.map((violation, idx) => {
                                const plain = humanizeUvrViolation(violation, featureById)
                                const hasAutoFix = Boolean(
                                    (plain.selectFeatureIds && plain.selectFeatureIds.length > 0) ||
                                    (plain.deselectFeatureIds && plain.deselectFeatureIds.length > 0)
                                )
                                const fixedIds = hasAutoFix
                                    ? applyConstraintAutoFixSelection(effectiveSelectedFeatureIds, plain, uvrModel)
                                    : null
                                return (
                                    <li key={`${violation.kind}-${violation.sourceFeatureId || ''}-${idx}`} className='uvr-violation-item'>
                                        <span className='uvr-violation-text'>{plain.headline}</span>
                                        {fixedIds && !sameFeatureSet(fixedIds, effectiveSelectedFeatureIds) && (
                                            <button
                                                type='button'
                                                className='button stroke blue uvr-mini-btn uvr-autofix-btn'
                                                onClick={() => {
                                                    setSelectedIds(fixedIds)
                                                    syncMatchingPreset(fixedIds)
                                                }}
                                            >
                                                <PlayIcon/>
                                                <span>{plain.fixLabel || 'Auto-Fix'}</span>
                                            </button>
                                        )}
                                    </li>
                                )
                            })}
                        </ul>
                    </div>
                )}
            </div>

            {/* Search + Interactive Feature Tree Graph */}
            <div className='uvr-tree-section'>
                <SignatureSidebarSearch
                    value={searchQuery}
                    onChange={setSearchQuery}
                    placeholder='Search part choices...'
                />
                <UvrFeatureTreeGraph
                    uvrModel={uvrModel}
                    mode={panelMode}
                    readOnly={bridge.isReadOnly}
                    searchQuery={searchQuery}
                    selectedFeatureIds={effectiveSelectedFeatureIds}
                    activeFeatureIds={validation.activeFeatureIds}
                    conflictFeatureIds={conflictFeatureIds}
                    activeInsertTarget={effectiveInsertTarget}
                    focusedFeatureId={effectiveFocusedFeatureId}
                    hoveredFeatureId={effectiveHoveredFeatureId}
                    onToggleFeatureSelection={handleToggleFeatureSelection}
                    onToggleInsertPin={handleToggleInsertPin}
                    onFocusFeature={setFocus}
                    onHoverFeature={setHover}
                    onSelectPartModule={(moduleId, featureId) => {
                        setFocus(featureId)
                        toggleHighlight(moduleId)
                    }}
                    onInspectPartModule={handleInspectPartModule}
                    onRenameFeature={(featureId, nextLabel) => {
                        void handleRenameFeature(featureId, nextLabel)
                    }}
                    onUpdateFeatureMeta={(featureId, updates) => {
                        void handleUpdateFeatureMeta(featureId, updates)
                    }}
                    onAddChildFeature={(parentFeatureId, payload) => {
                        void handleAddChildFeature(parentFeatureId, payload)
                    }}
                    onDeleteFeature={(featureId, opts) => {
                        void handleDeleteFeature(featureId, opts)
                    }}
                    onReparentFeature={(featureId, newParentId) => {
                        void handleReparentFeature(featureId, newParentId)
                    }}
                    onLinkPartModuleToFeature={(featureId, moduleId) => {
                        void handleLinkPartModuleToFeature(featureId, moduleId)
                    }}
                    onAddLocalConstraint={(featureId, type, targetId) => {
                        void handleAddLocalConstraint(featureId, type, targetId)
                    }}
                    onRemoveLocalConstraint={(featureId, type, targetId) => {
                        void handleRemoveLocalConstraint(featureId, type, targetId)
                    }}
                />
            </div>

            {/* Structure Extras: Brick Groups & Compatibility Rules */}
            {panelMode === 'structure' && (
                <>
                    {bridge.isReadOnly && (
                        <div className='uvr-readonly-notice' role='note'>
                            View-only access — use Configure to mix parts, export files, or save your own copy.
                        </div>
                    )}

                    {!bridge.isReadOnly && (
                        <>
                            <div className='uvr-structure-section'>
                                <div className='uvr-section-head'>
                                    <button
                                        type='button'
                                        className='uvr-accordion-toggle'
                                        aria-expanded={brickGroupsExpanded}
                                        onClick={() => setBrickGroupsExpanded(prev => !prev)}
                                    >
                                        {brickGroupsExpanded ? <ChevronDownIcon/> : <ChevronRightIcon/>}
                                        <span>Brick Groups ({allPartModules.length})</span>
                                    </button>
                                    <button
                                        type='button'
                                        className='button fill green uvr-mini-btn'
                                        onClick={() => {
                                            setBrickGroupsExpanded(true)
                                            setShowNewPart(prev => !prev)
                                        }}
                                    >
                                        <AddIcon/>
                                        <span>New Group</span>
                                    </button>
                                </div>

                                {brickGroupsExpanded && (
                                    <div className='uvr-brick-groups-body'>
                                        {showNewPart && (
                                            <form className='uvr-inline-form' onSubmit={event => {
                                                void handleCreatePartModule(event, bridge.selection.parts.length > 0)
                                            }}>
                                                <input
                                                    type='text'
                                                    placeholder='Group name (e.g. Motor Arm)'
                                                    value={newPartName}
                                                    required={true}
                                                    onChange={event => setNewPartName(event.currentTarget.value)}
                                                />
                                                <div className='uvr-form-actions'>
                                                    <button type='submit' className='button fill green uvr-mini-btn' disabled={!newPartName.trim()}>
                                                        {bridge.selection.parts.length > 0
                                                            ? `Group ${bridge.selection.parts.length} Selected Bricks`
                                                            : 'Create Empty Brick Group'}
                                                    </button>
                                                    <button type='button' className='button stroke gray uvr-mini-btn' onClick={() => setShowNewPart(false)}>
                                                        Cancel
                                                    </button>
                                                </div>
                                            </form>
                                        )}

                                        {allPartModules.length === 0 ? (
                                            <div className='editor-empty-state'>No reusable brick groups yet.</div>
                                        ) : (
                                            <div className='uvr-card-list'>
                                                {allPartModules.map(mod => {
                                                    const isHighlighted = effectiveHighlightedIds.includes(mod.id)
                                                    const friendlyGroupName = humanizeUvrIdentifier(mod.label || mod.id)
                                                    const dragPayload = mod.submodelName || mod.id
                                                    const isPinned = effectiveInsertTarget?.kind === 'part-module' && (
                                                        effectiveInsertTarget.id === mod.id ||
                                                        effectiveInsertTarget.submodelName === dragPayload
                                                    )
                                                    return (
                                                        <div
                                                            key={mod.id}
                                                            className='uvr-card uvr-brick-group-card'
                                                            draggable={true}
                                                            onDragStart={event => {
                                                                event.dataTransfer.setData(UVR_PART_MODULE_DRAG_MIME, dragPayload)
                                                                event.dataTransfer.effectAllowed = 'link'
                                                            }}
                                                        >
                                                            <div className='uvr-card-top'>
                                                                <div className='uvr-card-title'>
                                                                    <PartIcon/>
                                                                    <strong>{friendlyGroupName}</strong>
                                                                </div>
                                                                <div className='uvr-card-actions'>
                                                                    <button
                                                                        type='button'
                                                                        className={`uvr-icon-mini ${isPinned ? 'active' : ''}`}
                                                                        title={isPinned ? 'Unpin brick target' : 'Pin brick group'}
                                                                        aria-label={`Pin ${friendlyGroupName}`}
                                                                        onClick={() => {
                                                                            if (isPinned) {
                                                                                setInsertTarget(null)
                                                                            } else {
                                                                                setInsertTarget({
                                                                                    kind: 'part-module',
                                                                                    id: mod.id,
                                                                                    submodelName: dragPayload,
                                                                                    label: friendlyGroupName
                                                                                })
                                                                            }
                                                                        }}
                                                                    >
                                                                        <PinIcon/>
                                                                    </button>
                                                                    <button
                                                                        type='button'
                                                                        className={`uvr-icon-mini ${isHighlighted ? 'active' : ''}`}
                                                                        title='Highlight all copies in 3D'
                                                                        aria-label={`Highlight ${friendlyGroupName}`}
                                                                        onClick={() => toggleHighlight(mod.id)}
                                                                    >
                                                                        {isHighlighted ? <HideIcon/> : <ShowIcon/>}
                                                                    </button>
                                                                </div>
                                                            </div>
                                                            <div className='uvr-card-meta'>
                                                                <span>{mod.leafPartCount} brick{mod.leafPartCount === 1 ? '' : 's'}</span>
                                                                <span>Used in {mod.usedByFeatures.length} choice(s) · {mod.instanceCount}×</span>
                                                            </div>
                                                            <div className='uvr-part-actions'>
                                                                <button
                                                                    type='button'
                                                                    className='button stroke blue uvr-mini-btn'
                                                                    title='Paint every copy of this group with the active color'
                                                                    onClick={() => {
                                                                        void handleRecolorPartModule(mod.id)
                                                                    }}
                                                                >
                                                                    Paint with Active Color
                                                                </button>
                                                                {bridge.selection.parts.length > 0 && (
                                                                    <button
                                                                        type='button'
                                                                        className='button stroke green uvr-mini-btn'
                                                                        onClick={() => {
                                                                            void handleAppendSelectedToPartModule(mod.id)
                                                                        }}
                                                                    >
                                                                        + Add Selected Bricks
                                                                    </button>
                                                                )}
                                                                <button
                                                                    type='button'
                                                                    className='button stroke gray uvr-mini-btn'
                                                                    onClick={() => handleInspectPartModule(mod.id)}
                                                                >
                                                                    <span>Inspect →</span>
                                                                </button>
                                                                {focusedFeature && focusedFeature.nature === 'concrete' && (
                                                                    <button
                                                                        type='button'
                                                                        className='button stroke green uvr-mini-btn'
                                                                        onClick={() => {
                                                                            void handleLinkPartModuleToFeature(focusedFeature.id, dragPayload)
                                                                        }}
                                                                    >
                                                                        <LinkIcon/>
                                                                        <span>Attach to {humanizeUvrIdentifier(focusedFeature.label || focusedFeature.id)}</span>
                                                                    </button>
                                                                )}
                                                            </div>
                                                        </div>
                                                    )
                                                })}
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>

                            <div className='uvr-structure-section'>
                                <div className='uvr-section-head'>
                                    <button
                                        type='button'
                                        className='uvr-accordion-toggle'
                                        aria-expanded={rulesExpanded}
                                        onClick={() => setRulesExpanded(prev => !prev)}
                                    >
                                        {rulesExpanded ? <ChevronDownIcon/> : <ChevronRightIcon/>}
                                        <span>Compatibility Rules ({uvrModel.globalConstraints.length})</span>
                                    </button>
                                    <button
                                        type='button'
                                        className='button stroke blue uvr-mini-btn'
                                        onClick={() => {
                                            setRulesExpanded(true)
                                            setShowNewGlobal(prev => !prev)
                                        }}
                                    >
                                        <AddIcon/>
                                        <span>Rule</span>
                                    </button>
                                </div>

                                {rulesExpanded && (
                                    <div className='uvr-rules-body'>
                                        {showNewGlobal && (
                                            <form className='uvr-inline-form' onSubmit={event => {
                                                void handleCreateGlobalConstraint(event)
                                            }}>
                                                <input
                                                    type='text'
                                                    placeholder='Rule name (e.g. Heavy Battery)'
                                                    value={globalName}
                                                    required={true}
                                                    onChange={event => setGlobalName(event.currentTarget.value)}
                                                />
                                                {!showAdvancedGlobal ? (
                                                    <>
                                                        <select
                                                            value={ruleSourceId}
                                                            onChange={event => setRuleSourceId(event.currentTarget.value)}
                                                            aria-label='If picked choice'
                                                        >
                                                            <option value=''>If picked...</option>
                                                            {allFeatures.map(f => (
                                                                <option key={f.id} value={f.id}>{humanizeUvrIdentifier(f.label || f.id)}</option>
                                                            ))}
                                                        </select>
                                                        <div className='uvr-form-row'>
                                                            <select
                                                                value={ruleRelation}
                                                                onChange={event => setRuleRelation(event.currentTarget.value as 'needs' | 'excludes')}
                                                                aria-label='Rule action'
                                                            >
                                                                <option value='needs'>Needs</option>
                                                                <option value='excludes'>Can&apos;t mix with</option>
                                                            </select>
                                                            <select
                                                                value={ruleTargetId}
                                                                onChange={event => setRuleTargetId(event.currentTarget.value)}
                                                                aria-label='Target choice'
                                                            >
                                                                <option value=''>Pick target...</option>
                                                                {allFeatures
                                                                    .filter(f => f.id !== ruleSourceId)
                                                                    .map(f => (
                                                                        <option key={f.id} value={f.id}>{humanizeUvrIdentifier(f.label || f.id)}</option>
                                                                    ))}
                                                            </select>
                                                        </div>
                                                    </>
                                                ) : (
                                                    <input
                                                        type='text'
                                                        placeholder='Rule formula (e.g. motor_pro -> !light_frame)'
                                                        value={globalExpr}
                                                        required={true}
                                                        onChange={event => setGlobalExpr(event.currentTarget.value)}
                                                    />
                                                )}
                                                <div className='uvr-form-actions'>
                                                    <button
                                                        type='button'
                                                        className='button stroke gray uvr-mini-btn'
                                                        onClick={() => {
                                                            if (!showAdvancedGlobal && ruleSourceId && ruleTargetId && !globalExpr) {
                                                                setGlobalExpr(`${ruleSourceId} -> ${ruleRelation === 'excludes' ? '!' : ''}${ruleTargetId}`)
                                                            }
                                                            setShowAdvancedGlobal(prev => !prev)
                                                        }}
                                                    >
                                                        {showAdvancedGlobal ? 'Simple Rule Builder' : 'Advanced formula'}
                                                    </button>
                                                </div>
                                                {globalCheck && !globalCheck.valid && (
                                                    <div className='uvr-inline-validation invalid'>
                                                        <ConflictIcon/>
                                                        <span>{globalCheck.error}</span>
                                                    </div>
                                                )}
                                                <div className='uvr-form-actions'>
                                                    <button type='submit' className='button fill blue uvr-mini-btn' disabled={!globalName.trim() || !globalCheck?.valid}>
                                                        Save Rule
                                                    </button>
                                                    <button type='button' className='button stroke gray uvr-mini-btn' onClick={() => setShowNewGlobal(false)}>
                                                        Cancel
                                                    </button>
                                                </div>
                                            </form>
                                        )}

                                        <div className='uvr-card-list'>
                                            {uvrModel.globalConstraints.map(cst => (
                                                <div key={cst.id} className='uvr-global-row'>
                                                    <div className='uvr-global-info'>
                                                        <strong>{humanizeUvrIdentifier(cst.name)}</strong>
                                                        <span>{humanizeGlobalConstraintExpr(cst.expression, featureById)}</span>
                                                    </div>
                                                    <button
                                                        type='button'
                                                        className='uvr-icon-mini danger'
                                                        title={`Delete ${humanizeUvrIdentifier(cst.name)}`}
                                                        aria-label={`Delete ${humanizeUvrIdentifier(cst.name)}`}
                                                        onClick={() => {
                                                            void applyUvrUpdate(
                                                                removeUvrGlobalConstraint(getCurrentDoc(), cst.id),
                                                                { preservePreview: true, note: `Removed rule "${humanizeUvrIdentifier(cst.name)}".` }
                                                            )
                                                        }}
                                                    >
                                                        <DeleteIcon/>
                                                    </button>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        </>
                    )}
                </>
            )}

            {/* Collapsible Parts Used BOM */}
            <div className='uvr-bom-section'>
                <button
                    type='button'
                    className='uvr-accordion-toggle uvr-bom-toggle'
                    aria-expanded={bomExpanded}
                    onClick={() => setBomExpanded(prev => !prev)}
                >
                    {bomExpanded ? <ChevronDownIcon/> : <ChevronRightIcon/>}
                    <span>
                        Parts Used ({activeKitCount} {activeKitCount === 1 ? 'kit' : 'kits'} · {activeBrickCount} {activeBrickCount === 1 ? 'brick' : 'bricks'})
                    </span>
                </button>
                {bomExpanded && (
                    <div className='uvr-bom-list'>
                        {validation.bom.length === 0 ? (
                            <div className='editor-empty-state'>No brick groups in the current selection.</div>
                        ) : (
                            validation.bom.map(item => (
                                <div key={`${item.moduleId}-${item.label}`} className='uvr-bom-row'>
                                    <span className='uvr-bom-count'>{item.instances}×</span>
                                    <span className='uvr-bom-name'>
                                        {humanizeUvrIdentifier(item.label)}
                                        <small className='uvr-bom-part-label'> ({getPlainPartLabel(item.moduleId)})</small>
                                    </span>
                                    <span className='uvr-bom-bricks'>{item.totalLeafParts} bricks</span>
                                </div>
                            ))
                        )}
                    </div>
                )}
            </div>
        </>
    )

    return (
        <div className='uvr-editor-panel'>
            {/* Header Row */}
            <div className='uvr-panel-header'>
                <div className='uvr-panel-header-top'>
                    <SignatureTabs
                        mode='tabs'
                        variant='segmented'
                        size='sm'
                        overflow='scroll'
                        ariaLabel='Kit panel mode'
                        idPrefix='uvr-mode'
                        className='uvr-mode-tabs'
                        items={modeTabItems}
                        activeId={activeMode}
                        onChange={id => setActiveMode(id as FeatureTreeMode)}
                    />
                    <button
                        type='button'
                        className='uvr-icon-mini uvr-expand-btn'
                        aria-expanded={Boolean(effectiveDrawerExpanded)}
                        title={effectiveDrawerExpanded ? 'Compact panel' : 'Expand variants panel'}
                        aria-label={effectiveDrawerExpanded ? 'Compact panel' : 'Expand variants panel'}
                        onClick={handleToggleDrawerExpanded}
                    >
                        {effectiveDrawerExpanded ? <ChevronLeftIcon/> : <ChevronRightIcon/>}
                    </button>
                </div>

                <SignatureTabs
                    mode='filter'
                    variant='segmented'
                    size='sm'
                    overflow='stretch'
                    ariaLabel='3D preview visibility'
                    idPrefix='uvr-display'
                    className='uvr-display-tabs'
                    items={displayModeItems}
                    activeId={activeDisplayMode}
                    onChange={id => setDisplayMode(id as ViewportDisplayMode)}
                />

                <div className='uvr-quick-actions'>
                    {uvrModel.configurations.length > 0 && (
                        <button
                            type='button'
                            className={`button stroke ${effectiveCompareActive ? 'blue active' : 'gray'} uvr-mini-btn`}
                            aria-pressed={effectiveCompareActive}
                            onClick={() => setCompare(!effectiveCompareActive)}
                        >
                            <span>Compare A⇄B</span>
                        </button>
                    )}
                    <button
                        type='button'
                        className='button stroke gray uvr-mini-btn'
                        title='Download Brick File (.ldr)'
                        onClick={handleExportLdr}
                    >
                        <DownloadIcon/>
                        <span>Export .ldr</span>
                    </button>
                    <button
                        type='button'
                        className='button stroke gray uvr-mini-btn'
                        title='Download Rules (.uvl)'
                        onClick={handleExportUvl}
                    >
                        <DownloadIcon/>
                        <span>Export .uvl</span>
                    </button>
                    <button
                        type='button'
                        className='button fill blue uvr-mini-btn'
                        disabled={!canSaveDerivedCopy}
                        title={
                            !validation.valid
                                ? 'Fix part fit issues before saving a copy'
                                : 'Save a standalone copy of this design'
                        }
                        onClick={handleSaveCopyClick}
                    >
                        <SaveIcon/>
                        <span>Save Copy…</span>
                    </button>
                </div>
            </div>

            {/* Compare A⇄B Panel */}
            {effectiveCompareActive && uvrModel.configurations.length > 0 && (
                <div className='uvr-compare-panel'>
                    <div className='uvr-compare-controls'>
                        <label className='uvr-compare-label'>
                            <span>Design B</span>
                            <select
                                value={effectiveComparePresetId}
                                aria-label='Design B'
                                onChange={event => setComparePreset(event.currentTarget.value)}
                            >
                                {uvrModel.configurations.map(cfg => (
                                    <option key={cfg.id} value={cfg.id}>
                                        {humanizeUvrIdentifier(cfg.name)}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label className='uvr-compare-split'>
                            <span>Split {effectiveSplitRatio}%</span>
                            <input
                                type='range'
                                min={5}
                                max={95}
                                value={effectiveSplitRatio}
                                aria-label='Compare split position'
                                onChange={event => setRatio(Number(event.currentTarget.value))}
                            />
                        </label>
                    </div>
                    {compareDeltaBadges.length > 0 && (
                        <div className='uvr-compare-deltas'>
                            {compareDeltaBadges.map((deltaText, idx) => (
                                <span
                                    key={`${deltaText}-${idx}`}
                                    className={`uvr-delta-badge ${deltaText.startsWith('+') ? 'tone-add' : 'tone-remove'}`}
                                >
                                    {deltaText}
                                </span>
                            ))}
                        </div>
                    )}
                </div>
            )}

            {statusNote && (
                <div className='uvr-status-note'>
                    <span>{statusNote}</span>
                    <button type='button' aria-label='Dismiss notice' onClick={() => setStatusNote(undefined)}>×</button>
                </div>
            )}

            <SignatureTabPanel
                tabId='configure'
                activeId={activeMode}
                idPrefix='uvr-mode'
                className='uvr-mode-panel'
            >
                {activeMode === 'configure' && renderModeContent('configure')}
            </SignatureTabPanel>

            <SignatureTabPanel
                tabId='structure'
                activeId={activeMode}
                idPrefix='uvr-mode'
                className='uvr-mode-panel'
            >
                {activeMode === 'structure' && renderModeContent('structure')}
            </SignatureTabPanel>
        </div>
    )
}
