import * as React from 'react'
import { Link } from 'react-router-dom'

import type { Object3D } from 'three'

import { AttachmentClient, CommentClient } from 'productboard-client'
import { CommentPreviewUpload, CommentRead, IssueRead, MemberRead, VersionRead } from 'productboard-common'

import { CommentView } from './CommentView'
import { WysiwygCommentEditor, WysiwygCommentEditorHandle } from './WysiwygCommentEditor'
import { CommentContext } from '../../contexts/Comment'
import { UserContext } from '../../contexts/User'
import {
    AttachmentRef,
    CADDRIVE_PART_MIME,
    CADDRIVE_REF_MIME,
    CommentCitationRef,
    ModelPartOption,
    Part,
    formatCommentCitationTargetLabel,
    formatPartHref,
    isImageFileName,
    parseCommentDocument,
    serializeCommentDocument
} from '../../functions/commentContent'
import { computePath } from '../../functions/path'
import { formatModelGraphNodeName } from '../../functions/plainLabels'
import { formatDate } from '../../functions/time'
import { useIssue } from '../../hooks/entity'
import { useComments, useMembers } from '../../hooks/list'
import {
    ChevronDownIcon,
    CloseIcon,
    PaperclipIcon,
    PartIcon,
    SendIcon
} from '../icons/EditorIcons'
import { NoticeDialog } from '../modal/NoticeDialog'
import { SignatureTabs } from '../tabs/SignatureTabs'
import { ProductUserPicture } from '../values/ProductUserPicture'

export interface IssueThreadWorkspaceHandle {
    handleObject3DClick: (version: VersionRead, object: Object3D) => void
    handlePartReferenceDragStart: (version: VersionRead, object: Object3D, point: { clientX: number; clientY: number }) => void
    handlePartReferenceDragMove: (version: VersionRead, object: Object3D, point: { clientX: number; clientY: number }) => void
    handlePartReferenceDragEnd: (version: VersionRead, object: Object3D, point: { clientX: number; clientY: number }, cancelled: boolean) => void
}

export interface IssueThreadWorkspaceProps {
    productId: string
    issueId: string
    issue?: IssueRead
    comments?: CommentRead[]
    members?: MemberRead[]
    authorNamesById?: Record<string, string>
    activeVersionId?: string
    activeVersionLabel?: string
    availableParts?: ModelPartOption[]
    partReferenceDragMode?: boolean
    onTogglePartReferenceDragMode?: () => void
    onOverPart?: (event: React.MouseEvent<HTMLElement>, part: Part) => void
    onOutPart?: (event: React.MouseEvent<HTMLElement>, part: Part) => void
    onClickPart?: (event: React.MouseEvent<HTMLAnchorElement>, part: Part) => void
    onHoverPartOption?: (option: ModelPartOption | null) => void
    onMarkedPartsChange?: (parts: Part[]) => void
    onRenderCommentPreviews?: (parts: Part[]) => Promise<CommentPreviewUpload[]>
    now?: number
    initialComposerExpanded?: boolean
    initialComposerBody?: string
    initialReplyTo?: CommentCitationRef
    authTo?: string | { pathname: string; search?: string; hash?: string; state?: unknown }
}

type PendingComposerAction =
    | { kind: 'part'; part: Part; atPoint?: { x: number; y: number } }
    | { kind: 'citation'; citation: CommentCitationRef; atPoint?: { x: number; y: number } }
    | { kind: 'focus' }

interface DragGhostState {
    label: string
    x: number
    y: number
    targetKind: 'editor' | 'dropzone' | 'dock' | null
    targetId: string | null
}

