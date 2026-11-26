import * as React from 'react'
import { MouseEvent } from "react"

import * as jsxRuntime from 'react/jsx-runtime'
import rehypeMermaid from 'rehype-mermaid'
import rehypeReact, { Options } from "rehype-react"
import remarkParse from "remark-parse"
import remarkRehype from "remark-rehype"
import { unified } from "unified"

import { AttachmentClient } from 'productboard-client'
import { CommentRead } from 'productboard-common'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const JSX_RUNTIME: any = jsxRuntime

const PART_REGEX = /\/products\/(.*)\/versions\/(.*)\/objects\/(.*)/

const ATTACHMENT_REGEX = /(?:\/rest\/products\/([^/]+)|\/attachments\/([^/]+))(?:\/attachments)?\/([^/]+)\/(.+)/

function parseAttachmentRef(url: string): { productId: string; attachmentId: string; name: string } | null {
    const legacyMatch = /\/rest\/products\/([^/]+)\/attachments\/([^/]+)\/(.+)/.exec(url)
    if (legacyMatch) {
        return {
            productId: legacyMatch[1],
            attachmentId: legacyMatch[2],
            name: decodeURIComponent(legacyMatch[3])
        }
    }
    const cleanMatch = /\/attachments\/([^/]+)\/([^/]+)\/(.+)/.exec(url)
    if (cleanMatch) {
        return {
            productId: cleanMatch[1],
            attachmentId: cleanMatch[2],
            name: decodeURIComponent(cleanMatch[3])
        }
    }
    return null
}

function useAttachmentUrl(ref: { productId: string; attachmentId: string; name: string } | null): string | undefined {
    const [url, setUrl] = React.useState<string>()
    React.useEffect(() => {
        if (!ref) {
            setUrl(undefined)
            return undefined
        }
        let active = true
        AttachmentClient.getAttachmentUrl(ref.productId, ref.attachmentId, ref.name)
            .then(resolved => active && setUrl(resolved))
            .catch(() => active && setUrl(undefined))
        return () => { active = false }
    }, [ref?.productId, ref?.attachmentId, ref?.name])
    return url
}

const AuthorizedAttachmentAnchor = (props: React.AnchorHTMLAttributes<HTMLAnchorElement> & { attachmentRef: { productId: string; attachmentId: string; name: string } }) => {
    const { attachmentRef, ...rest } = props
    const url = useAttachmentUrl(attachmentRef)
    return <a {...rest} href={url || '#'} target='_blank' rel='noopener noreferrer'/>
}

const AuthorizedAttachmentImage = (props: React.ImgHTMLAttributes<HTMLImageElement> & { attachmentRef: { productId: string; attachmentId: string; name: string } }) => {
    const { attachmentRef, ...rest } = props
    const url = useAttachmentUrl(attachmentRef)
    if (!url) {
        return <span>Loading {attachmentRef.name}...</span>
    }
    return <a href={url} target='_blank' rel='noopener noreferrer'><img {...rest} src={url}/></a>
}

export interface Part {
    productId: string
    versionId: string
    objectPath: string
    objectName: string
}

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
    for (const child of parent.children) {
        if (child.type == 'link') {
            const match = PART_REGEX.exec(child.url)
            if (match) {
                const productId = match[1]
                const versionId = match[2]
                const objectPath = match[3]
                const objectName = child.children.length == 1 && child.children[0].type == 'text' && child.children[0].value
                const part = { productId, versionId, objectPath, objectName }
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
                // Part
                const match = PART_REGEX.exec(props.href || '')
                if (match) {
                    const productId = match[1]
                    const versionId = match[2]
                    const objectPath = match[3]
                    const objectName = props.children.toString()
                    const part = { productId, versionId, objectPath, objectName }
                    return <a {...props} onMouseOver={event => handleMouseOver(event, part)} onMouseOut={event => handleMouseOut(event, part)} onClick={event => handleClick(event, part)}/>
                }
                // Attachment
                const attRef = ATTACHMENT_REGEX.test(props.href || '') ? parseAttachmentRef(props.href || '') : null
                if (attRef) {
                    return <AuthorizedAttachmentAnchor {...props} attachmentRef={attRef}/>
                }

                return <a {...props} target='_blank'/>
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