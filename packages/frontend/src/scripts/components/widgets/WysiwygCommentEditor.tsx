import * as React from 'react'

import { AttachmentClient } from 'productboard-client'

import {
    AttachmentRef,
    CADDRIVE_PART_MIME,
    CADDRIVE_REF_MIME,
    CommentCitationRef,
    ModelPartOption,
    Part,
    domToCommentContent,
    escapeHtml,
    isImageFileName,
    markdownToEditorHtml,
    renderCitationBadgeHtml,
    renderPartBadgeHtml,
    sanitizeHref,
    sanitizePastedHtml
} from '../../functions/commentContent'
import {
    BoldIcon,
    CloseIcon,
    CodeIcon,
    ItalicIcon,
    LinkIcon,
    ListBulletIcon,
    ListOrderedIcon,
    PaperclipIcon,
    PartIcon,
    QuoteIcon,
    SearchIcon
} from '../icons/EditorIcons'
import { SignatureTabs } from '../tabs/SignatureTabs'

export interface WysiwygCommentEditorHandle {
    insertPartBadge: (part: Part, atPoint?: { x: number; y: number }) => void
    insertCitationBadge: (citation: CommentCitationRef, atPoint?: { x: number; y: number }) => void
    focus: () => void
    getMarkdown: () => string
}

export interface WysiwygCommentEditorProps {
    productId: string
    editorSessionKey: string
    initialBodyMarkdown: string
    editorTargetId?: string
    activeVersionId?: string
    activeVersionLabel?: string
    disabled?: boolean
    placeholder?: string
    availableParts?: ModelPartOption[]
    partReferenceDragMode?: boolean
    onTogglePartReferenceDragMode?: () => void
    onChangeBodyMarkdown: (markdown: string) => void
    onAddPartAttachment?: (part: Part) => void
    onAddFileAttachment?: (attachment: AttachmentRef) => void
    onHoverPartOption?: (option: ModelPartOption | null) => void
    onUploadingChange?: (uploading: boolean) => void
    onError?: (title: string, message: string) => void
    onSubmitShortcut?: () => void
    onFocusEditor?: () => void
    defaultPartInsertMode?: 'inline' | 'attachment'
}

interface CaretPositionLike {
    offsetNode: Node
    offset: number
}

interface DocumentWithCaretApis {
    caretRangeFromPoint?: (x: number, y: number) => Range | null
    caretPositionFromPoint?: (x: number, y: number) => CaretPositionLike | null
}

function getCaretRangeFromPoint(root: HTMLElement, x: number, y: number): Range | null {
    if (typeof document === 'undefined') {
        return null
    }
    const doc = document as DocumentWithCaretApis
    if (typeof doc.caretRangeFromPoint === 'function') {
        const range = doc.caretRangeFromPoint(x, y)
        if (range && root.contains(range.commonAncestorContainer)) {
            return range
        }
    }
    if (typeof doc.caretPositionFromPoint === 'function') {
        const pos = doc.caretPositionFromPoint(x, y)
        if (pos && root.contains(pos.offsetNode)) {
            const range = document.createRange()
            range.setStart(pos.offsetNode, pos.offset)
            range.collapse(true)
            return range
        }
    }
    return null
}

function normalizeLinkUrl(rawUrl: string): string {
    const trimmed = rawUrl.trim()
    if (!trimmed) {
        return ''
    }
    if (
        trimmed.startsWith('/') ||
        trimmed.startsWith('#') ||
        trimmed.startsWith('./') ||
        trimmed.startsWith('../') ||
        /^(https?:|mailto:)/i.test(trimmed)
    ) {
        return sanitizeHref(trimmed)
    }
    return sanitizeHref(`https://${trimmed}`)
}

function createFragmentFromHtml(html: string): DocumentFragment {
    const template = document.createElement('template')
    template.innerHTML = html
    return template.content
}

function findAncestorTag(node: Node | null, root: HTMLElement, tagNames: string[]): HTMLElement | null {
    let cur: Node | null = node
    while (cur && cur !== root) {
        if (cur.nodeType === 1) {
            const el = cur as HTMLElement
            if (tagNames.includes(el.tagName.toLowerCase())) {
                return el
            }
        }
        cur = cur.parentNode
    }
    return null
}

