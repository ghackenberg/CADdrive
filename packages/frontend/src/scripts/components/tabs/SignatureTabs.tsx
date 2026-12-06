import * as React from 'react'
import { NavLink, NavLinkProps } from 'react-router-dom'

import { ToolbarOverflowContext, ToolbarOverflowTabItem } from '../toolbar/ToolbarOverflowContext'

export type SignatureTabsVariant = 'underline' | 'segmented' | 'pill' | 'bottom-bar' | 'rail'
export type SignatureTabsMode = 'tabs' | 'nav' | 'filter'
export type SignatureTabsTone = 'focus' | 'primary' | 'warning' | 'danger' | 'accent-header'
export type SignatureTabsOverflow = 'scroll' | 'stretch' | 'wrap'
export type SignatureTabsSize = 'sm' | 'md'

export type SignatureTabRouteTarget = string | {
    pathname: string
    search?: string
    hash?: string
    state?: unknown
}

export interface SignatureTabItem {
    id: string
    label: React.ReactNode
    ariaLabel?: string
    title?: string
    icon?: React.ReactNode
    badge?: number | string
    badgeClassName?: string
    tone?: SignatureTabsTone
    disabled?: boolean
    done?: boolean
    className?: string
    to?: SignatureTabRouteTarget
    href?: string
    active?: boolean
    exact?: boolean
    isNavActive?: NavLinkProps['isActive']
    panelId?: string
}

export interface SignatureTabsProps {
    items: SignatureTabItem[]
    activeId?: string
    onChange?: (id: string, item: SignatureTabItem) => void
    ariaLabel: string
    mode?: SignatureTabsMode
    variant?: SignatureTabsVariant
    orientation?: 'horizontal' | 'vertical'
    overflow?: SignatureTabsOverflow
    size?: SignatureTabsSize
    tone?: SignatureTabsTone
    activation?: 'automatic' | 'manual'
    idPrefix?: string
    className?: string
    tabClassName?: string
    activeTabClassName?: string
    containerAs?: 'nav' | 'div'
    onLinkClick?: (event: React.MouseEvent<HTMLElement>, item: SignatureTabItem) => void
}

export interface SignatureTabPanelProps {
    tabId: string
    activeId: string
    idPrefix: string
    panelId?: string
    keepMounted?: boolean
    className?: string
    tabIndex?: number
    children?: React.ReactNode
}

export interface UseRovingTabIndexOptions {
    items: ReadonlyArray<{ id: string; disabled?: boolean }>
    activeId?: string
    orientation?: 'horizontal' | 'vertical'
    activation?: 'automatic' | 'manual'
    onSelect?: (id: string) => void
}

export interface UseRovingTabIndexResult {
    tabStopId: string | undefined
    setFocusedId: React.Dispatch<React.SetStateAction<string | undefined>>
    registerTabRef: (id: string) => (element: HTMLElement | null) => void
    getTabIndex: (id: string, disabled?: boolean) => number
    handleKeyDown: (event: React.KeyboardEvent<HTMLElement>, currentId: string) => void
}

let nextStableIdCounter = 0
let nextControlRegistrationCounter = 0

function sanitizeIdSegment(segment: string): string {
    return segment.replace(/[^a-zA-Z0-9_-]/g, '-')
}

export function useStableIdPrefix(idPrefix?: string): string {
    const generatedRef = React.useRef<string>('')
    if (!idPrefix && !generatedRef.current) {
        nextStableIdCounter += 1
        generatedRef.current = `sig-tabs-${nextStableIdCounter}`
    }
    return idPrefix || generatedRef.current
}

export function getSignatureTabId(idPrefix: string, tabId: string): string {
    return `${sanitizeIdSegment(idPrefix)}-tab-${sanitizeIdSegment(tabId)}`
}

export function getSignatureTabPanelId(
    idPrefix: string,
    tabId: string,
    customPanelId?: string
): string {
    return customPanelId || `${sanitizeIdSegment(idPrefix)}-panel-${sanitizeIdSegment(tabId)}`
}

