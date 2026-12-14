import * as React from 'react'
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { Redirect, useParams } from 'react-router'

import { CacheAPI, UvrVersionSummary } from 'productboard-client'
import { VersionRead } from 'productboard-common'

import { LoadingView } from './Loading'
import { ProductVersionCompareModal } from './ProductVersionCompareModal'
import {
    formatVersionTag,
    isVersionMergeable,
    orderVersionsNewestFirst,
    ProductVersionPane,
    ProductVersionStageToolbar,
    VersionTreeSelectionMode
} from './ProductVersionContent'
import { ProductVersionMergeModal } from './ProductVersionMergeModal'
import { useDisplayLocation } from '../../contexts/DisplayLocation'
import { getInitialResolvedTheme, useOptionalTheme } from '../../contexts/Theme'
import { UserContext } from '../../contexts/User'
import { VersionContext } from '../../contexts/Version'
import { pickCompareSourceVersion } from '../../functions/compareHelpers'
import { pickMergeSourceVersion } from '../../functions/mergeHelpers'
import { humanizeUvrIdentifier } from '../../functions/plainLabels'
import { buildVersionVariantCollagePreview, makeVariantPreviewCacheKey } from '../../functions/variantCollage'
import { useProduct } from '../../hooks/entity'
import { useAsyncHistory } from '../../hooks/history'
import { useMembers, useVersions } from '../../hooks/list'
import { useModalRoute } from '../../hooks/useModalRoute'
import { isLDrawVersionType, useProductUvrSummaries } from '../../hooks/useProductUvrSummaries'
import {
    BackIcon,
    MergeIcon,
    PartIcon,
    PlusIcon,
    ShowIcon,
    TreeIcon
} from '../icons/EditorIcons'
import { BorderLayout, useCompactLayout } from '../layout/BorderLayout'
import { SignatureSidebar } from '../layout/SignatureSidebar'
import { ProductFooter, ProductFooterItem } from '../snippets/ProductFooter'
import { SignatureTabItem, SignatureTabs } from '../tabs/SignatureTabs'
import { ProductUserName } from '../values/ProductUserName'
import { ProductUserPicture } from '../values/ProductUserPicture'
import { downloadVersionFile } from '../widgets/LiveModelStage'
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
        <img src={LoadIcon} className='icon small animation spin app-mono-icon' alt='Loading preview'/>
    )
}

export type VersionStageMode =
    | { kind: 'view' }
    | { kind: 'compare'; ids: [string] | [string, string] }

export interface ProductVersionProps {
    uvrSummaries?: Record<string, UvrVersionSummary>
}

function clampSplitRatio(ratio: number): number {
    return Math.min(0.95, Math.max(0.05, ratio))
}

