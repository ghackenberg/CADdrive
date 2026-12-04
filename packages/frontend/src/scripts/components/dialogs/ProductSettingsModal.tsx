import * as React from 'react'
import { useHistory, useLocation, useParams } from 'react-router'

import { MemberRead, ProductRead, UserRead } from 'productboard-common'

import { UserContext } from '../../contexts/User'
import { useProduct } from '../../hooks/entity'
import { useMembers } from '../../hooks/list'
import { useModalRoute } from '../../hooks/useModalRoute'
import { ProductForm, useProductForm } from '../forms/ProductForm'
import { SaveIcon } from '../icons/EditorIcons'
import { ConfirmDialog } from '../modal/ConfirmDialog'
import { Modal } from '../modal/Modal'

export interface ProductSettingsModalContentProps {
    open?: boolean
    portal?: boolean
    productId: string
    initialPublic?: boolean
    product?: ProductRead
    members?: MemberRead[]
    contextUser?: UserRead | null
    isLoading?: boolean
    onClose: () => void
    onSaved: (savedProduct: ProductRead, isNew: boolean) => void
    onDeleted: (deletedProductId: string) => void
}

export const ProductSettingsModalContent: React.FC<ProductSettingsModalContentProps> = ({
    open = true,
    portal = true,
    productId,
    initialPublic = true,
    product,
    members,
    contextUser,
    isLoading = false,
    onClose,
    onSaved,
    onDeleted
}) => {
    const nameInputRef = React.useRef<HTMLInputElement>(null)
    const form = useProductForm({
        productId,
        initialPublic,
        product,
        members,
        contextUser,
        onSaved,
        onDeleted
    })

    const footerContent = (!isLoading && form.canSave) ? (
        <>
            <button
                type='button'
                className='button stroke gray editor-icon-btn'
                disabled={form.busy}
                onClick={onClose}
            >
                <span>Cancel</span>
            </button>
            <button type='submit' className='button fill green editor-icon-btn' disabled={form.busy}>
                <SaveIcon/>
                <span>
                    {form.isNew
                        ? (form.isSaving ? 'Creating...' : 'Create Product')
                        : (form.isSaving ? 'Saving...' : 'Save')}
                </span>
            </button>
        </>
    ) : (
        <button type='button' className='button stroke gray editor-icon-btn' disabled={form.busy} onClick={onClose}>
            <span>Close</span>
        </button>
    )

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
                title={form.isNew ? 'New Product' : 'Product Settings'}
                subtitle={!form.isNew && product ? product.name : undefined}
                closeLabel='Close product settings'
                initialFocusRef={!isLoading && form.canSave ? nameInputRef : undefined}
                footer={footerContent}
            >
                {isLoading ? (
                    <p className='app-modal-hint'>Loading product settings...</p>
                ) : (
                    <>
                        {!form.canSave && form.saveDisabledReason && (
                            <p className='app-modal-hint'>
                                Read-only ({form.saveDisabledReason}).
                            </p>
                        )}
                        <ProductForm
                            isNew={form.isNew}
                            name={form.name}
                            onNameChange={form.setName}
                            description={form.description}
                            onDescriptionChange={form.setDescription}
                            isPublic={form.isPublic}
                            onPublicChange={form.setIsPublic}
                            canSave={form.canSave}
                            canDelete={form.canDelete}
                            deleteDisabledReason={form.deleteDisabledReason}
                            busy={form.busy}
                            errorMessage={form.errorMessage}
                            nameInputRef={nameInputRef}
                            onRequestDelete={() => form.setConfirmingDelete(true)}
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
                onConfirm={form.handleConfirmDelete}
                title='Delete product permanently?'
                subtitle={product?.name}
                tone='danger'
                busy={form.isDeleting}
                confirmLabel={form.isDeleting ? 'Deleting...' : 'Delete Product'}
                cancelLabel='Cancel'
                errorMessage={form.errorMessage}
                message='This will permanently delete the product and all of its models, issues, milestones, and members. This action cannot be undone.'
            />
        </>
    )
}

export const ProductSettingsModal: React.FC = () => {
    const { productId: routeProductId } = useParams<{ productId?: string }>()
    const productId = routeProductId || 'new'
    const isNew = productId === 'new'
    const { search } = useLocation()
    const history = useHistory()
    const { closeModal } = useModalRoute()
    const { contextUser } = React.useContext(UserContext)

    const initialPublic = new URLSearchParams(search).get('public') !== 'false'
    const product = useProduct(productId)
    const members = useMembers(productId)
    const isLoading = !isNew && (!product || !members)
    const isDeleted = Boolean(!isNew && product?.deleted)

    React.useEffect(() => {
        if (isDeleted) {
            history.replace('/products')
        }
    }, [isDeleted, history])

    if (isDeleted) {
        return null
    }

    return (
        <ProductSettingsModalContent
            open={true}
            portal={true}
            productId={productId}
            initialPublic={initialPublic}
            product={product}
            members={members}
            contextUser={contextUser}
            isLoading={isLoading}
            onClose={closeModal}
            onSaved={(savedProduct, created) => {
                if (created) {
                    history.replace(`/products/${savedProduct.productId}/versions`)
                } else {
                    closeModal()
                }
            }}
            onDeleted={() => {
                history.replace('/products')
            }}
        />
    )
}