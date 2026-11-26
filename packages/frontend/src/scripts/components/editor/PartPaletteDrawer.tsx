import * as React from 'react'

import { Material } from 'three'

import { ensureLDrawIndex, hasLDrawPartThumbnailSync, resolveLDrawPartUrlSync } from 'productboard-client'

import { ColorSwatchPopover } from './ContextualSelectionBar'
import { getCachedPartThumbnailSync, getOrRenderPartThumbnail } from '../../functions/partThumbnails'
import { CloseIcon, PartIcon, PlacementIcon, SearchIcon } from '../icons/EditorIcons'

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
    selectedMaterial?: Material
    onSelectColor: (material: Material, event: React.MouseEvent) => void
    onNewPartDragStart: (event: React.DragEvent, file: string) => void
    onNewPartDragEnd?: () => void
    onTouchPartDragStart?: (file: string) => void
    onTouchPartDragMove?: (clientX: number, clientY: number) => void
    onTouchPartDragEnd?: (clientX: number, clientY: number, committed: boolean) => void
    onTogglePlacement: (block: string) => void
    onClose?: () => void
    embeddedInSheet?: boolean
    extraHeaderSlot?: React.ReactNode
}

export const PartPaletteDrawer: React.FC<PartPaletteDrawerProps> = ({
    isOpen,
    readOnly = false,
    blocks = DEFAULT_PART_BLOCKS,
    selectedPartName,
    activePlacementBlock,
    availableMaterials,
    selectedMaterial,
    onSelectColor,
    onNewPartDragStart,
    onNewPartDragEnd,
    onTouchPartDragStart,
    onTouchPartDragMove,
    onTouchPartDragEnd,
    onTogglePlacement,
    onClose,
    embeddedInSheet = false,
    extraHeaderSlot
}) => {
    const [searchQuery, setSearchQuery] = React.useState('')
    const [activeGroup, setActiveGroup] = React.useState<string>('all')
    const [ldrawIndexReady, setLdrawIndexReady] = React.useState(false)
    const [touchGhost, setTouchGhost] = React.useState<{ block: string; x: number; y: number } | null>(null)
    const [fallbackThumbs, setFallbackThumbs] = React.useState<Record<string, string>>({})
    const [failedThumbs, setFailedThumbs] = React.useState<Record<string, boolean>>({})
    const isMountedRef = React.useRef(true)
    const requestedFallbacksRef = React.useRef<Set<string>>(new Set())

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

    const requestFallbackThumbnail = React.useCallback((block: string) => {
        const cached = getCachedPartThumbnailSync(block)
        if (cached) {
            setFallbackThumbs(prev => (prev[block] === cached ? prev : { ...prev, [block]: cached }))
            return
        }
        if (requestedFallbacksRef.current.has(block)) {
            return
        }
        requestedFallbacksRef.current.add(block)
        void getOrRenderPartThumbnail(block).then(dataUrl => {
            if (!isMountedRef.current) {
                return
            }
            if (dataUrl) {
                setFallbackThumbs(prev => ({ ...prev, [block]: dataUrl }))
            } else {
                setFailedThumbs(prev => ({ ...prev, [block]: true }))
            }
        })
    }, [])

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

    if (!isOpen && !embeddedInSheet) {
        return null
    }

    const normalizedQuery = searchQuery.trim().toLowerCase()
    const selectedBlockId = selectedPartName ? selectedPartName.split('.')[0] : undefined

    const filteredGroups = blocks
        .filter(group => activeGroup === 'all' || group.group === activeGroup)
        .map(group => ({
            group: group.group,
            items: normalizedQuery
                ? group.items.filter(item => item.toLowerCase().includes(normalizedQuery) || group.group.toLowerCase().includes(normalizedQuery))
                : group.items
        }))
        .filter(group => group.items.length > 0)

    return (
        <aside className={`editor-drawer editor-palette-drawer ${embeddedInSheet ? 'embedded' : ''}`} aria-label='Parts palette'>
            <div className='editor-drawer-header'>
                <div className='editor-drawer-title'>
                    <PartIcon/>
                    <span>Parts</span>
                </div>
                <div className='editor-drawer-header-actions'>
                    <ColorSwatchPopover
                        availableMaterials={availableMaterials}
                        selectedMaterial={selectedMaterial}
                        onSelectMaterial={onSelectColor}
                        title='Active color for new parts'
                        placement='bottom'
                        align='right'
                    />
                    {extraHeaderSlot}
                    {!embeddedInSheet && onClose && (
                        <button
                            type='button'
                            className='editor-drawer-close'
                            title='Close parts drawer'
                            aria-label='Close parts drawer'
                            onClick={onClose}
                        >
                            <CloseIcon/>
                        </button>
                    )}
                </div>
            </div>

            <div className='editor-palette-controls'>
                <div className='editor-search-field'>
                    <SearchIcon/>
                    <input
                        type='search'
                        placeholder='Filter part ID...'
                        value={searchQuery}
                        onChange={event => setSearchQuery(event.currentTarget.value)}
                    />
                    {searchQuery && (
                        <button
                            type='button'
                            className='editor-search-clear'
                            aria-label='Clear part search'
                            onClick={() => setSearchQuery('')}
                        >
                            <CloseIcon/>
                        </button>
                    )}
                </div>

                <div className='editor-chip-row' role='tablist' aria-label='Part categories'>
                    <button
                        type='button'
                        className={`editor-chip ${activeGroup === 'all' ? 'active' : ''}`}
                        onClick={() => setActiveGroup('all')}
                    >
                        All
                    </button>
                    {blocks.map(group => (
                        <button
                            key={group.group}
                            type='button'
                            className={`editor-chip ${activeGroup === group.group ? 'active' : ''}`}
                            onClick={() => setActiveGroup(group.group)}
                        >
                            {group.group}
                        </button>
                    ))}
                </div>

                <div className='editor-palette-hint'>
                    {readOnly
                        ? 'Sign in with edit permission to drag or place parts'
                        : activePlacementBlock
                            ? `Tap 3D grid to place ${activePlacementBlock} (tap again to exit)`
                            : 'Drag onto 3D scene or tap a part to place'}
                </div>
            </div>

            <div className='editor-parts-scroll'>
                {filteredGroups.length > 0 ? (
                    filteredGroups.map(brickList => (
                        <section className={`editor-part-group ${brickList.group}`} key={brickList.group}>
                            <h3 className='editor-part-group-title'>{brickList.group}</h3>
                            <div className='editor-part-grid'>
                                {brickList.items.map(block => {
                                    const isPlacementTarget = activePlacementBlock === block
                                    const isSelectedMatch = selectedBlockId === block
                                    return (
                                        <button
                                            key={block}
                                            type='button'
                                            draggable={!readOnly}
                                            disabled={readOnly}
                                            className={`editor-part-tile ${isPlacementTarget ? 'placement-active' : ''} ${isSelectedMatch ? 'selected' : ''}`}
                                            title={readOnly ? 'Sign in with edit permission to place parts' : `Drag or tap to place part ${block}`}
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
                                                const fallbackSrc = fallbackThumbs[block] || getCachedPartThumbnailSync(block)
                                                if (!fallbackSrc && hasLDrawPartThumbnailSync(block) === false) {
                                                    return <span className='editor-part-fallback-icon' aria-hidden='true'><PartIcon/></span>
                                                }
                                                return (
                                                    <img
                                                        src={fallbackSrc || resolveLDrawPartUrlSync(`${block}.png`)}
                                                        alt={`Part ${block}`}
                                                        loading='lazy'
                                                        draggable={false}
                                                        onError={() => requestFallbackThumbnail(block)}
                                                    />
                                                )
                                            })()}
                                            <span className='editor-part-code'>{block}</span>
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
                    <div className='editor-empty-state'>No matching parts found</div>
                )}
            </div>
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
                        const fallbackSrc = fallbackThumbs[touchGhost.block] || getCachedPartThumbnailSync(touchGhost.block)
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
                    <span>{touchGhost.block}</span>
                </div>
            )}
        </aside>
    )
}
