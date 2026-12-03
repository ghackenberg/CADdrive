import * as React from 'react'
import { NavLink } from 'react-router-dom'

import { VersionRead } from 'productboard-common'

import { humanizeUvrIdentifier, humanizeUvrPresence } from '../../functions/plainLabels'
import { isLDrawVersionType } from '../../hooks/useProductUvrSummaries'
import { useVariantStudio } from '../../hooks/useVariantStudio'
import { EditorSaveModal } from '../editor/EditorSaveModal'
import {
    CheckIcon,
    CloseIcon,
    ConflictIcon,
    PlayIcon,
    ResetCameraIcon,
    SaveIcon,
    VariantsIcon
} from '../icons/EditorIcons'
import { ModelView3D } from '../widgets/ModelView3D'

import LoadIcon from '/src/images/load.png'

export interface VariantOverlayPanelProps {
    productId: string
    version: VersionRead
    onClose: () => void
    onSaved?: (savedVersion: VersionRead) => void | Promise<void>
}

export const VariantOverlayPanel: React.FC<VariantOverlayPanelProps> = ({
    productId,
    version,
    onClose,
    onSaved
}) => {
    const studio = useVariantStudio({
        productId,
        version,
        enableCompare: false,
        onSaved: async (savedVersion, mode) => {
            if (mode === 'derive-100') {
                await onSaved?.(savedVersion)
                onClose()
            }
        }
    })

    const {
        viewRef,
        previewGroupRef,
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
        activePreset,
        presetValidityMap,
        conflictFeatureIdSet,
        highlightedPaths,
        markedPaths,
        humanizedViolations,
        xorGroups,
        orGroups,
        standaloneFeatures,
        saveOpen,
        setSaveOpen,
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

    const activeMode = displayMode === '150-ghost' ? '150-ghost' : '100'
    const isVariantKit = Boolean(!isLoading && !loadError && uvrModel && uvrModel.isUvrModel)

    return (
        <>
            <div className='variant-overlay-stage'>
                <ModelView3D
                    ref={viewRef}
                    model={previewGroupRef.current}
                    update={sceneVersion}
                    highlighted={highlightedPaths}
                    marked={markedPaths}
                    preserveOriginalOnMarked={activeMode === '150-ghost'}
                />

                <div className='variant-overlay-hud'>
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

                <aside className='variant-overlay-drawer' aria-label='Mix Variants'>
                    <header className='variant-overlay-head'>
                        <div className='variant-overlay-title'>
                            <VariantsIcon/>
                            <h2>Mix Variants</h2>
                        </div>
                        <button
                            type='button'
                            className='variant-overlay-close'
                            title='Close Mix Variants'
                            aria-label='Close Mix Variants'
                            onClick={onClose}
                        >
                            <CloseIcon/>
                        </button>
                    </header>

                    {isLoading ? (
                        <div className='variant-overlay-loading'>
                            <img src={LoadIcon} className='icon small animation spin' alt='Loading variants'/>
                            <span>Loading variants...</span>
                        </div>
                    ) : !isVariantKit || !uvrModel ? (
                        <div className='variant-overlay-starter'>
                            <p>
                                {loadError || 'Turn this brick model into mix & match variants, or try our sample drone kit.'}
                            </p>
                            <div className='variant-overlay-starter-actions'>
                                <button
                                    type='button'
                                    className='button fill green editor-icon-btn'
                                    onClick={handleLoadFpvDemo}
                                >
                                    <PlayIcon/>
                                    <span>Try Sample Drone</span>
                                </button>
                                {isLDrawVersionType(version.modelType) && sourceDoc && (
                                    <button
                                        type='button'
                                        className='button fill blue editor-icon-btn'
                                        onClick={handleWrapCurrentModel}
                                    >
                                        <VariantsIcon/>
                                        <span>Use as Variant Kit</span>
                                    </button>
                                )}
                                {isLDrawVersionType(version.modelType) && (
                                    <NavLink
                                        className='button stroke blue editor-icon-btn'
                                        to={`/products/${productId}/versions/${version.versionId}/editor`}
                                    >
                                        <span>Edit in 3D</span>
                                    </NavLink>
                                )}
                            </div>
                        </div>
                    ) : (
                        <>
                            <div className='variant-overlay-body'>
                                <div className='variant-overlay-switch' role='group' aria-label='Variant preview style'>
                                    <button
                                        type='button'
                                        aria-pressed={activeMode === '100'}
                                        className={`variant-overlay-mode-btn ${activeMode === '100' ? 'active' : ''}`.trim()}
                                        onClick={() => setDisplayMode('100')}
                                    >
                                        My Mix
                                    </button>
                                    <button
                                        type='button'
                                        aria-pressed={activeMode === '150-ghost'}
                                        className={`variant-overlay-mode-btn ${activeMode === '150-ghost' ? 'active' : ''}`.trim()}
                                        onClick={() => setDisplayMode('150-ghost')}
                                    >
                                        Ghost Preview
                                    </button>
                                </div>

                                {starterNote && (
                                    <div className='variant-overlay-note'>
                                        <span>{starterNote}</span>
                                    </div>
                                )}

                                {saveSuccessMessage && (
                                    <div className='variant-overlay-note success' role='status'>
                                        <CheckIcon/>
                                        <span>{saveSuccessMessage}</span>
                                    </div>
                                )}

                                {uvrModel.configurations.length > 0 && (
                                    <section className='variant-overlay-section' aria-label='Ready-made designs'>
                                        <span className='variant-overlay-label'>Ready-Made</span>
                                        <div className='variant-overlay-presets'>
                                            {uvrModel.configurations.map(cfg => {
                                                const isSelected = activePreset?.id === cfg.id
                                                const cfgValid = presetValidityMap.get(cfg.id) !== false
                                                return (
                                                    <button
                                                        key={cfg.id}
                                                        type='button'
                                                        aria-pressed={isSelected}
                                                        className={`variant-preset-pill ${isSelected ? 'selected' : ''} ${cfgValid ? 'valid' : 'invalid'}`.trim()}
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
                                        </div>
                                    </section>
                                )}

                                {validation && (
                                    <section
                                        className={`variant-validation-banner ${validation.valid ? 'valid' : 'invalid'}`}
                                        role='status'
                                    >
                                        <div className='variant-validation-head'>
                                            <div className='variant-validation-summary'>
                                                {validation.valid ? <CheckIcon/> : <ConflictIcon/>}
                                                <strong>
                                                    {validation.valid
                                                        ? 'All parts fit cleanly'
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

                                <div className='variant-overlay-groups'>
                                    {xorGroups.map(group => {
                                        const presenceInfo = humanizeUvrPresence(group.presence, group.groupLogic)
                                        return (
                                            <div key={group.id} className='variant-group-card'>
                                                <div className='variant-group-head'>
                                                    <strong>{humanizeUvrIdentifier(group.label)}</strong>
                                                    <span className={`variant-logic-badge ${presenceInfo.tone}`} title={presenceInfo.helper}>
                                                        Pick 1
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
                                                                className={`variant-option-item ${checked ? 'checked' : ''} ${hasConflict ? 'conflict' : ''}`.trim()}
                                                            >
                                                                <input
                                                                    type='radio'
                                                                    name={`overlay-xor-${group.id}`}
                                                                    checked={checked}
                                                                    onChange={() => selectXorOption(group, child.id)}
                                                                />
                                                                <span className='variant-option-label'>{humanizeUvrIdentifier(child.label)}</span>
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
                                                        Pick any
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
                                                                className={`variant-option-item ${checked ? 'checked' : ''} ${hasConflict ? 'conflict' : ''}`.trim()}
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
                                                <strong>Extras</strong>
                                            </div>
                                            <div className='variant-option-list'>
                                                {standaloneFeatures.map(feat => {
                                                    const isMandatory = feat.presence === 'mandatory'
                                                    const checked = isMandatory || selectedFeatureIds.includes(feat.id)
                                                    const hasConflict = conflictFeatureIdSet.has(feat.id)
                                                    return (
                                                        <label
                                                            key={feat.id}
                                                            className={`variant-option-item ${checked ? 'checked' : ''} ${isMandatory ? 'locked' : ''} ${hasConflict ? 'conflict' : ''}`.trim()}
                                                        >
                                                            <input
                                                                type='checkbox'
                                                                checked={checked}
                                                                disabled={isMandatory}
                                                                onChange={() => toggleMultiFeature(feat.id)}
                                                            />
                                                            <span className='variant-option-label'>{humanizeUvrIdentifier(feat.label)}</span>
                                                        </label>
                                                    )
                                                })}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>

                            <footer className='variant-overlay-footer'>
                                <button
                                    type='button'
                                    className='button fill green editor-icon-btn variant-overlay-save-btn'
                                    disabled={!validation?.valid}
                                    title={validation?.valid ? 'Save mix as a new model' : 'Fix part fit issues first'}
                                    onClick={() => openSaveModal('derive-100')}
                                >
                                    <SaveIcon/>
                                    <span>Save as New Model</span>
                                </button>
                            </footer>
                        </>
                    )}
                </aside>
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
        </>
    )
}
