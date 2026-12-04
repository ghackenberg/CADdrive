import * as React from 'react'

import { CacheAPI, VersionClient } from 'productboard-client'
import { VersionRead } from 'productboard-common'

import { formatVersionTag, hsl } from './ProductVersionContent'
import { formatDateHourMinute } from '../../functions/time'
import { renderVersionFilePreview } from '../../functions/versionPreview'
import { ConflictIcon, DeleteIcon, SaveIcon } from '../icons/EditorIcons'
import { ConfirmDialog } from '../modal/ConfirmDialog'
import { Modal } from '../modal/Modal'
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

    async function handleSave(event: React.FormEvent<HTMLFormElement>) {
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
                const preview = await renderVersionFilePreview(replacementFile)
                updated = await VersionClient.updateVersion(
                    productId,
                    version.versionId,
                    payload,
                    { model: replacementFile, delta: null, image: preview.blob }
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
            setConfirmingDelete(false)
            onDeleted(version.versionId)
            onClose()
        } catch (err) {
            setErrorMessage(err instanceof Error ? err.message : 'Could not delete model.')
            setIsDeleting(false)
        }
    }

    const versionBadge = (
        <span className='badge version-stage-badge' style={{ backgroundColor: hsl(activeHue) }}>
            {formatVersionTag(version)}
        </span>
    )

    const footerContent = canAuthor ? (
        <>
            <button
                type='button'
                className='button stroke gray editor-icon-btn'
                disabled={busy}
                onClick={onClose}
            >
                <span>Cancel</span>
            </button>
            <button type='submit' className='button fill green editor-icon-btn' disabled={busy}>
                <SaveIcon/>
                <span>{isSaving ? 'Saving...' : 'Save'}</span>
            </button>
        </>
    ) : (
        <button type='button' className='button stroke gray editor-icon-btn' onClick={onClose}>
            <span>Close</span>
        </button>
    )

    return (
        <>
            <Modal
                open={isOpen}
                onClose={onClose}
                as='form'
                onSubmit={handleSave}
                variant='dialog'
                size='md'
                busy={busy}
                className='version-settings-modal'
                title='Model Settings'
                titleAdornment={versionBadge}
                closeLabel='Close model settings'
                initialFocusRef={canAuthor ? descriptionRef : undefined}
                footer={footerContent}
            >
                <div className='app-modal-fields'>
                    <div className='version-settings-meta'>
                        <span>{formatDateHourMinute(new Date(version.created))}</span>
                        <span className='version-settings-author'>
                            <ProductUserPicture userId={version.userId} productId={productId} class='icon small round middle'/>
                            <ProductUserName userId={version.userId} productId={productId}/>
                        </span>
                        <span className='version-settings-type'>{getPlainModelTypeLabel(version.modelType)}</span>
                    </div>

                    <div className='app-modal-field'>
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

                    {canAuthor && (
                        <div className='version-settings-danger'>
                            <button
                                type='button'
                                className='button stroke red editor-icon-btn'
                                disabled={busy}
                                onClick={() => setConfirmingDelete(true)}
                            >
                                <DeleteIcon/>
                                <span>Delete Model</span>
                            </button>
                        </div>
                    )}
                </div>
            </Modal>

            <ConfirmDialog
                open={confirmingDelete}
                onClose={() => {
                    if (!isDeleting) {
                        setConfirmingDelete(false)
                    }
                }}
                onConfirm={handleConfirmDelete}
                title='Delete model permanently?'
                subtitle={formatVersionTag(version)}
                tone='danger'
                busy={isDeleting}
                confirmLabel={isDeleting ? 'Deleting...' : 'Delete Forever'}
                cancelLabel='Cancel'
                errorMessage={errorMessage}
                message={
                    dependentVersions.length > 0 ? (
                        <span>
                            {dependentVersions.length} other{' '}
                            {dependentVersions.length === 1 ? 'model connects' : 'models connect'} to this one (
                            {dependentVersions.slice(0, 3).map(dep => formatVersionTag(dep)).join(', ')}
                            {dependentVersions.length > 3 ? ` +${dependentVersions.length - 3} more` : ''}).
                            Deleting this model cannot be undone.
                        </span>
                    ) : (
                        <span>This model will be permanently deleted. This action cannot be undone.</span>
                    )
                }
            />
        </>
    )
}
