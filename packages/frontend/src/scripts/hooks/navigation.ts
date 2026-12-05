import * as React from 'react'

import { useDisplayLocation } from '../contexts/DisplayLocation'
import { buildModalLinkState, getModalBackgroundPath, isModalRoute, parseRouteTarget } from '../functions/routes'
import {
    AUTH_0,
    AUTH_1,
    PRODUCTS_1,
    PRODUCTS_2,
    PRODUCTS_3,
    PRODUCTS_4,
    PRODUCTS_5,
    PRODUCTS_6,
    USERS_0,
    USERS_1,
    USERS_2
} from '../pattern'
import { HistoryTarget, useAsyncHistory } from './history'

export interface RootInitHistoryStep {
    method: 'replace' | 'push'
    target: HistoryTarget
}

export function extractEmulatorSearch(search?: string | null): string {
    if (!search) {
        return ''
    }
    const value = new URLSearchParams(search).get('useEmulators')
    if (value === null) {
        return ''
    }
    const params = new URLSearchParams()
    params.set('useEmulators', value)
    return `?${params.toString()}`
}

export function mergeEmulatorSearch(targetSearch?: string | null, currentSearch?: string | null): string {
    const targetParams = new URLSearchParams(targetSearch || '')
    if (!targetParams.has('useEmulators') && currentSearch) {
        const currentEmulator = new URLSearchParams(currentSearch).get('useEmulators')
        if (currentEmulator !== null) {
            targetParams.set('useEmulators', currentEmulator)
        }
    }
    const serialized = targetParams.toString()
    return serialized ? `?${serialized}` : ''
}

export function resolveNavigationTarget(
    target: { pathname?: string | null; search?: string | null; hash?: string | null },
    currentSearch?: string | null
): string {
    const pathname = target.pathname || '/'
    const search = mergeEmulatorSearch(target.search, currentSearch)
    const hash = target.hash || ''
    return `${pathname}${search}${hash}`
}

