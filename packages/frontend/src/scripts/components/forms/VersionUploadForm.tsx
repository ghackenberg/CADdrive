import * as React from 'react'

import { CacheAPI, VersionClient } from 'productboard-client'
import { MemberRead, UserRead, VersionRead } from 'productboard-common'

import { getPlainModelTypeLabel } from '../../functions/plainLabels'
import { formatDateHourMinute } from '../../functions/time'
import { useAuthorizedFileUrl } from '../../hooks/useAuthorizedFileUrl'
import { ConflictIcon, DeleteIcon, PartIcon } from '../icons/EditorIcons'
import { ProductUserName } from '../values/ProductUserName'
import { ProductUserPicture } from '../values/ProductUserPicture'
import { UserPictureWidget } from '../widgets/UserPicture'

export type RenderVersionFilePreviewFn = (file: File) => Promise<{ blob: Blob | null; dataUrl: string | null }>

function getDefaultSemVer(versions?: VersionRead[]): { major: number; minor: number; patch: number } {
    const active = (versions || [])
        .filter(v => !v.deleted)
        .slice()
        .sort((a, b) => a.created - b.created)
    const last = active[active.length - 1]
    if (!last) {
        return { major: 0, minor: 0, patch: 0 }
    }
    return {
        major: last.major,
        minor: last.minor,
        patch: last.patch + 1
    }
}

const AuthorizedBaseThumb: React.FC<{ version: VersionRead }> = ({ version }) => {
    const fileId = version.imageType ? `${version.versionId}.${version.imageType}` : ''
    const objectUrl = useAuthorizedFileUrl(fileId)
    if (!objectUrl) {
        return (
            <span className='app-modal-base-thumb-fallback' aria-hidden='true'>
                <PartIcon size={16}/>
            </span>
        )
    }
    return <img src={objectUrl} alt='' className='app-modal-base-thumb'/>
}

export interface UseVersionUploadFormOptions {
    productId: string
    versionId: string
    version?: VersionRead
    versions?: VersionRead[]
    members?: MemberRead[]
    contextUser?: UserRead | null
    renderFilePreview?: RenderVersionFilePreviewFn
    onClearCachedModel?: (fileId: string) => void
    onSaved: (savedVersion: VersionRead, isNew: boolean) => void
    onDeleted?: (deletedVersionId: string) => void
}

