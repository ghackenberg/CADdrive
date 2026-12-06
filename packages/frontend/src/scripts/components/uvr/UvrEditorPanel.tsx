import * as React from 'react'

import { Group, Object3D } from 'three'

import {
    canonicalizeUvrId,
    createFpvDroneUvrDocument,
    CustomLDrawDocument,
    deriveUvrVariant,
    exportUvrToUvl,
    parseUvrModel,
    removeUvrConfiguration,
    upsertUvrConfiguration,
    UvrModel,
    validateUvrSelection
} from 'productboard-ldraw'

import { serializeCustomLDrawGroup } from '../../functions/editor'
import {
    getPlainPartLabel,
    humanizeUvrIdentifier,
    humanizeUvrViolation
} from '../../functions/plainLabels'
import {
    applyConstraintAutoFixSelection,
    computeBomDeltaLabels,
    defaultFeatureSelection,
    findMatchingUvrConfigurationId,
    sameFeatureSet,
    ViewportDisplayMode,
    wrapDocumentAsVariantKit
} from '../../functions/uvrStudioHelpers'
import {
    AddIcon,
    CheckIcon,
    ChevronDownIcon,
    ChevronRightIcon,
    CloseIcon,
    ConflictIcon,
    DownloadIcon,
    PlayIcon,
    SaveIcon,
    VariantsIcon
} from '../icons/EditorIcons'
import { SignatureSidebarEmpty } from '../layout/SignatureSidebar'
import { SignatureTabItem, SignatureTabs } from '../tabs/SignatureTabs'
import type { EditorSlotBridge } from '../views/ProductVersionEditor'

