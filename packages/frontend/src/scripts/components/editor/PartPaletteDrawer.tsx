import * as React from 'react'

import { Material } from 'three'

import { ensureLDrawIndex, hasLDrawPartThumbnailSync, resolveLDrawPartUrlSync } from 'productboard-client'

import { ColorSwatchPopover } from './ContextualSelectionBar'
import type { EditorDrawerTab } from './HistoryTreeDrawer'
import { getInitialResolvedTheme, useOptionalTheme } from '../../contexts/Theme'
import { getCachedPartThumbnailSync, getOrRenderPartThumbnail } from '../../functions/partThumbnails'
import { getPlainPartLabel, getPlainPartSearchText } from '../../functions/plainLabels'
import { getMaterialColor } from '../../loaders/ldraw'
import { PartIcon, PlacementIcon } from '../icons/EditorIcons'
import { SignatureSidebar, SignatureSidebarEmpty, SignatureSidebarSearch, SignatureSidebarTab } from '../layout/SignatureSidebar'
import { SignatureTabItem, SignatureTabPanel, SignatureTabs } from '../tabs/SignatureTabs'

const BASIC_COLOR_CODES = ['4', '1', '14', '2', '15', '0', '25', '71']

const GROUP_LABELS: Record<string, string> = {
    brick: 'Bricks',
    round: 'Round & Cones',
    flat: 'Plates & Tiles'
}

function getGroupDisplayLabel(groupKey: string): string {
    return GROUP_LABELS[groupKey] || groupKey
}

export interface PartBlockGroup {
    group: string
    items: string[]
}

export const DEFAULT_PART_BLOCKS: PartBlockGroup[] = [
    { group: 'brick', items: ['3005', '3004', '3622', '3010', '3009', '3008', '6111', '6112', '2465', '3003', '3002', '3001', '2456', '3007', '3006', '2356', '6212', '4202', '4201', '4204', '30072'] },
    { group: 'round', items: ['3062b', '6141', '6177', '3942b', '3943b', '4150'] },
    { group: 'flat', items: ['3024', '3023b', '3021', '3020', '3070a', '3069b'] }
]

export interface PartPaletteDrawerProps {
    isOpen: boolean
    readOnly?: boolean
    blocks?: PartBlockGroup[]
    selectedPartName?: string
    activePlacementBlock?: string
    availableMaterials?: Material[]
    modelColorCodes?: string[]
    selectedMaterial?: Material
    onSelectColor: (material: Material, event: React.MouseEvent) => void
    onNewPartDragStart: (event: React.DragEvent, file: string) => void
    onNewPartDragEnd?: () => void
    onTouchPartDragStart?: (file: string) => void
    onTouchPartDragMove?: (clientX: number, clientY: number) => void
    onTouchPartDragEnd?: (clientX: number, clientY: number, committed: boolean) => void
    onTogglePlacement: (block: string) => void
    onClose?: () => void
    isExpanded?: boolean
    onToggleExpanded?: () => void
    embeddedInSheet?: boolean
    docked?: boolean
    extraHeaderSlot?: React.ReactNode
    activeTab?: string
    onTabChange?: (tabId: string) => void
    extraTabs?: EditorDrawerTab[]
}

