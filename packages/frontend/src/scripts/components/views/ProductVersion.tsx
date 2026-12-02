import * as React from 'react'
import { Fragment, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { Redirect, useLocation, useParams } from 'react-router'
import { NavLink } from 'react-router-dom'

import { CacheAPI, FileClient, UvrVersionSummary } from 'productboard-client'
import { VersionRead } from 'productboard-common'
import { CustomLDrawDocument, CustomLDrawModelPart, validateVersionsForMerge } from 'productboard-ldraw'

import { LoadingView } from './Loading'
import { UserContext } from '../../contexts/User'
import { VersionContext } from '../../contexts/Version'
import { deriveIdeaPathLabel, getPlainPartLabel, humanizeUvrIdentifier } from '../../functions/plainLabels'
import { computeColor, computeTree } from '../../functions/tree'
import { useProduct } from '../../hooks/entity'
import { useAsyncHistory } from '../../hooks/history'
import { useMembers, useVersions } from '../../hooks/list'
import { useAuthorizedFileUrl } from '../../hooks/useAuthorizedFileUrl'
import { isLDrawVersionType, loadVersionAsCustomLDrawDocument } from '../../hooks/useProductUvrSummaries'
import {
    BackIcon,
    CloseIcon,
    DownloadIcon,
    EditIcon,
    MergeIcon,
    PlusIcon,
    SearchIcon,
    ShowIcon,
    TreeIcon
} from '../icons/EditorIcons'
import { LegalFooter } from '../snippets/LegalFooter'
import { ProductFooter, ProductFooterItem } from '../snippets/ProductFooter'
import { ProductUserEmail } from '../values/ProductUserEmail'
import { ProductUserName } from '../values/ProductUserName'
import { ProductUserPicture } from '../values/ProductUserPicture'
import { ProductView3D } from '../widgets/ProductView3D'

import LoadIcon from '/src/images/load.png'
import PartIcon from '/src/images/part.png'
import SettingImg from '/src/images/setting.png'
import VersionIcon from '/src/images/version.png'

const SVG_HEIGHT = 33

const RATIO_TOTAL = 10
const RATIO_CURVE = 3

type VersionFilterType = 'all' | 'families' | 'ready' | 'ideas'

interface BomDeltaSummary {
    loading: boolean
    isLDraw: boolean
    addedCount: number
    removedCount: number
    changedCount: number
    items: string[]
    error?: string
}

function hsl(hue: number, saturation = 50, level = 50) {
    return `hsl(${hue}, ${saturation}%, ${level}%)`
}

function isVersionMergeable(version: VersionRead): boolean {
    return version.modelType === 'ldraw-model' && version.deltaType === 'ldraw-delta'
}

function collectBrickParts(doc: CustomLDrawDocument): CustomLDrawModelPart[] {
    const out: CustomLDrawModelPart[] = []
    const isBrickLine = (part: CustomLDrawModelPart) => {
        const lower = (part.name || '').trim().toLowerCase()
        return lower.length > 0
            && !lower.startsWith('ct_')
            && !lower.startsWith('ft_')
            && !lower.startsWith('pt_')
            && !part.submodel
    }
    for (const part of doc.parts || []) {
        if (isBrickLine(part)) {
            out.push(part)
        }
    }
    for (const sub of doc.submodels || []) {
        const subName = (sub.name || '').trim().toLowerCase()
        if (subName.startsWith('ct_') || subName.startsWith('ft_cst_')) {
            continue
        }
        for (const part of sub.parts || []) {
            if (isBrickLine(part)) {
                out.push(part)
            }
        }
    }
    return out
}

function computeBomDelta(docA: CustomLDrawDocument, docB: CustomLDrawDocument): Omit<BomDeltaSummary, 'loading' | 'isLDraw'> {
    const partsA = collectBrickParts(docA)
    const partsB = collectBrickParts(docB)

    const countByLabel = (parts: CustomLDrawModelPart[]) => {
        const map = new Map<string, number>()
        for (const part of parts) {
            const label = getPlainPartLabel(part.name)
            map.set(label, (map.get(label) || 0) + 1)
        }
        return map
    }

    const mapA = countByLabel(partsA)
    const mapB = countByLabel(partsB)
    const labels = Array.from(new Set([...mapA.keys(), ...mapB.keys()]))

    let addedCount = 0
    let removedCount = 0
    const items: string[] = []

    for (const label of labels) {
        const a = mapA.get(label) || 0
        const b = mapB.get(label) || 0
        if (b > a) {
            const diff = b - a
            addedCount += diff
            items.push(`+${diff} ${label}`)
        } else if (a > b) {
            const diff = a - b
            removedCount += diff
            items.push(`-${diff} ${label}`)
        }
    }

    const colorMapA = new Map<string, string>()
    for (const part of partsA) {
        if (part.id) {
            colorMapA.set(part.id, part.color)
        }
    }
    let changedCount = 0
    for (const part of partsB) {
        if (part.id && colorMapA.has(part.id) && colorMapA.get(part.id) !== part.color) {
            changedCount++
        }
    }

    return {
        addedCount,
        removedCount,
        changedCount,
        items: items.slice(0, 6)
    }
}

const AuthorizedVersionImage = ({ fileId }: { fileId: string }) => {
    const objectUrl = useAuthorizedFileUrl(fileId)
    return objectUrl ? (
        <img src={objectUrl} className='image' alt='Build thumbnail'/>
    ) : (
        <img src={LoadIcon} className='icon small animation spin' alt='Loading thumbnail'/>
    )
}

export interface ProductVersionProps {
    uvrSummaries?: Record<string, UvrVersionSummary>
    versionExtraActions?: (version: VersionRead) => React.ReactNode
    renderVersionBadges?: (version: VersionRead) => React.ReactNode
}

export const ProductVersionView: React.FC<ProductVersionProps> = ({
    uvrSummaries = {},
    versionExtraActions,
    renderVersionBadges
}) => {
    const { push } = useAsyncHistory()
    const { contextUser } = useContext(UserContext)
    const { contextVersion, setContextVersion } = useContext(VersionContext)
    const { hash } = useLocation()
    const { productId } = useParams<{ productId: string }>()

    const product = useProduct(productId)
    const members = useMembers(productId)
    const versions = useVersions(productId)

    const listScrollRef = useRef<HTMLDivElement>(null)
    const stageRef = useRef<HTMLDivElement>(null)

    const [searchQuery, setSearchQuery] = useState('')
    const [typeFilter, setTypeFilter] = useState<VersionFilterType>('all')
    const [pathFilter, setPathFilter] = useState<string>('')
    const [mergeIds, setMergeIds] = useState<string[]>([])
    const [compareIds, setCompareIds] = useState<string[]>([])
    const [compareActive, setCompareActive] = useState(false)
    const [splitRatio, setSplitRatio] = useState(0.5)
    const [bomDelta, setBomDelta] = useState<BomDeltaSummary | null>(null)

    const canAuthor = Boolean(
        contextUser && members && (
            contextUser.admin
            || members.some(member => member.userId == contextUser.userId && member.role != 'customer')
        )
    )

    const color = useMemo(() => computeColor(versions || []), [versions])
    const tree = useMemo(() => computeTree(versions || []), [versions])

    const orderedVersions = useMemo(
        () => (versions ? [...versions].reverse() : []),
        [versions]
    )

    const buildNumberById = useMemo(() => {
        const map: Record<string, number> = {}
        const chronological = [...(versions || [])].sort((a, b) => a.created - b.created)
        chronological.forEach((v, idx) => {
            map[v.versionId] = idx + 1
        })
        return map
    }, [versions])

    const ideaPathById = useMemo(() => {
        const map: Record<string, string> = {}
        if (!versions) {
            return map
        }
        for (const v of versions) {
            map[v.versionId] = deriveIdeaPathLabel(v, versions)
        }
        return map
    }, [versions])

    const branchLegend = useMemo(() => {
        const seen = new Map<string, number>()
        for (const v of orderedVersions) {
            const label = ideaPathById[v.versionId] || 'Main Line'
            if (!seen.has(label)) {
                seen.set(label, color[v.versionId] ?? 240)
            }
        }
        return Array.from(seen.entries()).map(([label, hue]) => ({ label, hue }))
    }, [orderedVersions, ideaPathById, color])

    const quickStartPills = useMemo(() => {
        const seen = new Set<string>()
        const pills: { versionId: string; preset: string; label: string }[] = []
        for (const v of orderedVersions) {
            const summary = uvrSummaries[v.versionId]
            if (!summary?.isUvr || !summary.is150Percent || summary.variantNames.length === 0) {
                continue
            }
            for (const preset of summary.variantNames) {
                const label = humanizeUvrIdentifier(preset)
                const key = label.toLowerCase()
                if (!key || seen.has(key)) {
                    continue
                }
                seen.add(key)
                pills.push({ versionId: v.versionId, preset, label })
                if (pills.length >= 6) {
                    return pills
                }
            }
        }
        return pills
    }, [orderedVersions, uvrSummaries])

    const isFiltered = searchQuery.trim().length > 0 || typeFilter !== 'all' || pathFilter.length > 0

    const displayedEntries = useMemo(() => {
        const query = searchQuery.trim().toLowerCase()
        return orderedVersions
            .map((version, originalIdx) => ({ version, originalIdx }))
            .filter(({ version }) => {
                const summary = uvrSummaries[version.versionId]
                const ideaLabel = ideaPathById[version.versionId] || 'Main Line'

                if (typeFilter === 'families' && !(summary?.isUvr && summary.is150Percent)) {
                    return false
                }
                if (typeFilter === 'ready' && !(summary?.isUvr && !summary.is150Percent)) {
                    return false
                }
                if (typeFilter === 'ideas' && summary?.isUvr && ideaLabel === 'Main Line') {
                    return false
                }
                if (pathFilter && ideaLabel !== pathFilter) {
                    return false
                }
                if (query) {
                    const user = CacheAPI.getUser(version.userId)
                    const buildNum = buildNumberById[version.versionId]
                    const haystack = [
                        version.description || '',
                        `build #${buildNum}`,
                        `build ${buildNum}`,
                        `${version.major}.${version.minor}.${version.patch}`,
                        `v${version.major}.${version.minor}.${version.patch}`,
                        ideaLabel,
                        ...(summary?.variantNames || []).map(humanizeUvrIdentifier),
                        user?.name || '',
                        user?.email || ''
                    ].join(' ').toLowerCase()
                    if (!haystack.includes(query)) {
                        return false
                    }
                }
                return true
            })
    }, [orderedVersions, uvrSummaries, ideaPathById, typeFilter, pathFilter, searchQuery, buildNumberById])

    const selectedMergeVersions = useMemo(() => {
        if (!versions) {
            return []
        }
        return mergeIds
            .map(id => versions.find(v => v.versionId === id))
            .filter((v): v is VersionRead => Boolean(v && isVersionMergeable(v)))
    }, [versions, mergeIds])

    const mergeValidation = useMemo(
        () => validateVersionsForMerge(selectedMergeVersions),
        [selectedMergeVersions]
    )

    const compareVersionA = useMemo(
        () => versions?.find(v => v.versionId === compareIds[0]),
        [versions, compareIds]
    )
    const compareVersionB = useMemo(
        () => versions?.find(v => v.versionId === compareIds[1]),
        [versions, compareIds]
    )

    const comparePairMergeValidation = useMemo(() => {
        if (!compareVersionA || !compareVersionB) {
            return { valid: false, reason: '' }
        }
        if (!isVersionMergeable(compareVersionA) || !isVersionMergeable(compareVersionB)) {
            return { valid: false, reason: '' }
        }
        return validateVersionsForMerge([compareVersionA, compareVersionB])
    }, [compareVersionA, compareVersionB])

    useEffect(() => {
        if (!compareActive || !compareVersionA || !compareVersionB) {
            setBomDelta(null)
            return undefined
        }
        if (!isLDrawVersionType(compareVersionA.modelType) || !isLDrawVersionType(compareVersionB.modelType)) {
            setBomDelta({
                loading: false,
                isLDraw: false,
                addedCount: 0,
                removedCount: 0,
                changedCount: 0,
                items: []
            })
            return undefined
        }
        let cancelled = false
        setBomDelta({
            loading: true,
            isLDraw: true,
            addedCount: 0,
            removedCount: 0,
            changedCount: 0,
            items: []
        })
        Promise.all([
            loadVersionAsCustomLDrawDocument(compareVersionA),
            loadVersionAsCustomLDrawDocument(compareVersionB)
        ])
            .then(([docA, docB]) => {
                if (cancelled) {
                    return
                }
                if (!docA || !docB) {
                    setBomDelta({
                        loading: false,
                        isLDraw: false,
                        addedCount: 0,
                        removedCount: 0,
                        changedCount: 0,
                        items: []
                    })
                    return
                }
                const delta = computeBomDelta(docA, docB)
                setBomDelta({
                    loading: false,
                    isLDraw: true,
                    ...delta
                })
            })
            .catch(err => {
                if (!cancelled) {
                    setBomDelta({
                        loading: false,
                        isLDraw: true,
                        addedCount: 0,
                        removedCount: 0,
                        changedCount: 0,
                        items: [],
                        error: err instanceof Error ? err.message : String(err)
                    })
                }
            })
        return () => {
            cancelled = true
        }
    }, [compareActive, compareVersionA, compareVersionB])

    function toggleMergeSelection(event: React.MouseEvent, version: VersionRead) {
        event.preventDefault()
        event.stopPropagation()
        if (!isVersionMergeable(version)) {
            return
        }
        setMergeIds(prev => (
            prev.includes(version.versionId)
                ? prev.filter(versId => versId !== version.versionId)
                : [...prev, version.versionId]
        ))
    }

    function toggleCompareSelection(event: React.MouseEvent, version: VersionRead) {
        event.preventDefault()
        event.stopPropagation()
        const id = version.versionId
        setCompareIds(prev => {
            if (prev.includes(id)) {
                const next = prev.filter(item => item !== id)
                if (next.length < 2) {
                    setCompareActive(false)
                }
                return next
            }
            const next = prev.length >= 2 ? [prev[1], id] : [...prev, id]
            if (next.length === 2) {
                const firstVer = versions?.find(v => v.versionId === next[0])
                if (firstVer) {
                    setContextVersion(firstVer)
                }
                setCompareActive(true)
            }
            return next
        })
    }

    function handleSwapCompare() {
        if (compareIds.length !== 2) {
            return
        }
        const swapped = [compareIds[1], compareIds[0]]
        setCompareIds(swapped)
        const nextA = versions?.find(v => v.versionId === swapped[0])
        if (nextA) {
            setContextVersion(nextA)
        }
    }

    function handleToggleCompareQuick() {
        if (compareIds.length === 2) {
            setCompareActive(prev => {
                const next = !prev
                if (next && compareVersionA) {
                    setContextVersion(compareVersionA)
                }
                return next
            })
            return
        }
        if (orderedVersions.length >= 2) {
            const targetA = contextVersion || orderedVersions[0]
            const targetB = orderedVersions.find(v => v.versionId !== targetA.versionId) || orderedVersions[1]
            setCompareIds([targetA.versionId, targetB.versionId])
            setContextVersion(targetA)
            setCompareActive(true)
        }
    }

    function handleQuickCombine() {
        if (mergeValidation.valid) {
            void push(`/products/${productId}/versions/${selectedMergeVersions.map(v => v.versionId).join('+')}/merge`)
            return
        }
        if (compareIds.length === 2 && comparePairMergeValidation.valid && compareVersionA && compareVersionB) {
            void push(`/products/${productId}/versions/${compareVersionA.versionId}+${compareVersionB.versionId}/merge`)
            return
        }
        if (listScrollRef.current) {
            listScrollRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' })
        }
    }

    function onCardClick(version: VersionRead) {
        setContextVersion(version)
    }

    const items: ProductFooterItem[] = [
        { text: 'Builds view', image: VersionIcon, hash: '' },
        { text: '3D focus', image: PartIcon, hash: '#model' }
    ]

    return (
        (product && members && versions) ? (
            (product && product.deleted) ? (
                <Redirect to='/'/>
            ) : (
                <>
                    <main className={`view product-version sidebar persistent-split ${!hash ? 'hidden' : 'visible'}`}>
                        <div className='version-list-pane'>
                            <div className='header'>
                                {contextUser ? (
                                    canAuthor ? (
                                        <>
                                            <NavLink to={`/products/${productId}/versions/new/editor`} className='button green fill'>
                                                <strong>New</strong> build
                                            </NavLink>
                                            <NavLink to={`/products/${productId}/versions/new/settings`} className='button green stroke'>
                                                <strong>Upload</strong> model
                                            </NavLink>
                                            {mergeValidation.valid && (
                                                <NavLink to={`/products/${productId}/versions/${selectedMergeVersions.map(v => v.versionId).join('+')}/merge`} className='button red stroke'>
                                                    <strong>Combine</strong> ideas <span className='badge'>{selectedMergeVersions.length}</span>
                                                </NavLink>
                                            )}
                                        </>
                                    ) : (
                                        <a className='button green fill'>
                                            <strong>New</strong> build <span className='badge'>requires role</span>
                                        </a>
                                    )
                                ) : (
                                    <NavLink to='/auth/email' className='button green fill'>
                                        <strong>New</strong> build <span className='badge'>requires login</span>
                                    </NavLink>
                                )}
                            </div>

                            {quickStartPills.length > 0 && (
                                <div className='version-quickstart-strip'>
                                    <span className='version-quickstart-title'>Ready-Made Designs:</span>
                                    <div className='version-quickstart-pills'>
                                        {quickStartPills.map(pill => (
                                            <NavLink
                                                key={`${pill.versionId}:${pill.preset}`}
                                                to={`/products/${productId}/versions/${pill.versionId}/variants?preset=${encodeURIComponent(pill.preset)}`}
                                                className='version-quickstart-pill'
                                            >
                                                {pill.label}
                                            </NavLink>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {versions.length > 0 && (
                                <div className='version-controls-bar'>
                                    <div className='version-search-wrap'>
                                        <SearchIcon className='version-search-icon'/>
                                        <input
                                            type='text'
                                            className='version-search-input'
                                            placeholder='Search builds, ideas, or makers...'
                                            aria-label='Search builds, ideas, or makers'
                                            value={searchQuery}
                                            onChange={event => setSearchQuery(event.currentTarget.value)}
                                        />
                                        {searchQuery.length > 0 && (
                                            <button
                                                type='button'
                                                className='version-search-clear'
                                                aria-label='Clear search'
                                                title='Clear search'
                                                onClick={() => setSearchQuery('')}
                                            >
                                                <CloseIcon/>
                                            </button>
                                        )}
                                    </div>
                                    <div className='version-filter-pills' role='tablist' aria-label='Filter build types'>
                                        {([
                                            ['all', 'All'],
                                            ['families', 'Product Families'],
                                            ['ready', 'Ready Designs'],
                                            ['ideas', 'Ideas']
                                        ] as [VersionFilterType, string][]).map(([key, label]) => (
                                            <button
                                                key={key}
                                                type='button'
                                                role='tab'
                                                aria-selected={typeFilter === key}
                                                className={`version-filter-pill ${typeFilter === key ? 'active' : ''}`}
                                                onClick={() => setTypeFilter(key)}
                                            >
                                                {label}
                                            </button>
                                        ))}
                                    </div>
                                    {branchLegend.length > 0 && (
                                        <div className='version-branch-legend' aria-label='Idea paths'>
                                            {branchLegend.map(item => (
                                                <button
                                                    key={item.label}
                                                    type='button'
                                                    className={`version-legend-pill ${pathFilter === item.label ? 'active' : ''}`}
                                                    onClick={() => setPathFilter(prev => (prev === item.label ? '' : item.label))}
                                                    title={pathFilter === item.label ? 'Show all idea paths' : `Filter by ${item.label}`}
                                                >
                                                    <span className='version-legend-dot' style={{ backgroundColor: hsl(item.hue) }}/>
                                                    <span>{item.label}</span>
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            )}

                            {versions.length == 0 ? (
                                <div className='main center'>
                                    <div>
                                        <img src={VersionIcon} alt='No builds'/>
                                        <p>No builds yet. Start a new 3D brick build above!</p>
                                    </div>
                                </div>
                            ) : displayedEntries.length === 0 ? (
                                <div className='main center'>
                                    <div>
                                        <img src={VersionIcon} alt='No matching builds'/>
                                        <p>No builds match this search or filter.</p>
                                        <button
                                            type='button'
                                            className='button blue stroke'
                                            onClick={() => {
                                                setSearchQuery('')
                                                setTypeFilter('all')
                                                setPathFilter('')
                                            }}
                                        >
                                            Reset filters
                                        </button>
                                    </div>
                                </div>
                            ) : (
                                <div className='main'>
                                    <div className='widget version_tree'>
                                        {displayedEntries.map(({ version: curVers, originalIdx: curVersIdx }, displayIdx) => {
                                            const buildNo = buildNumberById[curVers.versionId] || 1
                                            const ideaPath = ideaPathById[curVers.versionId] || 'Main Line'
                                            const compareIdx = compareIds.indexOf(curVers.versionId)
                                            const compareBadge = compareIdx === 0 ? 'A' : (compareIdx === 1 ? 'B' : null)
                                            const isMergeSelected = mergeIds.includes(curVers.versionId)
                                            const isLDrawEditable = curVers.modelType == 'ldr' || curVers.modelType == 'mpd' || curVers.modelType == 'ldraw-model'

                                            return (
                                                <Fragment key={curVers.versionId}>
                                                    {!isFiltered && displayIdx > 0 && tree[curVersIdx - 1] && tree[curVersIdx] && (
                                                        <div className='between'>
                                                            <svg width={`${1.5 + Math.max(1 + tree[curVersIdx - 1].afterRest.length, tree[curVersIdx].before.length) * 1.5}em`} height={SVG_HEIGHT}>
                                                                <defs>
                                                                    {tree[curVersIdx - 1].afterFirst.map((prevVersId, prevVersIdx) => {
                                                                        const versionId = tree[curVersIdx - 1].versionId
                                                                        const id = `gradient-${curVersIdx}-${prevVersIdx}`
                                                                        const colorA = hsl(color[versionId])
                                                                        const colorB = hsl(color[prevVersId])
                                                                        return tree[curVersIdx].before.includes(prevVersId) && colorA != colorB && (
                                                                            <linearGradient key={prevVersId} id={id} x1='0' y1='0' x2='0' y2='100%'>
                                                                                <stop offset='0' stopColor={colorA}/>
                                                                                <stop offset='1' stopColor={colorB}/>
                                                                            </linearGradient>
                                                                        )
                                                                    })}
                                                                    {tree[curVersIdx - 1].afterRest.map((prevVersId, prevVersIdx) => {
                                                                        const id = `gradient-${curVersIdx}-${tree[curVersIdx - 1].afterFirst.length + prevVersIdx}`
                                                                        const colorA = hsl(color[prevVersId])
                                                                        const colorB = hsl(color[prevVersId])
                                                                        return tree[curVersIdx].before.includes(prevVersId) && colorA != colorB && (
                                                                            <linearGradient key={prevVersId} id={id} x1='0' y1='0' x2='0' y2='100%'>
                                                                                <stop offset='0' stopColor={colorA}/>
                                                                                <stop offset='1' stopColor={colorB}/>
                                                                            </linearGradient>
                                                                        )
                                                                    })}
                                                                </defs>
                                                                {tree[curVersIdx - 1].afterFirst.map((prevVersId, prevVersIdx) => {
                                                                    const x1 = 24
                                                                    const x3 = 24 + tree[curVersIdx].before.indexOf(prevVersId) * 24
                                                                    const x2 = (x1 + x3) / 2
                                                                    const y1 = 0
                                                                    const y2 = SVG_HEIGHT / RATIO_TOTAL * RATIO_CURVE
                                                                    const y3 = SVG_HEIGHT / 2
                                                                    const y4 = SVG_HEIGHT / RATIO_TOTAL * (RATIO_TOTAL - RATIO_CURVE)
                                                                    const y5 = SVG_HEIGHT
                                                                    const d = `M ${x1} ${y1} Q ${x1} ${y2} , ${x2} ${y3} Q ${x3} ${y4} , ${x3} ${y5}`
                                                                    const stroke = color[prevVersId] == color[tree[curVersIdx - 1].versionId] ? hsl(color[prevVersId]) : `url(#gradient-${curVersIdx}-${prevVersIdx})`

                                                                    return tree[curVersIdx].before.includes(prevVersId) && (
                                                                        x1 == x2 ? (
                                                                            <g key={prevVersId}>
                                                                                <line x1={x1} y1='0' x2={x3 + 0.0001} y2={y5} className='background'/>
                                                                                <line x1={x1} y1='0' x2={x3 + 0.0001} y2={y5} className='foreground' stroke={stroke}/>
                                                                            </g>
                                                                        ) : (
                                                                            <g key={prevVersId}>
                                                                                <path d={d} className='background'/>
                                                                                <path d={d} className='foreground' stroke={stroke}/>
                                                                            </g>
                                                                        )
                                                                    )
                                                                })}
                                                                {tree[curVersIdx - 1].afterRest.map((prevVersId, prevVersIdx) => {
                                                                    const x1 = 48 + prevVersIdx * 24
                                                                    const x3 = 24.0001 + tree[curVersIdx].before.indexOf(prevVersId) * 24
                                                                    const x2 = (x1 + x3) / 2
                                                                    const y1 = 0
                                                                    const y2 = SVG_HEIGHT / RATIO_TOTAL * RATIO_CURVE
                                                                    const y3 = SVG_HEIGHT / 2
                                                                    const y4 = SVG_HEIGHT / RATIO_TOTAL * (RATIO_TOTAL - RATIO_CURVE)
                                                                    const y5 = SVG_HEIGHT
                                                                    const d = `M ${x1} ${y1} Q ${x1} ${y2} , ${x2} ${y3} Q ${x3} ${y4} , ${x3} ${y5}`
                                                                    const stroke = hsl(color[prevVersId])

                                                                    return tree[curVersIdx].before.includes(prevVersId) && (
                                                                        x1 == x2 ? (
                                                                            <g key={prevVersId}>
                                                                                <line x1={x1} y1='0' x2={x3 + 0.0001} y2={y5} className='background'/>
                                                                                <line x1={x1} y1='0' x2={x3 + 0.0001} y2={y5} className='foreground' stroke={stroke}/>
                                                                            </g>
                                                                        ) : (
                                                                            <g key={prevVersId}>
                                                                                <path d={d} className='background'/>
                                                                                <path d={d} className='foreground' stroke={stroke}/>
                                                                            </g>
                                                                        )
                                                                    )
                                                                })}
                                                            </svg>
                                                        </div>
                                                    )}
                                                    <div
                                                        className={`version${contextVersion && contextVersion.versionId == curVers.versionId ? ' selected' : ''}${compareBadge ? ' compare-picked' : ''}`}
                                                        onClick={() => onCardClick(curVers)}
                                                    >
                                                        <div
                                                            className='tree'
                                                            style={{ width: isFiltered ? '2.5em' : `${1.5 + (tree[curVersIdx]?.before.length || 1) * 1.5}em` }}
                                                        >
                                                            <div>
                                                                {!isFiltered && tree[curVersIdx] ? (
                                                                    <svg width={`${1.5 + Math.max(tree[curVersIdx].before.length) * 1.5}em`} height='100000px'>
                                                                        {[...Array(tree[curVersIdx].before.length).keys()].map(number => {
                                                                            const hasNoSuccessors = (number == 0 && (curVersIdx == 0 || !(tree[curVersIdx - 1].afterFirst.includes(curVers.versionId) || tree[curVersIdx - 1].afterRest.includes(curVers.versionId))))
                                                                            const hasNoPredecessors = (number == 0 && tree[curVersIdx].afterFirst.length == 0)
                                                                            const x = `${1.5 + number * 1.5}em`
                                                                            const y1 = (hasNoSuccessors ? '1.5em' : '0')
                                                                            const y2 = (hasNoPredecessors ? '1.5em' : '100%')
                                                                            const stroke = hsl(color[tree[curVersIdx].before[number]])
                                                                            return <line key={number} x1={x} y1={y1} x2={x} y2={y2} className='vertical' stroke={stroke}/>
                                                                        })}
                                                                        <line x1='1.5em' y1='1.5em' x2='100%' y2='1.5em' className='horizontal background' stroke={hsl(color[curVers.versionId])}/>
                                                                        <line x1='1.5em' y1='1.5em' x2='100%' y2='1.5em' className='horizontal foreground' stroke={hsl(color[curVers.versionId])}/>
                                                                        <circle cx='1.5em' cy='1.5em' r='0.5em' className='background'/>
                                                                        <circle cx='1.5em' cy='1.5em' r='0.5em' className='foreground' fill={hsl(color[curVers.versionId])}/>
                                                                    </svg>
                                                                ) : (
                                                                    <svg width='2.5em' height='100%'>
                                                                        <circle cx='1.25em' cy='1.5em' r='0.5em' className='foreground' fill={hsl(color[curVers.versionId])}/>
                                                                    </svg>
                                                                )}
                                                            </div>
                                                        </div>
                                                        <div className='text'>
                                                            <div className='version-card-header'>
                                                                <span className='label' style={{ backgroundColor: hsl(color[curVers.versionId]) }}>
                                                                    Build #{buildNo}
                                                                </span>
                                                                <span className='version-semver-tag' title='Technical version number'>
                                                                    v{curVers.major}.{curVers.minor}.{curVers.patch}
                                                                </span>
                                                                <span className='version-path-tag' style={{ borderColor: hsl(color[curVers.versionId]) }}>
                                                                    {ideaPath}
                                                                </span>
                                                                {compareBadge && (
                                                                    <span className='badge blue version-compare-slot-badge'>
                                                                        Compare {compareBadge}
                                                                    </span>
                                                                )}
                                                                {(() => {
                                                                    const extraBadges = renderVersionBadges ? renderVersionBadges(curVers) : null
                                                                    return extraBadges ? <span className='version-extra-badges'>{extraBadges}</span> : null
                                                                })()}
                                                                <span className='version-maker'>
                                                                    <ProductUserPicture userId={curVers.userId} productId={productId} class='icon medium round middle'/>
                                                                    <span className='user'>
                                                                        <span className='name'>
                                                                            <ProductUserName userId={curVers.userId} productId={productId}/>
                                                                        </span>
                                                                        <span className='email'>
                                                                            <ProductUserEmail userId={curVers.userId} productId={productId}/>
                                                                        </span>
                                                                    </span>
                                                                </span>
                                                            </div>
                                                            <div className='version-card-body'>
                                                                <span className='description'>
                                                                    {curVers.description || 'Build snapshot'}
                                                                </span>
                                                            </div>
                                                            <div className='actions'>
                                                                {isLDrawEditable ? (
                                                                    <NavLink
                                                                        className='version-action-btn primary'
                                                                        title='Open in 3D Brick Editor'
                                                                        to={`/products/${productId}/versions/${curVers.versionId}/editor`}
                                                                        onClick={event => event.stopPropagation()}
                                                                    >
                                                                        <EditIcon/>
                                                                        <span>Open</span>
                                                                    </NavLink>
                                                                ) : (
                                                                    <button
                                                                        type='button'
                                                                        className='version-action-btn primary'
                                                                        title='Inspect in 3D Viewer'
                                                                        onClick={event => {
                                                                            event.stopPropagation()
                                                                            setContextVersion(curVers)
                                                                        }}
                                                                    >
                                                                        <ShowIcon/>
                                                                        <span>Open</span>
                                                                    </button>
                                                                )}
                                                                {versionExtraActions && versionExtraActions(curVers)}
                                                                <button
                                                                    type='button'
                                                                    className={`version-action-btn ${compareBadge ? 'selected-compare' : ''}`}
                                                                    title={compareBadge ? `Selected as Compare ${compareBadge} — tap to remove` : 'Pick for A ⇄ B 3D comparison'}
                                                                    onClick={event => toggleCompareSelection(event, curVers)}
                                                                >
                                                                    <ShowIcon/>
                                                                    <span>{compareBadge ? `Compare (${compareBadge})` : 'Compare'}</span>
                                                                </button>
                                                                {isVersionMergeable(curVers) && (
                                                                    <button
                                                                        type='button'
                                                                        className={`version-action-btn ${isMergeSelected ? 'selected' : ''}`}
                                                                        title={isMergeSelected ? 'Remove from Combine selection' : 'Pick to Combine Ideas'}
                                                                        onClick={event => toggleMergeSelection(event, curVers)}
                                                                    >
                                                                        <MergeIcon/>
                                                                        <span>{isMergeSelected ? 'Combine ✓' : 'Combine'}</span>
                                                                    </button>
                                                                )}
                                                                <NavLink
                                                                    className='version-action-btn'
                                                                    title='Build settings & history'
                                                                    to={`/products/${productId}/versions/${curVers.versionId}/settings`}
                                                                    onClick={event => event.stopPropagation()}
                                                                >
                                                                    <img src={SettingImg} alt='Settings'/>
                                                                    <span>Settings</span>
                                                                </NavLink>
                                                                <a
                                                                    className='version-action-btn'
                                                                    title='Download 3D file'
                                                                    href={`#${curVers.versionId}.${curVers.modelType}`}
                                                                    onClick={async event => {
                                                                        event.preventDefault()
                                                                        event.stopPropagation()
                                                                        const url = await FileClient.getFileUrl(`${curVers.versionId}.${curVers.modelType}`, productId)
                                                                        const anchor = document.createElement('a')
                                                                        anchor.href = url
                                                                        anchor.download = `${curVers.versionId}.${curVers.modelType}`
                                                                        anchor.target = '_blank'
                                                                        anchor.rel = 'noopener noreferrer'
                                                                        document.body.appendChild(anchor)
                                                                        anchor.click()
                                                                        document.body.removeChild(anchor)
                                                                    }}
                                                                >
                                                                    <DownloadIcon/>
                                                                    <span>Download</span>
                                                                </a>
                                                            </div>
                                                        </div>
                                                        <div className='model'>
                                                            {curVers.imageType ? (
                                                                <em>
                                                                    <AuthorizedVersionImage fileId={`${curVers.versionId}.${curVers.imageType}`}/>
                                                                </em>
                                                            ) : (
                                                                <span>
                                                                    <img src={LoadIcon} className='icon small animation spin' alt='Generating preview'/>
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>
                                                </Fragment>
                                            )
                                        })}
                                    </div>
                                </div>
                            )}

                            <div ref={listScrollRef}>
                                {(compareIds.length > 0 || mergeIds.length > 0) && (
                                    <div className='version-bottom-bar'>
                                        {compareIds.length > 0 && (
                                            <div className='version-compare-panel'>
                                                <div className='version-selection-row'>
                                                    <span className='badge blue'>
                                                        A: {compareVersionA ? `Build #${buildNumberById[compareVersionA.versionId]}` : '—'}
                                                    </span>
                                                    <span className='version-arrow'>⇄</span>
                                                    <span className='badge green'>
                                                        B: {compareVersionB ? `Build #${buildNumberById[compareVersionB.versionId]}` : 'Pick 2nd build'}
                                                    </span>
                                                    {compareIds.length === 2 && (
                                                        <>
                                                            <button type='button' className='version-mini-btn' onClick={handleSwapCompare}>
                                                                Swap A ⇄ B
                                                            </button>
                                                            <button
                                                                type='button'
                                                                className={`version-mini-btn ${compareActive ? 'active' : ''}`}
                                                                onClick={() => {
                                                                    if (!compareActive && compareVersionA) {
                                                                        setContextVersion(compareVersionA)
                                                                    }
                                                                    setCompareActive(prev => !prev)
                                                                }}
                                                            >
                                                                {compareActive ? 'Hide 3D Split' : 'Compare A ⇄ B'}
                                                            </button>
                                                        </>
                                                    )}
                                                    <button
                                                        type='button'
                                                        className='version-mini-btn'
                                                        onClick={() => {
                                                            setCompareIds([])
                                                            setCompareActive(false)
                                                        }}
                                                    >
                                                        Clear
                                                    </button>
                                                </div>

                                                {compareIds.length === 1 && (
                                                    <p className='version-guidance-note'>
                                                        Pick 1 more build using <strong>Compare</strong> to open the 3D A ⇄ B split view and brick delta.
                                                    </p>
                                                )}

                                                {compareActive && compareVersionA && compareVersionB && (
                                                    <div className='version-split-controls'>
                                                        <label className='version-split-label'>
                                                            <span>3D Split ({Math.round(splitRatio * 100)}% A / {100 - Math.round(splitRatio * 100)}% B)</span>
                                                            <input
                                                                type='range'
                                                                min={5}
                                                                max={95}
                                                                value={Math.round(splitRatio * 100)}
                                                                onChange={event => setSplitRatio(Number(event.currentTarget.value) / 100)}
                                                            />
                                                        </label>
                                                        {bomDelta && (
                                                            <div className='version-bom-delta'>
                                                                {bomDelta.loading ? (
                                                                    <span>Comparing brick lists…</span>
                                                                ) : bomDelta.error ? (
                                                                    <span>Brick delta unavailable: {bomDelta.error}</span>
                                                                ) : !bomDelta.isLDraw ? (
                                                                    <span>3D geometry split active (non-brick model format).</span>
                                                                ) : (
                                                                    <>
                                                                        <span className='version-delta-summary'>
                                                                            <strong>Parts Delta (A → B):</strong>{' '}
                                                                            +{bomDelta.addedCount} added, -{bomDelta.removedCount} removed
                                                                            {bomDelta.changedCount > 0 ? `, ~${bomDelta.changedCount} color changed` : ''}
                                                                        </span>
                                                                        {bomDelta.items.length > 0 && (
                                                                            <span className='version-delta-chips'>
                                                                                {bomDelta.items.map(item => (
                                                                                    <span key={item} className='badge'>{item}</span>
                                                                                ))}
                                                                            </span>
                                                                        )}
                                                                    </>
                                                                )}
                                                            </div>
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                        )}

                                        {(mergeIds.length > 0 || (compareIds.length === 2 && comparePairMergeValidation.valid)) && (
                                            <div className='version-combine-row'>
                                                {mergeIds.length === 1 && (
                                                    <span className='version-guidance-note'>
                                                        1 build picked for Combine — pick 1 more buildable idea.
                                                    </span>
                                                )}
                                                {mergeIds.length >= 2 && !mergeValidation.valid && (
                                                    <span className='version-guidance-note error'>
                                                        {mergeValidation.reason || 'Select compatible brick builds to combine.'}
                                                    </span>
                                                )}
                                                {mergeValidation.valid && (
                                                    <NavLink
                                                        to={`/products/${productId}/versions/${selectedMergeVersions.map(v => v.versionId).join('+')}/merge`}
                                                        className='button red fill'
                                                    >
                                                        <strong>Combine Ideas</strong> ({selectedMergeVersions.length})
                                                    </NavLink>
                                                )}
                                                {mergeIds.length === 0 && compareIds.length === 2 && comparePairMergeValidation.valid && compareVersionA && compareVersionB && (
                                                    <NavLink
                                                        to={`/products/${productId}/versions/${compareVersionA.versionId}+${compareVersionB.versionId}/merge`}
                                                        className='button red stroke'
                                                    >
                                                        <strong>Combine Ideas</strong> (A + B)
                                                    </NavLink>
                                                )}
                                                {mergeIds.length > 0 && (
                                                    <button type='button' className='version-mini-btn' onClick={() => setMergeIds([])}>
                                                        Clear Combine
                                                    </button>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                )}
                                <LegalFooter/>
                            </div>
                        </div>
                        <div ref={stageRef} className='version-stage-pane'>
                            <ProductView3D
                                productId={productId}
                                mouse={true}
                                compareVersion={compareActive ? compareVersionB : undefined}
                                splitRatio={compareActive ? splitRatio : undefined}
                            />
                            {compareActive && compareVersionA && compareVersionB && (
                                <>
                                    <div className='version-split-divider' style={{ left: `${splitRatio * 100}%` }}/>
                                    <div className='version-compare-hud'>
                                        <span className='badge blue'>A: Build #{buildNumberById[compareVersionA.versionId]}</span>
                                        <input
                                            type='range'
                                            min={5}
                                            max={95}
                                            aria-label='3D split slider between Build A and Build B'
                                            value={Math.round(splitRatio * 100)}
                                            onChange={event => setSplitRatio(Number(event.currentTarget.value) / 100)}
                                        />
                                        <span className='badge green'>B: Build #{buildNumberById[compareVersionB.versionId]}</span>
                                        <button
                                            type='button'
                                            className='version-hud-close'
                                            title='Close 3D compare'
                                            onClick={() => setCompareActive(false)}
                                        >
                                            ×
                                        </button>
                                    </div>
                                </>
                            )}
                        </div>
                        <nav className='workbench-landscape-rail' aria-label='Builds workspace rail'>
                            <NavLink to='/products' className='workbench-rail-btn' title='All Products'>
                                <BackIcon/>
                                <span>Products</span>
                            </NavLink>
                            <button
                                type='button'
                                className={`workbench-rail-btn ${!hash && !compareActive ? 'active' : ''}`.trim()}
                                title='Browse build ideas'
                                onClick={() => {
                                    if (hash) {
                                        void push('')
                                    }
                                }}
                            >
                                <TreeIcon/>
                                <span>Ideas</span>
                            </button>
                            <button
                                type='button'
                                className={`workbench-rail-btn ${compareActive ? 'active' : ''}`.trim()}
                                title='Compare two builds A ⇄ B in 3D'
                                onClick={handleToggleCompareQuick}
                            >
                                <ShowIcon/>
                                <span>Compare</span>
                            </button>
                            <button
                                type='button'
                                className={`workbench-rail-btn ${mergeValidation.valid ? 'active' : ''}`.trim()}
                                title='Combine two ideas'
                                onClick={handleQuickCombine}
                            >
                                <MergeIcon/>
                                <span>Combine</span>
                            </button>
                            <NavLink
                                to={canAuthor ? `/products/${productId}/versions/new/editor` : '/auth/email'}
                                className='workbench-rail-btn'
                                title='Create new build'
                            >
                                <PlusIcon/>
                                <span>New Build</span>
                            </NavLink>
                        </nav>
                    </main>
                    <ProductFooter items={items}/>
                </>
            )
        ) : (
            <LoadingView/>
        )
    )
}
