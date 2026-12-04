import * as React from 'react'
import { useParams } from 'react-router'

import { exportUvrToUvl } from 'productboard-ldraw'

import { LoadingView } from './Loading'
import { useDisplayLocation } from '../../contexts/DisplayLocation'
import {
    getPlainPartLabel,
    humanizeGlobalConstraintExpr,
    humanizeUvrIdentifier,
    humanizeUvrPresence
} from '../../functions/plainLabels'
import { useVersion } from '../../hooks/entity'
import { useAsyncHistory } from '../../hooks/history'
import { isLDrawVersionType } from '../../hooks/useProductUvrSummaries'
import { useVariantStudio } from '../../hooks/useVariantStudio'
import { EditorSaveModal } from '../editor/EditorSaveModal'
import {
    BackIcon,
    CheckIcon,
    ChevronDownIcon,
    ChevronRightIcon,
    ConflictIcon,
    DownloadIcon,
    PlayIcon,
    ResetCameraIcon,
    SaveIcon,
    ShowIcon,
    VariantsIcon
} from '../icons/EditorIcons'
import { ProductFooter, ProductFooterItem } from '../snippets/ProductFooter'
import { ModelView3D } from '../widgets/ModelView3D'

import PartIcon from '/src/images/part.png'
import VariantIcon from '/src/images/version.png'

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

