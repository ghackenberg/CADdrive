import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as path from 'node:path'
import test from 'node:test'

import * as React from 'react'
import * as ReactDOMServer from 'react-dom/server'
import { StaticRouter } from 'react-router-dom'

import { CommentRead, IssueRead, MemberRead, UserRead } from 'productboard-common'

import { CommentView } from '../src/scripts/components/widgets/CommentView'
import { IssueThreadWorkspace } from '../src/scripts/components/widgets/IssueThreadWorkspace'
import { CommentContext } from '../src/scripts/contexts/Comment'
import { UserContext } from '../src/scripts/contexts/User'
import {
    AttachmentRef,
    CommentCitationRef,
    DomNodeLike,
    PART_REGEX,
    Part,
    collectModelPartOptions,
    domToCommentContent,
    extractBodyMarkdown,
    formatAttachmentHref,
    formatCommentRefHref,
    formatPartHref,
    formatPartMarkdown,
    markdownToEditorHtml,
    parseAttachmentRef,
    parseCommentDocument,
    parseCommentRefHref,
    parsePartHref,
    sanitizePastedHtml,
    serializeCommentDocument
} from '../src/scripts/functions/commentContent'
import { formatDateHourMinute } from '../src/scripts/functions/time'

function resolveFrontendFile(...segments: string[]): string {
    const candidates = [
        path.resolve(__dirname, '..', '..', '..', ...segments),
        path.resolve(__dirname, '..', ...segments)
    ]
    for (const candidate of candidates) {
        if (fs.existsSync(candidate)) {
            return fs.readFileSync(candidate, 'utf8')
        }
    }
    throw new Error(`Could not locate ${segments.join('/')} from ${__dirname}`)
}

function makeUser(overrides: Partial<UserRead> = {}): UserRead {
    return {
        userId: 'user-self',
        created: 1700000000000,
        updated: 1700000000000,
        deleted: 0,
        email: 'self@example.test',
        name: 'Alice Maker',
        pictureId: '',
        emailNotification: true,
        consent: true,
        admin: false,
        ...overrides
    }
}

function makeMember(overrides: Partial<MemberRead> = {}): MemberRead {
    return {
        productId: 'prod-1',
        memberId: 'mem-1',
        userId: 'user-self',
        role: 'engineer',
        created: 1700000000000,
        updated: 1700000000000,
        deleted: 0,
        ...overrides
    }
}

function makeIssue(overrides: Partial<IssueRead> = {}): IssueRead {
    return {
        productId: 'prod-1',
        issueId: 'issue-1',
        userId: 'user-other',
        created: 1700000000000,
        updated: 1700000000000,
        deleted: 0,
        number: 42,
        label: 'Check wheel hub clearance',
        assignedUserIds: [],
        milestoneId: '',
        state: 'open',
        ...overrides
    }
}

function makeComment(overrides: Partial<CommentRead> = {}): CommentRead {
    return {
        productId: 'prod-1',
        issueId: 'issue-1',
        commentId: 'c-1',
        userId: 'user-other',
        created: 1700000000000,
        updated: 1700000000000,
        deleted: 0,
        text: 'Initial inspection note.',
        action: 'none',
        ...overrides
    }
}

function renderWithContexts(
    user: UserRead | null | undefined,
    element: React.ReactElement
): string {
    return ReactDOMServer.renderToStaticMarkup(
        React.createElement(
            StaticRouter,
            { location: '/products/prod-1/issues/issue-1' },
            React.createElement(
                UserContext.Provider,
                {
                    value: {
                        contextUser: user as UserRead,
                        setContextUser: () => {}
                    }
                },
                React.createElement(
                    CommentContext.Provider,
                    {
                        value: {
                            contextComment: undefined as unknown as CommentRead,
                            setContextComment: () => {}
                        }
                    },
                    element
                )
            )
        )
    )
}

function makeElement(
    tagName: string,
    attrs: Record<string, string> = {},
    children: DomNodeLike[] = []
): DomNodeLike {
    return {
        nodeType: 1,
        nodeName: tagName.toUpperCase(),
        childNodes: children,
        getAttribute: (name: string) => (Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null),
        textContent: children.map(c => c.textContent ?? '').join('')
    }
}

function makeText(text: string): DomNodeLike {
    return {
        nodeType: 3,
        nodeName: '#text',
        textContent: text,
        childNodes: []
    }
}

