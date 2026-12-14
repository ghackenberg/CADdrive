import * as React from 'react'
import { NavLink } from 'react-router-dom'

import { ProductRead, UserRead } from 'productboard-common'

import { useDisplayLocation } from '../../contexts/DisplayLocation'
import { Crumb } from '../../functions/breadcrumbs'
import { useModalRoute } from '../../hooks/useModalRoute'
import { PrivacySettingsModal } from '../dialogs/PrivacySettingsModal'
import {
    IssueIcon,
    MembersIcon,
    PartIcon,
    SettingsIcon,
    SignOutIcon,
    TreeIcon,
    UserIcon
} from '../icons/EditorIcons'
import { Modal } from '../modal/Modal'
import { LEGAL_COPYRIGHT, LEGAL_LINKS } from '../snippets/LegalFooter'

export interface AppNavDrawerProps {
    open: boolean
    onClose: () => void
    crumbs: Crumb[]
    product?: ProductRead
    user: UserRead | null | undefined
    onSignOut?: () => Promise<void> | void
    onNavigate?: (event: React.MouseEvent<HTMLAnchorElement>) => void
}

export const AppNavDrawer: React.FC<AppNavDrawerProps> = ({
    open,
    onClose,
    crumbs,
    product,
    user,
    onSignOut,
    onNavigate
}) => {
    const { pathname } = useDisplayLocation()
    const { modalLink } = useModalRoute()
    const [privacyOpen, setPrivacyOpen] = React.useState(false)
    const [signingOut, setSigningOut] = React.useState(false)
    const prevPathnameRef = React.useRef(pathname)

    React.useEffect(() => {
        if (prevPathnameRef.current !== pathname) {
            prevPathnameRef.current = pathname
            onClose()
        }
    }, [pathname, onClose])

    const handleLinkClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
        onNavigate?.(event)
        onClose()
    }

    const handleSignOut = async () => {
        if (signingOut) {
            return
        }
        setSigningOut(true)
        try {
            await onSignOut?.()
            onClose()
        } finally {
            setSigningOut(false)
        }
    }

    return (
        <>
        <Modal
            open={open}
            onClose={onClose}
            variant='drawer-left'
            title='CADdrive'
            busy={signingOut}
            className='app-nav-drawer'
        >
            <nav aria-label='Main navigation' className='app-nav-drawer-content'>
                {crumbs.length > 1 && (
                    <section className='app-nav-drawer-section'>
                        <h3 className='app-nav-drawer-heading'>Current location</h3>
                        <ul className='app-nav-drawer-list app-nav-drawer-trail'>
                            {crumbs.map((crumb, index) => {
                                const isLast = index === crumbs.length - 1
                                return (
                                    <li key={crumb.key}>
                                        {crumb.to ? (
                                            <NavLink
                                                to={crumb.to}
                                                isActive={() => isLast}
                                                className='app-nav-drawer-item'
                                                activeClassName='active'
                                                onClick={handleLinkClick}
                                            >
                                                <span className='app-nav-drawer-trail-label'>{crumb.label}</span>
                                                {crumb.badge && <span className={`badge ${crumb.badge}`}>{crumb.badge}</span>}
                                            </NavLink>
                                        ) : (
                                            <span
                                                className={`app-nav-drawer-item ${isLast ? 'active is-current-static' : 'is-static'}`}
                                                aria-current={isLast ? 'page' : undefined}
                                            >
                                                <span className='app-nav-drawer-trail-label'>{crumb.label}</span>
                                                {crumb.badge && <span className={`badge ${crumb.badge}`}>{crumb.badge}</span>}
                                            </span>
                                        )}
                                    </li>
                                )
                            })}
                        </ul>
                    </section>
                )}

                <section className='app-nav-drawer-section'>
                    <h3 className='app-nav-drawer-heading'>Workspace</h3>
                    <ul className='app-nav-drawer-list'>
                        <li>
                            <NavLink
                                to='/products'
                                exact={true}
                                className='app-nav-drawer-item'
                                activeClassName='active'
                                onClick={handleLinkClick}
                            >
                                <PartIcon size={16} className='app-nav-drawer-icon'/>
                                <span>Products</span>
                            </NavLink>
                        </li>
                        {user?.admin && (
                            <li>
                                <NavLink
                                    to='/users'
                                    exact={true}
                                    className='app-nav-drawer-item'
                                    activeClassName='active'
                                    onClick={handleLinkClick}
                                >
                                    <MembersIcon size={16} className='app-nav-drawer-icon'/>
                                    <span>Users</span>
                                </NavLink>
                            </li>
                        )}
                    </ul>
                </section>

                {product && (
                    <section className='app-nav-drawer-section'>
                        <div className='app-nav-drawer-product-header'>
                            <h3 className='app-nav-drawer-heading'>{product.name}</h3>
                            <span className={`badge ${product.public ? 'public' : 'private'}`}>
                                {product.public ? 'public' : 'private'}
                            </span>
                        </div>
                        <ul className='app-nav-drawer-list'>
                            <li>
                                <NavLink
                                    to={`/products/${product.productId}/versions`}
                                    isActive={(match, loc) => Boolean(match) || loc.pathname === `/products/${product.productId}`}
                                    className='app-nav-drawer-item'
                                    activeClassName='active'
                                    onClick={handleLinkClick}
                                >
                                    <TreeIcon size={16} className='app-nav-drawer-icon'/>
                                    <span>Versions</span>
                                    <span className='app-nav-drawer-count'>{product.versionCount}</span>
                                </NavLink>
                            </li>
                            <li>
                                <NavLink
                                    to={`/products/${product.productId}/issues`}
                                    isActive={(match, loc) => Boolean(match)
                                        || loc.pathname === `/products/${product.productId}/milestones`
                                        || loc.pathname.startsWith(`/products/${product.productId}/milestones/`)}
                                    className='app-nav-drawer-item'
                                    activeClassName='active'
                                    onClick={handleLinkClick}
                                >
                                    <IssueIcon size={16} className='app-nav-drawer-icon'/>
                                    <span>Issues</span>
                                    <span className='app-nav-drawer-count'>{product.openIssueCount}</span>
                                </NavLink>
                            </li>
                            <li>
                                <NavLink
                                    to={`/products/${product.productId}/members`}
                                    className='app-nav-drawer-item'
                                    activeClassName='active'
                                    onClick={handleLinkClick}
                                >
                                    <MembersIcon size={16} className='app-nav-drawer-icon'/>
                                    <span>Members</span>
                                    <span className='app-nav-drawer-count'>{product.memberCount}</span>
                                </NavLink>
                            </li>
                            <li>
                                <NavLink
                                    to={modalLink(`/products/${product.productId}/settings`)}
                                    className='app-nav-drawer-item'
                                    activeClassName='active'
                                    onClick={onClose}
                                >
                                    <SettingsIcon size={16} className='app-nav-drawer-icon'/>
                                    <span>Settings</span>
                                </NavLink>
                            </li>
                        </ul>
                    </section>
                )}

                <section className='app-nav-drawer-section'>
                    <h3 className='app-nav-drawer-heading'>Account</h3>
                    <ul className='app-nav-drawer-list'>
                        {user ? (
                            <>
                                <li>
                                    <NavLink
                                        to={modalLink(`/users/${user.userId}/settings`)}
                                        className='app-nav-drawer-item'
                                        activeClassName='active'
                                        onClick={onClose}
                                    >
                                        <UserIcon size={16} className='app-nav-drawer-icon'/>
                                        <span>Your profile ({user.name})</span>
                                    </NavLink>
                                </li>
                                <li>
                                    <button
                                        type='button'
                                        className='app-nav-drawer-item is-danger'
                                        disabled={signingOut}
                                        onClick={handleSignOut}
                                    >
                                        <SignOutIcon size={16} className='app-nav-drawer-icon'/>
                                        <span>{signingOut ? 'Signing out...' : 'Sign out'}</span>
                                    </button>
                                </li>
                            </>
                        ) : user === null ? (
                            <li>
                                <NavLink
                                    to={modalLink('/auth/email')}
                                    className='app-nav-drawer-item'
                                    onClick={handleLinkClick}
                                >
                                    <UserIcon size={16} className='app-nav-drawer-icon'/>
                                    <span>Sign in</span>
                                </NavLink>
                            </li>
                        ) : (
                            <li>
                                <span className='app-nav-drawer-item is-static'>Loading account...</span>
                            </li>
                        )}
                    </ul>
                </section>

                <section className='app-nav-drawer-section app-nav-drawer-legal'>
                    <h3 className='app-nav-drawer-heading'>{LEGAL_COPYRIGHT}</h3>
                    <ul className='app-nav-drawer-list app-nav-drawer-legal-list'>
                        {LEGAL_LINKS.map(link => (
                            <li key={link.href}>
                                <a
                                    href={link.href}
                                    target='_blank'
                                    rel='noopener noreferrer'
                                    className='app-nav-drawer-item'
                                    onClick={onClose}
                                >
                                    <span>{link.label}</span>
                                </a>
                            </li>
                        ))}
                        <li>
                            <button
                                type='button'
                                className='app-nav-drawer-item'
                                onClick={() => {
                                    onClose()
                                    setPrivacyOpen(true)
                                }}
                            >
                                <span>Privacy settings</span>
                            </button>
                        </li>
                    </ul>
                </section>
            </nav>
        </Modal>
        <PrivacySettingsModal
            open={privacyOpen}
            onClose={() => setPrivacyOpen(false)}
        />
        </>
    )
}
