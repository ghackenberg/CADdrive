import * as React from 'react'

import {
    ChevronDownIcon,
    ChevronLeftIcon,
    ChevronRightIcon,
    ChevronUpIcon,
    CloseIcon,
    SearchIcon
} from '../icons/EditorIcons'
import {
    SignatureTabItem,
    SignatureTabs,
    SignatureTabsOverflow,
    SignatureTabsSize,
    SignatureTabsVariant
} from '../tabs/SignatureTabs'

export type SignatureSidebarSide = 'left' | 'right'
export type SignatureSidebarMode = 'docked' | 'floating' | 'sheet'
export type SignatureSidebarSize = 'compact' | 'standard' | 'wide'
export type SignatureSidebarTone = 'neutral' | 'focus' | 'primary' | 'warning' | 'danger'

export type SignatureSidebarTab = Omit<SignatureTabItem, 'icon'> & {
    icon: NonNullable<React.ReactNode>
}

export interface SignatureSidebarProps {
    side: SignatureSidebarSide
    mode?: SignatureSidebarMode
    size?: SignatureSidebarSize
    tone?: SignatureSidebarTone
    open?: boolean
    keepMounted?: boolean
    passthrough?: boolean
    ariaLabel: string
    className?: string
    title?: React.ReactNode
    titleTag?: 'h2' | 'h3'
    titleIcon?: React.ReactNode
    subtitle?: React.ReactNode
    statusBadge?: React.ReactNode
    headerActions?: React.ReactNode
    onClose?: () => void
    closeLabel?: string
    closeTitle?: string
    onMinimizeToggle?: () => void
    minimized?: boolean
    minimizeLabel?: string
    expanded?: boolean
    onExpandToggle?: () => void
    expandLabel?: string
    collapseLabel?: string
    expandButtonClassName?: string
    tabs?: SignatureSidebarTab[]
    activeTab?: string
    onTabChange?: (tabId: string) => void
    tabsAriaLabel?: string
    tabsIdPrefix?: string
    tabsVariant?: SignatureTabsVariant
    tabsSize?: SignatureTabsSize
    tabsOverflow?: SignatureTabsOverflow
    tabsClassName?: string
    tabClassName?: string
    activeTabClassName?: string
    subHeader?: React.ReactNode
    bodyScrollable?: boolean
    bodyClassName?: string
    footer?: React.ReactNode
    footerHint?: React.ReactNode
    children?: React.ReactNode
}