test('commentContent codec: part, attachment, citation helpers & full document round-trip', () => {
    const partInline: Part = {
        productId: 'prod-1',
        versionId: 'ver-2',
        objectPath: '0-1-3',
        objectName: 'Wheel Hub',
        display: 'inline',
        versionLabel: '1.2.0'
    }
    const partAttachment: Part = {
        productId: 'prod-1',
        versionId: 'ver-2',
        objectPath: '0-2',
        objectName: 'Axle Pin',
        display: 'attachment',
        versionLabel: '1.2.0'
    }
    const inlineHref = formatPartHref(partInline)
    assert.ok(PART_REGEX.test(inlineHref))
    assert.deepEqual(parsePartHref(inlineHref, 'Wheel Hub'), partInline)
    assert.equal(formatPartMarkdown(partInline), '[Wheel Hub](/products/prod-1/versions/ver-2/objects/0-1-3?v=1.2.0)')
    assert.equal(
        formatPartMarkdown(partAttachment),
        '- [Axle Pin](/products/prod-1/versions/ver-2/objects/0-2?display=attachment&v=1.2.0)'
    )

    const fileAtt: AttachmentRef = {
        productId: 'prod-1',
        attachmentId: 'att-pdf',
        name: 'tolerance spec.pdf',
        display: 'attachment',
        kind: 'file'
    }
    const attHref = formatAttachmentHref(fileAtt)
    assert.deepEqual(parseAttachmentRef(attHref), fileAtt)
    assert.deepEqual(
        parseAttachmentRef('/rest/products/prod-1/attachments/att-img/sketch.png'),
        {
            productId: 'prod-1',
            attachmentId: 'att-img',
            name: 'sketch.png',
            display: 'inline',
            kind: 'image'
        }
    )

    const replyTo: CommentCitationRef = {
        commentId: 'c-10',
        type: 'paragraph',
        index: 1,
        author: 'Bob',
        excerpt: 'Check flange thickness'
    }
    const citationHref = formatCommentRefHref(replyTo)
    const parsedCitation = parseCommentRefHref(citationHref, 'Bob · ¶2')
    assert.deepEqual(parsedCitation, {
        ...replyTo,
        label: 'Bob · ¶2'
    })

    const inlineCitation: CommentCitationRef = {
        commentId: 'c-9',
        type: 'image',
        index: 0,
        author: 'Bob',
        excerpt: 'Exploded view'
    }

    const bodyMarkdown = [
        `Inspect ${formatPartMarkdown(partInline)} alongside [${'Bob · Img 1'}](${formatCommentRefHref(inlineCitation)}).`,
        '',
        '![Exploded view](/attachments/prod-1/att-img/exploded.png)'
    ].join('\n')

    const serialized = serializeCommentDocument({
        replyTo,
        bodyMarkdown,
        partAttachments: [partAttachment],
        fileAttachments: [fileAtt]
    })

    const parsed = parseCommentDocument(serialized)
    assert.equal(parsed.replyTo?.commentId, 'c-10')
    assert.equal(parsed.replyTo?.type, 'paragraph')
    assert.equal(parsed.replyTo?.index, 1)
    assert.equal(parsed.replyTo?.author, 'Bob')
    assert.equal(parsed.replyTo?.excerpt, 'Check flange thickness')

    assert.equal(parsed.blocks.length, 2)
    assert.equal(parsed.blocks[0].type, 'paragraph')
    assert.equal(parsed.blocks[1].type, 'paragraph')
    if (parsed.blocks[0].type === 'paragraph') {
        assert.equal(parsed.blocks[0].paragraphIndex, 0)
        assert.ok(parsed.blocks[0].children.some(n => n.type === 'part' && n.part.objectPath === '0-1-3'))
        assert.ok(parsed.blocks[0].children.some(n => n.type === 'citation' && n.citation.commentId === 'c-9' && n.citation.index === 0))
    }
    if (parsed.blocks[1].type === 'paragraph') {
        const imgNode = parsed.blocks[1].children.find(n => n.type === 'image')
        assert.ok(imgNode && imgNode.type === 'image')
        if (imgNode && imgNode.type === 'image') {
            assert.equal(imgNode.imageIndex, 0)
            assert.equal(imgNode.attachment?.attachmentId, 'att-img')
        }
    }

    assert.equal(parsed.partAttachments.length, 1)
    assert.equal(parsed.partAttachments[0].objectPath, '0-2')
    assert.equal(parsed.fileAttachments.length, 1)
    assert.equal(parsed.fileAttachments[0].attachmentId, 'att-pdf')
    assert.equal(parsed.parts.length, 2)
    assert.ok(parsed.plainExcerpt.includes('Wheel Hub'))
    assert.equal(extractBodyMarkdown(serialized), bodyMarkdown)
})

