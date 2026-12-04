import * as React from 'react'
import { NavLink } from 'react-router-dom'

import { ProductRead } from 'productboard-common'

import { useModalRoute } from '../../hooks/useModalRoute'
import { IssueIcon, MembersIcon, MilestoneIcon, SettingsIcon, TreeIcon } from '../icons/EditorIcons'

export interface ProductNavTabsContentProps {
    productId: string
    product?: ProductRead
    pathname?: string
    onNavigate?: (event: React.MouseEvent<HTMLAnchorElement>) => void
}

export const ProductNavTabsContent: React.FC<ProductNavTabsContentProps> = ({
    productId,
    product,
    pathname,
    onNavigate
}) => {
    const { modalLink } = useModalRoute()

    if (!productId) {
        return null
    }

    return (
        <nav className='product-nav-tabs' aria-label='Product navigation'>
            <div className='product-nav-tabs-inner'>
                {product && productId !== 'new' && (
                    <>
                        <NavLink
                            to={`/products/${productId}/versions`}
                            onClick={onNavigate}
                            className='product-nav-tab'
                            activeClassName='active'
                            isActive={(match, loc) => Boolean(match) || loc.pathname === `/products/${productId}`}
                        >
                            <TreeIcon size={16} className='product-nav-tab-icon'/>
                            <span className='product-nav-tab-label'>Versions</span>
                            <span className='product-nav-tab-count'>{product.versionCount}</span>
                        </NavLink>
                        <NavLink
                            to={`/products/${productId}/issues`}
                            onClick={onNavigate}
                            className='product-nav-tab'
                            activeClassName='active'
                        >
                            <IssueIcon size={16} className='product-nav-tab-icon'/>
                            <span className='product-nav-tab-label'>Issues</span>
                            <span className='product-nav-tab-count'>{product.openIssueCount}</span>
                        </NavLink>
                        <NavLink
                            to={`/products/${productId}/milestones`}
                            onClick={onNavigate}
                            className='product-nav-tab'
                            activeClassName='active'
                        >
                            <MilestoneIcon size={16} className='product-nav-tab-icon'/>
                            <span className='product-nav-tab-label'>Milestones</span>
                            <span className='product-nav-tab-count'>{product.openMilestoneCount}</span>
                        </NavLink>
                        <NavLink
                            to={`/products/${productId}/members`}
                            onClick={onNavigate}
                            className='product-nav-tab'
                            activeClassName='active'
                        >
                            <MembersIcon size={16} className='product-nav-tab-icon'/>
                            <span className='product-nav-tab-label'>Members</span>
                            <span className='product-nav-tab-count'>{product.memberCount}</span>
                        </NavLink>
                    </>
                )}
                {productId === 'new' ? (
                    <span className='product-nav-tab active' aria-current='page'>
                        <SettingsIcon size={16} className='product-nav-tab-icon'/>
                        <span className='product-nav-tab-label'>Settings</span>
                    </span>
                ) : (
                    <NavLink
                        to={modalLink(`/products/${productId}/settings`)}
                        className='product-nav-tab'
                        activeClassName='active'
                        isActive={(_, loc) => (pathname || loc.pathname) === `/products/${productId}/settings`}
                    >
                        <SettingsIcon size={16} className='product-nav-tab-icon'/>
                        <span className='product-nav-tab-label'>Settings</span>
                    </NavLink>
                )}
            </div>
        </nav>
    )
}
