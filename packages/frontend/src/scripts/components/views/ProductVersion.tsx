import * as React from 'react'
import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { Redirect, useLocation, useParams } from 'react-router'
import { NavLink } from 'react-router-dom'

import { CacheAPI, FileClient } from 'productboard-client'
import { VersionRead } from 'productboard-common'
import { validateVersionsForMerge } from 'productboard-ldraw'

import { LoadingView } from './Loading'
import {
    BomDeltaSummary,
    computeBomDelta,
    formatVersionTag,
    isVersionMergeable,
    orderVersionsChronological,
    orderVersionsNewestFirst,
    ProductVersionPane,
    ProductVersionStagePanels,
    ProductVersionStageToolbar
} from './ProductVersionContent'
import { UserContext } from '../../contexts/User'
import { VersionContext } from '../../contexts/Version'
import { computeColor } from '../../functions/tree'
import { useProduct } from '../../hooks/entity'
import { useAsyncHistory } from '../../hooks/history'
import { useMembers, useVersions } from '../../hooks/list'
import { isLDrawVersionType, loadVersionAsCustomLDrawDocument } from '../../hooks/useProductUvrSummaries'
import {
    BackIcon,
    MergeIcon,
    PartIcon,
    PlusIcon,
    ShowIcon,
    TreeIcon
} from '../icons/EditorIcons'
import { ProductFooter, ProductFooterItem } from '../snippets/ProductFooter'
import { ProductUserName } from '../values/ProductUserName'
import { ProductUserPicture } from '../values/ProductUserPicture'
import { ProductView3D } from '../widgets/ProductView3D'

import LoadIcon from '/src/images/load.png'
import PartIconImg from '/src/images/part.png'
import VersionIcon from '/src/images/version.png'

const AuthorizedVersionImage = ({ fileId }: { fileId: string }) => {
    const [objectUrl, setObjectUrl] = useState<string>()
    const [failed, setFailed] = useState(false)

    useEffect(() => {
        let active = true
        let createdUrl: string | undefined
        setObjectUrl(undefined)
        setFailed(false)

        CacheAPI.loadFile(fileId).then(buffer => {
            if (!active) {
                return
            }
            const blob = new Blob([buffer])
            createdUrl = URL.createObjectURL(blob)
            setObjectUrl(createdUrl)
        }).catch(() => {
            if (active) {
                setFailed(true)
            }
        })

        return () => {
            active = false
            if (createdUrl) {
                URL.revokeObjectURL(createdUrl)
            }
        }
    }, [fileId])

    if (failed) {
        return (
            <span className='version-preview-fallback' aria-label='Preview unavailable'>
                <PartIcon/>
            </span>
        )
    }

    return objectUrl ? (
        <img
            src={objectUrl}
            className='image'
            alt='Model preview'
            onError={() => setFailed(true)}
        />
    ) : (
        <img src={LoadIcon} className='icon small animation spin' alt='Loading preview'/>
    )
}

export interface ProductVersionProps {
    versionExtraActions?: (version: VersionRead) => React.ReactNode
}

