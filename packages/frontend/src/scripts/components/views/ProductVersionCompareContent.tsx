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
import { formatDateHourMinute } from '../../functions/time'
import { computeColor } from '../../functions/tree'
import { PartIcon, RotateIcon, TreeIcon } from '../icons/EditorIcons'
import { BorderLayout } from '../layout/BorderLayout'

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
    renderModelGraph?: (model: Group) => React.ReactNode
    onSelectVersionPair?: (versionA: VersionRead, versionB: VersionRead) => void
    onClose: () => void
}

export const ProductVersionCompareContent: React.FC<ProductVersionCompareContentProps> = ({
    productId,
    versionIdParam,
    versions,
    isCompact,
    renderViewport,
    renderModelGraph,
    onSelectVersionPair,
    onClose
}) => {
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
    const [activeDetailTab, setActiveDetailTab] = useState<'A' | 'B'>('A')
    const [splitRatio, setSplitRatio] = useState(0.5)
    const [isDraggingSplit, setIsDraggingSplit] = useState(false)
    const [leftOpen, setLeftOpen] = useState(() => !isCompact)
    const [rightOpen, setRightOpen] = useState(() => !isCompact)
    const [loadedModels, setLoadedModels] = useState<{ model?: Group; compareModel?: Group }>({})
    const splitStageRef = useRef<HTMLDivElement | null>(null)

    useEffect(() => {
        setLeftOpen(!isCompact)
        setRightOpen(!isCompact)
    }, [isCompact])

    useEffect(() => {
        setLoadedModels({})
    }, [versionA?.versionId, versionB?.versionId])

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
                topClassName='compare-toolbar'
                topAriaLabel='Compare toolbar'
                closeTitle='Close comparison'
                closeAriaLabel='Close comparison'
                isCompact={isCompact}
                leftOpen={false}
                rightOpen={false}
                onClose={onClose}
                topBar={(
                    <div className='compare-toolbar-meta'>
                        <span className='compare-toolbar-title'>Compare Models</span>
                    </div>
                )}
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

    const detailVersion = activeDetailTab === 'A' ? versionA : versionB
    const detailGroup = activeDetailTab === 'A' ? loadedModels.model : loadedModels.compareModel
    const detailCounts = countModelParts(detailGroup)
    const detailHue = versionColors[detailVersion.versionId] ?? 240

    const topBar = (
        <>
            <div className='compare-toolbar-meta'>
                <span className='compare-toolbar-title'>Compare Models</span>
                <span className='badge blue'>A: {formatVersionTag(versionA)}</span>
                <span className='compare-toolbar-vs'>vs</span>
                <span className='badge green'>B: {formatVersionTag(versionB)}</span>
            </div>
            <div className='compare-toolbar-actions'>
                <button
                    type='button'
                    className='compare-toolbar-btn'
                    onClick={handleSwap}
                    title='Swap model A and model B'
                >
                    <RotateIcon/>
                    <span>Swap A ↔ B</span>
                </button>
                <button
                    type='button'
                    className='compare-toolbar-btn'
                    onClick={handleResetSplit}
                    title='Reset split position to 50%'
                >
                    50%
                </button>
            </div>
        </>
    )

    const leftSidebar = (
        <div className='compare-sidebar-panel'>
            <div className='compare-sidebar-header'>
                <h3>Models</h3>
                <div className='compare-slot-tabs' role='tablist' aria-label='Target compare slot'>
                    <button
                        type='button'
                        role='tab'
                        aria-selected={activeSlot === 'A'}
                        className={`compare-slot-btn${activeSlot === 'A' ? ' active slot-a' : ''}`}
                        onClick={() => setActiveSlot('A')}
                    >
                        Pick A
                    </button>
                    <button
                        type='button'
                        role='tab'
                        aria-selected={activeSlot === 'B'}
                        className={`compare-slot-btn${activeSlot === 'B' ? ' active slot-b' : ''}`}
                        onClick={() => setActiveSlot('B')}
                    >
                        Pick B
                    </button>
                </div>
            </div>
            <div className='compare-version-list'>
                {orderedVersions.map(version => {
                    const isA = version.versionId === versionA.versionId
                    const isB = version.versionId === versionB.versionId
                    const hue = versionColors[version.versionId] ?? 240
                    return (
                        <button
                            key={version.versionId}
                            type='button'
                            className={`compare-version-item${isA ? ' is-a' : ''}${isB ? ' is-b' : ''}`}
                            onClick={() => handlePickVersion(version)}
                        >
                            <span
                                className='compare-version-dot'
                                style={{ backgroundColor: hsl(hue) }}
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
                })}
            </div>
        </div>
    )

    const rightSidebar = (
        <div className='compare-sidebar-panel'>
            <div className='compare-sidebar-header'>
                <h3>Details</h3>
                <div className='compare-slot-tabs' role='tablist' aria-label='Inspect compared model details'>
                    <button
                        type='button'
                        role='tab'
                        aria-selected={activeDetailTab === 'A'}
                        className={`compare-slot-btn${activeDetailTab === 'A' ? ' active slot-a' : ''}`}
                        onClick={() => setActiveDetailTab('A')}
                    >
                        Model A
                    </button>
                    <button
                        type='button'
                        role='tab'
                        aria-selected={activeDetailTab === 'B'}
                        className={`compare-slot-btn${activeDetailTab === 'B' ? ' active slot-b' : ''}`}
                        onClick={() => setActiveDetailTab('B')}
                    >
                        Model B
                    </button>
                </div>
            </div>
            <div className='compare-details-body'>
                <div className='compare-detail-card'>
                    <div className='compare-detail-card-head'>
                        <span
                            className='compare-version-dot'
                            style={{ backgroundColor: hsl(detailHue) }}
                            aria-hidden='true'
                        />
                        <span className={`badge ${activeDetailTab === 'A' ? 'blue' : 'green'}`}>
                            {activeDetailTab}: {formatVersionTag(detailVersion)}
                        </span>
                    </div>
                    <p className='compare-detail-description'>
                        {detailVersion.description || 'No description provided.'}
                    </p>
                    <dl className='compare-detail-stats'>
                        <div>
                            <dt>Format</dt>
                            <dd>{detailVersion.modelType}</dd>
                        </div>
                        <div>
                            <dt>Created</dt>
                            <dd>{formatDateHourMinute(new Date(detailVersion.created))}</dd>
                        </div>
                        <div>
                            <dt>Parts / Meshes</dt>
                            <dd>{detailGroup ? `${detailCounts.nodes} / ${detailCounts.meshes}` : 'Loading...'}</dd>
                        </div>
                    </dl>
                </div>

                <div className='compare-details-graph-section'>
                    <h4>Model Hierarchy</h4>
                    {detailGroup ? (
                        <div className='compare-details-graph'>
                            {renderModelGraph ? (
                                renderModelGraph(detailGroup)
                            ) : (
                                <p className='compare-details-placeholder'>
                                    {detailCounts.nodes} part(s) / {detailCounts.meshes} mesh(es)
                                </p>
                            )}
                        </div>
                    ) : (
                        <p className='compare-details-placeholder'>
                            Waiting for 3D geometry of {formatVersionTag(detailVersion)}...
                        </p>
                    )}
                </div>
            </div>
        </div>
    )

    const bottomBar = (
        <>
            <div className='border-layout-bottom-group'>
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
            </div>

            <div className='border-layout-bottom-group compare-split-controls'>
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
            </div>

            <div className='border-layout-bottom-group'>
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
            </div>
        </>
    )

    return (
        <BorderLayout
            className='product-version-compare'
            topClassName='compare-toolbar'
            bottomClassName='compare-bottom-bar'
            topAriaLabel='Compare toolbar'
            bottomAriaLabel='Compare bottom toolbar'
            leftAriaLabel='Models sidebar'
            rightAriaLabel='Details sidebar'
            centerAriaLabel='3D split comparison viewport'
            closeTitle='Close comparison'
            closeAriaLabel='Close comparison'
            topBar={topBar}
            bottomBar={bottomBar}
            leftSidebar={leftSidebar}
            rightSidebar={rightSidebar}
            leftOpen={leftOpen}
            rightOpen={rightOpen}
            isCompact={isCompact}
            onBackdropClick={handleCloseOverlays}
            onClose={onClose}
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
