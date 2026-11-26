import * as React from 'react'
import { useLocation, useParams } from 'react-router'

import { Group, Material } from 'three'

import { VersionClient } from 'productboard-client'
import { VersionRead } from 'productboard-common'
import {
    canonicalizeUvrId,
    CustomLDrawDocument,
    deriveUvrVariant,
    exportUvrToUvl,
    parseCustomLDrawModel,
    parseUvrModel,
    upsertUvrConfiguration,
    UvrConfiguration,
    UvrFeatureNode,
    UvrModel,
    validateUvrSelection
} from 'productboard-ldraw'

import { LoadingView } from './Loading'
import { UserContext } from '../../contexts/User'
import { VersionContext } from '../../contexts/Version'
import { disposeReplayGroup } from '../../functions/editor'
import { renderCleanPreviewBlob } from '../../functions/render'
import { useVersion } from '../../hooks/entity'
import { useAsyncHistory } from '../../hooks/history'
import { useVersions } from '../../hooks/list'
import { computeNextSemVer, SemVerBump } from '../../hooks/useEditorOperations'
import { isLDrawVersionType, loadVersionAsCustomLDrawDocument } from '../../hooks/useProductUvrSummaries'
import { getMaterials, LDRAW_LOADER, MATERIAL_LOADING } from '../../loaders/ldraw'
import { EditorSaveModal } from '../editor/EditorSaveModal'
import {
    BackIcon,
    CheckIcon,
    ChevronDownIcon,
    ChevronRightIcon,
    ConflictIcon,
    DownloadIcon,
    ResetCameraIcon,
    SaveIcon,
    VariantsIcon
} from '../icons/EditorIcons'
import { ProductFooter, ProductFooterItem } from '../snippets/ProductFooter'
import { collectUvrSubmodelPaths } from '../uvr/UvrEditorPanel'
import { ModelView3D } from '../widgets/ModelView3D'

import PartIcon from '/src/images/part.png'
import VariantIcon from '/src/images/version.png'

type ViewportDisplayMode = '100' | '150-ghost' | '150-all'
type SaveModalMode = 'derive-100' | 'save-preset'

function triggerTextDownload(filename: string, content: string, mimeType: string): void {
    const blob = new Blob([content], { type: mimeType })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
}

function sameFeatureSet(a: string[], b: string[]): boolean {
    const setA = new Set(a.map(id => canonicalizeUvrId(id)))
    const setB = new Set(b.map(id => canonicalizeUvrId(id)))
    if (setA.size !== setB.size) {
        return false
    }
    return Array.from(setA).every(id => setB.has(id))
}

function defaultFeatureSelection(uvr: UvrModel): string[] {
    if (uvr.configurations.length > 0) {
        const validConfig = uvr.configurations.find(cfg => validateUvrSelection(uvr, cfg.id).valid)
        const initial = validConfig || uvr.configurations[0]
        return [...initial.requiredFeatures]
    }
    const chosen: string[] = []
    for (const node of Object.values(uvr.features)) {
        if (node.nature === 'abstract' && (node.groupLogic === 'xor' || node.groupLogic === 'or') && node.childFeatureIds.length > 0) {
            if (node.presence === 'mandatory') {
                chosen.push(node.childFeatureIds[0])
            }
        }
    }
    return chosen
}

