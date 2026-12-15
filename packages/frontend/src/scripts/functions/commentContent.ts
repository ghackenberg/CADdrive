export interface Part {
    productId: string
    versionId: string
    objectPath: string
    objectName: string
    display?: 'inline' | 'attachment'
    versionLabel?: string
    variantKey?: string
    variantLabel?: string
}

export interface AttachmentRef {
    productId: string
    attachmentId: string
    name: string
    display?: 'inline' | 'attachment'
    kind?: 'image' | 'file'
}

export type CommentCitationTargetType = 'comment' | 'paragraph' | 'image'

export interface CommentCitationRef {
    commentId: string
    type: CommentCitationTargetType
    index?: number
    author?: string
    excerpt?: string
    label?: string
}

export type CommentInlineNode =
    | { type: 'text'; text: string }
    | { type: 'strong'; children: CommentInlineNode[] }
    | { type: 'em'; children: CommentInlineNode[] }
    | { type: 'code'; text: string }
    | { type: 'link'; text: string; href: string }
    | { type: 'image'; alt: string; src: string; attachment?: AttachmentRef; imageIndex: number }
    | { type: 'part'; part: Part }
    | { type: 'citation'; citation: CommentCitationRef }
    | { type: 'break' }

export type CommentBlockNode =
    | { type: 'paragraph'; children: CommentInlineNode[]; paragraphIndex: number }
    | { type: 'heading'; level: 1 | 2 | 3 | 4; children: CommentInlineNode[]; paragraphIndex: number }
    | { type: 'blockquote'; children: CommentInlineNode[]; paragraphIndex: number }
    | { type: 'list'; ordered: boolean; items: CommentInlineNode[][] }
    | { type: 'codeblock'; language?: string; code: string }

export interface CommentDocument {
    replyTo?: CommentCitationRef
    blocks: CommentBlockNode[]
    partAttachments: Part[]
    fileAttachments: AttachmentRef[]
    parts: Part[]
    plainExcerpt: string
}

export interface EditableCommentContent {
    replyTo?: CommentCitationRef
    bodyMarkdown: string
    partAttachments: Part[]
    fileAttachments: AttachmentRef[]
}

export interface DomNodeLike {
    nodeType: number
    nodeName?: string
    textContent?: string | null
    childNodes: ArrayLike<DomNodeLike>
    getAttribute?: (name: string) => string | null
}