export function useVersionUploadForm({
    productId,
    versionId,
    version,
    versions,
    members,
    contextUser,
    renderFilePreview,
    onClearCachedModel,
    onSaved,
    onDeleted
}: UseVersionUploadFormOptions) {
    const isNew = versionId === 'new'
    const initialSemVer = React.useMemo(() => (
        version
            ? { major: version.major, minor: version.minor, patch: version.patch }
            : getDefaultSemVer(versions)
    ), [version, versions])

    const [major, setMajorState] = React.useState(initialSemVer.major)
    const [minor, setMinorState] = React.useState(initialSemVer.minor)
    const [patch, setPatchState] = React.useState(initialSemVer.patch)
    const [baseVersionIds, setBaseVersionIds] = React.useState<string[]>(() => version?.baseVersionIds || [])
    const [description, setDescription] = React.useState(version?.description || '')
    const [file, setFileState] = React.useState<File | undefined>(undefined)
    const [previewBlob, setPreviewBlob] = React.useState<Blob | null>(null)
    const [previewDataUrl, setPreviewDataUrl] = React.useState<string | null>(null)
    const [isRenderingPreview, setIsRenderingPreview] = React.useState(false)
    const [isSaving, setIsSaving] = React.useState(false)
    const [isDeleting, setIsDeleting] = React.useState(false)
    const [confirmingDelete, setConfirmingDelete] = React.useState(false)
    const [errorMessage, setErrorMessage] = React.useState<string>()
    const [deleteErrorMessage, setDeleteErrorMessage] = React.useState<string>()

    const hasEditedSemVerRef = React.useRef(false)
    const previewRequestRef = React.useRef(0)

    const clearDeleteError = React.useCallback(() => {
        setDeleteErrorMessage(undefined)
    }, [])

    React.useEffect(() => {
        hasEditedSemVerRef.current = false
        setFileState(undefined)
        setPreviewBlob(null)
        setPreviewDataUrl(null)
        setIsRenderingPreview(false)
        setConfirmingDelete(false)
        setErrorMessage(undefined)
        setDeleteErrorMessage(undefined)
        setIsSaving(false)
        setIsDeleting(false)
        if (!version && isNew) {
            const defaults = getDefaultSemVer(versions)
            setMajorState(defaults.major)
            setMinorState(defaults.minor)
            setPatchState(defaults.patch)
            setBaseVersionIds([])
            setDescription('')
        }
    }, [productId, versionId])

    React.useEffect(() => {
        if (version) {
            setMajorState(version.major)
            setMinorState(version.minor)
            setPatchState(version.patch)
            setBaseVersionIds(version.baseVersionIds || [])
            setDescription(version.description || '')
            setErrorMessage(undefined)
            setDeleteErrorMessage(undefined)
        } else if (isNew && !hasEditedSemVerRef.current) {
            const defaults = getDefaultSemVer(versions)
            setMajorState(defaults.major)
            setMinorState(defaults.minor)
            setPatchState(defaults.patch)
        }
    }, [version, versions, isNew])

    const setMajor = React.useCallback((value: number) => {
        hasEditedSemVerRef.current = true
        setMajorState(Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0)
    }, [])

    const setMinor = React.useCallback((value: number) => {
        hasEditedSemVerRef.current = true
        setMinorState(Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0)
    }, [])

    const setPatch = React.useCallback((value: number) => {
        hasEditedSemVerRef.current = true
        setPatchState(Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0)
    }, [])

    const toggleBaseVersion = React.useCallback((baseVersionId: string) => {
        setBaseVersionIds(prev => (
            prev.includes(baseVersionId)
                ? prev.filter(id => id !== baseVersionId)
                : [...prev, baseVersionId]
        ))
    }, [])

    const handleFileChange = React.useCallback((picked: File | undefined) => {
        const requestId = ++previewRequestRef.current
        setFileState(picked)
        setPreviewBlob(null)
        setPreviewDataUrl(null)
        setErrorMessage(undefined)
        if (!picked || !renderFilePreview) {
            setIsRenderingPreview(false)
            return
        }
        setIsRenderingPreview(true)
        renderFilePreview(picked)
            .then(result => {
                if (previewRequestRef.current !== requestId) {
                    return
                }
                setPreviewBlob(result.blob)
                setPreviewDataUrl(result.dataUrl)
                setIsRenderingPreview(false)
            })
            .catch(() => {
                if (previewRequestRef.current !== requestId) {
                    return
                }
                setPreviewBlob(null)
                setPreviewDataUrl(null)
                setIsRenderingPreview(false)
            })
    }, [renderFilePreview])

    const activeVersions = React.useMemo(
        () => (versions || []).filter(v => !v.deleted).slice().sort((a, b) => a.created - b.created),
        [versions]
    )

    const candidateBaseVersions = React.useMemo(() => {
        if (version) {
            return activeVersions.filter(v => v.created < version.created).reverse()
        }
        return activeVersions.slice().reverse()
    }, [activeVersions, version])

    const dependentVersions = React.useMemo(() => {
        if (!version || isNew) {
            return []
        }
        return activeVersions.filter(
            v => v.versionId !== version.versionId && (v.baseVersionIds || []).includes(version.versionId)
        )
    }, [activeVersions, version, isNew])

    const canAuthor = Boolean(
        contextUser && members && (
            contextUser.admin ||
            members.some(member => member.userId === contextUser.userId && member.role !== 'customer')
        )
    )

    const canSubmit = canAuthor && (!isNew || (Boolean(file) && !isRenderingPreview))
    const saveDisabledReason = !contextUser
        ? 'requires login'
        : (!canAuthor ? 'requires role' : (isNew && !file ? 'requires file' : (isRenderingPreview ? 'rendering' : undefined)))
    const busy = isSaving || isDeleting

    const handleSubmit = React.useCallback(async (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault()
        if (!canSubmit || busy) {
            return
        }
        setIsSaving(true)
        setErrorMessage(undefined)
        try {
            const payload = {
                baseVersionIds,
                major: Number.isFinite(major) ? Math.max(0, Math.floor(major)) : 0,
                minor: Number.isFinite(minor) ? Math.max(0, Math.floor(minor)) : 0,
                patch: Number.isFinite(patch) ? Math.max(0, Math.floor(patch)) : 0,
                description: description.trim()
            }
            if (isNew) {
                if (!file) {
                    setIsSaving(false)
                    return
                }
                const created = await VersionClient.addVersion(
                    productId,
                    payload,
                    { model: file, delta: null as Blob, image: previewBlob }
                )
                onSaved(created, true)
            } else if (version) {
                let updated: VersionRead
                if (file) {
                    const previousFileId = `${version.versionId}.${version.modelType}`
                    updated = await VersionClient.updateVersion(
                        productId,
                        version.versionId,
                        payload,
                        { model: file, delta: null as Blob, image: previewBlob }
                    )
                    CacheAPI.clearFile(previousFileId)
                    onClearCachedModel?.(previousFileId)
                } else {
                    updated = await VersionClient.updateVersion(productId, version.versionId, payload)
                }
                onSaved(updated, false)
            }
        } catch (err) {
            setErrorMessage(err instanceof Error ? err.message : 'Could not save model.')
            setIsSaving(false)
        }
    }, [
        canSubmit,
        busy,
        baseVersionIds,
        major,
        minor,
        patch,
        description,
        isNew,
        file,
        productId,
        previewBlob,
        onSaved,
        version,
        onClearCachedModel
    ])

    const handleConfirmDelete = React.useCallback(async () => {
        if (!canAuthor || isNew || !version || busy || !onDeleted) {
            return
        }
        setIsDeleting(true)
        setDeleteErrorMessage(undefined)
        try {
            await VersionClient.deleteVersion(productId, version.versionId)
            setConfirmingDelete(false)
            onDeleted(version.versionId)
        } catch (err) {
            setDeleteErrorMessage(err instanceof Error ? err.message : 'Could not delete model.')
            setIsDeleting(false)
        }
    }, [canAuthor, isNew, version, busy, onDeleted, productId])

    return {
        isNew,
        major,
        setMajor,
        minor,
        setMinor,
        patch,
        setPatch,
        baseVersionIds,
        toggleBaseVersion,
        description,
        setDescription,
        file,
        handleFileChange,
        previewDataUrl,
        isRenderingPreview,
        candidateBaseVersions,
        dependentVersions,
        canAuthor,
        canSubmit,
        saveDisabledReason,
        isSaving,
        isDeleting,
        busy,
        confirmingDelete,
        setConfirmingDelete,
        errorMessage,
        deleteErrorMessage,
        clearDeleteError,
        handleSubmit,
        handleConfirmDelete
    }
}

