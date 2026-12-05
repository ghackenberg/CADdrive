import * as React from 'react'

import { SimulationCommentRead } from 'productboard-common'
import { AbstractOperation } from 'productboard-ldraw'

import { humanizeOperationType } from '../../functions/plainLabels'
import { formatDateHourMinute } from '../../functions/time'
import { useSimulationComments } from '../../hooks/useModelSimulations'
import {
    CloseIcon,
    DeleteIcon,
    EditIcon,
    HistoryIcon,
    PinIcon,
    SendIcon
} from '../icons/EditorIcons'
import { ProductUserName } from '../values/ProductUserName'
import { ProductUserPicture } from '../values/ProductUserPicture'

export interface SimulationCommentsThreadProps {
    productId: string
    simulationId?: string
    isDraft?: boolean
    canComment?: boolean
    canModerateComments?: boolean
    currentUserId?: string
    selectedPartIds?: string[]
    partLabels?: Map<string, string>
    operations?: AbstractOperation[]
    effectiveOperationIndex?: number
    onSelectPartById?: (partId: string) => void
    onHoverPartId?: (partId: string | null) => void
    onJumpToOperation?: (operationId: string | null, operationIndex?: number | null) => void
}

function resolveOperationStepInfo(
    operationId: string | null | undefined,
    operations: AbstractOperation[] | undefined
): { index: number | null; label: string } | null {
    if (!operationId) {
        return null
    }
    if (operations && operations.length > 0) {
        const index = operations.findIndex(op => op.operationId === operationId)
        if (index >= 0) {
            return {
                index,
                label: `Step ${index + 1}: ${humanizeOperationType(operations[index].type)}`
            }
        }
    }
    return {
        index: null,
        label: `Step ${operationId.slice(0, 8)}`
    }
}