export const SignatureSidebar: React.FC<SignatureSidebarProps> = ({
    side,
    mode = 'docked',
    size = 'standard',
    tone = 'neutral',
    open = true,
    keepMounted = false,
    passthrough = false,
    ariaLabel,
    className,
    title,
    titleTag = 'h3',
    titleIcon,
    subtitle,
    statusBadge,
    headerActions,
    onClose,
    closeLabel = 'Close panel',
    closeTitle,
    onMinimizeToggle,
    minimized = false,
    minimizeLabel,
    expanded = false,
    onExpandToggle,
    expandLabel = 'Expand sidebar',
    collapseLabel = 'Collapse sidebar',
    expandButtonClassName,
    tabs,
    activeTab,
    onTabChange,
    tabsAriaLabel = 'Panel tabs',
    tabsIdPrefix,
    tabsVariant = 'segmented',
    tabsSize = 'sm',
    tabsOverflow = 'scroll',
    tabsClassName,
    tabClassName,
    activeTabClassName,
    subHeader,
    bodyScrollable = true,
    bodyClassName,
    footer,
    footerHint,
    children
}) => {
    if (!open && !keepMounted) {
        return null
    }

    const HeadingTag = titleTag
    const hasTitleBlock = Boolean(title || titleIcon || subtitle || statusBadge)
    const hasTabs = Boolean(tabs && tabs.length > 0)
    const hasActions = Boolean(headerActions || onExpandToggle || onMinimizeToggle || onClose)
    const tabsInHeader = hasTabs && !hasTitleBlock
    const hasHeader = hasTitleBlock || hasActions || tabsInHeader
    const resolvedMinimizeLabel = minimizeLabel || (minimized ? 'Expand panel' : 'Minimize panel')
    const resolvedExpandLabel = expanded ? collapseLabel : expandLabel
    const resolvedCloseTitle = closeTitle || closeLabel

    const rootClasses = [
        'sig-sidebar',
        `sig-sidebar--side-${side}`,
        `sig-sidebar--mode-${mode}`,
        `sig-sidebar--size-${size}`,
        `sig-sidebar--tone-${tone}`,
        passthrough ? 'is-passthrough' : '',
        minimized ? 'is-minimized' : '',
        expanded ? 'is-expanded' : '',
        !open ? 'is-closed' : '',
        className || ''
    ].filter(Boolean).join(' ')

    const renderTabs = () => {
        if (!tabs || tabs.length === 0) {
            return null
        }
        return (
            <SignatureTabs
                mode='tabs'
                variant={tabsVariant}
                size={tabsSize}
                overflow={tabsOverflow}
                ariaLabel={tabsAriaLabel}
                idPrefix={tabsIdPrefix}
                items={tabs}
                activeId={activeTab}
                onChange={tabId => onTabChange?.(tabId)}
                className={tabsClassName}
                tabClassName={tabClassName}
                activeTabClassName={activeTabClassName}
            />
        )
    }

    return (
        <aside
            className={rootClasses}
            aria-label={ariaLabel}
            aria-hidden={!open ? true : undefined}
        >
            {hasHeader && (
                <div className={['sig-sidebar-header', tabsInHeader ? 'sig-sidebar-header--tabs-only' : ''].filter(Boolean).join(' ')}>
                    {hasTitleBlock && (
                        <div className='sig-sidebar-title-group'>
                            {titleIcon && (
                                <span className='sig-sidebar-title-icon' aria-hidden='true'>
                                    {titleIcon}
                                </span>
                            )}
                            {(title || subtitle) && (
                                <div className='sig-sidebar-heading'>
                                    {title && <HeadingTag>{title}</HeadingTag>}
                                    {subtitle && <span className='sig-sidebar-subtitle'>{subtitle}</span>}
                                </div>
                            )}
                            {statusBadge && <span className='sig-sidebar-status'>{statusBadge}</span>}
                        </div>
                    )}

                    {tabsInHeader && (
                        <div className='sig-sidebar-header-tabs'>
                            {renderTabs()}
                        </div>
                    )}

                    {hasActions && (
                        <div className='sig-sidebar-header-actions'>
                            {headerActions}
                            {onExpandToggle && (
                                <button
                                    type='button'
                                    className={[
                                        'sig-sidebar-icon-btn',
                                        'sig-sidebar-expand-btn',
                                        expanded ? 'is-active' : '',
                                        expandButtonClassName || ''
                                    ].filter(Boolean).join(' ')}
                                    title={resolvedExpandLabel}
                                    aria-label={resolvedExpandLabel}
                                    aria-expanded={Boolean(expanded)}
                                    onClick={onExpandToggle}
                                >
                                    {side === 'left'
                                        ? (expanded ? <ChevronLeftIcon/> : <ChevronRightIcon/>)
                                        : (expanded ? <ChevronRightIcon/> : <ChevronLeftIcon/>)}
                                </button>
                            )}
                            {onMinimizeToggle && (
                                <button
                                    type='button'
                                    className='sig-sidebar-icon-btn sig-sidebar-minimize-btn'
                                    title={resolvedMinimizeLabel}
                                    aria-label={resolvedMinimizeLabel}
                                    aria-expanded={!minimized}
                                    onClick={onMinimizeToggle}
                                >
                                    {minimized ? <ChevronUpIcon/> : <ChevronDownIcon/>}
                                </button>
                            )}
                            {onClose && (
                                <button
                                    type='button'
                                    className='sig-sidebar-icon-btn sig-sidebar-close-btn'
                                    title={resolvedCloseTitle}
                                    aria-label={closeLabel}
                                    onClick={onClose}
                                >
                                    <CloseIcon/>
                                </button>
                            )}
                        </div>
                    )}
                </div>
            )}

            {!minimized && hasTabs && hasTitleBlock && (
                <div className='sig-sidebar-tabs-bar'>
                    {renderTabs()}
                </div>
            )}

            {!minimized && subHeader && (
                <div className='sig-sidebar-subheader'>
                    {subHeader}
                </div>
            )}

            {!minimized && (
                <div
                    className={[
                        'sig-sidebar-body',
                        bodyScrollable ? 'is-scrollable' : 'is-fixed',
                        bodyClassName || ''
                    ].filter(Boolean).join(' ')}
                >
                    {children}
                </div>
            )}

            {!minimized && (footer || footerHint) && (
                <div className='sig-sidebar-footer'>
                    {footerHint && <div className='sig-sidebar-footer-hint'>{footerHint}</div>}
                    {footer}
                </div>
            )}
        </aside>
    )
}

export interface SignatureSidebarSearchProps {
    value: string
    onChange: (value: string) => void
    placeholder?: string
    ariaLabel?: string
    clearLabel?: string
    className?: string
    autoFocus?: boolean
}