export function useRovingTabIndex({
    items,
    activeId,
    orientation = 'horizontal',
    activation = 'automatic',
    onSelect
}: UseRovingTabIndexOptions): UseRovingTabIndexResult {
    const [focusedId, setFocusedId] = React.useState<string | undefined>(activeId)
    const tabRefs = React.useRef<Map<string, HTMLElement>>(new Map())

    React.useEffect(() => {
        if (activeId && !items.some(item => item.id === activeId && item.disabled)) {
            setFocusedId(activeId)
            const activeElement = tabRefs.current.get(activeId)
            if (activeElement && typeof activeElement.scrollIntoView === 'function') {
                activeElement.scrollIntoView({ inline: 'nearest', block: 'nearest' })
            }
        }
    }, [activeId, items])

    const enabledItems = React.useMemo(
        () => items.filter(item => !item.disabled),
        [items]
    )

    const activeEnabled = activeId && enabledItems.some(item => item.id === activeId)
        ? activeId
        : undefined
    const focusedEnabled = focusedId && enabledItems.some(item => item.id === focusedId)
        ? focusedId
        : undefined

    const tabStopId = activation === 'manual'
        ? (focusedEnabled || activeEnabled || enabledItems[0]?.id)
        : (activeEnabled || focusedEnabled || enabledItems[0]?.id)

    const registerTabRef = React.useCallback(
        (id: string) => (element: HTMLElement | null) => {
            if (element) {
                tabRefs.current.set(id, element)
            } else {
                tabRefs.current.delete(id)
            }
        },
        []
    )

    const getTabIndex = React.useCallback(
        (id: string, disabled?: boolean) => {
            if (disabled) {
                return -1
            }
            return id === tabStopId ? 0 : -1
        },
        [tabStopId]
    )

    const handleKeyDown = React.useCallback(
        (event: React.KeyboardEvent<HTMLElement>, currentId: string) => {
            if (enabledItems.length === 0) {
                return
            }

            const prevKey = orientation === 'vertical' ? 'ArrowUp' : 'ArrowLeft'
            const nextKey = orientation === 'vertical' ? 'ArrowDown' : 'ArrowRight'
            const currentIdx = enabledItems.findIndex(item => item.id === currentId)

            let targetIdx = -1
            if (event.key === nextKey) {
                targetIdx = currentIdx === -1 ? 0 : (currentIdx + 1) % enabledItems.length
            } else if (event.key === prevKey) {
                targetIdx = currentIdx <= 0 ? enabledItems.length - 1 : currentIdx - 1
            } else if (event.key === 'Home') {
                targetIdx = 0
            } else if (event.key === 'End') {
                targetIdx = enabledItems.length - 1
            } else {
                return
            }

            const targetItem = enabledItems[targetIdx]
            if (!targetItem) {
                return
            }

            event.preventDefault()
            setFocusedId(targetItem.id)

            const targetElement = tabRefs.current.get(targetItem.id)
            if (targetElement) {
                targetElement.focus()
                if (typeof targetElement.scrollIntoView === 'function') {
                    targetElement.scrollIntoView({ inline: 'nearest', block: 'nearest' })
                }
            }

            if (activation === 'automatic') {
                onSelect?.(targetItem.id)
            }
        },
        [enabledItems, orientation, activation, onSelect]
    )

    return {
        tabStopId,
        setFocusedId,
        registerTabRef,
        getTabIndex,
        handleKeyDown
    }
}