test('commentContent WYSIWYG codec: markdownToEditorHtml, domToCommentContent, sanitizePastedHtml & collectModelPartOptions', () => {
    assert.equal(markdownToEditorHtml(''), '<p><br></p>')

    const html = markdownToEditorHtml(
        'Check **bold** [Wheel Hub](/products/prod-1/versions/ver-1/objects/0-1?v=1.0.0) and [Alice · ¶1](#comment-ref/c-1?type=paragraph&index=0&author=Alice) ![Snap](/attachments/prod-1/att-1/snap.png)'
    )
    assert.match(html, /<strong>bold<\/strong>/)
    assert.match(html, /class="wysiwyg-badge wysiwyg-part-badge"/)
    assert.match(html, /data-caddrive-part=/)
    assert.match(html, /class="wysiwyg-badge wysiwyg-ref-badge"/)
    assert.match(html, /data-caddrive-ref=/)
    assert.match(html, /class="wysiwyg-inline-image"/)
    assert.match(html, /data-caddrive-attachment=/)

    const domTree = makeElement('div', {}, [
        makeElement('h2', {}, [makeText('Review Summary')]),
        makeElement('p', {}, [
            makeText('Inspect '),
            makeElement('strong', {}, [makeText('tight')]),
            makeText(' fit on '),
            makeElement('span', {
                'data-caddrive-part': JSON.stringify({
                    productId: 'prod-1',
                    versionId: 'ver-1',
                    objectPath: '0-1',
                    objectName: 'Wheel Hub',
                    versionLabel: '1.0.0'
                })
            }, [
                makeElement('span', {}, [makeText('Wheel Hub')]),
                makeElement('button', {}, [makeText('×')])
            ]),
            makeText('\u200B ref '),
            makeElement('span', {
                'data-caddrive-ref': JSON.stringify({
                    commentId: 'c-1',
                    type: 'paragraph',
                    index: 0,
                    author: 'Alice'
                })
            }, [makeElement('button', {}, [makeText('×')])])
        ]),
        makeElement('ul', {}, [
            makeElement('li', {}, [makeText('Check '), makeElement('code', {}, [makeText('gap <= 0.2mm')])]),
            makeElement('li', {}, [makeElement('a', { href: 'https://example.test/spec' }, [makeText('Spec')])])
        ]),
        makeElement('p', {}, [
            makeElement('img', {
                alt: 'Snap',
                'data-caddrive-attachment': JSON.stringify({
                    productId: 'prod-1',
                    attachmentId: 'att-1',
                    name: 'snap.png'
                })
            })
        ])
    ])

    const md = domToCommentContent(domTree)
    assert.equal(
        md,
        [
            '## Review Summary',
            '',
            'Inspect **tight** fit on [Wheel Hub](/products/prod-1/versions/ver-1/objects/0-1?v=1.0.0) ref [Alice · ¶1](#comment-ref/c-1?type=paragraph&index=0&author=Alice)',
            '',
            '- Check `gap <= 0.2mm`',
            '- [Spec](https://example.test/spec)',
            '',
            '![Snap](/attachments/prod-1/att-1/snap.png)'
        ].join('\n')
    )

    const sanitized = sanitizePastedHtml(
        '<div><strong>Hello</strong> <script>alert(1)</script><a href="javascript:alert(1)">bad</a> <a href="https://example.test">good</a></div>'
    )
    assert.ok(!sanitized.includes('<script'))
    assert.ok(!sanitized.includes('javascript:'))
    assert.ok(sanitized.includes('<p><strong>Hello</strong>'))
    assert.ok(sanitized.includes('<a href="https://example.test">good</a>'))

    const parts = collectModelPartOptions(
        {
            name: 'root',
            children: [
                { name: 'box', children: [] },
                {
                    name: '3001.dat - Brick',
                    children: [
                        { name: '3002.dat - Pin' }
                    ]
                }
            ]
        },
        raw => raw.replace(/^[^-]+-\s*/, '')
    )
    assert.deepEqual(parts, [
        { objectPath: '0-1', rawName: '3001.dat - Brick', displayName: 'Brick', depth: 1 },
        { objectPath: '0-1-0', rawName: '3002.dat - Pin', displayName: 'Pin', depth: 2, contextLabel: 'Brick' }
    ])
})

