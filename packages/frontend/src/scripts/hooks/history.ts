import { useHistory } from 'react-router'

export type HistoryTarget = string | {
    pathname: string
    search?: string
    hash?: string
    state?: unknown
}

export function useAsyncHistory() {
    const history = useHistory()

    async function go(total: number) {
        return new Promise<void>(resolve => {
            const unregister = history.listen(() => {
                unregister()
                resolve()
            })
            history.go(total)
        })
    }

    async function goBack() {
        return new Promise<void>(resolve => {
            const unregister = history.listen(() => {
                unregister()
                resolve()
            })
            history.goBack()
        })
    }

    async function replace(target: HistoryTarget) {
        return new Promise<void>(resolve => {
            const unregister = history.listen(() => {
                unregister()
                resolve()
            })
            if (typeof target === 'string') {
                history.replace(target)
            } else {
                history.replace(target)
            }
        })
    }

    async function push(target: HistoryTarget) {
        return new Promise<void>(resolve => {
            const unregister = history.listen(() => {
                unregister()
                resolve()
            })
            if (typeof target === 'string') {
                history.push(target)
            } else {
                history.push(target)
            }
        })
    }

    return { go, goBack, replace, push }
}
