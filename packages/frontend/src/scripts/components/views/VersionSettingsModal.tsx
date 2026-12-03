import * as React from 'react'

import { Group } from 'three'

import { CacheAPI, VersionClient } from 'productboard-client'
import { VersionRead } from 'productboard-common'
import { parseFreeCADModel } from 'productboard-freecad'

import { formatVersionTag, hsl } from './ProductVersionContent'
import { render } from '../../functions/render'
import { formatDateHourMinute } from '../../functions/time'
import { parseBRep } from '../../loaders/brep'
import { parseColladaModel } from '../../loaders/collada'
import { parseFBXModel } from '../../loaders/fbx'
import { parseGLTFModel } from '../../loaders/gltf'
import { parseLDrawModel } from '../../loaders/ldraw'
import { parsePLYModel } from '../../loaders/ply'
import { parseSTEPModel } from '../../loaders/step'
import { parseSTLModel } from '../../loaders/stl'
import { CloseIcon, ConflictIcon, DeleteIcon, SaveIcon } from '../icons/EditorIcons'
import { ProductUserName } from '../values/ProductUserName'
import { ProductUserPicture } from '../values/ProductUserPicture'
import { clearModel } from '../widgets/FileView3D'

export interface VersionSettingsModalProps {
    isOpen: boolean
    productId: string
    version?: VersionRead
    versions: VersionRead[]
    activeHue?: number
    canAuthor: boolean
    onClose: () => void
    onUpdated: (nextVersion?: VersionRead) => void
    onDeleted: (deletedVersionId: string) => void
}

function getPlainModelTypeLabel(modelType: string | null | undefined): string {
    const normalized = (modelType || '').toLowerCase()
    if (normalized === 'ldraw-model' || normalized === 'ldr' || normalized === 'mpd') {
        return 'Brick Model'
    }
    if (normalized === 'stp' || normalized === 'step') {
        return 'STEP Model'
    }
    if (normalized === 'stl') {
        return 'STL Model'
    }
    if (normalized === 'glb' || normalized === 'gltf') {
        return 'GLB Model'
    }
    if (normalized === 'fcstd') {
        return 'FreeCAD Model'
    }
    if (normalized === 'fbx' || normalized === 'dae' || normalized === 'ply') {
        return `${normalized.toUpperCase()} Model`
    }
    return '3D Model'
}

async function renderReplacementPreviewBlob(file: File): Promise<Blob | null> {
    try {
        const lower = file.name.toLowerCase()
        let group: Group | undefined
        if (lower.endsWith('.fcstd')) {
            group = await parseFreeCADModel(file.stream(), parseBRep)
        } else if (lower.endsWith('.fbx')) {
            group = await parseFBXModel(await file.arrayBuffer())
        } else if (lower.endsWith('.stl')) {
            group = await parseSTLModel(await file.arrayBuffer())
        } else if (lower.endsWith('.glb') || lower.endsWith('.gltf')) {
            const gltf = await parseGLTFModel(await file.arrayBuffer())
            group = gltf.scene
        } else if (lower.endsWith('.dae')) {
            group = await parseColladaModel(await file.text())
        } else if (lower.endsWith('.ply')) {
            group = await parsePLYModel(await file.text())
        } else if (lower.endsWith('.ldr') || lower.endsWith('.mpd')) {
            group = await parseLDrawModel(`preview-${Date.now()}`, await file.text(), undefined, false)
        } else if (lower.endsWith('.stp') || lower.endsWith('.step')) {
            group = await parseSTEPModel(await file.text())
        }
        if (!group) {
            return null
        }
        const rendered = await render(group.clone(true), 1000, 1000)
        return rendered.blob || null
    } catch {
        return null
    }
}