test('T12: collectModelPartOptions disambiguates identically named siblings/submodels with ordinal + contextLabel while preserving objectPath and legacy parsePartHref', () => {
    const disambiguated = collectModelPartOptions(
        {
            name: 'root',
            children: [
                {
                    name: 'wheel.ldr - Wheel',
                    children: [
                        { name: '3001.dat - 2×4 Brick' }
                    ]
                },
                {
                    name: 'wheel.ldr - Wheel',
                    children: [
                        { name: '3001.dat - 2×4 Brick' }
                    ]
                },
                {
                    name: 'chassis.ldr - Chassis',
                    children: [
                        { name: '3020.dat - 2×4 Plate' }
                    ]
                }
            ]
        },
        raw => raw.replace(/^[^-]+-\s*/, '')
    )

    assert.deepEqual(disambiguated, [
        { objectPath: '0-0', rawName: 'wheel.ldr - Wheel', displayName: 'Wheel', depth: 1, ordinal: 1 },
        { objectPath: '0-0-0', rawName: '3001.dat - 2×4 Brick', displayName: '2×4 Brick', depth: 2, contextLabel: 'Wheel', ordinal: 1 },
        { objectPath: '0-1', rawName: 'wheel.ldr - Wheel', displayName: 'Wheel', depth: 1, ordinal: 2 },
        { objectPath: '0-1-0', rawName: '3001.dat - 2×4 Brick', displayName: '2×4 Brick', depth: 2, contextLabel: 'Wheel', ordinal: 2 },
        { objectPath: '0-2', rawName: 'chassis.ldr - Chassis', displayName: 'Chassis', depth: 1 },
        { objectPath: '0-2-0', rawName: '3020.dat - 2×4 Plate', displayName: '2×4 Plate', depth: 2, contextLabel: 'Chassis' }
    ])

    const filteredByVisibility = collectModelPartOptions(
        {
            name: 'root',
            children: [
                {
                    name: 'ft_c_hidden.ldr',
                    visible: false,
                    children: [
                        { name: '3001.dat - Hidden Brick' }
                    ]
                },
                {
                    name: 'ft_c_visible.ldr',
                    visible: true,
                    children: [
                        { name: '3005.dat - Hidden Leaf', visible: false },
                        { name: '3020.dat - Visible Plate' }
                    ]
                }
            ]
        },
        raw => raw.replace(/^[^-]+-\s*/, '')
    )
    assert.deepEqual(filteredByVisibility, [
        { objectPath: '0-1', rawName: 'ft_c_visible.ldr', displayName: 'ft_c_visible.ldr', depth: 1 },
        { objectPath: '0-1-1', rawName: '3020.dat - Visible Plate', displayName: 'Visible Plate', depth: 2, contextLabel: 'ft_c_visible.ldr' }
    ])

    const parsedLegacy = parsePartHref('/products/prod-1/versions/ver-1/objects/0-1-2', 'Wheel')
    assert.deepEqual(parsedLegacy, {
        productId: 'prod-1',
        versionId: 'ver-1',
        objectPath: '0-1-2',
        objectName: 'Wheel',
        display: 'inline'
    })

    const parsedWithQuery = parsePartHref('/products/prod-1/versions/ver-1/objects/0-1-2?display=attachment&v=2.0.0', '2×4 Brick')
    assert.deepEqual(parsedWithQuery, {
        productId: 'prod-1',
        versionId: 'ver-1',
        objectPath: '0-1-2',
        objectName: '2×4 Brick',
        display: 'attachment',
        versionLabel: '2.0.0'
    })

    const wysiwygSrc = resolveFrontendFile('src', 'scripts', 'components', 'widgets', 'WysiwygCommentEditor.tsx')
    assert.ok(wysiwygSrc.includes('title={option.objectPath}'))
    assert.ok(wysiwygSrc.includes('wysiwyg-part-item-ordinal'))
    assert.ok(wysiwygSrc.includes('wysiwyg-part-item-context'))
    assert.ok(wysiwygSrc.includes('opt.contextLabel'))

    const css = resolveFrontendFile('src', 'styles', 'widgets', 'IssueThread.css')
    assert.ok(css.includes('.wysiwyg-part-item-context'))
    assert.ok(css.includes('.wysiwyg-part-item-ordinal'))
})