export const WysiwygCommentEditor = React.forwardRef<WysiwygCommentEditorHandle, WysiwygCommentEditorProps>(
    (props, ref) => {
        const {
            productId,
            editorSessionKey,
            initialBodyMarkdown,
            editorTargetId = '__new__',
            activeVersionId,
            activeVersionLabel,
            disabled = false,
            placeholder = 'Write a comment... Use toolbar or drop 3D parts & files here.',
            availableParts = [],
            partReferenceDragMode = false,
            onTogglePartReferenceDragMode,
            onChangeBodyMarkdown,
            onAddPartAttachment,
            onAddFileAttachment,
            onHoverPartOption,
            onUploadingChange,
            onError,
            onSubmitShortcut,
            onFocusEditor,
            defaultPartInsertMode = 'inline'
        } = props

        const editorRef = React.useRef<HTMLDivElement | null>(null)
        const fileInputRef = React.useRef<HTMLInputElement | null>(null)
        const savedRangeRef = React.useRef<Range | null>(null)
        const sessionSnapshotRef = React.useRef<{ key: string; htmlObj: { __html: string } } | null>(null)
        const uploadDepthRef = React.useRef(0)

        if (!sessionSnapshotRef.current || sessionSnapshotRef.current.key !== editorSessionKey) {
            sessionSnapshotRef.current = {
                key: editorSessionKey,
                htmlObj: { __html: markdownToEditorHtml(initialBodyMarkdown) }
            }
        }

        const [uploading, setUploading] = React.useState(false)
        const [dragOver, setDragOver] = React.useState(false)
        const [isEmpty, setIsEmpty] = React.useState(() => initialBodyMarkdown.trim().length === 0)
        const [linkPopoverOpen, setLinkPopoverOpen] = React.useState(false)
        const [linkUrl, setLinkUrl] = React.useState('')
        const [linkLabel, setLinkLabel] = React.useState('')
        const [partPickerOpen, setPartPickerOpen] = React.useState(false)
        const [partQuery, setPartQuery] = React.useState('')
        const [partInsertMode, setPartInsertMode] = React.useState<'inline' | 'attachment'>(defaultPartInsertMode)

        const isDisabled = disabled || uploading

        const updateUploading = React.useCallback((delta: number) => {
            uploadDepthRef.current = Math.max(0, uploadDepthRef.current + delta)
            const next = uploadDepthRef.current > 0
            setUploading(next)
            onUploadingChange?.(next)
        }, [onUploadingChange])

        const syncContent = React.useCallback(() => {
            const el = editorRef.current
            if (!el) {
                return ''
            }
            const md = domToCommentContent(el)
            setIsEmpty(md.trim().length === 0)
            onChangeBodyMarkdown(md)
            return md
        }, [onChangeBodyMarkdown])

        const saveSelection = React.useCallback(() => {
            const el = editorRef.current
            if (!el || typeof window === 'undefined') {
                return
            }
            const sel = window.getSelection()
            if (!sel || sel.rangeCount === 0) {
                return
            }
            const range = sel.getRangeAt(0)
            if (el.contains(range.commonAncestorContainer)) {
                savedRangeRef.current = range.cloneRange()
            }
        }, [])

        const ensureDefaultBlock = React.useCallback((el: HTMLElement): HTMLElement => {
            if (!el.firstChild) {
                const p = document.createElement('p')
                p.appendChild(document.createElement('br'))
                el.appendChild(p)
                return p
            }
            return el
        }, [])

        const placeCaretAtEnd = React.useCallback((el: HTMLElement) => {
            if (typeof window === 'undefined' || typeof document === 'undefined') {
                return
            }
            const target = ensureDefaultBlock(el)
            const range = document.createRange()
            const lastChild = target.lastChild
            if (lastChild && lastChild.nodeName.toLowerCase() === 'p') {
                range.selectNodeContents(lastChild)
                range.collapse(false)
            } else {
                range.selectNodeContents(target)
                range.collapse(false)
            }
            const sel = window.getSelection()
            if (sel) {
                sel.removeAllRanges()
                sel.addRange(range)
            }
            savedRangeRef.current = range.cloneRange()
        }, [ensureDefaultBlock])

        const restoreSelection = React.useCallback((atPoint?: { x: number; y: number }) => {
            const el = editorRef.current
            if (!el || typeof window === 'undefined') {
                return null
            }
            el.focus()
            if (atPoint) {
                const pointRange = getCaretRangeFromPoint(el, atPoint.x, atPoint.y)
                if (pointRange) {
                    const sel = window.getSelection()
                    if (sel) {
                        sel.removeAllRanges()
                        sel.addRange(pointRange)
                    }
                    savedRangeRef.current = pointRange.cloneRange()
                    return pointRange
                }
            }
            const sel = window.getSelection()
            if (savedRangeRef.current && el.contains(savedRangeRef.current.commonAncestorContainer)) {
                if (sel) {
                    sel.removeAllRanges()
                    sel.addRange(savedRangeRef.current)
                }
                return savedRangeRef.current
            }
            placeCaretAtEnd(el)
            return savedRangeRef.current
        }, [placeCaretAtEnd])

        const insertHtmlAtSelection = React.useCallback((
            html: string,
            atPoint?: { x: number; y: number },
            appendTrailingSpace = false
        ) => {
            const el = editorRef.current
            if (!el || typeof document === 'undefined' || typeof window === 'undefined') {
                return
            }
            const range = restoreSelection(atPoint)
            if (!range) {
                return
            }
            // If caret is inside an empty placeholder <p><br></p>, clear the trailing <br>
            const pParent = findAncestorTag(range.startContainer, el, ['p'])
            if (pParent && pParent.childNodes.length === 1 && pParent.firstChild?.nodeName.toLowerCase() === 'br') {
                pParent.innerHTML = ''
                range.setStart(pParent, 0)
                range.collapse(true)
            }

            range.deleteContents()
            const frag = createFragmentFromHtml(appendTrailingSpace ? `${html}&#8203;` : html)
            const lastInserted = frag.lastChild
            range.insertNode(frag)

            if (lastInserted) {
                const nextRange = document.createRange()
                nextRange.setStartAfter(lastInserted)
                nextRange.collapse(true)
                const sel = window.getSelection()
                if (sel) {
                    sel.removeAllRanges()
                    sel.addRange(nextRange)
                }
                savedRangeRef.current = nextRange.cloneRange()
            }
            syncContent()
        }, [restoreSelection, syncContent])

        const insertPartBadge = React.useCallback((part: Part, atPoint?: { x: number; y: number }) => {
            insertHtmlAtSelection(renderPartBadgeHtml(part), atPoint, true)
        }, [insertHtmlAtSelection])

        const insertCitationBadge = React.useCallback((citation: CommentCitationRef, atPoint?: { x: number; y: number }) => {
            insertHtmlAtSelection(renderCitationBadgeHtml(citation), atPoint, true)
        }, [insertHtmlAtSelection])

        React.useImperativeHandle(ref, () => ({
            insertPartBadge,
            insertCitationBadge,
            focus: () => {
                const el = editorRef.current
                if (el) {
                    restoreSelection()
                }
            },
            getMarkdown: () => domToCommentContent(editorRef.current)
        }), [insertCitationBadge, insertPartBadge, restoreSelection])

        // Reset saved selection & hydrate attachment image previews whenever session changes
        React.useEffect(() => {
            savedRangeRef.current = null
            setLinkPopoverOpen(false)
            setPartPickerOpen(false)
            setIsEmpty(initialBodyMarkdown.trim().length === 0)

            const el = editorRef.current
            if (!el) {
                return undefined
            }
            let active = true
            const imgs = Array.from(el.querySelectorAll('img[data-caddrive-attachment]'))
            for (const node of imgs) {
                const img = node as HTMLImageElement
                const rawAttr = img.getAttribute('data-caddrive-attachment')
                if (!rawAttr) {
                    continue
                }
                try {
                    const parsed = JSON.parse(rawAttr) as Partial<AttachmentRef>
                    if (!parsed.productId || !parsed.attachmentId || !parsed.name) {
                        continue
                    }
                    void AttachmentClient.getAttachmentUrl(parsed.productId, parsed.attachmentId, parsed.name)
                        .then(url => {
                            if (active && url) {
                                img.src = url
                            }
                        })
                        .catch(() => {
                            // Keep placeholder if attachment url fetch fails
                        })
                } catch {
                    // Ignore malformed attachment attribute
                }
            }
            return () => {
                active = false
            }
        }, [editorSessionKey, initialBodyMarkdown])

        const applyExecCommand = React.useCallback((command: string, value?: string) => {
            if (isDisabled || typeof document === 'undefined') {
                return
            }
            restoreSelection()
            if (typeof document.execCommand === 'function') {
                document.execCommand(command, false, value)
            }
            saveSelection()
            syncContent()
        }, [isDisabled, restoreSelection, saveSelection, syncContent])

        const applyInlineCode = React.useCallback(() => {
            if (isDisabled || typeof document === 'undefined' || typeof window === 'undefined') {
                return
            }
            const el = editorRef.current
            if (!el) {
                return
            }
            const range = restoreSelection()
            if (!range) {
                return
            }
            const existingCode = findAncestorTag(range.commonAncestorContainer, el, ['code'])
            if (existingCode && existingCode.parentNode) {
                const textNode = document.createTextNode(existingCode.textContent || '')
                existingCode.parentNode.replaceChild(textNode, existingCode)
                const nextRange = document.createRange()
                nextRange.setStartAfter(textNode)
                nextRange.collapse(true)
                const sel = window.getSelection()
                if (sel) {
                    sel.removeAllRanges()
                    sel.addRange(nextRange)
                }
                savedRangeRef.current = nextRange.cloneRange()
                syncContent()
                return
            }

            const selectedText = range.toString()
            if (selectedText.includes('\n')) {
                insertHtmlAtSelection(`<pre><code>${escapeHtml(selectedText)}</code></pre>`)
                return
            }
            if (selectedText) {
                insertHtmlAtSelection(`<code>${escapeHtml(selectedText)}</code>&#8203;`)
            } else {
                const codeEl = document.createElement('code')
                const zw = document.createTextNode('\u200B')
                codeEl.appendChild(zw)
                range.insertNode(codeEl)
                const nextRange = document.createRange()
                nextRange.setStart(zw, 1)
                nextRange.collapse(true)
                const sel = window.getSelection()
                if (sel) {
                    sel.removeAllRanges()
                    sel.addRange(nextRange)
                }
                savedRangeRef.current = nextRange.cloneRange()
                syncContent()
            }
        }, [insertHtmlAtSelection, isDisabled, restoreSelection, syncContent])

        const applyBlockquote = React.useCallback(() => {
            if (isDisabled || typeof document === 'undefined') {
                return
            }
            const el = editorRef.current
            if (!el) {
                return
            }
            const range = restoreSelection()
            if (!range) {
                return
            }
            const existingQuote = findAncestorTag(range.commonAncestorContainer, el, ['blockquote'])
            if (typeof document.execCommand === 'function') {
                document.execCommand('formatBlock', false, existingQuote ? 'p' : 'blockquote')
            }
            saveSelection()
            syncContent()
        }, [isDisabled, restoreSelection, saveSelection, syncContent])

        const openLinkPopover = React.useCallback(() => {
            if (isDisabled) {
                return
            }
            saveSelection()
            const selectedText = savedRangeRef.current ? savedRangeRef.current.toString().trim() : ''
            setLinkLabel(selectedText)
            setLinkUrl('')
            setPartPickerOpen(false)
            setLinkPopoverOpen(prev => !prev)
        }, [isDisabled, saveSelection])

        const handleApplyLink = React.useCallback((event: React.FormEvent) => {
            event.preventDefault()
            const safeHref = normalizeLinkUrl(linkUrl)
            if (!safeHref) {
                onError?.('Invalid link URL', 'Enter a valid http(s), mailto, or relative path URL.')
                return
            }
            const label = linkLabel.trim() || safeHref
            setLinkPopoverOpen(false)
            insertHtmlAtSelection(`<a href="${escapeHtml(safeHref)}">${escapeHtml(label)}</a>&#8203;`)
            setLinkUrl('')
            setLinkLabel('')
        }, [insertHtmlAtSelection, linkLabel, linkUrl, onError])

        const uploadFiles = React.useCallback(async (files: File[], atPoint?: { x: number; y: number }) => {
            if (!files.length || isDisabled) {
                return
            }
            updateUploading(1)
            try {
                for (const file of files) {
                    const name = file.name || `upload-${Date.now()}.png`
                    const type = file.type || 'application/octet-stream'
                    const created = await AttachmentClient.addAttachment(productId, { name, type }, file)
                    if (isImageFileName(name, type)) {
                        const previewUrl = await AttachmentClient.getAttachmentUrl(productId, created.attachmentId, name).catch(() => '')
                        const payload = escapeHtml(JSON.stringify({
                            productId,
                            attachmentId: created.attachmentId,
                            name
                        }))
                        const safeSrc = escapeHtml(previewUrl || '')
                        insertHtmlAtSelection(
                            `<img class="wysiwyg-inline-image" src="${safeSrc}" alt="${escapeHtml(name)}" data-caddrive-attachment="${payload}">`,
                            atPoint
                        )
                    } else {
                        onAddFileAttachment?.({
                            productId,
                            attachmentId: created.attachmentId,
                            name,
                            display: 'attachment',
                            kind: 'file'
                        })
                    }
                }
            } catch (err) {
                console.error(err)
                onError?.('Upload failed', 'Could not upload attachment!')
            } finally {
                updateUploading(-1)
            }
        }, [insertHtmlAtSelection, isDisabled, onAddFileAttachment, onError, productId, updateUploading])

        const handleFileInputChange = React.useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
            const list = event.currentTarget.files
            const files = list ? Array.from(list) : []
            event.currentTarget.value = ''
            if (files.length > 0) {
                void uploadFiles(files)
            }
        }, [uploadFiles])

        const handleDrop = React.useCallback((event: React.DragEvent<HTMLDivElement>) => {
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
            setDragOver(false)
            if (isDisabled) {
                return
            }
            const dropPoint = { x: event.clientX, y: event.clientY }
            if (hasPart) {
                try {
                    const parsed = JSON.parse(dt.getData(CADDRIVE_PART_MIME)) as Part
                    if (parsed && parsed.productId && parsed.versionId && parsed.objectPath) {
                        insertPartBadge({ ...parsed, display: 'inline' }, dropPoint)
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
                        insertCitationBadge(parsed, dropPoint)
                        return
                    }
                } catch {
                    // Ignore malformed citation payload
                }
            }
            if (hasFiles) {
                void uploadFiles(Array.from(dt.files), dropPoint)
            }
        }, [insertCitationBadge, insertPartBadge, isDisabled, uploadFiles])

        const handlePaste = React.useCallback((event: React.ClipboardEvent<HTMLDivElement>) => {
            if (isDisabled) {
                event.preventDefault()
                return
            }
            const clipboard = event.clipboardData
            if (!clipboard) {
                return
            }
            const files: File[] = []
            if (clipboard.files && clipboard.files.length > 0) {
                files.push(...Array.from(clipboard.files))
            } else if (clipboard.items) {
                for (let i = 0; i < clipboard.items.length; i++) {
                    const item = clipboard.items[i]
                    if (item.kind === 'file') {
                        const file = item.getAsFile()
                        if (file) {
                            files.push(file)
                        }
                    }
                }
            }
            if (files.length > 0) {
                event.preventDefault()
                void uploadFiles(files)
                return
            }
            const html = clipboard.getData('text/html')
            if (html) {
                event.preventDefault()
                const clean = sanitizePastedHtml(html)
                if (clean) {
                    insertHtmlAtSelection(clean)
                }
                return
            }
            const plain = clipboard.getData('text/plain')
            if (plain) {
                event.preventDefault()
                const formatted = escapeHtml(plain).replace(/\r\n?/g, '\n').replace(/\n/g, '<br>')
                insertHtmlAtSelection(formatted)
            }
        }, [insertHtmlAtSelection, isDisabled, uploadFiles])

        const handleEditorClick = React.useCallback((event: React.MouseEvent<HTMLDivElement>) => {
            const target = event.target as HTMLElement | null
            if (!target) {
                return
            }
            const removeBtn = target.closest('[data-badge-remove="true"]')
            if (removeBtn) {
                event.preventDefault()
                event.stopPropagation()
                const badge = removeBtn.closest('.wysiwyg-badge')
                if (badge && badge.parentNode) {
                    badge.parentNode.removeChild(badge)
                    syncContent()
                    saveSelection()
                }
                return
            }
            saveSelection()
        }, [saveSelection, syncContent])

        const handleKeyDown = React.useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
            if (isDisabled) {
                return
            }
            const isMod = event.ctrlKey || event.metaKey
            if (isMod && event.key.toLowerCase() === 'b') {
                event.preventDefault()
                applyExecCommand('bold')
                return
            }
            if (isMod && event.key.toLowerCase() === 'i') {
                event.preventDefault()
                applyExecCommand('italic')
                return
            }
            if (isMod && event.key.toLowerCase() === 'k') {
                event.preventDefault()
                openLinkPopover()
                return
            }
            if (isMod && event.key === 'Enter') {
                event.preventDefault()
                syncContent()
                onSubmitShortcut?.()
            }
        }, [applyExecCommand, isDisabled, onSubmitShortcut, openLinkPopover, syncContent])

        const filteredParts = React.useMemo(() => {
            const q = partQuery.trim().toLowerCase()
            if (!q) {
                return availableParts.slice(0, 40)
            }
            return availableParts
                .filter(opt =>
                    opt.displayName.toLowerCase().includes(q)
                    || opt.rawName.toLowerCase().includes(q)
                    || (opt.contextLabel ? opt.contextLabel.toLowerCase().includes(q) : false)
                )
                .slice(0, 40)
        }, [availableParts, partQuery])

        const handleSelectPartOption = React.useCallback((option: ModelPartOption) => {
            if (!activeVersionId) {
                onError?.('No 3D version selected', 'Load or select a 3D model version to reference a part.')
                return
            }
            const part: Part = {
                productId,
                versionId: activeVersionId,
                objectPath: option.objectPath,
                objectName: option.displayName,
                display: partInsertMode,
                ...(activeVersionLabel ? { versionLabel: activeVersionLabel } : {})
            }
            onHoverPartOption?.(null)
            setPartPickerOpen(false)
            if (partInsertMode === 'attachment' && onAddPartAttachment) {
                onAddPartAttachment(part)
            } else {
                insertPartBadge(part)
            }
        }, [
            activeVersionId,
            activeVersionLabel,
            insertPartBadge,
            onAddPartAttachment,
            onError,
            onHoverPartOption,
            partInsertMode,
            productId
        ])

        return (
            <div
                className={`wysiwyg-editor ${dragOver ? 'is-drag-over' : ''} ${isDisabled ? 'is-disabled' : ''}`}
                data-caddrive-wysiwyg-editor='true'
                data-editor-target={editorTargetId}
            >
                <div className='wysiwyg-toolbar' role='toolbar' aria-label='Comment formatting toolbar'>
                    <div className='wysiwyg-toolbar-group'>
                        <button
                            type='button'
                            className='wysiwyg-tool-btn'
                            title='Bold (Ctrl+B)'
                            aria-label='Bold'
                            disabled={isDisabled}
                            onMouseDown={e => e.preventDefault()}
                            onClick={() => applyExecCommand('bold')}
                        >
                            <BoldIcon size={14}/>
                        </button>
                        <button
                            type='button'
                            className='wysiwyg-tool-btn'
                            title='Italic (Ctrl+I)'
                            aria-label='Italic'
                            disabled={isDisabled}
                            onMouseDown={e => e.preventDefault()}
                            onClick={() => applyExecCommand('italic')}
                        >
                            <ItalicIcon size={14}/>
                        </button>
                        <button
                            type='button'
                            className='wysiwyg-tool-btn'
                            title='Code'
                            aria-label='Inline code'
                            disabled={isDisabled}
                            onMouseDown={e => e.preventDefault()}
                            onClick={applyInlineCode}
                        >
                            <CodeIcon size={14}/>
                        </button>
                        <button
                            type='button'
                            className='wysiwyg-tool-btn'
                            title='Bullet list'
                            aria-label='Bullet list'
                            disabled={isDisabled}
                            onMouseDown={e => e.preventDefault()}
                            onClick={() => applyExecCommand('insertUnorderedList')}
                        >
                            <ListBulletIcon size={14}/>
                        </button>
                        <button
                            type='button'
                            className='wysiwyg-tool-btn'
                            title='Numbered list'
                            aria-label='Numbered list'
                            disabled={isDisabled}
                            onMouseDown={e => e.preventDefault()}
                            onClick={() => applyExecCommand('insertOrderedList')}
                        >
                            <ListOrderedIcon size={14}/>
                        </button>
                        <button
                            type='button'
                            className='wysiwyg-tool-btn'
                            title='Blockquote'
                            aria-label='Quote'
                            disabled={isDisabled}
                            onMouseDown={e => e.preventDefault()}
                            onClick={applyBlockquote}
                        >
                            <QuoteIcon size={14}/>
                        </button>
                        <button
                            type='button'
                            className={`wysiwyg-tool-btn ${linkPopoverOpen ? 'is-active' : ''}`}
                            title='Insert link (Ctrl+K)'
                            aria-label='Insert link'
                            aria-expanded={linkPopoverOpen}
                            disabled={isDisabled}
                            onMouseDown={e => e.preventDefault()}
                            onClick={openLinkPopover}
                        >
                            <LinkIcon size={14}/>
                        </button>
                    </div>

                    <span className='wysiwyg-toolbar-divider' aria-hidden='true'/>

                    <div className='wysiwyg-toolbar-group'>
                        <button
                            type='button'
                            className='wysiwyg-tool-btn wysiwyg-tool-btn-labeled'
                            title='Attach image or file'
                            aria-label='Attach file'
                            disabled={isDisabled}
                            onMouseDown={e => e.preventDefault()}
                            onClick={() => fileInputRef.current?.click()}
                        >
                            <PaperclipIcon size={14}/>
                            <span>Attach</span>
                        </button>
                        <input
                            ref={fileInputRef}
                            type='file'
                            multiple
                            hidden
                            onChange={handleFileInputChange}
                        />

                        <button
                            type='button'
                            className={`wysiwyg-tool-btn wysiwyg-tool-btn-labeled ${partPickerOpen ? 'is-active' : ''}`}
                            title='Insert or attach a 3D part reference'
                            aria-label='Pick 3D part'
                            aria-expanded={partPickerOpen}
                            disabled={isDisabled}
                            onMouseDown={e => e.preventDefault()}
                            onClick={() => {
                                saveSelection()
                                setLinkPopoverOpen(false)
                                setPartPickerOpen(prev => !prev)
                            }}
                        >
                            <PartIcon size={14}/>
                            <span>Part</span>
                        </button>

                        {onTogglePartReferenceDragMode ? (
                            <button
                                type='button'
                                className={`wysiwyg-tool-btn wysiwyg-tool-btn-labeled ${partReferenceDragMode ? 'is-active' : ''}`}
                                title='Toggle 3D drag-to-comment mode (or hold Shift while dragging parts)'
                                aria-label='Drag 3D parts'
                                aria-pressed={partReferenceDragMode}
                                disabled={isDisabled}
                                onMouseDown={e => e.preventDefault()}
                                onClick={onTogglePartReferenceDragMode}
                            >
                                <span>Drag 3D</span>
                            </button>
                        ) : null}
                    </div>

                    {uploading ? <span className='wysiwyg-upload-pill'>Uploading…</span> : null}
                </div>

                {linkPopoverOpen ? (
                    <form className='wysiwyg-popover wysiwyg-link-popover' onSubmit={handleApplyLink}>
                        <div className='wysiwyg-popover-row'>
                            <input
                                type='text'
                                className='wysiwyg-popover-input'
                                placeholder='https://... or /products/...'
                                aria-label='Link URL'
                                value={linkUrl}
                                onChange={e => setLinkUrl(e.currentTarget.value)}
                                autoFocus
                            />
                            <input
                                type='text'
                                className='wysiwyg-popover-input'
                                placeholder='Link label (optional)'
                                aria-label='Link label'
                                value={linkLabel}
                                onChange={e => setLinkLabel(e.currentTarget.value)}
                            />
                            <button type='submit' className='wysiwyg-popover-apply'>Insert</button>
                            <button
                                type='button'
                                className='wysiwyg-popover-close'
                                aria-label='Close link popover'
                                onClick={() => setLinkPopoverOpen(false)}
                            >
                                <CloseIcon size={12}/>
                            </button>
                        </div>
                    </form>
                ) : null}

                {partPickerOpen ? (
                    <div
                        className='wysiwyg-popover wysiwyg-part-popover'
                        onMouseLeave={() => onHoverPartOption?.(null)}
                    >
                        <div className='wysiwyg-part-popover-head'>
                            <div className='wysiwyg-part-search'>
                                <SearchIcon size={13}/>
                                <input
                                    type='search'
                                    className='wysiwyg-popover-input'
                                    placeholder='Search 3D parts...'
                                    aria-label='Search 3D parts'
                                    value={partQuery}
                                    onChange={e => setPartQuery(e.currentTarget.value)}
                                    autoFocus
                                />
                            </div>
                            <SignatureTabs
                                mode='filter'
                                variant='segmented'
                                size='sm'
                                overflow='stretch'
                                ariaLabel='Part reference insertion mode'
                                idPrefix='wysiwyg-part-mode'
                                className='wysiwyg-part-mode-switch'
                                items={[
                                    { id: 'inline', label: 'Inline Badge' },
                                    { id: 'attachment', label: 'Attachment' }
                                ]}
                                activeId={partInsertMode}
                                onChange={id => setPartInsertMode(id as 'inline' | 'attachment')}
                            />
                            <button
                                type='button'
                                className='wysiwyg-popover-close'
                                aria-label='Close part picker'
                                onClick={() => {
                                    onHoverPartOption?.(null)
                                    setPartPickerOpen(false)
                                }}
                            >
                                <CloseIcon size={12}/>
                            </button>
                        </div>
                        <div className='wysiwyg-part-list'>
                            {filteredParts.length > 0 ? filteredParts.map(option => (
                                <button
                                    key={option.objectPath}
                                    type='button'
                                    className='wysiwyg-part-item'
                                    title={option.objectPath}
                                    onMouseEnter={() => onHoverPartOption?.(option)}
                                    onFocus={() => onHoverPartOption?.(option)}
                                    onMouseDown={e => e.preventDefault()}
                                    onClick={() => handleSelectPartOption(option)}
                                >
                                    <PartIcon size={13}/>
                                    <span className='wysiwyg-part-item-name'>
                                        {option.displayName}
                                        {option.ordinal !== undefined ? (
                                            <span className='wysiwyg-part-item-ordinal'>{` (${option.ordinal})`}</span>
                                        ) : null}
                                    </span>
                                    {option.contextLabel ? (
                                        <span className='wysiwyg-part-item-context'>{option.contextLabel}</span>
                                    ) : null}
                                </button>
                            )) : (
                                <div className='wysiwyg-part-empty'>
                                    {availableParts.length === 0
                                        ? '3D model parts load once the model finishes rendering — or click/Shift+drag parts directly on the 3D canvas.'
                                        : 'No matching 3D parts'}
                                </div>
                            )}
                        </div>
                    </div>
                ) : null}

                <div className='wysiwyg-surface-wrap'>
                    {isEmpty ? (
                        <div className='wysiwyg-placeholder' aria-hidden='true'>
                            {placeholder}
                        </div>
                    ) : null}
                    <div
                        ref={editorRef}
                        className='wysiwyg-editor-surface'
                        role='textbox'
                        aria-multiline='true'
                        aria-label='Comment editor'
                        contentEditable={!isDisabled}
                        suppressContentEditableWarning={true}
                        dangerouslySetInnerHTML={sessionSnapshotRef.current.htmlObj}
                        onFocus={() => {
                            saveSelection()
                            onFocusEditor?.()
                        }}
                        onBlur={saveSelection}
                        onKeyUp={saveSelection}
                        onMouseUp={saveSelection}
                        onInput={() => {
                            saveSelection()
                            syncContent()
                        }}
                        onClick={handleEditorClick}
                        onKeyDown={handleKeyDown}
                        onPaste={handlePaste}
                        onDragOver={e => {
                            const dt = e.dataTransfer
                            if (
                                dt &&
                                (dt.types.includes(CADDRIVE_PART_MIME) ||
                                    dt.types.includes(CADDRIVE_REF_MIME) ||
                                    dt.types.includes('Files'))
                            ) {
                                e.preventDefault()
                                dt.dropEffect = 'copy'
                                if (!dragOver) {
                                    setDragOver(true)
                                }
                            }
                        }}
                        onDragLeave={e => {
                            if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget as Node | null)) {
                                setDragOver(false)
                            }
                        }}
                        onDrop={handleDrop}
                    />
                </div>
            </div>
        )
    }
)

WysiwygCommentEditor.displayName = 'WysiwygCommentEditor'
