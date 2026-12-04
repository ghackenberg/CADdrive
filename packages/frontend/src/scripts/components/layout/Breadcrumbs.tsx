import * as React from 'react'
import { NavLink } from 'react-router-dom'

import { Crumb } from '../../functions/breadcrumbs'

export interface BreadcrumbsProps {
    crumbs: Crumb[]
    showLeadingSeparator?: boolean
    onNavigate?: (event: React.MouseEvent<HTMLAnchorElement>) => void
}

export const Breadcrumbs: React.FC<BreadcrumbsProps> = ({
    crumbs,
    showLeadingSeparator = false,
    onNavigate
}) => {
    if (crumbs.length === 0) {
        return null
    }

    return (
        <nav aria-label='Breadcrumb' className='app-header-crumbs'>
            <ol className='app-breadcrumbs-list'>
                {crumbs.map((crumb, index) => {
                    const isLast = index === crumbs.length - 1
                    const itemClasses = [
                        'app-breadcrumbs-item',
                        crumb.mobilePrimary ? 'is-mobile-primary' : '',
                        isLast ? 'is-last' : ''
                    ].filter(Boolean).join(' ')

                    return (
                        <React.Fragment key={crumb.key}>
                            {(index > 0 || showLeadingSeparator) && (
                                <li
                                    className={`app-breadcrumbs-sep ${index === 0 ? 'is-leading' : ''}`.trim()}
                                    aria-hidden='true'
                                >
                                    /
                                </li>
                            )}
                            <li className={itemClasses}>
                                {crumb.to && !isLast ? (
                                    <NavLink
                                        to={crumb.to}
                                        onClick={onNavigate}
                                        className='app-breadcrumbs-link'
                                    >
                                        <span className='app-breadcrumbs-text'>{crumb.label}</span>
                                    </NavLink>
                                ) : (
                                    <span
                                        aria-current={isLast ? 'page' : undefined}
                                        className='app-breadcrumbs-current'
                                    >
                                        <span className='app-breadcrumbs-text'>{crumb.label}</span>
                                    </span>
                                )}
                                {crumb.badge && (
                                    <span className={`badge ${crumb.badge}`}>{crumb.badge}</span>
                                )}
                            </li>
                        </React.Fragment>
                    )
                })}
            </ol>
        </nav>
    )
}
