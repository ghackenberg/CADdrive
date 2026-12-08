import * as React from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { Group, Mesh } from 'three'

import { VersionRead } from 'productboard-common'

import { ProductVersionCompareModal } from './ProductVersionCompareModal'
import {
    formatVersionTag,
    hsl,
    orderVersionsChronological
} from './ProductVersionContent'
import {
    CompareUrlSelectionResult,
    getCompareCandidateNotice,
    parseCompareVersionIds,
    resolveCompareUrlSelection
} from '../../functions/compareHelpers'
import { formatDateHourMinute } from '../../functions/time'
import { computeColor } from '../../functions/tree'
import { useUsersMap } from '../../hooks/map'
import { BackIcon, PartIcon, ShowIcon } from '../icons/EditorIcons'
import { BorderLayout } from '../layout/BorderLayout'
import { SignatureSidebar } from '../layout/SignatureSidebar'
import { Toolbar, ToolbarGroup, ToolbarSpacer } from '../toolbar/Toolbar'
import { ProductUserName } from '../values/ProductUserName'
import { ProductUserPicture } from '../values/ProductUserPicture'
import { ModelTreeDiff } from '../widgets/ModelTreeDiff'

export { parseCompareVersionIds }

export function clampSplitRatio(value: number): number {
    if (!Number.isFinite(value)) {
        return 0.5
    }
    return Math.min(0.95, Math.max(0.05, value))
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
    selection?: CompareUrlSelectionResult
    isCompact: boolean
    targetPickerOpen?: boolean
    onOpenTargetPicker?: () => void
    onCloseTargetPicker?: () => void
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
    selection,
    isCompact,
    targetPickerOpen,
    onOpenTargetPicker,
    onCloseTargetPicker,
    renderViewport,
    initialModels,
    renderModelTreeDiff,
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
    const versionColors = useMemo(
        () => computeColor(chronologicalVersions),
        [chronologicalVersions]
    )

    const resolvedSelection = useMemo(
        () => selection ?? resolveCompareUrlSelection(versionIdParam, versions),
        [selection, versionIdParam, versions]
    )
    const versionA = resolvedSelection.valid ? resolvedSelection.source : undefined
    const versionB = resolvedSelection.valid ? resolvedSelection.target : undefined

    const [splitRatio, setSplitRatio] = useState(0.5)
    const [isDraggingSplit, setIsDraggingSplit] = useState(false)
    const [rightOpen, setRightOpen] = useState(() => !isCompact)
    const [rightExpanded, setRightExpanded] = useState(false)
    const [localTargetPickerOpen, setLocalTargetPickerOpen] = useState<boolean>(
        () => Boolean(resolvedSelection.needsTarget)
    )
    const [loadedModels, setLoadedModels] = useState<{ model?: Group; compareModel?: Group }>(
        () => initialModels ?? {}
    )
    const userIds = useMemo(
        () => [versionA?.userId, versionB?.userId].filter((id): id is string => Boolean(id)),
        [versionA?.userId, versionB?.userId]
    )
    const usersById = useUsersMap(userIds)
    const pairKey = `${versionA?.versionId ?? ''}+${versionB?.versionId ?? ''}`
    const prevPairKeyRef = useRef(pairKey)
    const splitStageRef = useRef<HTMLDivElement | null>(null)

    useEffect(() => {
        setRightOpen(!isCompact)
        if (isCompact) {
            setRightExpanded(false)
        }
    }, [isCompact])

    useEffect(() => {
        setLocalTargetPickerOpen(Boolean(resolvedSelection.needsTarget))
    }, [versionIdParam, resolvedSelection.needsTarget, resolvedSelection.valid])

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

    const handleToggleRight = () => {
        setRightOpen(prev => !prev)
    }

    const handleCloseOverlays = () => {
        setRightOpen(false)
    }

    const effectiveTargetPickerOpen = targetPickerOpen ?? localTargetPickerOpen
    const openTargetPicker = () => {
        if (onOpenTargetPicker) {
            onOpenTargetPicker()
        } else {
            setLocalTargetPickerOpen(true)
        }
    }
    const closeTargetPicker = () => {
        if (onCloseTargetPicker) {
            onCloseTargetPicker()
        } else {
            setLocalTargetPickerOpen(false)
        }
    }

    if (!resolvedSelection.valid || !versionA || !versionB) {
        const singleSource = resolvedSelection.singleSourceCandidate
        const canPickTarget = Boolean(singleSource) && visibleVersions.length >= 2
        const handleGuardModalClose = () => {
            closeTargetPicker()
            if (resolvedSelection.needsTarget) {
                onClose()
            }
        }
        const guardModal = canPickTarget && singleSource ? (
            <ProductVersionCompareModal
                isOpen={effectiveTargetPickerOpen}
                sourceVersion={singleSource}
                versions={visibleVersions}
                onConfirm={(source, target) => {
                    closeTargetPicker()
                    onSelectVersionPair?.(source, target)
                }}
                onClose={handleGuardModalClose}
            />
        ) : undefined

        const guardTitle = resolvedSelection.needsTarget
            ? 'Pick a model to compare with'
            : resolvedSelection.reasonCode === 'unavailable'
                ? 'Model unavailable'
                : 'Compare models'
        const guardMessage = resolvedSelection.reason || 'Pick two models to compare side by side.'

        return (
            <BorderLayout
                className='product-version-compare compare-guard-view'
                isCompact={isCompact}
                leftOpen={false}
                rightOpen={false}
                overlay={guardModal}
            >
                <div className='compare-empty-state'>
                    <div className='compare-empty-card' role='alert'>
                        <h2>{guardTitle}</h2>
                        <p>{guardMessage}</p>
                        <div className='compare-empty-actions'>
                            {canPickTarget && (
                                <button
                                    type='button'
                                    className='button fill blue editor-icon-btn'
                                    onClick={openTargetPicker}
                                >
                                    <ShowIcon/>
                                    <span>{resolvedSelection.needsTarget ? 'Pick a model' : 'Pick another model'}</span>
                                </button>
                            )}
                            <button
                                type='button'
                                className={canPickTarget ? 'button stroke gray editor-icon-btn' : 'button fill blue editor-icon-btn'}
                                onClick={onClose}
                            >
                                <BackIcon/>
                                <span>Back to models</span>
                            </button>
                        </div>
                    </div>
                </div>
            </BorderLayout>
        )
    }

    const handleSwap = () => {
        onSelectVersionPair?.(versionB, versionA)
    }

    const handleResetSplit = () => {
        setSplitRatio(0.5)
    }

    const hueA = versionColors[versionA.versionId] ?? 240
    const hueB = versionColors[versionB.versionId] ?? 240
    const crossTypeNotice = getCompareCandidateNotice(versionA, versionB)

    const rightSidebar = (
        <SignatureSidebar
            side='right'
            mode='docked'
            size='standard'
            open={rightOpen}
            keepMounted
            ariaLabel='Changes'
            title='Changes'
            titleTag='h3'
            expanded={!isCompact && rightExpanded}
            onExpandToggle={() => setRightExpanded(prev => !prev)}
            onClose={() => setRightOpen(false)}
            closeLabel='Close Changes sidebar'
            closeTitle='Close Changes sidebar'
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
            <ToolbarSpacer/>

            <ToolbarGroup className='border-layout-bottom-group compare-split-controls' label='Comparison split controls'>
                <span
                    className='badge version-badge'
                    style={{ backgroundColor: hsl(hueA) }}
                >
                    {formatVersionTag(versionA)}
                </span>
                <input
                    type='range'
                    min={5}
                    max={95}
                    aria-label={`3D split slider between ${formatVersionTag(versionA)} and ${formatVersionTag(versionB)}`}
                    value={Math.round(splitRatio * 100)}
                    onChange={event => setSplitRatio(clampSplitRatio(Number(event.currentTarget.value) / 100))}
                />
                <span
                    className='badge version-badge'
                    style={{ backgroundColor: hsl(hueB) }}
                >
                    {formatVersionTag(versionB)}
                </span>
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

            <ToolbarGroup className='border-layout-bottom-group' label='Changes sidebar toggle'>
                <button
                    type='button'
                    className={`border-layout-toggle-btn${rightOpen ? ' active' : ''}`}
                    aria-expanded={rightOpen}
                    onClick={handleToggleRight}
                    title='Toggle Changes sidebar'
                >
                    <PartIcon/>
                    <span>Changes</span>
                </button>
            </ToolbarGroup>
        </Toolbar>
    )

    return (
        <BorderLayout
            className='product-version-compare'
            bottomClassName='compare-bottom-bar'
            bottomAriaLabel='Compare bottom toolbar'
            rightAriaLabel='Changes sidebar'
            centerAriaLabel='3D split comparison viewport'
            bottomBar={bottomBar}
            rightSidebar={rightSidebar}
            leftOpen={false}
            rightOpen={rightOpen}
            rightExpanded={!isCompact && rightExpanded}
            isCompact={isCompact}
            onBackdropClick={handleCloseOverlays}
            overlay={(
                <ProductVersionCompareModal
                    isOpen={effectiveTargetPickerOpen}
                    sourceVersion={versionA}
                    defaultTargetId={versionB.versionId}
                    versions={visibleVersions}
                    onConfirm={(source, target) => {
                        closeTargetPicker()
                        onSelectVersionPair?.(source, target)
                    }}
                    onClose={closeTargetPicker}
                />
            )}
        >
            <div className='compare-context-bar' role='region' aria-label='Compared models'>
                <div className='compare-context-models'>
                    <div
                        className='compare-context-model is-source'
                        title={versionA.description || formatVersionTag(versionA)}
                    >
                        <span
                            className='badge version-badge'
                            style={{ backgroundColor: hsl(hueA) }}
                        >
                            {formatVersionTag(versionA)}
                        </span>
                        <span className='compare-context-role'>Your model</span>
                        <span className='compare-context-meta'>
                            <ProductUserPicture
                                userId={versionA.userId}
                                productId={productId}
                                user={usersById[versionA.userId]}
                                class='icon small round middle'
                            />
                            <ProductUserName
                                userId={versionA.userId}
                                productId={productId}
                            />
                            <span className='compare-context-sep' aria-hidden='true'>·</span>
                            <span className='compare-context-time'>
                                {formatDateHourMinute(new Date(versionA.created))}
                            </span>
                        </span>
                    </div>

                    <span className='compare-context-vs' aria-hidden='true'>⇄</span>

                    <div
                        className='compare-context-model is-target'
                        title={versionB.description || formatVersionTag(versionB)}
                    >
                        <span
                            className='badge version-badge'
                            style={{ backgroundColor: hsl(hueB) }}
                        >
                            {formatVersionTag(versionB)}
                        </span>
                        <span className='compare-context-role'>Compared with</span>
                        <span className='compare-context-meta'>
                            <ProductUserPicture
                                userId={versionB.userId}
                                productId={productId}
                                user={usersById[versionB.userId]}
                                class='icon small round middle'
                            />
                            <ProductUserName
                                userId={versionB.userId}
                                productId={productId}
                            />
                            <span className='compare-context-sep' aria-hidden='true'>·</span>
                            <span className='compare-context-time'>
                                {formatDateHourMinute(new Date(versionB.created))}
                            </span>
                        </span>
                    </div>

                    {crossTypeNotice && (
                        <span className='compare-context-notice' role='note'>
                            {crossTypeNotice}
                        </span>
                    )}
                </div>

                <div className='compare-context-actions'>
                    <button
                        type='button'
                        className='compare-toolbar-btn'
                        onClick={openTargetPicker}
                    >
                        Change...
                    </button>
                    <button
                        type='button'
                        className='compare-toolbar-btn'
                        onClick={handleSwap}
                        title='Swap Your model and Compared with'
                    >
                        Swap sides
                    </button>
                </div>
            </div>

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