export const ProductVersionVariantView: React.FC = () => {
    const { hash, search } = useDisplayLocation()
    const { productId, versionId } = useParams<{ productId: string; versionId: string }>()
    const { goBack, push } = useAsyncHistory()

    const version = useVersion(productId, versionId)
    const requestedPreset = React.useMemo(() => new URLSearchParams(search).get('preset') || '', [search])

    const [showRules, setShowRules] = React.useState<boolean>(false)
    const [showBom, setShowBom] = React.useState<boolean>(false)
    const [showPresetForm, setShowPresetForm] = React.useState<boolean>(false)

    const studio = useVariantStudio({
        productId,
        version,
        requestedPreset,
        enableCompare: true,
        onSaved: async (_savedVersion, mode) => {
            if (mode === 'derive-100') {
                await goBack()
            }
        }
    })

    const {
        viewRef,
        previewGroupRef,
        compareGroupRef,
        sourceDoc,
        uvrModel,
        isLoading,
        loadError,
        starterNote,
        selectedFeatureIds,
        setSelectedFeatureIds,
        displayMode,
        setDisplayMode,
        highlightConflicts,
        setHighlightConflicts,
        sceneVersion,
        validation,
        derivation,
        activePreset,
        presetValidityMap,
        featureById,
        conflictFeatureIdSet,
        highlightedPaths,
        markedPaths,
        humanizedViolations,
        xorGroups,
        orGroups,
        standaloneFeatures,
        totalLeafParts,
        currentDisplayLabel,
        compareActive,
        setCompareActive,
        comparePreset,
        setComparePresetId,
        compareSplitRatio,
        setCompareSplitRatio,
        compareReadyVersion,
        compareBomDelta,
        saveOpen,
        setSaveOpen,
        presetName,
        setPresetName,
        description,
        setDescription,
        bump,
        setBump,
        nextSemVer,
        isSaving,
        saveError,
        saveSuccessMessage,
        setSaveSuccessMessage,
        selectXorOption,
        toggleMultiFeature,
        applyConstraintAutoFix,
        handleLoadFpvDemo,
        handleWrapCurrentModel,
        openSaveModal,
        handleConfirmSave
    } = studio

    const footerItems: ProductFooterItem[] = [
        { text: 'Variants view', image: VariantIcon, hash: '' },
        { text: '3D focus', image: PartIcon, hash: '#model' }
    ]

    if (!version || isLoading) {
        return <LoadingView/>
    }

    if (loadError || !uvrModel || !uvrModel.isUvrModel) {
        return (
            <main className='view product-version-variant variant-guard-view'>
                <div className='variant-guard-card'>
                    <VariantsIcon/>
                    <h2>Turn This Model Into Mix &amp; Match Variants</h2>
                    <p>
                        {loadError || 'This model is currently a single fixed model. Try our interactive FPV Drone sample kit right away, wrap this model into modular parts, or edit bricks in 3D.'}
                    </p>
                    <div className='variant-guard-actions'>
                        <button
                            type='button'
                            className='button fill green editor-icon-btn'
                            onClick={handleLoadFpvDemo}
                        >
                            <PlayIcon/>
                            <span>Try FPV Drone Kit</span>
                        </button>
                        {isLDrawVersionType(version.modelType) && sourceDoc && (
                            <button
                                type='button'
                                className='button fill blue editor-icon-btn'
                                onClick={handleWrapCurrentModel}
                            >
                                <VariantsIcon/>
                                <span>Wrap Model as Variant Kit</span>
                            </button>
                        )}
                        {isLDrawVersionType(version.modelType) && (
                            <button
                                type='button'
                                className='button stroke blue editor-icon-btn'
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
                            className='button stroke gray editor-icon-btn'
                            onClick={() => {
                                void goBack()
                            }}
                        >
                            <BackIcon/>
                            <span>Back</span>
                        </button>
                    </div>
                </div>
            </main>
        )
    }

    return (
        <>
            <main className={`view sidebar persistent-split product-version-variant ${!hash ? 'hidden' : 'visible'}`}>
                <div className='variantData'>
                    <div className='variant-toolbar'>
                        <div className='variant-toolbar-group'>
                            <button
                                type='button'
                                className='button fill gray editor-icon-btn'
                                title='Back to models'
                                aria-label='Back to models'
                                onClick={() => {
                                    void goBack()
                                }}
                            >
                                <BackIcon/>
                            </button>
                            <span className='variant-version-pill' title={`Base model v${version.major}.${version.minor}.${version.patch}`}>
                                Variant Studio
                            </span>
                        </div>

                        <div className='variant-mode-switch' role='group' aria-label='3D preview mode'>
                            <button
                                type='button'
                                className={`variant-mode-btn ${displayMode === '100' ? 'active' : ''}`}
                                onClick={() => setDisplayMode('100')}
                            >
                                My Design
                            </button>
                            <button
                                type='button'
                                className={`variant-mode-btn ${displayMode === '150-ghost' ? 'active' : ''}`}
                                onClick={() => setDisplayMode('150-ghost')}
                            >
                                Ghost Preview
                            </button>
                            <button
                                type='button'
                                className={`variant-mode-btn ${displayMode === '150-all' ? 'active' : ''}`}
                                onClick={() => setDisplayMode('150-all')}
                            >
                                All Parts
                            </button>
                        </div>

                        <div className='variant-toolbar-actions'>
                            {uvrModel.configurations.length > 0 && (
                                <button
                                    type='button'
                                    className={`button ${compareActive ? 'fill' : 'stroke'} blue editor-icon-btn`}
                                    title='Compare your design A vs. another Ready-Made Design B'
                                    onClick={() => setCompareActive(prev => !prev)}
                                >
                                    <ShowIcon/>
                                    <span className='variant-btn-label'>Compare A⇄B</span>
                                </button>
                            )}
                            <button
                                type='button'
                                className='button stroke blue editor-icon-btn'
                                disabled={!validation?.valid}
                                title={validation?.valid ? 'Download 3D brick file (.ldr)' : 'Fix part rule conflicts before downloading'}
                                onClick={() => {
                                    if (derivation && validation?.valid) {
                                        const name = activePreset ? activePreset.name : 'custom'
                                        triggerTextDownload(`${name}_design.ldr`, derivation.ldrawText, 'text/plain')
                                    }
                                }}
                            >
                                <DownloadIcon/>
                                <span className='variant-btn-label'>Brick File</span>
                            </button>
                            <button
                                type='button'
                                className='button stroke blue editor-icon-btn'
                                title='Download variant rules (.uvl)'
                                onClick={() => {
                                    triggerTextDownload(
                                        `${(uvrModel.document.rootName || 'model').replace(/\.(ldr|mpd)$/i, '')}.uvl`,
                                        exportUvrToUvl(uvrModel),
                                        'text/plain'
                                    )
                                }}
                            >
                                <DownloadIcon/>
                                <span className='variant-btn-label'>Rules</span>
                            </button>
                            <button
                                type='button'
                                className='button fill green editor-icon-btn'
                                disabled={!validation?.valid}
                                title={validation?.valid ? 'Save My Design as a new model' : 'Fix part rule conflicts first'}
                                onClick={() => openSaveModal('derive-100')}
                            >
                                <SaveIcon/>
                                <span className='variant-btn-label'>Save Design</span>
                            </button>
                        </div>
                    </div>

                    <div className='variant-scroll'>
                        {starterNote && (
                            <div className='variant-starter-note'>
                                <span>{starterNote}</span>
                            </div>
                        )}
                        {saveSuccessMessage && (
                            <div className='variant-starter-note success' role='status'>
                                <CheckIcon/>
                                <span>{saveSuccessMessage}</span>
                            </div>
                        )}

                        {compareActive && uvrModel.configurations.length > 0 && comparePreset && (
                            <section className='variant-compare-box'>
                                <div className='variant-compare-head'>
                                    <strong>A vs. B Split Compare</strong>
                                    <select
                                        aria-label='Choose Design B to compare'
                                        value={comparePreset.id}
                                        onChange={event => setComparePresetId(event.currentTarget.value)}
                                    >
                                        {uvrModel.configurations.map(cfg => (
                                            <option key={cfg.id} value={cfg.id}>
                                                B: {humanizeUvrIdentifier(cfg.name)}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                                <label className='variant-compare-slider-row'>
                                    <span>A: {currentDisplayLabel} ({Math.round(compareSplitRatio * 100)}%) ⇄ B: {humanizeUvrIdentifier(comparePreset.name)}</span>
                                    <input
                                        type='range'
                                        min={5}
                                        max={95}
                                        value={Math.round(compareSplitRatio * 100)}
                                        onChange={event => setCompareSplitRatio(Number(event.currentTarget.value) / 100)}
                                    />
                                </label>
                                {compareBomDelta && (
                                    <div className='variant-compare-delta'>
                                        {compareBomDelta.length === 0 ? (
                                            <span>Identical brick kit counts.</span>
                                        ) : (
                                            compareBomDelta.map(item => (
                                                <span key={item} className='badge'>{item}</span>
                                            ))
                                        )}
                                    </div>
                                )}
                            </section>
                        )}

                        <section className='variant-section'>
                            <div className='variant-section-title'>
                                <span>Ready-Made Designs</span>
                                {!activePreset && validation?.valid && (
                                    <button
                                        type='button'
                                        className='button stroke green variant-inline-save-btn'
                                        onClick={() => setShowPresetForm(prev => !prev)}
                                    >
                                        + Save as Ready-Made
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
                                        placeholder='Design name (e.g. Endurance)'
                                        value={presetName}
                                        required={true}
                                        onChange={event => setPresetName(event.currentTarget.value)}
                                    />
                                    <button type='submit' className='button fill green variant-inline-save-btn' disabled={!presetName.trim()}>
                                        Save Design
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
                                        const cfgValid = presetValidityMap.get(cfg.id) !== false
                                        return (
                                            <button
                                                key={cfg.id}
                                                type='button'
                                                className={`variant-preset-pill ${isSelected ? 'selected' : ''} ${cfgValid ? 'valid' : 'invalid'}`}
                                                onClick={() => {
                                                    setSaveSuccessMessage(undefined)
                                                    setSelectedFeatureIds([...cfg.requiredFeatures])
                                                }}
                                            >
                                                {cfgValid ? <CheckIcon/> : <ConflictIcon/>}
                                                <span>{humanizeUvrIdentifier(cfg.name)}</span>
                                            </button>
                                        )
                                    })}
                                    {!activePreset && (
                                        <span className='variant-custom-tag'>Custom mix</span>
                                    )}
                                </div>
                            ) : (
                                <p className='variant-muted-hint'>Pick parts below to create your first ready-made design.</p>
                            )}
                        </section>

                        {validation && (
                            <section className={`variant-validation-banner ${validation.valid ? 'valid' : 'invalid'}`} role='status'>
                                <div className='variant-validation-head'>
                                    <div className='variant-validation-summary'>
                                        {validation.valid ? <CheckIcon/> : <ConflictIcon/>}
                                        <strong>
                                            {validation.valid
                                                ? `All parts fit cleanly · ${validation.bom.length} kits · ${totalLeafParts} bricks`
                                                : `${validation.violations.length} Part Fit Issue${validation.violations.length === 1 ? '' : 's'}`}
                                        </strong>
                                    </div>
                                    {!validation.valid && (
                                        <label className='variant-conflict-toggle'>
                                            <input
                                                type='checkbox'
                                                checked={highlightConflicts}
                                                onChange={event => setHighlightConflicts(event.currentTarget.checked)}
                                            />
                                            <span>Show in 3D</span>
                                        </label>
                                    )}
                                </div>

                                {!validation.valid && (
                                    <ul className='variant-violation-list'>
                                        {humanizedViolations.map((entry, idx) => (
                                            <li key={`${entry.raw.kind}-${idx}`} className='variant-violation-item'>
                                                <div className='variant-violation-copy'>
                                                    <strong>{entry.plain.headline}</strong>
                                                    <span>{entry.plain.detail}</span>
                                                </div>
                                                {(entry.plain.selectFeatureIds?.length || entry.plain.deselectFeatureIds?.length) ? (
                                                    <button
                                                        type='button'
                                                        className='variant-autofix-btn'
                                                        onClick={() => applyConstraintAutoFix(entry.plain)}
                                                    >
                                                        ✨ {entry.plain.fixLabel || 'Auto-Fix'}
                                                    </button>
                                                ) : null}
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </section>
                        )}

                        <section className='variant-section'>
                            <div className='variant-section-title'>
                                <span>Mix &amp; Match Parts</span>
                                {uvrModel.globalConstraints.length > 0 && (
                                    <button
                                        type='button'
                                        className='variant-rules-toggle'
                                        onClick={() => setShowRules(prev => !prev)}
                                    >
                                        {showRules ? 'Hide' : 'Show'} {uvrModel.globalConstraints.length} compatibility rule{uvrModel.globalConstraints.length === 1 ? '' : 's'}
                                    </button>
                                )}
                            </div>

                            {showRules && uvrModel.globalConstraints.length > 0 && (
                                <div className='variant-rules-list'>
                                    {uvrModel.globalConstraints.map(rule => (
                                        <div key={rule.id} className='variant-rule-chip'>
                                            <span>{humanizeGlobalConstraintExpr(rule.expression, featureById)}</span>
                                        </div>
                                    ))}
                                </div>
                            )}

                            <div className='variant-group-grid'>
                                {xorGroups.map(group => {
                                    const presenceInfo = humanizeUvrPresence(group.presence, group.groupLogic)
                                    return (
                                        <div key={group.id} className='variant-group-card'>
                                            <div className='variant-group-head'>
                                                <strong>{humanizeUvrIdentifier(group.label)}</strong>
                                                <span className={`variant-logic-badge ${presenceInfo.tone}`} title={presenceInfo.helper}>
                                                    {presenceInfo.badge}
                                                </span>
                                            </div>
                                            <div className='variant-option-list'>
                                                {group.childFeatureIds.map(childId => {
                                                    const child = uvrModel.features[childId]
                                                    if (!child) {
                                                        return null
                                                    }
                                                    const checked = selectedFeatureIds.includes(child.id)
                                                    const hasConflict = conflictFeatureIdSet.has(child.id)
                                                    return (
                                                        <label
                                                            key={child.id}
                                                            className={`variant-option-item ${checked ? 'checked' : ''} ${hasConflict ? 'conflict' : ''}`}
                                                        >
                                                            <input
                                                                type='radio'
                                                                name={`xor-${group.id}`}
                                                                checked={checked}
                                                                onChange={() => selectXorOption(group, child.id)}
                                                            />
                                                            <span className='variant-option-label'>{humanizeUvrIdentifier(child.label)}</span>
                                                            {child.partModuleRefs.length > 0 && (
                                                                <span className='variant-option-parts'>
                                                                    {child.partModuleRefs.map(r => `${r.count > 1 ? `${r.count}× ` : ''}${humanizeUvrIdentifier(r.moduleId)}`).join(', ')}
                                                                </span>
                                                            )}
                                                        </label>
                                                    )
                                                })}
                                            </div>
                                        </div>
                                    )
                                })}

                                {orGroups.map(group => {
                                    const presenceInfo = humanizeUvrPresence(group.presence, group.groupLogic)
                                    return (
                                        <div key={group.id} className='variant-group-card'>
                                            <div className='variant-group-head'>
                                                <strong>{humanizeUvrIdentifier(group.label)}</strong>
                                                <span className={`variant-logic-badge ${presenceInfo.tone}`} title={presenceInfo.helper}>
                                                    {presenceInfo.badge}
                                                </span>
                                            </div>
                                            <div className='variant-option-list'>
                                                {group.childFeatureIds.map(childId => {
                                                    const child = uvrModel.features[childId]
                                                    if (!child) {
                                                        return null
                                                    }
                                                    const checked = selectedFeatureIds.includes(child.id)
                                                    const hasConflict = conflictFeatureIdSet.has(child.id)
                                                    return (
                                                        <label
                                                            key={child.id}
                                                            className={`variant-option-item ${checked ? 'checked' : ''} ${hasConflict ? 'conflict' : ''}`}
                                                        >
                                                            <input
                                                                type='checkbox'
                                                                checked={checked}
                                                                onChange={() => toggleMultiFeature(child.id)}
                                                            />
                                                            <span className='variant-option-label'>{humanizeUvrIdentifier(child.label)}</span>
                                                        </label>
                                                    )
                                                })}
                                            </div>
                                        </div>
                                    )
                                })}

                                {standaloneFeatures.length > 0 && (
                                    <div className='variant-group-card'>
                                        <div className='variant-group-head'>
                                            <strong>Core &amp; Optional Parts</strong>
                                        </div>
                                        <div className='variant-option-list'>
                                            {standaloneFeatures.map(feat => {
                                                const isMandatory = feat.presence === 'mandatory'
                                                const checked = isMandatory || selectedFeatureIds.includes(feat.id)
                                                const hasConflict = conflictFeatureIdSet.has(feat.id)
                                                const presenceInfo = humanizeUvrPresence(feat.presence)
                                                return (
                                                    <label
                                                        key={feat.id}
                                                        className={`variant-option-item ${checked ? 'checked' : ''} ${isMandatory ? 'locked' : ''} ${hasConflict ? 'conflict' : ''}`}
                                                    >
                                                        <input
                                                            type='checkbox'
                                                            checked={checked}
                                                            disabled={isMandatory}
                                                            onChange={() => toggleMultiFeature(feat.id)}
                                                        />
                                                        <span className='variant-option-label'>{humanizeUvrIdentifier(feat.label)}</span>
                                                        <span className='variant-option-parts'>
                                                            {presenceInfo.badge}
                                                        </span>
                                                    </label>
                                                )
                                            })}
                                        </div>
                                    </div>
                                )}
                            </div>
                        </section>

                        {validation && (
                            <section className='variant-section'>
                                <button
                                    type='button'
                                    className='variant-bom-toggle'
                                    onClick={() => setShowBom(prev => !prev)}
                                >
                                    {showBom ? <ChevronDownIcon/> : <ChevronRightIcon/>}
                                    <span>Parts Used ({validation.bom.length} kits, {totalLeafParts} bricks)</span>
                                </button>

                                {showBom && (
                                    <div className='variant-bom-list'>
                                        {validation.bom.map(item => (
                                            <div key={item.moduleId} className='variant-bom-row'>
                                                <span className='variant-bom-qty'>{item.instances}×</span>
                                                <div className='variant-bom-info'>
                                                    <strong>{humanizeUvrIdentifier(item.label)}</strong>
                                                    <span className='variant-bom-plain'>{getPlainPartLabel(item.moduleId)}</span>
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
                        compareModel={compareActive && compareReadyVersion >= 0 ? compareGroupRef.current : undefined}
                        splitRatio={compareActive ? compareSplitRatio : undefined}
                        update={sceneVersion + compareReadyVersion}
                        highlighted={highlightedPaths}
                        marked={markedPaths}
                        preserveOriginalOnMarked={displayMode === '150-ghost'}
                    />
                    {compareActive && comparePreset && (
                        <div className='variant-split-divider' style={{ left: `${compareSplitRatio * 100}%` }}/>
                    )}
                    <div className='variant-preview-hud'>
                        <span className='variant-hud-badge'>
                            {compareActive && comparePreset
                                ? `${currentDisplayLabel} ⇄ ${humanizeUvrIdentifier(comparePreset.name)}`
                                : displayMode === '100'
                                    ? `My Design · ${currentDisplayLabel}`
                                    : displayMode === '150-ghost'
                                        ? 'Ghost Preview'
                                        : 'All Parts'}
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

                <nav className='workbench-landscape-rail' aria-label='Variant Studio navigation'>
                    <button
                        type='button'
                        className='workbench-rail-btn'
                        title='Back to models'
                        onClick={() => {
                            void goBack()
                        }}
                    >
                        <BackIcon/>
                        <span>Back</span>
                    </button>
                    <button
                        type='button'
                        className={`workbench-rail-btn ${displayMode === '100' ? 'active' : ''}`}
                        title='Show only selected design'
                        onClick={() => setDisplayMode('100')}
                    >
                        <VariantsIcon/>
                        <span>Design</span>
                    </button>
                    <button
                        type='button'
                        className={`workbench-rail-btn ${displayMode === '150-ghost' ? 'active' : ''}`}
                        title='Show translucent ghost options'
                        onClick={() => setDisplayMode('150-ghost')}
                    >
                        <ShowIcon/>
                        <span>Ghost</span>
                    </button>
                    <button
                        type='button'
                        className={`workbench-rail-btn ${compareActive ? 'active' : ''}`}
                        title='Compare A vs. B in 3D split'
                        onClick={() => setCompareActive(prev => !prev)}
                    >
                        <ShowIcon/>
                        <span>Compare</span>
                    </button>
                    <button
                        type='button'
                        className='workbench-rail-btn'
                        disabled={!validation?.valid}
                        title='Save My Design'
                        onClick={() => openSaveModal('derive-100')}
                    >
                        <SaveIcon/>
                        <span>Save</span>
                    </button>
                </nav>
            </main>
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
            <ProductFooter items={footerItems}/>
        </>
    )
}
