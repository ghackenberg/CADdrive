import * as React from 'react'
import { useParams } from 'react-router'
import { NavLink } from 'react-router-dom'

import { VersionRead } from 'productboard-common'

import { useVersions } from '../../hooks/list'
import { isLDrawVersionType, useProductUvrSummaries } from '../../hooks/useProductUvrSummaries'
import { VariantsIcon } from '../icons/EditorIcons'
import { ProductVersionView } from '../views/ProductVersion'

export const ProductVersionWithUvr: React.FC = () => {
    const { productId } = useParams<{ productId: string }>()
    const versions = useVersions(productId)
    const summaries = useProductUvrSummaries(versions)

    const renderVersionBadges = React.useCallback((version: VersionRead) => {
        const summary = summaries[version.versionId]
        if (!summary || !summary.isUvr) {
            return null
        }

        if (summary.is150Percent) {
            const variantLabel = summary.variantNames.length > 0
                ? `Configured variants: ${summary.variantNames.join(', ')}`
                : 'Configured variants'
            return (
                <>
                    <span className='badge blue' title='Three-Tier UVR 150% Product Line'>150% UVR</span>
                    {summary.variantCount > 0 && (
                        <span className='badge' title={variantLabel}>
                            {summary.variantCount} variant{summary.variantCount === 1 ? '' : 's'}
                        </span>
                    )}
                    {summary.invalidVariantCount > 0 && (
                        <span className='badge red' title='One or more configured variants violate constraints'>
                            {summary.invalidVariantCount} invalid
                        </span>
                    )}
                </>
            )
        }

        return (
            <span className='badge green' title='Derived 100% UVR variant'>100% UVR</span>
        )
    }, [summaries])

    const versionExtraActions = React.useCallback((version: VersionRead) => {
        if (!isLDrawVersionType(version.modelType)) {
            return null
        }
        const summary = summaries[version.versionId]
        const title = summary?.isUvr
            ? 'Configure & derive variants (UVR)'
            : 'Open Variant Studio (UVR)'
        return (
            <NavLink
                title={title}
                aria-label={title}
                className={summary?.isUvr ? 'uvr-active-action' : undefined}
                to={`/products/${productId}/versions/${version.versionId}/variants`}
                onClick={event => event.stopPropagation()}
            >
                <VariantsIcon/>
            </NavLink>
        )
    }, [productId, summaries])

    return (
        <ProductVersionView
            renderVersionBadges={renderVersionBadges}
            versionExtraActions={versionExtraActions}
        />
    )
}