export interface VersionUploadFormProps {
    isNew: boolean
    version?: VersionRead
    productId?: string
    major: number
    onMajorChange: (value: number) => void
    minor: number
    onMinorChange: (value: number) => void
    patch: number
    onPatchChange: (value: number) => void
    baseVersionIds: string[]
    onToggleBaseVersion: (versionId: string) => void
    candidateBaseVersions: VersionRead[]
    dependentVersions?: VersionRead[]
    description: string
    onDescriptionChange: (value: string) => void
    file?: File
    onFileChange: (file: File | undefined) => void
    previewDataUrl?: string | null
    isRenderingPreview?: boolean
    canAuthor: boolean
    busy?: boolean
    errorMessage?: string
    fileInputRef?: React.RefObject<HTMLInputElement>
    descriptionRef?: React.RefObject<HTMLTextAreaElement>
    onRequestDelete?: () => void
    renderBaseThumb?: (version: VersionRead) => React.ReactNode
    renderAuthorAvatar?: (userId: string) => React.ReactNode
    renderAuthorName?: (userId: string) => React.ReactNode
}

export const VersionUploadForm: React.FC<VersionUploadFormProps> = ({
    isNew,
    version,
    productId,
    major,
    onMajorChange,
    minor,
    onMinorChange,
    patch,
    onPatchChange,
    baseVersionIds,
    onToggleBaseVersion,
    candidateBaseVersions,
    dependentVersions = [],
    description,
    onDescriptionChange,
    file,
    onFileChange,
    previewDataUrl,
    isRenderingPreview = false,
    canAuthor,
    busy = false,
    errorMessage,
    fileInputRef,
    descriptionRef,
    onRequestDelete,
    renderBaseThumb,
    renderAuthorAvatar,
    renderAuthorName
}) => {
    const disabled = !canAuthor || busy

    return (
        <div className='app-modal-fields'>
            {!isNew && version && (
                <div className='app-modal-meta'>
                    <span>{formatDateHourMinute(new Date(version.created))}</span>
                    <span className='app-modal-meta-author'>
                        {renderAuthorAvatar ? (
                            renderAuthorAvatar(version.userId)
                        ) : productId ? (
                            <ProductUserPicture userId={version.userId} productId={productId} class='icon small round middle'/>
                        ) : (
                            <UserPictureWidget userId={version.userId} class='icon small round middle'/>
                        )}
                        {renderAuthorName ? (
                            renderAuthorName(version.userId)
                        ) : productId ? (
                            <ProductUserName userId={version.userId} productId={productId}/>
                        ) : (
                            <span>{version.userId}</span>
                        )}
                    </span>
                    <span className='app-modal-meta-tag'>{getPlainModelTypeLabel(version.modelType)}</span>
                </div>
            )}

            <div className='app-modal-field'>
                <label htmlFor='modal-version-file'>
                    {isNew ? '3D model file' : 'Replace 3D file (optional)'}
                </label>
                <label className={`app-modal-file-picker${disabled ? ' is-disabled' : ''}`}>
                    <input
                        id='modal-version-file'
                        ref={fileInputRef}
                        type='file'
                        className='app-modal-file-input'
                        accept='.dae,.fbx,.stl,.ply,.glb,.ldr,.mpd,.FCStd,.stp,.step'
                        required={isNew}
                        disabled={disabled}
                        onChange={event => {
                            const picked = event.currentTarget.files && event.currentTarget.files[0]
                            onFileChange(picked || undefined)
                        }}
                    />
                    <span className='app-modal-file-action'>
                        {file ? 'Change 3D file...' : (isNew ? 'Choose 3D file...' : 'Select replacement file...')}
                    </span>
                    {file && <span className='app-modal-file-name'>{file.name}</span>}
                </label>
            </div>

            {(file || previewDataUrl) && (
                <div className='app-modal-field'>
                    <span className='app-modal-label'>Preview</span>
                    <div className='version-upload-preview-box'>
                        {previewDataUrl ? (
                            <img src={previewDataUrl} alt='Uploaded model preview' className='version-upload-preview-img'/>
                        ) : isRenderingPreview ? (
                            <span className='app-modal-hint'>Rendering 3D preview...</span>
                        ) : (
                            <span className='app-modal-hint'>
                                <PartIcon size={16}/> Preview unavailable for this file format
                            </span>
                        )}
                    </div>
                </div>
            )}

            <div className='app-modal-field'>
                <label htmlFor='modal-version-description'>Description</label>
                <textarea
                    id='modal-version-description'
                    ref={descriptionRef}
                    rows={3}
                    className='app-modal-textarea'
                    placeholder='What changed in this model?'
                    disabled={disabled}
                    value={description}
                    onChange={event => onDescriptionChange(event.currentTarget.value)}
                />
            </div>

            <details className='app-modal-advanced'>
                <summary>
                    Version v{major}.{minor}.{patch}
                    {candidateBaseVersions.length > 0 ? ' & parent models' : ''}
                </summary>
                <div className='app-modal-advanced-body'>
                    <div className='app-modal-grid-3'>
                        <div className='app-modal-field'>
                            <label htmlFor='modal-version-major'>Major</label>
                            <input
                                id='modal-version-major'
                                type='number'
                                min={0}
                                className='app-modal-input'
                                value={major}
                                disabled={disabled}
                                onChange={event => onMajorChange(Number(event.currentTarget.value) || 0)}
                            />
                        </div>
                        <div className='app-modal-field'>
                            <label htmlFor='modal-version-minor'>Minor</label>
                            <input
                                id='modal-version-minor'
                                type='number'
                                min={0}
                                className='app-modal-input'
                                value={minor}
                                disabled={disabled}
                                onChange={event => onMinorChange(Number(event.currentTarget.value) || 0)}
                            />
                        </div>
                        <div className='app-modal-field'>
                            <label htmlFor='modal-version-patch'>Patch</label>
                            <input
                                id='modal-version-patch'
                                type='number'
                                min={0}
                                className='app-modal-input'
                                value={patch}
                                disabled={disabled}
                                onChange={event => onPatchChange(Number(event.currentTarget.value) || 0)}
                            />
                        </div>
                    </div>

                    {candidateBaseVersions.length > 0 && (
                        <div className='app-modal-field'>
                            <span className='app-modal-label'>Parent models</span>
                            <div className='app-modal-base-list'>
                                {candidateBaseVersions.map(candidate => (
                                    <label key={candidate.versionId} className='app-modal-checkbox-row'>
                                        <input
                                            type='checkbox'
                                            checked={baseVersionIds.includes(candidate.versionId)}
                                            disabled={disabled}
                                            onChange={() => onToggleBaseVersion(candidate.versionId)}
                                        />
                                        {renderBaseThumb ? renderBaseThumb(candidate) : <AuthorizedBaseThumb version={candidate}/>}
                                        <span className='badge'>v{candidate.major}.{candidate.minor}.{candidate.patch}</span>
                                        <span className='app-modal-base-desc'>
                                            {candidate.description || 'Model snapshot'}
                                        </span>
                                    </label>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            </details>

            {!isNew && dependentVersions.length > 0 && (
                <div className='app-modal-danger-alert' role='alert'>
                    <p>
                        <strong>
                            {dependentVersions.length} dependent {dependentVersions.length === 1 ? 'model builds' : 'models build'} on this one:
                        </strong>{' '}
                        {dependentVersions
                            .slice(0, 3)
                            .map(dep => `v${dep.major}.${dep.minor}.${dep.patch}`)
                            .join(', ')}
                        {dependentVersions.length > 3 ? ` +${dependentVersions.length - 3} more` : ''}.
                    </p>
                </div>
            )}

            {errorMessage && (
                <div className='app-modal-error' role='alert'>
                    <ConflictIcon/>
                    <span>{errorMessage}</span>
                </div>
            )}

            {!isNew && canAuthor && onRequestDelete && (
                <div className='app-modal-danger'>
                    <button
                        type='button'
                        className='button stroke red editor-icon-btn'
                        disabled={busy}
                        onClick={onRequestDelete}
                    >
                        <DeleteIcon/>
                        <span>Delete Model</span>
                    </button>
                </div>
            )}
        </div>
    )
}
