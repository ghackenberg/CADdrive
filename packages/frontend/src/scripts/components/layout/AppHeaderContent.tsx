import * as React from 'react'
import { NavLink } from 'react-router-dom'

import { ProductRead, UserRead } from 'productboard-common'

import { AppHeaderLegal } from './AppHeaderLegal'
import { AppNavDrawer } from './AppNavDrawer'
import { Breadcrumbs } from './Breadcrumbs'
import { ProfileMenu } from './ProfileMenu'
import { getInitialResolvedTheme, useOptionalTheme } from '../../contexts/Theme'
import { Crumb, getBackTarget } from '../../functions/breadcrumbs'
import { isAuthOrLegalRoute, isFullscreenRoute, isProductsHome, matchProductId } from '../../functions/routes'
import { ChevronLeftIcon, MenuIcon, MoonIcon, PartIcon, SunIcon } from '../icons/EditorIcons'

export interface AppHeaderContentProps {
    pathname: string
    crumbs: Crumb[]
    product?: ProductRead
    user: UserRead | null | undefined
    logo?: React.ReactNode
    centerContent?: React.ReactNode
    hasCenterSlot?: boolean
    centerSlotRef?: React.Ref<HTMLDivElement>
    onBack?: () => void
    onNavigate?: (event: React.MouseEvent<HTMLAnchorElement>) => void
    onBrandNavigate?: (event: React.MouseEvent<HTMLAnchorElement>) => void
    onSignOut?: () => Promise<void> | void
    renderAvatar?: (user: UserRead) => React.ReactNode
}

export const AppHeaderContent: React.FC<AppHeaderContentProps> = ({
    pathname,
    crumbs,
    product,
    user,
    logo,
    centerContent,
    hasCenterSlot = false,
    centerSlotRef,
    onBack,
    onNavigate,
    onBrandNavigate,
    onSignOut,
    renderAvatar
}) => {
    const [drawerOpen, setDrawerOpen] = React.useState(false)
    const themeContext = useOptionalTheme()
    const resolvedTheme = themeContext?.resolvedTheme ?? getInitialResolvedTheme()

    const home = isProductsHome(pathname)
    const authOrLegal = isAuthOrLegalRoute(pathname)
    const backTarget = getBackTarget(crumbs)
    const hasProductTabs = Boolean(matchProductId(pathname)) && !isFullscreenRoute(pathname)
    const showCenterSlot = Boolean(centerContent || hasCenterSlot)
    const renderCenterSlot = Boolean(centerContent || centerSlotRef)

    return (
        <>
            <header className={['app-header', hasProductTabs ? 'has-product-tabs' : '', showCenterSlot ? 'has-center-slot' : ''].filter(Boolean).join(' ')}>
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

                        <div className='app-header-leading-slot'>
                            {home ? (
                                <NavLink
                                    to='/products'
                                    replace={true}
                                    className='app-header-icon-btn app-header-logo-slot'
                                    aria-label='CADdrive Home'
                                >
                                    {logo || <PartIcon size={20} className='app-header-logo'/>}
                                </NavLink>
                            ) : backTarget ? (
                                <NavLink
                                    to={backTarget}
                                    onClick={onNavigate}
                                    className='app-header-icon-btn app-header-back-btn'
                                    aria-label='Back'
                                    title='Back'
                                >
                                    <ChevronLeftIcon size={18}/>
                                </NavLink>
                            ) : (
                                <button
                                    type='button'
                                    className='app-header-icon-btn app-header-back-btn'
                                    aria-label='Back'
                                    title='Back'
                                    onClick={onBack}
                                >
                                    <ChevronLeftIcon size={18}/>
                                </button>
                            )}
                        </div>

                        <NavLink
                            to='/products'
                            replace={true}
                            onClick={onBrandNavigate ?? onNavigate}
                            className='app-header-brand'
                            aria-label='CADdrive Products'
                        >
                            <span className='app-header-brand-text'>CADdrive</span>
                        </NavLink>

                        <Breadcrumbs
                            crumbs={crumbs}
                            showLeadingSeparator={true}
                            onNavigate={onNavigate}
                        />
                    </div>

                    {renderCenterSlot && (
                        <div className='app-header-center' ref={centerSlotRef}>
                            {centerContent}
                        </div>
                    )}

                    {!authOrLegal && (
                        <div className='app-header-right'>
                            {home && <AppHeaderLegal/>}
                            <button
                                type='button'
                                className='app-header-icon-btn app-header-theme-btn'
                                aria-label={resolvedTheme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                                title={resolvedTheme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                                onClick={() => themeContext?.toggleTheme()}
                            >
                                {resolvedTheme === 'dark' ? <SunIcon size={18}/> : <MoonIcon size={18}/>}
                            </button>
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