export const SignatureSidebarSearch: React.FC<SignatureSidebarSearchProps> = ({
    value,
    onChange,
    placeholder = 'Search...',
    ariaLabel,
    clearLabel = 'Clear search',
    className,
    autoFocus = false
}) => (
    <div className={['sig-sidebar-search', className || ''].filter(Boolean).join(' ')}>
        <span className='sig-sidebar-search-icon' aria-hidden='true'>
            <SearchIcon/>
        </span>
        <input
            type='search'
            className='sig-sidebar-search-input'
            value={value}
            placeholder={placeholder}
            aria-label={ariaLabel || placeholder}
            autoFocus={autoFocus}
            onChange={event => onChange(event.currentTarget.value)}
        />
        {value && (
            <button
                type='button'
                className='sig-sidebar-search-clear'
                title={clearLabel}
                aria-label={clearLabel}
                onClick={() => onChange('')}
            >
                <CloseIcon/>
            </button>
        )}
    </div>
)

export interface SignatureSidebarSectionProps {
    title?: React.ReactNode
    subtitle?: React.ReactNode
    badge?: React.ReactNode
    actions?: React.ReactNode
    collapsible?: boolean
    defaultOpen?: boolean
    open?: boolean
    onToggle?: (open: boolean) => void
    tone?: SignatureSidebarTone
    className?: string
    children?: React.ReactNode
}

export const SignatureSidebarSection: React.FC<SignatureSidebarSectionProps> = ({
    title,
    subtitle,
    badge,
    actions,
    collapsible = false,
    defaultOpen = true,
    open,
    onToggle,
    tone = 'neutral',
    className,
    children
}) => {
    const [internalOpen, setInternalOpen] = React.useState(defaultOpen)
    const isControlled = open !== undefined
    const isOpen = isControlled ? open : internalOpen

    const handleToggle = () => {
        const next = !isOpen
        if (!isControlled) {
            setInternalOpen(next)
        }
        onToggle?.(next)
    }

    const hasHeader = Boolean(title || subtitle || badge || actions || collapsible)

    return (
        <section
            className={[
                'sig-sidebar-section',
                `sig-sidebar-section--tone-${tone}`,
                collapsible && !isOpen ? 'is-collapsed' : '',
                className || ''
            ].filter(Boolean).join(' ')}
        >
            {hasHeader && (
                <div className='sig-sidebar-section-header'>
                    {collapsible ? (
                        <button
                            type='button'
                            className='sig-sidebar-section-toggle'
                            aria-expanded={isOpen}
                            onClick={handleToggle}
                        >
                            <span className='sig-sidebar-section-chevron' aria-hidden='true'>
                                {isOpen ? <ChevronDownIcon/> : <ChevronRightIcon/>}
                            </span>
                            <span className='sig-sidebar-section-title-wrap'>
                                {title && <span className='sig-sidebar-section-title'>{title}</span>}
                                {subtitle && <span className='sig-sidebar-section-subtitle'>{subtitle}</span>}
                            </span>
                            {badge !== undefined && badge !== null && badge !== '' && (
                                <span className='sig-sidebar-section-badge'>{badge}</span>
                            )}
                        </button>
                    ) : (
                        <div className='sig-sidebar-section-heading'>
                            <div className='sig-sidebar-section-title-wrap'>
                                {title && <span className='sig-sidebar-section-title'>{title}</span>}
                                {subtitle && <span className='sig-sidebar-section-subtitle'>{subtitle}</span>}
                            </div>
                            {badge !== undefined && badge !== null && badge !== '' && (
                                <span className='sig-sidebar-section-badge'>{badge}</span>
                            )}
                        </div>
                    )}
                    {actions && <div className='sig-sidebar-section-actions'>{actions}</div>}
                </div>
            )}
            {isOpen && <div className='sig-sidebar-section-body'>{children}</div>}
        </section>
    )
}

export interface SignatureSidebarEmptyProps {
    icon?: React.ReactNode
    title: React.ReactNode
    description?: React.ReactNode
    action?: React.ReactNode
    className?: string
}

export const SignatureSidebarEmpty: React.FC<SignatureSidebarEmptyProps> = ({
    icon,
    title,
    description,
    action,
    className
}) => (
    <div className={['sig-sidebar-empty', className || ''].filter(Boolean).join(' ')}>
        {icon && (
            <div className='sig-sidebar-empty-icon' aria-hidden='true'>
                {icon}
            </div>
        )}
        <div className='sig-sidebar-empty-title'>{title}</div>
        {description && <div className='sig-sidebar-empty-desc'>{description}</div>}
        {action && <div className='sig-sidebar-empty-action'>{action}</div>}
    </div>
)
