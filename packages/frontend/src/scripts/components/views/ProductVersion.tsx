import * as React from 'react'
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { Redirect, useLocation, useParams } from 'react-router'
import { NavLink } from 'react-router-dom'

import { CacheAPI, FileClient, UvrVersionSummary } from 'productboard-client'
import { VersionRead } from 'productboard-common'

import { LoadingView } from './Loading'
import {
    formatVersionTag,
    isVersionMergeable,
    orderVersionsChronological,
    orderVersionsNewestFirst,
    ProductVersionPane,
    ProductVersionStageToolbar,
    VersionExtraActionContext,
    VersionTreeSelectionMode
} from './ProductVersionContent'
import { VariantOverlayPanel } from './VariantOverlayPanel'
import { VersionSettingsModal } from './VersionSettingsModal'
import { UserContext } from '../../contexts/User'
import { VersionContext } from '../../contexts/Version'
import { humanizeUvrIdentifier } from '../../functions/plainLabels'
import { computeColor } from '../../functions/tree'
import {
    buildVersionVariantCollageTiles,
    getCachedVariantCollageTile,
    VariantCollageTile
} from '../../functions/variantCollage'
import { useProduct } from '../../hooks/entity'
import { useAsyncHistory } from '../../hooks/history'
import { useMembers, useVersions } from '../../hooks/list'
import { isLDrawVersionType, useProductUvrSummaries } from '../../hooks/useProductUvrSummaries'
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

export type VersionStageMode =
    | { kind: 'view' }
    | { kind: 'variants' }
    | { kind: 'compare'; ids: [string] | [string, string] }
    | { kind: 'merge-pick'; ids: string[] }

export interface ProductVersionProps {
    versionExtraActions?: (version: VersionRead, context?: VersionExtraActionContext) => React.ReactNode
    uvrSummaries?: Record<string, UvrVersionSummary>
}

function clampSplitRatio(ratio: number): number {
    return Math.min(0.95, Math.max(0.05, ratio))
}

function isMobilePortraitViewport(): boolean {
    return (
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(max-width: 1023px) and (orientation: portrait)').matches
    )
}

