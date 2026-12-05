import * as React from 'react'

import { ProductRead } from 'productboard-common'

import { useModalRoute } from '../../hooks/useModalRoute'
import { IssueIcon, MembersIcon, SettingsIcon, TreeIcon } from '../icons/EditorIcons'
import { SignatureTabItem, SignatureTabs } from '../tabs/SignatureTabs'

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

    const navItems = React.useMemo<SignatureTabItem[]>(() => {
        if (!productId) {
            return []
        }

        const items: SignatureTabItem[] = []
        if (product && productId !== 'new') {
            items.push(
                {
                    id: 'versions',
                    label: 'Versions',
                    icon: <TreeIcon size={16} className='product-nav-tab-icon'/>,
                    badge: product.versionCount,
                    badgeClassName: 'product-nav-tab-count',
                    to: `/products/${productId}/versions`,
                    isNavActive: (match, loc) => Boolean(match) || loc.pathname === `/products/${productId}`
                },
                {
                    id: 'issues',
                    label: 'Issues',
                    icon: <IssueIcon size={16} className='product-nav-tab-icon'/>,
                    badge: product.openIssueCount,
                    badgeClassName: 'product-nav-tab-count',
                    to: `/products/${productId}/issues`,
                    isNavActive: (match, loc) => {
                        const currentPath = pathname || loc.pathname
                        return Boolean(match)
                            || currentPath === `/products/${productId}/issues`
                            || currentPath.startsWith(`/products/${productId}/issues/`)
                            || currentPath === `/products/${productId}/milestones`
                            || currentPath.startsWith(`/products/${productId}/milestones/`)
                    }
                },
                {
                    id: 'members',
                    label: 'Members',
                    icon: <MembersIcon size={16} className='product-nav-tab-icon'/>,
                    badge: product.memberCount,
                    badgeClassName: 'product-nav-tab-count',
                    to: `/products/${productId}/members`
                }
            )
        }

        if (productId === 'new') {
            items.push({
                id: 'settings',
                label: 'Settings',
                icon: <SettingsIcon size={16} className='product-nav-tab-icon'/>,
                active: true
            })
        } else {
            items.push({
                id: 'settings',
                label: 'Settings',
                icon: <SettingsIcon size={16} className='product-nav-tab-icon'/>,
                to: modalLink(`/products/${productId}/settings`),
                isNavActive: (_, loc) => (pathname || loc.pathname) === `/products/${productId}/settings`
            })
        }

        return items
    }, [productId, product, pathname, modalLink])

    if (!productId) {
        return null
    }

    return (
        <nav className='product-nav-tabs' aria-label='Product navigation'>
            <SignatureTabs
                idPrefix='product-nav'
                mode='nav'
                variant='underline'
                tone='accent-header'
                containerAs='div'
                overflow='scroll'
                ariaLabel='Product sections'
                items={navItems}
                className='product-nav-tabs-inner'
                tabClassName='product-nav-tab'
                activeTabClassName='active'
                onLinkClick={(event, item) => {
                    if (item.id !== 'settings') {
                        onNavigate?.(event as React.MouseEvent<HTMLAnchorElement>)
                    }
                }}
            />
        </nav>
    )
}