export const ProductVersionView: React.FC<ProductVersionProps> = ({
    versionExtraActions
}) => {
    const { push } = useAsyncHistory()
    const { contextUser } = useContext(UserContext)
    const { contextVersion, setContextVersion } = useContext(VersionContext)
    const { hash } = useLocation()
    const { productId } = useParams<{ productId: string }>()

    const product = useProduct(productId)
    const members = useMembers(productId)
    const versions = useVersions(productId)

    const stageRef = useRef<HTMLDivElement>(null)

    const [comparePanelOpen, setComparePanelOpen] = useState(false)
    const [combinePanelOpen, setCombinePanelOpen] = useState(false)
    const [mergeIds, setMergeIds] = useState<string[]>([])
    const [compareIds, setCompareIds] = useState<string[]>([])
    const [compareActive, setCompareActive] = useState(false)
    const [splitRatio, setSplitRatio] = useState(0.5)
    const [bomDelta, setBomDelta] = useState<BomDeltaSummary | null>(null)

    useEffect(() => {
        setComparePanelOpen(false)
        setCombinePanelOpen(false)
        setMergeIds([])
        setCompareIds([])
        setCompareActive(false)
    }, [productId])

    const canAuthor = Boolean(
        contextUser && members && (
            contextUser.admin
            || members.some(member => member.userId === contextUser.userId && member.role !== 'customer')
        )
    )

    const chronologicalVersions = useMemo(
        () => (versions ? orderVersionsChronological(versions) : []),
        [versions]
    )
    const orderedVersions = useMemo(
        () => (versions ? orderVersionsNewestFirst(versions) : []),
        [versions]
    )
    const versionColors = useMemo(
        () => computeColor(chronologicalVersions),
        [chronologicalVersions]
    )

    const activeVersion = useMemo(() => {
        if (orderedVersions.length === 0) {
            return undefined
        }
        if (contextVersion) {
            const matched = orderedVersions.find(v => v.versionId === contextVersion.versionId)
            if (matched) {
                return matched
            }
        }
        return orderedVersions[0]
    }, [orderedVersions, contextVersion])

    const activeHue = activeVersion ? (versionColors[activeVersion.versionId] ?? 240) : 240

    const compareVersionA = useMemo(
        () => versions?.find(v => v.versionId === compareIds[0]),
        [versions, compareIds]
    )
    const compareVersionB = useMemo(
        () => versions?.find(v => v.versionId === compareIds[1]),
        [versions, compareIds]
    )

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

    function handleSetCompareIds(ids: string[]) {
        setCompareIds(ids)
        if (ids.length >= 1) {
            const nextA = versions?.find(v => v.versionId === ids[0])
            if (nextA) {
                setContextVersion(nextA)
            }
        }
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
            const targetA = activeVersion || orderedVersions[0]
            const targetB = orderedVersions.find(v => v.versionId !== targetA.versionId) || orderedVersions[1]
            setCompareIds([targetA.versionId, targetB.versionId])
            setContextVersion(targetA)
            setCombinePanelOpen(false)
            setComparePanelOpen(true)
            setCompareActive(true)
        }
    }

    function handleQuickCombine() {
        if (mergeValidation.valid) {
            void push(`/products/${productId}/versions/${selectedMergeVersions.map(v => v.versionId).join('+')}/merge`)
            return
        }
        const mergeables = orderedVersions.filter(isVersionMergeable)
        if (mergeables.length >= 2) {
            const target = (activeVersion && isVersionMergeable(activeVersion)) ? activeVersion : mergeables[0]
            const partner = mergeables.find(v => v.versionId !== target.versionId)
            setContextVersion(target)
            setComparePanelOpen(false)
            setCombinePanelOpen(true)
            setMergeIds(partner ? [target.versionId, partner.versionId] : [target.versionId])
        }
    }

    function handleSelectVersion(version: VersionRead) {
        setContextVersion(version)
        if ((comparePanelOpen || compareActive) && orderedVersions.length >= 2) {
            const existingOther = (compareIds[1] && compareIds[1] !== version.versionId)
                ? compareIds[1]
                : (compareIds[0] && compareIds[0] !== version.versionId)
                    ? compareIds[0]
                    : orderedVersions.find(v => v.versionId !== version.versionId)?.versionId
            if (existingOther) {
                setCompareIds([version.versionId, existingOther])
            }
        }
        if (combinePanelOpen && isVersionMergeable(version)) {
            setMergeIds(current => {
                const others = current.filter(id => id !== version.versionId && versions?.some(v => v.versionId === id && isVersionMergeable(v)))
                if (others.length > 0) {
                    return [version.versionId, ...others]
                }
                const partner = orderedVersions.find(v => v.versionId !== version.versionId && isVersionMergeable(v))
                return partner ? [version.versionId, partner.versionId] : [version.versionId]
            })
        }
    }

    function handleToggleComparePanel(version: VersionRead) {
        setCombinePanelOpen(false)
        setComparePanelOpen(prev => {
            const next = !prev
            if (next) {
                if (compareIds.length < 2 || compareIds[0] !== version.versionId) {
                    const other = (compareIds[1] && compareIds[1] !== version.versionId)
                        ? orderedVersions.find(v => v.versionId === compareIds[1])
                        : orderedVersions.find(v => v.versionId !== version.versionId)
                    if (other) {
                        setCompareIds([version.versionId, other.versionId])
                        setCompareActive(true)
                    }
                } else {
                    setCompareActive(true)
                }
            }
            return next
        })
    }

    function handleToggleCombinePanel(version: VersionRead) {
        setComparePanelOpen(false)
        setCombinePanelOpen(prev => {
            const next = !prev
            if (next) {
                setMergeIds(current => {
                    const others = current.filter(id => id !== version.versionId && versions?.some(v => v.versionId === id && isVersionMergeable(v)))
                    if (others.length > 0) {
                        return [version.versionId, ...others]
                    }
                    const partner = orderedVersions.find(v => v.versionId !== version.versionId && isVersionMergeable(v))
                    return partner ? [version.versionId, partner.versionId] : [version.versionId]
                })
            }
            return next
        })
    }

    function handleFocus3D(version: VersionRead) {
        setContextVersion(version)
        if (!hash) {
            void push('#model')
        }
    }

    const showComparePanel = Boolean(comparePanelOpen && orderedVersions.length >= 2 && (compareVersionA || activeVersion))
    const showCombinePanel = Boolean(combinePanelOpen && activeVersion && isVersionMergeable(activeVersion))
    const hasOpenStagePanel = showComparePanel || showCombinePanel

    async function handleDownloadVersion(version: VersionRead) {
        const url = await FileClient.getFileUrl(`${version.versionId}.${version.modelType}`, productId)
        const anchor = document.createElement('a')
        anchor.href = url
        anchor.download = `${version.versionId}.${version.modelType}`
        anchor.target = '_blank'
        anchor.rel = 'noopener noreferrer'
        document.body.appendChild(anchor)
        anchor.click()
        document.body.removeChild(anchor)
    }

    const items: ProductFooterItem[] = [
        { text: 'Models view', image: VersionIcon, hash: '' },
        { text: '3D focus', image: PartIconImg, hash: '#model' }
    ]

    return (
        (product && members && versions) ? (
            product.deleted ? (
                <Redirect to='/'/>
            ) : (
                <>
                    <main className={`view product-version sidebar persistent-split ${!hash ? 'hidden' : 'visible'}`}>
                        <ProductVersionPane
                            productId={productId}
                            versions={versions}
                            hasUser={Boolean(contextUser)}
                            canAuthor={canAuthor}
                            contextVersionId={activeVersion?.versionId}
                            emptyStateIcon={<img src={VersionIcon} alt='No models'/>}
                            renderAuthor={version => (
                                <>
                                    <ProductUserPicture userId={version.userId} productId={productId} class='icon medium round middle'/>
                                    <span className='user'>
                                        <span className='name'>
                                            <ProductUserName userId={version.userId} productId={productId}/>
                                        </span>
                                    </span>
                                </>
                            )}
                            renderPreview={version => (
                                version.imageType ? (
                                    <em>
                                        <AuthorizedVersionImage fileId={`${version.versionId}.${version.imageType}`}/>
                                    </em>
                                ) : (
                                    <span className='version-preview-fallback' aria-label='Preview unavailable'>
                                        <PartIcon/>
                                    </span>
                                )
                            )}
                            onSelectVersion={handleSelectVersion}
                        />
                        <div ref={stageRef} className={`version-stage-pane${hasOpenStagePanel ? ' stage-panel-open' : ''}`}>
                            <ProductVersionStageToolbar
                                productId={productId}
                                activeVersion={activeVersion}
                                activeHue={activeHue}
                                versionCount={orderedVersions.length}
                                comparePanelOpen={comparePanelOpen}
                                combinePanelOpen={combinePanelOpen}
                                versionExtraActions={versionExtraActions}
                                onFocus3D={handleFocus3D}
                                onToggleComparePanel={handleToggleComparePanel}
                                onToggleCombinePanel={handleToggleCombinePanel}
                                onDownloadVersion={version => {
                                    void handleDownloadVersion(version)
                                }}
                            />
                            <ProductVersionStagePanels
                                productId={productId}
                                versions={versions}
                                activeVersion={activeVersion}
                                compareIds={compareIds}
                                compareActive={compareActive}
                                comparePanelOpen={comparePanelOpen}
                                combinePanelOpen={combinePanelOpen}
                                splitRatio={splitRatio}
                                bomDelta={bomDelta}
                                mergeIds={mergeIds}
                                onSetCompareIds={handleSetCompareIds}
                                onSetCompareActive={setCompareActive}
                                onCloseComparePanel={() => setComparePanelOpen(false)}
                                onSwapCompare={handleSwapCompare}
                                onSplitRatioChange={setSplitRatio}
                                onSetMergeIds={setMergeIds}
                                onCloseCombinePanel={() => setCombinePanelOpen(false)}
                            />
                            <div className='version-stage-canvas'>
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
                                            <span className='badge blue'>A: {formatVersionTag(compareVersionA)}</span>
                                            <input
                                                type='range'
                                                min={5}
                                                max={95}
                                                aria-label='3D split slider between version A and version B'
                                                value={Math.round(splitRatio * 100)}
                                                onChange={event => setSplitRatio(Number(event.currentTarget.value) / 100)}
                                            />
                                            <span className='badge green'>B: {formatVersionTag(compareVersionB)}</span>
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
                        </div>
                        <nav className='workbench-landscape-rail' aria-label='Models workspace rail'>
                            <NavLink to='/products' className='workbench-rail-btn' title='All Products'>
                                <BackIcon/>
                                <span>Products</span>
                            </NavLink>
                            <button
                                type='button'
                                className={`workbench-rail-btn ${!hash && !compareActive ? 'active' : ''}`.trim()}
                                title='Browse model history'
                                onClick={() => {
                                    if (hash) {
                                        void push('')
                                    }
                                }}
                            >
                                <TreeIcon/>
                                <span>Versions</span>
                            </button>
                            <button
                                type='button'
                                className={`workbench-rail-btn ${compareActive ? 'active' : ''}`.trim()}
                                title='Compare two versions A ⇄ B in 3D'
                                onClick={handleToggleCompareQuick}
                            >
                                <ShowIcon/>
                                <span>Compare</span>
                            </button>
                            <button
                                type='button'
                                className={`workbench-rail-btn ${mergeValidation.valid ? 'active' : ''}`.trim()}
                                title='Combine two versions'
                                onClick={handleQuickCombine}
                            >
                                <MergeIcon/>
                                <span>Combine</span>
                            </button>
                            <NavLink
                                to={canAuthor ? `/products/${productId}/versions/new/editor` : '/auth/email'}
                                className='workbench-rail-btn'
                                title='Create new model'
                            >
                                <PlusIcon/>
                                <span>New model</span>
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