test('CommentView SSR: GitHub timeline cards, avatars, role/author badges, system pills, edited badge, reply quote, targets & chips', () => {
    const selfUser = makeUser({ userId: 'user-self', name: 'Alice Maker' })
    const members: MemberRead[] = [
        makeMember({ userId: 'user-other', memberId: 'mem-other', role: 'engineer' }),
        makeMember({ userId: 'user-self', memberId: 'mem-self', role: 'manager' })
    ]

    const otherComment = makeComment({
        commentId: 'c-in',
        userId: 'user-other',
        created: 1700000000000,
        updated: 1700000000000,
        text: [
            'Check [Wheel Hub](/products/prod-1/versions/ver-1/objects/0-1?v=1.0.0) and [Alice · ¶1](#comment-ref/c-0?type=paragraph&index=0&author=Alice).',
            '',
            '![Mount](/attachments/prod-1/att-img/mount.png)',
            '',
            '- [Axle Pin](/products/prod-1/versions/ver-1/objects/0-2?display=attachment&v=1.0.0)',
            '- [report.pdf](/attachments/prod-1/att-pdf/report.pdf?display=attachment)'
        ].join('\n')
    })

    const otherHtml = renderWithContexts(
        selfUser,
        React.createElement(CommentView, {
            productId: 'prod-1',
            issueId: 'issue-1',
            commentId: otherComment.commentId,
            comment: otherComment,
            authorName: 'Bob Engineer',
            members,
            issueAuthorId: 'user-other',
            onReply: () => {},
            onCite: () => {}
        })
    )

    const otherTimestamp = formatDateHourMinute(new Date(otherComment.created))
    assert.match(otherHtml, /class="[^"]*chat-message-row timeline-item[^"]*"/)
    assert.match(otherHtml, /class="[^"]*is-issue-author[^"]*"/)
    assert.ok(!otherHtml.includes('is-incoming'))
    assert.ok(!otherHtml.includes('is-self'))
    assert.match(otherHtml, /class="timeline-rail"/)
    assert.match(otherHtml, /class="chat-avatar"/)
    assert.match(otherHtml, /class="chat-bubble-wrap"/)
    assert.match(otherHtml, /class="chat-bubble-head"/)
    assert.match(otherHtml, /class="chat-bubble-identity"/)
    assert.match(otherHtml, /class="chat-bubble-content"/)
    assert.ok(otherHtml.includes('Bob Engineer'))
    assert.match(otherHtml, /<span class="badge role engineer">engineer<\/span>/)
    assert.match(otherHtml, /<span class="badge stroke chat-author-badge">Author<\/span>/)
    assert.ok(otherHtml.includes(otherTimestamp))
    assert.ok(!otherHtml.includes('chat-edited-badge'))
    assert.match(otherHtml, /data-comment-id="c-in" data-paragraph-index="0"/)
    assert.match(otherHtml, /data-comment-id="c-in" data-image-index="0"/)
    assert.match(otherHtml, /class="chat-inline-part-badge"/)
    assert.match(otherHtml, /class="chat-inline-citation-badge"/)
    assert.match(otherHtml, /class="chat-attachments"/)
    assert.match(otherHtml, /class="chat-attachment-chip chat-part-chip"/)
    assert.match(otherHtml, /class="chat-attachment-chip chat-file-chip"/)

    const selfEditedComment = makeComment({
        commentId: 'c-self',
        userId: 'user-self',
        created: 1700000000000,
        updated: 1700000060000,
        text: [
            '> [Reply to Bob Engineer (¶1)](#comment-ref/c-in?type=paragraph&index=0&author=Bob%20Engineer&excerpt=Check%20Wheel%20Hub)',
            '',
            'Updated tolerance clearance.'
        ].join('\n')
    })

    const selfHtml = renderWithContexts(
        selfUser,
        React.createElement(CommentView, {
            productId: 'prod-1',
            issueId: 'issue-1',
            commentId: selfEditedComment.commentId,
            comment: selfEditedComment,
            authorName: 'Alice Maker',
            authorRole: 'manager',
            issueAuthorId: 'user-other',
            onReply: () => {},
            onCite: () => {}
        })
    )

    assert.match(selfHtml, /class="[^"]*chat-message-row timeline-item self is-self[^"]*"/)
    assert.ok(!selfHtml.includes('is-issue-author'))
    assert.match(selfHtml, /class="timeline-rail"/)
    assert.match(selfHtml, /class="chat-avatar"/)
    assert.match(selfHtml, /class="chat-bubble-head"/)
    assert.match(selfHtml, /class="chat-bubble-content"/)
    assert.match(selfHtml, /<span class="badge role manager">manager<\/span>/)
    assert.ok(!selfHtml.includes('chat-author-badge'))
    assert.ok(selfHtml.includes(formatDateHourMinute(new Date(selfEditedComment.created))))
    assert.match(selfHtml, /class="chat-edited-badge"/)
    assert.ok(selfHtml.includes('(edited)'))
    assert.match(selfHtml, /class="chat-reply-quote"/)
    assert.ok(selfHtml.includes('Bob Engineer'))
    assert.ok(selfHtml.includes('¶1'))
    assert.ok(selfHtml.includes('Edit'))

    const closePillHtml = renderWithContexts(
        selfUser,
        React.createElement(CommentView, {
            productId: 'prod-1',
            issueId: 'issue-1',
            commentId: 'c-close',
            comment: makeComment({
                commentId: 'c-close',
                userId: 'user-self',
                text: '',
                action: 'close'
            }),
            authorName: 'Alice Maker',
            authorRole: 'manager',
            issueAuthorId: 'user-self'
        })
    )
    assert.match(closePillHtml, /class="[^"]*chat-system-row timeline-item action-close[^"]*"/)
    assert.match(closePillHtml, /class="timeline-rail"/)
    assert.match(closePillHtml, /class="chat-system-pill-icon action-close"/)
    assert.match(closePillHtml, /class="chat-system-body"/)
    assert.match(closePillHtml, /class="chat-system-pill"/)
    assert.match(closePillHtml, /<span class="badge role manager">manager<\/span>/)
    assert.match(closePillHtml, /<span class="badge stroke chat-author-badge">Author<\/span>/)
    assert.ok(closePillHtml.includes('closed this issue'))
    assert.ok(closePillHtml.includes(formatDateHourMinute(new Date(1700000000000))))
    assert.ok(!closePillHtml.includes('class="chat-bubble"'))

    const reopenPillHtml = renderWithContexts(
        selfUser,
        React.createElement(CommentView, {
            productId: 'prod-1',
            issueId: 'issue-1',
            commentId: 'c-reopen',
            comment: makeComment({
                commentId: 'c-reopen',
                userId: 'user-other',
                text: '',
                action: 'reopen'
            }),
            authorName: 'Bob Engineer',
            members: [makeMember({ userId: 'user-other', role: 'customer' })],
            issueAuthorId: 'user-other'
        })
    )
    assert.match(reopenPillHtml, /class="[^"]*chat-system-row timeline-item action-reopen[^"]*"/)
    assert.match(reopenPillHtml, /class="chat-system-pill-icon action-reopen"/)
    assert.match(reopenPillHtml, /<span class="badge role customer">customer<\/span>/)
    assert.ok(reopenPillHtml.includes('reopened this issue'))
})

