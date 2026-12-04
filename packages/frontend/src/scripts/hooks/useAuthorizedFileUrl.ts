import * as React from 'react'

import { CacheAPI } from 'productboard-client'

export function canCreateObjectUrl(): boolean {
    return (
        typeof Blob !== 'undefined' &&
        typeof URL !== 'undefined' &&
        typeof URL.createObjectURL === 'function'
    )
}

export function createAuthorizedObjectUrl(buffer: ArrayBuffer | null | undefined): string | undefined {
    if (!buffer || buffer.byteLength === 0 || !canCreateObjectUrl()) {
        return undefined
    }
    return URL.createObjectURL(new Blob([buffer]))
}

export function revokeAuthorizedObjectUrl(url: string | undefined): void {
    if (url && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(url)
    }
}

export function useAuthorizedFileUrl(fileId: string | undefined): string | undefined {
    const [objectUrl, setObjectUrl] = React.useState<string>()

    React.useEffect(() => {
        if (!fileId || !canCreateObjectUrl()) {
            setObjectUrl(undefined)
            return undefined
        }

        let active = true
        let createdUrl: string | undefined
        setObjectUrl(undefined)

        CacheAPI.loadFile(fileId).then(buffer => {
            if (!active) {
                return
            }
            const nextUrl = createAuthorizedObjectUrl(buffer)
            if (!nextUrl) {
                setObjectUrl(undefined)
                return
            }
            createdUrl = nextUrl
            setObjectUrl(createdUrl)
        }).catch(() => {
            if (active) {
                setObjectUrl(undefined)
            }
        })

        return () => {
            active = false
            revokeAuthorizedObjectUrl(createdUrl)
        }
    }, [fileId])

    return objectUrl
}