export const PART_REGEX = /\/products\/([^/\s]+)\/versions\/([^/\s]+)\/objects\/([^?#\s]+)(?:\?([^#\s]*))?(?:#([^\s]*))?/

export const ATTACHMENT_REGEX = /(?:\/rest\/products\/([^/]+)|\/attachments\/([^/]+))(?:\/attachments)?\/([^/]+)\/([^?#\s]+)(?:\?([^#\s]*))?(?:#([^\s]*))?/

export const COMMENT_REF_PREFIX = '#comment-ref/'

export const CADDRIVE_PART_MIME = 'application/x-caddrive-part'

export const CADDRIVE_REF_MIME = 'application/x-caddrive-ref'

export interface ModelPartOption {
    objectPath: string
    rawName: string
    displayName: string
    depth: number
    contextLabel?: string
    ordinal?: number
}

interface ModelNodeLike {
    name?: string
    visible?: boolean
    children?: ArrayLike<ModelNodeLike>
}

export function collectModelPartOptions(
    root: ModelNodeLike | null | undefined,
    formatName?: (rawName: string) => string
): ModelPartOption[] {
    if (!root) {
        return []
    }
    const out: ModelPartOption[] = []
    const visit = (node: ModelNodeLike, path: string, depth: number, ancestors: string[]) => {
        if (node.visible === false) {
            return
        }
        const rawName = (node.name || '').trim()
        let nextAncestors = ancestors
        if (rawName && rawName !== 'box' && path !== '0') {
            const displayName = (formatName ? formatName(rawName) : rawName).trim() || rawName
            const contextLabel = ancestors.length > 0 ? ancestors.join(' › ') : undefined
            out.push({
                objectPath: path,
                rawName,
                displayName,
                depth,
                ...(contextLabel ? { contextLabel } : {})
            })
            nextAncestors = [...ancestors, displayName]
        }
        const children = node.children
        if (children) {
            for (let i = 0; i < children.length; i++) {
                const child = children[i]
                if (child && child.visible !== false && (child.name || (child.children && child.children.length > 0))) {
                    visit(child, `${path}-${i}`, depth + 1, nextAncestors)
                }
            }
        }
    }
    visit(root, '0', 0, [])

    const groupCounts = new Map<string, number>()
    for (const option of out) {
        const key = `${option.contextLabel ?? ''}\0${option.displayName}`
        groupCounts.set(key, (groupCounts.get(key) ?? 0) + 1)
    }
    const seenCounts = new Map<string, number>()
    for (const option of out) {
        const key = `${option.contextLabel ?? ''}\0${option.displayName}`
        if ((groupCounts.get(key) ?? 0) > 1) {
            const nextOrdinal = (seenCounts.get(key) ?? 0) + 1
            seenCounts.set(key, nextOrdinal)
            option.ordinal = nextOrdinal
        }
    }
    return out
}

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'avif'])

export function isImageFileName(name?: string, mimeType?: string): boolean {
    if (mimeType && mimeType.toLowerCase().startsWith('image/')) {
        return true
    }
    if (!name) {
        return false
    }
    const clean = name.split('?')[0].split('#')[0].trim().toLowerCase()
    const dot = clean.lastIndexOf('.')
    if (dot < 0) {
        return false
    }
    return IMAGE_EXTENSIONS.has(clean.slice(dot + 1))
}

function parseQueryString(query: string | undefined): Map<string, string> {
    const out = new Map<string, string>()
    if (!query) {
        return out
    }
    for (const pair of query.split('&')) {
        if (!pair) {
            continue
        }
        const eqIdx = pair.indexOf('=')
        const rawKey = eqIdx >= 0 ? pair.slice(0, eqIdx) : pair
        const rawVal = eqIdx >= 0 ? pair.slice(eqIdx + 1) : ''
        try {
            out.set(decodeURIComponent(rawKey), decodeURIComponent(rawVal.replace(/\+/g, ' ')))
        } catch {
            out.set(rawKey, rawVal)
        }
    }
    return out
}

export function sanitizeHref(rawHref?: string | null): string {
    const href = (rawHref || '').trim()
    if (!href) {
        return ''
    }
    if (href.startsWith('/') || href.startsWith('#') || href.startsWith('./') || href.startsWith('../')) {
        return href
    }
    let compact = ''
    for (let i = 0; i < href.length; i++) {
        if (href.charCodeAt(i) > 32) {
            compact += href[i]
        }
    }
    const lower = compact.toLowerCase()
    if (lower.startsWith('https://') || lower.startsWith('http://') || lower.startsWith('mailto:')) {
        return href
    }
    return ''
}

export function escapeHtml(text: string): string {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;')
}

function unescapeHtmlEntities(text: string): string {
    return text
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&')
}

function escapeMarkdownText(text: string): string {
    return text.replace(/([\\[\]])/g, '\\$1')
}

function unescapeMarkdownText(text: string): string {
    return text.replace(/\\([\\[\]()*_`])/g, '$1')
}

export function parsePartHref(href: string, label?: string): Part | null {
    const match = PART_REGEX.exec(href || '')
    if (!match) {
        return null
    }
    const productId = match[1]
    const versionId = match[2]
    const objectPath = match[3]
    const params = parseQueryString(match[4])
    const display: 'inline' | 'attachment' = params.get('display') === 'attachment' ? 'attachment' : 'inline'
    const versionParam = params.get('v')
    const versionLabel = versionParam ? versionParam : undefined
    const variantKeyParam = params.get('cfg')
    const variantKey = variantKeyParam ? variantKeyParam : undefined
    const variantLabelParam = params.get('cv')
    const variantLabel = variantLabelParam ? variantLabelParam : undefined
    return {
        productId,
        versionId,
        objectPath,
        objectName: (label || '').trim(),
        display,
        ...(versionLabel ? { versionLabel } : {}),
        ...(variantKey ? { variantKey } : {}),
        ...(variantLabel ? { variantLabel } : {})
    }
}

export function formatPartHref(part: Pick<Part, 'productId' | 'versionId' | 'objectPath' | 'display' | 'versionLabel' | 'variantKey' | 'variantLabel'>): string {
    const base = `/products/${part.productId}/versions/${part.versionId}/objects/${part.objectPath}`
    const params: string[] = []
    if (part.display === 'attachment') {
        params.push('display=attachment')
    }
    if (part.versionLabel) {
        params.push(`v=${encodeURIComponent(part.versionLabel)}`)
    }
    if (part.variantKey) {
        params.push(`cfg=${encodeURIComponent(part.variantKey)}`)
    }
    if (part.variantLabel) {
        params.push(`cv=${encodeURIComponent(part.variantLabel)}`)
    }
    return params.length > 0 ? `${base}?${params.join('&')}` : base
}

export function formatPartMarkdown(part: Part): string {
    const label = escapeMarkdownText((part.objectName || 'Part').trim() || 'Part')
    const href = formatPartHref(part)
    if (part.display === 'attachment') {
        return `- [${label}](${href})`
    }
    return `[${label}](${href})`
}

export function parseAttachmentRef(url: string): AttachmentRef | null {
    if (!url) {
        return null
    }
    const qIdx = url.indexOf('?')
    const hashIdx = url.indexOf('#')
    const cutIdx = qIdx >= 0 && hashIdx >= 0 ? Math.min(qIdx, hashIdx) : Math.max(qIdx, hashIdx)
    const cleanUrl = cutIdx >= 0 ? url.slice(0, cutIdx) : url
    const queryPart = qIdx >= 0 ? (hashIdx > qIdx ? url.slice(qIdx + 1, hashIdx) : url.slice(qIdx + 1)) : ''
    const params = parseQueryString(queryPart)
    const display: 'inline' | 'attachment' = params.get('display') === 'attachment' ? 'attachment' : 'inline'

    const legacyMatch = /\/rest\/products\/([^/]+)\/attachments\/([^/]+)\/([^?#\s]+)/.exec(cleanUrl)
    if (legacyMatch) {
        let name = legacyMatch[3]
        try {
            name = decodeURIComponent(name)
        } catch {
            // Keep raw name if malformed encoding
        }
        return {
            productId: legacyMatch[1],
            attachmentId: legacyMatch[2],
            name,
            display,
            kind: isImageFileName(name) ? 'image' : 'file'
        }
    }
    const cleanMatch = /\/attachments\/([^/]+)\/([^/]+)\/([^?#\s]+)/.exec(cleanUrl)
    if (cleanMatch) {
        let name = cleanMatch[3]
        try {
            name = decodeURIComponent(name)
        } catch {
            // Keep raw name if malformed encoding
        }
        return {
            productId: cleanMatch[1],
            attachmentId: cleanMatch[2],
            name,
            display,
            kind: isImageFileName(name) ? 'image' : 'file'
        }
    }
    return null
}

export function formatAttachmentHref(ref: Pick<AttachmentRef, 'productId' | 'attachmentId' | 'name' | 'display'>): string {
    const base = `/attachments/${ref.productId}/${ref.attachmentId}/${encodeURIComponent(ref.name)}`
    return ref.display === 'attachment' ? `${base}?display=attachment` : base
}

export function formatCommentCitationTargetLabel(ref: Pick<CommentCitationRef, 'type' | 'index'>): string {
    if (ref.type === 'paragraph') {
        const num = typeof ref.index === 'number' && ref.index >= 0 ? ref.index + 1 : 1
        return `¶${num}`
    }
    if (ref.type === 'image') {
        const num = typeof ref.index === 'number' && ref.index >= 0 ? ref.index + 1 : 1
        return `Img ${num}`
    }
    return 'Comment'
}

export function formatCommentCitationLabel(ref: CommentCitationRef): string {
    if (ref.label && ref.label.trim()) {
        return ref.label.trim()
    }
    const author = (ref.author || 'Comment').trim() || 'Comment'
    const target = formatCommentCitationTargetLabel(ref)
    return `${author} · ${target}`
}

export function formatCommentRefHref(ref: CommentCitationRef): string {
    const params: string[] = [`type=${encodeURIComponent(ref.type)}`]
    if (typeof ref.index === 'number' && ref.index >= 0) {
        params.push(`index=${ref.index}`)
    }
    if (ref.author) {
        params.push(`author=${encodeURIComponent(ref.author)}`)
    }
    if (ref.excerpt) {
        const cleanExcerpt = ref.excerpt.replace(/\s+/g, ' ').trim().slice(0, 140)
        if (cleanExcerpt) {
            params.push(`excerpt=${encodeURIComponent(cleanExcerpt)}`)
        }
    }
    return `${COMMENT_REF_PREFIX}${encodeURIComponent(ref.commentId)}?${params.join('&')}`
}

export function parseCommentRefHref(href: string, linkLabel?: string): CommentCitationRef | null {
    if (!href || !href.startsWith(COMMENT_REF_PREFIX)) {
        return null
    }
    const rest = href.slice(COMMENT_REF_PREFIX.length)
    const qIdx = rest.indexOf('?')
    const rawId = qIdx >= 0 ? rest.slice(0, qIdx) : rest
    const queryStr = qIdx >= 0 ? rest.slice(qIdx + 1) : ''
    let commentId = rawId
    try {
        commentId = decodeURIComponent(rawId)
    } catch {
        // Fallback to rawId
    }
    if (!commentId) {
        return null
    }
    const params = parseQueryString(queryStr)
    const rawType = params.get('type')
    const type: CommentCitationTargetType =
        rawType === 'paragraph' || rawType === 'image' || rawType === 'comment'
            ? rawType
            : 'comment'
    const rawIndex = params.get('index')
    const parsedIndex = rawIndex !== undefined ? Number(rawIndex) : undefined
    const index = parsedIndex !== undefined && Number.isInteger(parsedIndex) && parsedIndex >= 0
        ? parsedIndex
        : undefined
    const rawAuthor = params.get('author')
    let author = rawAuthor ? rawAuthor.trim() : undefined
    if (!author && linkLabel) {
        const replyMatch = /^Reply to\s+(.+?)\s*\([^)]+\)\s*$/i.exec(linkLabel.trim())
        if (replyMatch) {
            author = replyMatch[1].trim()
        } else {
            const dotIdx = linkLabel.indexOf(' · ')
            if (dotIdx > 0) {
                author = linkLabel.slice(0, dotIdx).trim()
            }
        }
    }
    const rawExcerpt = params.get('excerpt')
    const excerpt = rawExcerpt ? rawExcerpt.trim() : undefined
    return {
        commentId,
        type,
        ...(index !== undefined ? { index } : {}),
        ...(author ? { author } : {}),
        ...(excerpt ? { excerpt } : {}),
        ...(linkLabel ? { label: linkLabel.trim() } : {})
    }
}

export function formatReplyQuoteMarkdown(ref: CommentCitationRef): string {
    const author = (ref.author || 'User').trim() || 'User'
    const targetLabel = formatCommentCitationTargetLabel(ref)
    const href = formatCommentRefHref(ref)
    const cleanExcerpt = (ref.excerpt || '').replace(/\s+/g, ' ').trim().slice(0, 140)
    const suffix = cleanExcerpt ? ` — ${cleanExcerpt}` : ''
    return `> [Reply to ${escapeMarkdownText(author)} (${escapeMarkdownText(targetLabel)})](${href})${suffix}`
}

export function formatInlineCitationMarkdown(ref: CommentCitationRef): string {
    const label = formatCommentCitationLabel(ref)
    return `[${escapeMarkdownText(label)}](${formatCommentRefHref(ref)})`
}

function findMatchingBracket(text: string, openIdx: number, openChar: string, closeChar: string): number {
    let depth = 0
    for (let i = openIdx; i < text.length; i++) {
        const ch = text[i]
        if (ch === '\\' && i + 1 < text.length) {
            i++
            continue
        }
        if (ch === openChar) {
            depth++
        } else if (ch === closeChar) {
            depth--
            if (depth === 0) {
                return i
            }
        }
    }
    return -1
}

function parseInlineMarkdown(
    text: string,
    imageCounter: { count: number }
): CommentInlineNode[] {
    const nodes: CommentInlineNode[] = []
    let buf = ''

    const flushBuf = () => {
        if (buf) {
            nodes.push({ type: 'text', text: unescapeMarkdownText(buf) })
            buf = ''
        }
    }

    let i = 0
    while (i < text.length) {
        const ch = text[i]

        if (ch === '\\' && i + 1 < text.length) {
            buf += text[i + 1]
            i += 2
            continue
        }

        // Hard line break (two trailing spaces + \n, or plain \n inside paragraph)
        if (ch === '\n') {
            flushBuf()
            nodes.push({ type: 'break' })
            i++
            continue
        }

        // Inline code
        if (ch === '`') {
            const closeIdx = text.indexOf('`', i + 1)
            if (closeIdx > i) {
                flushBuf()
                nodes.push({ type: 'code', text: text.slice(i + 1, closeIdx) })
                i = closeIdx + 1
                continue
            }
        }

        // Image ![alt](src)
        if (ch === '!' && text[i + 1] === '[') {
            const closeBracket = findMatchingBracket(text, i + 1, '[', ']')
            if (closeBracket > i + 1 && text[closeBracket + 1] === '(') {
                const closeParen = findMatchingBracket(text, closeBracket + 1, '(', ')')
                if (closeParen > closeBracket + 1) {
                    const alt = unescapeMarkdownText(text.slice(i + 2, closeBracket))
                    const rawSrc = text.slice(closeBracket + 2, closeParen).trim()
                    const attachment = parseAttachmentRef(rawSrc) || undefined
                    const safeSrc = attachment ? rawSrc : sanitizeHref(rawSrc)
                    if (safeSrc) {
                        flushBuf()
                        const imageIndex = imageCounter.count++
                        nodes.push({
                            type: 'image',
                            alt: alt || attachment?.name || 'Image',
                            src: safeSrc,
                            ...(attachment ? { attachment } : {}),
                            imageIndex
                        })
                        i = closeParen + 1
                        continue
                    }
                }
            }
        }

        // Link / Part badge / Citation badge: [label](href)
        if (ch === '[') {
            const closeBracket = findMatchingBracket(text, i, '[', ']')
            if (closeBracket > i && text[closeBracket + 1] === '(') {
                const closeParen = findMatchingBracket(text, closeBracket + 1, '(', ')')
                if (closeParen > closeBracket + 1) {
                    const label = unescapeMarkdownText(text.slice(i + 1, closeBracket))
                    const rawHref = text.slice(closeBracket + 2, closeParen).trim()
                    const part = parsePartHref(rawHref, label)
                    if (part) {
                        flushBuf()
                        nodes.push({ type: 'part', part })
                        i = closeParen + 1
                        continue
                    }
                    const citation = parseCommentRefHref(rawHref, label)
                    if (citation) {
                        flushBuf()
                        nodes.push({ type: 'citation', citation })
                        i = closeParen + 1
                        continue
                    }
                    const safeHref = sanitizeHref(rawHref)
                    if (safeHref) {
                        flushBuf()
                        nodes.push({ type: 'link', text: label || safeHref, href: safeHref })
                        i = closeParen + 1
                        continue
                    }
                }
            }
        }

        // Bold **...** or __...__
        if ((ch === '*' && text[i + 1] === '*') || (ch === '_' && text[i + 1] === '_')) {
            const delim = text.slice(i, i + 2)
            const closeIdx = text.indexOf(delim, i + 2)
            if (closeIdx > i + 2) {
                flushBuf()
                nodes.push({
                    type: 'strong',
                    children: parseInlineMarkdown(text.slice(i + 2, closeIdx), imageCounter)
                })
                i = closeIdx + 2
                continue
            }
        }

        // Italic *...* or _..._
        if ((ch === '*' || ch === '_') && text[i + 1] !== ch) {
            const closeIdx = text.indexOf(ch, i + 1)
            if (closeIdx > i + 1) {
                const inner = text.slice(i + 1, closeIdx)
                if (inner.trim().length > 0 && !inner.startsWith(' ') && !inner.endsWith(' ')) {
                    flushBuf()
                    nodes.push({
                        type: 'em',
                        children: parseInlineMarkdown(inner, imageCounter)
                    })
                    i = closeIdx + 1
                    continue
                }
            }
        }

        buf += ch
        i++
    }

    flushBuf()
    return nodes
}

function inlineNodesToPlainText(nodes: CommentInlineNode[]): string {
    return nodes.map(node => {
        switch (node.type) {
            case 'text':
                return node.text
            case 'strong':
            case 'em':
                return inlineNodesToPlainText(node.children)
            case 'code':
                return node.text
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
    }).join('')
}

function parseLeadingReplyQuote(lines: string[]): { replyTo?: CommentCitationRef; restStartIndex: number } {
    if (lines.length === 0) {
        return { restStartIndex: 0 }
    }
    const first = lines[0].trim()
    if (!first.startsWith('>')) {
        return { restStartIndex: 0 }
    }
    const body = first.replace(/^>\s?/, '').trim()
    const match = /^\[(Reply to [^\]]+)\]\((#comment-ref\/[^)]+)\)(?:\s*[-—]\s*(.*))?$/i.exec(body)
    if (!match) {
        return { restStartIndex: 0 }
    }
    const citation = parseCommentRefHref(match[2], match[1])
    if (!citation) {
        return { restStartIndex: 0 }
    }
    const trailingExcerpt = match[3] ? match[3].trim() : undefined
    const resolved: CommentCitationRef = {
        ...citation,
        excerpt: citation.excerpt || trailingExcerpt
    }
    let idx = 1
    while (idx < lines.length && lines[idx].trim() === '') {
        idx++
    }
    return {
        replyTo: resolved,
        restStartIndex: idx
    }
}

function tryParseStandaloneAttachmentLine(line: string): { part?: Part; attachment?: AttachmentRef } | null {
    const trimmed = line.trim()
    const bulletMatch = /^(?:[-*]|\d+\.)\s+(.+)$/.exec(trimmed)
    const content = bulletMatch ? bulletMatch[1].trim() : trimmed

    const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(content)
    if (linkMatch) {
        const label = unescapeMarkdownText(linkMatch[1])
        const href = linkMatch[2].trim()
        const part = parsePartHref(href, label)
        if (part && part.display === 'attachment') {
            return { part }
        }
        const att = parseAttachmentRef(href)
        if (att && (att.display === 'attachment' || Boolean(bulletMatch))) {
            return { attachment: { ...att, name: att.name || label, display: 'attachment' } }
        }
    }

    const imgMatch = /^!\[([^\]]*)\]\(([^)]+)\)$/.exec(content)
    if (imgMatch) {
        const alt = unescapeMarkdownText(imgMatch[1])
        const src = imgMatch[2].trim()
        const att = parseAttachmentRef(src)
        if (att && att.display === 'attachment') {
            return { attachment: { ...att, name: att.name || alt, display: 'attachment', kind: 'image' } }
        }
    }

    return null
}

function collectInlineParts(nodes: CommentInlineNode[], out: Part[]) {
    for (const node of nodes) {
        if (node.type === 'part') {
            out.push(node.part)
        } else if (node.type === 'strong' || node.type === 'em') {
            collectInlineParts(node.children, out)
        }
    }
}

export function parseCommentDocument(markdown: string): CommentDocument {
    const normalized = (markdown || '').replace(/\r\n?/g, '\n')
    const rawLines = normalized.split('\n')

    const { replyTo, restStartIndex } = parseLeadingReplyQuote(rawLines)
    const remainingLines = rawLines.slice(restStartIndex)

    const partAttachments: Part[] = []
    const fileAttachments: AttachmentRef[] = []

    const bodyLines: string[] = []
    let inFence = false
    for (let i = 0; i < remainingLines.length; i++) {
        const line = remainingLines[i]
        const trimmed = line.trim()
        if (trimmed.startsWith('```')) {
            inFence = !inFence
            bodyLines.push(line)
            continue
        }
        if (!inFence) {
            const parsedAttachment = tryParseStandaloneAttachmentLine(line)
            if (parsedAttachment) {
                if (parsedAttachment.part) {
                    partAttachments.push(parsedAttachment.part)
                }
                if (parsedAttachment.attachment) {
                    fileAttachments.push(parsedAttachment.attachment)
                }
                continue
            }
        }
        bodyLines.push(line)
    }

    const blocks: CommentBlockNode[] = []
    const imageCounter = { count: 0 }
    let paragraphIndex = 0
    let idx = 0

    while (idx < bodyLines.length) {
        const line = bodyLines[idx]
        const trimmed = line.trim()

        if (!trimmed) {
            idx++
            continue
        }

        // Fenced code block
        if (trimmed.startsWith('```')) {
            const language = trimmed.slice(3).trim() || undefined
            const codeLines: string[] = []
            idx++
            while (idx < bodyLines.length && !bodyLines[idx].trim().startsWith('```')) {
                codeLines.push(bodyLines[idx])
                idx++
            }
            if (idx < bodyLines.length && bodyLines[idx].trim().startsWith('```')) {
                idx++
            }
            blocks.push({
                type: 'codeblock',
                ...(language ? { language } : {}),
                code: codeLines.join('\n')
            })
            continue
        }

        // Heading
        const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed)
        if (headingMatch) {
            const level = Math.min(4, headingMatch[1].length) as 1 | 2 | 3 | 4
            blocks.push({
                type: 'heading',
                level,
                children: parseInlineMarkdown(headingMatch[2], imageCounter),
                paragraphIndex: paragraphIndex++
            })
            idx++
            continue
        }

        // Blockquote
        if (trimmed.startsWith('>')) {
            const quoteLines: string[] = []
            while (idx < bodyLines.length && bodyLines[idx].trim().startsWith('>')) {
                quoteLines.push(bodyLines[idx].trim().replace(/^>\s?/, ''))
                idx++
            }
            blocks.push({
                type: 'blockquote',
                children: parseInlineMarkdown(quoteLines.join('\n'), imageCounter),
                paragraphIndex: paragraphIndex++
            })
            continue
        }

        // Unordered or ordered list
        const ulMatch = /^[-*]\s+(.+)$/.exec(trimmed)
        const olMatch = /^\d+\.\s+(.+)$/.exec(trimmed)
        if (ulMatch || olMatch) {
            const ordered = Boolean(olMatch)
            const items: CommentInlineNode[][] = []
            while (idx < bodyLines.length) {
                const cur = bodyLines[idx].trim()
                const itemMatch = ordered ? /^\d+\.\s+(.+)$/.exec(cur) : /^[-*]\s+(.+)$/.exec(cur)
                if (!itemMatch) {
                    break
                }
                items.push(parseInlineMarkdown(itemMatch[1], imageCounter))
                idx++
            }
            blocks.push({
                type: 'list',
                ordered,
                items
            })
            continue
        }

        // Paragraph
        const paraLines: string[] = []
        while (idx < bodyLines.length) {
            const cur = bodyLines[idx]
            const curTrim = cur.trim()
            if (
                !curTrim ||
                curTrim.startsWith('```') ||
                curTrim.startsWith('>') ||
                /^(#{1,4})\s+/.test(curTrim) ||
                /^[-*]\s+/.test(curTrim) ||
                /^\d+\.\s+/.test(curTrim)
            ) {
                break
            }
            paraLines.push(cur)
            idx++
        }
        blocks.push({
            type: 'paragraph',
            children: parseInlineMarkdown(paraLines.join('\n'), imageCounter),
            paragraphIndex: paragraphIndex++
        })
    }

    const parts: Part[] = []
    for (const block of blocks) {
        if (block.type === 'paragraph' || block.type === 'heading' || block.type === 'blockquote') {
            collectInlineParts(block.children, parts)
        } else if (block.type === 'list') {
            for (const item of block.items) {
                collectInlineParts(item, parts)
            }
        }
    }
    parts.push(...partAttachments)

    const excerptParts: string[] = []
    for (const block of blocks) {
        if (block.type === 'paragraph' || block.type === 'heading' || block.type === 'blockquote') {
            excerptParts.push(inlineNodesToPlainText(block.children))
        } else if (block.type === 'list') {
            excerptParts.push(block.items.map(inlineNodesToPlainText).join(' '))
        } else if (block.type === 'codeblock') {
            excerptParts.push(block.code)
        }
    }
    const plainExcerpt = excerptParts.join(' ').replace(/\s+/g, ' ').trim().slice(0, 140)

    return {
        ...(replyTo ? { replyTo } : {}),
        blocks,
        partAttachments,
        fileAttachments,
        parts,
        plainExcerpt
    }
}

export function collectPartsFromMarkdown(markdown: string): Part[] {
    return parseCommentDocument(markdown).parts
}

export function extractBodyMarkdown(markdown: string): string {
    const normalized = (markdown || '').replace(/\r\n?/g, '\n')
    const rawLines = normalized.split('\n')
    const { restStartIndex } = parseLeadingReplyQuote(rawLines)
    const bodyLines: string[] = []
    let inFence = false
    for (let i = restStartIndex; i < rawLines.length; i++) {
        const line = rawLines[i]
        if (line.trim().startsWith('```')) {
            inFence = !inFence
            bodyLines.push(line)
            continue
        }
        if (!inFence && tryParseStandaloneAttachmentLine(line)) {
            continue
        }
        bodyLines.push(line)
    }
    return bodyLines.join('\n').trim()
}

export function serializeCommentDocument(content: EditableCommentContent): string {
    const sections: string[] = []
    if (content.replyTo) {
        sections.push(formatReplyQuoteMarkdown(content.replyTo))
    }
    const trimmedBody = (content.bodyMarkdown || '').replace(/\r\n?/g, '\n').trim()
    if (trimmedBody) {
        sections.push(trimmedBody)
    }
    const attachmentLines: string[] = []
    for (const part of content.partAttachments || []) {
        attachmentLines.push(formatPartMarkdown({ ...part, display: 'attachment' }))
    }
    for (const file of content.fileAttachments || []) {
        const label = escapeMarkdownText((file.name || 'Attachment').trim() || 'Attachment')
        attachmentLines.push(`- [${label}](${formatAttachmentHref({ ...file, display: 'attachment' })})`)
    }
    if (attachmentLines.length > 0) {
        sections.push(attachmentLines.join('\n'))
    }
    return sections.join('\n\n')
}

export function renderPartBadgeHtml(part: Part): string {
    const label = escapeHtml((part.objectName || 'Part').trim() || 'Part')
    const payload = escapeHtml(JSON.stringify({
        productId: part.productId,
        versionId: part.versionId,
        objectPath: part.objectPath,
        objectName: part.objectName || 'Part',
        ...(part.versionLabel ? { versionLabel: part.versionLabel } : {})
    }))
    const versionBadge = part.versionLabel
        ? `<span class="wysiwyg-badge-meta">v${escapeHtml(part.versionLabel)}</span>`
        : ''
    return `<span class="wysiwyg-badge wysiwyg-part-badge" contenteditable="false" data-caddrive-part="${payload}"><span class="wysiwyg-badge-icon" aria-hidden="true">◆</span><span class="wysiwyg-badge-label">${label}</span>${versionBadge}<button type="button" class="wysiwyg-badge-remove" data-badge-remove="true" aria-label="Remove part reference">×</button></span>`
}

export function renderCitationBadgeHtml(citation: CommentCitationRef): string {
    const label = escapeHtml(formatCommentCitationLabel(citation))
    const payload = escapeHtml(JSON.stringify({
        commentId: citation.commentId,
        type: citation.type,
        ...(typeof citation.index === 'number' ? { index: citation.index } : {}),
        ...(citation.author ? { author: citation.author } : {}),
        ...(citation.excerpt ? { excerpt: citation.excerpt } : {}),
        label: formatCommentCitationLabel(citation)
    }))
    return `<span class="wysiwyg-badge wysiwyg-ref-badge" contenteditable="false" data-caddrive-ref="${payload}"><span class="wysiwyg-badge-icon" aria-hidden="true">❝</span><span class="wysiwyg-badge-label">${label}</span><button type="button" class="wysiwyg-badge-remove" data-badge-remove="true" aria-label="Remove citation">×</button></span>`
}

function inlineNodesToEditorHtml(nodes: CommentInlineNode[]): string {
    return nodes.map(node => {
        switch (node.type) {
            case 'text':
                return escapeHtml(node.text)
            case 'strong':
                return `<strong>${inlineNodesToEditorHtml(node.children)}</strong>`
            case 'em':
                return `<em>${inlineNodesToEditorHtml(node.children)}</em>`
            case 'code':
                return `<code>${escapeHtml(node.text)}</code>`
            case 'link': {
                const safeHref = sanitizeHref(node.href)
                if (!safeHref) {
                    return escapeHtml(node.text)
                }
                return `<a href="${escapeHtml(safeHref)}">${escapeHtml(node.text)}</a>`
            }
            case 'part':
                return `${renderPartBadgeHtml(node.part)}&#8203;`
            case 'citation':
                return `${renderCitationBadgeHtml(node.citation)}&#8203;`
            case 'image': {
                const attAttr = node.attachment
                    ? ` data-caddrive-attachment="${escapeHtml(JSON.stringify({
                        productId: node.attachment.productId,
                        attachmentId: node.attachment.attachmentId,
                        name: node.attachment.name
                    }))}"`
                    : ''
                const srcAttr = node.attachment ? '' : escapeHtml(sanitizeHref(node.src))
                return `<img class="wysiwyg-inline-image" src="${srcAttr}" alt="${escapeHtml(node.alt)}"${attAttr}>`
            }
            case 'break':
                return '<br>'
        }
    }).join('')
}

export function markdownToEditorHtml(bodyMarkdown: string): string {
    const doc = parseCommentDocument(bodyMarkdown)
    if (doc.blocks.length === 0) {
        return '<p><br></p>'
    }
    return doc.blocks.map(block => {
        switch (block.type) {
            case 'paragraph': {
                const inner = inlineNodesToEditorHtml(block.children)
                return `<p>${inner || '<br>'}</p>`
            }
            case 'heading': {
                const tag = `h${block.level}`
                return `<${tag}>${inlineNodesToEditorHtml(block.children)}</${tag}>`
            }
            case 'blockquote':
                return `<blockquote><p>${inlineNodesToEditorHtml(block.children) || '<br>'}</p></blockquote>`
            case 'list': {
                const tag = block.ordered ? 'ol' : 'ul'
                const itemsHtml = block.items.map(item => `<li>${inlineNodesToEditorHtml(item)}</li>`).join('')
                return `<${tag}>${itemsHtml}</${tag}>`
            }
            case 'codeblock':
                return `<pre><code>${escapeHtml(block.code)}</code></pre>`
        }
    }).join('')
}

function serializeChildrenInline(node: DomNodeLike): string {
    let out = ''
    for (let i = 0; i < node.childNodes.length; i++) {
        out += serializeDomNodeInline(node.childNodes[i])
    }
    return out
}

function serializeDomNodeInline(node: DomNodeLike): string {
    if (node.nodeType === 3) {
        return (node.textContent || '').replace(/\u200B/g, '').replace(/\u00A0/g, ' ')
    }
    if (node.nodeType !== 1) {
        return ''
    }
    const tag = (node.nodeName || '').toLowerCase()
    const getAttr = (name: string) => (node.getAttribute ? node.getAttribute(name) : null)

    const partJson = getAttr('data-caddrive-part')
    if (partJson) {
        try {
            const parsed = JSON.parse(partJson) as Part
            if (parsed && parsed.productId && parsed.versionId && parsed.objectPath) {
                return formatPartMarkdown({ ...parsed, display: 'inline' })
            }
        } catch {
            // Fall through
        }
    }

    const refJson = getAttr('data-caddrive-ref')
    if (refJson) {
        try {
            const parsed = JSON.parse(refJson) as CommentCitationRef
            if (parsed && parsed.commentId) {
                return formatInlineCitationMarkdown(parsed)
            }
        } catch {
            // Fall through
        }
    }

    if (tag === 'button') {
        return ''
    }

    if (tag === 'br') {
        return '\n'
    }

    if (tag === 'img') {
        const alt = escapeMarkdownText((getAttr('alt') || 'Image').trim() || 'Image')
        const attJson = getAttr('data-caddrive-attachment')
        if (attJson) {
            try {
                const att = JSON.parse(attJson) as AttachmentRef
                if (att && att.productId && att.attachmentId && att.name) {
                    return `![${alt}](${formatAttachmentHref({ ...att, display: 'inline' })})`
                }
            } catch {
                // Fall through
            }
        }
        const safeSrc = sanitizeHref(getAttr('src'))
        return safeSrc ? `![${alt}](${safeSrc})` : ''
    }

    if (tag === 'strong' || tag === 'b') {
        const inner = serializeChildrenInline(node).trim()
        return inner ? `**${inner}**` : ''
    }

    if (tag === 'em' || tag === 'i') {
        const inner = serializeChildrenInline(node).trim()
        return inner ? `*${inner}*` : ''
    }

    if (tag === 'code') {
        const raw = (node.textContent || '').replace(/\u200B/g, '')
        return raw ? `\`${raw.replace(/`/g, '')}\`` : ''
    }

    if (tag === 'a') {
        const safeHref = sanitizeHref(getAttr('href'))
        const label = serializeChildrenInline(node).trim()
        if (!safeHref) {
            return label
        }
        return `[${escapeMarkdownText(label || safeHref)}](${safeHref})`
    }

    return serializeChildrenInline(node)
}

function serializeListNode(node: DomNodeLike, ordered: boolean): string {
    const lines: string[] = []
    let index = 1
    for (let i = 0; i < node.childNodes.length; i++) {
        const child = node.childNodes[i]
        if (child.nodeType !== 1 || (child.nodeName || '').toLowerCase() !== 'li') {
            continue
        }
        const itemText = serializeChildrenInline(child).replace(/\n+/g, ' ').trim()
        if (itemText) {
            lines.push(ordered ? `${index}. ${itemText}` : `- ${itemText}`)
            index++
        }
    }
    return lines.join('\n')
}

function serializeDomBlock(node: DomNodeLike): string {
    if (node.nodeType === 3) {
        return (node.textContent || '').replace(/\u200B/g, '').replace(/\u00A0/g, ' ').trim()
    }
    if (node.nodeType !== 1) {
        return ''
    }
    const tag = (node.nodeName || '').toLowerCase()
    if (tag === 'ul') {
        return serializeListNode(node, false)
    }
    if (tag === 'ol') {
        return serializeListNode(node, true)
    }
    if (tag === 'pre') {
        const raw = (node.textContent || '').replace(/\u200B/g, '').replace(/\r\n?/g, '\n').trimEnd()
        return raw ? `\`\`\`\n${raw}\n\`\`\`` : ''
    }
    if (tag === 'blockquote') {
        const inner = serializeDomBlockChildren(node)
        if (!inner) {
            return ''
        }
        return inner.split('\n').map(l => `> ${l}`).join('\n')
    }
    if (/^h[1-4]$/.test(tag)) {
        const level = Number(tag.slice(1))
        const text = serializeChildrenInline(node).replace(/\n+/g, ' ').trim()
        return text ? `${'#'.repeat(level)} ${text}` : ''
    }
    if (tag === 'p' || tag === 'div') {
        // Check if container wraps nested block elements
        let hasNestedBlock = false
        for (let i = 0; i < node.childNodes.length; i++) {
            const c = node.childNodes[i]
            if (c.nodeType === 1) {
                const cTag = (c.nodeName || '').toLowerCase()
                if (['p', 'div', 'ul', 'ol', 'blockquote', 'pre', 'h1', 'h2', 'h3', 'h4'].includes(cTag)) {
                    hasNestedBlock = true
                    break
                }
            }
        }
        if (hasNestedBlock) {
            return serializeDomBlockChildren(node)
        }
        const text = serializeChildrenInline(node).replace(/\n+$/g, '').trim()
        return text
    }
    return serializeChildrenInline(node).trim()
}

function serializeDomBlockChildren(root: DomNodeLike): string {
    const blocks: string[] = []
    let inlineBuffer = ''

    const flushInline = () => {
        const trimmed = inlineBuffer.replace(/\n+$/g, '').trim()
        if (trimmed) {
            blocks.push(trimmed)
        }
        inlineBuffer = ''
    }

    for (let i = 0; i < root.childNodes.length; i++) {
        const child = root.childNodes[i]
        if (child.nodeType === 3) {
            inlineBuffer += (child.textContent || '').replace(/\u200B/g, '').replace(/\u00A0/g, ' ')
            continue
        }
        if (child.nodeType !== 1) {
            continue
        }
        const tag = (child.nodeName || '').toLowerCase()
        const isBlockTag = ['p', 'div', 'ul', 'ol', 'blockquote', 'pre', 'h1', 'h2', 'h3', 'h4'].includes(tag)
        const isBadge = Boolean(child.getAttribute && (child.getAttribute('data-caddrive-part') || child.getAttribute('data-caddrive-ref')))
        if (isBlockTag && !isBadge) {
            flushInline()
            const blockStr = serializeDomBlock(child)
            if (blockStr) {
                blocks.push(blockStr)
            }
        } else {
            inlineBuffer += serializeDomNodeInline(child)
        }
    }
    flushInline()
    return blocks.join('\n\n')
}

export function domToCommentContent(root: DomNodeLike | null | undefined): string {
    if (!root) {
        return ''
    }
    return serializeDomBlockChildren(root).trim()
}

const ALLOWED_PASTE_TAGS = new Set([
    'p', 'br', 'strong', 'b', 'em', 'i', 'code', 'pre', 'ul', 'ol', 'li', 'blockquote', 'h1', 'h2', 'h3', 'h4', 'a'
])

export function sanitizePastedHtml(rawHtml: string): string {
    if (!rawHtml) {
        return ''
    }
    const strippedDangerous = rawHtml
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/<\s*(script|style|iframe|object|embed|svg|math|form|input|textarea|button)[^>]*>[\s\S]*?<\/\s*\1\s*>/gi, '')
        .replace(/<\s*(script|style|iframe|object|embed|meta|link|base)[^>]*\/?>/gi, '')

    return strippedDangerous.replace(/<\/?([a-zA-Z0-9-]+)([^>]*)>/g, (full, rawTag: string, rawAttrs: string) => {
        const tag = rawTag.toLowerCase()
        const isClosing = full.startsWith('</')
        if (tag === 'div' || tag === 'section' || tag === 'article') {
            return isClosing ? '</p>' : '<p>'
        }
        if (!ALLOWED_PASTE_TAGS.has(tag)) {
            return ''
        }
        if (isClosing) {
            return `</${tag}>`
        }
        if (tag === 'br') {
            return '<br>'
        }
        if (tag === 'a') {
            const hrefMatch = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(rawAttrs || '')
            const rawHref = hrefMatch ? (hrefMatch[1] ?? hrefMatch[2] ?? hrefMatch[3] ?? '') : ''
            const safeHref = sanitizeHref(unescapeHtmlEntities(rawHref))
            return safeHref ? `<a href="${escapeHtml(safeHref)}">` : '<a>'
        }
        return `<${tag}>`
    })
}