test('IssueThreadWorkspace SSR: date pills, timeline rail, inline composer card, reply bar & permission lock', () => {
    const selfUser = makeUser({ userId: 'user-self', name: 'Alice Maker' })
    const member = makeMember({ userId: 'user-self', role: 'engineer' })
    const otherMember = makeMember({ userId: 'user-other', memberId: 'mem-other', role: 'manager' })
    const members = [member, otherMember]

    const nowTs = new Date(2026, 5, 15, 12, 0, 0).getTime()
    const olderTs = new Date(2026, 5, 10, 8, 15, 0).getTime()
    const yesterdayTs = new Date(2026, 5, 14, 15, 30, 0).getTime()
    const todayTs = new Date(2026, 5, 15, 9, 45, 0).getTime()

    const comments: CommentRead[] = [
        makeComment({ commentId: 'c-1', created: olderTs, updated: olderTs, text: 'Older note' }),
        makeComment({ commentId: 'c-2', created: yesterdayTs, updated: yesterdayTs, text: 'Yesterday note' }),
        makeComment({ commentId: 'c-3', userId: 'user-self', created: todayTs, updated: todayTs, text: 'Today note' })
    ]

    const collapsedHtml = renderWithContexts(
        selfUser,
        React.createElement(IssueThreadWorkspace, {
            productId: 'prod-1',
            issueId: 'issue-1',
            issue: makeIssue({ state: 'open' }),
            comments,
            members,
            authorNamesById: { 'user-other': 'Bob', 'user-self': 'Alice Maker' },
            now: nowTs
        })
    )

    assert.match(collapsedHtml, /class="chat-date-separator timeline-item"/)
    assert.match(collapsedHtml, /class="timeline-date-dot"/)
    assert.match(collapsedHtml, /class="chat-date-separator-body"/)
    assert.match(collapsedHtml, /<span class="chat-date-pill">2026-06-10<\/span>/)
    assert.match(collapsedHtml, /<span class="chat-date-pill">Yesterday<\/span>/)
    assert.match(collapsedHtml, /<span class="chat-date-pill">Today<\/span>/)
    assert.match(collapsedHtml, /<span class="badge role manager">manager<\/span>/)
    assert.match(collapsedHtml, /<span class="badge role engineer">engineer<\/span>/)
    assert.match(collapsedHtml, /<span class="badge stroke chat-author-badge">Author<\/span>/)
    assert.match(collapsedHtml, /data-caddrive-composer-dock="true"/)
    assert.match(collapsedHtml, /issue-composer-dock is-collapsed/)
    assert.match(collapsedHtml, /class="timeline-rail is-composer-rail"/)
    assert.match(collapsedHtml, /class="composer-card-head"/)
    assert.ok(collapsedHtml.includes('Add a comment'))
    assert.ok(collapsedHtml.includes('Write a comment...'))
    assert.ok(collapsedHtml.includes('Attach'))
    assert.ok(collapsedHtml.includes('Part'))

    const collapsedDraftHtml = renderWithContexts(
        selfUser,
        React.createElement(IssueThreadWorkspace, {
            productId: 'prod-1',
            issueId: 'issue-1',
            issue: makeIssue({ state: 'open' }),
            comments,
            members,
            authorNamesById: { 'user-other': 'Bob', 'user-self': 'Alice Maker' },
            now: nowTs,
            initialComposerExpanded: false,
            initialComposerBody: 'Pending draft'
        })
    )
    assert.match(collapsedDraftHtml, /class="composer-draft-pill">Draft<\/span>/)

    const expandedOpenHtml = renderWithContexts(
        selfUser,
        React.createElement(IssueThreadWorkspace, {
            productId: 'prod-1',
            issueId: 'issue-1',
            issue: makeIssue({ state: 'open' }),
            comments,
            members,
            authorNamesById: { 'user-other': 'Bob', 'user-self': 'Alice Maker' },
            now: nowTs,
            initialComposerExpanded: true,
            initialComposerBody: 'Check **bolt**',
            initialReplyTo: {
                commentId: 'c-1',
                type: 'paragraph',
                index: 0,
                author: 'Bob',
                excerpt: 'Older note'
            }
        })
    )

    assert.match(expandedOpenHtml, /issue-composer-dock is-expanded/)
    assert.match(expandedOpenHtml, /class="timeline-rail is-composer-rail"/)
    assert.match(expandedOpenHtml, /class="composer-card-head"/)
    assert.match(expandedOpenHtml, /class="composer-card-body"/)
    assert.match(expandedOpenHtml, /data-caddrive-wysiwyg-editor="true"/)
    assert.match(expandedOpenHtml, /data-caddrive-attachment-dropzone="true"/)
    assert.match(expandedOpenHtml, /class="composer-reply-bar"/)
    assert.ok(expandedOpenHtml.includes('Replying to'))
    assert.ok(expandedOpenHtml.includes('Inline'))
    assert.ok(expandedOpenHtml.includes('Attach'))
    assert.ok(expandedOpenHtml.includes('Collapse'))
    assert.ok(expandedOpenHtml.includes('Send + Close'))
    assert.ok(!expandedOpenHtml.includes('Send + Reopen'))

    const expandedClosedHtml = renderWithContexts(
        selfUser,
        React.createElement(IssueThreadWorkspace, {
            productId: 'prod-1',
            issueId: 'issue-1',
            issue: makeIssue({ state: 'closed' }),
            comments,
            members,
            now: nowTs,
            initialComposerExpanded: true
        })
    )
    assert.ok(expandedClosedHtml.includes('Send + Reopen'))
    assert.ok(!expandedClosedHtml.includes('Send + Close'))

    const anonymousHtml = renderWithContexts(
        null,
        React.createElement(IssueThreadWorkspace, {
            productId: 'prod-1',
            issueId: 'issue-1',
            issue: makeIssue(),
            comments: [],
            members,
            now: nowTs
        })
    )
    assert.match(anonymousHtml, /class="chat-thread-list is-readonly"/)
    assert.ok(!anonymousHtml.includes('is-composer-rail'))
    assert.ok(!anonymousHtml.includes('Add a comment'))
    assert.ok(anonymousHtml.includes('Sign in to write a comment or attach 3D parts.'))
    assert.match(anonymousHtml, /href="\/auth\/email"/)

    const nonMemberHtml = renderWithContexts(
        makeUser({ userId: 'user-outsider', admin: false }),
        React.createElement(IssueThreadWorkspace, {
            productId: 'prod-1',
            issueId: 'issue-1',
            issue: makeIssue(),
            comments: [],
            members,
            now: nowTs
        })
    )
    assert.match(nonMemberHtml, /class="chat-thread-list is-readonly"/)
    assert.ok(!nonMemberHtml.includes('is-composer-rail'))
    assert.ok(nonMemberHtml.includes('Project member role required to comment.'))
})

