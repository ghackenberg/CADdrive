import * as React from 'react'

import { Group, Object3D } from 'three'

import {
    canonicalizeUvrId,
    CustomLDrawDocument,
    deriveUvrVariant,
    parseCustomLDrawModel,
    parseUvrModel,
    removeUvrConfiguration,
    upsertUvrConfiguration,
    UvrModel,
    validateUvrSelection
} from 'productboard-ldraw'

import { getInitialResolvedTheme, useOptionalTheme } from '../../contexts/Theme'
import { disposeReplayGroup, serializeCustomLDrawGroup } from '../../functions/editor'
import { humanizeUvrIdentifier, humanizeUvrViolation } from '../../functions/plainLabels'
import { renderCleanPreviewBlob } from '../../functions/render'
import {
    applyConstraintAutoFixSelection,
    defaultFeatureSelection,
    findMatchingUvrConfigurationId,
    sameFeatureSet
} from '../../functions/uvrStudioHelpers'
import { LDRAW_LOADER, loadMaterials } from '../../loaders/ldraw'
import {
    AddIcon,
    CheckIcon,
    CloseIcon,
    ConflictIcon,
    PlayIcon,
    VariantsIcon
} from '../icons/EditorIcons'
import { SignatureSidebarEmpty } from '../layout/SignatureSidebar'
import type { EditorSlotBridge } from '../views/ProductVersionEditor'

export interface UvrEditorPanelProps {
    bridge: EditorSlotBridge
    uvrModel: UvrModel
    previewConfigId?: string | null
    onPreviewConfigChange?: (configId: string | null) => void
    onHighlightIdsChange?: (ids: string[]) => void
    selectedFeatureIds?: string[]
    onSelectedFeatureIdsChange?: (ids: string[]) => void
    showConflictsIn3D?: boolean
    onShowConflictsIn3DChange?: (show: boolean) => void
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

export const UvrEditorPanel: React.FC<UvrEditorPanelProps> = ({
    bridge,
    uvrModel,
    previewConfigId,
    onPreviewConfigChange,
    onHighlightIdsChange,
    selectedFeatureIds,
    onSelectedFeatureIdsChange,
    showConflictsIn3D,
    onShowConflictsIn3DChange
}) => {
    const resolvedTheme = useOptionalTheme()?.resolvedTheme ?? getInitialResolvedTheme()

    const [internalSelectedFeatureIds, setInternalSelectedFeatureIds] = React.useState<string[]>(() =>
        uvrModel.isUvrModel ? defaultFeatureSelection(uvrModel) : []
    )
    const [internalPreviewConfigId, setInternalPreviewConfigId] = React.useState<string | null>(null)
    const [internalShowConflictsIn3D, setInternalShowConflictsIn3D] = React.useState(false)

    const [statusNote, setStatusNote] = React.useState<string>()

    // Named Variants form
    const [showNewConfig, setShowNewConfig] = React.useState(false)
    const [newConfigName, setNewConfigName] = React.useState('')
    const [newConfigFeatures, setNewConfigFeatures] = React.useState<string[]>([])
    const [newConfigError, setNewConfigError] = React.useState<string | null>(null)

    // Preview image cache
    const previewCacheRef = React.useRef<Map<string, { signature: string; url: string | null }>>(new Map())
    const [previewUrls, setPreviewUrls] = React.useState<Record<string, string | null>>({})

    const effectiveSelectedFeatureIds = selectedFeatureIds ?? internalSelectedFeatureIds
    const effectivePreviewConfigId = previewConfigId !== undefined ? previewConfigId : internalPreviewConfigId
    const effectiveShowConflictsIn3D = showConflictsIn3D ?? internalShowConflictsIn3D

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

    const validation = React.useMemo(
        () => (uvrModel.isUvrModel ? validateUvrSelection(uvrModel, effectiveSelectedFeatureIds) : null),
        [effectiveSelectedFeatureIds, uvrModel]
    )

    // Render offscreen preview thumbnails for Named Variants
    React.useEffect(() => {
        if (
            !uvrModel.isUvrModel
            || uvrModel.configurations.length === 0
            || typeof window === 'undefined'
            || typeof URL === 'undefined'
            || typeof URL.createObjectURL !== 'function'
        ) {
            if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
                for (const cached of previewCacheRef.current.values()) {
                    if (cached.url) {
                        URL.revokeObjectURL(cached.url)
                    }
                }
            }
            previewCacheRef.current.clear()
            setPreviewUrls({})
            return undefined
        }

        let cancelled = false
        const nextEntries = uvrModel.configurations.map(cfg => {
            const derived = deriveUvrVariant(uvrModel, cfg.id, { allowInvalid: true })
            const hasGeometry = derived.derivedDocument.parts.length > 0
                || derived.derivedDocument.submodels.some(sub => sub.parts.length > 0)
            const docJson = JSON.stringify(derived.derivedDocument)
            const signature = `${cfg.id}::${resolvedTheme}::${docJson}`
            return { id: cfg.id, signature, hasGeometry, docJson }
        })

        const activeIds = new Set(nextEntries.map(entry => entry.id))
        for (const [cachedId, cached] of previewCacheRef.current.entries()) {
            if (!activeIds.has(cachedId)) {
                if (cached.url) {
                    URL.revokeObjectURL(cached.url)
                }
                previewCacheRef.current.delete(cachedId)
            }
        }

        const initialUrls: Record<string, string | null> = {}
        const missingEntries: typeof nextEntries = []
        for (const entry of nextEntries) {
            const cached = previewCacheRef.current.get(entry.id)
            if (cached && cached.signature === entry.signature) {
                initialUrls[entry.id] = cached.url
            } else {
                if (cached?.url) {
                    URL.revokeObjectURL(cached.url)
                }
                previewCacheRef.current.delete(entry.id)
                if (!entry.hasGeometry) {
                    previewCacheRef.current.set(entry.id, { signature: entry.signature, url: null })
                    initialUrls[entry.id] = null
                } else {
                    initialUrls[entry.id] = null
                    missingEntries.push(entry)
                }
            }
        }
        setPreviewUrls(initialUrls)

        if (missingEntries.length === 0) {
            return undefined
        }

        void (async () => {
            for (const entry of missingEntries) {
                if (cancelled) {
                    return
                }
                let objectUrl: string | null = null
                try {
                    const group = await parseCustomLDrawModel(LDRAW_LOADER, loadMaterials(), entry.docJson)
                    try {
                        group.rotation.x = Math.PI
                        const blob = await renderCleanPreviewBlob(group, 320, 200, resolvedTheme)
                        if (blob && !cancelled) {
                            objectUrl = URL.createObjectURL(blob)
                        }
                    } finally {
                        disposeReplayGroup(group, LDRAW_LOADER.materials || [])
                    }
                } catch {
                    objectUrl = null
                }
                if (cancelled) {
                    if (objectUrl) {
                        URL.revokeObjectURL(objectUrl)
                    }
                    return
                }
                previewCacheRef.current.set(entry.id, { signature: entry.signature, url: objectUrl })
                setPreviewUrls(prev => ({
                    ...prev,
                    [entry.id]: objectUrl
                }))
            }
        })()

        return () => {
            cancelled = true
        }
    }, [uvrModel, resolvedTheme])

