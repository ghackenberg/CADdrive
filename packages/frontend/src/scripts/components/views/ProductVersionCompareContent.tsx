import * as React from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { Group, Mesh } from 'three'

import { VersionRead } from 'productboard-common'

import {
    formatVersionTag,
    hsl,
    orderVersionsChronological,
    orderVersionsNewestFirst
} from './ProductVersionContent'
import { getInitialResolvedTheme, useOptionalTheme } from '../../contexts/Theme'
import { formatDateHourMinute } from '../../functions/time'
import { computeColor } from '../../functions/tree'
import { PartIcon, RotateIcon, TreeIcon } from '../icons/EditorIcons'
import { BorderLayout } from '../layout/BorderLayout'
import { SignatureSidebar, SignatureSidebarEmpty, SignatureSidebarSearch, SignatureSidebarTab } from '../layout/SignatureSidebar'
import { getSignatureTabId, SignatureTabs } from '../tabs/SignatureTabs'
import { Toolbar, ToolbarGroup, ToolbarSpacer } from '../toolbar/Toolbar'
import { ModelTreeDiff } from '../widgets/ModelTreeDiff'

export function clampSplitRatio(value: number): number {
    if (!Number.isFinite(value)) {
        return 0.5
    }
    return Math.min(0.95, Math.max(0.05, value))
}

export function parseCompareVersionIds(
    versionIdParam: string | undefined,
    orderedVersions: VersionRead[]
): { versionA?: VersionRead; versionB?: VersionRead } {
    if (orderedVersions.length === 0) {
        return {}
    }
    const rawIds = (versionIdParam ?? '')
        .split('+')
        .map(part => part.trim())
        .filter(Boolean)

    const matchedA = rawIds[0] ? orderedVersions.find(v => v.versionId === rawIds[0]) : undefined
    const versionA = matchedA ?? orderedVersions[0]
    if (!versionA) {
        return {}
    }

    const matchedB = rawIds[1]
        ? orderedVersions.find(v => v.versionId === rawIds[1] && v.versionId !== versionA.versionId)
        : undefined
    const basePartner = !matchedB
        ? (versionA.baseVersionIds || [])
            .map(id => orderedVersions.find(v => v.versionId === id && v.versionId !== versionA.versionId))
            .find((v): v is VersionRead => Boolean(v))
        : undefined
    const versionB = matchedB ?? basePartner ?? orderedVersions.find(v => v.versionId !== versionA.versionId)

    return { versionA, versionB }
}

export function countModelParts(group: Group | undefined): { meshes: number; nodes: number } {
    if (!group) {
        return { meshes: 0, nodes: 0 }
    }
    let meshes = 0
    let nodes = 0
    group.traverse(child => {
        if (child !== group && child.name) {
            nodes += 1
        }
        if ((child as Mesh).isMesh) {
            meshes += 1
        }
    })
    return { meshes, nodes }
}

export interface ProductVersionCompareContentProps {
    productId: string
    versionIdParam?: string
    versions: VersionRead[]
    isCompact: boolean
    renderViewport?: (params: {
        versionA: VersionRead
        versionB: VersionRead
        splitRatio: number
        onModelsLoaded: (models: { model?: Group; compareModel?: Group }) => void
    }) => React.ReactNode
    initialModels?: { model?: Group; compareModel?: Group }
    renderModelTreeDiff?: (params: {
        modelA?: Group
        modelB?: Group
        versionA: VersionRead
        versionB: VersionRead
    }) => React.ReactNode
    onSelectVersionPair?: (versionA: VersionRead, versionB: VersionRead) => void
    onClose: () => void
}

