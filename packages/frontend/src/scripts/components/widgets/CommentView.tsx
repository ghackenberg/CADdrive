import * as React from 'react'

import { AttachmentClient, CommentClient } from 'productboard-client'
import { CommentRead, MemberRead, MemberRole } from 'productboard-common'

import { AuthorizedAttachmentAnchor, AuthorizedAttachmentImage } from './AuthorizedAttachment'
import { WysiwygCommentEditor, WysiwygCommentEditorHandle } from './WysiwygCommentEditor'
import { CommentContext } from '../../contexts/Comment'
import { UserContext } from '../../contexts/User'
import {
    AttachmentRef,
    CADDRIVE_PART_MIME,
    CADDRIVE_REF_MIME,
    CommentBlockNode,
    CommentCitationRef,
    CommentInlineNode,
    ModelPartOption,
    Part,
    extractBodyMarkdown,
    formatCommentCitationLabel,
    formatCommentCitationTargetLabel,
    formatPartHref,
    isImageFileName,
    parseCommentDocument,
    sanitizeHref,
    serializeCommentDocument
} from '../../functions/commentContent'
import { formatDateHourMinute } from '../../functions/time'
import { useComment, useUser } from '../../hooks/entity'
import { useMembers } from '../../hooks/list'
import {
    CloseIcon,
    EditIcon,
    PaperclipIcon,
    PartIcon,
    QuoteIcon,
    ReplyIcon,
    SaveIcon
} from '../icons/EditorIcons'
import { NoticeDialog } from '../modal/NoticeDialog'
import { ProductUserName } from '../values/ProductUserName'
import { ProductUserPicture } from '../values/ProductUserPicture'

import CloseEventIcon from '/src/images/close.png'
import ReopenEventIcon from '/src/images/reopen.png'

export interface CommentViewProps {
    productId: string
    issueId: string
    commentId?: string
    comment?: CommentRead
    authorName?: string
    members?: MemberRead[]
    authorRole?: MemberRole
    issueAuthorId?: string
    activeVersionId?: string
    activeVersionLabel?: string
    availableParts?: ModelPartOption[]
    partReferenceDragMode?: boolean
    onTogglePartReferenceDragMode?: () => void
    hoveredCitation?: CommentCitationRef | null
    flashedCitation?: CommentCitationRef | null
    onReply?: (citation: CommentCitationRef) => void
    onCite?: (citation: CommentCitationRef) => void
    onCitationHover?: (citation: CommentCitationRef | null) => void
    onCitationClick?: (citation: CommentCitationRef) => void
    onOverPart?: (event: React.MouseEvent<HTMLElement>, part: Part) => void
    onOutPart?: (event: React.MouseEvent<HTMLElement>, part: Part) => void
    onClickPart?: (event: React.MouseEvent<HTMLAnchorElement>, part: Part) => void
    onHoverPartOption?: (option: ModelPartOption | null) => void
    onRegisterEditorHandle?: (commentId: string, handle: WysiwygCommentEditorHandle | null) => void
    onRegisterAttachmentAdder?: (commentId: string, adder: ((part: Part) => void) | null) => void
    onEditPartsChange?: (commentId: string, parts: Part[]) => void
    externalDropTarget?: 'editor' | 'dropzone' | null
}

function isTargetMatch(
    target: CommentCitationRef | null | undefined,
    commentId: string,
    type: CommentCitationRef['type'],
    index?: number
): boolean {
    if (!target || target.commentId !== commentId || target.type !== type) {
        return false
    }
    if (type === 'comment') {
        return true
    }
    return target.index === index
}

function makePartDragData(part: Part): string {
    return JSON.stringify({
        productId: part.productId,
        versionId: part.versionId,
        objectPath: part.objectPath,
        objectName: part.objectName,
        display: 'inline',
        ...(part.versionLabel ? { versionLabel: part.versionLabel } : {})
    })
}

function makeCitationDragData(citation: CommentCitationRef): string {
    return JSON.stringify(citation)
}

function blockExcerpt(nodes: CommentInlineNode[]): string {
    return nodes
        .map(node => {
            switch (node.type) {
                case 'text':
                    return node.text
                case 'strong':
                case 'em':
                    return blockExcerpt(node.children)
                case 'code':
                case 'link':
                    return node.text
                case 'part':
                    return node.part.objectName || 'Part'
                case 'citation':
                    return formatCommentCitationLabel(node.citation)
                case 'image':
                    return node.alt ? `[${node.alt}]` : '[Image]'
                case 'break':
                    return ' '
            }
        })
        .join('')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 140)
}

