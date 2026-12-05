import * as React from 'react'
import { NavLink } from 'react-router-dom'

import { ChevronDownIcon } from '../icons/EditorIcons'

export type ToolbarRouteTarget = string | {
    pathname: string
    search?: string
    hash?: string
    state?: unknown
}

export interface ToolbarProps {
    label: string
    className?: string
    compact?: boolean
    embedded?: boolean
    children?: React.ReactNode
}

export const Toolbar: React.FC<ToolbarProps> = ({
    label,
    className,
    compact = false,
    embedded = false,
    children
}) => (
    <div
        className={[
            'app-toolbar',
            compact ? 'is-compact' : '',
            embedded ? 'is-embedded' : '',
            className || ''
        ].filter(Boolean).join(' ')}
        role={embedded ? undefined : 'toolbar'}
        aria-label={embedded ? undefined : label}
    >
        {children}
    </div>
)

export interface ToolbarGroupProps {
    label?: string
    className?: string
    children?: React.ReactNode
}

export const ToolbarGroup: React.FC<ToolbarGroupProps> = ({
    label,
    className,
    children
}) => (
    <div
        className={['app-toolbar-group', className || ''].filter(Boolean).join(' ')}
        role='group'
        aria-label={label}
    >
        {children}
    </div>
)

export const ToolbarSeparator: React.FC<{ className?: string }> = ({ className }) => (
    <div
        className={['app-toolbar-separator', className || ''].filter(Boolean).join(' ')}
        role='separator'
        aria-orientation='vertical'
    />
)

export const ToolbarSpacer: React.FC<{ className?: string }> = ({ className }) => (
    <div
        className={['app-toolbar-spacer', className || ''].filter(Boolean).join(' ')}
        aria-hidden='true'
    />
)

export interface ToolbarButtonProps {
    label?: React.ReactNode
    children?: React.ReactNode
    icon?: React.ReactNode
    variant?: 'default' | 'primary' | 'success' | 'subtle' | 'info' | 'danger'
    active?: boolean
    activeTone?: 'default' | 'compare' | 'accent'
    pressed?: boolean
    expanded?: boolean
    ariaHaspopup?: React.AriaAttributes['aria-haspopup']
    disabled?: boolean
    to?: ToolbarRouteTarget
    href?: string
    download?: string
    target?: string
    rel?: string
    title?: string
    ariaLabel?: string
    className?: string
    onClick?: React.MouseEventHandler<HTMLElement>
}

export const ToolbarButton: React.FC<ToolbarButtonProps> = ({
    label,
    children,
    icon,
    variant = 'default',
    active = false,
    activeTone = 'default',
    pressed,
    expanded,
    ariaHaspopup,
    disabled = false,
    to,
    href,
    download,
    target,
    rel,
    title,
    ariaLabel,
    className,
    onClick
}) => {
    const activeClass = active
        ? (activeTone === 'compare'
            ? 'selected-compare'
            : activeTone === 'accent'
                ? 'selected'
                : 'is-active')
        : ''
    const classes = [
        'app-toolbar-btn',
        variant !== 'default' ? variant : '',
        activeClass,
        className || ''
    ].filter(Boolean).join(' ')

    const content = (
        <>
            {icon}
            {label !== undefined && label !== null && (
                <span className='app-toolbar-btn-label'>{label}</span>
            )}
            {children}
        </>
    )

    if (to && !disabled) {
        return (
            <NavLink
                to={to}
                className={classes}
                title={title}
                aria-label={ariaLabel}
                onClick={onClick as React.MouseEventHandler<HTMLAnchorElement>}
            >
                {content}
            </NavLink>
        )
    }

    if (href && !disabled) {
        return (
            <a
                href={href}
                download={download}
                target={target}
                rel={rel}
                className={classes}
                title={title}
                aria-label={ariaLabel}
                onClick={onClick as React.MouseEventHandler<HTMLAnchorElement>}
            >
                {content}
            </a>
        )
    }

    return (
        <button
            type='button'
            disabled={disabled}
            className={classes}
            title={title}
            aria-label={ariaLabel}
            aria-pressed={pressed}
            aria-expanded={expanded}
            aria-haspopup={ariaHaspopup}
            onClick={onClick as React.MouseEventHandler<HTMLButtonElement>}
        >
            {content}
        </button>
    )
}

export const ToolbarLink = ToolbarButton

export interface ToolbarSelectProps {
    value: string
    ariaLabel: string
    title?: string
    disabled?: boolean
    className?: string
    onChange: React.ChangeEventHandler<HTMLSelectElement>
    children?: React.ReactNode
}

export const ToolbarSelect: React.FC<ToolbarSelectProps> = ({
    value,
    ariaLabel,
    title,
    disabled = false,
    className,
    onChange,
    children
}) => (
    <select
        className={['app-toolbar-select', className || ''].filter(Boolean).join(' ')}
        value={value}
        aria-label={ariaLabel}
        title={title}
        disabled={disabled}
        onChange={onChange}
    >
        {children}
    </select>
)

export interface ToolbarDropdownActionItem {
    kind?: 'action'
    key: string
    label: React.ReactNode
    icon?: React.ReactNode
    to?: ToolbarRouteTarget
    href?: string
    download?: string
    target?: string
    rel?: string
    disabled?: boolean
    active?: boolean
    tone?: 'default' | 'danger'
    title?: string
    onSelect?: () => void
}