export const SimulationCommentsThread: React.FC<SimulationCommentsThreadProps> = ({
    productId,
    simulationId,
    isDraft = false,
    canComment = true,
    canModerateComments = false,
    currentUserId,
    selectedPartIds = [],
    partLabels,
    operations,
    effectiveOperationIndex,
    onSelectPartById,
    onHoverPartId,
    onJumpToOperation
}) => {
    const isLocalOnly = isDraft || !simulationId
    const {
        comments,
        isSubmitting,
        error,
        addComment,
        updateComment,
        deleteComment,
        clearError
    } = useSimulationComments(productId, isLocalOnly ? undefined : simulationId)

    const [draftText, setDraftText] = React.useState('')
    const [pinnedPartId, setPinnedPartId] = React.useState<string | null>(null)
    const [linkedOperationId, setLinkedOperationId] = React.useState<string | null>(null)

    const [editingCommentId, setEditingCommentId] = React.useState<string | null>(null)
    const [editText, setEditText] = React.useState('')
    const [editPartId, setEditPartId] = React.useState<string | null>(null)
    const [editOperationId, setEditOperationId] = React.useState<string | null>(null)

    const [confirmDeleteId, setConfirmDeleteId] = React.useState<string | null>(null)

    React.useEffect(() => {
        setDraftText('')
        setPinnedPartId(null)
        setLinkedOperationId(null)
        setEditingCommentId(null)
        setEditText('')
        setEditPartId(null)
        setEditOperationId(null)
        setConfirmDeleteId(null)
        clearError()
    }, [clearError, productId, simulationId])

    const activeSelectedPartId = selectedPartIds[0] || null
    const currentOperation = operations && effectiveOperationIndex !== undefined && effectiveOperationIndex >= 0
        ? operations[effectiveOperationIndex]
        : undefined
    const currentOperationId = currentOperation?.operationId || null

    const getPartDisplayLabel = (partId: string): string => partLabels?.get(partId) ?? partId

    const handleSubmitNew = async (event: React.FormEvent) => {
        event.preventDefault()
        const trimmed = draftText.trim()
        if (!trimmed || isSubmitting) {
            return
        }
        const created = await addComment({
            text: trimmed,
            referencedPartId: pinnedPartId,
            referencedOperationId: linkedOperationId
        })
        if (created) {
            setDraftText('')
            setPinnedPartId(null)
            setLinkedOperationId(null)
        }
    }

    const startEditing = (comment: SimulationCommentRead) => {
        clearError()
        setConfirmDeleteId(null)
        setEditingCommentId(comment.commentId)
        setEditText(comment.text)
        setEditPartId(comment.referencedPartId ?? null)
        setEditOperationId(comment.referencedOperationId ?? null)
    }

    const cancelEditing = () => {
        setEditingCommentId(null)
        setEditText('')
        setEditPartId(null)
        setEditOperationId(null)
        clearError()
    }

    const handleSaveEdit = async (commentId: string) => {
        const trimmed = editText.trim()
        if (!trimmed || isSubmitting) {
            return
        }
        const updated = await updateComment(commentId, {
            text: trimmed,
            referencedPartId: editPartId,
            referencedOperationId: editOperationId
        })
        if (updated) {
            setEditingCommentId(null)
            setEditText('')
            setEditPartId(null)
            setEditOperationId(null)
        }
    }

    const handleConfirmDelete = async (commentId: string) => {
        if (isSubmitting) {
            return
        }
        const ok = await deleteComment(commentId)
        if (ok) {
            setConfirmDeleteId(null)
            if (editingCommentId === commentId) {
                setEditingCommentId(null)
            }
        }
    }

    const renderPartRefChip = (partId: string, onRemove?: () => void) => (
        <span
            className='fem-comments-chip-wrap'
            onMouseEnter={() => onHoverPartId?.(partId)}
            onMouseLeave={() => onHoverPartId?.(null)}
        >
            <button
                type='button'
                className='fem-comments-ref-chip is-part'
                title={`Select brick ${getPartDisplayLabel(partId)}`}
                onClick={() => onSelectPartById?.(partId)}
                onFocus={() => onHoverPartId?.(partId)}
                onBlur={() => onHoverPartId?.(null)}
            >
                <PinIcon/>
                <span>{getPartDisplayLabel(partId)}</span>
            </button>
            {onRemove && (
                <button
                    type='button'
                    className='fem-comments-chip-remove'
                    aria-label={`Remove pinned brick ${getPartDisplayLabel(partId)}`}
                    onClick={onRemove}
                >
                    <CloseIcon/>
                </button>
            )}
        </span>
    )

    const renderStepRefChip = (operationId: string, onRemove?: () => void) => {
        const stepInfo = resolveOperationStepInfo(operationId, operations)
        if (!stepInfo) {
            return null
        }
        return (
            <span className='fem-comments-chip-wrap'>
                <button
                    type='button'
                    className='fem-comments-ref-chip is-step'
                    title={onJumpToOperation ? `Jump to ${stepInfo.label}` : stepInfo.label}
                    disabled={!onJumpToOperation}
                    onClick={() => onJumpToOperation?.(operationId, stepInfo.index)}
                >
                    <HistoryIcon/>
                    <span>{stepInfo.label}</span>
                </button>
                {onRemove && (
                    <button
                        type='button'
                        className='fem-comments-chip-remove'
                        aria-label={`Remove linked ${stepInfo.label}`}
                        onClick={onRemove}
                    >
                        <CloseIcon/>
                    </button>
                )}
            </span>
        )
    }

    return (
        <section className='fem-comments-section' aria-label='Simulation comments'>
            <div className='fem-comments-header'>
                <h5 className='fem-comments-title'>Comments</h5>
                {!isLocalOnly && comments && (
                    <span className='fem-comments-count'>{comments.length}</span>
                )}
            </div>

            {isLocalOnly ? (
                <div className='fem-comments-draft-notice' role='note'>
                    This simulation is saved as a local draft. Save a version snapshot to sync it to the cloud and discuss with your team.
                </div>
            ) : (
                <>
                    {error && (
                        <div className='fem-comments-error' role='alert'>
                            <span>{error}</span>
                        </div>
                    )}

                    {comments === undefined ? (
                        <p className='fem-comments-empty'>Loading comments…</p>
                    ) : comments.length === 0 ? (
                        <p className='fem-comments-empty'>
                            No comments yet. Pin a brick or link a build step to share feedback.
                        </p>
                    ) : (
                        <ul className='fem-comments-list'>
                            {comments.map(comment => {
                                const isAuthor = Boolean(currentUserId && comment.userId === currentUserId)
                                const canEdit = canComment && isAuthor
                                const canDelete = Boolean(canModerateComments || (canComment && isAuthor))
                                const isEditing = editingCommentId === comment.commentId
                                const isConfirmingDelete = confirmDeleteId === comment.commentId
                                const wasEdited = comment.updated > comment.created + 1000

                                return (
                                    <li key={comment.commentId} className='fem-comments-item'>
                                        <div className='fem-comments-item-head'>
                                            <div className='fem-comments-author'>
                                                <ProductUserPicture
                                                    productId={productId}
                                                    userId={comment.userId}
                                                    className='fem-comments-avatar'
                                                />
                                                <div className='fem-comments-author-meta'>
                                                    <ProductUserName
                                                        productId={productId}
                                                        userId={comment.userId}
                                                        class='fem-comments-author-name'
                                                    />
                                                    <span className='fem-comments-time'>
                                                        {formatDateHourMinute(new Date(comment.created))}
                                                        {wasEdited ? ' · edited' : ''}
                                                    </span>
                                                </div>
                                            </div>

                                            {(canEdit || canDelete) && !isEditing && (
                                                <div className='fem-comments-item-actions'>
                                                    {canEdit && (
                                                        <button
                                                            type='button'
                                                            className='fem-comments-icon-btn'
                                                            title='Edit comment'
                                                            aria-label='Edit comment'
                                                            disabled={isSubmitting}
                                                            onClick={() => startEditing(comment)}
                                                        >
                                                            <EditIcon/>
                                                        </button>
                                                    )}
                                                    {canDelete && (
                                                        <button
                                                            type='button'
                                                            className='fem-comments-icon-btn is-danger'
                                                            title='Delete comment'
                                                            aria-label='Delete comment'
                                                            disabled={isSubmitting}
                                                            onClick={() => setConfirmDeleteId(
                                                                isConfirmingDelete ? null : comment.commentId
                                                            )}
                                                        >
                                                            <DeleteIcon/>
                                                        </button>
                                                    )}
                                                </div>
                                            )}
                                        </div>

                                        {isConfirmingDelete && (
                                            <div className='fem-comments-delete-confirm' role='region' aria-label='Confirm delete comment'>
                                                <span>Delete this comment?</span>
                                                <div className='fem-comments-delete-actions'>
                                                    <button
                                                        type='button'
                                                        className='button fill red fem-comments-confirm-btn'
                                                        disabled={isSubmitting}
                                                        onClick={() => handleConfirmDelete(comment.commentId)}
                                                    >
                                                        Delete
                                                    </button>
                                                    <button
                                                        type='button'
                                                        className='button stroke gray fem-comments-cancel-btn'
                                                        disabled={isSubmitting}
                                                        onClick={() => setConfirmDeleteId(null)}
                                                    >
                                                        Cancel
                                                    </button>
                                                </div>
                                            </div>
                                        )}

                                        {isEditing ? (
                                            <div className='fem-comments-edit-box'>
                                                <textarea
                                                    className='fem-comments-textarea'
                                                    rows={3}
                                                    maxLength={20000}
                                                    value={editText}
                                                    aria-label='Edit comment text'
                                                    disabled={isSubmitting}
                                                    onChange={event => {
                                                        clearError()
                                                        setEditText(event.currentTarget.value)
                                                    }}
                                                />
                                                {(editPartId || editOperationId) && (
                                                    <div className='fem-comments-refs'>
                                                        {editPartId && renderPartRefChip(editPartId, () => setEditPartId(null))}
                                                        {editOperationId && renderStepRefChip(editOperationId, () => setEditOperationId(null))}
                                                    </div>
                                                )}
                                                <div className='fem-comments-edit-actions'>
                                                    <button
                                                        type='button'
                                                        className='button fill blue fem-comments-save-btn'
                                                        disabled={!editText.trim() || isSubmitting}
                                                        onClick={() => handleSaveEdit(comment.commentId)}
                                                    >
                                                        Save
                                                    </button>
                                                    <button
                                                        type='button'
                                                        className='button stroke gray fem-comments-cancel-btn'
                                                        disabled={isSubmitting}
                                                        onClick={cancelEditing}
                                                    >
                                                        Cancel
                                                    </button>
                                                </div>
                                            </div>
                                        ) : (
                                            <>
                                                <p className='fem-comments-body'>{comment.text}</p>
                                                {(comment.referencedPartId || comment.referencedOperationId) && (
                                                    <div className='fem-comments-refs'>
                                                        {comment.referencedPartId && renderPartRefChip(comment.referencedPartId)}
                                                        {comment.referencedOperationId && renderStepRefChip(comment.referencedOperationId)}
                                                    </div>
                                                )}
                                            </>
                                        )}
                                    </li>
                                )
                            })}
                        </ul>
                    )}

                    {canComment ? (
                        <form className='fem-comments-composer' onSubmit={handleSubmitNew}>
                            <textarea
                                className='fem-comments-textarea'
                                rows={2}
                                maxLength={20000}
                                placeholder='Write a note on this strength test…'
                                aria-label='Write a comment'
                                value={draftText}
                                disabled={isSubmitting}
                                onChange={event => {
                                    clearError()
                                    setDraftText(event.currentTarget.value)
                                }}
                                onKeyDown={event => {
                                    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                                        event.preventDefault()
                                        void handleSubmitNew(event)
                                    }
                                }}
                            />

                            {(pinnedPartId || linkedOperationId) && (
                                <div className='fem-comments-refs'>
                                    {pinnedPartId && renderPartRefChip(pinnedPartId, () => setPinnedPartId(null))}
                                    {linkedOperationId && renderStepRefChip(linkedOperationId, () => setLinkedOperationId(null))}
                                </div>
                            )}

                            <div className='fem-comments-composer-bar'>
                                <div className='fem-comments-attach-btns'>
                                    {activeSelectedPartId && pinnedPartId !== activeSelectedPartId && (
                                        <button
                                            type='button'
                                            className='fem-comments-attach-btn'
                                            disabled={isSubmitting}
                                            onClick={() => setPinnedPartId(activeSelectedPartId)}
                                        >
                                            <PinIcon/>
                                            <span>+ Pin selected brick</span>
                                        </button>
                                    )}
                                    {currentOperationId && linkedOperationId !== currentOperationId && (
                                        <button
                                            type='button'
                                            className='fem-comments-attach-btn'
                                            disabled={isSubmitting}
                                            onClick={() => setLinkedOperationId(currentOperationId)}
                                        >
                                            <HistoryIcon/>
                                            <span>+ Link current step</span>
                                        </button>
                                    )}
                                </div>

                                <button
                                    type='submit'
                                    className='button fill blue fem-comments-submit-btn'
                                    disabled={!draftText.trim() || isSubmitting}
                                >
                                    <SendIcon/>
                                    <span>{isSubmitting ? 'Posting…' : 'Post'}</span>
                                </button>
                            </div>
                        </form>
                    ) : (
                        <p className='fem-comments-readonly-note'>
                            View-only access: only team members and customers can post comments.
                        </p>
                    )}
                </>
            )}
        </section>
    )
}
