const PART_LINK_RE = /\[([^\]]*)\]\((\/products\/([^/\s]+)\/versions\/([^/\s]+)\/objects\/([^?#\s)]+)(?:\?([^#\s)]*))?(?:#([^\s)]*))?)\)/g
const ATTACHMENT_LINK_RE = /!?\[([^\]]*)\]\(((?:\/rest\/products\/[^/\s)]+|\/attachments\/[^/\s)]+)(?:\/attachments)?\/([^/\s)]+)\/([^?#\s)]+)(?:\?([^#\s)]*))?(?:#([^\s)]*))?)\)/g
const COMMENT_REF_LINK_RE = /\[([^\]]*)\]\((#comment-ref\/([^\s)]+))\)/g
const MARKDOWN_LINK_RE = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g

export interface EmailPartRef {
    productId: string
    versionId: string
    objectPath: string
    objectName: string
    versionLabel?: string
    variantKey?: string
    variantLabel?: string
    href: string
}

export interface EmailAttachmentImageRef {
    attachmentId: string
    name: string
}

export interface RenderedCommentEmail {
    replyCitationHtml: string
    commentHtml: string
    referencedPartsHtml: string
    plainText: string
    referencedParts: EmailPartRef[]
    imageAttachments: EmailAttachmentImageRef[]
}

export function escapeHtml(value: string): string {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;')
}

export function renderPlainTextToHtml(value: string): string {
    const trimmed = value.trim()
    if (!trimmed) {
        return ''
    }
    return escapeHtml(trimmed).replace(/\r?\n/g, '<br />')
}

function isImageFileName(name: string): boolean {
    return /\.(?:png|jpe?g|gif|webp)$/i.test(name.trim())
}

function formatPartBadgeLabel(part: EmailPartRef): string {
    const details: string[] = []
    if (part.versionLabel) {
        details.push(part.versionLabel)
    }
    if (part.variantLabel) {
        details.push(part.variantLabel)
    }
    const suffix = details.length > 0 ? ` (${details.join(' &middot; ')})` : ''
    return `&#x2B21; ${escapeHtml(part.objectName || 'Part')}${suffix}`
}

function renderInlineMarkdown(line: string, appBaseUrl: string, partsOut: EmailPartRef[], imageAttachmentsOut: EmailAttachmentImageRef[]): string {
    const placeholders: Array<{ token: string; html: string }> = []
    const stash = (html: string): string => {
        const token = `\u0000P${placeholders.length}\u0000`
        placeholders.push({ token, html })
        return token
    }

    let working = line

    working = working.replace(PART_LINK_RE, (_full, rawLabel: string, rawPath: string, productId: string, versionId: string, objectPath: string, query?: string) => {
        const params = new URLSearchParams(query || '')
        const versionLabel = params.get('v') || undefined
        const variantKey = params.get('cfg') || undefined
        const variantLabel = params.get('cv') || undefined
        const objectName = (rawLabel || 'Part').trim() || 'Part'
        const href = `${appBaseUrl}${rawPath}`
        const part: EmailPartRef = {
            productId,
            versionId,
            objectPath,
            objectName,
            ...(versionLabel ? { versionLabel } : {}),
            ...(variantKey ? { variantKey } : {}),
            ...(variantLabel ? { variantLabel } : {}),
            href
        }
        partsOut.push(part)
        const badgeHtml = `<a href="${escapeHtml(href)}" style="display:inline-block;padding:1px 8px;margin:0 2px;border-radius:999px;background-color:#eff6ff;border:1px solid #bfdbfe;color:#1d4ed8;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;font-weight:600;text-decoration:none;">${formatPartBadgeLabel(part)}</a>`
        return stash(badgeHtml)
    })

    working = working.replace(ATTACHMENT_LINK_RE, (_full, rawLabel: string, _rawPath: string, attachmentId: string, rawName: string) => {
        const decodedName = decodeURIComponent(rawName || rawLabel || 'Attachment')
        if (isImageFileName(decodedName)) {
            imageAttachmentsOut.push({ attachmentId, name: decodedName })
            return stash(`<span style="display:inline-block;padding:1px 8px;border-radius:999px;background-color:#f1f5f9;border:1px solid #cbd5e1;color:#334155;font-size:12px;">&#x1F5BC; ${escapeHtml(decodedName)}</span>`)
        }
        return stash(`<span style="display:inline-block;padding:1px 8px;border-radius:999px;background-color:#f1f5f9;border:1px solid #cbd5e1;color:#334155;font-size:12px;">&#x1F4CE; ${escapeHtml(decodedName)}</span>`)
    })

    working = working.replace(COMMENT_REF_LINK_RE, (_full, rawLabel: string) => {
        const label = (rawLabel || 'Quote').trim() || 'Quote'
        return stash(`<span style="display:inline-block;padding:1px 7px;border-radius:6px;background-color:#f1f5f9;border:1px solid #cbd5e1;color:#475569;font-size:12px;font-weight:600;">${escapeHtml(label)}</span>`)
    })

    working = working.replace(MARKDOWN_LINK_RE, (_full, text: string, url: string) => {
        return stash(`<a href="${escapeHtml(url)}" style="color:#2563eb;text-decoration:underline;">${escapeHtml(text)}</a>`)
    })

    working = working.replace(/`([^`]+)`/g, (_full, code: string) => {
        return stash(`<code style="padding:1px 5px;border-radius:4px;background-color:#f1f5f9;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;color:#1f2328;">${escapeHtml(code)}</code>`)
    })

    let escaped = escapeHtml(working)
    escaped = escaped.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    escaped = escaped.replace(/\*([^*]+)\*/g, '<i>$1</i>')

    for (const { token, html } of placeholders) {
        escaped = escaped.split(token).join(html)
    }
    return escaped
}

export function renderCommentForEmail(markdownText: string, appBaseUrl: string): RenderedCommentEmail {
    const normalizedBase = appBaseUrl.replace(/\/+$/, '')
    const rawLines = (markdownText || '').replace(/\r\n/g, '\n').split('\n')

    const partsOut: EmailPartRef[] = []
    const imageAttachmentsOut: EmailAttachmentImageRef[] = []
    const replyLines: string[] = []
    const bodyLines: string[] = []

    let inLeadingReply = true
    for (const line of rawLines) {
        const trimmed = line.trim()
        if (inLeadingReply && trimmed.startsWith('>') && (trimmed.includes('#comment-ref/') || replyLines.length > 0)) {
            replyLines.push(trimmed.replace(/^>\s?/, ''))
            continue
        }
        if (inLeadingReply && replyLines.length > 0 && trimmed === '') {
            inLeadingReply = false
            continue
        }
        inLeadingReply = false
        bodyLines.push(line)
    }

    const replyCitationHtml = replyLines.length > 0
        ? replyLines.map(l => renderInlineMarkdown(l, normalizedBase, partsOut, imageAttachmentsOut)).join('<br />')
        : ''

    const htmlBlocks: string[] = []
    let inCodeBlock = false
    let codeLines: string[] = []

    for (const line of bodyLines) {
        const trimmed = line.trim()
        if (trimmed.startsWith('```')) {
            if (!inCodeBlock) {
                inCodeBlock = true
                codeLines = []
            } else {
                inCodeBlock = false
                htmlBlocks.push(
                    `<pre style="margin:8px 0;padding:10px 12px;border-radius:6px;background-color:#f1f5f9;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;color:#1f2328;white-space:pre-wrap;">${escapeHtml(codeLines.join('\n'))}</pre>`
                )
            }
            continue
        }
        if (inCodeBlock) {
            codeLines.push(line)
            continue
        }
        if (!trimmed) {
            continue
        }
        if (/^#{1,4}\s+/.test(trimmed)) {
            const headingText = trimmed.replace(/^#{1,4}\s+/, '')
            htmlBlocks.push(`<div style="margin:6px 0 4px 0;font-weight:700;color:#1f2328;">${renderInlineMarkdown(headingText, normalizedBase, partsOut, imageAttachmentsOut)}</div>`)
            continue
        }
        if (trimmed.startsWith('>')) {
            const quoteText = trimmed.replace(/^>\s?/, '')
            htmlBlocks.push(`<div style="margin:4px 0;padding-left:10px;border-left:2px solid #cbd5e1;color:#475569;">${renderInlineMarkdown(quoteText, normalizedBase, partsOut, imageAttachmentsOut)}</div>`)
            continue
        }
        htmlBlocks.push(`<div style="margin:4px 0;">${renderInlineMarkdown(trimmed, normalizedBase, partsOut, imageAttachmentsOut)}</div>`)
    }

    const dedupedParts = new Map<string, EmailPartRef>()
    for (const part of partsOut) {
        const key = `${part.versionId}::${part.variantKey || ''}::${part.objectPath}`
        if (!dedupedParts.has(key)) {
            dedupedParts.set(key, part)
        }
    }
    const referencedParts = Array.from(dedupedParts.values())
    const referencedPartsHtml = referencedParts
        .map(part => `<a href="${escapeHtml(part.href)}" style="display:inline-block;padding:2px 9px;margin:2px 4px 2px 0;border-radius:999px;background-color:#eff6ff;border:1px solid #bfdbfe;color:#1d4ed8;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;font-weight:600;text-decoration:none;">${formatPartBadgeLabel(part)}</a>`)
        .join('')

    const plainText = (markdownText || '')
        .replace(PART_LINK_RE, (_full, label: string, _path: string, _pid: string, _vid: string, _obj: string, query?: string) => {
            const v = new URLSearchParams(query || '').get('v')
            return v ? `${label || 'Part'} (${v})` : (label || 'Part')
        })
        .replace(ATTACHMENT_LINK_RE, (_full, label: string, _path: string, _aid: string, name: string) => decodeURIComponent(name || label || 'Attachment'))
        .replace(COMMENT_REF_LINK_RE, (_full, label: string) => label || 'Quote')
        .replace(MARKDOWN_LINK_RE, (_full, text: string, url: string) => `${text} (${url})`)
        .trim()

    return {
        replyCitationHtml,
        commentHtml: htmlBlocks.join(''),
        referencedPartsHtml,
        plainText,
        referencedParts,
        imageAttachments: imageAttachmentsOut
    }
}