export const ProductVersionCompareContent: React.FC<ProductVersionCompareContentProps> = ({
    productId,
    versionIdParam,
    versions,
    isCompact,
    renderViewport,
    initialModels,
    renderModelTreeDiff,
    onSelectVersionPair,
    onClose
}) => {
    const isDarkTheme = (useOptionalTheme()?.resolvedTheme ?? getInitialResolvedTheme()) === 'dark'
    const visibleVersions = useMemo(
        () => versions.filter(v => !v.deleted),
        [versions]
    )
    const chronologicalVersions = useMemo(
        () => orderVersionsChronological(visibleVersions),
        [visibleVersions]
    )
    const orderedVersions = useMemo(
        () => orderVersionsNewestFirst(visibleVersions),
        [visibleVersions]
    )
    const versionColors = useMemo(
        () => computeColor(chronologicalVersions),
        [chronologicalVersions]
    )

    const { versionA, versionB } = useMemo(
        () => parseCompareVersionIds(versionIdParam, orderedVersions),
        [versionIdParam, orderedVersions]
    )

    const [activeSlot, setActiveSlot] = useState<'A' | 'B'>('B')
    const [versionSearch, setVersionSearch] = useState('')
    const [splitRatio, setSplitRatio] = useState(0.5)
    const [isDraggingSplit, setIsDraggingSplit] = useState(false)
    const [leftOpen, setLeftOpen] = useState(() => !isCompact)
    const [rightOpen, setRightOpen] = useState(() => !isCompact)
    const [leftExpanded, setLeftExpanded] = useState(false)
    const [rightExpanded, setRightExpanded] = useState(false)
    const [loadedModels, setLoadedModels] = useState<{ model?: Group; compareModel?: Group }>(
        () => initialModels ?? {}
    )
    const slotTabs = useMemo<SignatureSidebarTab[]>(() => [
        { id: 'A', label: 'Pick A', icon: <PartIcon/>, tone: 'focus', panelId: 'compare-version-list' },
        { id: 'B', label: 'Pick B', icon: <PartIcon/>, tone: 'primary', panelId: 'compare-version-list' }
    ], [])
    const normalizedVersionSearch = versionSearch.trim().toLowerCase()
    const filteredVersions = useMemo(() => {
        if (!normalizedVersionSearch) {
            return orderedVersions
        }
        return orderedVersions.filter(v => {
            const tag = formatVersionTag(v).toLowerCase()
            const desc = (v.description || '').toLowerCase()
            const modelType = (v.modelType || '').toLowerCase()
            return tag.includes(normalizedVersionSearch)
                || desc.includes(normalizedVersionSearch)
                || modelType.includes(normalizedVersionSearch)
        })
    }, [normalizedVersionSearch, orderedVersions])
    const pairKey = `${versionA?.versionId ?? ''}+${versionB?.versionId ?? ''}`
    const prevPairKeyRef = useRef(pairKey)
    const splitStageRef = useRef<HTMLDivElement | null>(null)

    useEffect(() => {
        setLeftOpen(!isCompact)
        setRightOpen(!isCompact)
        if (isCompact) {
            setLeftExpanded(false)
            setRightExpanded(false)
        }
    }, [isCompact])

    useEffect(() => {
        if (prevPairKeyRef.current !== pairKey) {
            prevPairKeyRef.current = pairKey
            setLoadedModels({})
        }
    }, [pairKey])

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

    const handleModelsLoaded = useCallback((models: { model?: Group; compareModel?: Group }) => {
        setLoadedModels(models)
    }, [])

    const handleToggleLeft = () => {
        setLeftOpen(prev => {
            const next = !prev
            if (isCompact && next) {
                setRightOpen(false)
            }
            return next
        })
    }

    const handleToggleRight = () => {
        setRightOpen(prev => {
            const next = !prev
            if (isCompact && next) {
                setLeftOpen(false)
            }
            return next
        })
    }

    const handleCloseOverlays = () => {
        setLeftOpen(false)
        setRightOpen(false)
    }

    if (!versionA || !versionB) {
        return (
            <BorderLayout
                className='product-version-compare'
                isCompact={isCompact}
                leftOpen={false}
                rightOpen={false}
            >
                <div className='compare-empty-state'>
                    <div className='compare-empty-card'>
                        <h2>Compare Models</h2>
                        <p>At least two non-deleted versions in product {productId} are required to compare 3D models.</p>
                        <button type='button' className='button fill blue' onClick={onClose}>
                            Back to Versions
                        </button>
                    </div>
                </div>
            </BorderLayout>
        )
    }

    const handlePickVersion = (picked: VersionRead) => {
        let nextA = versionA
        let nextB = versionB
        if (activeSlot === 'A') {
            if (picked.versionId === versionB.versionId) {
                nextA = versionB
                nextB = versionA
            } else {
                nextA = picked
            }
        } else {
            if (picked.versionId === versionA.versionId) {
                nextA = versionB
                nextB = versionA
            } else {
                nextB = picked
            }
        }
        if (nextA.versionId !== versionA.versionId || nextB.versionId !== versionB.versionId) {
            onSelectVersionPair?.(nextA, nextB)
        }
    }

    const handleSwap = () => {
        onSelectVersionPair?.(versionB, versionA)
    }

    const handleResetSplit = () => {
        setSplitRatio(0.5)
    }

    const leftSidebar = (
        <SignatureSidebar
            side='left'
            mode='docked'
            size='standard'
            open={leftOpen}
            keepMounted
            ariaLabel='Models'
            title='Models'
            titleTag='h3'
            expanded={!isCompact && leftExpanded}
            onExpandToggle={() => setLeftExpanded(prev => !prev)}
            onClose={() => setLeftOpen(false)}
            closeLabel='Close Models sidebar'
            closeTitle='Close Models sidebar'
            headerActions={(
                <div className='compare-sidebar-actions'>
                    <SignatureTabs
                        idPrefix='compare-slot'
                        mode='tabs'
                        variant='segmented'
                        size='sm'
                        overflow='stretch'
                        ariaLabel='Target compare slot'
                        items={slotTabs}
                        activeId={activeSlot}
                        onChange={id => setActiveSlot(id as 'A' | 'B')}
                        className='compare-slot-tabs'
                        tabClassName='compare-slot-btn'
                        activeTabClassName='active'
                    />
                    <button
                        type='button'
                        className='compare-slot-btn compare-swap-btn'
                        onClick={handleSwap}
                        title='Swap model A and model B'
                    >
                        <RotateIcon/>
                        <span>Swap</span>
                    </button>
                </div>
            )}
            subHeader={(
                <SignatureSidebarSearch
                    value={versionSearch}
                    onChange={setVersionSearch}
                    placeholder='Filter versions...'
                    ariaLabel='Filter versions'
                    clearLabel='Clear version filter'
                />
            )}
            bodyScrollable={true}
        >
            <div
                id='compare-version-list'
                role='tabpanel'
                aria-labelledby={getSignatureTabId('compare-slot', activeSlot)}
                className='compare-version-list'
            >
                {filteredVersions.length === 0 ? (
                    <SignatureSidebarEmpty
                        title='No matching models'
                        description='Try clearing or adjusting the search filter.'
                        action={versionSearch ? (
                            <button
                                type='button'
                                className='compare-toolbar-btn'
                                onClick={() => setVersionSearch('')}
                            >
                                Reset filter
                            </button>
                        ) : undefined}
                    />
                ) : (
                    filteredVersions.map(version => {
                        const isA = version.versionId === versionA.versionId
                        const isB = version.versionId === versionB.versionId
                        const hue = versionColors[version.versionId] ?? 240
                        return (
                            <button
                                key={version.versionId}
                                type='button'
                                aria-pressed={activeSlot === 'A' ? isA : isB}
                                className={`compare-version-item${isA ? ' is-a' : ''}${isB ? ' is-b' : ''}`}
                                onClick={() => handlePickVersion(version)}
                            >
                                <span
                                    className='compare-version-dot'
                                    style={{ backgroundColor: isDarkTheme ? hsl(hue, 58, 62) : hsl(hue) }}
                                    aria-hidden='true'
                                />
                                <span className='compare-version-info'>
                                    <span className='compare-version-heading'>
                                        <span className='compare-version-tag'>{formatVersionTag(version)}</span>
                                        {isA && <span className='badge blue'>A</span>}
                                        {isB && <span className='badge green'>B</span>}
                                    </span>
                                    <span className='compare-version-desc'>
                                        {version.description || formatDateHourMinute(new Date(version.created))}
                                    </span>
                                    <span className='compare-version-meta'>
                                        {version.modelType} · {formatDateHourMinute(new Date(version.created))}
                                    </span>
                                </span>
                            </button>
                        )
                    })
                )}
            </div>
        </SignatureSidebar>
    )

    const rightSidebar = (
        <SignatureSidebar
            side='right'
            mode='docked'
            size='standard'
            open={rightOpen}
            keepMounted
            ariaLabel='Model Tree Diff'
            title='Model Tree Diff'
            titleTag='h3'
            expanded={!isCompact && rightExpanded}
            onExpandToggle={() => setRightExpanded(prev => !prev)}
            onClose={() => setRightOpen(false)}
            closeLabel='Close Details sidebar'
            closeTitle='Close Details sidebar'
            headerActions={(
                <div className='compare-diff-pair-badges'>
                    <span className='badge blue'>A: {formatVersionTag(versionA)}</span>
                    <span className='badge green'>B: {formatVersionTag(versionB)}</span>
                </div>
            )}
            bodyScrollable={false}
            bodyClassName='compare-details-body'
        >
            {renderModelTreeDiff ? (
                renderModelTreeDiff({
                    modelA: loadedModels.model,
                    modelB: loadedModels.compareModel,
                    versionA,
                    versionB
                })
            ) : (
                <ModelTreeDiff
                    modelA={loadedModels.model}
                    modelB={loadedModels.compareModel}
                    versionA={versionA}
                    versionB={versionB}
                />
            )}
        </SignatureSidebar>
    )

    const bottomBar = (
        <Toolbar embedded={true} label='Compare bottom toolbar'>
            <ToolbarGroup className='border-layout-bottom-group' label='Models sidebar toggle'>
                <button
                    type='button'
                    className={`border-layout-toggle-btn${leftOpen ? ' active' : ''}`}
                    aria-expanded={leftOpen}
                    onClick={handleToggleLeft}
                    title='Toggle Models sidebar'
                >
                    <TreeIcon/>
                    <span>Models</span>
                </button>
            </ToolbarGroup>

            <ToolbarSpacer/>

            <ToolbarGroup className='border-layout-bottom-group compare-split-controls' label='Comparison split controls'>
                <span className='badge blue'>A: {formatVersionTag(versionA)}</span>
                <input
                    type='range'
                    min={5}
                    max={95}
                    aria-label='3D split slider between model A and model B'
                    value={Math.round(splitRatio * 100)}
                    onChange={event => setSplitRatio(clampSplitRatio(Number(event.currentTarget.value) / 100))}
                />
                <span className='badge green'>B: {formatVersionTag(versionB)}</span>
                <button
                    type='button'
                    className='compare-toolbar-btn'
                    onClick={handleSwap}
                    title='Swap model A and model B'
                >
                    Swap
                </button>
                <button
                    type='button'
                    className='compare-toolbar-btn'
                    onClick={handleResetSplit}
                    title='Reset split to 50%'
                >
                    50%
                </button>
            </ToolbarGroup>

            <ToolbarSpacer/>

            <ToolbarGroup className='border-layout-bottom-group' label='Details sidebar toggle'>
                <button
                    type='button'
                    className={`border-layout-toggle-btn${rightOpen ? ' active' : ''}`}
                    aria-expanded={rightOpen}
                    onClick={handleToggleRight}
                    title='Toggle Details sidebar'
                >
                    <PartIcon/>
                    <span>Details</span>
                </button>
            </ToolbarGroup>
        </Toolbar>
    )

    return (
        <BorderLayout
            className='product-version-compare'
            bottomClassName='compare-bottom-bar'
            bottomAriaLabel='Compare bottom toolbar'
            leftAriaLabel='Models sidebar'
            rightAriaLabel='Details sidebar'
            centerAriaLabel='3D split comparison viewport'
            bottomBar={bottomBar}
            leftSidebar={leftSidebar}
            rightSidebar={rightSidebar}
            leftOpen={leftOpen}
            rightOpen={rightOpen}
            leftExpanded={!isCompact && leftExpanded}
            rightExpanded={!isCompact && rightExpanded}
            isCompact={isCompact}
            onBackdropClick={handleCloseOverlays}
        >
            <div className='compare-viewport'>
                {renderViewport ? (
                    renderViewport({
                        versionA,
                        versionB,
                        splitRatio,
                        onModelsLoaded: handleModelsLoaded
                    })
                ) : (
                    <div className='compare-viewport-placeholder'/>
                )}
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
            </div>
        </BorderLayout>
    )
}
