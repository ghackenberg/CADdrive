import * as React from 'react'

import { CacheAPI } from 'productboard-client'
import { CommentRead, IssueRead, UserRead } from 'productboard-common'

import { useIssues } from './list'

type Unsubscribe = () => void

function recompute(issues: IssueRead[]) {
    const value: {[issueId: string]: CommentRead[]} = {}
    for (const issue of issues || []) {
        value[issue.issueId] = CacheAPI.getComments(issue.productId, issue.issueId)
    }
    return value
}

export function useIssuesComments(productId: string, milestoneId?: string) {
    const issues = useIssues(productId, milestoneId)

    const initialIssuesComments: {[issueId: string]: CommentRead[]} = recompute(issues)

    const [issuesComments, setIssuesComments] = React.useState(initialIssuesComments)

    React.useEffect(() => {
        const unsubscribes: Unsubscribe[] = []
        for (const issue of issues || []) {
            const unsubscribe = CacheAPI.subscribeComments(productId, issue.issueId, () => {
                setIssuesComments(recompute(issues))
            })
            unsubscribes.push(unsubscribe)
        }
        return () => {
            for (const unsubscribe of unsubscribes) {
                unsubscribe()
            }
        }
    }, [issues])

    return issuesComments
}

function recomputeUsers(userIds: string[]): Record<string, UserRead | undefined> {
    const next: Record<string, UserRead | undefined> = {}
    for (const userId of userIds) {
        next[userId] = CacheAPI.getUser(userId)
    }
    return next
}

export function useUsersMap(userIds: string[]): Record<string, UserRead | undefined> {
    const uniqueIds = React.useMemo(
        () => Array.from(new Set(userIds.filter(Boolean))).sort(),
        [userIds.join('|')]
    )

    const [usersById, setUsersById] = React.useState<Record<string, UserRead | undefined>>(
        () => recomputeUsers(uniqueIds)
    )

    React.useEffect(() => {
        if (uniqueIds.length === 0) {
            setUsersById({})
            return undefined
        }

        let active = true
        let initializing = true
        const unsubscribes: Unsubscribe[] = []

        for (const userId of uniqueIds) {
            const unsubscribe = CacheAPI.subscribeUser(userId, user => {
                if (!active || initializing) {
                    return
                }
                setUsersById(prev => (prev[userId] === user ? prev : { ...prev, [userId]: user }))
            })
            unsubscribes.push(unsubscribe)
        }

        initializing = false
        setUsersById(recomputeUsers(uniqueIds))

        return () => {
            active = false
            for (const unsubscribe of unsubscribes) {
                unsubscribe()
            }
        }
    }, [uniqueIds])

    return usersById
}

export function useAuthorizedFileUrls(
    fileIdsByKey: Record<string, string | undefined>,
    productIdHint?: string
): Record<string, string | undefined> {
    const serializedEntries = React.useMemo(
        () => Object.keys(fileIdsByKey)
            .sort()
            .filter(key => Boolean(fileIdsByKey[key]))
            .map(key => `${key}=${fileIdsByKey[key]}`)
            .join('|'),
        [fileIdsByKey]
    )

    const [urlsByKey, setUrlsByKey] = React.useState<Record<string, string | undefined>>({})

    React.useEffect(() => {
        if (
            !serializedEntries ||
            typeof Blob === 'undefined' ||
            typeof URL === 'undefined' ||
            typeof URL.createObjectURL !== 'function'
        ) {
            setUrlsByKey({})
            return undefined
        }

        let active = true
        const createdUrls: string[] = []
        const entries = serializedEntries.split('|').map(pair => {
            const sep = pair.indexOf('=')
            return [pair.slice(0, sep), pair.slice(sep + 1)] as const
        })

        Promise.all(
            entries.map(async ([key, fileId]) => {
                try {
                    const buffer = await CacheAPI.loadFile(fileId, productIdHint)
                    if (!active || !buffer || buffer.byteLength === 0) {
                        return [key, undefined] as const
                    }
                    const objectUrl = URL.createObjectURL(new Blob([buffer]))
                    createdUrls.push(objectUrl)
                    return [key, objectUrl] as const
                } catch {
                    return [key, undefined] as const
                }
            })
        ).then(results => {
            if (!active) {
                for (const url of createdUrls) {
                    URL.revokeObjectURL(url)
                }
                return
            }
            const next: Record<string, string | undefined> = {}
            for (const [key, url] of results) {
                if (url) {
                    next[key] = url
                }
            }
            setUrlsByKey(next)
        })

        return () => {
            active = false
            for (const url of createdUrls) {
                URL.revokeObjectURL(url)
            }
        }
    }, [serializedEntries, productIdHint])

    return urlsByKey
}