function escapeSelectorId(value: string): string {
    if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
        return CSS.escape(value)
    }
    return value.replace(/(["\\])/g, '\\$1')
}

function formatDateSeparatorLabel(timestamp: number, nowTs: number): { dayKey: string; label: string } {
    const dayKey = formatDate(new Date(timestamp))
    const todayKey = formatDate(new Date(nowTs))
    const yesterdayKey = formatDate(new Date(nowTs - 24 * 60 * 60 * 1000))
    if (dayKey === todayKey) {
        return { dayKey, label: 'Today' }
    }
    if (dayKey === yesterdayKey) {
        return { dayKey, label: 'Yesterday' }
    }
    return { dayKey, label: dayKey }
}

function buildPartFromObject3D(productId: string, version: VersionRead, object: Object3D): Part {
    const rawName = (object.name || '').trim()
    const cleanName = formatModelGraphNodeName(rawName) || rawName || 'Part'
    return {
        productId,
        versionId: version.versionId,
        objectPath: computePath(object),
        objectName: cleanName,
        display: 'inline',
        versionLabel: `${version.major}.${version.minor}.${version.patch}`
    }
}

function hitTestPoint(x: number, y: number): { kind: 'editor' | 'dropzone' | 'dock' | null; targetId: string | null } {
    if (typeof document === 'undefined') {
        return { kind: null, targetId: null }
    }
    const elements: Element[] = typeof document.elementsFromPoint === 'function'
        ? document.elementsFromPoint(x, y)
        : (document.elementFromPoint(x, y) ? [document.elementFromPoint(x, y) as Element] : [])

    for (const el of elements) {
        const dropzone = el.closest('[data-caddrive-attachment-dropzone="true"]')
        if (dropzone) {
            return {
                kind: 'dropzone',
                targetId: dropzone.getAttribute('data-editor-target') || '__new__'
            }
        }
        const editor = el.closest('[data-caddrive-wysiwyg-editor="true"]')
        if (editor) {
            return {
                kind: 'editor',
                targetId: editor.getAttribute('data-editor-target') || '__new__'
            }
        }
        const dock = el.closest('[data-caddrive-composer-dock="true"]')
        if (dock) {
            return {
                kind: 'dock',
                targetId: '__new__'
            }
        }
    }
    return { kind: null, targetId: null }
}

export const IssueThreadWorkspace = React.forwardRef<IssueThreadWorkspaceHandle, IssueThreadWorkspaceProps>(
    (props, ref) => {
        const {
            productId,
            issueId,
            authorNamesById,
            activeVersionId,
            activeVersionLabel,
            availableParts = [],
            partReferenceDragMode = false,
            onTogglePartReferenceDragMode,
            onOverPart,
            onOutPart,
            onClickPart,
            onHoverPartOption,
            onMarkedPartsChange,
            onRenderCommentPreviews,
            now,
            initialComposerExpanded = false,
            initialComposerBody = '',
            initialReplyTo,
            authTo = '/auth/email'
        } = props

        const userContext = React.useContext(UserContext)
        const contextUser = userContext?.contextUser
        const commentContext = React.useContext(CommentContext)
        const contextComment = commentContext?.contextComment
        const setContextComment = commentContext?.setContextComment

        const hookedMembers = useMembers(productId)
        const hookedIssue = useIssue(productId, issueId)
        const hookedComments = useComments(productId, issueId)

        const members = props.members ?? hookedMembers
        const issue = props.issue ?? hookedIssue
        const comments = props.comments ?? hookedComments

        const canComment = Boolean(
            contextUser && members && (
                contextUser.admin || members.some(m => m.userId === contextUser.userId)
            )
        )

        const [composerExpanded, setComposerExpanded] = React.useState(initialComposerExpanded)
        const [composerSessionCounter, setComposerSessionCounter] = React.useState(0)
        const [composerBody, setComposerBody] = React.useState(initialComposerBody)
        const [replyTo, setReplyTo] = React.useState<CommentCitationRef | undefined>(initialReplyTo)
        const [composerPartAttachments, setComposerPartAttachments] = React.useState<Part[]>([])
        const [composerFileAttachments, setComposerFileAttachments] = React.useState<AttachmentRef[]>([])
        const [dropDefaultMode, setDropDefaultMode] = React.useState<'attachment' | 'inline'>('attachment')
        const [composerDropHover, setComposerDropHover] = React.useState(false)
        const [composerUploading, setComposerUploading] = React.useState(false)
        const [submitting, setSubmitting] = React.useState(false)
        const [hoveredCitation, setHoveredCitation] = React.useState<CommentCitationRef | null>(null)
        const [flashedCitation, setFlashedCitation] = React.useState<CommentCitationRef | null>(null)
        const [editPartsByComment, setEditPartsByComment] = React.useState<Record<string, Part[]>>({})
        const [dragGhost, setDragGhost] = React.useState<DragGhostState | null>(null)
        const [noticeDialog, setNoticeDialog] = React.useState<{
            title: string
            message: string
            tone: 'info' | 'error'
        } | undefined>(undefined)

        const composerEditorRef = React.useRef<WysiwygCommentEditorHandle | null>(null)
        const quickFileInputRef = React.useRef<HTMLInputElement | null>(null)
        const editHandlesRef = React.useRef<Map<string, WysiwygCommentEditorHandle>>(new Map())
        const editAttachmentAddersRef = React.useRef<Map<string, (part: Part) => void>>(new Map())
        const pendingActionsRef = React.useRef<PendingComposerAction[]>([])
        const flashTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null)

        const canCommentRef = React.useRef(canComment)
        canCommentRef.current = canComment
        const composerExpandedRef = React.useRef(composerExpanded)
        composerExpandedRef.current = composerExpanded
        const dropDefaultModeRef = React.useRef(dropDefaultMode)
        dropDefaultModeRef.current = dropDefaultMode
        const contextCommentRef = React.useRef(contextComment)
        contextCommentRef.current = contextComment

        const addComposerPartAttachment = React.useCallback((part: Part) => {
            const normalized: Part = { ...part, display: 'attachment' }
            setComposerPartAttachments(prev => {
                const exists = prev.some(
                    item => item.versionId === normalized.versionId && item.objectPath === normalized.objectPath
                )
                return exists ? prev : [...prev, normalized]
            })
        }, [])

        const addComposerFileAttachment = React.useCallback((attachment: AttachmentRef) => {
            const normalized: AttachmentRef = { ...attachment, display: 'attachment' }
            setComposerFileAttachments(prev => {
                const exists = prev.some(item => item.attachmentId === normalized.attachmentId)
                return exists ? prev : [...prev, normalized]
            })
        }, [])

        // Flush queued inserts/focus once expanded WysiwygCommentEditor mounts
        React.useEffect(() => {
            if (!composerExpanded || !composerEditorRef.current || pendingActionsRef.current.length === 0) {
                return
            }
            const queue = pendingActionsRef.current.splice(0, pendingActionsRef.current.length)
            for (const action of queue) {
                if (action.kind === 'part') {
                    composerEditorRef.current.insertPartBadge(action.part, action.atPoint)
                } else if (action.kind === 'citation') {
                    composerEditorRef.current.insertCitationBadge(action.citation, action.atPoint)
                } else if (action.kind === 'focus') {
                    composerEditorRef.current.focus()
                }
            }
        }, [composerExpanded, composerSessionCounter])

        // Clean up flash timeout on unmount
        React.useEffect(() => {
            return () => {
                if (flashTimeoutRef.current) {
                    clearTimeout(flashTimeoutRef.current)
                }
            }
        }, [])

        // Propagate marked parts (composer + active inline comment editors) to ProductView3D
        React.useEffect(() => {
            if (!onMarkedPartsChange) {
                return
            }
            const inlineComposerParts = parseCommentDocument(composerBody).parts
            const editParts = Object.values(editPartsByComment).reduce<Part[]>((acc, list) => acc.concat(list), [])
            onMarkedPartsChange([...inlineComposerParts, ...composerPartAttachments, ...editParts])
        }, [composerBody, composerPartAttachments, editPartsByComment, onMarkedPartsChange])

        const registerEditorHandle = React.useCallback((commentId: string, handle: WysiwygCommentEditorHandle | null) => {
            if (handle) {
                editHandlesRef.current.set(commentId, handle)
            } else {
                editHandlesRef.current.delete(commentId)
            }
        }, [])

        const registerAttachmentAdder = React.useCallback((commentId: string, adder: ((part: Part) => void) | null) => {
            if (adder) {
                editAttachmentAddersRef.current.set(commentId, adder)
            } else {
                editAttachmentAddersRef.current.delete(commentId)
            }
        }, [])

        const handleEditPartsChange = React.useCallback((commentId: string, parts: Part[]) => {
            setEditPartsByComment(prev => {
                const existing = prev[commentId]
                if (parts.length === 0 && (!existing || existing.length === 0)) {
                    return prev
                }
                if (parts.length === 0) {
                    const next = { ...prev }
                    delete next[commentId]
                    return next
                }
                return { ...prev, [commentId]: parts }
            })
        }, [])

        const insertPartIntoComposer = React.useCallback((part: Part, atPoint?: { x: number; y: number }) => {
            if (composerExpandedRef.current && composerEditorRef.current) {
                composerEditorRef.current.insertPartBadge({ ...part, display: 'inline' }, atPoint)
            } else {
                pendingActionsRef.current.push({
                    kind: 'part',
                    part: { ...part, display: 'inline' },
                    atPoint
                })
                setComposerExpanded(true)
            }
        }, [])

        const insertCitationIntoComposer = React.useCallback((citation: CommentCitationRef, atPoint?: { x: number; y: number }) => {
            if (composerExpandedRef.current && composerEditorRef.current) {
                composerEditorRef.current.insertCitationBadge(citation, atPoint)
            } else {
                pendingActionsRef.current.push({
                    kind: 'citation',
                    citation,
                    atPoint
                })
                setComposerExpanded(true)
            }
        }, [])

        // Imperative 3D canvas bridge via stable ref map
        React.useImperativeHandle(ref, () => ({
            handleObject3DClick: (version: VersionRead, object: Object3D) => {
                if (!canCommentRef.current) {
                    return
                }
                const part = buildPartFromObject3D(productId, version, object)
                const editingId = contextCommentRef.current?.commentId
                const editHandle = editingId ? editHandlesRef.current.get(editingId) : undefined
                if (editHandle) {
                    editHandle.insertPartBadge(part)
                    return
                }
                insertPartIntoComposer(part)
            },
            handlePartReferenceDragStart: (_version: VersionRead, object: Object3D, point: { clientX: number; clientY: number }) => {
                const label = formatModelGraphNodeName(object.name) || object.name || 'Part'
                const hit = hitTestPoint(point.clientX, point.clientY)
                setDragGhost({
                    label,
                    x: point.clientX,
                    y: point.clientY,
                    targetKind: hit.kind,
                    targetId: hit.targetId
                })
            },
            handlePartReferenceDragMove: (_version: VersionRead, object: Object3D, point: { clientX: number; clientY: number }) => {
                const label = formatModelGraphNodeName(object.name) || object.name || 'Part'
                const hit = hitTestPoint(point.clientX, point.clientY)
                setDragGhost({
                    label,
                    x: point.clientX,
                    y: point.clientY,
                    targetKind: hit.kind,
                    targetId: hit.targetId
                })
            },
            handlePartReferenceDragEnd: (
                version: VersionRead,
                object: Object3D,
                point: { clientX: number; clientY: number },
                cancelled: boolean
            ) => {
                setDragGhost(null)
                if (cancelled || !canCommentRef.current) {
                    return
                }
                const part = buildPartFromObject3D(productId, version, object)
                const hit = hitTestPoint(point.clientX, point.clientY)
                if (!hit.kind) {
                    return
                }
                if (hit.kind === 'dropzone') {
                    if (hit.targetId && hit.targetId !== '__new__') {
                        editAttachmentAddersRef.current.get(hit.targetId)?.(part)
                        return
                    }
                    if (dropDefaultModeRef.current === 'inline') {
                        insertPartIntoComposer(part)
                    } else {
                        addComposerPartAttachment(part)
                        setComposerExpanded(true)
                    }
                    return
                }
                if (hit.kind === 'editor') {
                    const dropPoint = { x: point.clientX, y: point.clientY }
                    if (hit.targetId && hit.targetId !== '__new__') {
                        editHandlesRef.current.get(hit.targetId)?.insertPartBadge(part, dropPoint)
                        return
                    }
                    insertPartIntoComposer(part, dropPoint)
                    return
                }
                if (hit.kind === 'dock') {
                    if (dropDefaultModeRef.current === 'attachment') {
                        addComposerPartAttachment(part)
                        setComposerExpanded(true)
                    } else {
                        insertPartIntoComposer(part)
                    }
                }
            }
        }), [addComposerPartAttachment, insertPartIntoComposer, productId])

        const handleCitationClick = React.useCallback((citation: CommentCitationRef) => {
            setFlashedCitation(citation)
            if (flashTimeoutRef.current) {
                clearTimeout(flashTimeoutRef.current)
            }
            flashTimeoutRef.current = setTimeout(() => {
                setFlashedCitation(null)
            }, 1600)

            if (typeof document === 'undefined') {
                return
            }
            const escapedId = escapeSelectorId(citation.commentId)
            let targetEl: Element | null = null
            if (citation.type === 'paragraph' && typeof citation.index === 'number') {
                targetEl = document.querySelector(`[data-comment-id="${escapedId}"][data-paragraph-index="${citation.index}"]`)
            } else if (citation.type === 'image' && typeof citation.index === 'number') {
                targetEl = document.querySelector(`[data-comment-id="${escapedId}"][data-image-index="${citation.index}"]`)
            }
            if (!targetEl) {
                targetEl = document.getElementById(`comment-${citation.commentId}`) ||
                    document.querySelector(`[data-comment-id="${escapedId}"]`)
            }
            if (targetEl && typeof (targetEl as HTMLElement).scrollIntoView === 'function') {
                const htmlTarget = targetEl as HTMLElement
                htmlTarget.scrollIntoView({ behavior: 'smooth', block: 'center' })
            }
        }, [])

        const handleReply = React.useCallback((citation: CommentCitationRef) => {
            if (!canComment) {
                return
            }
            setReplyTo(citation)
            setContextComment?.(undefined as unknown as CommentRead)
            if (composerExpanded && composerEditorRef.current) {
                composerEditorRef.current.focus()
            } else {
                pendingActionsRef.current.push({ kind: 'focus' })
                setComposerExpanded(true)
            }
        }, [canComment, composerExpanded, setContextComment])

        const handleCite = React.useCallback((citation: CommentCitationRef) => {
            if (!canComment) {
                return
            }
            setContextComment?.(undefined as unknown as CommentRead)
            insertCitationIntoComposer(citation)
        }, [canComment, insertCitationIntoComposer, setContextComment])

        const handleQuickUploadFiles = React.useCallback(async (files: File[]) => {
            if (!files.length || !canComment) {
                return
            }
            setComposerUploading(true)
            try {
                for (const file of files) {
                    const name = file.name || `upload-${Date.now()}.bin`
                    const type = file.type || 'application/octet-stream'
                    const created = await AttachmentClient.addAttachment(productId, { name, type }, file)
                    addComposerFileAttachment({
                        productId,
                        attachmentId: created.attachmentId,
                        name,
                        display: 'attachment',
                        kind: isImageFileName(name, type) ? 'image' : 'file'
                    })
                }
                setComposerExpanded(true)
            } catch (err) {
                console.error(err)
                setNoticeDialog({
                    title: 'Upload failed',
                    message: 'Could not upload attachment!',
                    tone: 'error'
                })
            } finally {
                setComposerUploading(false)
            }
        }, [addComposerFileAttachment, canComment, productId])

        const handleComposerDrop = React.useCallback(async (event: React.DragEvent<HTMLDivElement>) => {
            const dt = event.dataTransfer
            if (!dt) {
                return
            }
            const hasPart = dt.types.includes(CADDRIVE_PART_MIME)
            const hasRef = dt.types.includes(CADDRIVE_REF_MIME)
            const hasFiles = dt.files && dt.files.length > 0
            if (!hasPart && !hasRef && !hasFiles) {
                return
            }
            event.preventDefault()
            event.stopPropagation()
            setComposerDropHover(false)
            if (!canComment) {
                return
            }
            if (hasPart) {
                try {
                    const parsed = JSON.parse(dt.getData(CADDRIVE_PART_MIME)) as Part
                    if (parsed && parsed.productId && parsed.versionId && parsed.objectPath) {
                        if (dropDefaultMode === 'inline') {
                            insertPartIntoComposer(parsed)
                        } else {
                            addComposerPartAttachment(parsed)
                            setComposerExpanded(true)
                        }
                        return
                    }
                } catch {
                    // Ignore malformed part payload
                }
            }
            if (hasRef) {
                try {
                    const parsed = JSON.parse(dt.getData(CADDRIVE_REF_MIME)) as CommentCitationRef
                    if (parsed && parsed.commentId) {
                        insertCitationIntoComposer(parsed)
                        return
                    }
                } catch {
                    // Ignore malformed citation payload
                }
            }
            if (hasFiles) {
                await handleQuickUploadFiles(Array.from(dt.files))
            }
        }, [
            addComposerPartAttachment,
            canComment,
            dropDefaultMode,
            handleQuickUploadFiles,
            insertCitationIntoComposer,
            insertPartIntoComposer
        ])

        const handleMovePartInline = (part: Part, index: number) => {
            setComposerPartAttachments(prev => prev.filter((_, idx) => idx !== index))
            insertPartIntoComposer({ ...part, display: 'inline' })
        }

        const handleSubmitComment = React.useCallback(async (action: 'none' | 'close' | 'reopen') => {
            if (!canComment || submitting || composerUploading) {
                return
            }
            const latestBody = composerEditorRef.current ? composerEditorRef.current.getMarkdown() : composerBody
            const serialized = serializeCommentDocument({
                replyTo,
                bodyMarkdown: latestBody,
                partAttachments: composerPartAttachments,
                fileAttachments: composerFileAttachments
            })
            if (action === 'none' && !serialized.trim()) {
                setNoticeDialog({
                    title: 'Comment required',
                    message: 'Please enter a comment or attach a part or file.',
                    tone: 'info'
                })
                return
            }
            setSubmitting(true)
            try {
                let previewUploads: CommentPreviewUpload[] | undefined
                if (onRenderCommentPreviews) {
                    try {
                        const parsed = parseCommentDocument(serialized)
                        if (parsed.parts.length > 0) {
                            const rendered = await onRenderCommentPreviews(parsed.parts)
                            if (rendered.length > 0) {
                                previewUploads = rendered
                            }
                        }
                    } catch {
                        // Never block comment submission if preview rendering fails
                    }
                }
                await CommentClient.addComment(productId, issueId, { text: serialized, action }, previewUploads)
                setComposerBody('')
                setReplyTo(undefined)
                setComposerPartAttachments([])
                setComposerFileAttachments([])
                setComposerSessionCounter(c => c + 1)
                setContextComment?.(undefined as unknown as CommentRead)
                setComposerExpanded(false)
            } catch (err) {
                console.error(err)
                setNoticeDialog({
                    title: 'Send failed',
                    message: 'Could not post comment. Please try again.',
                    tone: 'error'
                })
            } finally {
                setSubmitting(false)
            }
        }, [
            canComment,
            composerBody,
            composerFileAttachments,
            composerPartAttachments,
            composerUploading,
            issueId,
            productId,
            replyTo,
            setContextComment,
            submitting
        ])

        const resolvedNow = now ?? Date.now()
        const threadNodes: React.ReactNode[] = []
        let lastDayKey = ''

        for (const comment of comments || []) {
            const { dayKey, label } = formatDateSeparatorLabel(comment.created, resolvedNow)
            if (dayKey !== lastDayKey) {
                lastDayKey = dayKey
                threadNodes.push(
                    <div key={`date-${dayKey}`} className='chat-date-separator timeline-item' role='separator' aria-label={label}>
                        <div className='timeline-rail' aria-hidden='true'>
                            <span className='timeline-date-dot'/>
                        </div>
                        <div className='chat-date-separator-body'>
                            <span className='chat-date-pill'>{label}</span>
                        </div>
                    </div>
                )
            }

            const externalTarget = dragGhost && dragGhost.targetId === comment.commentId && (dragGhost.targetKind === 'editor' || dragGhost.targetKind === 'dropzone')
                ? dragGhost.targetKind
                : null

            threadNodes.push(
                <CommentView
                    key={comment.commentId}
                    productId={productId}
                    issueId={issueId}
                    commentId={comment.commentId}
                    comment={comment}
                    authorName={authorNamesById?.[comment.userId]}
                    members={members}
                    issueAuthorId={issue?.userId}
                    activeVersionId={activeVersionId}
                    activeVersionLabel={activeVersionLabel}
                    availableParts={availableParts}
                    partReferenceDragMode={partReferenceDragMode}
                    onTogglePartReferenceDragMode={onTogglePartReferenceDragMode}
                    hoveredCitation={hoveredCitation}
                    flashedCitation={flashedCitation}
                    onReply={canComment ? handleReply : undefined}
                    onCite={canComment ? handleCite : undefined}
                    onCitationHover={setHoveredCitation}
                    onCitationClick={handleCitationClick}
                    onOverPart={onOverPart}
                    onOutPart={onOutPart}
                    onClickPart={onClickPart}
                    onHoverPartOption={onHoverPartOption}
                    onRegisterEditorHandle={registerEditorHandle}
                    onRegisterAttachmentAdder={registerAttachmentAdder}
                    onEditPartsChange={handleEditPartsChange}
                    externalDropTarget={externalTarget}
                />
            )
        }

        const hasDraft = Boolean(
            composerBody.trim() ||
            replyTo ||
            composerPartAttachments.length > 0 ||
            composerFileAttachments.length > 0
        )

        const isDockExternalDragOver = Boolean(
            dragGhost &&
            dragGhost.targetId === '__new__' &&
            (dragGhost.targetKind === 'dock' || dragGhost.targetKind === 'dropzone')
        )
        const isEditorExternalDragOver = Boolean(
            dragGhost &&
            dragGhost.targetId === '__new__' &&
            dragGhost.targetKind === 'editor'
        )
        const isTrayExternalDragOver = Boolean(
            dragGhost &&
            dragGhost.targetId === '__new__' &&
            dragGhost.targetKind === 'dropzone'
        )

        const isOpenIssue = !issue || issue.state === 'open'

        return (
            <div className='widget issue_thread issue-thread-workspace'>
                <div className={`chat-thread-list ${!canComment ? 'is-readonly' : ''}`} aria-label='Issue discussion thread'>
                    {threadNodes.length > 0 ? threadNodes : (
                        <div className='chat-thread-empty'>
                            No comments yet. Start the discussion below or click a 3D part to reference it.
                        </div>
                    )}
                </div>

                <div
                    className={`issue-composer-dock ${composerExpanded ? 'is-expanded' : 'is-collapsed'} ${!canComment ? 'is-locked' : ''} ${composerDropHover || isDockExternalDragOver ? 'is-drag-over' : ''}`}
                    data-caddrive-composer-dock='true'
                    data-caddrive-attachment-dropzone={!composerExpanded ? 'true' : undefined}
                    data-editor-target='__new__'
                    onDragOver={e => {
                        const dt = e.dataTransfer
                        if (dt && (dt.types.includes(CADDRIVE_PART_MIME) || dt.types.includes(CADDRIVE_REF_MIME) || dt.types.includes('Files'))) {
                            e.preventDefault()
                            setComposerDropHover(true)
                        }
                    }}
                    onDragLeave={e => {
                        if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget as Node | null)) {
                            setComposerDropHover(false)
                        }
                    }}
                    onDrop={e => { void handleComposerDrop(e) }}
                >
                    <input
                        ref={quickFileInputRef}
                        type='file'
                        multiple
                        hidden
                        onChange={e => {
                            const list = e.currentTarget.files
                            const files = list ? Array.from(list) : []
                            e.currentTarget.value = ''
                            if (files.length > 0) {
                                void handleQuickUploadFiles(files)
                            }
                        }}
                    />

                    {canComment && contextUser ? (
                        <div className='timeline-rail is-composer-rail'>
                            <div className='chat-avatar'>
                                <a href={`/users/${contextUser.userId}`}>
                                    <ProductUserPicture userId={contextUser.userId} productId={productId}/>
                                </a>
                            </div>
                        </div>
                    ) : null}

                    <div className='composer-card-wrap'>
                        <div className='composer-card'>
                            {canComment ? (
                                <div className='composer-card-head'>
                                    <span className='composer-card-title'>Add a comment</span>
                                    {!composerExpanded && hasDraft ? (
                                        <span className='composer-draft-pill'>Draft</span>
                                    ) : null}
                                </div>
                            ) : null}

                            <div className='composer-card-body'>
                                {!composerExpanded ? (
                                    <div className='composer-collapsed-bar'>
                                        {canComment ? (
                                            <>
                                                <button
                                                    type='button'
                                                    className='composer-collapsed-trigger'
                                                    onClick={() => {
                                                        setContextComment?.(undefined as unknown as CommentRead)
                                                        pendingActionsRef.current.push({ kind: 'focus' })
                                                        setComposerExpanded(true)
                                                    }}
                                                    onFocus={() => setContextComment?.(undefined as unknown as CommentRead)}
                                                >
                                                    <span className='composer-collapsed-placeholder'>Write a comment...</span>
                                                    {hasDraft ? <span className='composer-draft-pill'>Draft</span> : null}
                                                </button>
                                                <div className='composer-collapsed-actions'>
                                                    <button
                                                        type='button'
                                                        className='composer-quick-btn'
                                                        title='Attach file or image'
                                                        aria-label='Attach file'
                                                        disabled={composerUploading}
                                                        onClick={() => quickFileInputRef.current?.click()}
                                                    >
                                                        <PaperclipIcon size={15}/>
                                                        <span>Attach</span>
                                                    </button>
                                                    <button
                                                        type='button'
                                                        className='composer-quick-btn'
                                                        title='Open editor to pick a 3D part'
                                                        aria-label='Pick 3D part'
                                                        onClick={() => {
                                                            setContextComment?.(undefined as unknown as CommentRead)
                                                            pendingActionsRef.current.push({ kind: 'focus' })
                                                            setComposerExpanded(true)
                                                        }}
                                                    >
                                                        <PartIcon size={15}/>
                                                        <span>Part</span>
                                                    </button>
                                                </div>
                                            </>
                                        ) : (
                                            <div className='composer-locked-bar'>
                                                {!contextUser ? (
                                                    <>
                                                        <span>Sign in to write a comment or attach 3D parts.</span>
                                                        <Link to={authTo} className='composer-auth-link'>Sign in</Link>
                                                    </>
                                                ) : (
                                                    <span>Project member role required to comment.</span>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                ) : (
                                    <div className='composer-expanded-panel'>
                                        {replyTo ? (
                                            <div className='composer-reply-bar'>
                                                <div className='composer-reply-bar-accent' aria-hidden='true'/>
                                                <div className='composer-reply-bar-content'>
                                                    <div className='composer-reply-bar-title'>
                                                        Replying to <strong>{replyTo.author || 'Comment'}</strong>
                                                        {replyTo.type !== 'comment' ? (
                                                            <span className='composer-reply-target-pill'>
                                                                {formatCommentCitationTargetLabel(replyTo)}
                                                            </span>
                                                        ) : null}
                                                    </div>
                                                    {replyTo.excerpt ? (
                                                        <div className='composer-reply-bar-excerpt'>{replyTo.excerpt}</div>
                                                    ) : null}
                                                </div>
                                                <button
                                                    type='button'
                                                    className='composer-reply-clear'
                                                    aria-label='Cancel reply'
                                                    onClick={() => setReplyTo(undefined)}
                                                >
                                                    <CloseIcon size={13}/>
                                                </button>
                                            </div>
                                        ) : null}

                                        <div className={isEditorExternalDragOver ? 'is-external-drop-active' : undefined}>
                                            <WysiwygCommentEditor
                                                ref={composerEditorRef}
                                                productId={productId}
                                                editorSessionKey={`new-${composerSessionCounter}`}
                                                initialBodyMarkdown={composerBody}
                                                editorTargetId='__new__'
                                                activeVersionId={activeVersionId}
                                                activeVersionLabel={activeVersionLabel}
                                                disabled={!canComment || submitting}
                                                placeholder='Write a comment...'
                                                availableParts={availableParts}
                                                partReferenceDragMode={partReferenceDragMode}
                                                onTogglePartReferenceDragMode={onTogglePartReferenceDragMode}
                                                onChangeBodyMarkdown={setComposerBody}
                                                onAddPartAttachment={addComposerPartAttachment}
                                                onAddFileAttachment={addComposerFileAttachment}
                                                onHoverPartOption={onHoverPartOption}
                                                onUploadingChange={setComposerUploading}
                                                onError={(title, message) => setNoticeDialog({ title, message, tone: 'error' })}
                                                onSubmitShortcut={() => { void handleSubmitComment('none') }}
                                                onFocusEditor={() => setContextComment?.(undefined as unknown as CommentRead)}
                                                defaultPartInsertMode={dropDefaultMode}
                                            />
                                        </div>

                                        <div
                                            className={`composer-attachments-tray ${composerDropHover || isTrayExternalDragOver ? 'is-drag-over' : ''}`}
                                            data-caddrive-attachment-dropzone='true'
                                            data-editor-target='__new__'
                                            onDragOver={e => {
                                                const dt = e.dataTransfer
                                                if (dt && (dt.types.includes(CADDRIVE_PART_MIME) || dt.types.includes('Files'))) {
                                                    e.preventDefault()
                                                    setComposerDropHover(true)
                                                }
                                            }}
                                            onDragLeave={e => {
                                                if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget as Node | null)) {
                                                    setComposerDropHover(false)
                                                }
                                            }}
                                            onDrop={e => { void handleComposerDrop(e) }}
                                        >
                                            <div className='composer-tray-head'>
                                                <span className='composer-tray-hint'>
                                                    Drop 3D parts or files here
                                                </span>
                                                <SignatureTabs
                                                    mode='filter'
                                                    variant='segmented'
                                                    size='sm'
                                                    overflow='stretch'
                                                    ariaLabel='Drop mode toggle'
                                                    idPrefix='composer-drop-mode'
                                                    className='composer-drop-mode-switch'
                                                    items={[
                                                        { id: 'inline', label: 'Inline' },
                                                        { id: 'attachment', label: 'Attach' }
                                                    ]}
                                                    activeId={dropDefaultMode}
                                                    onChange={id => setDropDefaultMode(id as 'attachment' | 'inline')}
                                                />
                                            </div>

                                            {composerPartAttachments.length > 0 || composerFileAttachments.length > 0 ? (
                                                <div className='composer-attachments-list'>
                                                    {composerPartAttachments.map((part, idx) => (
                                                        <span
                                                            key={`new-part-${part.versionId}-${part.objectPath}-${idx}`}
                                                            className='composer-attachment-pill chat-part-chip'
                                                        >
                                                            <a
                                                                href={formatPartHref(part)}
                                                                className='composer-attachment-link'
                                                                onMouseEnter={e => onOverPart?.(e, part)}
                                                                onMouseLeave={e => onOutPart?.(e, part)}
                                                                onClick={e => onClickPart?.(e, part)}
                                                            >
                                                                <PartIcon size={12}/>
                                                                <span>{part.objectName || 'Part'}</span>
                                                            </a>
                                                            <button
                                                                type='button'
                                                                className='chat-edit-chip-move'
                                                                title='Move inline into comment text'
                                                                onClick={() => handleMovePartInline(part, idx)}
                                                            >
                                                                Inline
                                                            </button>
                                                            <button
                                                                type='button'
                                                                className='chat-edit-chip-remove'
                                                                aria-label={`Remove ${part.objectName || 'part'}`}
                                                                onClick={() => setComposerPartAttachments(prev => prev.filter((_, i) => i !== idx))}
                                                            >
                                                                ×
                                                            </button>
                                                        </span>
                                                    ))}
                                                    {composerFileAttachments.map((file, idx) => (
                                                        <span
                                                            key={`new-file-${file.attachmentId}-${idx}`}
                                                            className='composer-attachment-pill chat-file-chip'
                                                        >
                                                            <PaperclipIcon size={12}/>
                                                            <span className='composer-attachment-name'>{file.name}</span>
                                                            <button
                                                                type='button'
                                                                className='chat-edit-chip-remove'
                                                                aria-label={`Remove ${file.name}`}
                                                                onClick={() => setComposerFileAttachments(prev => prev.filter((_, i) => i !== idx))}
                                                            >
                                                                ×
                                                            </button>
                                                        </span>
                                                    ))}
                                                </div>
                                            ) : null}
                                        </div>

                                        <div className='composer-footer'>
                                            <div className='composer-footer-left'>
                                                <button
                                                    type='button'
                                                    className='composer-btn composer-btn-ghost'
                                                    disabled={submitting}
                                                    onClick={() => setComposerExpanded(false)}
                                                >
                                                    <ChevronDownIcon size={14}/>
                                                    <span>Collapse</span>
                                                </button>
                                                <span className='composer-shortcut-hint'>Ctrl+Enter to send</span>
                                            </div>
                                            <div className='composer-footer-right'>
                                                <button
                                                    type='button'
                                                    className='composer-btn composer-btn-primary'
                                                    disabled={!canComment || submitting || composerUploading}
                                                    onClick={() => { void handleSubmitComment('none') }}
                                                >
                                                    <SendIcon size={13}/>
                                                    <span>{submitting ? 'Sending…' : 'Send'}</span>
                                                </button>
                                                {isOpenIssue ? (
                                                    <button
                                                        type='button'
                                                        className='composer-btn composer-btn-close'
                                                        disabled={!canComment || submitting || composerUploading}
                                                        onClick={() => { void handleSubmitComment('close') }}
                                                    >
                                                        <span>Send + Close</span>
                                                    </button>
                                                ) : (
                                                    <button
                                                        type='button'
                                                        className='composer-btn composer-btn-reopen'
                                                        disabled={!canComment || submitting || composerUploading}
                                                        onClick={() => { void handleSubmitComment('reopen') }}
                                                    >
                                                        <span>Send + Reopen</span>
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                </div>

                {dragGhost ? (
                    <div
                        className='caddrive-drag-ghost-pill'
                        style={{ transform: `translate3d(${dragGhost.x}px, ${dragGhost.y}px, 0)` }}
                        aria-hidden='true'
                    >
                        <PartIcon size={13}/>
                        <span>{dragGhost.label}</span>
                    </div>
                ) : null}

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
)

IssueThreadWorkspace.displayName = 'IssueThreadWorkspace'