test('ProductIssueComment & IssueThread.css satisfy view and styling contracts', () => {
    const toolbarContentSrc = resolveFrontendFile('src', 'scripts', 'components', 'views', 'ProductIssueCommentContent.tsx')
    assert.ok(toolbarContentSrc.includes("<Toolbar label='Issue toolbar'>"), 'ProductIssueCommentContent.tsx keeps Issue toolbar')
    assert.ok(toolbarContentSrc.includes('<ToolbarButton'), 'ProductIssueCommentContent.tsx uses ToolbarButton')
    assert.ok(toolbarContentSrc.includes('<ToolbarSpacer/>'), 'ProductIssueCommentContent.tsx places spacer before Delete issue')

    for (const viewFile of [
        'ProductIssueComment.tsx'
    ]) {
        const src = resolveFrontendFile('src', 'scripts', 'components', 'views', viewFile)
        assert.ok(src.includes('<IssueDetailToolbar'), `${viewFile} renders IssueDetailToolbar`)
        assert.ok(src.includes('buildIssueStageContextActions('), `${viewFile} builds stage context actions`)
        assert.ok(src.includes('<ConfirmDialog'), `${viewFile} renders ConfirmDialog for issue actions`)
        assert.ok(src.includes("title='Delete issue?'"), `${viewFile} includes Delete issue confirm dialog`)
        assert.ok(src.includes('IssueClient.deleteIssue('), `${viewFile} calls IssueClient.deleteIssue`)
        assert.ok(src.includes('CommentClient.addComment('), `${viewFile} calls CommentClient.addComment for close/reopen`)
        assert.ok(src.includes('history.replace(issuesListPath)'), `${viewFile} redirects to issues list after deleting issue`)
        assert.ok(src.includes('product.deleted ? (') && src.includes('<Redirect to={issuesListPath}/>'), `${viewFile} redirects deleted issue to issues list and deleted product to root`)
        assert.ok(src.includes('onClearError={() => setDeleteError(undefined)}'), `${viewFile} wires delete ConfirmDialog onClearError`)
        assert.ok(src.includes('onClearError={() => setToggleError(undefined)}'), `${viewFile} wires toggle ConfirmDialog onClearError`)
        assert.ok(src.includes("<div className='header'>"), `${viewFile} preserves header`)
        assert.ok(src.includes('<IssueThreadWorkspace'), `${viewFile} renders IssueThreadWorkspace`)
        assert.ok(src.includes('<ProductView3D'), `${viewFile} renders ProductView3D`)
        assert.ok(src.includes('enablePartDrag={canEdit}'), `${viewFile} wires enablePartDrag`)
        assert.ok(src.includes('partReferenceDragMode={partReferenceDragMode}'), `${viewFile} wires partReferenceDragMode`)
        assert.ok(src.includes('collectModelPartOptions'), `${viewFile} collects model part options`)
        assert.ok(src.includes('collectPartsFromMarkdown'), `${viewFile} highlights referenced parts`)
        assert.ok(src.includes('variantTreeSelection={true}'), `${viewFile} enables variant tree selection`)
        assert.ok(src.includes('revealObjectRequest={revealObjectRequest}'), `${viewFile} wires revealObjectRequest`)
        assert.ok(src.includes('parseUvrSubmodelName'), `${viewFile} inspects UVR submodel tier on 3D/tree clicks`)
        assert.ok(src.includes("tier === 'feature'"), `${viewFile} skips comment composer open when clicking UVR feature nodes`)
        assert.ok(src.includes("text: 'Model view'"), `${viewFile} keeps Model view footer item`)
        assert.ok(!src.includes('<NavLink'), `${viewFile} avoids legacy NavLink`)
        assert.ok(!src.includes("className='button"), `${viewFile} avoids legacy button class`)
    }

    const css = resolveFrontendFile('src', 'styles', 'widgets', 'IssueThread.css')
    for (const selector of [
        '.issue-thread-workspace',
        '.timeline-rail',
        '.timeline-date-dot',
        '.chat-bubble-head',
        '.chat-bubble-identity',
        '.chat-bubble-content',
        '.chat-message-row.is-self',
        '.chat-message-row.is-issue-author',
        '.chat-system-pill',
        '.chat-system-pill-icon',
        '.chat-reply-quote',
        '.issue-composer-dock',
        '.composer-card-head',
        '.wysiwyg-editor',
        '.caddrive-drag-ghost-pill'
    ]) {
        assert.ok(css.includes(selector), `IssueThread.css must define ${selector}`)
    }

    assert.ok(!css.includes('.is-incoming'), 'IssueThread.css must remove legacy WhatsApp .is-incoming selector')
    assert.ok(
        !css.includes('.chat-message-row.is-incoming .chat-bubble::before'),
        'IssueThread.css must remove incoming WhatsApp bubble tail'
    )
    assert.ok(
        !css.includes('.chat-message-row.is-self .chat-bubble::after'),
        'IssueThread.css must remove outgoing WhatsApp bubble tail'
    )

    const composerDockBlockMatch = css.match(/\.issue-composer-dock\s*\{([^}]*)\}/)
    assert.ok(composerDockBlockMatch, 'IssueThread.css must define .issue-composer-dock block')
    const composerDockBlock = composerDockBlockMatch[1]
    assert.match(composerDockBlock, /position:\s*static\s*;/)
    assert.ok(!/position:\s*(?:sticky|fixed)/.test(composerDockBlock), '.issue-composer-dock must stay inline (static)')

    const threadListBlockMatch = css.match(/\.chat-thread-list\s*\{([^}]*)\}/)
    assert.ok(threadListBlockMatch, 'IssueThread.css must define .chat-thread-list block')
    assert.match(threadListBlockMatch[1], /flex:\s*0\s+0\s+auto\s*;/)

    const workspaceBlockMatch = css.match(/div\.widget\.issue_thread\.issue-thread-workspace\s*\{([^}]*)\}/)
    assert.ok(workspaceBlockMatch, 'IssueThread.css must define workspace block')
    assert.ok(!/min-height:\s*100%/.test(workspaceBlockMatch[1]), 'workspace must not force 100% min-height')

    const dateSeparatorMatch = css.match(/\.timeline-item\.chat-date-separator\s*\{([^}]*)\}/)
    assert.ok(dateSeparatorMatch, 'IssueThread.css must define .timeline-item.chat-date-separator grid layout')
    assert.match(dateSeparatorMatch[1], /display:\s*grid\s*;/)
    assert.match(dateSeparatorMatch[1], /grid-template-rows:\s*auto\s+var\(--space-lg\)\s*;/)

    const dateRailCapsMatch = css.match(/\.chat-date-separator\s*>\s*\.timeline-rail::before,\s*\.chat-date-separator\s*>\s*\.timeline-rail::after\s*\{([^}]*)\}/)
    assert.ok(dateRailCapsMatch, 'IssueThread.css must symmetrically center .timeline-date-dot between ::before and ::after')
    assert.match(dateRailCapsMatch[1], /flex:\s*1\s+1\s+0\s*;/)

    const dateSeparatorBodyMatch = css.match(/\.chat-date-separator-body\s*\{([^}]*)\}/)
    assert.ok(dateSeparatorBodyMatch, 'IssueThread.css must define .chat-date-separator-body block')
    assert.match(dateSeparatorBodyMatch[1], /padding-bottom:\s*0\s*;/)
    assert.match(dateSeparatorBodyMatch[1], /align-items:\s*center\s*;/)

    const datePillMatch = css.match(/\.chat-date-pill\s*\{([^}]*)\}/)
    assert.ok(datePillMatch, 'IssueThread.css must define .chat-date-pill block')
    assert.match(datePillMatch[1], /line-height:\s*1rem\s*;/)
})