export const ProductVersionView: React.FC<ProductVersionProps> = ({
    uvrSummaries
}) => {
    const { push, replace } = useAsyncHistory()
    const { modalLink, openModal } = useModalRoute()
    const { contextUser } = useContext(UserContext)
    const { contextVersion, setContextVersion } = useContext(VersionContext)
    const { pathname, search, hash } = useDisplayLocation()
    const resolvedTheme = useOptionalTheme()?.resolvedTheme ?? getInitialResolvedTheme()
    const { productId } = useParams<{ productId: string }>()
    const modelListUrl = `${pathname}${search}`
    const isCompactLayout = useCompactLayout()

    const product = useProduct(productId)
    const members = useMembers(productId)
    const versions = useVersions(productId)

    const splitStageRef = useRef<HTMLDivElement>(null)

    const [stageMode, setStageMode] = useState<VersionStageMode>({ kind: 'view' })
    const [compareModalOpen, setCompareModalOpen] = useState(false)
    const [mergeModalOpen, setMergeModalOpen] = useState(false)
    const [splitRatio, setSplitRatio] = useState(0.5)
    const [isDraggingSplit, setIsDraggingSplit] = useState(false)
    const [variantCollagePreviews, setVariantCollagePreviews] = useState<Record<string, string>>({})
    const [settledCollagePreviews, setSettledCollagePreviews] = useState<Record<string, boolean>>({})
    const [isStageSidebarOpen, setIsStageSidebarOpen] = useState<boolean>(() => !isCompactLayout || hash === '#model')
    const [isStageSidebarExpanded, setIsStageSidebarExpanded] = useState<boolean>(false)
    const prevProductIdRef = useRef(productId)
    const prevCompactRef = useRef(isCompactLayout)
    const prevHashRef = useRef(hash)

    useEffect(() => {
        setStageMode({ kind: 'view' })
        setCompareModalOpen(false)
        setMergeModalOpen(false)
        setSplitRatio(0.5)
        setIsDraggingSplit(false)
        setVariantCollagePreviews({})
        setSettledCollagePreviews({})
    }, [productId])

    useEffect(() => {
        const productChanged = prevProductIdRef.current !== productId
        const compactChanged = prevCompactRef.current !== isCompactLayout
        const hashChanged = prevHashRef.current !== hash
        prevProductIdRef.current = productId
        prevCompactRef.current = isCompactLayout
        prevHashRef.current = hash

        if (productChanged) {
            setIsStageSidebarOpen(!isCompactLayout || hash === '#model')
            setIsStageSidebarExpanded(false)
            return
        }
        if (compactChanged) {
            setIsStageSidebarOpen(!isCompactLayout || hash === '#model')
            if (isCompactLayout) {
                setIsStageSidebarExpanded(false)
            }
            return
        }
        if (hashChanged) {
            if (hash === '#model') {
                setIsStageSidebarOpen(true)
            } else if (isCompactLayout) {
                setIsStageSidebarOpen(false)
            }
        }
    }, [productId, isCompactLayout, hash])

    const handleSetStageSidebarOpen = useCallback((nextOpen: boolean) => {
        setIsStageSidebarOpen(nextOpen)
        if (isCompactLayout) {
            if (nextOpen && hash !== '#model') {
                void replace(`${pathname}${search}#model`)
            } else if (!nextOpen && hash === '#model') {
                void replace(`${pathname}${search}`)
            }
        }
    }, [isCompactLayout, hash, pathname, search, replace])

    const handleToggleStageSidebar = useCallback(() => {
        handleSetStageSidebarOpen(!isStageSidebarOpen)
    }, [handleSetStageSidebarOpen, isStageSidebarOpen])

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

    const compareIds = useMemo(
        () => (stageMode.kind === 'compare' ? stageMode.ids : []),
        [stageMode]
    )

    const compareSourceVersion = useMemo(
        () => pickCompareSourceVersion(activeVersion, orderedVersions),
        [activeVersion, orderedVersions]
    )

    const mergeSourceVersion = useMemo(
        () => pickMergeSourceVersion(activeVersion, orderedVersions),
        [activeVersion, orderedVersions]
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

    useEffect(() => {
        if (stageMode.kind === 'compare' && compareVersionA && contextVersion?.versionId !== compareVersionA.versionId) {
            setContextVersion(compareVersionA)
        }
    }, [stageMode.kind, compareVersionA, contextVersion, setContextVersion])

    useEffect(() => {
        if (!visibleVersions) {
            return
        }
        if (orderedVersions.length < 2) {
            setCompareModalOpen(false)
        }
        if (mergeableCount < 2) {
            setMergeModalOpen(false)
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
        }
    }, [visibleVersions, orderedVersions, mergeableCount, stageMode])

    useEffect(() => {
        if (collageTargets.length === 0) {
            return undefined
        }
        let cancelled = false

        for (const { version, summary } of collageTargets) {
            const batchKey = makeVariantPreviewCacheKey(version, resolvedTheme)
            void buildVersionVariantCollagePreview(version, summary, resolvedTheme).then(dataUrl => {
                if (cancelled) {
                    return
                }
                if (dataUrl) {
                    setVariantCollagePreviews(prev => ({
                        ...prev,
                        [batchKey]: dataUrl
                    }))
                }
                setSettledCollagePreviews(prev => ({
                    ...prev,
                    [batchKey]: true
                }))
            }).catch(() => {
                if (cancelled) {
                    return
                }
                setSettledCollagePreviews(prev => ({
                    ...prev,
                    [batchKey]: true
                }))
            })
        }

        return () => {
            cancelled = true
        }
    }, [collageTargets, resolvedTheme])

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

        setContextVersion(version)
    }

    function handleToggleCompare(version?: VersionRead) {
        if (orderedVersions.length < 2) {
            return
        }
        const candidate = pickCompareSourceVersion(version ?? activeVersion, orderedVersions)
        if (!candidate) {
            return
        }
        setContextVersion(candidate)
        setCompareModalOpen(true)
    }

    function handleConfirmCompareTarget(source: VersionRead, target: VersionRead) {
        setCompareModalOpen(false)
        void push(`/products/${productId}/versions/${source.versionId}+${target.versionId}/compare`)
    }

    function handleToggleMerge(version?: VersionRead) {
        if (mergeableCount < 2) {
            return
        }
        const candidate = pickMergeSourceVersion(version ?? activeVersion, orderedVersions)
        if (!candidate) {
            return
        }
        setContextVersion(candidate)
        setMergeModalOpen(true)
    }

    function handleConfirmMergeTarget(source: VersionRead, target: VersionRead) {
        setMergeModalOpen(false)
        void push(`/products/${productId}/versions/${source.versionId}+${target.versionId}/merge`)
    }

    function handleCancelMode() {
        setStageMode({ kind: 'view' })
    }

    function handleOpenSettings(version: VersionRead) {
        setContextVersion(version)
        openModal(`/products/${productId}/versions/${version.versionId}/settings`)
    }

    function handleFocus3D(version: VersionRead) {
        setContextVersion(version)
        handleSetStageSidebarOpen(true)
    }

    async function handleDownloadVersion(version: VersionRead) {
        await downloadVersionFile(productId, version)
    }

    const renderSingleVersionPreview = (version: VersionRead) => (
        version.imageType ? (
            <em>
                <AuthorizedVersionImage fileId={`${version.versionId}.${version.imageType}`}/>
            </em>
        ) : (
            <span className='version-preview-fallback' aria-label='Preview unavailable'>
                <PartIcon/>
            </span>
        )
    )

    const selectionMode: VersionTreeSelectionMode =
        stageMode.kind === 'compare'
            ? 'compare'
            : 'single'

    const items: ProductFooterItem[] = [
        { text: 'Models view', image: VersionIcon, hash: '' },
        { text: '3D focus', image: PartIconImg, hash: '#model' }
    ]

    const railItems: SignatureTabItem[] = [
        {
            id: 'products',
            label: 'Products',
            icon: <BackIcon/>,
            title: 'All Products',
            to: '/products',
            exact: true,
            active: false
        },
        {
            id: 'models',
            label: 'Models',
            icon: <TreeIcon/>,
            title: 'Browse model history',
            active: (!isCompactLayout || !isStageSidebarOpen) && !hash && stageMode.kind === 'view'
        },
        {
            id: 'compare',
            label: 'Compare',
            icon: <ShowIcon/>,
            title: orderedVersions.length >= 2 ? 'Compare two models in 3D' : 'Add at least 2 models to compare in 3D',
            disabled: orderedVersions.length < 2,
            active: compareModalOpen || stageMode.kind === 'compare'
        },
        {
            id: 'merge',
            label: 'Merge',
            icon: <MergeIcon/>,
            title: mergeableCount >= 2 ? 'Combine two models' : 'Create at least 2 brick models to combine',
            disabled: mergeableCount < 2,
            active: mergeModalOpen
        },
        {
            id: 'new-model',
            label: 'New model',
            icon: <PlusIcon/>,
            title: 'Create new model',
            to: canAuthor ? `/products/${productId}/versions/new/editor` : modalLink('/auth/email'),
            exact: true,
            active: false
        }
    ]

    const stageOverlays = (
        <>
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
        </>
    )

    const rightSidebar = (
        <SignatureSidebar
            side='right'
            mode='docked'
            size={isStageSidebarExpanded ? 'wide' : 'standard'}
            open={isStageSidebarOpen}
            keepMounted={true}
            bodyScrollable={false}
            ariaLabel='3D Model sidebar'
            title='3D Model'
            titleIcon={<PartIcon/>}
            expanded={isStageSidebarExpanded}
            onExpandToggle={() => setIsStageSidebarExpanded(prev => !prev)}
            expandButtonClassName='product-sidebar-expand-btn'
            onClose={() => handleSetStageSidebarOpen(false)}
        >
            <div className='version-stage-pane'>
                <ProductView3D
                    productId={productId}
                    mouse={true}
                    hideVersionSelect={true}
                    variantCollage={true}
                    hideGraph={true}
                    compareVersion={compareSplitReady ? compareVersionB : undefined}
                    splitRatio={compareSplitReady ? splitRatio : undefined}
                    renderToolbar={() => (
                        <ProductVersionStageToolbar
                            productId={productId}
                            activeVersion={activeVersion}
                            versionCount={orderedVersions.length}
                            mergeableCount={mergeableCount}
                            compareActive={compareModalOpen}
                            mergeActive={mergeModalOpen}
                            onFocus3D={handleFocus3D}
                            onToggleCompare={handleToggleCompare}
                            onToggleMerge={handleToggleMerge}
                            onOpenSettings={handleOpenSettings}
                            onDownloadVersion={version => {
                                void handleDownloadVersion(version)
                            }}
                        />
                    )}
                    stageOverlays={stageOverlays}
                />
            </div>
        </SignatureSidebar>
    )

    return (
        (product && members && visibleVersions) ? (
            product.deleted ? (
                <Redirect to='/'/>
            ) : (
                <>
                    <BorderLayout
                        className={`product-version product-split-view persistent-split${isStageSidebarExpanded ? ' is-sidebar-expanded' : ''}`}
                        isCompact={isCompactLayout}
                        centerAriaLabel='Models list'
                        rightAriaLabel='3D Model sidebar'
                        rightOpen={isStageSidebarOpen}
                        rightExpanded={isStageSidebarExpanded}
                        rightSize={isStageSidebarExpanded ? 'wide' : 'standard'}
                        rightSidebar={rightSidebar}
                        onBackdropClick={() => handleSetStageSidebarOpen(false)}
                        overlay={(
                            <SignatureTabs
                                idPrefix='models-rail'
                                mode='nav'
                                variant='rail'
                                orientation='vertical'
                                overflow='scroll'
                                ariaLabel='Models workspace rail'
                                items={railItems}
                                className='workbench-landscape-rail'
                                tabClassName='workbench-rail-btn'
                                activeTabClassName='active'
                                onChange={id => {
                                    if (id === 'models') {
                                        handleSetStageSidebarOpen(false)
                                        if (hash && !isCompactLayout) {
                                            void push(modelListUrl)
                                        }
                                    } else if (id === 'compare') {
                                        handleToggleCompare()
                                    } else if (id === 'merge') {
                                        handleToggleMerge()
                                    }
                                }}
                            />
                        )}
                    >
                        <ProductVersionPane
                            productId={productId}
                            versions={visibleVersions}
                            hasUser={Boolean(contextUser)}
                            canAuthor={canAuthor}
                            contextVersionId={activeVersion?.versionId}
                            selectionMode={selectionMode}
                            compareIds={compareIds}
                            uvrSummaries={resolvedUvrSummaries}
                            emptyStateIcon={<img src={VersionIcon} className='app-mono-icon' alt='No models'/>}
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
                            renderPreview={renderSingleVersionPreview}
                            renderVariantCollagePreview={(version, variantNames) => {
                                const batchKey = makeVariantPreviewCacheKey(version, resolvedTheme)
                                const dataUrl = variantCollagePreviews[batchKey]
                                const labelsText = variantNames.map(name => humanizeUvrIdentifier(name) || name).join(', ')
                                if (dataUrl) {
                                    return (
                                        <em>
                                            <img
                                                src={dataUrl}
                                                className='image'
                                                data-variant-collage-preview='true'
                                                alt={`${formatVersionTag(version)} variants: ${labelsText}`}
                                                title={labelsText}
                                            />
                                        </em>
                                    )
                                }
                                if (settledCollagePreviews[batchKey]) {
                                    return renderSingleVersionPreview(version)
                                }
                                return (
                                    <em>
                                        <img src={LoadIcon} className='icon small animation spin app-mono-icon' alt='Loading variants preview'/>
                                    </em>
                                )
                            }}
                            onSelectVersion={handleSelectVersion}
                            onCancelMode={handleCancelMode}
                            isStageSidebarOpen={isStageSidebarOpen}
                            onToggleStageSidebar={handleToggleStageSidebar}
                        />
                    </BorderLayout>
                    <ProductFooter items={items}/>
                    <ProductVersionCompareModal
                        isOpen={compareModalOpen}
                        sourceVersion={compareSourceVersion}
                        versions={visibleVersions}
                        onConfirm={handleConfirmCompareTarget}
                        onClose={() => setCompareModalOpen(false)}
                    />
                    <ProductVersionMergeModal
                        isOpen={mergeModalOpen}
                        sourceVersion={mergeSourceVersion}
                        versions={visibleVersions}
                        onConfirm={handleConfirmMergeTarget}
                        onClose={() => setMergeModalOpen(false)}
                    />
                </>
            )
        ) : (
            <LoadingView/>
        )
    )
}