export const ProductVersionView: React.FC<ProductVersionProps> = ({
    versionExtraActions,
    uvrSummaries
}) => {
    const { push } = useAsyncHistory()
    const { contextUser } = useContext(UserContext)
    const { contextVersion, setContextVersion } = useContext(VersionContext)
    const { pathname, search, hash } = useLocation()
    const { productId } = useParams<{ productId: string }>()
    const modelListUrl = `${pathname}${search}`

    const product = useProduct(productId)
    const members = useMembers(productId)
    const versions = useVersions(productId)

    const splitStageRef = useRef<HTMLDivElement>(null)

    const [stageMode, setStageMode] = useState<VersionStageMode>({ kind: 'view' })
    const [settingsOpen, setSettingsOpen] = useState(false)
    const [splitRatio, setSplitRatio] = useState(0.5)
    const [isDraggingSplit, setIsDraggingSplit] = useState(false)
    const [variantCollageTiles, setVariantCollageTiles] = useState<Record<string, VariantCollageTile[]>>({})
    const [settledCollageBatches, setSettledCollageBatches] = useState<Record<string, boolean>>({})

    useEffect(() => {
        setStageMode({ kind: 'view' })
        setSettingsOpen(false)
        setSplitRatio(0.5)
        setIsDraggingSplit(false)
        setVariantCollageTiles({})
        setSettledCollageBatches({})
    }, [productId])

    const canAuthor = Boolean(
        contextUser && members && (
            contextUser.admin
            || members.some(member => member.userId === contextUser.userId && member.role !== 'customer')
        )
    )

    const visibleVersions = useMemo(
        () => versions?.filter(v => !v.deleted),
        [versions]
    )
    const chronologicalVersions = useMemo(
        () => (visibleVersions ? orderVersionsChronological(visibleVersions) : []),
        [visibleVersions]
    )
    const orderedVersions = useMemo(
        () => (visibleVersions ? orderVersionsNewestFirst(visibleVersions) : []),
        [visibleVersions]
    )
    const fallbackUvrSummaries = useProductUvrSummaries(uvrSummaries ? undefined : visibleVersions)
    const resolvedUvrSummaries = uvrSummaries ?? fallbackUvrSummaries
    const collageTargets = useMemo(() => (
        orderedVersions
            .map(version => {
                const summary = resolvedUvrSummaries[version.versionId]
                if (!summary?.isUvr || summary.variantNames.length < 2 || !isLDrawVersionType(version.modelType)) {
                    return null
                }
                return { version, summary }
            })
            .filter((item): item is { version: VersionRead; summary: UvrVersionSummary } => Boolean(item))
    ), [orderedVersions, resolvedUvrSummaries])
    const mergeableCount = useMemo(
        () => orderedVersions.filter(isVersionMergeable).length,
        [orderedVersions]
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

    const compareIds = useMemo(
        () => (stageMode.kind === 'compare' ? stageMode.ids : []),
        [stageMode]
    )
    const mergeIds = useMemo(
        () => (stageMode.kind === 'merge-pick' ? stageMode.ids : []),
        [stageMode]
    )

    const compareVersionA = useMemo(
        () => (compareIds[0] ? visibleVersions?.find(v => v.versionId === compareIds[0]) : undefined),
        [visibleVersions, compareIds]
    )
    const compareVersionB = useMemo(
        () => (compareIds[1] ? visibleVersions?.find(v => v.versionId === compareIds[1]) : undefined),
        [visibleVersions, compareIds]
    )
    const compareSplitReady = Boolean(stageMode.kind === 'compare' && compareVersionA && compareVersionB)

    const selectedMergeVersions = useMemo(() => {
        if (!visibleVersions || stageMode.kind !== 'merge-pick') {
            return []
        }
        return stageMode.ids
            .map(id => visibleVersions.find(v => v.versionId === id))
            .filter((v): v is VersionRead => Boolean(v && isVersionMergeable(v)))
    }, [visibleVersions, stageMode])

    useEffect(() => {
        if (stageMode.kind === 'compare' && compareVersionA && contextVersion?.versionId !== compareVersionA.versionId) {
            setContextVersion(compareVersionA)
        }
    }, [stageMode.kind, compareVersionA, contextVersion, setContextVersion])

    useEffect(() => {
        if (stageMode.kind === 'variants' && activeVersion && !isLDrawVersionType(activeVersion.modelType)) {
            setStageMode({ kind: 'view' })
        }
    }, [stageMode.kind, activeVersion])

    useEffect(() => {
        if (!visibleVersions) {
            return
        }
        if (stageMode.kind === 'compare') {
            if (orderedVersions.length < 2) {
                setStageMode({ kind: 'view' })
                return
            }
            const validIds = stageMode.ids.filter(id => visibleVersions.some(v => v.versionId === id))
            const firstValidId = validIds[0]
            if (!firstValidId) {
                const fallback = orderedVersions[0]
                setStageMode(fallback ? { kind: 'compare', ids: [fallback.versionId] } : { kind: 'view' })
            } else if (validIds.length !== stageMode.ids.length) {
                setStageMode({ kind: 'compare', ids: [firstValidId] })
            }
        } else if (stageMode.kind === 'merge-pick') {
            if (mergeableCount < 2) {
                setStageMode({ kind: 'view' })
                return
            }
            const validIds = stageMode.ids.filter(id => visibleVersions.some(v => v.versionId === id && isVersionMergeable(v)))
            if (validIds.length !== stageMode.ids.length) {
                setStageMode({ kind: 'merge-pick', ids: validIds })
            }
        }
    }, [visibleVersions, orderedVersions, mergeableCount, stageMode])

    useEffect(() => {
        if (collageTargets.length === 0) {
            return undefined
        }
        let cancelled = false

        for (const { version, summary } of collageTargets) {
            const tileBatchKey = `${version.versionId}:${version.updated}`
            void buildVersionVariantCollageTiles(version, summary, progressTiles => {
                if (cancelled) {
                    return
                }
                setVariantCollageTiles(prev => ({
                    ...prev,
                    [tileBatchKey]: progressTiles
                }))
            }).then(finalTiles => {
                if (cancelled) {
                    return
                }
                setVariantCollageTiles(prev => ({
                    ...prev,
                    [tileBatchKey]: finalTiles
                }))
                setSettledCollageBatches(prev => ({
                    ...prev,
                    [tileBatchKey]: true
                }))
            }).catch(() => {
                if (cancelled) {
                    return
                }
                setSettledCollageBatches(prev => ({
                    ...prev,
                    [tileBatchKey]: true
                }))
            })
        }

        return () => {
            cancelled = true
        }
    }, [collageTargets])

    const updateSplitFromClientX = useCallback((clientX: number) => {
        const stageEl = splitStageRef.current
        if (!stageEl) {
            return
        }
        const rect = stageEl.getBoundingClientRect()
        if (rect.width <= 0) {
            return
        }
        setSplitRatio(clampSplitRatio((clientX - rect.left) / rect.width))
    }, [])

    useEffect(() => {
        if (!isDraggingSplit) {
            return undefined
        }
        const handlePointerMove = (event: PointerEvent) => {
            updateSplitFromClientX(event.clientX)
        }
        const stopDragging = () => {
            setIsDraggingSplit(false)
        }
        window.addEventListener('pointermove', handlePointerMove)
        window.addEventListener('pointerup', stopDragging)
        window.addEventListener('pointercancel', stopDragging)
        return () => {
            window.removeEventListener('pointermove', handlePointerMove)
            window.removeEventListener('pointerup', stopDragging)
            window.removeEventListener('pointercancel', stopDragging)
        }
    }, [isDraggingSplit, updateSplitFromClientX])

    function handleSelectVersion(version: VersionRead) {
        if (stageMode.kind === 'compare') {
            const ids = stageMode.ids
            if (ids.length === 2) {
                if (version.versionId === ids[0]) {
                    const nextA = visibleVersions?.find(v => v.versionId === ids[1])
                    if (nextA) {
                        setContextVersion(nextA)
                    }
                    setStageMode({ kind: 'compare', ids: [ids[1]] })
                } else if (version.versionId === ids[1]) {
                    setStageMode({ kind: 'compare', ids: [ids[0]] })
                } else {
                    setStageMode({ kind: 'compare', ids: [ids[0], version.versionId] })
                }
            } else if (version.versionId !== ids[0]) {
                setStageMode({ kind: 'compare', ids: [ids[0], version.versionId] })
            }
            return
        }

        if (stageMode.kind === 'merge-pick') {
            if (!isVersionMergeable(version)) {
                return
            }
            setContextVersion(version)
            const currentIds = stageMode.ids
            const firstId = currentIds[0]
            if (currentIds.includes(version.versionId)) {
                setStageMode({ kind: 'merge-pick', ids: currentIds.filter(id => id !== version.versionId) })
            } else if (currentIds.length < 2 || !firstId) {
                setStageMode({ kind: 'merge-pick', ids: [...currentIds, version.versionId] })
            } else {
                setStageMode({ kind: 'merge-pick', ids: [firstId, version.versionId] })
            }
            return
        }

        setContextVersion(version)
        if (stageMode.kind === 'variants' && !isLDrawVersionType(version.modelType)) {
            setStageMode({ kind: 'view' })
        }
    }

    function handleToggleVariants(version?: VersionRead) {
        const target = version || activeVersion
        if (!target || !isLDrawVersionType(target.modelType)) {
            return
        }
        if (stageMode.kind === 'variants' && target.versionId === activeVersion?.versionId) {
            setStageMode({ kind: 'view' })
            return
        }
        setContextVersion(target)
        setStageMode({ kind: 'variants' })
        if (!hash && isMobilePortraitViewport()) {
            void push('#model')
        }
    }

    function handleToggleCompare(version?: VersionRead) {
        if (orderedVersions.length < 2) {
            return
        }
        const versionA = version || activeVersion || orderedVersions[0]
        if (!versionA) {
            return
        }
        const basePartner = (versionA.baseVersionIds || [])
            .map(id => orderedVersions.find(v => v.versionId === id))
            .find((v): v is VersionRead => Boolean(v && v.versionId !== versionA.versionId))
        const versionB = basePartner || orderedVersions.find(v => v.versionId !== versionA.versionId)
        if (!versionB) {
            return
        }
        setContextVersion(versionA)
        void push(`/products/${productId}/versions/${versionA.versionId}+${versionB.versionId}/compare`)
    }

    function handleToggleMerge(version?: VersionRead) {
        if (mergeableCount < 2) {
            return
        }
        if (stageMode.kind === 'merge-pick') {
            setStageMode({ kind: 'view' })
            return
        }
        const candidate = (version && isVersionMergeable(version))
            ? version
            : (activeVersion && isVersionMergeable(activeVersion) ? activeVersion : undefined)
        setStageMode({ kind: 'merge-pick', ids: candidate ? [candidate.versionId] : [] })
        if (hash === '#model' && isMobilePortraitViewport()) {
            void push(modelListUrl)
        }
    }

    function handleStartMerge() {
        if (selectedMergeVersions.length !== 2) {
            return
        }
        void push(`/products/${productId}/versions/${selectedMergeVersions.map(v => v.versionId).join('+')}/merge`)
    }

    function handleCancelMode() {
        setStageMode({ kind: 'view' })
    }

    function handleOpenSettings(version: VersionRead) {
        setContextVersion(version)
        setSettingsOpen(true)
    }

    function handleFocus3D(version: VersionRead) {
        setContextVersion(version)
        if (!hash) {
            void push('#model')
        }
    }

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

    const selectionMode: VersionTreeSelectionMode =
        stageMode.kind === 'compare'
            ? 'compare'
            : stageMode.kind === 'merge-pick'
                ? 'merge'
                : 'single'

    const items: ProductFooterItem[] = [
        { text: 'Models view', image: VersionIcon, hash: '' },
        { text: '3D focus', image: PartIconImg, hash: '#model' }
    ]

    return (
        (product && members && visibleVersions) ? (
            product.deleted ? (
                <Redirect to='/'/>
            ) : (
                <>
                    <main className={`view product-version sidebar persistent-split ${!hash ? 'hidden' : 'visible'}`}>
                        <ProductVersionPane
                            productId={productId}
                            versions={visibleVersions}
                            hasUser={Boolean(contextUser)}
                            canAuthor={canAuthor}
                            contextVersionId={activeVersion?.versionId}
                            selectionMode={selectionMode}
                            compareIds={compareIds}
                            mergeIds={mergeIds}
                            uvrSummaries={resolvedUvrSummaries}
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
                            renderVariantPreview={(version, variantName) => {
                                const tileBatchKey = `${version.versionId}:${version.updated}`
                                const tiles = variantCollageTiles[tileBatchKey]
                                const tile = getCachedVariantCollageTile(tiles, variantName)
                                const label = humanizeUvrIdentifier(variantName) || variantName
                                if (tile?.dataUrl) {
                                    return (
                                        <img
                                            src={tile.dataUrl}
                                            className='image version-variant-collage-img'
                                            data-variant-rendered='true'
                                            alt={label}
                                            title={label}
                                        />
                                    )
                                }
                                if (settledCollageBatches[tileBatchKey]) {
                                    return (
                                        <span className='version-preview-fallback version-variant-collage-fallback' aria-label={`${label} preview unavailable`}>
                                            <PartIcon/>
                                        </span>
                                    )
                                }
                                return (
                                    <img
                                        src={LoadIcon}
                                        className='icon small animation spin'
                                        alt={`Loading ${label} preview`}
                                    />
                                )
                            }}
                            onSelectVersion={handleSelectVersion}
                            onCancelMode={handleCancelMode}
                            onStartMerge={handleStartMerge}
                        />
                        <div className='version-stage-pane'>
                            <ProductVersionStageToolbar
                                productId={productId}
                                activeVersion={activeVersion}
                                activeHue={activeHue}
                                versionCount={orderedVersions.length}
                                mergeableCount={mergeableCount}
                                variantsActive={stageMode.kind === 'variants'}
                                compareActive={stageMode.kind === 'compare'}
                                mergeActive={stageMode.kind === 'merge-pick'}
                                versionExtraActions={versionExtraActions}
                                onFocus3D={handleFocus3D}
                                onToggleVariants={handleToggleVariants}
                                onToggleCompare={handleToggleCompare}
                                onToggleMerge={handleToggleMerge}
                                onOpenSettings={handleOpenSettings}
                                onDownloadVersion={version => {
                                    void handleDownloadVersion(version)
                                }}
                            />
                            <div className='version-stage-canvas'>
                                <ProductView3D
                                    productId={productId}
                                    mouse={true}
                                    hideVersionSelect={true}
                                    variantCollage={true}
                                    compareVersion={compareSplitReady ? compareVersionB : undefined}
                                    splitRatio={compareSplitReady ? splitRatio : undefined}
                                />
                                {compareSplitReady && compareVersionA && compareVersionB && (
                                    <>
                                        <div ref={splitStageRef} className='version-split-stage'>
                                            <div
                                                role='slider'
                                                tabIndex={0}
                                                aria-label='3D split comparison divider'
                                                aria-valuemin={5}
                                                aria-valuemax={95}
                                                aria-valuenow={Math.round(splitRatio * 100)}
                                                className={`version-split-divider${isDraggingSplit ? ' dragging' : ''}`}
                                                style={{ left: `${splitRatio * 100}%` }}
                                                onPointerDown={event => {
                                                    event.stopPropagation()
                                                    event.preventDefault()
                                                    setIsDraggingSplit(true)
                                                    updateSplitFromClientX(event.clientX)
                                                }}
                                                onKeyDown={event => {
                                                    if (event.key === 'ArrowLeft') {
                                                        event.preventDefault()
                                                        setSplitRatio(prev => clampSplitRatio(prev - 0.05))
                                                    } else if (event.key === 'ArrowRight') {
                                                        event.preventDefault()
                                                        setSplitRatio(prev => clampSplitRatio(prev + 0.05))
                                                    }
                                                }}
                                            >
                                                <span className='version-split-handle' aria-hidden='true'>⇄</span>
                                            </div>
                                        </div>
                                        <div className='version-compare-hud'>
                                            <span className='badge blue'>A: {formatVersionTag(compareVersionA)}</span>
                                            <input
                                                type='range'
                                                min={5}
                                                max={95}
                                                aria-label='3D split slider between model A and model B'
                                                value={Math.round(splitRatio * 100)}
                                                onChange={event => setSplitRatio(Number(event.currentTarget.value) / 100)}
                                            />
                                            <span className='badge green'>B: {formatVersionTag(compareVersionB)}</span>
                                            <button
                                                type='button'
                                                className='version-hud-close'
                                                title='Close 3D compare'
                                                aria-label='Close 3D compare'
                                                onClick={handleCancelMode}
                                            >
                                                ×
                                            </button>
                                        </div>
                                    </>
                                )}
                                {stageMode.kind === 'variants' && activeVersion && isLDrawVersionType(activeVersion.modelType) && (
                                    <VariantOverlayPanel
                                        productId={productId}
                                        version={activeVersion}
                                        onClose={handleCancelMode}
                                        onSaved={savedVersion => {
                                            setContextVersion(savedVersion)
                                        }}
                                    />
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
                                className={`workbench-rail-btn ${!hash && stageMode.kind === 'view' ? 'active' : ''}`.trim()}
                                title='Browse model history'
                                onClick={() => {
                                    if (hash) {
                                        void push(modelListUrl)
                                    }
                                }}
                            >
                                <TreeIcon/>
                                <span>Models</span>
                            </button>
                            <button
                                type='button'
                                className={`workbench-rail-btn ${stageMode.kind === 'compare' ? 'active' : ''}`.trim()}
                                title='Compare two models in 3D'
                                disabled={orderedVersions.length < 2}
                                onClick={() => handleToggleCompare()}
                            >
                                <ShowIcon/>
                                <span>Compare</span>
                            </button>
                            <button
                                type='button'
                                className={`workbench-rail-btn ${stageMode.kind === 'merge-pick' ? 'active' : ''}`.trim()}
                                title={mergeableCount >= 2 ? 'Combine two models' : 'Create at least 2 brick models to combine'}
                                disabled={mergeableCount < 2}
                                onClick={() => handleToggleMerge()}
                            >
                                <MergeIcon/>
                                <span>Merge</span>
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
                        <VersionSettingsModal
                            isOpen={settingsOpen}
                            productId={productId}
                            version={activeVersion}
                            versions={visibleVersions}
                            activeHue={activeHue}
                            canAuthor={canAuthor}
                            onClose={() => setSettingsOpen(false)}
                            onUpdated={nextVersion => {
                                if (nextVersion) {
                                    setContextVersion(nextVersion)
                                }
                            }}
                            onDeleted={deletedVersionId => {
                                const remaining = orderedVersions.filter(v => v.versionId !== deletedVersionId)
                                if (remaining[0]) {
                                    setContextVersion(remaining[0])
                                }
                                if (stageMode.kind === 'variants') {
                                    setStageMode({ kind: 'view' })
                                }
                            }}
                        />
                    </main>
                    <ProductFooter items={items}/>
                </>
            )
        ) : (
            <LoadingView/>
        )
    )
}
