import * as React from 'react'

import { AttachmentClient } from 'productboard-client'

import { AttachmentRef } from '../../functions/commentContent'

export function useAttachmentUrl(ref: Pick<AttachmentRef, 'productId' | 'attachmentId' | 'name'> | null | undefined): string | undefined {
    const [url, setUrl] = React.useState<string>()
    React.useEffect(() => {
        if (!ref || !ref.productId || !ref.attachmentId || !ref.name) {
            setUrl(undefined)
            return undefined
        }
        let active = true
        AttachmentClient.getAttachmentUrl(ref.productId, ref.attachmentId, ref.name)
            .then(resolved => {
                if (active) {
                    setUrl(resolved)
                }
            })
            .catch(() => {
                if (active) {
                    setUrl(undefined)
                }
            })
        return () => {
            active = false
        }
    }, [ref?.productId, ref?.attachmentId, ref?.name])
    return url
}

export const AuthorizedAttachmentAnchor: React.FC<
    React.AnchorHTMLAttributes<HTMLAnchorElement> & {
        attachmentRef: Pick<AttachmentRef, 'productId' | 'attachmentId' | 'name'>
    }
> = props => {
    const { attachmentRef, children, ...rest } = props
    const url = useAttachmentUrl(attachmentRef)
    return (
        <a {...rest} href={url || '#'} target='_blank' rel='noopener noreferrer'>
            {children}
        </a>
    )
}

export const AuthorizedAttachmentImage: React.FC<
    React.ImgHTMLAttributes<HTMLImageElement> & {
        attachmentRef: Pick<AttachmentRef, 'productId' | 'attachmentId' | 'name'>
        wrapInLink?: boolean
    }
> = props => {
    const { attachmentRef, wrapInLink = true, ...rest } = props
    const url = useAttachmentUrl(attachmentRef)
    if (!url) {
        return <span className='attachment-loading'>Loading {attachmentRef.name}...</span>
    }
    const imgEl = <img {...rest} src={url}/>
    if (!wrapInLink) {
        return imgEl
    }
    return (
        <a href={url} target='_blank' rel='noopener noreferrer'>
            {imgEl}
        </a>
    )
}