export function buildRootInitHistoryPlan(location: {
    pathname: string
    search?: string
    hash?: string
}): RootInitHistoryStep[] {
    const path = location.pathname
    const search = location.search || ''
    const hash = location.hash || ''
    const emulatorSearch = extractEmulatorSearch(search)
    const withEmulator = (baseTarget: string) => resolveNavigationTarget(parseRouteTarget(baseTarget), emulatorSearch)
    const modalStep = (modalPath: string, bgTarget: string): RootInitHistoryStep => {
        const parsedBg = parseRouteTarget(bgTarget)
        return {
            method: 'push',
            target: {
                pathname: modalPath,
                search,
                hash,
                state: buildModalLinkState({
                    pathname: parsedBg.pathname,
                    search: mergeEmulatorSearch(parsedBg.search, emulatorSearch),
                    hash: parsedBg.hash
                })
            }
        }
    }

    const auth1 = AUTH_1.exec(path)
    if (auth1) {
        return [
            { method: 'replace', target: withEmulator('/products') },
            { method: 'push', target: `/auth/email${search}${hash}` }
        ]
    }

    if (AUTH_0.test(path)) {
        return [
            { method: 'replace', target: withEmulator('/products') },
            { method: 'push', target: `/auth${search}${hash}` }
        ]
    }

    const users2 = USERS_2.exec(path)
    if (users2) {
        if (users2[2] === 'settings') {
            const modalPath = `/users/${users2[1]}/settings`
            const bgPath = getModalBackgroundPath(modalPath)
            return [
                { method: 'replace', target: withEmulator(bgPath) },
                modalStep(modalPath, bgPath)
            ]
        }
        return [
            { method: 'replace', target: withEmulator('/products') },
            { method: 'push', target: `/users/${users2[1]}/${users2[2]}${search}${hash}` }
        ]
    }

    const users1 = USERS_1.exec(path)
    if (users1) {
        return [
            { method: 'replace', target: withEmulator('/products') },
            { method: 'push', target: `/users/${users1[1]}${search}${hash}` }
        ]
    }

    if (USERS_0.test(path)) {
        return [
            { method: 'replace', target: withEmulator('/products') },
            { method: 'push', target: `/users${search}${hash}` }
        ]
    }

    const products6 = PRODUCTS_6.exec(path)
    if (products6) {
        if (products6[4] == 'issues' && products6[6] == 'settings') {
            const bgPath = getModalBackgroundPath(path)
            if (products6[2] === 'milestones') {
                const steps: RootInitHistoryStep[] = [
                    { method: 'replace', target: withEmulator('/products') }
                ]
                if (products6[5] != 'new') {
                    steps.push({
                        method: 'push',
                        target: withEmulator(`/products/${products6[1]}/issues?scope=${encodeURIComponent(products6[3])}`)
                    })
                }
                steps.push({ method: 'push', target: withEmulator(bgPath) })
                steps.push(modalStep(path, bgPath))
                return steps
            }
            const steps: RootInitHistoryStep[] = [
                { method: 'replace', target: withEmulator('/products') },
                { method: 'push', target: withEmulator(`/products/${products6[1]}/${products6[2]}`) }
            ]
            if (products6[5] != 'new') {
                steps.push({
                    method: 'push',
                    target: withEmulator(`/products/${products6[1]}/${products6[2]}/${products6[3]}/${products6[4]}`)
                })
            }
            steps.push({ method: 'push', target: withEmulator(bgPath) })
            steps.push(modalStep(path, bgPath))
            return steps
        }
        return [
            { method: 'replace', target: withEmulator('/products') },
            { method: 'push', target: withEmulator(`/products/${products6[1]}/${products6[2]}`) },
            { method: 'push', target: withEmulator(`/products/${products6[1]}/${products6[2]}/${products6[3]}/${products6[4]}`) },
            {
                method: 'push',
                target: `/products/${products6[1]}/${products6[2]}/${products6[3]}/${products6[4]}/${products6[5]}/${products6[6]}${search}${hash}`
            }
        ]
    }

    const products5 = PRODUCTS_5.exec(path)
    if (products5) {
        return [
            { method: 'replace', target: withEmulator('/products') },
            { method: 'push', target: withEmulator(`/products/${products5[1]}/${products5[2]}`) },
            { method: 'push', target: withEmulator(`/products/${products5[1]}/${products5[2]}/${products5[3]}/${products5[4]}`) },
            {
                method: 'push',
                target: `/products/${products5[1]}/${products5[2]}/${products5[3]}/${products5[4]}/${products5[5]}${search}${hash}`
            }
        ]
    }

    const products4 = PRODUCTS_4.exec(path)
    if (products4) {
        if (isModalRoute(path)) {
            const bgPath = getModalBackgroundPath(path)
            if (products4[2] === 'milestones') {
                const steps: RootInitHistoryStep[] = [
                    { method: 'replace', target: withEmulator('/products') }
                ]
                if (products4[3] !== 'new') {
                    steps.push({ method: 'push', target: withEmulator(`/products/${products4[1]}/issues`) })
                }
                steps.push({ method: 'push', target: withEmulator(bgPath) })
                steps.push(modalStep(path, bgPath))
                return steps
            }
            const tabPath = `/products/${products4[1]}/${products4[2]}`
            const steps: RootInitHistoryStep[] = [
                { method: 'replace', target: withEmulator('/products') }
            ]
            if (bgPath !== tabPath) {
                steps.push({ method: 'push', target: withEmulator(tabPath) })
            }
            steps.push({ method: 'push', target: withEmulator(bgPath) })
            steps.push(modalStep(path, bgPath))
            return steps
        }
        return [
            { method: 'replace', target: withEmulator('/products') },
            { method: 'push', target: withEmulator(`/products/${products4[1]}/${products4[2]}`) },
            { method: 'push', target: `/products/${products4[1]}/${products4[2]}/${products4[3]}/${products4[4]}${search}${hash}` }
        ]
    }

    const products3 = PRODUCTS_3.exec(path)
    if (products3) {
        return [
            { method: 'replace', target: withEmulator('/products') },
            { method: 'push', target: withEmulator(`/products/${products3[1]}/${products3[2]}`) },
            { method: 'push', target: `/products/${products3[1]}/${products3[2]}/${products3[3]}${search}${hash}` }
        ]
    }

    const products2 = PRODUCTS_2.exec(path)
    if (products2) {
        if (isModalRoute(path)) {
            const bgPath = getModalBackgroundPath(path)
            if (products2[1] === 'new') {
                return [
                    { method: 'replace', target: withEmulator(bgPath) },
                    modalStep(path, bgPath)
                ]
            }
            return [
                { method: 'replace', target: withEmulator('/products') },
                { method: 'push', target: withEmulator(bgPath) },
                modalStep(path, bgPath)
            ]
        }
        return [
            { method: 'replace', target: withEmulator('/products') },
            { method: 'push', target: `/products/${products2[1]}/${products2[2]}${search}${hash}` }
        ]
    }

    const products1 = PRODUCTS_1.exec(path)
    if (products1) {
        return [
            { method: 'replace', target: withEmulator('/products') },
            { method: 'push', target: `/products/${products1[1]}${search}${hash}` }
        ]
    }

    return [
        {
            method: 'replace',
            target: path === '/' || path === '/products' ? `/products${search}${hash}` : withEmulator('/products')
        }
    ]
}

export function useNavigationStack() {

    const { pathname, search, hash } = useDisplayLocation()
    const { go, replace } = useAsyncHistory()

    async function navigateTo(nextTarget: string) {
        const products6 = PRODUCTS_6.exec(pathname)
        if (products6) {
            if (products6[5] != 'new' && products6[6] == 'settings') {
                await go(hash ? -4 : -3)
            } else {
                await go(hash ? -3 : -2)
            }
        } else if (PRODUCTS_4.test(pathname)) {
            await go(hash ? -2 : -1)
        } else {
            hash && await go(-1)
        }
        await replace(nextTarget)
    }

    async function navigate(event: React.MouseEvent<HTMLAnchorElement>) {
        event.preventDefault()
        const fallbackSearch = search || (typeof window !== 'undefined' ? window.location?.search : '')
        const nextTarget = resolveNavigationTarget(event.currentTarget, fallbackSearch)
        await navigateTo(nextTarget)
    }

    return { navigate, navigateTo }
}