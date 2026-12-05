import * as React from 'react'
import { MouseEvent } from "react"

import * as jsxRuntime from 'react/jsx-runtime'
import rehypeMermaid from 'rehype-mermaid'
import rehypeReact, { Options } from "rehype-react"
import remarkParse from "remark-parse"
import remarkRehype from "remark-rehype"
import { unified } from "unified"

import { CommentRead } from 'productboard-common'

import {
    ATTACHMENT_REGEX,
    PART_REGEX,
    Part,
    parseAttachmentRef,
    parseCommentRefHref,
    parsePartHref
} from './commentContent'
import { AuthorizedAttachmentAnchor, AuthorizedAttachmentImage } from '../components/widgets/AuthorizedAttachment'

export { PART_REGEX }
export type { Part }

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const JSX_RUNTIME: any = jsxRuntime

type Handler = (event: MouseEvent<HTMLAnchorElement>, part: Part) => void

export function collectCommentParts(comments: {[id: string]: CommentRead[]}) {
    const commentPartsNew: {[id: string]: Part[]} = {}
    for (const issueId of Object.keys(comments || {})) {
        for (const comment of comments[issueId] || []) {
            const parts: Part[] = []
            collectParts(comment.text, parts)
            commentPartsNew[comment.commentId] = parts
        }
    }
    return commentPartsNew
}

export function collectParts(text: string, parts: Part[] = []) {
    const parser = unified().use(remarkParse)
    collectPartsInternal(parser.parse(text), parts)
    return parts
}

type Node = { type: string, value?: string, url?: string, children?: Node[] }

function collectPartsInternal(parent: Node, parts: Part[]) {
    for (const child of parent.children || []) {
        if (child.type == 'link' && child.url) {
            const label = child.children && child.children.length == 1 && child.children[0].type == 'text'
                ? (child.children[0].value || '')
                : ''
            const part = parsePartHref(child.url, label)
            if (part) {
                parts.push(part)
            }
        }
        if ('children' in child) {
            collectPartsInternal(child, parts)
        }
    }
}

export function createProcessor(handleMouseOver: Handler, handleMouseOut: Handler, handleClick: Handler, mermaid: boolean) {
    const options: Options = {
        ...JSX_RUNTIME,
        components: {
            a: props => {
                const label = props.children !== undefined && props.children !== null ? String(props.children) : ''
                // Part
                const part = parsePartHref(props.href || '', label)
                if (part) {
                    return <a {...props} onMouseOver={event => handleMouseOver(event, part)} onMouseOut={event => handleMouseOut(event, part)} onClick={event => handleClick(event, part)}/>
                }
                // Comment citation
                const citation = parseCommentRefHref(props.href || '', label)
                if (citation) {
                    return <a {...props} className='comment-ref-badge'/>
                }
                // Attachment
                const attRef = ATTACHMENT_REGEX.test(props.href || '') ? parseAttachmentRef(props.href || '') : null
                if (attRef) {
                    return <AuthorizedAttachmentAnchor {...props} attachmentRef={attRef}/>
                }

                return <a {...props} target='_blank' rel='noopener noreferrer'/>
            },
            img: props => {
                const attRef = ATTACHMENT_REGEX.test(props.src || '') ? parseAttachmentRef(props.src || '') : null
                if (attRef) {
                    return <AuthorizedAttachmentImage {...props} attachmentRef={attRef}/>
                }

                return <img {...props}/>
            }
        }
    }
    const rehype = unified().use(remarkParse).use(remarkRehype)
    if (mermaid) {
        return rehype.use(rehypeMermaid).use(rehypeReact, options)
    } else {
        return rehype.use(rehypeReact, options)
    }
}