    React.useEffect(() => () => {
        if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
            for (const cached of previewCacheRef.current.values()) {
                if (cached.url) {
                    URL.revokeObjectURL(cached.url)
                }
            }
        }
        previewCacheRef.current.clear()
    }, [])

    // ------------------------------------------------------------------------
    // Active UVR State Calculations
    // ------------------------------------------------------------------------

    const hasUvrContent = Boolean(uvrModel.isUvrModel && validation)
    const activeKitCount = validation ? validation.bom.length : 0
    const activeBrickCount = validation ? validation.bom.reduce((sum, item) => sum + item.totalLeafParts, 0) : 0

    const matchingConfig = hasUvrContent
        ? uvrModel.configurations.find(cfg =>
            sameFeatureSet(cfg.requiredFeatures, effectiveSelectedFeatureIds)
        )
        : undefined
    const canSaveCurrentMix = !bridge.isReadOnly && !matchingConfig

    React.useEffect(() => {
        if (!canSaveCurrentMix) {
            setShowNewConfig(false)
            setNewConfigError(null)
        }
    }, [canSaveCurrentMix])

    const concreteSelectableFeatures = allFeatures.filter(
        f => f.nature === 'concrete' && f.presence !== 'mandatory'
    )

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

    const handleOpenSaveVariantForm = () => {
        setNewConfigError(null)
        setNewConfigFeatures(hasUvrContent ? effectiveSelectedFeatureIds : [])
        setShowNewConfig(prev => !prev)
    }

    const handleCreateConfig = async (event: React.FormEvent) => {
        event.preventDefault()
        if (bridge.isReadOnly) {
            return
        }
        const trimmed = newConfigName.trim()
        if (!trimmed) {
            setNewConfigError('Enter a variant name.')
            return
        }
        const cleanBase = trimmed.replace(/^ct_/i, '').replace(/\s+/g, '_')
        if (!cleanBase) {
            setNewConfigError('Enter a valid variant name.')
            return
        }
        const canonicalId = `ct_${cleanBase}`
        if (uvrModel.configurations.some(c => c.id.toLowerCase() === canonicalId.toLowerCase())) {
            setNewConfigError(`Named variant "${humanizeUvrIdentifier(canonicalId)}" already exists.`)
            return
        }
        setNewConfigError(null)
        const chosenFeatures = hasUvrContent
            ? (newConfigFeatures.length > 0 ? newConfigFeatures : effectiveSelectedFeatureIds)
            : []
        const nextDoc = upsertUvrConfiguration(getCurrentDoc(), trimmed, chosenFeatures)
        await applyUvrUpdate(nextDoc, {
            preservePreview: true,
            nextSelectedIds: chosenFeatures,
            note: `Saved variant "${humanizeUvrIdentifier(canonicalId)}".`
        })
        setPreviewConfig(canonicalId)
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

    const newConfigValidation = React.useMemo(
        () => (hasUvrContent && showNewConfig
            ? validateUvrSelection(uvrModel, newConfigFeatures.length > 0 ? newConfigFeatures : effectiveSelectedFeatureIds)
            : null),
        [effectiveSelectedFeatureIds, hasUvrContent, newConfigFeatures, showNewConfig, uvrModel]
    )

    return (
        <div className='uvr-editor-panel'>
            {statusNote && (
                <div className='uvr-status-note'>
                    <span>{statusNote}</span>
                    <button type='button' aria-label='Dismiss notice' onClick={() => setStatusNote(undefined)}>×</button>
                </div>
            )}

            <div className='uvr-variants-body'>
                {/* Named Variants List */}
                <div className='uvr-presets-section'>
                    <div className='uvr-section-head'>
                        <span>Named Variants</span>
                        {canSaveCurrentMix && (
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
                            description={!hasUvrContent && !bridge.isReadOnly
                                ? 'Create a named variant, or add features and brick groups in Parts.'
                                : undefined}
                            action={canSaveCurrentMix ? (
                                <button
                                    type='button'
                                    className='button fill green uvr-mini-btn'
                                    onClick={handleOpenSaveVariantForm}
                                >
                                    <AddIcon/>
                                    <span>{hasUvrContent ? 'Save current mix as variant' : 'Create Named Variant'}</span>
                                </button>
                            ) : undefined}
                        />
                    ) : (
                        <>
                            <div className='uvr-variant-list' role='list' aria-label='Named Variants'>
                                {uvrModel.configurations.map(cfg => {
                                    const cfgValidation = validateUvrSelection(uvrModel, cfg.id)
                                    const isActive = matchingConfig?.id === cfg.id || effectivePreviewConfigId === cfg.id
                                    const friendlyCfgName = humanizeUvrIdentifier(cfg.name)
                                    const previewUrl = previewUrls[cfg.id] ?? null
                                    return (
                                        <div key={cfg.id} className={`uvr-variant-card ${isActive ? 'active' : ''}`} role='listitem'>
                                            <button
                                                type='button'
                                                className='uvr-variant-card-btn'
                                                aria-pressed={isActive}
                                                onClick={() => handleSelectPreset(cfg.id)}
                                            >
                                                <div className='uvr-variant-thumb'>
                                                    {previewUrl ? (
                                                        <img
                                                            className='uvr-variant-thumb-img'
                                                            src={previewUrl}
                                                            alt={`${friendlyCfgName} preview`}
                                                        />
                                                    ) : (
                                                        <span className='uvr-variant-thumb-placeholder' aria-hidden='true'>
                                                            <VariantsIcon/>
                                                        </span>
                                                    )}
                                                </div>
                                                <div className='uvr-variant-meta'>
                                                    <span className='uvr-variant-title'>{friendlyCfgName}</span>
                                                    <span className={`uvr-variant-status ${cfgValidation.valid ? 'valid' : 'invalid'}`}>
                                                        {cfgValidation.valid ? <CheckIcon/> : <ConflictIcon/>}
                                                        <span>{cfgValidation.valid ? 'All parts fit' : 'Part fit issue'}</span>
                                                    </span>
                                                </div>
                                            </button>
                                            {!bridge.isReadOnly && (
                                                <button
                                                    type='button'
                                                    className='uvr-variant-delete'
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
                            </div>

                            {!matchingConfig && hasUvrContent && (
                                <div className='uvr-custom-mix-banner' title='Custom mix of part choices'>
                                    <span>Unsaved custom mix</span>
                                </div>
                            )}
                        </>
                    )}

                    {showNewConfig && canSaveCurrentMix && (
                        <form className='uvr-inline-form' onSubmit={event => {
                            void handleCreateConfig(event)
                        }}>
                            <input
                                type='text'
                                placeholder={hasUvrContent ? 'Variant name (e.g. Racing)' : 'Variant name (e.g. Standard)'}
                                value={newConfigName}
                                onChange={event => {
                                    setNewConfigName(event.currentTarget.value)
                                    if (newConfigError) {
                                        setNewConfigError(null)
                                    }
                                }}
                            />
                            {newConfigError && (
                                <div className='uvr-inline-error' role='alert'>
                                    <ConflictIcon/>
                                    <span>{newConfigError}</span>
                                </div>
                            )}
                            {concreteSelectableFeatures.length > 0 && (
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
                            )}
                            {hasUvrContent && newConfigValidation && (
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
                            )}
                            <div className='uvr-form-actions'>
                                <button type='submit' className='button fill green uvr-mini-btn'>
                                    Save Variant
                                </button>
                                <button
                                    type='button'
                                    className='button stroke gray uvr-mini-btn'
                                    onClick={() => {
                                        setShowNewConfig(false)
                                        setNewConfigError(null)
                                    }}
                                >
                                    Cancel
                                </button>
                            </div>
                        </form>
                    )}
                </div>

                {hasUvrContent && validation && (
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
                )}
            </div>
        </div>
    )
}