export const CommentView: React.FC<CommentViewProps> = props => {
    const {
        productId,
        issueId,
        commentId,
        activeVersionId,
        activeVersionLabel,
        availableParts = [],
        partReferenceDragMode = false,
        onTogglePartReferenceDragMode,
        hoveredCitation,
        flashedCitation,
        onReply,
        onCite,
        onCitationHover,
        onCitationClick,
        onOverPart,
        onOutPart,
        onClickPart,
        onHoverPartOption,
        onRegisterEditorHandle,
        onRegisterAttachmentAdder,
        onEditPartsChange,
        externalDropTarget = null
    } = props

    const userContext = React.useContext(UserContext)
    const contextUser = userContext?.contextUser
    const commentContext = React.useContext(CommentContext)
    const contextComment = commentContext?.contextComment
    const setContextComment = commentContext?.setContextComment

    const hookedMembers = useMembers(productId)
    const members = props.members ?? hookedMembers
    const hookedComment = useComment(productId, issueId, commentId || '')
    const comment = props.comment ?? hookedComment
    const resolvedCommentId = comment?.commentId || commentId || ''
    const userId = comment?.userId || contextUser?.userId || ''
    const hookedAuthor = useUser(userId)
    const resolvedAuthorName = props.authorName || hookedAuthor?.name || hookedAuthor?.email || (userId || 'User')
    const resolvedRole = props.authorRole ?? members?.find(member => member.userId === userId)?.role
    const isIssueAuthor = Boolean(props.issueAuthorId && userId && props.issueAuthorId === userId)

    const parsedDoc = React.useMemo(
        () => parseCommentDocument(comment?.text || ''),
        [comment?.text]
    )

    const [isEditing, setIsEditing] = React.useState(false)
    const [editSessionCount, setEditSessionCount] = React.useState(0)
    const [editReplyTo, setEditReplyTo] = React.useState<CommentCitationRef | undefined>(undefined)
    const [editBodyMarkdown, setEditBodyMarkdown] = React.useState('')
    const [editPartAttachments, setEditPartAttachments] = React.useState<Part[]>([])
    const [editFileAttachments, setEditFileAttachments] = React.useState<AttachmentRef[]>([])
    const [saving, setSaving] = React.useState(false)
    const [uploading, setUploading] = React.useState(false)
    const [dropHover, setDropHover] = React.useState(false)
    const [noticeDialog, setNoticeDialog] = React.useState<{
        title: string
        message: string
        tone: 'info' | 'error'
    } | undefined>(undefined)

    const editorHandleRef = React.useRef<WysiwygCommentEditorHandle | null>(null)

    const setEditorRef = React.useCallback((handle: WysiwygCommentEditorHandle | null) => {
        editorHandleRef.current = handle
        if (resolvedCommentId) {
            onRegisterEditorHandle?.(resolvedCommentId, handle)
        }
    }, [onRegisterEditorHandle, resolvedCommentId])

    const addEditPartAttachment = React.useCallback((part: Part) => {
        const normalized: Part = { ...part, display: 'attachment' }
        setEditPartAttachments(prev => {
            const exists = prev.some(
                item => item.versionId === normalized.versionId && item.objectPath === normalized.objectPath
            )
            return exists ? prev : [...prev, normalized]
        })
    }, [])

    const addEditFileAttachment = React.useCallback((attachment: AttachmentRef) => {
        const normalized: AttachmentRef = { ...attachment, display: 'attachment' }
        setEditFileAttachments(prev => {
            const exists = prev.some(item => item.attachmentId === normalized.attachmentId)
            return exists ? prev : [...prev, normalized]
        })
    }, [])

    React.useEffect(() => {
        if (!isEditing || !resolvedCommentId) {
            return undefined
        }
        onRegisterAttachmentAdder?.(resolvedCommentId, addEditPartAttachment)
        return () => {
            onRegisterAttachmentAdder?.(resolvedCommentId, null)
        }
    }, [addEditPartAttachment, isEditing, onRegisterAttachmentAdder, resolvedCommentId])

    React.useEffect(() => {
        if (!resolvedCommentId) {
            return
        }
        if (!isEditing) {
            onEditPartsChange?.(resolvedCommentId, [])
            return
        }
        const inlineParts = parseCommentDocument(editBodyMarkdown).parts
        onEditPartsChange?.(resolvedCommentId, [...inlineParts, ...editPartAttachments])
    }, [editBodyMarkdown, editPartAttachments, isEditing, onEditPartsChange, resolvedCommentId])

    React.useEffect(() => {
        return () => {
            if (resolvedCommentId) {
                onRegisterEditorHandle?.(resolvedCommentId, null)
                onRegisterAttachmentAdder?.(resolvedCommentId, null)
                onEditPartsChange?.(resolvedCommentId, [])
            }
        }
    }, [onEditPartsChange, onRegisterAttachmentAdder, onRegisterEditorHandle, resolvedCommentId])

    if (!comment) {
        return null
    }

    const canModify = Boolean(
        contextUser && (
            contextUser.admin ||
            (contextUser.userId === comment.userId && (!members || members.some(m => m.userId === contextUser.userId)))
        )
    )
    const isSelf = Boolean(contextUser && userId && contextUser.userId === userId)
    const isEdited = comment.updated > comment.created + 1000
    const isCommentHovered = isTargetMatch(hoveredCitation, comment.commentId, 'comment')
    const isCommentFlashed = isTargetMatch(flashedCitation, comment.commentId, 'comment')

    const hasDocumentContent = Boolean(
        parsedDoc.replyTo ||
        parsedDoc.blocks.length > 0 ||
        parsedDoc.partAttachments.length > 0 ||
        parsedDoc.fileAttachments.length > 0
    )

    const authorLabelNode = props.authorName ? (
        <span className='value product_user_name'>{props.authorName}</span>
    ) : (
        <ProductUserName productId={productId} userId={userId}/>
    )

    // Comment-less close/reopen event renders as a left-aligned GitHub-style timeline event
    if (!hasDocumentContent && comment.action !== 'none' && !isEditing) {
        return (
            <div
                id={`comment-${comment.commentId}`}
                className={`chat-system-row timeline-item action-${comment.action} ${isCommentHovered ? 'is-ref-hovered' : ''} ${isCommentFlashed ? 'is-ref-flash' : ''}`}
                data-comment-id={comment.commentId}
            >
                <div className='timeline-rail' aria-hidden='true'>
                    <span className={`chat-system-pill-icon action-${comment.action}`}>
                        <img src={comment.action === 'close' ? CloseEventIcon : ReopenEventIcon} alt=''/>
                    </span>
                </div>
                <div className='chat-system-body'>
                    <div className='chat-system-pill'>
                        <span className='chat-system-pill-text'>
                            {authorLabelNode}
                            {resolvedRole ? (
                                <span className={`badge role ${resolvedRole}`}>{resolvedRole}</span>
                            ) : null}
                            {isIssueAuthor ? (
                                <span className='badge stroke chat-author-badge'>Author</span>
                            ) : null}
                            <span>{comment.action === 'close' ? 'closed this issue' : 'reopened this issue'}</span>
                        </span>
                        <span
                            className='chat-system-pill-time'
                            title={formatDateHourMinute(new Date(comment.created))}
                        >
                            {formatDateHourMinute(new Date(comment.created))}
                        </span>
                    </div>
                </div>
            </div>
        )
    }

    const beginEdit = () => {
        setEditReplyTo(parsedDoc.replyTo)
        setEditBodyMarkdown(extractBodyMarkdown(comment.text))
        setEditPartAttachments(parsedDoc.partAttachments)
        setEditFileAttachments(parsedDoc.fileAttachments)
        setEditSessionCount(c => c + 1)
        setIsEditing(true)
        setContextComment?.(comment)
    }

    const cancelEdit = () => {
        setIsEditing(false)
        onEditPartsChange?.(comment.commentId, [])
        if (contextComment?.commentId === comment.commentId) {
            setContextComment?.(undefined as unknown as CommentRead)
        }
    }

    const saveEdit = async () => {
        const latestBody = editorHandleRef.current ? editorHandleRef.current.getMarkdown() : editBodyMarkdown
        const serialized = serializeCommentDocument({
            replyTo: editReplyTo,
            bodyMarkdown: latestBody,
            partAttachments: editPartAttachments,
            fileAttachments: editFileAttachments
        })
        if (!serialized.trim()) {
            setNoticeDialog({
                title: 'Comment required',
                message: 'Please enter text or keep at least one attachment before saving.',
                tone: 'info'
            })
            return
        }
        setSaving(true)
        try {
            await CommentClient.updateComment(productId, issueId, comment.commentId, { text: serialized })
            setIsEditing(false)
            onEditPartsChange?.(comment.commentId, [])
            if (contextComment?.commentId === comment.commentId) {
                setContextComment?.(undefined as unknown as CommentRead)
            }
        } catch (err) {
            console.error(err)
            setNoticeDialog({
                title: 'Update failed',
                message: 'Could not save comment changes.',
                tone: 'error'
            })
        } finally {
            setSaving(false)
        }
    }

    const handleMoveEditPartInline = (part: Part, index: number) => {
        setEditPartAttachments(prev => prev.filter((_, idx) => idx !== index))
        editorHandleRef.current?.insertPartBadge({ ...part, display: 'inline' })
    }

    const handleEditDropzoneDrop = async (event: React.DragEvent<HTMLDivElement>) => {
        const dt = event.dataTransfer
        if (!dt) {
            return
        }
        const hasPart = dt.types.includes(CADDRIVE_PART_MIME)
        const hasFiles = dt.files && dt.files.length > 0
        if (!hasPart && !hasFiles) {
            return
        }
        event.preventDefault()
        event.stopPropagation()
        setDropHover(false)
        if (hasPart) {
            try {
                const parsed = JSON.parse(dt.getData(CADDRIVE_PART_MIME)) as Part
                if (parsed && parsed.productId && parsed.versionId && parsed.objectPath) {
                    addEditPartAttachment(parsed)
                    return
                }
            } catch {
                // Ignore malformed payload
            }
        }
        if (hasFiles) {
            setUploading(true)
            try {
                for (const file of Array.from(dt.files)) {
                    const name = file.name || `upload-${Date.now()}.bin`
                    const type = file.type || 'application/octet-stream'
                    const created = await AttachmentClient.addAttachment(productId, { name, type }, file)
                    addEditFileAttachment({
                        productId,
                        attachmentId: created.attachmentId,
                        name,
                        display: 'attachment',
                        kind: isImageFileName(name, type) ? 'image' : 'file'
                    })
                }
            } catch (err) {
                console.error(err)
                setNoticeDialog({
                    title: 'Upload failed',
                    message: 'Could not upload dropped attachment.',
                    tone: 'error'
                })
            } finally {
                setUploading(false)
            }
        }
    }

    const renderInlineNodes = (nodes: CommentInlineNode[]): React.ReactNode => (
        nodes.map((node, idx) => {
            switch (node.type) {
                case 'text':
                    return <React.Fragment key={idx}>{node.text}</React.Fragment>
                case 'strong':
                    return <strong key={idx}>{renderInlineNodes(node.children)}</strong>
                case 'em':
                    return <em key={idx}>{renderInlineNodes(node.children)}</em>
                case 'code':
                    return <code key={idx} className='chat-inline-code'>{node.text}</code>
                case 'link': {
                    const safeHref = sanitizeHref(node.href)
                    if (!safeHref) {
                        return <React.Fragment key={idx}>{node.text}</React.Fragment>
                    }
                    return (
                        <a
                            key={idx}
                            href={safeHref}
                            target={safeHref.startsWith('#') ? undefined : '_blank'}
                            rel={safeHref.startsWith('#') ? undefined : 'noopener noreferrer'}
                        >
                            {node.text}
                        </a>
                    )
                }
                case 'break':
                    return <br key={idx}/>
                case 'part':
                    return (
                        <a
                            key={idx}
                            href={formatPartHref(node.part)}
                            className='chat-inline-part-badge'
                            draggable={true}
                            onDragStart={e => {
                                e.dataTransfer.setData(CADDRIVE_PART_MIME, makePartDragData(node.part))
                                e.dataTransfer.effectAllowed = 'copy'
                            }}
                            onMouseEnter={e => onOverPart?.(e, node.part)}
                            onMouseLeave={e => onOutPart?.(e, node.part)}
                            onClick={e => onClickPart?.(e, node.part)}
                            title={`${node.part.objectName}${node.part.versionLabel ? ` (v${node.part.versionLabel})` : ''}`}
                        >
                            <PartIcon size={12}/>
                            <span>{node.part.objectName || 'Part'}</span>
                            {node.part.versionLabel ? (
                                <span className='chat-badge-version'>v{node.part.versionLabel}</span>
                            ) : null}
                        </a>
                    )
                case 'citation':
                    return (
                        <button
                            key={idx}
                            type='button'
                            className='chat-inline-citation-badge'
                            onMouseEnter={() => onCitationHover?.(node.citation)}
                            onMouseLeave={() => onCitationHover?.(null)}
                            onFocus={() => onCitationHover?.(node.citation)}
                            onBlur={() => onCitationHover?.(null)}
                            onClick={() => onCitationClick?.(node.citation)}
                            title={node.citation.excerpt || formatCommentCitationLabel(node.citation)}
                        >
                            <span className='chat-citation-glyph' aria-hidden='true'>❝</span>
                            <span>{formatCommentCitationLabel(node.citation)}</span>
                        </button>
                    )
                case 'image': {
                    const imgTargetRef: CommentCitationRef = {
                        commentId: comment.commentId,
                        type: 'image',
                        index: node.imageIndex,
                        author: resolvedAuthorName,
                        excerpt: node.alt || 'Image'
                    }
                    const imgHovered = isTargetMatch(hoveredCitation, comment.commentId, 'image', node.imageIndex)
                    const imgFlashed = isTargetMatch(flashedCitation, comment.commentId, 'image', node.imageIndex)
                    const safeSrc = sanitizeHref(node.src)
                    return (
                        <span
                            key={idx}
                            className={`chat-image-target ${imgHovered ? 'is-ref-hovered' : ''} ${imgFlashed ? 'is-ref-flash' : ''}`}
                            data-comment-id={comment.commentId}
                            data-image-index={node.imageIndex}
                            draggable={true}
                            onDragStart={e => {
                                e.stopPropagation()
                                e.dataTransfer.setData(CADDRIVE_REF_MIME, makeCitationDragData(imgTargetRef))
                                e.dataTransfer.effectAllowed = 'copy'
                            }}
                        >
                            {node.attachment ? (
                                <AuthorizedAttachmentImage
                                    attachmentRef={node.attachment}
                                    alt={node.alt}
                                    className='chat-inline-image'
                                />
                            ) : (
                                <a href={safeSrc || '#'} target='_blank' rel='noopener noreferrer'>
                                    <img src={safeSrc} alt={node.alt} className='chat-inline-image'/>
                                </a>
                            )}
                            <span className='chat-image-actions'>
                                {onReply ? (
                                    <button
                                        type='button'
                                        className='chat-micro-btn'
                                        title={`Reply to image #${node.imageIndex + 1}`}
                                        onClick={() => onReply(imgTargetRef)}
                                    >
                                        <ReplyIcon size={11}/>
                                        <span>Reply</span>
                                    </button>
                                ) : null}
                                {onCite ? (
                                    <button
                                        type='button'
                                        className='chat-micro-btn'
                                        title={`Cite image #${node.imageIndex + 1}`}
                                        onClick={() => onCite(imgTargetRef)}
                                    >
                                        <QuoteIcon size={11}/>
                                        <span>Cite</span>
                                    </button>
                                ) : null}
                            </span>
                        </span>
                    )
                }
            }
        })
    )

    const renderBlock = (block: CommentBlockNode, idx: number): React.ReactNode => {
        if (block.type === 'codeblock') {
            return (
                <pre key={idx} className='chat-codeblock'>
                    <code>{block.code}</code>
                </pre>
            )
        }
        if (block.type === 'list') {
            const ListTag = block.ordered ? 'ol' : 'ul'
            return (
                <ListTag key={idx} className='chat-list'>
                    {block.items.map((item, itemIdx) => (
                        <li key={itemIdx}>{renderInlineNodes(item)}</li>
                    ))}
                </ListTag>
            )
        }

        const paraTargetRef: CommentCitationRef = {
            commentId: comment.commentId,
            type: 'paragraph',
            index: block.paragraphIndex,
            author: resolvedAuthorName,
            excerpt: blockExcerpt(block.children)
        }
        const paraHovered = isTargetMatch(hoveredCitation, comment.commentId, 'paragraph', block.paragraphIndex)
        const paraFlashed = isTargetMatch(flashedCitation, comment.commentId, 'paragraph', block.paragraphIndex)

        let innerNode: React.ReactNode
        if (block.type === 'heading') {
            const HeadingTag = (`h${block.level}`) as 'h1' | 'h2' | 'h3' | 'h4'
            innerNode = <HeadingTag className='chat-block-heading'>{renderInlineNodes(block.children)}</HeadingTag>
        } else if (block.type === 'blockquote') {
            innerNode = (
                <blockquote className='chat-block-quote'>
                    <p>{renderInlineNodes(block.children)}</p>
                </blockquote>
            )
        } else {
            innerNode = <p className='chat-block-text'>{renderInlineNodes(block.children)}</p>
        }

        return (
            <div
                key={idx}
                className={`chat-block chat-block-${block.type} ${paraHovered ? 'is-ref-hovered' : ''} ${paraFlashed ? 'is-ref-flash' : ''}`}
                data-comment-id={comment.commentId}
                data-paragraph-index={block.paragraphIndex}
                draggable={true}
                onDragStart={e => {
                    e.dataTransfer.setData(CADDRIVE_REF_MIME, makeCitationDragData(paraTargetRef))
                    e.dataTransfer.effectAllowed = 'copy'
                }}
            >
                <div className='chat-block-body'>{innerNode}</div>
                <div className='chat-block-actions'>
                    {onReply ? (
                        <button
                            type='button'
                            className='chat-micro-btn'
                            title={`Reply to paragraph ${block.paragraphIndex + 1}`}
                            onClick={() => onReply(paraTargetRef)}
                        >
                            <ReplyIcon size={11}/>
                            <span>¶{block.paragraphIndex + 1}</span>
                        </button>
                    ) : null}
                    {onCite ? (
                        <button
                            type='button'
                            className='chat-micro-btn'
                            title={`Cite paragraph ${block.paragraphIndex + 1}`}
                            onClick={() => onCite(paraTargetRef)}
                        >
                            <QuoteIcon size={11}/>
                            <span>Cite</span>
                        </button>
                    ) : null}
                </div>
            </div>
        )
    }

    const commentRefPayload: CommentCitationRef = {
        commentId: comment.commentId,
        type: 'comment',
        author: resolvedAuthorName,
        excerpt: parsedDoc.plainExcerpt
    }

    return (
        <div
            id={`comment-${comment.commentId}`}
            className={`widget comment_view chat-message-row timeline-item ${isSelf ? 'self is-self' : ''} ${isIssueAuthor ? 'is-issue-author' : ''} ${isCommentHovered ? 'is-ref-hovered' : ''} ${isCommentFlashed ? 'is-ref-flash' : ''}`}
            data-comment-id={comment.commentId}
        >
            <div className='timeline-rail'>
                <div className='chat-avatar'>
                    <a href={`/users/${userId}`}>
                        <ProductUserPicture userId={userId} productId={productId}/>
                    </a>
                </div>
            </div>

            <div className='chat-bubble-wrap'>
                <div className={`chat-bubble ${isEditing ? 'is-editing' : ''}`}>
                    <div className='chat-bubble-head'>
                        <div className='chat-bubble-identity'>
                            <span className='chat-bubble-author'>{authorLabelNode}</span>
                            {resolvedRole ? (
                                <span className={`badge role ${resolvedRole}`}>{resolvedRole}</span>
                            ) : null}
                            {isIssueAuthor ? (
                                <span className='badge stroke chat-author-badge'>Author</span>
                            ) : null}
                        </div>
                        <div className='chat-bubble-meta'>
                            <span
                                className='chat-bubble-time'
                                title={formatDateHourMinute(new Date(comment.created))}
                            >
                                {formatDateHourMinute(new Date(comment.created))}
                            </span>
                            {isEdited ? (
                                <span
                                    className='chat-edited-badge'
                                    title={`Edited ${formatDateHourMinute(new Date(comment.updated))}`}
                                >
                                    (edited)
                                </span>
                            ) : null}
                        </div>
                        {!isEditing ? (
                            <div className='chat-bubble-actions'>
                                {onReply ? (
                                    <button
                                        type='button'
                                        className='chat-micro-btn'
                                        title='Reply to comment'
                                        onClick={() => onReply(commentRefPayload)}
                                    >
                                        <ReplyIcon size={12}/>
                                        <span>Reply</span>
                                    </button>
                                ) : null}
                                {onCite ? (
                                    <button
                                        type='button'
                                        className='chat-micro-btn'
                                        title='Cite comment in reply'
                                        onClick={() => onCite(commentRefPayload)}
                                    >
                                        <QuoteIcon size={12}/>
                                        <span>Cite</span>
                                    </button>
                                ) : null}
                                {canModify ? (
                                    <button
                                        type='button'
                                        className='chat-micro-btn'
                                        title='Edit comment'
                                        onClick={beginEdit}
                                    >
                                        <EditIcon size={12}/>
                                        <span>Edit</span>
                                    </button>
                                ) : null}
                            </div>
                        ) : null}
                    </div>

                    <div className='chat-bubble-content'>
                        {isEditing ? (
                        <div className='chat-edit-panel'>
                            {editReplyTo ? (
                                <div className='composer-reply-bar'>
                                    <div className='composer-reply-bar-accent' aria-hidden='true'/>
                                    <div className='composer-reply-bar-content'>
                                        <div className='composer-reply-bar-title'>
                                            Replying to <strong>{editReplyTo.author || 'Comment'}</strong>
                                            {editReplyTo.type !== 'comment' ? (
                                                <span className='composer-reply-target-pill'>
                                                    {formatCommentCitationTargetLabel(editReplyTo)}
                                                </span>
                                            ) : null}
                                        </div>
                                        {editReplyTo.excerpt ? (
                                            <div className='composer-reply-bar-excerpt'>{editReplyTo.excerpt}</div>
                                        ) : null}
                                    </div>
                                    <button
                                        type='button'
                                        className='composer-reply-clear'
                                        aria-label='Remove reply quote'
                                        onClick={() => setEditReplyTo(undefined)}
                                    >
                                        <CloseIcon size={12}/>
                                    </button>
                                </div>
                            ) : null}

                            <div className={externalDropTarget === 'editor' ? 'is-external-drop-active' : undefined}>
                                <WysiwygCommentEditor
                                    ref={setEditorRef}
                                    productId={productId}
                                    editorSessionKey={`${comment.commentId}-${editSessionCount}`}
                                    initialBodyMarkdown={editBodyMarkdown}
                                    editorTargetId={comment.commentId}
                                    activeVersionId={activeVersionId}
                                    activeVersionLabel={activeVersionLabel}
                                    disabled={saving}
                                    availableParts={availableParts}
                                    partReferenceDragMode={partReferenceDragMode}
                                    onTogglePartReferenceDragMode={onTogglePartReferenceDragMode}
                                    onChangeBodyMarkdown={setEditBodyMarkdown}
                                    onAddPartAttachment={addEditPartAttachment}
                                    onAddFileAttachment={addEditFileAttachment}
                                    onHoverPartOption={onHoverPartOption}
                                    onUploadingChange={setUploading}
                                    onError={(title, message) => setNoticeDialog({ title, message, tone: 'error' })}
                                    onSubmitShortcut={() => { void saveEdit() }}
                                    onFocusEditor={() => setContextComment?.(comment)}
                                />
                            </div>

                            <div
                                className={`chat-edit-attachments composer-attachments-tray ${dropHover || externalDropTarget === 'dropzone' ? 'is-drag-over' : ''}`}
                                data-caddrive-attachment-dropzone='true'
                                data-editor-target={comment.commentId}
                                onDragOver={e => {
                                    const dt = e.dataTransfer
                                    if (dt && (dt.types.includes(CADDRIVE_PART_MIME) || dt.types.includes('Files'))) {
                                        e.preventDefault()
                                        setDropHover(true)
                                    }
                                }}
                                onDragLeave={e => {
                                    if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget as Node | null)) {
                                        setDropHover(false)
                                    }
                                }}
                                onDrop={e => { void handleEditDropzoneDrop(e) }}
                            >
                                <div className='composer-tray-head'>
                                    <span className='composer-tray-hint'>
                                        Attachments ({editPartAttachments.length + editFileAttachments.length}) — drop 3D parts or files here
                                    </span>
                                </div>
                                {editPartAttachments.length > 0 || editFileAttachments.length > 0 ? (
                                    <div className='composer-attachments-list'>
                                        {editPartAttachments.map((part, idx) => (
                                            <span
                                                key={`${part.versionId}:${part.objectPath}:${idx}`}
                                                className='composer-attachment-pill chat-part-chip'
                                            >
                                                <PartIcon size={12}/>
                                                <span className='composer-attachment-name'>{part.objectName || 'Part'}</span>
                                                <button
                                                    type='button'
                                                    className='chat-edit-chip-move'
                                                    title='Move part badge inline into text'
                                                    onClick={() => handleMoveEditPartInline(part, idx)}
                                                >
                                                    Inline
                                                </button>
                                                <button
                                                    type='button'
                                                    className='chat-edit-chip-remove'
                                                    aria-label={`Remove ${part.objectName || 'part'}`}
                                                    onClick={() => setEditPartAttachments(prev => prev.filter((_, i) => i !== idx))}
                                                >
                                                    ×
                                                </button>
                                            </span>
                                        ))}
                                        {editFileAttachments.map((file, idx) => (
                                            <span
                                                key={`${file.attachmentId}:${idx}`}
                                                className='composer-attachment-pill chat-file-chip'
                                            >
                                                <PaperclipIcon size={12}/>
                                                <span className='composer-attachment-name'>{file.name}</span>
                                                <button
                                                    type='button'
                                                    className='chat-edit-chip-remove'
                                                    aria-label={`Remove ${file.name}`}
                                                    onClick={() => setEditFileAttachments(prev => prev.filter((_, i) => i !== idx))}
                                                >
                                                    ×
                                                </button>
                                            </span>
                                        ))}
                                    </div>
                                ) : null}
                            </div>

                            <div className='chat-edit-footer'>
                                <button
                                    type='button'
                                    className='composer-btn composer-btn-ghost'
                                    disabled={saving || uploading}
                                    onClick={cancelEdit}
                                >
                                    Cancel
                                </button>
                                <button
                                    type='button'
                                    className='composer-btn composer-btn-primary'
                                    disabled={saving || uploading}
                                    onClick={() => { void saveEdit() }}
                                >
                                    <SaveIcon size={13}/>
                                    <span>{saving ? 'Saving…' : 'Save'}</span>
                                </button>
                            </div>
                        </div>
                    ) : (
                        <>
                            {parsedDoc.replyTo ? (
                                <button
                                    type='button'
                                    className='chat-reply-quote'
                                    onMouseEnter={() => onCitationHover?.(parsedDoc.replyTo || null)}
                                    onMouseLeave={() => onCitationHover?.(null)}
                                    onClick={() => parsedDoc.replyTo && onCitationClick?.(parsedDoc.replyTo)}
                                >
                                    <span className='chat-reply-quote-author'>
                                        {parsedDoc.replyTo.author || 'Comment'}
                                        {parsedDoc.replyTo.type !== 'comment' ? (
                                            <span className='composer-reply-target-pill'>
                                                {formatCommentCitationTargetLabel(parsedDoc.replyTo)}
                                            </span>
                                        ) : null}
                                    </span>
                                    {parsedDoc.replyTo.excerpt ? (
                                        <span className='chat-reply-quote-excerpt'>{parsedDoc.replyTo.excerpt}</span>
                                    ) : null}
                                </button>
                            ) : null}

                            <div className='chat-bubble-body'>
                                {parsedDoc.blocks.map((block, idx) => renderBlock(block, idx))}
                            </div>

                            {parsedDoc.partAttachments.length > 0 || parsedDoc.fileAttachments.length > 0 ? (
                                <div className='chat-attachments'>
                                    {parsedDoc.partAttachments.map((part, idx) => (
                                        <a
                                            key={`part-${part.versionId}-${part.objectPath}-${idx}`}
                                            href={formatPartHref(part)}
                                            className='chat-attachment-chip chat-part-chip'
                                            draggable={true}
                                            onDragStart={e => {
                                                e.dataTransfer.setData(CADDRIVE_PART_MIME, makePartDragData(part))
                                                e.dataTransfer.effectAllowed = 'copy'
                                            }}
                                            onMouseEnter={e => onOverPart?.(e, part)}
                                            onMouseLeave={e => onOutPart?.(e, part)}
                                            onClick={e => onClickPart?.(e, part)}
                                        >
                                            <PartIcon size={13}/>
                                            <span>{part.objectName || 'Part'}</span>
                                            {part.versionLabel ? (
                                                <span className='chat-badge-version'>v{part.versionLabel}</span>
                                            ) : null}
                                        </a>
                                    ))}
                                    {parsedDoc.fileAttachments.map((file, idx) => (
                                        <AuthorizedAttachmentAnchor
                                            key={`file-${file.attachmentId}-${idx}`}
                                            attachmentRef={file}
                                            className='chat-attachment-chip chat-file-chip'
                                        >
                                            <PaperclipIcon size={13}/>
                                            <span>{file.name}</span>
                                        </AuthorizedAttachmentAnchor>
                                    ))}
                                </div>
                            ) : null}

                            {comment.action !== 'none' ? (
                                <div className={`chat-action-badge action-${comment.action}`}>
                                    <img className='app-mono-icon' src={comment.action === 'close' ? CloseEventIcon : ReopenEventIcon} alt=''/>
                                    <span>{comment.action === 'close' ? 'closed this issue' : 'reopened this issue'}</span>
                                </div>
                            ) : null}
                        </>
                    )}
                    </div>
                </div>
            </div>

            <NoticeDialog
                open={Boolean(noticeDialog)}
                onClose={() => setNoticeDialog(undefined)}
                tone={noticeDialog?.tone ?? 'info'}
                title={noticeDialog?.title ?? ''}
                message={noticeDialog?.message}
                buttonLabel='OK'
            />
        </div>
    )
}
