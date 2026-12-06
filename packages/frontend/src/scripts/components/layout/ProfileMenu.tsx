import * as React from 'react'
import { NavLink } from 'react-router-dom'

import { UserRead } from 'productboard-common'

import { useDisplayLocation } from '../../contexts/DisplayLocation'
import { getInitialResolvedTheme, useOptionalTheme } from '../../contexts/Theme'
import { MOBILE_MEDIA_QUERY, useMediaQuery } from '../../hooks/useMediaQuery'
import { useModalRoute } from '../../hooks/useModalRoute'
import { ChevronDownIcon, MembersIcon, MoonIcon, SignOutIcon, SunIcon, UserIcon } from '../icons/EditorIcons'
import { Modal } from '../modal/Modal'

export interface ProfileMenuProps {
    user: UserRead | null | undefined
    onSignOut?: () => Promise<void> | void
    renderAvatar?: (user: UserRead) => React.ReactNode
    onBeforeNavigate?: () => void
}

export const ProfileMenu: React.FC<ProfileMenuProps> = ({
    user,
    onSignOut,
    renderAvatar,
    onBeforeNavigate
}) => {
    const { pathname } = useDisplayLocation()
    const { modalLink } = useModalRoute()
    const themeContext = useOptionalTheme()
    const resolvedTheme = themeContext?.resolvedTheme ?? getInitialResolvedTheme()
    const isMobile = useMediaQuery(MOBILE_MEDIA_QUERY)
    const [open, setOpen] = React.useState(false)
    const [signingOut, setSigningOut] = React.useState(false)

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

    if (user === undefined) {
        return (
            <span className='app-header-profile-loading' role='status' aria-label='Loading account'>
                <span className='app-header-spinner' aria-hidden='true'/>
            </span>
        )
    }

    if (user === null) {
        return (
            <NavLink to='/auth/email' className='app-header-signin-btn'>
                Sign in
            </NavLink>
        )
    }

    const handleNavigate = () => {
        setOpen(false)
        onBeforeNavigate?.()
    }

    const handleSignOut = async () => {
        if (signingOut) {
            return
        }
        setSigningOut(true)
        try {
            await onSignOut?.()
            setOpen(false)
        } finally {
            setSigningOut(false)
        }
    }

    const renderMenuItems = (includeIdentityHeader: boolean) => (
        <div className='app-profile-menu-list'>
            {includeIdentityHeader && (
                <>
                    <div className='app-profile-menu-identity'>
                        <strong className='app-profile-menu-name'>{user.name}</strong>
                        {user.email ? <span className='app-profile-menu-email'>{user.email}</span> : null}
                    </div>
                    <div className='app-profile-menu-divider' role='separator'/>
            <button
                type='button'
                role='menuitem'
                className='app-profile-menu-item'
                onClick={() => themeContext?.toggleTheme()}
            >
                {resolvedTheme === 'dark'
                    ? <SunIcon size={16} className='app-profile-menu-icon'/>
                    : <MoonIcon size={16} className='app-profile-menu-icon'/>
                }
                <span>{resolvedTheme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
            </button>
            <div className='app-profile-menu-divider' role='separator'/>
                </>
            )}
            <NavLink
                to={modalLink(`/users/${user.userId}/settings`)}
                role='menuitem'
                className='app-profile-menu-item'
                onClick={handleNavigate}
            >
                <UserIcon size={16} className='app-profile-menu-icon'/>
                <span>Your profile</span>
            </NavLink>
            {user.admin && (
                <NavLink
                    to='/users'
                    role='menuitem'
                    className='app-profile-menu-item'
                    onClick={handleNavigate}
                >
                    <MembersIcon size={16} className='app-profile-menu-icon'/>
                    <span>Users</span>
                </NavLink>
            )}
            <div className='app-profile-menu-divider' role='separator'/>
            <button
                type='button'
                role='menuitem'
                className='app-profile-menu-item'
                onClick={() => themeContext?.toggleTheme()}
            >
                {resolvedTheme === 'dark'
                    ? <SunIcon size={16} className='app-profile-menu-icon'/>
                    : <MoonIcon size={16} className='app-profile-menu-icon'/>
                }
                <span>{resolvedTheme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
            </button>
            <div className='app-profile-menu-divider' role='separator'/>
            <button
                type='button'
                role='menuitem'
                className='app-profile-menu-item is-danger'
                disabled={signingOut}
                onClick={handleSignOut}
            >
                <SignOutIcon size={16} className='app-profile-menu-icon'/>
                <span>{signingOut ? 'Signing out...' : 'Sign out'}</span>
            </button>
        </div>
    )

    const initial = (user.name || user.email || '?').trim().slice(0, 1).toUpperCase() || '?'

    return (
        <div className='app-header-profile' ref={containerRef}>
            <button
                ref={triggerRef}
                type='button'
                className='app-header-profile-btn'
                aria-haspopup='menu'
                aria-expanded={open}
                aria-label={user.name ? `Account menu (${user.name})` : 'Account menu'}
                onClick={() => setOpen(prev => !prev)}
            >
                <span className='app-header-avatar'>
                    {renderAvatar ? renderAvatar(user) : <span className='app-header-avatar-fallback' aria-hidden='true'>{initial}</span>}
                </span>
                <ChevronDownIcon size={14} className='app-header-profile-caret'/>
            </button>

            {open && !isMobile && (
                <div className='app-profile-popover' role='menu' aria-label='Account menu'>
                    {renderMenuItems(true)}
                </div>
            )}

            {open && isMobile && (
                <Modal
                    open={open}
                    onClose={() => setOpen(false)}
                    variant='sheet'
                    title={user.name || 'Account'}
                    subtitle={user.email}
                    busy={signingOut}
                >
                    <div role='menu' aria-label='Account menu'>
                        {renderMenuItems(false)}
                    </div>
                </Modal>
            )}
        </div>
    )
}