export const ProductVersionVariantView: React.FC = () => {
    const { hash } = useLocation()
    const { productId, versionId } = useParams<{ productId: string; versionId: string }>()
    const { goBack, push } = useAsyncHistory()

    const versions = useVersions(productId)
    const version = useVersion(productId, versionId)
    const { contextUser } = React.useContext(UserContext)
    const { setContextVersion } = React.useContext(VersionContext)

    const viewRef = React.useRef<ModelView3D>(null)
    const previewGroupRef = React.useRef<Group>(new Group())
    const availableMaterialsRef = React.useRef<Material[] | undefined>(undefined)
    const hasInitializedCameraRef = React.useRef<boolean>(false)
    const buildTokenRef = React.useRef<number>(0)

    const [availableMaterials, setAvailableMaterials] = React.useState<Material[]>()
    const [sourceDoc, setSourceDoc] = React.useState<CustomLDrawDocument | null>(null)
    const [uvrModel, setUvrModel] = React.useState<UvrModel | null>(null)
    const [isLoading, setIsLoading] = React.useState<boolean>(true)
    const [loadError, setLoadError] = React.useState<string>()

    const [selectedFeatureIds, setSelectedFeatureIds] = React.useState<string[]>([])
    const [displayMode, setDisplayMode] = React.useState<ViewportDisplayMode>('100')
    const [highlightConflicts, setHighlightConflicts] = React.useState<boolean>(true)
    const [showBom, setShowBom] = React.useState<boolean>(false)
    const [sceneVersion, setSceneVersion] = React.useState<number>(0)

    // Save Modal state (reused EditorSaveModal)
    const [saveMode, setSaveMode] = React.useState<SaveModalMode>('derive-100')
    const [saveOpen, setSaveOpen] = React.useState<boolean>(false)
    const [showPresetForm, setShowPresetForm] = React.useState<boolean>(false)
    const [presetName, setPresetName] = React.useState<string>('')
    const [description, setDescription] = React.useState<string>('')
    const [bump, setBump] = React.useState<SemVerBump>('minor')
    const [isSaving, setIsSaving] = React.useState<boolean>(false)
    const [saveError, setSaveError] = React.useState<string>()

    availableMaterialsRef.current = availableMaterials

    React.useEffect(() => {
        let active = true
        getMaterials().then(mats => {
            if (active) {
                setAvailableMaterials(mats)
            }
        }).catch(() => {
            // handled via loader fallback
        })
        return () => {
            active = false
        }
    }, [])

    React.useEffect(() => {
        return () => {
            disposeReplayGroup(previewGroupRef.current, availableMaterialsRef.current || [])
        }
    }, [])

    // Load version document and parse Three-Tier UVR model
    React.useEffect(() => {
        if (!version) {
            return undefined
        }
        if (!isLDrawVersionType(version.modelType)) {
            setIsLoading(false)
            setLoadError(`Version format "${version.modelType}" does not support LDraw Three-Tier UVR variants.`)
            return undefined
        }

        let cancelled = false
        setIsLoading(true)
        setLoadError(undefined)
        hasInitializedCameraRef.current = false

        ;(async () => {
            try {
                const doc = await loadVersionAsCustomLDrawDocument(version)
                if (cancelled || !doc) {
                    return
                }
                const parsed = parseUvrModel(doc)
                setSourceDoc(doc)
                setUvrModel(parsed)
                setSelectedFeatureIds(defaultFeatureSelection(parsed))
                setIsLoading(false)
            } catch (err) {
                if (!cancelled) {
                    setLoadError(err instanceof Error ? err.message : 'Failed to load model for variant configuration.')
                    setIsLoading(false)
                }
            }
        })()

        return () => {
            cancelled = true
        }
    }, [version])

    const validation = React.useMemo(() => {
        if (!uvrModel) {
            return null
        }
        return validateUvrSelection(uvrModel, selectedFeatureIds)
    }, [uvrModel, selectedFeatureIds])

    const derivation = React.useMemo(() => {
        if (!uvrModel) {
            return null
        }
        return deriveUvrVariant(uvrModel, selectedFeatureIds, { allowInvalid: true })
    }, [uvrModel, selectedFeatureIds])

    const activePreset: UvrConfiguration | undefined = React.useMemo(() => {
        if (!uvrModel) {
            return undefined
        }
        return uvrModel.configurations.find(cfg => sameFeatureSet(cfg.requiredFeatures, selectedFeatureIds))
    }, [uvrModel, selectedFeatureIds])

    // Rebuild 3D preview group cleanly whenever derivation or displayMode changes
    React.useEffect(() => {
        if (!uvrModel || !uvrModel.isUvrModel || !derivation) {
            return
        }
        const docToRender = displayMode === '100'
            ? derivation.derivedDocument
            : uvrModel.document

        const token = ++buildTokenRef.current
        ;(async () => {
            try {
                const built = await parseCustomLDrawModel(
                    LDRAW_LOADER,
                    MATERIAL_LOADING,
                    JSON.stringify(docToRender)
                )
                const sharedMaterials = availableMaterialsRef.current || []
                if (buildTokenRef.current !== token) {
                    disposeReplayGroup(built, sharedMaterials)
                    return
                }

                const container = previewGroupRef.current
                for (const oldChild of [...container.children]) {
                    container.remove(oldChild)
                    disposeReplayGroup(oldChild, sharedMaterials)
                }
                container.rotation.x = Math.PI
                for (const child of [...built.children]) {
                    container.add(child)
                }
                disposeReplayGroup(built, sharedMaterials)

                setSceneVersion(prev => prev + 1)
                if (!hasInitializedCameraRef.current) {
                    hasInitializedCameraRef.current = true
                    viewRef.current?.resetCamera()
                }
            } catch (err) {
                if (buildTokenRef.current === token) {
                    setLoadError(err instanceof Error ? err.message : 'Failed to render 3D variant preview.')
                }
            }
        })()
    }, [uvrModel, derivation, displayMode])

    // Compute 3D highlight/marked paths for conflicts (RED) & 150%-ghost active parts (GREEN)
    const { highlightedPaths, markedPaths } = React.useMemo(() => {
        if (!validation) {
            return { highlightedPaths: [] as string[], markedPaths: [] as string[] }
        }
        const conflictIds = new Set<string>()
        if (!validation.valid && highlightConflicts) {
            for (const violation of validation.violations) {
                for (const id of violation.conflictingFeatureIds) {
                    conflictIds.add(id)
                }
                if (violation.sourceFeatureId && violation.sourceFeatureId.startsWith('ft_c_')) {
                    conflictIds.add(violation.sourceFeatureId)
                }
            }
        }

        const highlighted = conflictIds.size > 0
            ? collectUvrSubmodelPaths(previewGroupRef.current, Array.from(conflictIds))
            : []

        const marked = displayMode === '150-ghost'
            ? collectUvrSubmodelPaths(previewGroupRef.current, validation.activeFeatureIds.filter(id => !conflictIds.has(id)))
            : []

        return { highlightedPaths: highlighted, markedPaths: marked }
    }, [validation, highlightConflicts, displayMode, sceneVersion])

    const nextSemVer = React.useMemo(
        () => computeNextSemVer(versions, version, bump),
        [versions, version, bump]
    )

    const selectXorOption = (group: UvrFeatureNode, chosenChildId: string) => {
        setSelectedFeatureIds(prev => {
            const siblings = new Set(group.childFeatureIds)
            const filtered = prev.filter(id => !siblings.has(id))
            return [...filtered, chosenChildId]
        })
    }

    const toggleMultiFeature = (featureId: string) => {
        setSelectedFeatureIds(prev => (
            prev.includes(featureId)
                ? prev.filter(id => id !== featureId)
                : [...prev, featureId]
        ))
    }

    const openSaveModal = (mode: SaveModalMode) => {
        if (!validation?.valid) {
            return
        }
        setSaveMode(mode)
        setSaveError(undefined)
        if (mode === 'derive-100') {
            const label = activePreset ? activePreset.name : 'custom'
            setDescription(`Derived 100% variant: ${label}`)
            setBump('minor')
        } else {
            const suggested = presetName.trim() || 'custom_variant'
            setPresetName(suggested)
            setDescription(`Added Tier-1 UVR configuration: ct_${suggested}`)
            setBump('patch')
        }
        setSaveOpen(true)
    }

    const handleConfirmSave = async () => {
        if (!uvrModel || !sourceDoc || !derivation || !validation?.valid) {
            return
        }
        if (!contextUser) {
            setSaveError('Please sign in to save a version.')
            return
        }
        setIsSaving(true)
        setSaveError(undefined)
        try {
            const docToSave = saveMode === 'derive-100'
                ? derivation.derivedDocument
                : upsertUvrConfiguration(sourceDoc, presetName.trim() || 'custom_variant', selectedFeatureIds)

            const { major, minor, patch } = computeNextSemVer(versions, version, bump)
            const modelJson = JSON.stringify(docToSave)
            const modelBlob = new Blob([modelJson], { type: 'application/x-ldraw-model' })
            const deltaBlob = new Blob([JSON.stringify([])], { type: 'application/x-ldraw-delta' })
            let imageBlob: Blob | null = null
            try {
                const previewGroup = await parseCustomLDrawModel(LDRAW_LOADER, MATERIAL_LOADING, modelJson)
                try {
                    imageBlob = await renderCleanPreviewBlob(previewGroup)
                } finally {
                    disposeReplayGroup(previewGroup, availableMaterialsRef.current || [])
                }
            } catch {
                imageBlob = null
            }

            const savedVersion: VersionRead = await VersionClient.addVersion(
                productId,
                {
                    baseVersionIds: [versionId],
                    major,
                    minor,
                    patch,
                    description: description.trim()
                },
                { model: modelBlob, delta: deltaBlob, image: imageBlob }
            )
            setContextVersion(savedVersion)
            await goBack()
        } catch (err) {
            setSaveError(err instanceof Error ? err.message : 'Failed to save version.')
            setIsSaving(false)
        }
    }

    const footerItems: ProductFooterItem[] = [
        { text: 'Variants view', image: VariantIcon, hash: '' },
        { text: 'Model view', image: PartIcon, hash: '#model' }
    ]

    if (!version || isLoading) {
        return <LoadingView/>
    }

    if (loadError || !uvrModel || !uvrModel.isUvrModel) {
        return (
            <main className='view product-version-variant variant-guard-view'>
                <div className='variant-guard-card'>
                    <VariantsIcon/>
                    <h2>No Three-Tier UVR Structure Found</h2>
                    <p>
                        {loadError || 'This version does not contain Tier 1 (ct_*), Tier 2 (ft_*), or Tier 3 (pt_*) submodels yet.'}
                    </p>
                    <div className='variant-guard-actions'>
                        {isLDrawVersionType(version.modelType) && (
                            <button
                                type='button'
                                className='button fill blue editor-icon-btn'
                                onClick={() => {
                                    void push(`/products/${productId}/versions/${versionId}/editor`)
                                }}
                            >
                                <VariantsIcon/>
                                <span>Open in 3D Editor</span>
                            </button>
                        )}
                        <button
                            type='button'
                            className='button stroke green editor-icon-btn'
                            onClick={() => {
                                void goBack()
                            }}
                        >
                            <BackIcon/>
                            <span>Back to Versions</span>
                        </button>
                    </div>
                </div>
            </main>
        )
    }

    const allFeatures = Object.values(uvrModel.features)
    const xorGroups = allFeatures.filter(f => f.nature === 'abstract' && f.groupLogic === 'xor' && f.childFeatureIds.length > 0)
    const orGroups = allFeatures.filter(f => f.nature === 'abstract' && f.groupLogic === 'or' && f.childFeatureIds.length > 0)
    const groupedChildIds = new Set<string>([
        ...xorGroups.flatMap(g => g.childFeatureIds),
        ...orGroups.flatMap(g => g.childFeatureIds)
    ])
    const standaloneFeatures = allFeatures.filter(
        f => f.nature === 'concrete' && !groupedChildIds.has(f.id)
    )
    const totalLeafParts = (validation?.bom || []).reduce((sum, entry) => sum + entry.totalLeafParts, 0)

    return (
        <>
            <main className={`view sidebar product-version-variant ${!hash ? 'hidden' : 'visible'}`}>
                <div className='variantData'>
                    <div className='variant-toolbar'>
                        <div className='variant-toolbar-group'>
                            <button
                                type='button'
                                className='button fill gray editor-icon-btn'
                                title='Back to versions'
                                aria-label='Back to versions'
                                onClick={() => {
                                    void goBack()
                                }}
                            >
                                <BackIcon/>
                            </button>
                            <span className='variant-version-pill'>
                                v{version.major}.{version.minor}.{version.patch}
                            </span>
                        </div>

                        <div className='variant-mode-switch' role='group' aria-label='3D preview mode'>
                            <button
                                type='button'
                                className={`variant-mode-btn ${displayMode === '100' ? 'active' : ''}`}
                                onClick={() => setDisplayMode('100')}
                            >
                                100%
                            </button>
                            <button
                                type='button'
                                className={`variant-mode-btn ${displayMode === '150-ghost' ? 'active' : ''}`}
                                onClick={() => setDisplayMode('150-ghost')}
                            >
                                150% Ghost
                            </button>
                            <button
                                type='button'
                                className={`variant-mode-btn ${displayMode === '150-all' ? 'active' : ''}`}
                                onClick={() => setDisplayMode('150-all')}
                            >
                                150% All
                            </button>
                        </div>

                        <div className='variant-toolbar-actions'>
                            <button
                                type='button'
                                className='button stroke blue editor-icon-btn'
                                disabled={!validation?.valid}
                                title={validation?.valid ? 'Download pruned 100% .ldr model' : 'Resolve constraint violations before exporting'}
                                onClick={() => {
                                    if (derivation && validation?.valid) {
                                        const name = activePreset ? activePreset.name : 'custom'
                                        triggerTextDownload(`${name}_100.ldr`, derivation.ldrawText, 'text/plain')
                                    }
                                }}
                            >
                                <DownloadIcon/>
                                <span className='variant-btn-label'>.ldr</span>
                            </button>
                            <button
                                type='button'
                                className='button stroke blue editor-icon-btn'
                                title='Export feature model as Universal Variability Language (.uvl)'
                                onClick={() => {
                                    triggerTextDownload(
                                        `${(uvrModel.document.rootName || 'model').replace(/\.(ldr|mpd)$/i, '')}.uvl`,
                                        exportUvrToUvl(uvrModel),
                                        'text/plain'
                                    )
                                }}
                            >
                                <DownloadIcon/>
                                <span className='variant-btn-label'>.uvl</span>
                            </button>
                            <button
                                type='button'
                                className='button fill green editor-icon-btn'
                                disabled={!validation?.valid}
                                title={validation?.valid ? 'Save derived 100% model as new CADdrive version' : 'Resolve constraint violations first'}
                                onClick={() => openSaveModal('derive-100')}
                            >
                                <SaveIcon/>
                                <span className='variant-btn-label'>Derive 100%</span>
                            </button>
                        </div>
                    </div>

                    <div className='variant-scroll'>
                        {/* Tier 1: Configuration Presets */}
                        <section className='variant-section'>
                            <div className='variant-section-title'>
                                <span>Tier 1 · Configurations (<code>ct_*</code>)</span>
                                {!activePreset && validation?.valid && (
                                    <button
                                        type='button'
                                        className='button stroke green variant-inline-save-btn'
                                        onClick={() => setShowPresetForm(prev => !prev)}
                                    >
                                        + Save as Preset
                                    </button>
                                )}
                            </div>

                            {showPresetForm && !activePreset && validation?.valid && (
                                <form
                                    className='variant-preset-form'
                                    onSubmit={event => {
                                        event.preventDefault()
                                        if (presetName.trim()) {
                                            setShowPresetForm(false)
                                            openSaveModal('save-preset')
                                        }
                                    }}
                                >
                                    <input
                                        type='text'
                                        placeholder='Preset name (e.g. endurance)'
                                        value={presetName}
                                        required={true}
                                        onChange={event => setPresetName(event.currentTarget.value)}
                                    />
                                    <button type='submit' className='button fill green variant-inline-save-btn' disabled={!presetName.trim()}>
                                        Save ct_*
                                    </button>
                                    <button type='button' className='button stroke gray variant-inline-save-btn' onClick={() => setShowPresetForm(false)}>
                                        Cancel
                                    </button>
                                </form>
                            )}

                            {uvrModel.configurations.length > 0 ? (
                                <div className='variant-preset-row'>
                                    {uvrModel.configurations.map(cfg => {
                                        const isSelected = activePreset?.id === cfg.id
                                        const cfgValid = validateUvrSelection(uvrModel, cfg.id).valid
                                        return (
                                            <button
                                                key={cfg.id}
                                                type='button'
                                                className={`variant-preset-pill ${isSelected ? 'selected' : ''} ${cfgValid ? 'valid' : 'invalid'}`}
                                                onClick={() => setSelectedFeatureIds([...cfg.requiredFeatures])}
                                            >
                                                {cfgValid ? <CheckIcon/> : <ConflictIcon/>}
                                                <span>{cfg.name}</span>
                                            </button>
                                        )
                                    })}
                                    {!activePreset && (
                                        <span className='variant-custom-tag'>Custom selection</span>
                                    )}
                                </div>
                            ) : (
                                <p className='variant-muted-hint'>Interactive ad-hoc configuration (no saved presets yet).</p>
                            )}
                        </section>

                        {/* Live Constraint Status Banner */}
                        {validation && (
                            <section className={`variant-validation-banner ${validation.valid ? 'valid' : 'invalid'}`} role='status'>
                                <div className='variant-validation-head'>
                                    <div className='variant-validation-summary'>
                                        {validation.valid ? <CheckIcon/> : <ConflictIcon/>}
                                        <strong>
                                            {validation.valid
                                                ? `Valid Configuration · ${validation.bom.length} modules · ${totalLeafParts} parts`
                                                : `${validation.violations.length} Constraint Violation${validation.violations.length === 1 ? '' : 's'}`}
                                        </strong>
                                    </div>
                                    {!validation.valid && (
                                        <label className='variant-conflict-toggle'>
                                            <input
                                                type='checkbox'
                                                checked={highlightConflicts}
                                                onChange={event => setHighlightConflicts(event.currentTarget.checked)}
                                            />
                                            <span>3D Highlight</span>
                                        </label>
                                    )}
                                </div>

                                {!validation.valid && (
                                    <ul className='variant-violation-list'>
                                        {validation.violations.map((v, idx) => (
                                            <li key={`${v.kind}-${idx}`}>{v.message}</li>
                                        ))}
                                    </ul>
                                )}
                            </section>
                        )}

                        {/* Tier 2: Interactive Feature Configurator */}
                        <section className='variant-section'>
                            <div className='variant-section-title'>
                                <span>Tier 2 · Feature Selection (<code>ft_*</code>)</span>
                                <span className='variant-section-meta'>
                                    {uvrModel.globalConstraints.length} global rule{uvrModel.globalConstraints.length === 1 ? '' : 's'}
                                </span>
                            </div>

                            <div className='variant-group-grid'>
                                {xorGroups.map(group => (
                                    <div key={group.id} className='variant-group-card'>
                                        <div className='variant-group-head'>
                                            <strong>{group.label}</strong>
                                            <span className='variant-logic-badge xor'>XOR [1..1]</span>
                                        </div>
                                        <div className='variant-option-list'>
                                            {group.childFeatureIds.map(childId => {
                                                const child = uvrModel.features[childId]
                                                if (!child) {
                                                    return null
                                                }
                                                const checked = selectedFeatureIds.includes(child.id)
                                                return (
                                                    <label key={child.id} className={`variant-option-item ${checked ? 'checked' : ''}`}>
                                                        <input
                                                            type='radio'
                                                            name={`xor-${group.id}`}
                                                            checked={checked}
                                                            onChange={() => selectXorOption(group, child.id)}
                                                        />
                                                        <span className='variant-option-label'>{child.label}</span>
                                                        {child.partModuleRefs.length > 0 && (
                                                            <span className='variant-option-parts'>
                                                                {child.partModuleRefs.map(r => `${r.count > 1 ? `${r.count}× ` : ''}${r.moduleId}`).join(', ')}
                                                            </span>
                                                        )}
                                                    </label>
                                                )
                                            })}
                                        </div>
                                    </div>
                                ))}

                                {orGroups.map(group => (
                                    <div key={group.id} className='variant-group-card'>
                                        <div className='variant-group-head'>
                                            <strong>{group.label}</strong>
                                            <span className='variant-logic-badge or'>OR [1..n]</span>
                                        </div>
                                        <div className='variant-option-list'>
                                            {group.childFeatureIds.map(childId => {
                                                const child = uvrModel.features[childId]
                                                if (!child) {
                                                    return null
                                                }
                                                const checked = selectedFeatureIds.includes(child.id)
                                                return (
                                                    <label key={child.id} className={`variant-option-item ${checked ? 'checked' : ''}`}>
                                                        <input
                                                            type='checkbox'
                                                            checked={checked}
                                                            onChange={() => toggleMultiFeature(child.id)}
                                                        />
                                                        <span className='variant-option-label'>{child.label}</span>
                                                    </label>
                                                )
                                            })}
                                        </div>
                                    </div>
                                ))}

                                {standaloneFeatures.length > 0 && (
                                    <div className='variant-group-card'>
                                        <div className='variant-group-head'>
                                            <strong>Core &amp; Optional Features</strong>
                                        </div>
                                        <div className='variant-option-list'>
                                            {standaloneFeatures.map(feat => {
                                                const isMandatory = feat.presence === 'mandatory'
                                                const checked = isMandatory || selectedFeatureIds.includes(feat.id)
                                                return (
                                                    <label key={feat.id} className={`variant-option-item ${checked ? 'checked' : ''} ${isMandatory ? 'locked' : ''}`}>
                                                        <input
                                                            type='checkbox'
                                                            checked={checked}
                                                            disabled={isMandatory}
                                                            onChange={() => toggleMultiFeature(feat.id)}
                                                        />
                                                        <span className='variant-option-label'>{feat.label}</span>
                                                        <span className='variant-option-parts'>
                                                            {isMandatory ? 'Mandatory (mc)' : 'Optional (oc)'}
                                                        </span>
                                                    </label>
                                                )
                                            })}
                                        </div>
                                    </div>
                                )}
                            </div>
                        </section>

                        {/* Tier 3: Derived Bill of Materials */}
                        {validation && (
                            <section className='variant-section'>
                                <button
                                    type='button'
                                    className='variant-bom-toggle'
                                    onClick={() => setShowBom(prev => !prev)}
                                >
                                    {showBom ? <ChevronDownIcon/> : <ChevronRightIcon/>}
                                    <span>Tier 3 · Derived Baukasten BOM ({validation.bom.length} modules, {totalLeafParts} bricks)</span>
                                </button>

                                {showBom && (
                                    <div className='variant-bom-list'>
                                        {validation.bom.map(item => (
                                            <div key={item.moduleId} className='variant-bom-row'>
                                                <span className='variant-bom-qty'>{item.instances}×</span>
                                                <div className='variant-bom-info'>
                                                    <strong>{item.label}</strong>
                                                    <code>{item.moduleId}</code>
                                                </div>
                                                <span className='variant-bom-bricks'>
                                                    {item.totalLeafParts} brick{item.totalLeafParts === 1 ? '' : 's'}
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </section>
                        )}
                    </div>
                </div>

                <div className='preview'>
                    <ModelView3D
                        ref={viewRef}
                        model={previewGroupRef.current}
                        highlighted={highlightedPaths}
                        marked={markedPaths}
                    />
                    <div className='variant-preview-hud'>
                        <span className='variant-hud-badge'>
                            {displayMode === '100'
                                ? `100%${activePreset ? ` · ${activePreset.name}` : ' · Custom'}`
                                : displayMode === '150-ghost'
                                    ? '150% Ghost Context'
                                    : '150% Master'}
                        </span>
                        <button
                            type='button'
                            className='button fill white editor-icon-btn'
                            title='Reset 3D camera'
                            aria-label='Reset 3D camera'
                            onClick={() => viewRef.current?.resetCamera()}
                        >
                            <ResetCameraIcon/>
                        </button>
                    </div>
                </div>

                <EditorSaveModal
                    isOpen={saveOpen}
                    description={description}
                    bump={bump}
                    nextSemVer={nextSemVer}
                    baseVersionLabel={`v${version.major}.${version.minor}.${version.patch}`}
                    pendingOperationsCount={selectedFeatureIds.length}
                    isSaving={isSaving}
                    errorMessage={saveError}
                    onDescriptionChange={setDescription}
                    onBumpChange={setBump}
                    onConfirmSave={handleConfirmSave}
                    onCancel={() => setSaveOpen(false)}
                />
            </main>
            <ProductFooter items={footerItems}/>
        </>
    )
}