export const VersionSettingsModal: React.FC<VersionSettingsModalProps> = ({
    isOpen,
    productId,
    version,
    versions,
    activeHue = 240,
    canAuthor,
    onClose,
    onUpdated,
    onDeleted
}) => {
    const descriptionRef = React.useRef<HTMLTextAreaElement>(null)

    const [description, setDescription] = React.useState('')
    const [major, setMajor] = React.useState(0)
    const [minor, setMinor] = React.useState(0)
    const [patch, setPatch] = React.useState(0)
    const [replacementFile, setReplacementFile] = React.useState<File | undefined>(undefined)
    const [isSaving, setIsSaving] = React.useState(false)
    const [isDeleting, setIsDeleting] = React.useState(false)
    const [confirmingDelete, setConfirmingDelete] = React.useState(false)
    const [errorMessage, setErrorMessage] = React.useState<string>()

    const busy = isSaving || isDeleting

    React.useEffect(() => {
        if (!isOpen || !version) {
            return
        }
        setDescription(version.description || '')
        setMajor(version.major)
        setMinor(version.minor)
        setPatch(version.patch)
        setReplacementFile(undefined)
        setConfirmingDelete(false)
        setErrorMessage(undefined)
        setIsSaving(false)
        setIsDeleting(false)
    }, [isOpen, version])

    React.useEffect(() => {
        if (isOpen && canAuthor) {
            descriptionRef.current?.focus()
        }
    }, [isOpen, canAuthor])

    React.useEffect(() => {
        if (!isOpen) {
            return undefined
        }
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape' && !busy) {
                onClose()
            }
        }
        window.addEventListener('keydown', handleKeyDown)
        return () => window.removeEventListener('keydown', handleKeyDown)
    }, [isOpen, busy, onClose])

    const dependentVersions = React.useMemo(() => {
        if (!version) {
            return []
        }
        return versions.filter(
            v => !v.deleted && v.versionId !== version.versionId && (v.baseVersionIds || []).includes(version.versionId)
        )
    }, [versions, version])

    if (!isOpen || !version) {
        return null
    }

    async function handleSave(event: React.FormEvent) {
        event.preventDefault()
        if (!version || !canAuthor || busy) {
            return
        }
        setIsSaving(true)
        setErrorMessage(undefined)
        try {
            const payload = {
                baseVersionIds: version.baseVersionIds || [],
                major: Number.isFinite(major) ? Math.max(0, Math.floor(major)) : version.major,
                minor: Number.isFinite(minor) ? Math.max(0, Math.floor(minor)) : version.minor,
                patch: Number.isFinite(patch) ? Math.max(0, Math.floor(patch)) : version.patch,
                description: description.trim()
            }

            let updated: VersionRead
            if (replacementFile) {
                const previousFileId = `${version.versionId}.${version.modelType}`
                const previewBlob = await renderReplacementPreviewBlob(replacementFile)
                updated = await VersionClient.updateVersion(
                    productId,
                    version.versionId,
                    payload,
                    { model: replacementFile, delta: null, image: previewBlob }
                )
                CacheAPI.clearFile(previousFileId)
                clearModel(previousFileId)
            } else {
                updated = await VersionClient.updateVersion(productId, version.versionId, payload)
            }

            onUpdated(updated)
            onClose()
        } catch (err) {
            setErrorMessage(err instanceof Error ? err.message : 'Could not save model settings.')
            setIsSaving(false)
        }
    }

    async function handleConfirmDelete() {
        if (!version || !canAuthor || busy) {
            return
        }
        setIsDeleting(true)
        setErrorMessage(undefined)
        try {
            await VersionClient.deleteVersion(productId, version.versionId)
            onDeleted(version.versionId)
            onClose()
        } catch (err) {
            setErrorMessage(err instanceof Error ? err.message : 'Could not delete model.')
            setIsDeleting(false)
        }
    }

    return (
        <div
            className='save editor-save-backdrop version-settings-backdrop'
            role='dialog'
            aria-modal='true'
            aria-labelledby='version-settings-modal-title'
            onClick={() => {
                if (!busy) {
                    onClose()
                }
            }}
        >
            <form
                className='form editor-save-form version-settings-modal'
                onClick={event => event.stopPropagation()}
                onSubmit={handleSave}
            >
                <div className='editor-save-header'>
                    <div className='version-settings-title-wrap'>
                        <span
                            className='badge version-stage-badge'
                            style={{ backgroundColor: hsl(activeHue) }}
                        >
                            {formatVersionTag(version)}
                        </span>
                        <h2 id='version-settings-modal-title'>Model Settings</h2>
                    </div>
                    <button
                        type='button'
                        className='version-settings-close'
                        aria-label='Close model settings'
                        title='Close model settings'
                        disabled={busy}
                        onClick={onClose}
                    >
                        <CloseIcon/>
                    </button>
                </div>

                <div className='version-settings-meta'>
                    <span>{formatDateHourMinute(new Date(version.created))}</span>
                    <span className='version-settings-author'>
                        <ProductUserPicture userId={version.userId} productId={productId} class='icon small round middle'/>
                        <ProductUserName userId={version.userId} productId={productId}/>
                    </span>
                    <span className='version-settings-type'>{getPlainModelTypeLabel(version.modelType)}</span>
                </div>

                <div className='text'>
                    <label htmlFor='version-settings-description'>Description</label>
                    <textarea
                        id='version-settings-description'
                        ref={descriptionRef}
                        rows={3}
                        className='version-settings-textarea'
                        placeholder='Describe this model...'
                        disabled={!canAuthor || busy}
                        value={description}
                        onChange={event => setDescription(event.currentTarget.value)}
                    />
                </div>

                <details className='editor-save-advanced'>
                    <summary>Advanced</summary>
                    <div className='version-settings-advanced-body'>
                        <div className='version-settings-numbers'>
                            <label>
                                <span>Major</span>
                                <input
                                    type='number'
                                    min={0}
                                    value={major}
                                    disabled={!canAuthor || busy}
                                    onChange={event => setMajor(Number(event.currentTarget.value) || 0)}
                                />
                            </label>
                            <label>
                                <span>Minor</span>
                                <input
                                    type='number'
                                    min={0}
                                    value={minor}
                                    disabled={!canAuthor || busy}
                                    onChange={event => setMinor(Number(event.currentTarget.value) || 0)}
                                />
                            </label>
                            <label>
                                <span>Patch</span>
                                <input
                                    type='number'
                                    min={0}
                                    value={patch}
                                    disabled={!canAuthor || busy}
                                    onChange={event => setPatch(Number(event.currentTarget.value) || 0)}
                                />
                            </label>
                        </div>

                        {canAuthor && (
                            <label className='version-settings-file'>
                                <span>Replace 3D file (optional)</span>
                                <input
                                    type='file'
                                    accept='.dae,.fbx,.stl,.ply,.glb,.ldr,.mpd,.FCStd,.stp,.step'
                                    disabled={busy}
                                    onChange={event => {
                                        const picked = event.currentTarget.files && event.currentTarget.files[0]
                                        setReplacementFile(picked || undefined)
                                    }}
                                />
                                {replacementFile && (
                                    <span className='version-settings-file-name'>Selected: {replacementFile.name}</span>
                                )}
                            </label>
                        )}
                    </div>
                </details>

                {errorMessage && (
                    <div className='editor-save-error' role='alert'>
                        <ConflictIcon/>
                        <span>{errorMessage}</span>
                    </div>
                )}

                {canAuthor ? (
                    <>
                        <div className='action'>
                            <button type='submit' className='button fill green editor-icon-btn' disabled={busy}>
                                <SaveIcon/>
                                <span>{isSaving ? 'Saving...' : 'Save'}</span>
                            </button>
                            <button
                                type='button'
                                className='button stroke gray editor-icon-btn'
                                disabled={busy}
                                onClick={onClose}
                            >
                                <span>Cancel</span>
                            </button>
                        </div>

                        <div className='version-settings-danger'>
                            {!confirmingDelete ? (
                                <button
                                    type='button'
                                    className='button stroke red editor-icon-btn'
                                    disabled={busy}
                                    onClick={() => setConfirmingDelete(true)}
                                >
                                    <DeleteIcon/>
                                    <span>Delete Model</span>
                                </button>
                            ) : (
                                <div className='version-settings-danger-confirm' role='alert'>
                                    <strong>Delete this model permanently?</strong>
                                    {dependentVersions.length > 0 && (
                                        <p>
                                            {dependentVersions.length} other{' '}
                                            {dependentVersions.length === 1 ? 'model connects' : 'models connect'} to this one (
                                            {dependentVersions.slice(0, 3).map(dep => formatVersionTag(dep)).join(', ')}
                                            {dependentVersions.length > 3 ? ` +${dependentVersions.length - 3} more` : ''}).
                                        </p>
                                    )}
                                    <div className='version-settings-danger-actions'>
                                        <button
                                            type='button'
                                            className='button fill red editor-icon-btn'
                                            disabled={busy}
                                            onClick={() => {
                                                void handleConfirmDelete()
                                            }}
                                        >
                                            <DeleteIcon/>
                                            <span>{isDeleting ? 'Deleting...' : 'Delete Forever'}</span>
                                        </button>
                                        <button
                                            type='button'
                                            className='button stroke gray editor-icon-btn'
                                            disabled={busy}
                                            onClick={() => setConfirmingDelete(false)}
                                        >
                                            <span>Cancel</span>
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                    </>
                ) : (
                    <div className='action'>
                        <button type='button' className='button stroke gray editor-icon-btn' onClick={onClose}>
                            <span>Close</span>
                        </button>
                    </div>
                )}
            </form>
        </div>
    )
}
