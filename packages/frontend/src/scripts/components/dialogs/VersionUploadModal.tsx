import * as React from 'react'
import { useHistory, useParams } from 'react-router'

import { MemberRead, ProductRead, UserRead, VersionRead } from 'productboard-common'

import { UserContext } from '../../contexts/User'
import { VersionContext } from '../../contexts/Version'
import { useProduct, useVersion } from '../../hooks/entity'
import { useMembers, useVersions } from '../../hooks/list'
import { useModalRoute } from '../../hooks/useModalRoute'
import {
    RenderVersionFilePreviewFn,
    useVersionUploadForm,
    VersionUploadForm
} from '../forms/VersionUploadForm'
import { ConfirmDialog } from '../modal/ConfirmDialog'
import { FormModalFooter, FormModalReadOnlyNotice } from '../modal/FormModalFooter'
import { Modal } from '../modal/Modal'

export interface VersionUploadModalContentProps {
    open?: boolean
    portal?: boolean
    productId: string
    versionId: string
    version?: VersionRead
    versions?: VersionRead[]
    product?: ProductRead
    members?: MemberRead[]
    contextUser?: UserRead | null
    isLoading?: boolean
    renderFilePreview?: RenderVersionFilePreviewFn
    onClearCachedModel?: (fileId: string) => void
    renderBaseThumb?: (version: VersionRead) => React.ReactNode
    renderAuthorAvatar?: (userId: string) => React.ReactNode
    renderAuthorName?: (userId: string) => React.ReactNode
    onClose: () => void
    onSaved: (savedVersion: VersionRead, isNew: boolean) => void
    onDeleted?: (deletedVersionId: string) => void
}

