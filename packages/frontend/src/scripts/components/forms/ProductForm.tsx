import * as React from 'react'

import { ProductClient } from 'productboard-client'
import { MemberRead, ProductRead, UserRead } from 'productboard-common'

import { ConflictIcon, DeleteIcon } from '../icons/EditorIcons'

export interface UseProductFormOptions {
    productId: string
    initialPublic?: boolean
    product?: ProductRead
    members?: MemberRead[]
    contextUser?: UserRead | null
    onSaved: (savedProduct: ProductRead, isNew: boolean) => void
    onDeleted: (deletedProductId: string) => void
}

export function useProductForm({
    productId,
    initialPublic = true,
    product,
    members,
    contextUser,
    onSaved,
    onDeleted
}: UseProductFormOptions) {
    const isNew = productId === 'new'
    const [name, setName] = React.useState(product?.name || '')
    const [description, setDescription] = React.useState(product?.description || '')
    const [isPublic, setIsPublic] = React.useState<boolean>(product ? product.public : initialPublic)
    const [isSaving, setIsSaving] = React.useState(false)
    const [isDeleting, setIsDeleting] = React.useState(false)
    const [confirmingDelete, setConfirmingDelete] = React.useState(false)
    const [errorMessage, setErrorMessage] = React.useState<string>()
    const [deleteErrorMessage, setDeleteErrorMessage] = React.useState<string>()

    const clearDeleteError = React.useCallback(() => {
        setDeleteErrorMessage(undefined)
    }, [])

    React.useEffect(() => {
        if (product) {
            setName(product.name || '')
            setDescription(product.description || '')
            setIsPublic(product.public)
        } else if (isNew) {
            setName('')
            setDescription('')
            setIsPublic(initialPublic)
        }
        setConfirmingDelete(false)
        setErrorMessage(undefined)
        setDeleteErrorMessage(undefined)
    }, [product, isNew, initialPublic])

    const isManager = Boolean(
        contextUser && members && members.some(member => member.userId === contextUser.userId && member.role === 'manager')
    )
    const isOwner = Boolean(contextUser && product && contextUser.userId === product.userId)
    const canSave = Boolean(contextUser && (contextUser.admin || isNew || isManager))
    const canDelete = Boolean(contextUser && !isNew && (contextUser.admin || isOwner))

    const saveDisabledReason = !contextUser
        ? 'requires login'
        : (!canSave ? 'requires role' : undefined)
    const deleteDisabledReason = !contextUser
        ? 'requires login'
        : (!canDelete ? 'requires owner' : undefined)

    const busy = isSaving || isDeleting

    const handleSubmit = React.useCallback(async (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault()
        if (!canSave || busy) {
            return
        }
        const trimmedName = name.trim()
        const trimmedDesc = description.trim()
        if (!trimmedName || !trimmedDesc) {
            setErrorMessage('Please enter both a product name and description.')
            return
        }
        setIsSaving(true)
        setErrorMessage(undefined)
        try {
            if (isNew) {
                const created = await ProductClient.addProduct({
                    name: trimmedName,
                    description: trimmedDesc,
                    public: isPublic
                })
                onSaved(created, true)
            } else {
                const updated = await ProductClient.updateProduct(productId, {
                    name: trimmedName,
                    description: trimmedDesc,
                    public: isPublic
                })
                onSaved(updated, false)
            }
        } catch (err) {
            setErrorMessage(err instanceof Error ? err.message : 'Could not save product settings.')
            setIsSaving(false)
        }
    }, [canSave, busy, name, description, isNew, isPublic, productId, onSaved])

    const handleConfirmDelete = React.useCallback(async () => {
        if (!canDelete || busy) {
            return
        }
        setIsDeleting(true)
        setDeleteErrorMessage(undefined)
        try {
            await ProductClient.deleteProduct(productId)
            setConfirmingDelete(false)
            onDeleted(productId)
        } catch (err) {
            setDeleteErrorMessage(err instanceof Error ? err.message : 'Could not delete product.')
            setIsDeleting(false)
        }
    }, [canDelete, busy, productId, onDeleted])

    return {
        isNew,
        name,
        setName,
        description,
        setDescription,
        isPublic,
        setIsPublic,
        isSaving,
        isDeleting,
        busy,
        confirmingDelete,
        setConfirmingDelete,
        errorMessage,
        deleteErrorMessage,
        clearDeleteError,
        canSave,
        canDelete,
        saveDisabledReason,
        deleteDisabledReason,
        handleSubmit,
        handleConfirmDelete
    }
}

export interface ProductFormProps {
    isNew: boolean
    name: string
    onNameChange: (value: string) => void
    description: string
    onDescriptionChange: (value: string) => void
    isPublic: boolean
    onPublicChange: (value: boolean) => void
    canSave: boolean
    canDelete: boolean
    deleteDisabledReason?: string
    busy?: boolean
    errorMessage?: string
    nameInputRef?: React.RefObject<HTMLInputElement>
    onRequestDelete?: () => void
}

export const ProductForm: React.FC<ProductFormProps> = ({
    isNew,
    name,
    onNameChange,
    description,
    onDescriptionChange,
    isPublic,
    onPublicChange,
    canSave,
    canDelete,
    deleteDisabledReason,
    busy = false,
    errorMessage,
    nameInputRef,
    onRequestDelete
}) => {
    const disabled = !canSave || busy

    return (
        <div className='app-modal-fields'>
            <div className='app-modal-field'>
                <label htmlFor='modal-product-name'>Name</label>
                <input
                    id='modal-product-name'
                    ref={nameInputRef}
                    type='text'
                    className='app-modal-input'
                    placeholder='e.g. FPV Drone'
                    required={true}
                    disabled={disabled}
                    value={name}
                    onChange={event => onNameChange(event.currentTarget.value)}
                />
            </div>

            <div className='app-modal-field'>
                <label htmlFor='modal-product-description'>Description</label>
                <textarea
                    id='modal-product-description'
                    rows={3}
                    className='app-modal-textarea'
                    placeholder='Short summary of this product...'
                    required={true}
                    disabled={disabled}
                    value={description}
                    onChange={event => onDescriptionChange(event.currentTarget.value)}
                />
            </div>

            <label className='app-modal-checkbox-row'>
                <input
                    type='checkbox'
                    checked={isPublic}
                    disabled={disabled}
                    onChange={event => onPublicChange(event.currentTarget.checked)}
                />
                <span>Public product (visible to everyone)</span>
            </label>

            {errorMessage && (
                <div className='app-modal-error' role='alert'>
                    <ConflictIcon/>
                    <span>{errorMessage}</span>
                </div>
            )}

            {!isNew && (onRequestDelete || !canDelete) && (
                <div className='app-modal-danger'>
                    <button
                        type='button'
                        className='button stroke red editor-icon-btn'
                        disabled={!canDelete || !onRequestDelete || busy}
                        onClick={onRequestDelete}
                    >
                        <DeleteIcon/>
                        <span>Delete Product</span>
                        {!canDelete && deleteDisabledReason && (
                            <span className='badge'>{deleteDisabledReason}</span>
                        )}
                    </button>
                </div>
            )}
        </div>
    )
}