export interface ToolbarDropdownSeparatorItem {
    kind: 'separator'
    key: string
}

export type ToolbarDropdownItem = ToolbarDropdownActionItem | ToolbarDropdownSeparatorItem

export interface ToolbarDropdownProps {
    label: React.ReactNode
    icon?: React.ReactNode
    ariaLabel?: string
    title?: string
    menuLabel?: string
    variant?: 'default' | 'primary' | 'subtle'
    align?: 'left' | 'right'
    disabled?: boolean
    defaultOpen?: boolean
    className?: string
    items: ToolbarDropdownItem[]
}

export const ToolbarDropdown: React.FC<ToolbarDropdownProps> = ({
    label,
    icon,
    ariaLabel,
    title,
    menuLabel,
    variant = 'default',
    align = 'left',
    disabled = false,
    defaultOpen = false,
    className,
    items
}) => {
    const [open, setOpen] = React.useState(defaultOpen)
    const containerRef = React.useRef<HTMLDivElement>(null)
    const triggerRef = React.useRef<HTMLButtonElement>(null)

    const hasActionableItems = items.some(item => item.kind !== 'separator')
    const isTriggerDisabled = disabled || !hasActionableItems

    React.useEffect(() => {
        if (isTriggerDisabled && open) {
            setOpen(false)
        }
    }, [isTriggerDisabled, open])

    React.useEffect(() => {
        if (!open || typeof document === 'undefined') {
            return undefined
        }

        const handlePointerDown = (event: PointerEvent) => {
            if (containerRef.current && event.target instanceof Node && !containerRef.current.contains(event.target)) {
                setOpen(false)
            }
        }

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault()
                setOpen(false)
                triggerRef.current?.focus()
            }
        }

        document.addEventListener('pointerdown', handlePointerDown)
        document.addEventListener('keydown', handleKeyDown)
        return () => {
            document.removeEventListener('pointerdown', handlePointerDown)
            document.removeEventListener('keydown', handleKeyDown)
        }
    }, [open])

    const resolvedMenuLabel = menuLabel || ariaLabel || (typeof label === 'string' ? `${label} menu` : 'Actions menu')

    return (
        <div
            ref={containerRef}
            className={['app-toolbar-dropdown', className || ''].filter(Boolean).join(' ')}
        >
            <button
                ref={triggerRef}
                type='button'
                disabled={isTriggerDisabled}
                className={[
                    'app-toolbar-btn',
                    'app-toolbar-dropdown-trigger',
                    variant !== 'default' ? variant : '',
                    open ? 'is-open' : ''
                ].filter(Boolean).join(' ')}
                aria-haspopup='menu'
                aria-expanded={open}
                aria-label={ariaLabel}
                title={title}
                onClick={() => setOpen(prev => !prev)}
            >
                {icon}
                <span className='app-toolbar-btn-label'>{label}</span>
                <ChevronDownIcon size={14} className='app-toolbar-caret'/>
            </button>

            {open && (
                <div
                    className={['app-toolbar-menu', align === 'right' ? 'align-right' : 'align-left'].join(' ')}
                    role='menu'
                    aria-label={resolvedMenuLabel}
                >
                    {items.map(item => {
                        if (item.kind === 'separator') {
                            return <div key={item.key} className='app-toolbar-menu-separator' role='separator'/>
                        }
                        const itemClasses = [
                            'app-toolbar-menu-item',
                            item.active ? 'is-active' : '',
                            item.tone === 'danger' ? 'is-danger' : ''
                        ].filter(Boolean).join(' ')

                        const itemContent = (
                            <>
                                {item.icon}
                                <span className='app-toolbar-menu-item-label'>{item.label}</span>
                            </>
                        )

                        if (item.to && !item.disabled) {
                            return (
                                <NavLink
                                    key={item.key}
                                    to={item.to}
                                    role='menuitem'
                                    title={item.title}
                                    className={itemClasses}
                                    onClick={() => {
                                        item.onSelect?.()
                                        setOpen(false)
                                    }}
                                >
                                    {itemContent}
                                </NavLink>
                            )
                        }

                        if (item.href && !item.disabled) {
                            return (
                                <a
                                    key={item.key}
                                    href={item.href}
                                    download={item.download}
                                    target={item.target}
                                    rel={item.rel}
                                    role='menuitem'
                                    title={item.title}
                                    className={itemClasses}
                                    onClick={event => {
                                        if (item.onSelect) {
                                            event.preventDefault()
                                            item.onSelect()
                                        }
                                        setOpen(false)
                                    }}
                                >
                                    {itemContent}
                                </a>
                            )
                        }

                        return (
                            <button
                                key={item.key}
                                type='button'
                                role='menuitem'
                                disabled={item.disabled}
                                title={item.title}
                                className={itemClasses}
                                onClick={() => {
                                    if (!item.disabled) {
                                        item.onSelect?.()
                                        setOpen(false)
                                    }
                                }}
                            >
                                {itemContent}
                            </button>
                        )
                    })}
                </div>
            )}
        </div>
    )
}