export const SignatureTabList: React.FC<SignatureTabsProps> = ({
    items,
    activeId,
    onChange,
    ariaLabel,
    mode = 'tabs',
    variant = 'underline',
    orientation,
    overflow,
    size = 'md',
    tone,
    activation = 'automatic',
    idPrefix,
    className,
    tabClassName,
    activeTabClassName,
    containerAs = 'nav',
    onLinkClick
}) => {
    const resolvedIdPrefix = useStableIdPrefix(idPrefix)
    const resolvedOrientation = orientation ?? (variant === 'rail' ? 'vertical' : 'horizontal')
    const resolvedOverflow = overflow ?? (variant === 'segmented' && items.length <= 3 ? 'stretch' : 'scroll')
    const overflowCtx = React.useContext(ToolbarOverflowContext)
    const rootRef = React.useRef<HTMLElement | null>(null)
    const setRootRef = React.useCallback((element: HTMLElement | null) => {
        rootRef.current = element
    }, [])
    const controlIdRef = React.useRef<string>('')
    if (!controlIdRef.current) {
        nextControlRegistrationCounter += 1
        controlIdRef.current = `sig-tabs-ctrl-${nextControlRegistrationCounter}`
    }

    React.useEffect(() => {
        const element = rootRef.current
        if (!overflowCtx || !element) {
            return undefined
        }
        const controlId = controlIdRef.current
        overflowCtx.registerControl(controlId, {
            kind: 'tabs',
            element,
            ariaLabel,
            activeId,
            items: items.map(item => ({
                id: item.id,
                label: item.label,
                ariaLabel: item.ariaLabel,
                title: item.title,
                icon: item.icon,
                badge: item.badge,
                disabled: item.disabled,
                active: item.active
            })),
            onChange: onChange
                ? (id: string, tabItem: ToolbarOverflowTabItem) => {
                    const matched = items.find(entry => entry.id === id) || (tabItem as SignatureTabItem)
                    onChange(id, matched)
                }
                : undefined
        })
        return () => {
            overflowCtx.unregisterControl(controlId)
        }
    }, [overflowCtx, ariaLabel, items, activeId, onChange])

    const handleRovingSelect = React.useCallback(
        (selectedId: string) => {
            const matched = items.find(item => item.id === selectedId)
            if (matched && !matched.disabled) {
                onChange?.(selectedId, matched)
            }
        },
        [items, onChange]
    )

    const {
        registerTabRef,
        getTabIndex,
        handleKeyDown
    } = useRovingTabIndex({
        items,
        activeId,
        orientation: resolvedOrientation,
        activation,
        onSelect: handleRovingSelect
    })

    const containerClasses = [
        'sig-tabs',
        `sig-tabs--${variant}`,
        `sig-tabs--mode-${mode}`,
        `sig-tabs--${resolvedOrientation}`,
        `sig-tabs--overflow-${resolvedOverflow}`,
        `sig-tabs--size-${size}`,
        className || ''
    ].filter(Boolean).join(' ')

    const renderItemInner = (item: SignatureTabItem) => (
        <>
            {item.icon && (
                <span className='sig-tab-icon' aria-hidden='true'>
                    {item.icon}
                </span>
            )}
            <span className='sig-tab-label'>{item.label}</span>
            {item.badge !== undefined && item.badge !== null && item.badge !== '' && (
                <span className={['sig-tab-badge', item.badgeClassName || ''].filter(Boolean).join(' ')}>
                    {item.badge}
                </span>
            )}
        </>
    )

    const renderItems = () => items.map(item => {
        const isActive = item.active !== undefined ? item.active : item.id === activeId
        const itemTone = item.tone ?? tone
        const tabDomId = getSignatureTabId(resolvedIdPrefix, item.id)
        const panelDomId = getSignatureTabPanelId(resolvedIdPrefix, item.id, item.panelId)

        const itemClasses = [
            'sig-tab',
            itemTone ? `sig-tab--tone-${itemTone}` : '',
            isActive ? 'is-active' : '',
            isActive && activeTabClassName ? activeTabClassName : '',
            item.done ? 'is-done' : '',
            item.disabled ? 'is-disabled' : '',
            tabClassName || '',
            item.className || ''
        ].filter(Boolean).join(' ')

        const handleButtonClick = (event: React.MouseEvent<HTMLElement>) => {
            if (item.disabled) {
                event.preventDefault()
                return
            }
            onLinkClick?.(event, item)
            if (!event.defaultPrevented) {
                onChange?.(item.id, item)
            }
        }

        if (mode === 'nav') {
            if (item.to && !item.disabled) {
                const resolvedActiveClass = ['is-active', activeTabClassName || ''].filter(Boolean).join(' ')
                const navIsActive = item.isNavActive
                    || (item.active !== undefined ? (() => Boolean(item.active)) : undefined)
                return (
                    <NavLink
                        key={item.id}
                        id={tabDomId}
                        to={item.to}
                        exact={item.exact}
                        isActive={navIsActive}
                        className={itemClasses}
                        activeClassName={resolvedActiveClass}
                        title={item.title}
                        aria-label={item.ariaLabel}
                        onClick={event => onLinkClick?.(event, item)}
                    >
                        {renderItemInner(item)}
                    </NavLink>
                )
            }

            if (item.href !== undefined && !item.disabled) {
                return (
                    <a
                        key={item.id}
                        id={tabDomId}
                        href={item.href}
                        className={itemClasses}
                        title={item.title}
                        aria-label={item.ariaLabel}
                        aria-current={isActive ? 'page' : undefined}
                        onClick={handleButtonClick}
                    >
                        {renderItemInner(item)}
                    </a>
                )
            }

            return (
                <button
                    key={item.id}
                    id={tabDomId}
                    type='button'
                    disabled={item.disabled}
                    className={itemClasses}
                    title={item.title}
                    aria-label={item.ariaLabel}
                    aria-pressed={isActive}
                    aria-current={isActive ? 'page' : undefined}
                    onClick={handleButtonClick}
                >
                    {renderItemInner(item)}
                </button>
            )
        }

        if (mode === 'filter') {
            return (
                <button
                    key={item.id}
                    ref={registerTabRef(item.id)}
                    id={tabDomId}
                    type='button'
                    disabled={item.disabled}
                    className={itemClasses}
                    title={item.title}
                    aria-label={item.ariaLabel}
                    aria-pressed={isActive}
                    tabIndex={getTabIndex(item.id, item.disabled)}
                    onKeyDown={event => handleKeyDown(event, item.id)}
                    onClick={handleButtonClick}
                >
                    {renderItemInner(item)}
                </button>
            )
        }

        return (
            <button
                key={item.id}
                ref={registerTabRef(item.id)}
                id={tabDomId}
                type='button'
                role='tab'
                disabled={item.disabled}
                className={itemClasses}
                title={item.title}
                aria-label={item.ariaLabel}
                aria-selected={isActive}
                aria-controls={panelDomId}
                tabIndex={getTabIndex(item.id, item.disabled)}
                onKeyDown={event => handleKeyDown(event, item.id)}
                onClick={handleButtonClick}
            >
                {renderItemInner(item)}
            </button>
        )
    })

    if (mode === 'nav') {
        if (containerAs === 'div') {
            return (
                <div ref={setRootRef} className={containerClasses} aria-label={ariaLabel}>
                    {renderItems()}
                </div>
            )
        }
        return (
            <nav ref={setRootRef} className={containerClasses} aria-label={ariaLabel}>
                {renderItems()}
            </nav>
        )
    }

    if (mode === 'filter') {
        return (
            <div ref={setRootRef} className={containerClasses} role='group' aria-label={ariaLabel}>
                {renderItems()}
            </div>
        )
    }

    return (
        <div
            ref={setRootRef}
            className={containerClasses}
            role='tablist'
            aria-label={ariaLabel}
            aria-orientation={resolvedOrientation}
        >
            {renderItems()}
        </div>
    )
}

SignatureTabList.displayName = 'SignatureTabList'

export const SignatureTabs: React.FC<SignatureTabsProps> = props => (
    <SignatureTabList {...props}/>
)

SignatureTabs.displayName = 'SignatureTabs'

export const SignatureTabPanel: React.FC<SignatureTabPanelProps> = ({
    tabId,
    activeId,
    idPrefix,
    panelId,
    keepMounted = false,
    className,
    tabIndex = 0,
    children
}) => {
    const isActive = tabId === activeId
    if (!isActive && !keepMounted) {
        return null
    }

    return (
        <div
            role='tabpanel'
            id={getSignatureTabPanelId(idPrefix, tabId, panelId)}
            aria-labelledby={getSignatureTabId(idPrefix, tabId)}
            hidden={!isActive}
            tabIndex={tabIndex}
            className={['sig-tab-panel', isActive ? 'is-active' : 'is-hidden', className || ''].filter(Boolean).join(' ')}
        >
            {children}
        </div>
    )
}