export const PartPaletteDrawer: React.FC<PartPaletteDrawerProps> = ({
    isOpen,
    readOnly = false,
    blocks = DEFAULT_PART_BLOCKS,
    selectedPartName,
    activePlacementBlock,
    availableMaterials,
    modelColorCodes,
    selectedMaterial,
    onSelectColor,
    onNewPartDragStart,
    onNewPartDragEnd,
    onTouchPartDragStart,
    onTouchPartDragMove,
    onTouchPartDragEnd,
    onTogglePlacement,
    onClose,
    isExpanded = false,
    onToggleExpanded,
    embeddedInSheet = false,
    docked = false,
    extraHeaderSlot,
    activeTab,
    onTabChange,
    extraTabs = []
}) => {
    const [searchQuery, setSearchQuery] = React.useState('')
    const [activeGroup, setActiveGroup] = React.useState<string>('all')
    const [internalTab, setInternalTab] = React.useState<string>('bricks')
    const [ldrawIndexReady, setLdrawIndexReady] = React.useState(false)
    const [touchGhost, setTouchGhost] = React.useState<{ block: string; x: number; y: number } | null>(null)
    const [fallbackThumbs, setFallbackThumbs] = React.useState<Record<string, string>>({})
    const [failedThumbs, setFailedThumbs] = React.useState<Record<string, boolean>>({})
    const isMountedRef = React.useRef(true)
    const requestedFallbacksRef = React.useRef<Set<string>>(new Set())
    const resolvedTheme = useOptionalTheme()?.resolvedTheme ?? getInitialResolvedTheme()
    const resolvedThemeRef = React.useRef(resolvedTheme)
    resolvedThemeRef.current = resolvedTheme
    const prevThemeRef = React.useRef(resolvedTheme)

    React.useEffect(() => {
        isMountedRef.current = true
        let active = true
        ensureLDrawIndex()
            .then(() => active && setLdrawIndexReady(true))
            .catch(() => active && setLdrawIndexReady(true))
        return () => {
            active = false
            isMountedRef.current = false
        }
    }, [])

    React.useEffect(() => {
        if (prevThemeRef.current === resolvedTheme) {
            return
        }
        prevThemeRef.current = resolvedTheme
        requestedFallbacksRef.current.clear()
        setFallbackThumbs({})
        setFailedThumbs({})
    }, [resolvedTheme])

    const requestFallbackThumbnail = React.useCallback((block: string) => {
        const cached = getCachedPartThumbnailSync(block, resolvedTheme)
        if (cached) {
            setFallbackThumbs(prev => (prev[block] === cached ? prev : { ...prev, [block]: cached }))
            return
        }
        if (requestedFallbacksRef.current.has(block)) {
            return
        }
        requestedFallbacksRef.current.add(block)
        const requestTheme = resolvedTheme
        void getOrRenderPartThumbnail(block, requestTheme).then(dataUrl => {
            if (!isMountedRef.current || resolvedThemeRef.current !== requestTheme) {
                return
            }
            if (dataUrl) {
                setFallbackThumbs(prev => ({ ...prev, [block]: dataUrl }))
            } else {
                setFailedThumbs(prev => ({ ...prev, [block]: true }))
            }
        })
    }, [resolvedTheme])

    React.useEffect(() => {
        if (!ldrawIndexReady) {
            return
        }
        for (const group of blocks) {
            for (const block of group.items) {
                if (hasLDrawPartThumbnailSync(block) === false) {
                    requestFallbackThumbnail(block)
                }
            }
        }
    }, [ldrawIndexReady, blocks, requestFallbackThumbnail])

    const touchSessionRef = React.useRef<{
        block: string
        file: string
        startX: number
        startY: number
        lastX: number
        lastY: number
        pointerId: number | null
        source: 'pointer' | 'touch'
        active: boolean
        timerId: number | null
        cleanup: () => void
    } | null>(null)
    const suppressNextClickRef = React.useRef(false)
    const callbacksRef = React.useRef({
        onTouchPartDragStart,
        onTouchPartDragMove,
        onTouchPartDragEnd
    })
    callbacksRef.current = {
        onTouchPartDragStart,
        onTouchPartDragMove,
        onTouchPartDragEnd
    }

    const endTouchSession = React.useCallback((commit: boolean, clientX?: number, clientY?: number) => {
        const session = touchSessionRef.current
        if (!session) {
            return
        }
        touchSessionRef.current = null
        if (session.timerId !== null) {
            window.clearTimeout(session.timerId)
        }
        session.cleanup()
        setTouchGhost(null)

        if (session.active) {
            suppressNextClickRef.current = true
            window.setTimeout(() => {
                suppressNextClickRef.current = false
            }, 350)
            callbacksRef.current.onTouchPartDragEnd?.(
                clientX ?? session.lastX,
                clientY ?? session.lastY,
                commit
            )
        }
    }, [])

    React.useEffect(() => {
        return () => {
            endTouchSession(false)
        }
    }, [endTouchSession])

    const isPointOverCanvas = (clientX: number, clientY: number): boolean => {
        const el = document.elementFromPoint(clientX, clientY)
        return Boolean(el && (el.tagName === 'CANVAS' || el.closest('.widget.model_view_3d')))
    }

    const activateTouchSession = (session: NonNullable<typeof touchSessionRef.current>) => {
        if (session.active) {
            return
        }
        session.active = true
        if (session.timerId !== null) {
            window.clearTimeout(session.timerId)
            session.timerId = null
        }
        setTouchGhost({ block: session.block, x: session.lastX, y: session.lastY })
        callbacksRef.current.onTouchPartDragStart?.(session.file)
        if (isPointOverCanvas(session.lastX, session.lastY)) {
            callbacksRef.current.onTouchPartDragMove?.(session.lastX, session.lastY)
        }
    }

    const beginTouchSession = (
        block: string,
        clientX: number,
        clientY: number,
        pointerId: number | null,
        source: 'pointer' | 'touch'
    ) => {
        if (readOnly || !callbacksRef.current.onTouchPartDragStart) {
            return
        }
        if (touchSessionRef.current) {
            return
        }

        const handleWindowPointerMove = (e: PointerEvent) => {
            const cur = touchSessionRef.current
            if (!cur || cur.source !== 'pointer' || e.pointerId !== cur.pointerId) {
                return
            }
            cur.lastX = e.clientX
            cur.lastY = e.clientY
            if (!cur.active) {
                if (isPointOverCanvas(e.clientX, e.clientY)) {
                    activateTouchSession(cur)
                } else if (Math.hypot(e.clientX - cur.startX, e.clientY - cur.startY) > 10) {
                    endTouchSession(false)
                    return
                }
            }
            if (cur.active) {
                setTouchGhost({ block: cur.block, x: e.clientX, y: e.clientY })
                callbacksRef.current.onTouchPartDragMove?.(e.clientX, e.clientY)
            }
        }

        const handleWindowTouchMove = (e: TouchEvent) => {
            const cur = touchSessionRef.current
            const touch = e.touches[0] || e.changedTouches[0]
            if (!cur || !touch) {
                return
            }
            cur.lastX = touch.clientX
            cur.lastY = touch.clientY
            if (!cur.active) {
                if (isPointOverCanvas(touch.clientX, touch.clientY)) {
                    if (e.cancelable) {
                        e.preventDefault()
                    }
                    activateTouchSession(cur)
                } else if (cur.source === 'touch' && Math.hypot(touch.clientX - cur.startX, touch.clientY - cur.startY) > 10) {
                    endTouchSession(false)
                    return
                }
            }
            if (cur.active) {
                if (e.cancelable) {
                    e.preventDefault()
                }
                if (cur.source === 'touch') {
                    setTouchGhost({ block: cur.block, x: touch.clientX, y: touch.clientY })
                    callbacksRef.current.onTouchPartDragMove?.(touch.clientX, touch.clientY)
                }
            }
        }

        const handleWindowPointerUp = (e: PointerEvent) => {
            const cur = touchSessionRef.current
            if (!cur || cur.source !== 'pointer' || e.pointerId !== cur.pointerId) {
                return
            }
            endTouchSession(true, e.clientX, e.clientY)
        }

        const handleWindowPointerCancel = (e: PointerEvent) => {
            const cur = touchSessionRef.current
            if (!cur || cur.source !== 'pointer' || e.pointerId !== cur.pointerId) {
                return
            }
            if (cur.active) {
                cur.source = 'touch'
                cur.pointerId = null
                window.removeEventListener('pointermove', handleWindowPointerMove)
                window.removeEventListener('pointerup', handleWindowPointerUp)
                window.removeEventListener('pointercancel', handleWindowPointerCancel)
                window.addEventListener('touchend', handleWindowTouchEnd)
                window.addEventListener('touchcancel', handleWindowTouchCancel)
                return
            }
            endTouchSession(false, e.clientX, e.clientY)
        }

        const handleWindowTouchEnd = (e: TouchEvent) => {
            const cur = touchSessionRef.current
            if (!cur || cur.source !== 'touch') {
                return
            }
            const touch = e.changedTouches[0]
            if (cur.active && e.cancelable) {
                e.preventDefault()
            }
            endTouchSession(true, touch?.clientX, touch?.clientY)
        }

        const handleWindowTouchCancel = (e: TouchEvent) => {
            const cur = touchSessionRef.current
            if (!cur || cur.source !== 'touch') {
                return
            }
            const touch = e.changedTouches[0]
            endTouchSession(false, touch?.clientX, touch?.clientY)
        }

        window.addEventListener('touchmove', handleWindowTouchMove, { capture: true, passive: false })
        if (source === 'pointer') {
            window.addEventListener('pointermove', handleWindowPointerMove)
            window.addEventListener('pointerup', handleWindowPointerUp)
            window.addEventListener('pointercancel', handleWindowPointerCancel)
        } else {
            window.addEventListener('touchend', handleWindowTouchEnd)
            window.addEventListener('touchcancel', handleWindowTouchCancel)
        }

        const session: NonNullable<typeof touchSessionRef.current> = {
            block,
            file: `${block}.dat`,
            startX: clientX,
            startY: clientY,
            lastX: clientX,
            lastY: clientY,
            pointerId,
            source,
            active: false,
            timerId: window.setTimeout(() => {
                const cur = touchSessionRef.current
                if (cur && !cur.active) {
                    activateTouchSession(cur)
                }
            }, 160),
            cleanup: () => {
                window.removeEventListener('touchmove', handleWindowTouchMove, { capture: true })
                window.removeEventListener('pointermove', handleWindowPointerMove)
                window.removeEventListener('pointerup', handleWindowPointerUp)
                window.removeEventListener('pointercancel', handleWindowPointerCancel)
                window.removeEventListener('touchend', handleWindowTouchEnd)
                window.removeEventListener('touchcancel', handleWindowTouchCancel)
            }
        }
        touchSessionRef.current = session
    }

    const quickColors = React.useMemo(() => {
        if (!availableMaterials || availableMaterials.length === 0) {
            return []
        }
        const byCode = new Map<string, Material>()
        for (const mat of availableMaterials) {
            const code = mat.userData?.code
            if (code !== undefined && code !== null) {
                byCode.set(String(code), mat)
            }
        }
        if (modelColorCodes !== undefined) {
            const seen = new Set<string>()
            const matched: Material[] = []
            for (const rawCode of modelColorCodes) {
                const code = String(rawCode)
                if (seen.has(code)) {
                    continue
                }
                seen.add(code)
                const mat = byCode.get(code)
                if (mat) {
                    matched.push(mat)
                }
            }
            return matched
        }
        const matched = BASIC_COLOR_CODES
            .map(code => byCode.get(code))
            .filter((mat): mat is Material => Boolean(mat))
        return matched.length > 0 ? matched : availableMaterials.slice(0, 8)
    }, [availableMaterials, modelColorCodes])

    const categoryItems = React.useMemo<SignatureTabItem[]>(() => [
        { id: 'all', label: 'All' },
        ...blocks.map(group => ({
            id: group.group,
            label: getGroupDisplayLabel(group.group)
        }))
    ], [blocks])

    const hasExtraTabs = extraTabs.length > 0 && !embeddedInSheet
    const activeExtraTab = hasExtraTabs ? extraTabs.find(tab => tab.id === (activeTab ?? internalTab)) : undefined
    const resolvedTab = activeExtraTab ? activeExtraTab.id : 'bricks'

    const handleTabChange = React.useCallback((tabId: string) => {
        if (activeTab === undefined) {
            setInternalTab(tabId)
        }
        onTabChange?.(tabId)
    }, [activeTab, onTabChange])

    const drawerTabs = React.useMemo<SignatureSidebarTab[]>(() => [
        {
            id: 'bricks',
            label: 'Bricks',
            icon: <PartIcon/>
        },
        ...extraTabs.map(tab => ({
            id: tab.id,
            label: tab.label,
            icon: tab.icon,
            badge: tab.badge
        }))
    ], [extraTabs])

    if (!isOpen && !embeddedInSheet && !docked) {
        return null
    }

    const normalizedQuery = searchQuery.trim().toLowerCase()
    const selectedBlockId = selectedPartName ? selectedPartName.split('.')[0] : undefined
    const selectedMaterialCode = selectedMaterial?.userData?.code !== undefined
        ? String(selectedMaterial.userData.code)
        : undefined

    const filteredGroups = blocks
        .filter(group => activeGroup === 'all' || group.group === activeGroup)
        .map(group => {
            const groupLabel = getGroupDisplayLabel(group.group).toLowerCase()
            return {
                group: group.group,
                items: normalizedQuery
                    ? group.items.filter(item =>
                        getPlainPartSearchText(item).includes(normalizedQuery)
                        || group.group.toLowerCase().includes(normalizedQuery)
                        || groupLabel.includes(normalizedQuery)
                    )
                    : group.items
            }
        })
        .filter(group => group.items.length > 0)

    const paletteControls = (
        <>
            <div className='editor-palette-colors'>
                {quickColors.length > 0 && (
                    <div
                        className='editor-quick-colors'
                        role='group'
                        aria-label={modelColorCodes !== undefined ? 'Model colors' : 'Quick basic colors'}
                    >
                        {quickColors.map(mat => {
                            const code = String(mat.userData?.code ?? '')
                            const matName = mat.name ? mat.name.trim() : `Color ${code}`
                            const isSelected = selectedMaterialCode === code
                            let backgroundColor = 'var(--surface-hover, #cccccc)'
                            try {
                                backgroundColor = getMaterialColor(mat)
                            } catch {
                                // fallback
                            }
                            return (
                                <button
                                    key={code}
                                    type='button'
                                    className={`editor-quick-color-btn ${isSelected ? 'selected' : ''}`}
                                    style={{ backgroundColor }}
                                    title={matName}
                                    aria-label={`Color ${matName}`}
                                    aria-pressed={isSelected}
                                    onClick={event => onSelectColor(mat, event)}
                                />
                            )
                        })}
                    </div>
                )}

                <ColorSwatchPopover
                    availableMaterials={availableMaterials}
                    selectedMaterial={selectedMaterial}
                    onSelectMaterial={onSelectColor}
                    title='More colors'
                    placement='bottom'
                    align={quickColors.length > 0 ? 'right' : 'left'}
                />
            </div>

            <SignatureSidebarSearch
                value={searchQuery}
                onChange={setSearchQuery}
                placeholder='Search bricks (e.g. 2x4, cone, plate)...'
                ariaLabel='Search bricks'
                clearLabel='Clear brick search'
            />

            <SignatureTabs
                mode='filter'
                variant='segmented'
                size='sm'
                overflow='scroll'
                ariaLabel='Brick categories'
                idPrefix='palette-categories'
                items={categoryItems}
                activeId={activeGroup}
                onChange={setActiveGroup}
                className='editor-chip-row'
                tabClassName='editor-chip'
                activeTabClassName='active'
            />

            <div className='editor-palette-hint'>
                {readOnly
                    ? 'Sign in with edit permission to drag or place bricks'
                    : activePlacementBlock
                        ? `Tap 3D mat to place ${getPlainPartLabel(activePlacementBlock)} (tap again to stop)`
                        : 'Drag onto 3D mat or tap a brick to place'}
            </div>
        </>
    )

    const partsGridContent = (
        <div className='editor-parts-scroll'>
            {filteredGroups.length > 0 ? (
                filteredGroups.map(brickList => (
                    <section className={`editor-part-group ${brickList.group}`} key={brickList.group}>
                        <h3 className='editor-part-group-title'>{getGroupDisplayLabel(brickList.group)}</h3>
                        <div className='editor-part-grid'>
                            {brickList.items.map(block => {
                                const isPlacementTarget = activePlacementBlock === block
                                const isSelectedMatch = selectedBlockId === block
                                const plainLabel = getPlainPartLabel(block)
                                return (
                                    <button
                                        key={block}
                                        type='button'
                                        draggable={!readOnly}
                                        disabled={readOnly}
                                        className={`editor-part-tile ${isPlacementTarget ? 'placement-active' : ''} ${isSelectedMatch ? 'selected' : ''}`}
                                        title={readOnly ? 'Sign in with edit permission to place bricks' : `${plainLabel} — drag or tap to place`}
                                        aria-pressed={isPlacementTarget}
                                        onDragStart={event => onNewPartDragStart(event, `${block}.dat`)}
                                        onDragEnd={() => onNewPartDragEnd?.()}
                                        onPointerDown={event => {
                                            if (event.pointerType === 'touch' || event.pointerType === 'pen') {
                                                beginTouchSession(block, event.clientX, event.clientY, event.pointerId, 'pointer')
                                            }
                                        }}
                                        onTouchStart={event => {
                                            if (event.touches.length === 1) {
                                                const touch = event.touches[0]
                                                beginTouchSession(block, touch.clientX, touch.clientY, null, 'touch')
                                            } else if (event.touches.length > 1) {
                                                endTouchSession(false)
                                            }
                                        }}
                                        onClick={() => {
                                            if (suppressNextClickRef.current) {
                                                suppressNextClickRef.current = false
                                                return
                                            }
                                            onTogglePlacement(block)
                                        }}
                                    >
                                        {ldrawIndexReady && (() => {
                                            if (failedThumbs[block]) {
                                                return <span className='editor-part-fallback-icon' aria-hidden='true'><PartIcon/></span>
                                            }
                                            const fallbackSrc = fallbackThumbs[block] || getCachedPartThumbnailSync(block, resolvedTheme)
                                            if (!fallbackSrc && hasLDrawPartThumbnailSync(block) === false) {
                                                return <span className='editor-part-fallback-icon' aria-hidden='true'><PartIcon/></span>
                                            }
                                            return (
                                                <img
                                                    src={fallbackSrc || resolveLDrawPartUrlSync(`${block}.png`)}
                                                    alt={plainLabel}
                                                    loading='lazy'
                                                    draggable={false}
                                                    onError={() => requestFallbackThumbnail(block)}
                                                />
                                            )
                                        })()}
                                        <span className='editor-part-code'>{plainLabel}</span>
                                        {isPlacementTarget && (
                                            <span className='editor-part-place-badge' aria-hidden='true'>
                                                <PlacementIcon/>
                                            </span>
                                        )}
                                    </button>
                                )
                            })}
                        </div>
                    </section>
                ))
            ) : (
                <SignatureSidebarEmpty
                    className='editor-empty-state'
                    title='No matching bricks found'
                    description={normalizedQuery ? 'Try a different brick name or clear the filter.' : undefined}
                />
            )}
        </div>
    )

    return (
        <>
            <SignatureSidebar
                side='right'
                mode={docked ? 'docked' : (embeddedInSheet ? 'sheet' : 'floating')}
                size={resolvedTab === 'simulation' ? 'wide' : 'standard'}
                open={isOpen || embeddedInSheet}
                keepMounted={docked}
                ariaLabel={hasExtraTabs ? 'Bricks and simulations' : 'Bricks palette'}
                className={`editor-drawer editor-palette-drawer ${embeddedInSheet ? 'embedded' : ''} ${docked ? 'docked' : ''} ${!embeddedInSheet && isExpanded ? 'is-expanded' : ''}`.trim()}
                title={hasExtraTabs ? undefined : 'Bricks'}
                titleIcon={hasExtraTabs ? undefined : <PartIcon/>}
                tabs={hasExtraTabs ? drawerTabs : undefined}
                activeTab={hasExtraTabs ? resolvedTab : undefined}
                onTabChange={hasExtraTabs ? handleTabChange : undefined}
                tabsAriaLabel='Bricks and simulations tabs'
                tabsIdPrefix='editor-palette'
                headerActions={extraHeaderSlot}
                expanded={!embeddedInSheet && isExpanded}
                onExpandToggle={embeddedInSheet ? undefined : onToggleExpanded}
                onClose={embeddedInSheet ? undefined : onClose}
                closeLabel='Close bricks drawer'
                closeTitle='Close bricks drawer'
                subHeader={resolvedTab === 'bricks' ? paletteControls : undefined}
                bodyScrollable={false}
            >
                {hasExtraTabs ? (
                    <SignatureTabPanel
                        tabId={resolvedTab}
                        activeId={resolvedTab}
                        idPrefix='editor-palette'
                        className='editor-drawer-tab-panel'
                    >
                        {activeExtraTab ? (
                            <div className='editor-extra-tab-panel'>
                                {activeExtraTab.render()}
                            </div>
                        ) : (
                            partsGridContent
                        )}
                    </SignatureTabPanel>
                ) : (
                    partsGridContent
                )}
            </SignatureSidebar>
            {touchGhost && (
                <div
                    className='editor-touch-drag-ghost'
                    style={{ left: touchGhost.x, top: touchGhost.y }}
                    aria-hidden='true'
                >
                    {ldrawIndexReady && (() => {
                        if (failedThumbs[touchGhost.block]) {
                            return <span className='editor-part-fallback-icon' aria-hidden='true'><PartIcon/></span>
                        }
                        const fallbackSrc = fallbackThumbs[touchGhost.block] || getCachedPartThumbnailSync(touchGhost.block, resolvedTheme)
                        if (!fallbackSrc && hasLDrawPartThumbnailSync(touchGhost.block) === false) {
                            return <span className='editor-part-fallback-icon' aria-hidden='true'><PartIcon/></span>
                        }
                        return (
                            <img
                                src={fallbackSrc || resolveLDrawPartUrlSync(`${touchGhost.block}.png`)}
                                alt=''
                                onError={() => requestFallbackThumbnail(touchGhost.block)}
                            />
                        )
                    })()}
                    <span>{getPlainPartLabel(touchGhost.block)}</span>
                </div>
            )}
        </>
    )
}
