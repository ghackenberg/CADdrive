import * as React from 'react'

import { SignatureSidebarSize } from './SignatureSidebar'
import { isFullscreenRoute } from '../../functions/routes'
import { CloseIcon } from '../icons/EditorIcons'

export const COMPACT_MEDIA_QUERY = '(max-width: 1023px), (max-height: 500px) and (orientation: landscape)'

export function isFullscreenWorkbenchPath(pathname: string | undefined | null): boolean {
    return isFullscreenRoute(pathname)
}

export function isCompactViewport(): boolean {
    if (typeof window === 'undefined' || !window.matchMedia) {
        return false
    }
    return window.matchMedia(COMPACT_MEDIA_QUERY).matches
}

export function useCompactLayout(): boolean {
    const [isCompact, setIsCompact] = React.useState<boolean>(() => isCompactViewport())

    React.useEffect(() => {
        if (typeof window === 'undefined' || !window.matchMedia) {
            return undefined
        }
        const mql = window.matchMedia(COMPACT_MEDIA_QUERY)
        const handleChange = () => setIsCompact(mql.matches)
        handleChange()
        if (mql.addEventListener) {
            mql.addEventListener('change', handleChange)
            return () => mql.removeEventListener('change', handleChange)
        }
        mql.addListener(handleChange)
        return () => mql.removeListener(handleChange)
    }, [])

    return isCompact
}

export interface BorderLayoutProps {
    className?: string
    topClassName?: string
    bottomClassName?: string
    topAriaLabel?: string
    bottomAriaLabel?: string
    leftAriaLabel?: string
    rightAriaLabel?: string
    centerAriaLabel?: string
    closeTitle?: string
    closeAriaLabel?: string
    onClose?: () => void
    topBar?: React.ReactNode
    bottomBar?: React.ReactNode
    leftSidebar?: React.ReactNode
    rightSidebar?: React.ReactNode
    leftOpen?: boolean
    rightOpen?: boolean
    leftExpanded?: boolean
    rightExpanded?: boolean
    leftSize?: SignatureSidebarSize
    rightSize?: SignatureSidebarSize
    isCompact?: boolean
    rightPassthrough?: boolean
    onBackdropClick?: () => void
    onKeyDown?: React.KeyboardEventHandler<HTMLElement>
    overlay?: React.ReactNode
    children: React.ReactNode
}

export const BorderLayout: React.FC<BorderLayoutProps> = ({
    className,
    topClassName,
    bottomClassName,
    topAriaLabel = 'Workspace top toolbar',
    bottomAriaLabel = 'Workspace bottom toolbar',
    leftAriaLabel = 'Left sidebar',
    rightAriaLabel = 'Right sidebar',
    centerAriaLabel = '3D viewport',
    closeTitle = 'Close',
    closeAriaLabel = 'Close',
    onClose,
    topBar,
    bottomBar,
    leftSidebar,
    rightSidebar,
    leftOpen = true,
    rightOpen = true,
    leftExpanded = false,
    rightExpanded = false,
    leftSize = 'standard',
    rightSize = 'standard',
    isCompact = false,
    rightPassthrough = false,
    onBackdropClick,
    onKeyDown,
    overlay,
    children
}) => {
    const hasTop = topBar !== undefined && topBar !== null && topBar !== false
    const hasLeft = leftSidebar !== undefined && leftSidebar !== null && leftSidebar !== false
    const hasRight = rightSidebar !== undefined && rightSidebar !== null && rightSidebar !== false
    const showBackdrop = isCompact && ((hasLeft && leftOpen) || (hasRight && rightOpen))
    const leftSizeClass = leftSize !== 'standard' ? ` size-${leftSize}` : ''
    const rightSizeClass = rightSize !== 'standard' ? ` size-${rightSize}` : ''

    const handleRootKeyDown: React.KeyboardEventHandler<HTMLElement> = event => {
        onKeyDown?.(event)
        if (!event.defaultPrevented && event.key === 'Escape' && showBackdrop && onBackdropClick) {
            event.preventDefault()
            onBackdropClick()
        }
    }

    return (
        <main
            className={`view border-layout ${isCompact ? 'compact' : 'desktop'} ${className ?? ''}`.trim()}
            onKeyDown={handleRootKeyDown}
        >
            {hasTop && (
                <header
                    className={`border-layout-top ${topClassName ?? ''}`.trim()}
                    role='toolbar'
                    aria-label={topAriaLabel}
                >
                    <div className='border-layout-top-content'>{topBar}</div>
                    {onClose && (
                        <button
                            type='button'
                            className='border-layout-close-btn'
                            title={closeTitle}
                            aria-label={closeAriaLabel}
                            onClick={onClose}
                        >
                            <CloseIcon/>
                        </button>
                    )}
                </header>
            )}

            <div className='border-layout-middle'>
                {hasLeft && (
                    <aside
                        className={`border-layout-sidebar border-layout-left ${leftOpen ? 'open' : 'collapsed'}${leftSizeClass}${leftExpanded ? ' is-expanded' : ''}`}
                        aria-label={leftAriaLabel}
                        aria-hidden={!leftOpen}
                    >
                        <div className='border-layout-sidebar-inner'>{leftSidebar}</div>
                    </aside>
                )}

                <section className='border-layout-center' aria-label={centerAriaLabel}>
                    {children}
                </section>

                {hasRight && (
                    <aside
                        className={`border-layout-sidebar border-layout-right ${rightOpen ? 'open' : 'collapsed'}${rightSizeClass}${rightExpanded ? ' is-expanded' : ''} ${rightPassthrough ? 'passthrough' : ''}`.trim()}
                        aria-label={rightAriaLabel}
                        aria-hidden={!rightOpen}
                    >
                        <div className='border-layout-sidebar-inner'>{rightSidebar}</div>
                    </aside>
                )}

                {showBackdrop && (
                    <div
                        className={`border-layout-backdrop ${rightOpen && rightPassthrough ? 'passthrough' : ''}`.trim()}
                        aria-hidden='true'
                        onClick={onBackdropClick}
                    />
                )}
            </div>

            {bottomBar && (
                <footer
                    className={`border-layout-bottom ${bottomClassName ?? ''}`.trim()}
                    role='toolbar'
                    aria-label={bottomAriaLabel}
                >
                    {bottomBar}
                </footer>
            )}

            {overlay}
        </main>
    )
}