export interface UvrEditorPanelProps {
    bridge: EditorSlotBridge
    uvrModel: UvrModel
    previewConfigId?: string | null
    onPreviewConfigChange?: (configId: string | null) => void
    onHighlightIdsChange?: (ids: string[]) => void
    previewDisplayMode?: ViewportDisplayMode
    onPreviewDisplayModeChange?: (mode: ViewportDisplayMode) => void
    selectedFeatureIds?: string[]
    onSelectedFeatureIdsChange?: (ids: string[]) => void
    showConflictsIn3D?: boolean
    onShowConflictsIn3DChange?: (show: boolean) => void
    compareActive?: boolean
    onCompareActiveChange?: (active: boolean) => void
    comparePresetId?: string
    onComparePresetIdChange?: (presetId: string) => void
    splitRatio?: number
    onSplitRatioChange?: (ratio: number) => void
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
    previewConfigId,
    onPreviewConfigChange,
    onHighlightIdsChange,
    previewDisplayMode,
    onPreviewDisplayModeChange,
    selectedFeatureIds,
    onSelectedFeatureIdsChange,
    showConflictsIn3D,
    onShowConflictsIn3DChange,
    compareActive,
    onCompareActiveChange,
    comparePresetId,
    onComparePresetIdChange,
    splitRatio,
    onSplitRatioChange,
    onOpenDeriveSaveModal
}) => {
    const [internalDisplayMode, setInternalDisplayMode] = React.useState<ViewportDisplayMode>('150-ghost')
    const [internalSelectedFeatureIds, setInternalSelectedFeatureIds] = React.useState<string[]>(() =>
        uvrModel.isUvrModel ? defaultFeatureSelection(uvrModel) : []
    )
    const [internalPreviewConfigId, setInternalPreviewConfigId] = React.useState<string | null>(null)
    const [internalShowConflictsIn3D, setInternalShowConflictsIn3D] = React.useState(false)
    const [internalCompareActive, setInternalCompareActive] = React.useState(false)
    const [internalComparePresetId, setInternalComparePresetId] = React.useState('')
    const [internalSplitRatio, setInternalSplitRatio] = React.useState(50)

    const [statusNote, setStatusNote] = React.useState<string>()

    // Named Variants form
    const [showNewConfig, setShowNewConfig] = React.useState(false)
    const [newConfigName, setNewConfigName] = React.useState('')
    const [newConfigFeatures, setNewConfigFeatures] = React.useState<string[]>([])

    // Parts Used BOM
    const [bomExpanded, setBomExpanded] = React.useState(false)

    const activeDisplayMode: ViewportDisplayMode = previewDisplayMode ?? internalDisplayMode
    const effectiveSelectedFeatureIds = selectedFeatureIds ?? internalSelectedFeatureIds
    const effectivePreviewConfigId = previewConfigId !== undefined ? previewConfigId : internalPreviewConfigId
    const effectiveShowConflictsIn3D = showConflictsIn3D ?? internalShowConflictsIn3D
    const effectiveCompareActive = compareActive ?? internalCompareActive
    const effectiveSplitRatio = splitRatio ?? internalSplitRatio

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
        onHighlightIdsChange?.(next)
    }, [onHighlightIdsChange])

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
            note: 'Loaded FPV Drone Kit (3 named variants, 4 choice groups, 12 brick groups).'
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

    const validation = React.useMemo(
        () => (uvrModel.isUvrModel ? validateUvrSelection(uvrModel, effectiveSelectedFeatureIds) : null),
        [effectiveSelectedFeatureIds, uvrModel]
    )

    const compareConfig = uvrModel.configurations.find(c => c.id === effectiveComparePresetId)
    const compareDeltaBadges = React.useMemo(() => {
        if (!uvrModel.isUvrModel || !validation || !effectiveCompareActive || !compareConfig) {
            return []
        }
        const compareValidation = validateUvrSelection(uvrModel, compareConfig.id)
        return computeBomDeltaLabels(validation.bom, compareValidation.bom)
    }, [compareConfig, effectiveCompareActive, uvrModel, validation])

    // ------------------------------------------------------------------------
    // Non-UVR Onboarding
    // ------------------------------------------------------------------------

    if (!uvrModel.isUvrModel || !validation) {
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

    const activeKitCount = validation.bom.length
    const activeBrickCount = validation.bom.reduce((sum, item) => sum + item.totalLeafParts, 0)

    const matchingConfig = uvrModel.configurations.find(cfg =>
        sameFeatureSet(cfg.requiredFeatures, effectiveSelectedFeatureIds)
    )

    const concreteSelectableFeatures = allFeatures.filter(
        f => f.nature === 'concrete' && f.presence !== 'mandatory'
    )

    const canSaveDerivedCopy = validation.valid && Boolean(bridge.currentUserId || !bridge.isReadOnly)

    const displayModeItems: SignatureTabItem[] = [
        { id: '100', label: 'Design Only' },
        { id: '150-ghost', label: 'Ghost Kit' },
        { id: '150-all', label: 'Full Kit' }
    ]

    const syncMatchingPreset = (nextIds: string[]) => {
        setPreviewConfig(findMatchingUvrConfigurationId(uvrModel, nextIds))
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

    const handleOpenSaveVariantForm = () => {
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
            note: `Saved variant "${humanizeUvrIdentifier(newConfigName.trim())}".`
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
            note: `Removed variant "${humanizeUvrIdentifier(configId)}".`
        })
    }

    const newConfigValidation = validateUvrSelection(
        uvrModel,
        newConfigFeatures.length > 0 ? newConfigFeatures : effectiveSelectedFeatureIds
    )

    return (
        <div className='uvr-editor-panel'>
            {/* Header Row */}
            <div className='uvr-panel-header'>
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

            <div className='uvr-variants-body'>
                {/* Named Variants Pill Strip */}
                <div className='uvr-presets-section'>
                    <div className='uvr-section-head'>
                        <span>Named Variants</span>
                        {!bridge.isReadOnly && (
                            <button
                                type='button'
                                className='button fill green uvr-mini-btn'
                                onClick={handleOpenSaveVariantForm}
                            >
                                <AddIcon/>
                                <span>Save Variant</span>
                            </button>
                        )}
                    </div>

                    {uvrModel.configurations.length === 0 ? (
                        <SignatureSidebarEmpty
                            className='uvr-variants-empty'
                            icon={<VariantsIcon/>}
                            title='No named variants yet'
                            action={!bridge.isReadOnly ? (
                                <button
                                    type='button'
                                    className='button fill green uvr-mini-btn'
                                    onClick={handleOpenSaveVariantForm}
                                >
                                    <AddIcon/>
                                    <span>Save current mix as variant</span>
                                </button>
                            ) : undefined}
                        />
                    ) : (
                        <div className='uvr-preset-pills' role='list' aria-label='Named Variants'>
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
                                        {!bridge.isReadOnly && (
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
                    )}

                    {showNewConfig && !bridge.isReadOnly && (
                        <form className='uvr-inline-form' onSubmit={event => {
                            void handleCreateConfig(event)
                        }}>
                            <input
                                type='text'
                                placeholder='Variant name (e.g. Racing)'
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
                                    Save Variant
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
            </div>
        </div>
    )
}
