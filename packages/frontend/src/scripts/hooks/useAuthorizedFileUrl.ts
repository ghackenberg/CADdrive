import * as React from 'react'

import { CacheAPI } from 'productboard-client'

export function useAuthorizedFileUrl(fileId: string | undefined): string | undefined {
    const [objectUrl, setObjectUrl] = React.useState<string>()

    React.useEffect(() => {
        if (!fileId) {
            setObjectUrl(undefined)
            return undefined
        }

        let active = true
        let createdUrl: string | undefined

        CacheAPI.loadFile(fileId).then(buffer => {
            if (!active) {
                return
            }
            const blob = new Blob([buffer])
            createdUrl = URL.createObjectURL(blob)
            setObjectUrl(createdUrl)
        }).catch(() => {
            if (active) {
                setObjectUrl(undefined)
            }
        })

        return () => {
            active = false
            if (createdUrl) {
                URL.revokeObjectURL(createdUrl)
            }
        }
    }, [fileId])

    return objectUrl
}
