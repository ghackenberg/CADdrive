import * as React from 'react'
import { NavLink } from 'react-router-dom'

import { ProductRead, UserRead } from 'productboard-common'

import { AppNavDrawer } from './AppNavDrawer'
import { Breadcrumbs } from './Breadcrumbs'
import { ProfileMenu } from './ProfileMenu'
import { Crumb, getBackTarget } from '../../functions/breadcrumbs'
import { isAuthOrLegalRoute, isFullscreenRoute, matchProductId } from '../../functions/routes'
import { ChevronLeftIcon, MenuIcon, PartIcon } from '../icons/EditorIcons'

export interface AppHeaderContentProps {
    pathname: string
    crumbs: Crumb[]
    product?: ProductRead
    user: UserRead | null | undefined
    logo?: React.ReactNode
    onBack?: () => void
    onNavigate?: (event: React.MouseEvent<HTMLAnchorElement>) => void
    onSignOut?: () => Promise<void> | void
    renderAvatar?: (user: UserRead) => React.ReactNode
}

export const AppHeaderContent: React.FC<AppHeaderContentProps> = ({
    pathname,
    crumbs,
    product,
    user,
    logo,
    onBack,
    onNavigate,
    onSignOut,
    renderAvatar
}) => {
    const [drawerOpen, setDrawerOpen] = React.useState(false)

    if (isFullscreenRoute(pathname)) {
        return null
    }

    const authOrLegal = isAuthOrLegalRoute(pathname)
    const backTarget = getBackTarget(crumbs)
    const showBack = authOrLegal || crumbs.length > 1
    const hasProductTabs = Boolean(matchProductId(pathname))
    const showWordmark = crumbs.length <= 1

    const backButtonClassName = [
        'app-header-icon-btn',
        'app-header-back-btn',
        authOrLegal ? 'is-desktop-visible' : ''
    ].filter(Boolean).join(' ')

    return (
        <>
            <header className={`app-header ${hasProductTabs ? 'has-product-tabs' : ''}`.trim()}>
                <div className='app-header-row'>
                    <div className='app-header-left'>
                        <button
                            type='button'
                            className='app-header-icon-btn app-header-menu-btn'
                            aria-label='Open navigation menu'
                            aria-expanded={drawerOpen}
                            title='Menu'
                            onClick={() => setDrawerOpen(true)}
                        >
                            <MenuIcon size={18}/>
                        </button>

                        {showBack && (
                            backTarget ? (
                                <NavLink
                                    to={backTarget}
                                    onClick={onNavigate}
                                    className={backButtonClassName}
                                    aria-label='Back'
                                    title='Back'
                                >
                                    <ChevronLeftIcon size={18}/>
                                </NavLink>
                            ) : (
                                <button
                                    type='button'
                                    className={backButtonClassName}
                                    aria-label='Back'
                                    title='Back'
                                    onClick={onBack}
                                >
                                    <ChevronLeftIcon size={18}/>
                                </button>
                            )
                        )}

                        <NavLink
                            to='/products'
                            replace={true}
                            className='app-header-brand'
                            aria-label='CADdrive Products'
                        >
                            {logo || <PartIcon size={20} className='app-header-logo'/>}
                            {showWordmark && <span className='app-header-brand-text'>CADdrive</span>}
                        </NavLink>

                        <Breadcrumbs
                            crumbs={crumbs}
                            showLeadingSeparator={true}
                            onNavigate={onNavigate}
                        />
                    </div>

                    {!authOrLegal && (
                        <div className='app-header-right'>
                            <ProfileMenu
                                user={user}
                                onSignOut={onSignOut}
                                renderAvatar={renderAvatar}
                            />
                        </div>
                    )}
                </div>
            </header>

            <AppNavDrawer
                open={drawerOpen}
                onClose={() => setDrawerOpen(false)}
                crumbs={crumbs}
                product={product}
                user={user}
                onSignOut={onSignOut}
                onNavigate={onNavigate}
            />
        </>
    )
}