export const VersionUploadModalContent: React.FC<VersionUploadModalContentProps> = ({
    open = true,
    portal = true,
    productId,
    versionId,
    version,
    versions,
    product,
    members,
    contextUser,
    isLoading = false,
    renderFilePreview,
    onClearCachedModel,
    renderBaseThumb,
    renderAuthorAvatar,
    renderAuthorName,
    onClose,
    onSaved,
    onDeleted
}) => {
    const fileInputRef = React.useRef<HTMLInputElement>(null)
    const descriptionRef = React.useRef<HTMLTextAreaElement>(null)

    const form = useVersionUploadForm({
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
    })

    const submitLabel = form.isNew
        ? (form.isSaving
            ? 'Uploading...'
            : (form.isRenderingPreview ? 'Rendering preview...' : 'Upload Model'))
        : (form.isSaving ? 'Saving...' : 'Save')

    const titleAdornment = !form.isNew && version ? (
        <span className='app-modal-pill'>
            v{version.major}.{version.minor}.{version.patch}
        </span>
    ) : undefined

    return (
        <>
            <Modal
                open={open}
                onClose={onClose}
                as='form'
                onSubmit={form.handleSubmit}
                variant='dialog'
                size='md'
                busy={form.busy}
                portal={portal}
                title={form.isNew ? 'Upload 3D Model' : 'Model Settings'}
                titleAdornment={titleAdornment}
                subtitle={product?.name}
                closeLabel='Close model dialog'
                initialFocusRef={!isLoading && form.canAuthor ? (form.isNew ? fileInputRef : descriptionRef) : undefined}
                footer={
                    <FormModalFooter
                        isLoading={isLoading}
                        canSave={form.canAuthor}
                        busy={form.busy}
                        canSubmit={form.canSubmit}
                        submitLabel={submitLabel}
                        onClose={onClose}
                    />
                }
            >
                {isLoading ? (
                    <p className='app-modal-hint'>Loading model settings...</p>
                ) : (
                    <>
                        <FormModalReadOnlyNotice reason={!form.canAuthor ? form.saveDisabledReason : undefined}/>
                        <VersionUploadForm
                            isNew={form.isNew}
                            version={version}
                            productId={productId}
                            major={form.major}
                            onMajorChange={form.setMajor}
                            minor={form.minor}
                            onMinorChange={form.setMinor}
                            patch={form.patch}
                            onPatchChange={form.setPatch}
                            baseVersionIds={form.baseVersionIds}
                            onToggleBaseVersion={form.toggleBaseVersion}
                            candidateBaseVersions={form.candidateBaseVersions}
                            dependentVersions={form.dependentVersions}
                            description={form.description}
                            onDescriptionChange={form.setDescription}
                            file={form.file}
                            onFileChange={form.handleFileChange}
                            previewDataUrl={form.previewDataUrl}
                            isRenderingPreview={form.isRenderingPreview}
                            canAuthor={form.canAuthor}
                            busy={form.busy}
                            errorMessage={form.errorMessage}
                            fileInputRef={fileInputRef}
                            descriptionRef={descriptionRef}
                            onRequestDelete={() => {
                                form.clearDeleteError()
                                form.setConfirmingDelete(true)
                            }}
                            renderBaseThumb={renderBaseThumb}
                            renderAuthorAvatar={renderAuthorAvatar}
                            renderAuthorName={renderAuthorName}
                        />
                    </>
                )}
            </Modal>

            <ConfirmDialog
                open={open && form.confirmingDelete}
                portal={portal}
                onClose={() => {
                    if (!form.isDeleting) {
                        form.setConfirmingDelete(false)
                    }
                }}
                onClearError={form.clearDeleteError}
                onConfirm={form.handleConfirmDelete}
                title='Delete model permanently?'
                subtitle={version ? `v${version.major}.${version.minor}.${version.patch}` : undefined}
                tone='danger'
                busy={form.isDeleting}
                confirmLabel={form.isDeleting ? 'Deleting...' : 'Delete Model'}
                cancelLabel='Cancel'
                errorMessage={form.deleteErrorMessage}
                message={
                    form.dependentVersions.length > 0 ? (
                        <span>
                            {form.dependentVersions.length} dependent{' '}
                            {form.dependentVersions.length === 1 ? 'model builds' : 'models build'} on this one (
                            {form.dependentVersions
                                .slice(0, 3)
                                .map(dep => `v${dep.major}.${dep.minor}.${dep.patch}`)
                                .join(', ')}
                            {form.dependentVersions.length > 3 ? ` +${form.dependentVersions.length - 3} more` : ''}).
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

export const VersionUploadModal: React.FC = () => {
    const { productId, versionId } = useParams<{ productId: string; versionId: string }>()
    const history = useHistory()
    const { closeModal } = useModalRoute()
    const { contextUser } = React.useContext(UserContext)
    const { setContextVersion } = React.useContext(VersionContext)

    const isNew = versionId === 'new'
    const product = useProduct(productId)
    const members = useMembers(productId)
    const versions = useVersions(productId)
    const version = useVersion(productId, versionId)

    const isLoading = !product || !members || !versions || (!isNew && !version)
    const isDeleted = Boolean(product?.deleted || (!isNew && version?.deleted))

    React.useEffect(() => {
        if (isDeleted) {
            history.replace('/products')
        }
    }, [isDeleted, history])

    const handleRenderFilePreview = React.useCallback<RenderVersionFilePreviewFn>(async picked => {
        const { renderVersionFilePreview } = await import('../../functions/versionPreview')
        return renderVersionFilePreview(picked)
    }, [])

    const handleClearCachedModel = React.useCallback((fileId: string) => {
        import('../widgets/FileView3D')
            .then(({ clearModel }) => clearModel(fileId))
            .catch(() => undefined)
    }, [])

    if (isDeleted) {
        return null
    }

    return (
        <VersionUploadModalContent
            open={true}
            portal={true}
            productId={productId}
            versionId={versionId}
            version={version}
            versions={versions}
            product={product}
            members={members}
            contextUser={contextUser}
            isLoading={isLoading}
            renderFilePreview={handleRenderFilePreview}
            onClearCachedModel={handleClearCachedModel}
            onClose={closeModal}
            onSaved={savedVersion => {
                setContextVersion(savedVersion)
                closeModal()
            }}
            onDeleted={deletedId => {
                const remaining = (versions || []).filter(v => !v.deleted && v.versionId !== deletedId)
                setContextVersion(remaining.length > 0 ? remaining[remaining.length - 1] : undefined)
                closeModal()
            }}
        />
    )
}
