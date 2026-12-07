import * as React from 'react'

import { useDisplayLocation } from '../../contexts/DisplayLocation'
import {
    formatThemeLabel,
    getInitialResolvedTheme,
    getResolvedThemeLabel,
    ResolvedTheme,
    THEME_OPTION_LABELS,
    THEME_PREFERENCE_ORDER,
    ThemePreference,
    useOptionalTheme
} from '../../contexts/Theme'
import { MOBILE_MEDIA_QUERY, useMediaQuery } from '../../hooks/useMediaQuery'
import { CheckIcon, MoonIcon, SunIcon, SystemThemeIcon } from '../icons/EditorIcons'
import { Modal } from '../modal/Modal'

export interface ThemeModeItem {
    value: ThemePreference
    label: string
}

export const THEME_MODE_ITEMS: readonly ThemeModeItem[] = THEME_PREFERENCE_ORDER.map(value => ({
    value,
    label: THEME_OPTION_LABELS[value]
}))

export interface ThemePreferenceIconProps {
    preference: ThemePreference
    size?: number
    className?: string
}

export const ThemePreferenceIcon: React.FC<ThemePreferenceIconProps> = ({
    preference,
    size = 16,
    className
}) => {
    if (preference === 'dark') {
        return <MoonIcon size={size} className={className}/>
    }
    if (preference === 'light') {
        return <SunIcon size={size} className={className}/>
    }
    return <SystemThemeIcon size={size} className={className}/>
}

export interface ThemeMenuItemsProps {
    themePreference: ThemePreference
    resolvedTheme: ResolvedTheme
    onSelect: (next: ThemePreference) => void
}

export const ThemeMenuItems: React.FC<ThemeMenuItemsProps> = ({
    themePreference,
    resolvedTheme,
    onSelect
}) => (
    <>
        {THEME_MODE_ITEMS.map(item => {
            const selected = themePreference === item.value
            const meta = item.value === 'system' ? `(${getResolvedThemeLabel(resolvedTheme)})` : undefined
            return (
                <button
                    key={item.value}
                    type='button'
                    role='menuitemradio'
                    aria-checked={selected}
                    className={`app-profile-menu-item${selected ? ' is-selected' : ''}`}
                    onClick={() => onSelect(item.value)}
                >
                    <ThemePreferenceIcon preference={item.value} size={16} className='app-profile-menu-icon'/>
                    <span>{item.label}</span>
                    {meta && <span className='app-profile-menu-meta'>{meta}</span>}
                    {selected && <CheckIcon size={14} className='app-profile-menu-check'/>}
                </button>
            )
        })}
    </>
)

export const ThemeMenu: React.FC = () => {
    const { pathname } = useDisplayLocation()
    const themeContext = useOptionalTheme()
    const themePreference: ThemePreference = themeContext?.theme ?? 'system'
    const resolvedTheme = themeContext?.resolvedTheme ?? getInitialResolvedTheme()
    const isMobile = useMediaQuery(MOBILE_MEDIA_QUERY)
    const [open, setOpen] = React.useState(false)

    const containerRef = React.useRef<HTMLDivElement>(null)
    const triggerRef = React.useRef<HTMLButtonElement>(null)

    React.useEffect(() => {
        setOpen(false)
    }, [pathname])

    React.useEffect(() => {
        if (!open || isMobile || typeof document === 'undefined') {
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
    }, [open, isMobile])

    const handleSelect = (next: ThemePreference) => {
        themeContext?.setTheme(next)
        setOpen(false)
    }

    const triggerLabel = `Theme: ${formatThemeLabel(themePreference, resolvedTheme)}`

    const renderMenuItems = (includeHeader: boolean) => (
        <div className='app-profile-menu-list'>
            {includeHeader && (
                <div className='app-profile-menu-section-label'>Appearance</div>
            )}
            <ThemeMenuItems
                themePreference={themePreference}
                resolvedTheme={resolvedTheme}
                onSelect={handleSelect}
            />
        </div>
    )

    return (
        <div className='app-header-theme' ref={containerRef}>
            <button
                ref={triggerRef}
                type='button'
                className='app-header-icon-btn app-header-theme-btn'
                aria-haspopup='menu'
                aria-expanded={open}
                aria-label={triggerLabel}
                title={triggerLabel}
                onClick={() => setOpen(prev => !prev)}
            >
                <ThemePreferenceIcon preference={themePreference} size={18}/>
            </button>

            {open && !isMobile && (
                <div className='app-profile-popover app-theme-popover' role='menu' aria-label='Theme preference'>
                    {renderMenuItems(true)}
                </div>
            )}

            {open && isMobile && (
                <Modal
                    open={open}
                    onClose={() => setOpen(false)}
                    variant='sheet'
                    title='Appearance'
                >
                    <div role='menu' aria-label='Theme preference'>
                        {renderMenuItems(false)}
                    </div>
                </Modal>
            )}
        </div>
    )
}
